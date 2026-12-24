"""End-to-end operating logic on a private disposable workspace. No real model or user data."""
import base64
import csv
from datetime import datetime, timedelta
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from app import learning, local_ai, meetings, operations as op, ops_api, ops_query, ops_store


class Workspace(unittest.TestCase):
    def setUp(self):
        self.work = TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.enterContext(patch.dict(os.environ, XBOSS_SALES_CSV='', XBOSS_MODEL=''))
        self.enterContext(patch.object(local_ai, 'MODEL', ''))
        db = Path(self.work.name) / 'workspace.db'
        self.enterContext(patch.object(learning, '_DB', db))
        self.clock = self.enterContext(patch.object(learning, '_now'))
        self.clock.return_value = datetime(2026, 12, 20, 10, 30, tzinfo=learning._SHANGHAI)
        learning.init(db)
        self.uid = 'chair'
        meta = ops_store.current()
        self.scope = dict(period=meta['latest'], office='', revision=meta['revision'])
        self.addCleanup(meetings._PREVIEWS.clear)

    def feed(self, uid='', **params):
        return op.feed(uid or self.uid, params)

    def ask(self, text, **fields):
        return ops_query.query(self.uid, dict(fields, text=text))

    def import_csv(self, content):
        f = dict(name='经营月报.csv', base64=base64.b64encode(content.encode()).decode())
        r = ops_store.preview(dict(files=[f], uid=self.uid))
        self.assertTrue(r['ok'], r.get('errors'))
        return ops_store.commit(dict(token=r['token'], uid=self.uid))['current']

    @staticmethod
    def by_id(feed):
        return {q['id']: q for q in feed['questions']}


class Ranking(Workspace):
    def test_filtered_feed_keeps_meaning_under_focus_and_mute(self):
        initial = self.feed()
        self.assertEqual((initial['size'], initial['available']), (60, 60))
        self.assertEqual(len({self.by_id(initial)[k]['topic'] for k in initial['ordered'][:6]}), 6)
        key = 'project_delay'
        op.focus(self.uid, {'id': key, 'state': 'watch'})
        watched = self.feed()
        self.assertLess(watched['ordered'].index(key), initial['ordered'].index(key))
        self.assertEqual(self.by_id(watched)[key]['headline'], self.by_id(initial)[key]['headline'])
        op.focus(self.uid, {'id': key, 'state': 'mute'})
        muted = self.feed()
        self.assertNotIn(key, muted['ordered'])
        self.assertFalse(any(key in (p['first'], p['next']) for p in muted['connections']))
        self.assertEqual(self.by_id(muted)[key]['focus'], 'mute')
        self.assertEqual(initial, self.feed('other'))
        op.focus(self.uid, {'id': key, 'state': ''})
        self.assertEqual(initial, self.feed())

    def test_growth_and_material_risk_both_on_first_screen(self):
        self.ask('以后先看增长')
        result = self.feed()
        indexed = self.by_id(result)
        self.assertEqual([indexed[k]['tone'] for k in result['ordered'][:2]], ['gain', 'risk'])
        self.assertIn('先看增长', indexed[result['ordered'][0]]['why'])
        self.ask('以后先看风险')
        self.assertEqual(indexed[self.feed()['ordered'][0]]['tone'], 'risk')
        self.ask('恢复默认偏好')
        self.assertEqual(self.feed('other')['ordered'], self.feed()['ordered'])

    def test_yesterday_interest_does_not_change_same_day(self):
        initial = self.feed()
        k = initial['ordered'][20]
        items = [{'item': k, 'kind': a, 'dim': self.by_id(initial)[k]['topic']}
                 for a in ('expose', 'click', 'ask', 'drill') * 3]
        learning.events({'uid': self.uid, 'items': items})
        self.assertEqual(initial, self.feed())
        self.clock.return_value += timedelta(days=1)
        tomorrow = self.feed()
        self.assertLess(tomorrow['ordered'].index(k), 20)
        self.assertTrue(any('近期' in w for w in self.by_id(tomorrow)[k]['why']))
        self.assertEqual(initial['ordered'], self.feed('other')['ordered'])

    def test_only_two_comparable_dates_give_transition(self):
        self.assertFalse(any(q['transition'] for q in self.feed(period='202401')['questions']))
        f = self.feed()
        self.assertEqual(sum(q['transition'] == 'new' for q in f['questions']), 7)
        current = self.by_id(f)
        prior = self.by_id(self.feed(period='202610'))
        for k, q in current.items():
            if q['transition']:
                self.assertEqual(q['prior'], prior[k]['headline'])
                self.assertTrue(prior[k]['available'] and q['available'])
                self.assertEqual(q['transition'], 'clear' if q['tone'] != 'risk' else
                                 'ongoing' if prior[k]['tone'] == 'risk' else 'new')
        self.import_csv('月份,代表处,预算,费用\n202609,华东,100,89\n202611,华东,100,120')
        q = self.by_id(self.feed())['budget_pressure']
        self.assertEqual(q['tone'], 'risk')
        self.assertFalse(q['transition'])

    def test_followup_bound_to_version_month_office_and_user(self):
        fields = dict(self.scope, office='北京代表处', id='budget_pressure', state='open',
                      note='核对支出清单', due='2026-12-28')
        op.task(self.uid, fields)
        f = self.feed(office=fields['office'])
        self.assertEqual(self.by_id(f)['budget_pressure']['task']['note'], fields['note'])
        self.assertEqual(len(f['tasks']), 1)
        self.assertIsNone(self.by_id(self.feed())['budget_pressure']['task'])
        self.assertIsNone(self.by_id(self.feed(office=fields['office'], period='202610'))['budget_pressure']['task'])
        self.assertEqual(self.feed('other')['tasks'], [])
        for edit in ({'due': '2026-02-29'}, {'state': 'sent'}, {'revision': ''}, {'id': 'untrusted'}):
            with self.assertRaises(ValueError):
                op.task(self.uid, dict(fields, **edit))
        current = self.import_csv('月份,代表处,预算,费用\n202611,北京代表处,100,99')
        self.assertFalse(self.feed()['tasks'])
        with self.assertRaisesRegex(ValueError, '更新'):
            op.task(self.uid, fields)
        ops_store.restore({'base': current['revision'], 'revision': fields['revision']})
        op.task(self.uid, dict(fields, state='done'))
        self.assertEqual(self.feed()['tasks'][0]['state'], 'done')
        op.task(self.uid, dict(fields, state='remove'))
        self.assertFalse(self.feed()['tasks'])


