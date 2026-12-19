"""月末对象预警复核。只用手算样本和内存演示数据。"""
from collections import Counter
from copy import deepcopy
import json
import sqlite3
import unittest

from app import ops_changes, ops_store
from app.ops_changes import compare


def _pair(key='甲处', source='ledger', office='甲处', old=None, now=None, **both):
    common = dict(office=office, **both)
    common[{'ledger': 'office', 'projects': 'code', 'receivables': 'invoice'}[source]] = key
    return [dict(common, period='202401', **(old or {})), dict(common, period='202402', **(now or {}))]


def _project(code, old=None, now=None, **fields):
    return _pair(code, 'projects', old=old, now=now, stage='交付', **fields)


def _invoice(key, old=None, now=None, **fields):
    return _pair(key, 'receivables', old=old, now=now,
                 **dict(dict(amount=10000, paid=0, due='2024-01-30'), **fields))


def _compare(qid, office='', **data):
    return compare(data, '202402', office, qid)


def _states(result):
    return {r['key']: r['state'] for r in result['rows']}


class BusinessChanges(unittest.TestCase):
    def test_unsupported_empty_stale_and_zero_matches_are_distinct(self):
        data = {'ledger': _pair(expense=99, budget=100)}
        self.assertIsNone(compare(data, '202402', '', 'budget_ytd'))
        self.assertIsNone(compare(data, '202402', '乙处', 'budget_pressure'))
        self.assertIsNone(compare(data, '202401', '', 'budget_pressure'))
        self.assertIsNone(compare(data, '', '', 'budget_pressure'))
        result = compare(data, '202402', '', 'budget_pressure')
        self.assertEqual(result['rows'], [])
        self.assertEqual(result['counts'], {'new': 0, 'ongoing': 0, 'clear': 0})
        self.assertIn('可比1家', result['coverage'])
        data['ledger'][0]['period'] = '202312'
        self.assertIsNone(compare(data, '202402', '', 'budget_pressure'))

    def test_year_boundary_missing_offices_and_small_and_large_overruns(self):
        rows = (_pair('甲处', budget=100, old=dict(expense=90), now=dict(expense=101))
                + _pair('乙处', budget=200, expense=250)
                + _pair('丙处', budget=0, old=dict(expense=31), now=dict(expense=0))
                + _pair('丁处', budget=100, old=dict(expense=101), now=dict(expense=None))
                + _pair('戊处', budget=0, expense=200)[:1]
                + _pair('己处', budget=0, expense=200)[1:])
        rows = [dict(r, period={'202401': '202312', '202402': '202401'}[r['period']]) for r in rows]
        rows.append(dict(period='202402', office='甲处', budget=0, expense=999999))
        data = {'ledger': rows}
        report = compare(data, '202401', '', 'budget_pressure')
        self.assertEqual(report['previous'], '202312')
        self.assertEqual(report['keyLabel'], '代表处')
        self.assertEqual(report['source'], 'ledger')
        self.assertIn('可比3家', report['coverage'])
        self.assertIn('缺期', report['coverage'])
        self.assertEqual(_states(report), {'甲处': 'new', '乙处': 'ongoing', '丙处': 'clear'})
        self.assertEqual(report['rows'][0]['after'], '超支0.01元')
        self.assertEqual(_states(compare(data, '202401', '', 'budget_base')), {'丙处': 'clear'})
        self.assertEqual(_states(compare(data, '202401', '乙处', 'budget_pressure')), {'乙处': 'ongoing'})

    def test_positive_targets_only_and_no_premature_rounding(self):
        rows = (_pair('甲处', revenue_target=100000000, old=dict(revenue=100000000), now=dict(revenue=99999999))
                + _pair('乙处', revenue=0, old=dict(revenue_target=1), now=dict(revenue_target=0))
                + _pair('丙处', revenue=0, old=dict(revenue_target=None), now=dict(revenue_target=1)))
        for k in ('kpi_gap', 'kpi_turn'):
            result = _compare(k, ledger=rows)
            self.assertEqual(_states(result), {'甲处': 'new'})
            self.assertIn('目标非正', result['coverage'])
            self.assertEqual(result['rows'][0]['after'], '收入完成<100%，差0.01元')
        self.assertIsNone(_compare('kpi_gap', '乙处', ledger=rows))

    def test_combined_conditions_recheck_every_field_and_threshold(self):
        rows = _pair(orders=100, order_target=100, revenue=80, revenue_target=120, cash_target=70,
                     gross_profit=70, budget=100, old=dict(cash=70, expense=100), now=dict(cash=-10, expense=70))
        for k, state in [('kpi_orders', 'new'), ('roi_margin', 'clear'), ('flow_cash', 'ongoing'),
                         ('budget_room', 'new')]:
            with self.subTest(k=k):
                self.assertEqual(_states(_compare(k, ledger=rows)), {'甲处': state})
        self.assertFalse(_compare('kpi_all', ledger=rows)['rows'])
        rows[1]['orders'] = 70
        self.assertEqual(_states(_compare('kpi_all', ledger=rows)), {'甲处': 'new'})
        self.assertEqual(_states(_compare('flow_orders', ledger=rows)), {'甲处': 'new'})
        rows[1]['cash_target'] = 0
        self.assertIsNone(_compare('kpi_all', ledger=rows))
        self.assertIsNone(_compare('kpi_orders', ledger=rows))

    def test_same_code_in_different_offices_or_a_different_case_never_matches(self):
        moved = _project('AI-024', plan_date='2024-01-01', now=dict(office='乙处'))
        renamed = _project('AI-025', plan_date='2024-01-01', now=dict(code='ai-025'))
        removed = _project('AI-026', plan_date='2024-01-01')[:1]
        added = _project('AI-027', plan_date='2024-01-01')[1:]
        rows = moved + renamed + removed + added
        for office in ('', '甲处', '乙处'):
            self.assertIsNone(_compare('project_delay', office, projects=rows))
        pair = _project('AI-028', plan_date='2024-01-01')
        self.assertEqual(_states(_compare('project_delay', projects=rows + pair)), {'AI-028': 'ongoing'})

    def test_same_business_snapshot_deduplicates_conflicts_invalidate_the_comparison(self):
        rows = _invoice('001')
        rows += [dict(r, sheet='重复', row=77) for r in rows]
        self.assertEqual(_compare('ar_overdue', receivables=rows)['counts']['ongoing'], 1)
        rows[-1]['paid'] = 10000
        self.assertIsNone(_compare('ar_overdue', receivables=rows))

    def test_february_delay_slippage_completion_and_missing_plan_are_different(self):
        rows = (_project('A', plan_date='2024-01-31')
                + _project('B', plan_date='2024-01-29', now=dict(stage='完成', plan_date=None))
                + _project('C', plan_date='2024-01-30', now=dict(plan_date='2024-02-29'))
                + _project('D', plan_date='2024-01-30', now=dict(plan_date=None))
                + _project('E', plan_date='2024-01-30', now=dict(stage=None)))
        result = _compare('project_delay', projects=rows)
        self.assertEqual(result['keyLabel'], '固定码')
        self.assertEqual(_states(result), {'A': 'new', 'B': 'clear', 'C': 'clear'})
        self.assertEqual(result['rows'][0]['after'], '交付 · 延期29天')
        self.assertEqual(result['rows'][1]['after'], '已完成')
        self.assertIn('计划2024-02-29', result['rows'][2]['after'])

    def test_risk_blank_placeholder_and_absent_do_not_clear_a_previous_risk(self):
        rows = (_project('A', risk='无风险', now=dict(risk='履约待确认'))
                + _project('B', risk='客户待确认', now=dict(risk='验收材料待补'))
                + _project('C', risk='合同待确认', now=dict(risk='正常'))
                + _project('D', risk='付款待确认', now=dict(stage='完成', risk=None))
                + _project('E', risk='付款待确认', now=dict(risk=' '))
                + _project('F', risk='付款待确认', now=dict(risk='—'))
                + _project('G', risk=None, now=dict(risk='交付受阻'))
                + _project('H', risk='计划待确认')[:1])
        result = _compare('project_risk', projects=rows)
        self.assertEqual(_states(result), {'A': 'new', 'B': 'ongoing', 'C': 'clear', 'D': 'clear'})
        self.assertIn('风险未填', result['coverage'])
        self.assertIn('验收材料待补', result['rows'][1]['after'])

    def test_project_advance_days_and_exact_acceptance_thresholds(self):
        rows = (_project('A', updated='2024-01-01')
                + _project('B', updated='2024-01-30')
                + _project('C', old=dict(stage='验收', progress=89.999, updated='2024-01-01'),
                           now=dict(stage='验收', progress=90, updated='2024-02-15'))
                + _project('D', old=dict(stage='验收', progress=91, updated='2024-01-17'),
                           now=dict(stage='验收', progress=92, updated='2024-02-16')))
        self.assertEqual(_states(_compare('project_stale', projects=rows)), {'A': 'new'})
        result = _compare('project_accept', projects=rows)
        self.assertEqual(_states(result), {'C': 'new', 'D': 'clear'})
        self.assertIn('<90%', result['rows'][0]['before'])
        self.assertIn('90% · 14天', result['rows'][0]['after'])

    def test_only_exact_invoice_numbers_with_open_balances_and_positive_lateness(self):
        rows = (_invoice('001', due='2024-01-31')
                + _invoice('002', now=dict(paid=10000))
                + _invoice('003', now=dict(paid=1))
                + _invoice('004', now=dict(due='2024-02-29'))
                + _invoice('005', now=dict(office='乙处'))
                + _invoice('006', old=dict(paid=10000))
                + _invoice('007')[:1]
                + _invoice('008')[1:])
        result = _compare('ar_overdue', receivables=rows)
        self.assertEqual(result['keyLabel'], '单据号')
        self.assertEqual(_states(result), {'001': 'new', '002': 'clear', '003': 'ongoing',
                                           '004': 'clear', '006': 'new'})
        self.assertIn('余99.99元', result['rows'][2]['after'])
        self.assertEqual(result['rows'][3]['after'], '余额为零')
        self.assertIn('2024-02-29到期', result['rows'][4]['after'])
        self.assertNotIn('006', _states(_compare('ar_new', receivables=rows)))
        zero = _compare('ar_unpaid', receivables=rows)
        self.assertEqual(_states(zero)['003'], 'clear')
        self.assertIn('仍欠99.99元', next(r['after'] for r in zero['rows'] if r['key'] == '003'))

    def test_aging_strictly_excludes_ninety_days_and_applies_leap_year_boundary(self):
        rows = _invoice('A', due='2023-12-01') + _invoice('B', due='2023-11-30')
        result = _compare('ar_age', receivables=rows)
        self.assertEqual(_states(result), {'B': 'new'})
        self.assertIn('逾期91天', result['rows'][0]['after'])

    def test_row_order_deterministic_unpaginated_and_pure(self):
        rows = []
        for i in range(231):
            rows.extend(_invoice(f'N-{i:03}', amount=1000 + i % 5, due='2024-02-28'))
        original = deepcopy(rows)
        result = _compare('ar_overdue', receivables=rows)
        self.assertEqual(result, _compare('ar_overdue', receivables=rows[::-1]))
        self.assertEqual(result['rows'][0]['key'], 'N-004')
        self.assertEqual(result['counts']['new'], 231)
        self.assertEqual(len(result['rows']), 231)
        self.assertEqual(original, rows)

    def test_demo_attribution_by_office_conserves_all_objects_and_matches_headline_cases(self):
        data = ops_store._demo_tables()
        names = sorted({r['office'] for r in data['ledger']})
        for qid in (*ops_changes._LEDGER, *ops_changes._PROJECTS, *ops_changes._INVOICES):
            with self.subTest(qid=qid):
                report = compare(data, '202611', '', qid)
                self.assertIsNone(compare(data, '202401', '', qid))
                self.assertEqual(set(report), {'previous', 'source', 'keyLabel', 'coverage', 'rule', 'counts', 'rows'})
                self.assertTrue(report['rule'] and report['coverage'])
                self.assertEqual(report['previous'], '202610')
                self.assertEqual(Counter(r['state'] for r in report['rows']), Counter(report['counts']))
                self.assertEqual(len(report['rows']), len(_states(report)))
                for office in names:
                    one = compare(data, '202611', office, qid)
                    self.assertEqual(one['rows'] if one else [], [r for r in report['rows'] if r['office'] == office])
                json.dumps(report, ensure_ascii=False, allow_nan=False)
        self.assertEqual(_states(compare(data, '202611', '', 'budget_pressure')),
                         {'深圳代表处': 'new', '北京代表处': 'ongoing'})
        self.assertEqual(compare(data, '202611', '', 'project_risk')['counts'], dict(new=0, ongoing=10, clear=1))
        self.assertEqual(compare(data, '202611', '', 'project_delay')['counts'], dict(new=2, ongoing=2, clear=0))
        self.assertEqual(compare(data, '202611', '', 'ar_overdue')['counts'], dict(new=8, ongoing=6, clear=3))


