"""Reconcile the same scope across questions, rankings, charts and exports."""
import csv
import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app import analytics, flow
from app.server import api


class SalesConsistency(unittest.TestCase):
    def setUp(self):
        self.path = Path(self.enterContext(tempfile.TemporaryDirectory())) / 'sales.csv'
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV=str(self.path)))

    def publish(self, *rows):
        with self.path.open('w', newline='', encoding='utf-8-sig') as f:
            writer = csv.writer(f)
            writer.writerow(analytics.LABELS.values())
            defaults = ['202601', 1, '设备收入', '甲部', '001', '东湖科技', '金融']
            for i, row in enumerate(rows):
                period, amount, item, unit, code, name, sector = [*row, *defaults[len(row):]]
                writer.writerow([period, f'CN-{i:05}', '北京代表处', '政企', unit, '计算', '主机',
                                 sector, '银行', code, name, '项目甲', item, amount])

    def ask(self, text, parent=None):
        return analytics.drill(flow._subject(text, parent or {}))

    def test_income_and_all_report_items_are_separate(self):
        self.publish(('202512', 50), ('202512', 1400, '业务成本'),
                     ('202601', 100), ('202601', -10, '服务收入'), ('202601', 700, '业务成本'))
        for text in ('本月收入', '本月销售额', '东湖科技的收入'):
            d = self.ask(text)
            self.assertEqual(d['kpis'][0]['value'], 90)
            self.assertEqual(d['kpis'][1]['value'], 50)
            query = parse_qs(urlsplit(d['detail_url']).query)
            self.assertEqual(analytics.sales('records', query)['total']['amount'], 90)
        self.assertEqual(self.ask('本月报告金额')['kpis'][0]['value'], 790)
        self.assertEqual(self.ask('设备收入占比')['chart']['composition'][0]['share'], 100 / 90)
        self.assertEqual(self.ask('收入', {'filters': {'report_item_l2': ['设备收入', '业务成本']}})
                         ['kpis'][0]['value'], 100)
        with self.assertRaisesRegex(ValueError, '收入'):
            self.ask('收入', {'filters': {'report_item_l2': '业务成本'}})
        for q in analytics.candidates():
            if '收入' in q['text']:
                self.assertNotIn('业务成本', q['subject']['filters']['report_item_l2'])
                self.assertNotEqual(q['value'], '业务成本')
        self.publish(('202601', 10, '业务成本'))
        with self.assertRaisesRegex(ValueError, '收入'):
            self.ask('本月收入')
        self.assertTrue(all('收入' not in c['text'] for c in analytics.candidates()))

    def test_unresolved_entities_never_fall_back_to_all_customers(self):
        self.publish(('202601', 100))
        for text in ('火星科技有限公司本月收入', '客户火星科技的收入', '纽约本月收入',
                     '东湖科技有限公司收入', '请查一下北京代表处火星科技本月销售额'):
            with self.subTest(text=text):
                answer = flow.chat({'messages': [{'content': text}]})
                self.assertNotIn('sources', answer)
                self.assertNotIn('actions', answer)
                self.assertIn('未识别', answer['reply'])
        self.assertEqual(self.ask('请问东湖科技本月收入是多少？')['kpis'][0]['value'], 100)

    def test_yoy_full_union_and_missing_periods(self):
        self.publish(('202501', 100), ('202501', 900, '设备收入', '乙部'), ('202601', 110))
        def yoy():
            return api('GET', 'unit_yoy', {'period_from': ['202601'], 'period_to': ['202601']}, {})
        data = yoy()
        self.assertEqual((data['current'], data['previous'], data['rate']), (110, 1000, -.89))
        self.assertEqual({r['k']: r['g'] for r in data['rows']}, {'甲部': .1, '乙部': -1})
        self.publish(('202501', -100), ('202601', -50), ('202601', 150, '设备收入', '新部'))
        data = yoy()
        self.assertEqual(data['rate'], 2)
        self.assertEqual({r['k']: r['g'] for r in data['rows']}, {'甲部': .5, '新部': None})
        self.publish(('202601', 90))
        self.assertIsNone(yoy()['rate'])
        self.assertIsNone(yoy()['previous'])

    def test_rank_by_code_preserve_historical_rows_and_search_all_aliases(self):
        self.publish(('202512', 60, '设备收入', '甲部', '001', '旧名', '旧行业'),
                     ('202601', 60, '设备收入', '甲部', '001', '新名'),
                     ('202601', 100, '设备收入', '甲部', '002', '乙公司'))
        customers = analytics.sales('customers', {})
        self.assertEqual(customers['total'], 2)
        first, second = customers['rows']
        self.assertEqual((first['customer_code'], first['customer_name'], first['amount']), ('001', '新名', 120))
        self.assertEqual(first['sub_industry'], '金融')
        self.assertEqual(analytics.sales('customers', {'search': '旧名'})['rows'], [first])
        ranked = analytics.sales('agg', {'dims': 'customer_code,customer_name'})['rows']
        self.assertEqual([r['amount'] for r in ranked], [120, 100])
        profile = analytics.sales('customer', {'code': '001'})
        self.assertEqual(profile['totals']['amount'], first['amount'])
        self.assertEqual(profile['contracts'][-1]['customer_name'], '旧名')
        self.assertEqual(profile['info']['customer_name'], first['customer_name'])
        for name in ('旧名', '新名'):
            d = self.ask(name + '近两个月收入')
            self.assertEqual(d['subject']['filters']['customer_code'], '001')
            self.assertEqual(d['kpis'][0]['value'], 120)
        scope = {'period_from': '202601', 'period_to': '202601'}
        filtered = analytics.sales('customer', dict(scope, code='001'))
        self.assertEqual(filtered['totals']['amount'], 60)
        self.assertEqual(filtered['share'], 60/160)
        self.assertEqual(analytics.sales('agg', dict(scope, dims='customer_code,customer_name', top=1))
                         ['total_amount'], 160)

    def test_customer_share_is_independent_of_pagination(self):
        self.publish(('202601', 1000), *(('202601', 1, '服务收入', '甲部', f'Z{i:04}', f'伙伴{i}')
                                        for i in range(2000)))
        listing = analytics.sales('customers', {'size': 25, 'page': 1})
        self.assertEqual((len(listing['rows']), listing['total']), (25, 2001))
        self.assertEqual(analytics.sales('customer', {'code': '001'})['share'], 1/3)
        match, = analytics.sales('customers', {'search': 'Z1999'})['rows']
        self.assertEqual(match['rank'], 2001)

    def test_revision_binds_query_drill_and_export(self):
        self.publish(('202601', 100))
        original = analytics.sales('records', {})
        query = {'revision': [original['revision']]}
        exported = api('GET', 'export', query, {}).decode('utf-8-sig')
        self.assertEqual(float(next(csv.DictReader(io.StringIO(exported)))['报告金额CNY']), 100)
        link = parse_qs(urlsplit(self.ask('收入')['detail_url']).query)
        self.publish(('202601', '900.00'))
        for endpoint in ('records', 'export', 'customers', 'kpi', 'agg'):
            with self.subTest(endpoint=endpoint), self.assertRaisesRegex(ValueError, '数据已更新'):
                api('GET', endpoint, query, {})
        with self.assertRaisesRegex(ValueError, '数据已更新'):
            analytics.sales('records', link)
        with self.assertRaisesRegex(ValueError, '版本'):
            api('GET', 'export', {}, {})
        self.assertEqual(analytics.sales('records', {})['total']['amount'], 900)
