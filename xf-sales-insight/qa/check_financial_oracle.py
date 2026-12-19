"""独立复核 15 个经营问题。运行 python3 qa/check_financial_oracle.py。

只读演示生成器的原始分值，不打开用户库。用内存 SQLite 独立做日历运算、分组、
跨期连接和台账匹配，仅将最终预期与公开 evaluate 的显示数据比较。
"""
from collections import Counter
from contextlib import closing
from decimal import Decimal, ROUND_HALF_UP
from math import isclose
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.ops_engine import evaluate
from app.ops_store import _demo_tables


_COLUMNS = {
    'ledger': 'period office budget expense travel orders revenue cash order_target revenue_target cash_target',
    'projects': 'period office code stage plan_date amount',
    'receivables': 'period office invoice project due amount paid',
}
_FIELDS = [('订货', 'orders', 'order_target'), ('收入', 'revenue', 'revenue_target'), ('回款', 'cash', 'cash_target')]
_BASE = """
WITH l AS (SELECT * FROM ledger WHERE (:office='' OR office=:office)),
     p AS (SELECT * FROM projects WHERE period=:m AND (:office='' OR office=:office)),
     a AS (SELECT *, amount-paid AS balance, CAST(julianday(:end)-julianday(due) AS INTEGER) AS age
           FROM receivables WHERE period=:m AND (:office='' OR office=:office))
"""


def equal(actual, expected):
    if actual != expected:
        raise AssertionError(f'实际 {actual!r}，独立计算 {expected!r}')


def number(text):
    return Decimal(text.replace(',', ''))


def yuan(text):
    if not text.endswith('元') or text.endswith(('万元', '亿元')):
        raise AssertionError(f'明细应保留到人民币元和分，收到 {text}')
    return number(text[:-1]) * 100


def money(text, cents):
    for suffix, scale in (('亿元', 10**10), ('万元', 10**6), ('元', 100)):
        if text.endswith(suffix):
            equal(number(text[:-len(suffix)]), (Decimal(cents) / scale).quantize(Decimal('.01'), rounding=ROUND_HALF_UP))
            return
    raise AssertionError(f'无法识别金额 {text!r}')


def rate(text, n, d, factor=100):
    if d <= 0:
        equal(text, '—')
        return
    value = Decimal(n) * factor / d
    rounded = value.quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
    if text.startswith(('<', '>')):
        if not (abs(value - number(text[1:-1].replace('−', '-'))) < Decimal('.01')):
            raise AssertionError(f'{text} 不能表示 {value}')
    else:
        equal(number(text[:-1]), rounded)


def rows(q):
    return q['table']['rows']


def amounts(q):
    return {p['label']: yuan(p['display']) for p in q['chart']['points']}


def metric(q, field):
    return next(x['value'] for x in q['metrics'] if x['label'] == field)


