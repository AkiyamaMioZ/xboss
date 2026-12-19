"""公司级、代表处、档案和个人设置各自的上下文边界。全部使用隔离的虚构业务。"""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app import learning, local_ai, operations as op, ops_ai, ops_discovery as discover, ops_query as query, ops_store


class Conversation(unittest.TestCase):
    uid = 'scope-qa'

    def setUp(self):
        self.enterContext(patch.dict('os.environ', XBOSS_SALES_CSV=''))
        self.enterContext(patch.object(local_ai, 'MODEL', ''))
        self.enterContext(patch.object(learning, '_DB', Path(self.enterContext(TemporaryDirectory())) / 'utterance.db'))
        learning.init(learning._DB)
        self.meta = ops_store.current()
        self.scope = {'revision': self.meta['revision'], 'period': self.meta['latest']}

    def send(self, message, prior=None, **state):
        return query.chat(dict(uid=self.uid, context=dict(page='insights.html', page_state=dict(self.scope, **state)),
                               messages=[dict(content=message)], previous=(prior or {}).get('ops_context')))

    def test_why_keeps_canonical_facts_and_does_not_wait_for_a_model(self):
        with patch.object(local_ai, 'generate', side_effect=AssertionError('unexpected model call')):
            reply = self.send('为什么？下一步怎么查', office='深圳代表处', id='ar_projects')
        self.assertIn('单凭台账无法确认原因', reply['reply'])
        self.assertIn('AI-024', reply['reply'])
        self.assertTrue(reply['analysis'])
        query_fields = parse_qs(urlsplit(reply['sources'][0]['url']).query)
        for k, v in dict(self.scope, office='深圳代表处', id='ar_projects', view='analysis').items():
            self.assertEqual(query_fields[k], [v])

    def test_entity_then_previous_period_inherits_only_the_same_key(self):
        first = self.send('AI-024这个项目怎么样')
        self.assertIn('逾期余额', first['reply'])
        for text in ('为什么', '如何改善', '再深入分析一下', '这些单据呢'):
            second = self.send(text, first)
            self.assertEqual(second['ops_context']['key'], 'AI-024')
            self.assertFalse(second['analysis'])
        last = self.send('上月呢', first)
        self.assertEqual(last['ops_context']['period'], '202610')
        self.assertIn('82%', last['reply'])
        not_found = self.send('换成北京', last)
        self.assertIn('找不到', not_found['reply'])
        self.assertNotIn('sources', not_found)
        self.assertIn('没有分摊', self.send('AI-024的收入', first)['reply'])

    def test_different_page_or_version_breaks_conversation_scope(self):
        first = self.send('AI-024的进度', id='project_delay')
        new_page = self.send('为什么', first, id='budget_pressure', office='北京代表处')
        self.assertNotIn('AI-024', new_page['reply'])
        self.assertEqual(new_page['ops_context']['office'], '北京代表处')
        self.assertNotIn('key', new_page['ops_context'])
        first['ops_context']['revision'] = 'ops-ended'
        rejected = self.send('上月呢', first, id='project_delay')
        self.assertNotIn('ops_context', rejected)
        self.assertIn('更新', rejected['reply'])

    def test_mixed_preference_is_scoped_and_saved_only_after_a_valid_query(self):
        result = self.send('以后先看增长，再看北京回款多少')
        self.assertEqual(result['ops_context']['office'], '北京代表处')
        self.assertEqual(result['ops_context']['metric'], 'cash')
        self.assertIn('已设置', result['reply'])
        pref = learning.preference(self.uid)
        self.assertEqual(pref['angle'], 'growth')
        self.assertNotIn('北京', pref['note'])
        self.assertNotEqual(pref, learning.preference('other'))
        for text in ('以后先看风险，再看天津代表处的回款', '以后先看风险还是增长',
                     '以后不要先看风险', '以后先看风险，再看员工绩效'):
            self.assertNotIn('ops_context', self.send(text))
            self.assertEqual(learning.preference(self.uid), pref, text)
        self.assertTrue(self.send('恢复默认偏好')['refresh'])
        self.assertFalse(learning.preference(self.uid)['angle'])

    def test_conversation_does_not_save_query_text_in_behavior(self):
        result = self.send('我只想问一下北京代表处本月收入是多少')
        self.assertIn('北京代表处', result['reply'])
        with learning._db() as cx:
            details = [r['detail'] for r in cx.execute('SELECT detail FROM behavior')]
        self.assertTrue(details)
        self.assertFalse(any(details))

    def test_single_record_association_is_structured_and_rechecked(self):
        args = dict(self.scope, source='projects', key='AI-024')
        project = op.entity(args)
        self.assertTrue(project['association'].startswith('按固定码关联'))
        self.assertIn(project['association'], project['record'])
        invoice = op.entity(dict(self.scope, **project['linked'][0]))
        self.assertTrue(invoice['association'].startswith('未收余额'))
        self.assertIn('AI-024', [r['key'] for r in invoice['linked']])

    def test_model_can_only_select_an_existing_same_office_pair(self):
        feed = op.feed(self.uid, {})
        pool = op._pair_stats(str(learning._DB), self.meta['revision'], self.meta['latest'], '')[3]
        weights = {k: 1 / (i + 1) for i, k in enumerate(feed['ordered'])}
        draft = discover.propose(pool, weights, op._STANDARD)
        self.assertGreater(len(draft['choices']), 1)
        for invalid in (True, -1, len(draft['choices']), {}, None, '1', 0.5):
            self.assertIsNone(discover.resolve(draft, invalid))
        with patch.object(local_ai, 'generate', return_value={'more': 0, 'office': '虚构', 'facts': ['虚构']}) as model:
            signal = ops_ai._daily([], {}, [], draft)['discovery']
            rows = model.call_args.args[1]['延伸提问']
            self.assertTrue(all(set(row) == {'编号', '观察', '追问'} for row in rows))
        self.assertEqual(signal['office'], draft['office'])
        self.assertNotIn('虚构', repr(signal))
        for i in range(len(draft['choices'])):
            row = discover.resolve(draft, i)
            a, b = row['first'], row['next']
            self.assertNotIn(frozenset((a, b)), op._STANDARD)
            self.assertNotEqual(op.CATALOG[a]['topic'], op.CATALOG[b]['topic'])
            for left, right in ((a, b), (b, a)):
                q = op.detail(self.uid, dict(self.scope, office=row['office'], id=left, also=right))
                card = q['discovery']
                self.assertEqual(card['facts'][0]['headline'], q['question']['headline'])
                self.assertEqual(q['question']['tone'], 'risk')
        self.assertIsNone(op.detail(self.uid, dict(self.scope, id=a, also=b))['discovery'])
        self.assertIsNone(op.detail(self.uid, dict(self.scope, id=a, also=a, office=row['office']))['discovery'])
        self.assertIsNone(discover.build(row['office'], {}, a, b, set()))
        self.assertIsNone(discover.propose(pool, {a: 1}, op._STANDARD))

    def test_muted_or_positive_signal_is_not_eligible_for_exploration(self):
        offices = op._pair_stats(str(learning._DB), self.meta['revision'], self.meta['latest'], '')[3]
        for office, signals in offices.items():
            for k, q in signals.items():
                self.assertEqual(q['tone'], 'risk', (office, k))
                self.assertTrue(q['available'])
        k = 'budget_pressure'
        op.focus(self.uid, dict(id=k, state='mute'))
        with patch.object(ops_ai, 'job') as job:
            op.brief(self.uid, {})
            draft = job.call_args.args[-1]
            self.assertNotIn(k, draft['active'])
            self.assertTrue(all(k not in pair for pair in draft['choices']))


if __name__ == '__main__':
    unittest.main()