class Handover(Workspace):
    header = '月份,代表处,预算,费用\n'

    def setUp(self):
        super().setUp()
        self.base = self.import_csv(self.header + '202609,华东,100,117\n202610,华东,100,110')['revision']
        self.item = dict(period='202610', revision=self.base, office='华东', id='budget_pressure',
                         note='私有事项，复核付款凭证', state='open', due='2026-11-18')
        op.task(self.uid, self.item)
        op.task('other', self.item)
        op.task(self.uid, dict(self.item, state='done', period='202609', note='已处理'))
        op.task(self.uid, dict(self.item, period='202609', office='', note='九月全公司'))

    def prepare(self, month='202611', mode='months'):
        data = self.header + month + ',华东,100,95'
        f = dict(name='十一月.csv', base64=base64.b64encode(data.encode()).decode())
        report = ops_store.preview(dict(uid=self.uid, base=self.base, mode=mode, files=[f]))
        self.assertTrue(report['ok'], report.get('errors'))
        self.assertNotIn('私有事项', str(report))
        return report

    def adopt(self, preview, **options):
        checks = [g['check'] for g in preview['review']['groups'] if g['check']]
        version = ops_store.commit(dict(uid=self.uid, token=preview['token'], checks=checks, reason='测试重报', **options))
        self.assertNotIn('私有事项', str(version))
        return version['current']['revision']

    def test_unmodified_earlier_months_only_and_only_by_consent(self):
        report = self.prepare()
        self.assertEqual(report['carry_count'], 2)
        before = [t for t in self.feed()['tasks'] if t['state'] == 'open']
        new = self.adopt(report, carry=True)
        self.assertCountEqual(self.feed()['tasks'], before)
        self.assertFalse(self.feed('other')['tasks'])
        op.task(self.uid, dict(self.item, revision=new, state='done'))
        ops_store.restore(dict(base=new, revision=self.base))
        self.assertEqual(len(self.feed()['tasks']), 3)
        self.assertCountEqual([t for t in self.feed()['tasks'] if t['state'] == 'open'], before)
        self.adopt(self.prepare())
        self.assertFalse(self.feed()['tasks'])

    def test_restatement_cannot_copy_tasks_with_affected_baselines(self):
        self.assertEqual(self.prepare('202609')['carry_count'], 0)
        report = self.prepare('202610')
        self.assertEqual(report['carry_count'], 1)
        self.adopt(report, carry=True)
        self.assertEqual([t['note'] for t in self.feed()['tasks']], ['九月全公司'])

    def test_changed_draft_or_replacement_cannot_inherit(self):
        draft = self.prepare()
        op.task(self.uid, dict(self.item, note='更新后的事项'))
        for report in [draft, self.prepare(mode='replace')]:
            with self.assertRaisesRegex(ValueError, '重新预览'):
                self.adopt(report, carry=True)
            self.assertEqual(self.base, ops_store.current()['revision'])
        self.assertEqual(len(self.feed()['tasks']), 3)