class Audit:
    def __init__(self, db, snapshot):
        self.db, self.snapshot = db, snapshot
        db.row_factory = sqlite3.Row
        self.checked, self.no_data = Counter(), Counter()
        for name, fields in _COLUMNS.items():
            keys = fields.split()
            db.execute(f'CREATE TABLE {name} ({",".join(keys)})')
            db.executemany(f'INSERT INTO {name} VALUES ({",".join("?" for _ in keys)})',
                           ([r.get(k) for k in keys] for r in snapshot[name]))
            db.execute(f'CREATE INDEX {name}_period ON {name}(period, office)')
        db.execute('PRAGMA query_only=ON')

    def query(self, sql):
        return self.db.execute(_BASE + sql, self.params).fetchall()

    def check(self, key, expected=True):
        q = self.answers[key]
        if q['available'] != bool(expected):
            raise AssertionError(f'{key} 预期可用性 {bool(expected)}，实际 {q["available"]}，{q["reason"]}')
        if not expected:
            self.no_data[key] += 1
            return None
        self.checked[key] += 1
        return q

    def run(self, period, office):
        first = period[:4] + '-' + period[4:] + '-01'
        self.params = dict(self.db.execute("""
            SELECT :period m, :office office, date(:first, '+1 month', '-1 day') end,
              date(:first,'-1 day') last_end, strftime('%Y%m',:first,'-1 month') prev,
              strftime('%Y%m',:first,'-1 year') year_ago,
              strftime('%Y%m',:first,'-5 month') six, strftime('%Y%m',:first,'-2 month') three,
              strftime('%Y01',:first) jan
        """, dict(period=period, office=office, first=first)).fetchone())
        self.answers = {q['id']: q for q in evaluate(self.snapshot, period, office)}
        self.financials()
        self.invoices()
        self.projects()

    def financials(self):
        monthly = {r['period']: r for r in self.query("""
            SELECT period, SUM(budget) budget, SUM(expense) expense,
                   SUM(MAX(expense-budget,0)) overspent,
                   SUM(orders) orders, SUM(revenue) revenue, SUM(cash) cash,
                   SUM(order_target) order_target, SUM(revenue_target) revenue_target, SUM(cash_target) cash_target
            FROM l WHERE period<=:m GROUP BY period
        """)}
        now = monthly[self.params['m']]
        prev, year = monthly.get(self.params['prev']), monthly.get(self.params['year_ago'])
        q = self.check('budget_pressure')
        for label, field in [('可用预算', 'budget'), ('实际费用', 'expense'), ('超支合计', 'overspent')]:
            money(metric(q, label), now[field])
        rate(metric(q, '预算执行率'), now['expense'], now['budget'])
        equal(amounts(q), dict(self.query('SELECT office, expense-budget FROM l WHERE period=:m')))

        ytd = self.query("""
            SELECT period,SUM(budget),SUM(expense),
                   SUM(SUM(budget-expense)) OVER (ORDER BY period) remaining
            FROM l WHERE period BETWEEN :jan AND :m GROUP BY period ORDER BY period
        """)
        q = self.check('budget_ytd', len(ytd) == int(self.params['m'][-2:]))
        if q:
            equal([(r[0], yuan(r[1]), yuan(r[2]), yuan(r[-1])) for r in rows(q)], list(map(tuple, ytd)))

        shares = self.query("""
            SELECT x.office, 100.0*x.travel/x.expense-100.0*y.travel/y.expense growth
            FROM l x JOIN l y USING (office)
            WHERE x.period=:m AND y.period=:prev AND MIN(x.expense,y.expense)>0
        """)
        q = self.check('budget_travel', shares)
        if q:
            growth = {k: v for k, v in shares if v > 1e-9}
            equal({r[0] for r in rows(q)}, set(growth))
            if growth:
                for point in q['chart']['points']:
                    if not isclose(growth[point['label']], point['value'], abs_tol=1e-9):
                        raise AssertionError(f'差旅占比变化错误 {point}')

        q = self.check('flow_balance', prev)
        if q:
            equal(amounts(q), {label: now[k] - prev[k] for label, k, t in _FIELDS})
            for row, (label, k, t) in zip(rows(q), _FIELDS, strict=True):
                equal((row[0], yuan(row[1]), yuan(row[2])), (label, prev[k], now[k]))
                rate(row[-1], now[k] - prev[k], prev[k])
        q = self.check('flow_yoy', prev and year)
        if q:
            rate(metric(q, '同比'), now['revenue'] - year['revenue'], year['revenue'])
            rate(metric(q, '环比'), now['revenue'] - prev['revenue'], prev['revenue'])
        trend = self.query("""
            SELECT COUNT(DISTINCT period), SUM(orders*direction), SUM(revenue*direction), SUM(cash*direction)
            FROM (SELECT *, CASE WHEN period>=:three THEN 1 ELSE -1 END direction
                  FROM l WHERE period BETWEEN :six AND :m)
        """)[0]
        q = self.check('flow_trend', trend[0] == 6)
        if q:
            equal(amounts(q), dict(zip(('订货', '收入', '回款'), trend[1:], strict=True)))

        sales, fees = self.query('SELECT SUM(revenue),SUM(expense) FROM l WHERE period=:m AND expense>0')[0]
        q = self.check('roi_revenue', fees)
        if q:
            rate(metric(q, '每元费用对应收入'), sales, fees, factor=1)

        q = self.check('kpi_overview', any(now[t] > 0 for label, k, t in _FIELDS))
        if q:
            for label, k, t in _FIELDS:
                rate(metric(q, label + '完成率'), now[k], now[t])

        residual = self.query("""
            SELECT l.office, MAX(0, l.cash_target-l.cash) local_gap, debt,
                   MAX(0, l.cash_target-l.cash-debt) remainder
            FROM l JOIN (SELECT office, SUM(CASE WHEN age>0 THEN balance ELSE 0 END) debt
                         FROM a GROUP BY office) ar USING (office)
            WHERE l.period=:m AND l.cash_target>0
        """)
        q = self.check('kpi_cash', residual)
        if q:
            equal({r[0]: (yuan(r[1]), yuan(r[2]), yuan(r[-1])) for r in rows(q)},
                  {office: (gap, overdue, rest) for office, gap, overdue, rest in residual})
            money(metric(q, '测算仍缺'), sum(r[3] for r in residual))

    def invoices(self):
        balance, overdue, count = self.query("""
            SELECT SUM(balance), SUM(CASE WHEN age>0 THEN balance ELSE 0 END),COUNT(*) FROM a
        """)[0]
        q = self.check('ar_overdue', count)
        if q:
            money(metric(q, '未收余额'), balance)
            money(metric(q, '逾期余额'), overdue)
            rate(metric(q, '逾期率'), overdue, balance)

        q = self.check('ar_age', count)
        if q:
            buckets = self.query("""
                SELECT SUM(CASE WHEN age BETWEEN 1 AND 30 THEN balance ELSE 0 END),
                       SUM(CASE WHEN age BETWEEN 31 AND 60 THEN balance ELSE 0 END),
                       SUM(CASE WHEN age BETWEEN 61 AND 90 THEN balance ELSE 0 END),
                       SUM(CASE WHEN age>90 THEN balance ELSE 0 END) FROM a
            """)[0]
            equal(tuple(amounts(q).values()), tuple(buckets))

        recovery = self.query("""
            SELECT prior.invoice, prior.amount-prior.paid, a.paid-prior.paid
            FROM receivables prior JOIN a USING (invoice,office)
            WHERE prior.period=:prev AND prior.due<:last_end
              AND prior.amount>prior.paid AND prior.amount=a.amount
        """)
        matched = self.query("""
            SELECT COUNT(*) FROM a JOIN receivables b USING (office,invoice) WHERE b.period=:prev
        """)[0][0]
        outstanding = self.query("""
            SELECT COUNT(*) FROM receivables WHERE period=:prev AND due<:last_end
              AND amount>paid AND (:office='' OR office=:office)
        """)[0][0]
        q = self.check('ar_recovery', matched and (not outstanding or recovery))
        if q:
            equal({r[0]: (yuan(r[2]), yuan(r[5])) for r in rows(q)}, {i: (b, x) for i, b, x in recovery})
            money(metric(q, '本月净收回'), sum(x for i, b, x in recovery))
            equal(metric(q, '排除单据'), f'{outstanding - len(recovery)}笔')

        links = self.query("""
            SELECT p.code, COUNT(*) bills, SUM(a.balance)
            FROM p JOIN a ON p.office=a.office AND p.code=a.project
            WHERE p.stage<>'完成' AND p.plan_date<:end AND a.age>0 AND a.balance>0 GROUP BY p.code
        """)
        eligible = self.query('SELECT COUNT(*) FROM p JOIN a ON p.office=a.office AND p.code=a.project')[0][0]
        q = self.check('ar_projects', eligible)
        if q:
            equal({r[0]: (int(r[4]), yuan(r[5])) for r in rows(q)}, {k: (n, x) for k, n, x in links})
            money(metric(q, '逾期余额'), sum(x for k, n, x in links))

    def projects(self):
        stages = dict(self.query('SELECT stage, COUNT(DISTINCT code) FROM p GROUP BY stage'))
        q = self.check('project_stage', stages)
        if q:
            equal({x['label']: x['value'] for x in q['chart']['points'] if x['value']}, stages)
            equal(len(rows(q)), sum(stages.values()))
        delayed = self.query("""
            SELECT code, CAST(julianday(:end)-julianday(plan_date) AS INTEGER), amount FROM p
            WHERE stage<>'完成' AND plan_date<:end
        """)
        q = self.check('project_delay', stages)
        if q:
            equal({r[0]: int(r[-1]) for r in rows(q)}, {code: days for code, days, value in delayed})
            money(metric(q, '已填项目额'), sum(value for code, days, value in delayed))


