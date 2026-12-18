"""Check that the question, its numbers and the linked records use the same scope."""
import os
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app import analytics, offline
from app.server import api


class ReleaseSalesTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV='', XBOSS_MODEL=''))

    def ask(self, text):
        response = api('POST', 'analysis/follow', {}, {'text': text})
        return api('POST', 'drill', {}, {'subject': response['subject']})

    def test_chat_carries_each_selection_into_the_source_link(self):
        filters = dict(period_from='202611', period_to='202611', rep_office=['北京代表处', '上海代表处'])
        body = {'messages': [{'content': '本月收入'}], 'context': {'filters': filters}}
        reply = api('POST', 'chat', {}, body)
        query = parse_qs(urlsplit(reply['sources'][0]['url']).query)
        self.assertEqual(query['rep_office'], filters['rep_office'])
        self.assertEqual(api('GET', 'records', query, {})['total']['amount'], 203973906)
        self.assertIn('2.04 亿', reply['reply'])

    def test_identifiers_and_inclusive_amount_boundaries(self):
        self.assertEqual(self.ask('本月客户C0001收入')['kpis'][0]['value'], 1221618)
        contract = self.ask('本月合同XF2026110011金额')
        self.assertEqual(contract['kpis'][0]['value'], 546859)
        self.assertEqual(contract['detail_url'], 'contract.html?no=XF2026110011')
        contracts = self.ask('收入超过500万的合同')
        self.assertEqual(contracts['kpis'][0]['value'], 527894470)
        self.assertGreater(contracts['chart']['composition'][0]['cur'], 5000000)
        inclusive = self.ask('客户C0001单笔合同54.6859万以上')
        strict = self.ask('客户C0001单笔合同超过54.6859万')
        self.assertEqual(inclusive['kpis'][0]['value'] - strict['kpis'][0]['value'], 546859)
        for text in ['客户C9999收入', '合同号XF2026119999', '本月合同XF2025100011',
                     '收入超过500万的客户', '单笔合同超过500万且低于100万']:
            with self.subTest(text), self.assertRaises(ValueError):
                self.ask(text)

    def test_named_share_keeps_the_peer_group(self):
        highest = self.ask('本月哪个产品占比最高')
        product = self.ask('本月智算服务器占比')
        self.assertEqual(highest['chart']['metric'], 'share')
        self.assertEqual(highest['chart']['composition'][0]['name'], '液冷集群')
        self.assertEqual(product['kpis'], highest['kpis'])
        first = product['chart']['composition'][0]
        self.assertEqual(first['name'], '智算服务器')
        self.assertAlmostEqual(first['share'], 245148942 / 859872252)
        replies = analytics.answers(product)
        self.assertIn('28.51%', replies[0]['text'])
        self.assertTrue(offline.check(product['facts'], replies, '')[0])
        change = self.ask('北京设备收入占比变化')
        self.assertEqual(change['chart']['metric'], 'share_change')
        self.assertAlmostEqual(change['chart']['composition'][0]['share'], 57495005 / 68397269)
        customer = self.ask('本月客户C0001收入占比')
        self.assertAlmostEqual(customer['chart']['composition'][0]['share'], 1221618 / 859872252)

    def test_office_abbreviations_and_dates(self):
        self.assertEqual(self.ask('上海客户收入同比如何')['kpis'][0]['value'], 135576637)
        self.assertEqual(self.ask('北京设备收入环比')['kpis'][0]['value'], 57495005)
        self.assertEqual([p['period'] for p in self.ask('近三个月的销售额趋势')['chart']['trend']],
                         ['202609', '202610', '202611'])
        for text, start, end in [('10-11月收入', '202610', '202611'), ('今年上半年收入', '202601', '202606'),
                                 ('近三个月的销售额趋势', '202609', '202611')]:
            with self.subTest(text):
                self.assertEqual(self.ask(text)['subject']['filters'], dict(period_from=start, period_to=end))
        for text in ['北京与上海客户收入', '西北地区销售', '近0个月收入']:
            with self.subTest(text), self.assertRaises(ValueError):
                self.ask(text)

    def test_incomplete_comparison_is_missing_across_pages(self):
        filters = {'period_from': ['202411'], 'period_to': ['202501']}
        kpi = api('GET', 'kpi', filters, {})
        d = self.ask('2024年11月至2025年1月销售额同比')
        self.assertEqual(kpi['current']['amount'], d['kpis'][0]['value'])
        self.assertIsNone(d['kpis'][1]['value'])
        self.assertIsNone(kpi['previous'])
