"""Keep the follow-up filters, recommendation angle and time period independent."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app import analytics, flow, learning


class FollowTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV=''))
        self.enterContext(patch.object(learning, '_DB', Path(tmp.name) / 'learning.db'))
        learning.init(learning._DB)
        self.seed = next(c['subject'] for c in analytics.candidates() if 'rep_office' in c['subject']['filters']
                         and 'report_item_l2' in c['subject']['filters'])
        self.id = self.save(self.seed)

    def save(self, subject):
        d = analytics.drill(subject)
        return learning.store('test', d['subject'], d['title'], d['facts'], analytics.answers(d))

    def ask(self, text):
        return flow.follow('test', {'id': self.id, 'text': text})

    def test_preference_and_query(self):
        self.assertNotIn('subject', self.ask('恢复默认偏好'))
        self.ask('以后先看风险')
        self.assertEqual(learning.preference('test')['angle'], 'risk')
        response = self.ask('以后先看增长，再看哪些客户采购减少了')
        self.assertEqual(response['question'], '再看哪些客户采购减少了')
        self.assertEqual(response['subject']['filters'], self.seed['filters'])
        self.assertEqual(response['subject']['group'], 'customer_name')
        self.assertEqual(response['subject']['rule'], 'customer_name.mom.fall')
        self.assertEqual(self.ask('先看客户明细')['subject']['group'], 'customer_name')
        self.assertEqual(learning.preference('test')['angle'], 'growth')
        self.ask('恢复默认偏好')
        self.assertFalse(learning.preference('test')['angle'])

    def test_bare_queries_and_dates(self):
        query = flow.follow('test', {'text': '北京代表处'})
        self.assertEqual(query['subject']['filters']['rep_office'], '北京代表处')
        for text, start, end in [('今年累计', '202601', '202611'), ('2025-10收入', '202510', '202510'),
                                 ('上个月', '202610', '202610'), ('10月至11月', '202610', '202611'),
                                 ('2025年12月至2026年2月', '202512', '202602')]:
            with self.subTest(text):
                s = self.ask(text)['subject']
                self.assertEqual(s['filters'], dict(self.seed['filters'], period_from=start, period_to=end))

    def test_clear_child_filters(self):
        d = analytics.drill(self.seed)
        named = d['chart']['composition'][0]['subject']
        self.id = self.save(named)
        s = self.ask('所有客户的收入占比')['subject']
        self.assertEqual(s['filters'], self.seed['filters'])
        self.assertGreater(len(analytics.drill(s)['chart']['composition']), 1)
        self.assertIn('customer_name', self.ask('再看项目明细')['subject']['filters'])

    def test_no_fallback_to_wrong_period_or_office(self):
        for text in ['13月', '2026年13月收入', '2026年12月收入', '11月至10月', '西安代表处收入', '!!!',
                     '外面天气怎样', '设备收入和软件收入比较', '以后先看风险，再看13月收入']:
            with self.subTest(text), self.assertRaises(ValueError):
                self.ask(text)
        self.assertFalse(learning.preference('test')['angle'])


if __name__ == '__main__':
    unittest.main()