def boundary_data():
    # 闰年二月末，两地，明确的零目标、负收款、跨区同码、恰好90天、同项目两张单和未来快照。
    data = {
        'ledger': [
            ('202401', '甲处', 1000, 1000, 100, 1000, 0, 500, 1000, 1000, 1000),
            ('202401', '乙处', 100, 80, 50, 100, -100, 500, 1000, 1000, 1000),
            ('202402', '甲处', 0, 100, 30, 500, 800, 300, 1000, 1000, 1000),
            ('202402', '乙处', 1200, 0, 0, 1500, 300, -1, 0, 0, 0),
            ('202403', '甲处', 100, 100, 10, 100, 100, 100, 100, 100, 100),
        ],
        'projects': [
            ('202401', '甲处', 'P', '签约', '2024-02-28', 10000),
            ('202402', '甲处', 'P', '交付', '2024-02-28', 10000),
            ('202402', '甲处', 'Q', '验收', '2024-02-29', 20000),
            ('202402', '甲处', 'R', '完成', '2023-12-01', 30000),
            ('202402', '乙处', 'S', '暂停', '2023-11-30', 40000),
            ('202403', '甲处', 'P', '完成', '2024-02-28', 10000),
        ],
        'receivables': [
            ('202401', '甲处', 'A', 'P', '2023-12-01', 300, 10),
            ('202401', '甲处', 'Z', 'P', '2023-10-01', 300, 10),
            ('202402', '甲处', 'A', 'P', '2023-12-01', 300, 100),
            ('202402', '甲处', 'B', 'P', '2023-11-30', 300, 25),
            ('202402', '甲处', 'C', 'Q', '2024-02-29', 300, 25),
            ('202402', '乙处', 'D', 'P', '2024-02-20', 900, 0),
            ('202402', '乙处', 'E', 'S', '2024-03-01', 900, 0),
            ('202403', '甲处', 'C', 'Q', '2024-02-29', 300, 300),
        ],
    }
    return {t: [dict(zip(_COLUMNS[t].split(), row, strict=True), row=n) for n, row in enumerate(lines, 2)]
            for t, lines in data.items()}


def run(snapshot, months):
    offices = sorted({r['office'] for r in snapshot['ledger']})
    with closing(sqlite3.connect(':memory:')) as db:
        audit = Audit(db, snapshot)
        for month in months:
            for office in ['', *offices]:
                try:
                    audit.run(month, office)
                except Exception as error:
                    raise AssertionError(f'{month} {office or "整体"} 核对失败，{error}') from error
    return audit.checked, audit.no_data


if __name__ == '__main__':
    demo = _demo_tables()
    months = sorted({r['period'] for r in demo['ledger']})
    for title, sample, periods in (('演示', demo, months), ('闰月边界', boundary_data(), ['202402'])):
        ok, missing = run(sample, periods)
        print(f'{title}核对通过，{len(set(ok) | set(missing))} 题，{ok.total()} 份数值，'
              f'{missing.total()} 份数据不足判断')