class Evidence(Workspace):
    def test_scope_transaction_no_silent_bookmark_rebase(self):
        for values in ({'period': '202612'}, {'period': '2026Q4'}, {'office': '未知'}, {'revision': 'lost'}):
            with self.assertRaises(ValueError):
                self.feed(**values)
        body = dict(self.scope, id='budget_pressure', source='ledger', key='北京代表处')
        self.import_csv('月份,代表处,预算,费用\n202611,北京代表处,100,99')
        for check in (op.scope, op.entity, op.evidence, op.changes, op.linked,
                      lambda b: op.feed(self.uid, b), lambda b: op.detail(self.uid, b),
                      lambda b: op.brief(self.uid, b), lambda b: self.ask('继续看收入', **b)):
            with self.assertRaisesRegex(ValueError, '更新'):
                check(body)

    def test_source_rows_and_filtered_exports_have_same_scope(self):
        for k in ('ar_projects', 'flow_yoy', 'kpi_ytd', 'project_shift', 'budget_pressure'):
            q = op.detail(self.uid, dict(id=k))['question']
            self.assertNotIn('evidence', q)
            self.assertEqual(q['evidence_count'], sum(q['sources'].values()))
            for key, n in q['sources'].items():
                args = dict(self.scope, id=k, source=key, limit=2)
                details = op.evidence(args)
                self.assertEqual(n, details['count'])
                self.assertLessEqual(len(details['rows']), 2)
                rows = list(csv.reader(io.StringIO(op.evidence(args, export=True).decode('utf-8-sig'))))
                self.assertEqual(len(rows), n+1)
                self.assertEqual(rows[1][:-2], details['rows'][0]['values'])
            answer = op.evidence(dict(id=k, source='result'))
            self.assertEqual(answer['count'], q['table']['count'])
            self.assertEqual(answer['rows'], q['table']['rows'])
        one = dict(self.scope, id='budget_pressure', source='ledger', q='北京')
        self.assertEqual(len(op.evidence(one)['rows']), 1)
        self.assertNotIn('上海', op.evidence(one, export=True).decode('utf-8-sig'))
        with self.assertRaisesRegex(ValueError, '未参与'):
            op.evidence(dict(one, source='projects'))

    def test_formula_like_csv_and_text_are_neutralized(self):
        values = ['=1+2', '+code', '  @finance', '－text', '-112.23', '30%', '正常记录']
        out = op._csv(['列'], ([v] for v in values))
        rows = [r[0] for r in csv.reader(io.StringIO(out.decode('utf-8-sig')))][1:]
        self.assertEqual(rows[:4], ["'" + s for s in values[:4]])
        self.assertEqual(rows[4:], values[4:])

    def test_matching_project_and_invoice_require_same_period_and_office(self):
        args = dict(self.scope, source='projects', key='AI-024')
        history = op.entity(args)
        self.assertTrue(history['current'])
        self.assertEqual(history['rows'][0]['office'], '深圳代表处')
        self.assertTrue(history['linked'])
        for invoice in history['linked']:
            self.assertIn('AI-024', [r['key'] for r in op.entity(dict(self.scope, **invoice))['linked']])
        with self.assertRaisesRegex(ValueError, '没有该记录'):
            op.entity(dict(args, office='北京代表处'))
        with self.assertRaises(ValueError):
            op.entity(dict(args, key='AI-02'))
        older = op.entity(dict(args, period='202401'))
        self.assertTrue(all(r['period'] <= '202401' for r in older['rows']))

    def test_indicator_changes_do_not_round_small_movements_to_zero(self):
        self.import_csv('月份,代表处,订货额,收入,回款,费用,预算\n'
                        '202610,东部,1000000,1000000,100,10,10\n'
                        '202611,东部,1000000.01,999999.99,120,10,10')
        changes = {r['label']: r['change'] for r in self.feed()['indicators']}
        self.assertEqual(changes, {'订货': '<0.01%', '收入': '>−0.01%', '回款': '+20.00%', '费用': '0.00%'})

    def test_monthly_comparison_requires_just_two_snapshots(self):
        args = dict(id='kpi_turn', period='202402')
        detail = op.detail(self.uid, args)
        self.assertFalse(detail['previous'])
        self.assertEqual(detail['changes']['counts'], {'new': 0, 'ongoing': 5, 'clear': 3})
        changes = op.changes(dict(args, state='clear'))
        self.assertEqual(changes['count'], 3)
        self.assertTrue(all(r['state'] == 'clear' for r in changes['rows']))
        lines = op.changes(dict(args, state='clear'), export=True).decode('utf-8-sig').splitlines()
        self.assertEqual(len(lines), 4)
        with self.assertRaises(ValueError):
            op.changes(dict(args, state='finished'))

    def test_pair_results_are_local_independent_of_sheet_order(self):
        f = self.feed()
        self.assertIn('project_delay.ar_projects', {p['key'] for p in f['connections']})
        pairs = op.linked(self.scope)
        self.assertEqual((len(pairs['cases']), pairs['count'], pairs['matches']), (9, 8, 14))
        for case in pairs['cases']:
            self.assertLessEqual(case['count'], case['comparable'])
            for row in case['matches']:
                for fact in row['facts']:
                    q = op.detail(self.uid, dict(self.scope, office=row['office'], id=fact['id']))['question']
                    self.assertEqual((q['headline'], q['tone']), (fact['headline'], 'risk'))
        data = op._snapshot(self.scope['revision'])
        reversed_rows = {**data, **{t: list(reversed(data[t])) for t in op.KEYS}}
        op._pair_stats.cache_clear()
        with patch.object(op, '_snapshot', return_value=reversed_rows):
            try:
                shuffled = self.feed()['connections']
                fields = lambda rows: [(r['key'], r['office']) for r in rows]
                self.assertEqual(fields(shuffled), fields(f['connections']))
            finally:
                op._pair_stats.cache_clear()


