"""公司级、代表处、档案和个人设置各自的上下文边界。全部使用隔离的虚构业务。"""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app import learning, local_ai, operations as op, ops_ai, ops_discovery as discover, ops_match, ops_query as query, ops_store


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

    def test_every_link_title_has_the_same_scope_and_both_verified_facts(self):
        cases = op.linked(self.scope)['cases']
        self.assertEqual(len(cases), 9)
        with patch.object(local_ai, 'generate', side_effect=AssertionError('unexpected model call')):
            for case in cases:
                with self.subTest(key=case['key']):
                    result = self.send(case['question'], mode='data', source='ledger', metric='revenue')
                    ctx = result['ops_context']
                    self.assertEqual((ctx['mode'], ctx['source']), ('links', case['key']))
                    self.assertNotIn('metric', ctx)
                    self.assertIn(f"{case['count']} 家同时触发", result['reply'])
                    for match in case['matches'][:5]:
                        self.assertIn(match['office'], result['reply'])
                        for fact in match['facts']:
                            self.assertIn(fact['headline'], result['reply'])
        questions = {case['key']: case['question'] for case in cases}
        self.assertIn('回款未达标', questions['kpi_orders.flow_run'])
        self.assertIn('从达标转为未达标', questions['flow_yoy.kpi_turn'])

    def test_opposite_or_unknown_conditions_cannot_silently_reuse_a_positive_filter(self):
        questions = (
            '哪些代表处收入达标还超支', '本月收入达标还超预算的是谁', '哪些代表处未超预算但收入未达标',
            '哪些代表处预算超支超过100万元而且收入未达标', '哪些代表处预算有结余且收入已达标',
            '订货没达标但回款达标', '订货未达标的代表处，回款完成率如何', '本月订货和回款都没达标',
            '订货未达标且回款连续低于收入', '回款达标但没有长期逾期的代表处',
            '本月回款未达标还有哪些长期逾期款', '回款没完成目标，账上有逾期款的代表处',
            '收入同比环比均上升，从达标转为未达标，还差多少', '收入同比环比均下降，未从达标转为未达标',
            '费用增加、收入上升，毛利能覆盖费用吗', '收入下降、回款下降，同时有哪些新增逾期',
            '回款不低于收入但有逾期款', '回款低于收入但没有逾期的代表处',
            '安庆同月联看', '同月联看安庆', '同月联看，北京和上海', '上海以外的同月联看',
            '同月联看，按部门看超预算但收入未达标', '近三个月超预算且收入未完成目标的代表处')
        with patch.object(local_ai, 'generate', side_effect=AssertionError('unsupported conditions must not be guessed')):
            for text in questions:
                with self.subTest(text=text):
                    result = self.send(text, office='北京代表处')
                    self.assertNotIn('ops_context', result, text)
                    self.assertNotIn('sources', result, text)
                    self.assertTrue(result['reply'])

    def test_same_month_links_keep_both_general_and_specific_followups(self):
        overall = self.send('同月联看')
        older = self.send('上月呢', overall)
        office = self.send('北京呢', older)
        self.assertEqual(office['ops_context']['period'], '202610')
        self.assertEqual(office['ops_context']['office'], '北京代表处')
        self.assertEqual(office['ops_context']['mode'], 'links')
        self.assertNotIn('source', office['ops_context'])
        self.assertNotIn('ops_context', self.send('安庆呢', office))
        selected = self.send('有哪些代表处超预算还收入不达标', overall)
        last = self.send('上月呢', selected)
        self.assertIn('0 家同时触发', last['reply'])
        current = self.send('这个月呢', last)
        self.assertIn('2 家同时触发', current['reply'])
        self.assertEqual(current['ops_context']['source'], 'budget_pressure.kpi_gap')
        self.assertNotIn('source', self.send('同月联看', current)['ops_context'])
        self.assertNotIn('ops_context', self.send('上月呢', mode='links', source='stale.filter'))

    def test_known_single_questions_do_not_gain_extra_conditions(self):
        for text, key in (
            ('哪些代表处预算有结余但收入没有完成目标', 'budget_room'),
            ('本月哪些代表处收入从达标转为未达标', 'kpi_turn'),
            ('哪些代表处回款达标但有逾期款', 'ar_cash'),
            ('哪些代表处订货达标但回款没完成目标', 'kpi_orders'),
            ('哪些代表处订货收入回款都没达标', 'kpi_all'),
            ('哪些项目既延期，又有逾期款未收', 'ar_projects'),
        ):
            with self.subTest(text=text):
                ctx = self.send(text)['ops_context']
                self.assertEqual(ctx.get('id'), key)
                self.assertNotEqual(ctx.get('mode'), 'links')

    def test_generated_question_must_not_invert_a_goal_or_overrun(self):
        base = dict(title='哪些代表处订货达标，回款未达标？', keywords=[])
        self.assertTrue(ops_match.valid_question('哪些代表处回款未达标但订货达标？', base))
        for question in ('哪些代表处订货未达标而回款达标？', '哪些代表处订货达标且回款达标？'):
            self.assertFalse(ops_match.valid_question(question, base))
        base = dict(title='超预算的同时，收入距目标还差多少？', keywords=[])
        self.assertFalse(ops_match.valid_question('未超预算的同时，收入距目标还差多少？', base))
        questions = {row['key']: dict(title=row['question'], keywords=[]) for row in op.linked(self.scope)['cases']}
        for key, short, valid in (
            ('kpi_orders.flow_run', '订货达标，回款比收入少多少？', '订货达标，回款未达标，连续三月回款低于收入多少？'),
            ('flow_yoy.kpi_turn', '收入同比环比都下降，离目标还差多少？', '收入同比环比下降，刚转为未达标还差多少？'),
        ):
            self.assertFalse(ops_match.valid_question(short, questions[key]))
            self.assertTrue(ops_match.valid_question(valid, questions[key]))


if __name__ == '__main__':
    unittest.main()
