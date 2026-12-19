"""经营金额直查。手算边界与内存 SQLite 复核，不读取用户库。"""
from contextlib import closing
from decimal import Decimal
import sqlite3
import unittest

from app import ops_amounts as amounts
from app.ops_store import _demo_tables


def _row(period='202401', office='甲处', **kwargs):
    return dict(period=period, office=office, **kwargs)


def _ask(text, rows, period='202401', office='', previous=None):
    spec = amounts.detect(text, previous or {}, bool(previous))
    if not spec:
        raise AssertionError(f'未识别金额提问 {text}')
    table = amounts.summarize({'ledger': rows}, period, office, spec)
    return spec, table, amounts.direct(table, spec)


class Amounts(unittest.TestCase):
    def test_month_target_actual_and_gaps(self):
        rows = [_row(revenue=10309, revenue_target=10500)]
        for text in ('本月营收目标和实际各是多少', '本月营收目标、实际、缺口分别是多少',
                     '营业收入的目标与实际是多少', '本月收入目标完成率是多少', '营收差目标多少'):
            with self.subTest(text=text):
                spec, table, direct = _ask(text, rows)
                self.assertEqual((spec['metric'], spec['basis']), ('revenue', 'goal'))
                self.assertEqual(direct, '收入 103.09元，目标 105.00元 · 还差1.91元 · 达成率98.18%')
                self.assertIn('计划与实际', table['label'])

    def test_shared_target_suffix_and_multiple_explicit_amounts(self):
        row = _row(orders=100, revenue=200, cash=300, order_target=400, revenue_target=500,
                   cash_target=600, budget=700, expense=800, travel=900)
        for text in ('订收回目标各是多少', '本月订货、收入和回款的目标分别多少', '订货收入回款目标是多少'):
            spec, _, line = _ask(text, [row])
            self.assertEqual(spec['metric'], 'order_target,revenue_target,cash_target')
            self.assertEqual(line, '订货目标 4.00元 · 收入目标 5.00元 · 回款目标 6.00元')
        self.assertEqual(_ask('本月预算和差旅费以及回款目标分别是多少', [row])[2],
                         '费用预算 7.00元 · 差旅费 9.00元 · 回款目标 6.00元')
        self.assertEqual(_ask('订收回目标达成率', [row])[2].count('达成率'), 3)
        self.assertEqual(_ask('本月实际回款和收入目标分别多少', [row])[2], '回款 3.00元 · 收入目标 5.00元')

    def test_explicit_zero_missing_target_and_missing_actual(self):
        rows = [_row(revenue=200, revenue_target=0, cash=0, cash_target=None, orders=None, order_target=80)]
        _, table, line = _ask('订收回目标和实际分别是多少', rows)
        self.assertIn('收入 2.00元，目标 0.00元 · 目标合计不为正', line)
        self.assertIn('回款 0.00元，目标未填全', line)
        self.assertIn('订货 1 行未填，未汇总，目标 0.80元', line)
        self.assertNotIn('达成率', line)
        self.assertEqual([item['complete'] for item in table['amounts']], [False, True, False])
        self.assertTrue(_ask('回款是多少', rows)[1]['amounts'][0]['complete'])

    def test_total_goal_is_ratio_of_sums_zero_does_not_remove_actuals(self):
        rows = [_row(cash=200, cash_target=0), _row(office='乙处', cash=100, cash_target=400)]
        line = _ask('回款目标还差多少', rows)[2]
        self.assertEqual(line, '回款 3.00元，目标 4.00元 · 还差1.00元 · 达成率75.00%')
        self.assertIn('目标合计不为正', _ask('回款目标还差多少', rows, office='甲处')[2])

    def test_zero_budget_and_one_fen_close_to_goal(self):
        rows = [_row(expense=1, budget=0, revenue=99999999, revenue_target=100000000)]
        line = _ask('预算执行率是多少', rows)[2]
        self.assertEqual(line, '实际费用 0.01元，预算 0.00元 · 超支0.01元')
        self.assertIn('还差0.01元 · 达成率<100%', _ask('收入达成率', rows)[2])
        rows[0].update(expense=101, budget=100, revenue=100000001)
        self.assertIn('超出0.01元 · 达成率>100%', _ask('收入达成率', rows)[2])
        self.assertIn('超支0.01元 · 执行率101.00%', _ask('费用比预算高多少', rows)[2])

    def test_rolling_cross_year_monthly_average_and_cumulative_year_start(self):
        rows = [_row('202310', revenue=80000000), _row('202311', revenue=300), _row('202312', revenue=200),
                _row('202401', revenue=100), _row('202402', revenue=101)]
        spec, table, line = _ask('过去三个月平均收入多少', rows)
        self.assertEqual(spec['window'], '3m')
        self.assertEqual(table['periods'], ['202311', '202312', '202401'])
        self.assertEqual(line, '近三月合计 · 收入 6.00元，月均 2.00元')
        self.assertEqual(_ask('年内累计收入多少', rows)[2], '年内累计 · 收入 1.00元，月均 1.00元')
        self.assertEqual(_ask('今年以来收入合计多少', rows, '202402')[2],
                         '年内累计 · 收入 2.01元，月均 1.01元')
        self.assertEqual(_ask('本月累计收入多少', rows, '202402')[2], '收入 1.01元')
        self.assertEqual(_ask('上月累计收入多少', rows)[2], '收入 1.00元')
        self.assertEqual(_ask('年内截至本月累计收入多少', rows, '202402')[0]['window'], 'ytd')
        self.assertEqual(_ask('截至上月累计收入多少', rows)[0]['window'], 'ytd')

    def test_missing_rows_offices_and_duplicate_cells_do_not_form_a_window(self):
        rows = [_row(p, office, revenue=100) for p in ('202311', '202312', '202401') for office in ('甲处', '乙处')]
        for bad in ([], rows[:2] + rows[4:], rows[1:], rows[1:] + [rows[1]], rows + [rows[0]]):
            _, table, line = _ask('近三个月收入多少', bad)
            self.assertFalse(table['amounts'][0]['complete'])
            self.assertIn('未汇总', line)
            self.assertNotIn('月均', line)
        self.assertIn('收入 3.00元', _ask('近三个月收入多少', rows[1:], office='乙处')[2])
        self.assertIn('没有经营记录', _ask('本月收入多少', rows, office='丙处')[2])

    def test_blank_field_only_invalidates_that_field_and_its_own_ratios(self):
        rows = [_row('202401', revenue=200, gross_profit=80, expense=30, travel=10),
                _row('202402', revenue=800, gross_profit=None, expense=40, travel=4)]
        _, table, line = _ask('年内毛利率、费用率和差旅占费用比重各是多少', rows, '202402')
        self.assertIn('毛利率（毛利 ÷ 收入）　原表金额不完整', line)
        self.assertIn('费用收入比（实际费用 ÷ 收入）　7.00%', line)
        self.assertIn('差旅占费用比重（差旅费 ÷ 实际费用）　20.00%', line)
        self.assertEqual([a['key'] for a in table['amounts']], ['gross_profit', 'revenue', 'expense', 'travel'])
        self.assertEqual(table['amounts'][-1]['id'], 'budget_travel')

    def test_ratio_aliases_do_not_change_the_denominator(self):
        rows = [_row(revenue=500, expense=100, travel=5, cash=150, gross_profit=-25)]
        for text, result in [('差旅费用占收入多少', '差旅占收入比重（差旅费 ÷ 收入）　1.00%'),
                             ('差旅占费用比重', '差旅占费用比重（差旅费 ÷ 实际费用）　5.00%'),
                             ('毛利与收入的比值', '毛利率（毛利 ÷ 收入）　-5.00%'),
                             ('上月回款收入比', '回款收入比（回款 ÷ 收入）　30.00%')]:
            with self.subTest(text=text):
                self.assertEqual(_ask(text, rows)[1]['ratio'], result)
        for revenue in (0, -10):
            rows[0]['revenue'] = revenue
            self.assertIn('分母不为正', _ask('费用率和回款收入比', rows)[2])

    def test_two_amount_difference_sign_zero_and_blanks(self):
        rows = [_row(orders=50, cash=101, order_target=500, cash_target=500)]
        self.assertIn('订货比回款低0.51元', _ask('本月订货和回款差多少', rows)[2])
        self.assertIn('回款比订货高0.51元', _ask('回款比订货多多少', rows)[2])
        self.assertIn('订货目标与回款目标持平', _ask('订货目标和回款目标相差多少', rows)[2])
        rows[0]['cash'] = None
        self.assertIn('有缺数，未计算差额', _ask('订货和回款差多少', rows)[2])

    def test_different_office_sets_block_only_the_affected_comparison(self):
        rows = [_row('202301', revenue=100), _row('202301', '乙处', revenue=50),
                _row('202312', revenue=900), _row('202312', '丙处', revenue=150),
                _row('202401', revenue=100), _row('202401', '乙处', revenue=200)]
        line = _ask('本月收入同比、环比各是多少', rows)[2]
        self.assertIn('代表处范围不同，未比较', line)
        self.assertIn('较去年同期增加1.50元（100.00%）', line)
        self.assertIn('较上月减少8.00元（-88.89%）', _ask('收入环比变化多少', rows, office='甲处')[2])
        self.assertEqual(_ask('上月收入同比变化多少', rows)[0]['compare'], ['去年同期'])

    def test_zero_or_negative_prior_keeps_amount_without_rate(self):
        rows = [_row('202301', cash=-10), _row('202312', cash=0), _row('202401', cash=25)]
        line = _ask('回款同比、环比增加多少', rows)[2]
        self.assertEqual(line, '回款 0.25元，较上月增加0.25元，较去年同期增加0.35元')
        rows[0]['cash'] = None
        self.assertIn('未比较', _ask('回款同比增加多少', rows)[2])

    def test_expense_followed_by_a_baseline_is_an_amount_comparison(self):
        rows = [_row('202301', expense=80, revenue=200), _row('202312', expense=100, revenue=300),
                _row('202401', expense=120, revenue=100)]
        for baseline in ('上月', '上期', '上个月', '上一个月', '去年同期', '上年同月', '去年的同期'):
            with self.subTest(baseline=baseline):
                spec, _, line = _ask(f'收入和费用比{baseline}分别增长多少', rows)
                label = '去年同期' if '年' in baseline else '上月'
                self.assertEqual((spec['metric'], spec['compare']), ('revenue,expense', [label]))
                self.assertEqual(line.count('较' + label), 2)
                self.assertIn('增加0.40元（50.00%）' if '年' in baseline else '增加0.20元（20.00%）', line)
        self.assertIsNone(amounts.detect('每元费用比订货多少', {}, False))

    def test_followups_switch_targets_and_keep_rate_window(self):
        rows = [_row(p, revenue=100, revenue_target=200, gross_profit=10) for p in ('202311', '202312', '202401')]
        spec = _ask('本月收入多少', rows)[0]
        for question, expected in [('目标呢', '收入目标 2.00元'), ('实际呢', '收入 1.00元'),
                                   ('还差多少', '收入 1.00元，目标 2.00元 · 还差1.00元 · 达成率50.00%')]:
            spec, _, line = _ask(question, rows, previous=spec)
            self.assertEqual(line, expected)
        spec = _ask('最近三个月毛利率', rows)[0]
        self.assertEqual(_ask('甲处呢', rows, previous=spec)[0], spec)
        self.assertEqual(_ask('上月呢', rows, previous=spec)[0], spec)
        self.assertEqual(_ask('只看本月呢', rows, previous=spec)[0]['window'], 'month')

    def test_incompatible_requests_are_not_silently_changed_to_monthly_amounts(self):
        for text in ('近三个月和年内累计收入分别多少', '本月和今年以来收入分别多少', '近三月回款同比增长多少',
                     '毛利率环比增长多少', '收入目标达成率同比增长多少', '预算执行率环比变化多少',
                     '毛利目标是多少', '回款率是多少', '每家平均收入多少', '收入预算是多少',
                     '收入和回款的比值是多少', '回款占收入多少，收入目标还差多少'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                amounts.detect(text, {}, False)
        for params in (dict(metric='revenue', basis='gross_margin'), dict(metric='cash', basis='difference'),
                       dict(metric='fake'), dict(metric='cash', window='6m'), dict(metric='cash', basis='fake')):
            with self.subTest(params=params), self.assertRaises(ValueError):
                amounts.summarize({'ledger': []}, '202401', '', params)


class DemoLedgerOracle(unittest.TestCase):
    def test_monthly_rolling_and_ytd_amounts_against_sqlite(self):
        fields = ('orders', 'revenue', 'cash', 'expense', 'order_target', 'revenue_target',
                  'cash_target', 'budget', 'gross_profit', 'travel')
        columns = 'period,office,' + ','.join(fields)
        data = _demo_tables()
        ledger = data['ledger']
        with closing(sqlite3.connect(':memory:')) as db:
            db.row_factory = sqlite3.Row
            db.execute(f'CREATE TABLE monthly({columns})')
            db.executemany('INSERT INTO monthly VALUES (' + ','.join(':' + f for f in columns.split(',')) + ')', ledger)
            periods = [r[0] for r in db.execute('SELECT DISTINCT period FROM monthly ORDER BY period')]
            offices = [''] + [r[0] for r in db.execute('SELECT DISTINCT office FROM monthly ORDER BY office')]
            total_fields = ', '.join(f'SUM({k}) AS {k}' for k in fields)
            sql = f"""SELECT COUNT(*) AS n, COUNT(DISTINCT office) AS offices,
                        COUNT(DISTINCT period) AS months, {total_fields}
                      FROM monthly WHERE period BETWEEN :first AND :last
                        AND (:office='' OR office=:office)"""
            for period in periods:
                # 原始输入只有会计月，独立用 SQLite 日期算术决定窗口起点。
                start = db.execute("""SELECT strftime('%Y%m', ?, '-2 months')""",
                                   (period[:4] + '-' + period[4:] + '-01',)).fetchone()[0]
                windows = [('month', period, 1), ('3m', start, 3), ('ytd', period[:4] + '01', int(period[4:]))]
                for office in offices:
                    for window, first, months in windows:
                        with self.subTest(period=period, office=office, window=window):
                            row = db.execute(sql, dict(first=first, last=period, office=office)).fetchone()
                            spec = dict(metric=','.join(fields), window=window)
                            report = amounts.summarize(data, period, office, spec)
                            self.assertEqual((report['periods'][0], report['periods'][-1]), (first, period))
                            self.assertEqual((report['count'], report['offices']), (row['n'], row['offices']))
                            full = row['months'] == months and row['n'] == row['offices'] * months
                            for item in report['amounts']:
                                self.assertEqual(item['complete'], full)
                                if not full:
                                    self.assertIn('未汇总', item['actual'])
                                    continue
                                cents = row[item['key']]
                                self.assertEqual(Decimal(item['actual'][:-1].replace(',', '')) * 100, cents)
                                if window == 'month':
                                    self.assertFalse(item['average'])
                                    continue
                                # 完全用整数做四舍五入，避免与生产代码复用舍入方法。
                                avg = ((2 * abs(cents) + months) // (2 * months)) * (-1 if cents < 0 else 1)
                                self.assertEqual(Decimal(item['average'][3:-1].replace(',', '')) * 100, avg)


if __name__ == '__main__':
    unittest.main()
