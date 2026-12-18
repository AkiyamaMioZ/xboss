"""Imported sales must retain one dataset, accounting period and customer identity."""
import csv
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app import analytics, flow, learning, local_ai
from app.server import api


class CsvIntegrityTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(TemporaryDirectory())
        self.file = Path(folder) / 'sales.csv'
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV=str(self.file)))
        self.enterContext(patch.object(learning, '_DB', Path(folder) / 'learning.db'))
        self.enterContext(patch.object(local_ai, 'generate', return_value={}))
        learning.init(learning._DB)

    def publish(self, *rows, mtime=None):
        tmp = self.file.with_suffix('.new')
        with tmp.open('w', newline='', encoding='utf-8-sig') as f:
            writer = csv.writer(f)
            writer.writerow(analytics.LABELS.values())
            for i, (period, amount, *values) in enumerate(rows):
                code, name, product = values or ('0001', '客户甲', '产品甲')
                writer.writerow([period, f'CN-{1000+i}', '北京代表处', '政企', '金融部', '计算', product,
                                 '金融', '银行', code, name, '项目甲', '设备收入', amount])
        if mtime is not None:
            os.utime(tmp, ns=(mtime, mtime))
        tmp.replace(self.file)
        return self.file.stat().st_mtime_ns

    def ask(self, text):
        return flow.drill(flow.follow('csv', {'text': text}))

    def test_same_size_same_mtime_replacement_invalidates_drill_and_follow(self):
        stamp = self.publish(('202601', '100'))
        old = api('GET', 'ideas', {}, {})
        subject = old['ideas'][0]['subject']
        aid = api('POST', 'drill/explain', {}, {'subject': subject, 'uid': 'csv'})['id']
        self.publish(('202601', '900'), mtime=stamp)
        latest = api('GET', 'ideas', {}, {})
        revision = latest['summary']['revision']
        self.assertNotEqual(old['summary']['revision'], revision)
        self.assertEqual(latest['summary']['month'], 900)
        self.assertEqual(api('GET', 'questions', {}, {})['revision'], revision)
        self.assertTrue(all(q['subject']['revision'] == revision for q in latest['ideas']))
        with self.assertRaisesRegex(ValueError, '数据已更新'):
            flow.drill({'subject': subject})
        with self.assertRaisesRegex(ValueError, '数据已更新'):
            flow.follow('csv', {'id': aid, 'text': '再看客户'})

    def test_year_boundary_and_missing_current_month(self):
        self.publish(('202501', '100'), ('202502', '100'), ('202602', '100'))
        sm = analytics.summary()
        self.assertFalse(sm['ytd_complete'])
        self.assertEqual(sm['ytd_missing'], ['202601'])
        self.assertIsNone(sm['ytd'])
        self.assertIsNone(sm['ytd_yoy'])
        self.assertEqual(sm['month'], 100)
        self.assertIsNone(sm['month_mom'])
        self.publish(('202501', '100'), ('202512', '50'), ('202601', '125'))
        sm = analytics.summary()
        self.assertTrue(sm['ytd_complete'])
        self.assertEqual(sm['ytd_yoy'], .25)
        self.assertEqual(sm['month_mom'], 1.5)
        self.assertEqual(self.ask('今年累计')['kpis'][3]['value'], .25)
        self.assertEqual(self.ask('近两个月收入')['kpis'][0]['value'], 175)

    def test_customer_codes_remain_separate_in_shares_and_detail_links(self):
        self.publish(('202601', '100', '0001', '金控', '产品甲'), ('202601', '300', '0002', '金控', '产品甲'),
                     ('202601', '600', '0003', '客户丙', '产品甲'))
        d = self.ask('客户编码0002收入占比')
        rows = d['chart']['composition']
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[0]['share'], .3)
        self.assertIn('0002', rows[0]['name'])
        query = parse_qs(urlsplit(rows[0]['detail_url']).query)
        self.assertEqual(query['customer_code'], ['0002'])
        self.assertEqual(analytics.sales('records', query)['total']['amount'], 300)
        self.assertEqual(analytics.drill(rows[0]['subject'])['kpis'][0]['value'], 300)
        with self.assertRaisesRegex(ValueError, '客户编码'):
            self.ask('金控收入')

    def test_thousands_and_fractional_cents(self):
        self.publish(('202601', '1,234.56'), ('202601', '-1,100.01'))
        self.assertEqual(analytics.summary()['month'], 134.55)
        for invalid in ('1,2,3', '1,23', '3,200.012', '1.2,3'):
            self.publish(('202601', invalid))
            with self.subTest(invalid), self.assertRaisesRegex(ValueError, 'CSV 第 2 行'):
                analytics.summary()

    def test_prior_only_entries_never_win_current_amount_questions(self):
        self.publish(('202512', '1', '0001', '旧客户', '旧产品'),
                     ('202601', '-120', '0002', '现客户', '现产品'))
        question = next(c for c in analytics.candidates() if c['id'] == 'product_name.mom.amount')
        self.assertEqual(question['value'], '现产品')
        item = analytics.drill(question['subject'])['chart']['composition'][0]
        self.assertEqual(item['name'], question['value'])
        self.assertEqual(item['cur'], -120)