class PersonalMeetings(Workspace):
    text = '本周预算出现超支，关注费用管控。核查固定码项目延期风险。追踪客户逾期款。'

    def test_only_selected_business_excerpt_persisted_by_user(self):
        body = dict(text=self.text, title='管理例会', uid=self.uid, date='2026-12-01')
        before = self.feed()
        draft = meetings.preview(body)
        self.assertGreaterEqual(len(draft['items']), 2)
        selected = [draft['items'][0]['id']]
        args = dict(uid=self.uid, token=draft['token'], selected=selected)
        self.assertEqual(self.feed(), before)
        for bad in ({'uid': 'stranger'}, {'selected': []}, {'selected': ['forged']}):
            with self.assertRaises(ValueError):
                meetings.save(dict(args, **bad))
        stored = meetings.save(args)['meeting']
        self.assertEqual(stored['items'], [draft['items'][0]])
        with self.assertRaisesRegex(ValueError, '失效'):
            meetings.save(args)
        k = stored['items'][0]['question_id']
        q = self.by_id(self.feed())[k]
        self.assertEqual(q['note']['scope'], 'personal')
        self.assertIn('会议关注', q['why'])
        self.assertEqual(self.by_id(before)[k]['headline'], q['headline'])
        self.assertEqual(meetings.saved('other')['meetings'], [])
        with learning._db() as db:
            saved = db.execute('SELECT payload FROM ops_meetings').fetchone()[0]
        self.assertNotIn(draft['items'][1]['quote'], saved)
        self.assertNotIn(draft['token'], saved)
        self.assertNotIn(self.text, saved)
        meetings.remove(dict(uid=self.uid, id=stored['id']))
        self.assertEqual(self.feed(), before)

    def test_guide_is_separate_hideable_and_never_assumed_in_import(self):
        self.assertEqual(len(meetings.saved(self.uid, True)['meetings'][0]['items']), 6)
        meetings.remove(dict(uid=self.uid, id=meetings._GUIDE))
        self.assertFalse(meetings.saved(self.uid, True)['meetings'])
        self.assertTrue(meetings.saved('other', True)['meetings'])
        meetings.remove(dict(uid=self.uid), restore=True)
        self.assertTrue(meetings.saved(self.uid, True)['meetings'])
        self.import_csv('月份,代表处,预算,费用\n202611,华东,100,120')
        notes = ops_api.dispatch('GET', 'meetings', {}, {}, self.uid)
        self.assertFalse(notes['meetings'])
        self.assertFalse(any(q['note'] for q in self.feed()['questions']))

    def test_preview_expiry_and_deduplication(self):
        text = dict(uid=self.uid, text=self.text)
        draft = meetings.preview(text)
        with patch('app.meetings.time.monotonic', return_value=10**15):
            with self.assertRaisesRegex(ValueError, '失效'):
                meetings.save(dict(uid=self.uid, token=draft['token'], selected=['0']))
        for i in (0, 1):
            draft = meetings.preview(text)
            meetings.save(dict(uid=self.uid, token=draft['token'], selected=[str(i)]))
        rows = meetings.saved(self.uid)['meetings']
        self.assertEqual(len(rows), 1)
        self.assertEqual(len(rows[0]['items']), 2)


if __name__ == '__main__':
    unittest.main()