class IndependentReplay(unittest.TestCase):
    """绕开计算引擎，直接从演示原表生成两期同主键的预期状态。"""

    def test_every_month_and_office_matches_sql(self):
        data = ops_store._demo_tables()
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        for table, rows in data.items():
            cols = [k for k in rows[0] if k not in ('sheet', 'row')]
            db.execute(f'CREATE TABLE {table} (' + ','.join(cols) + ')')
            db.executemany(f'INSERT INTO {table} VALUES (' + ','.join('?' for k in cols) + ')',
                           ([r[k] for k in cols] for r in rows))
        months = sorted({r['period'] for r in data['ledger']})
        offices = sorted({r['office'] for r in data['ledger']})
        sql_month = "substr(period,1,4)||'-'||substr(period,5,2)||'-01'"
        end = f"date({sql_month}, '+1 month', '-1 day')"
        late = f'due<{end} AND amount>paid'
        # 每项为触发条件和参与判断的条件。缺字段、重号、闭月边界另有手算样本。
        rules = {
            'ledger': ('office', {
                'budget_pressure': ('expense>budget', '1'),
                'budget_base': ('expense>0 AND budget=0', '1'),
                'budget_room': ('expense<budget AND revenue<revenue_target', 'revenue_target>0'),
                'kpi_gap': ('revenue<revenue_target', 'revenue_target>0'),
                'kpi_turn': ('revenue<revenue_target', 'revenue_target>0'),
                'kpi_all': ('revenue<revenue_target AND cash<cash_target AND orders<order_target',
                            'revenue_target>0 AND cash_target>0 AND order_target>0'),
                'kpi_orders': ('cash<cash_target AND orders>=order_target', 'order_target>0 AND cash_target>0'),
                'flow_cash': ('cash<revenue', '1'),
                'flow_orders': ('orders<revenue', '1'),
                'roi_margin': ('gross_profit<expense', '1'),
            }),
            'projects': ('code', {
                'project_delay': (f"stage!='完成' AND plan_date<{end}", "stage='完成' OR plan_date IS NOT NULL"),
                'project_accept': (f"stage='验收' AND progress>=90 AND julianday({end})-julianday(updated)>=14",
                                   "stage!='验收' OR (updated IS NOT NULL AND progress IS NOT NULL)"),
                'project_stale': (f"stage!='完成' AND julianday({end})-julianday(updated)>30",
                                  "stage='完成' OR updated IS NOT NULL"),
                'project_risk': ("stage!='完成' AND trim(risk) NOT IN ('','无风险','正常')",
                                 "stage='完成' OR trim(risk) NOT IN ('','-','—')"),
            }),
            'receivables': ('invoice', {
                'ar_overdue': (late, '1'),
                'ar_new': (late, '1'),
                'ar_age': (f'julianday({end})-julianday(due)>90 AND paid<amount', '1'),
                'ar_unpaid': (f'{late} AND paid=0', '1')
            })
        }
        for table, (key, questions) in rules.items():
            balance = 'amount-paid' if table == 'receivables' else '0'
            for qid, (trigger, valid) in questions.items():
                prior = 'AND p.balance>0' if qid == 'ar_new' else ''
                sql = f"""WITH snapshots AS (
                    SELECT {key} AS ident, office, period, strftime('%Y%m',date({sql_month},'-1 month')) AS prev,
                           ({trigger}) AS hit, {balance} AS balance FROM {table} WHERE ({valid}))
                    SELECT n.period,n.office,n.ident,
                           CASE WHEN n.hit AND p.hit THEN 'ongoing' WHEN n.hit THEN 'new'
                                WHEN p.hit THEN 'clear' ELSE NULL END
                    FROM snapshots n JOIN snapshots p
                    ON p.period=n.prev AND n.office=p.office AND n.ident=p.ident {prior}"""
                expected = {}
                for month, office, ident, state in db.execute(sql):
                    for scope in ('', office):
                        bucket = expected.setdefault((month, scope), {})
                        if state:
                            bucket[ident] = state
                for p in months:
                    for office in ['', *offices]:
                        report = compare(data, p, office, qid)
                        self.assertEqual(_states(report) if report else None,
                                         expected.get((p, office)), (qid, p, office))


if __name__ == '__main__':
    unittest.main()
