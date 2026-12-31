"""Regression checks against the actual dashboard/drill payload contract."""
import csv
import io
import json
import os
import re
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app.analytics import GROUPS, LABELS, answers, candidates, drill, sales, summary


class SalesTests(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, XBOSS_SALES_CSV='')
        env.start()
        self.addCleanup(env.stop)

    def test_sales_and_link_back(self):
        meta = sales('meta', {})
        self.assertEqual(meta['source'], 'mock')
        self.assertEqual(meta['periods'][-1], '202611')
        self.assertEqual(set(GROUPS) - {'contract_no'} - set(meta['options']), set())
        self.assertEqual(meta['hierarchy']['product_name']['parent'], 'product_seg')
        filters = {'period_from': ['202601'], 'period_to': ['202611']}
        kpi = sales('kpi', filters)
        self.assertEqual(summary()['ytd'], kpi['current']['amount'])
        self.assertAlmostEqual(summary()['ytd_yoy'], kpi['current']['amount'] / kpi['previous']['amount'] - 1)
        for endpoint in ('dist', 'agg', 'customers'):
            data = sales(endpoint, dict(filters, dims=['period,rep_office,product_seg']))['rows']
            self.assertEqual(sum(r['amount'] for r in data), kpi['current']['amount'])
            self.assertEqual(sum(r['cnt'] for r in data), kpi['current']['contracts'])
        m = sales('records', dict(filters, sort=['amount_cny'], size=['1']))['rows'][0]
        detail = sales('contract', {'no': [m['contract_no']]})
        customer = sales('customer', {'code': [m['customer_code']]})
        self.assertEqual(detail['record'], m)
        self.assertIn(m, customer['contracts'])
        self.assertEqual(detail['customer_totals'], customer['totals'])
        self.assertEqual(sum(r['amount'] for r in customer['trend']), customer['totals']['amount'])

    def test_all_questions_and_fact_consistency(self):
        pool = candidates()
        self.assertGreaterEqual(len(pool), 6)
        self.assertEqual(len(pool), len({q['id'] for q in pool}))
        for c in pool:
            with self.subTest(c['id']):
                d = drill(c['subject'])
                self.assertEqual(d['subject']['filters'], c['subject']['filters'])
                json.dumps(d, allow_nan=False)
                self.assertEqual(drill({'type': 'idea', 'id': c['id']})['facts'], d['facts'])
                rows = d['chart']['composition']
                self.assertEqual(sum(r['cur'] for r in rows), d['kpis'][0]['value'])
                self.assertEqual(sum(r['ly'] for r in rows), d['kpis'][1]['value'])
                self.assertEqual(sum(r['delta'] for r in rows), d['kpis'][2]['value'])
                self.assertAlmostEqual(sum(r['share_change'] for r in rows), 0)
                self.assertEqual(d['chart']['trend'][-1]['cur'], d['kpis'][0]['value'])
                if c['subject']['compare'] == 'yoy':
                    self.assertEqual(d['chart']['trend'][-1]['ly'], d['kpis'][1]['value'])
                pair = answers(d)
                self.assertEqual({a['angle'] for a in pair}, {'growth', 'risk'})
                if '占比' in c['text']:
                    self.assertTrue(any('个百分点' in a['text'] for a in pair))
                for a in pair:
                    cited = re.findall(r'\[(F\d+)\]', a['text'])
                    self.assertTrue(cited)
                    for fid in cited:
                        fact = next(f for f in d['facts'] if f['id'] == fid)
                        self.assertIn(fact['text'] + '[' + fid + ']', a['text'])

    def test_drill_chain_preserves_every_filter(self):
        seed = next(q for q in candidates() if 'report_item_l2' in q['subject']['filters'])
        subject = dict(seed['subject'], group='product_name')
        filters = subject['filters'].copy()
        for group in ['product_name', 'customer_name', 'project_name', 'contract_no']:
            d = drill(subject)
            self.assertEqual(d['subject']['group'], group)
            self.assertEqual(d['subject']['filters'], filters)
            query = parse_qs(urlsplit(d['detail_url']).query)
            self.assertEqual(sales('records', query)['total']['amount'], d['kpis'][0]['value'])
            r = next(r for r in d['chart']['composition'] if r['cnt'])
            filters[group] = r['name']
            subject = r['subject']
        self.assertIsNone(subject)
        no = parse_qs(urlsplit(r['detail_url']).query)
        contract = sales('contract', no)['record']
        self.assertEqual(contract['amount_cny'], r['cur'])
        self.assertEqual(contract['period'], filters['period_from'])
        for k, v in filters.items():
            if not k.startswith('period_'):
                self.assertEqual(contract[k], v)

    def test_input_validation_and_parameterization(self):
        for endpoint, query in [('agg', {'dims': ['sum(fen)']}), ('agg', {'dims': ['period,period']}),
                                ('records', {'sort': ['unknown']}), ('kpi', {'amount_min': ['NaN']})]:
            with self.assertRaises(ValueError):
                sales(endpoint, query)
        self.assertFalse(sales('records', {'q': ["' OR 1=1"]})['rows'])
        for sub in ({'filters': {'period_from': '202613'}}, {'filters': {'unknown': 'a'}},
                    {'group': 'unsupported'}, {'compare': 'unsupported'}):
            with self.assertRaises(ValueError):
                drill(sub)

    def test_simultaneous_dashboard_queries(self):
        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(lambda _: sales('agg', {'dims': ['rep_office']}), range(20)))
        self.assertTrue(all(r == results[0] for r in results))

    def test_csv_negative_and_previous_only_category(self):
        base = next(iter(sales('records', {'size': ['1']})['rows']))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'sales.csv'
            with path.open('w', encoding='utf-8-sig', newline='') as f:
                writer = csv.DictWriter(f, fieldnames=list(LABELS))
                writer.writerow(LABELS)
                for p, no, name, value in [('2025-12', '1', '历史客户', '105.12'),
                                           ('202601', '2', '=敏感公式', '-5.03'),
                                           ('202601', '3', '当期客户', '110.16')]:
                    writer.writerow(dict(base, period=p, contract_no=no, customer_name=name, customer_code=no, amount_cny=value))
            os.environ['XBOSS_SALES_CSV'] = str(path)
            self.assertEqual(summary()['source'], 'csv')
            d = drill({'group': 'customer_name'})
            self.assertEqual(d['kpis'][2]['value'], .01)
            self.assertEqual(len(d['chart']['composition']), 3)
            old = next(r for r in d['chart']['composition'] if r['name'] == '历史客户')
            self.assertEqual(old['delta'], -105.12)
            self.assertIn('period_from=202512', old['detail_url'])
            self.assertIsNone(drill({'compare': 'yoy'})['kpis'][2]['value'])
            exported = sales('export', {'customer_code': ['2'], 'revision': summary()['revision']}).decode('utf-8-sig')
            rows = list(csv.DictReader(io.StringIO(exported)))
            self.assertEqual(rows[0]['最终客户名称'], "'=敏感公式")
            self.assertEqual(rows[0]['报告金额CNY'], '-5.03')
            with path.open('a', encoding='utf-8', newline='') as f:
                csv.DictWriter(f, fieldnames=list(LABELS)).writerow(dict(base, contract_no='3'))
            with self.assertRaisesRegex(ValueError, '唯一'):
                summary()


if __name__ == '__main__':
    unittest.main()
