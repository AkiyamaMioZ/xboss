"""经营预警的对象级对照。只用相邻两期原表，同代表处、同主键逐一复核。"""
from typing import NamedTuple

from . import ops_engine as engine
from .analytics import _period, _shift
from .ops_engine import _money, _pct
from .ops_io import STAGES, month_end


class _Reading(NamedTuple):
    hit: bool
    text: str
    size: int = 0  # 同一状态内按本期金额或天数降序，退出时用上期值


_LEDGER = {
    'budget_pressure': ('budget expense', '实际费用超过当月预算。'),
    'budget_base': ('budget expense', '预算明确为零，实际费用大于零。'),
    'budget_room': ('budget expense revenue revenue_target', '预算有结余，收入未达标。'),
    'flow_orders': ('orders revenue', '当月订货低于收入。'),
    'flow_cash': ('cash revenue', '当月回款低于收入，差额不等于应收。'),
    'roi_margin': ('gross_profit expense', '毛利不足以覆盖当月费用。'),
    'kpi_gap': ('revenue revenue_target', '收入低于当月目标。'),
    'kpi_turn': ('revenue revenue_target', '收入未达标，新增即上月达标、本月落后。'),
    'kpi_orders': ('orders order_target cash cash_target', '订货达标，回款未达标。'),
    'kpi_all': (' '.join(engine._MEASURES), '订货、收入、回款三项均未达标。'),
}
_PROJECTS = {
    'project_delay': '项目未完成，计划完成日早于月末。',
    'project_stale': '项目未完成，距上次推进超过30天。',
    'project_accept': '处于验收阶段，进度至少90%，至少14天未推进。',
    'project_risk': '未完项目有风险记录，比较登记状态，不判定风险已解决。',
}
_INVOICES = {
    'ar_overdue': '到期日早于月末且仍有余额。',
    'ar_age': '逾期超过90天且仍有余额。',
    'ar_unpaid': '已逾期且累计已收为零。',
    'ar_new': '到期日早于月末且仍有余额，新增即上月未逾期、本月转逾期。',
}
_LABELS = {
    'ledger': ('代表处', '家', '代表处'),
    'projects': ('固定码', '个', '代表处和固定码'),
    'receivables': ('单据号', '笔', '代表处和单据号'),
}
_STATE_ORDER = {'new': 0, 'ongoing': 1, 'clear': 2}


def _difference(delta, positive, negative, equal):
    if not delta:
        return equal
    return (positive if delta > 0 else negative) + _money(abs(delta))


def _ledger(qid, r, fields):
    # 只看本题所需指标，空白不能充当零，单家达标判断只使用正目标。
    if any(r.get(k) is None or (k.endswith('_target') and r[k] <= 0) for k in fields):
        return None
    if qid.startswith('budget_'):
        d = r['expense'] - r['budget']
        text = _difference(d, '超支', '结余', '预算用尽')
        if qid == 'budget_pressure':
            return _Reading(d > 0, text, d)
        if qid == 'budget_base':
            return _Reading(r['budget'] == 0 and r['expense'] > 0,
                            f'预算{_money(r["budget"])}，费用{_money(r["expense"])}', r['expense'])
        miss = r['revenue_target'] - r['revenue']
        return _Reading(d < 0 and miss > 0, text + ('，收入差' + _money(miss) if miss > 0 else '，收入达标'), -d)
    if qid in ('flow_orders', 'flow_cash'):
        key = fields[0]
        gap = r['revenue'] - r[key]
        return _Reading(gap > 0, engine._FLOW[key] + _difference(gap, '低于收入', '高于收入', '与收入持平'), gap)
    if qid == 'roi_margin':
        gap = r['expense'] - r['gross_profit']
        return _Reading(gap > 0, _difference(gap, '毛利缺口', '毛利超过费用', '毛利与费用持平'), gap)
    if qid in ('kpi_gap', 'kpi_turn'):
        gap = r['revenue_target'] - r['revenue']
        text = '收入完成' + _pct(r['revenue'], r['revenue_target'])
        return _Reading(gap > 0, text + ('，差' + _money(gap) if gap > 0 else ''), gap)
    if qid == 'kpi_orders':
        gap = r['cash_target'] - r['cash']
        return _Reading(r['orders'] >= r['order_target'] and gap > 0,
                        f'订货{_pct(r["orders"], r["order_target"])}，回款{_pct(r["cash"], r["cash_target"])}', gap)
    missed = [engine._FLOW[k] for k, goal in engine._TARGET.items() if r[k] < r[goal]]
    return _Reading(len(missed) == 3, '、'.join(missed) + '未达标' if missed else '三项均达标')


def _project(qid, r, end):
    stage = r.get('stage')
    if stage not in STAGES:
        return None
    if stage == '完成':
        return _Reading(False, '已完成')
    if qid == 'project_risk':
        risk = engine._risk_record(r)
        if risk is None or r['risk'].strip() in ('-', '—'):
            return None
        if not risk:
            return _Reading(False, f'{stage} · 未登记风险事项')
        risk = ' '.join(risk.split())
        return _Reading(True, f'{stage} · ' + (risk[:18] + '…' if len(risk) > 18 else risk))
    if qid == 'project_delay':
        if not r.get('plan_date'):
            return None
        days = engine._days(end, r['plan_date'])
        detail = f'延期{days}天' if days > 0 else f'计划{r["plan_date"]}'
        return _Reading(engine._delayed(r, end), f'{stage} · {detail}', days)
    if qid == 'project_accept' and stage != '验收':
        return _Reading(False, stage)
    if not r.get('updated') or (days := engine._days(end, r['updated'])) < 0:
        return None
    detail = f'{days}天未推进' if days else '月末当天推进'
    if qid == 'project_stale':
        return _Reading(engine._stale(r, end), f'{stage} · {detail}', days)
    if r.get('progress') is None:
        return None
    return _Reading(engine._accept_stalled(r, end), f'验收{engine._progress(r["progress"])} · {detail}', days)


def _invoice(qid, r, end):
    if any(r.get(k) is None for k in ('amount', 'paid', 'due')):
        return None
    balance = engine._balance(r)
    if not balance:
        return _Reading(False, '余额为零')
    if not engine._late(r, end):
        return _Reading(False, f'{r["due"]}到期 · 余{_money(balance)}')
    days = engine._days(end, r['due'])
    text = f'逾期{days}天 · 余{_money(balance)}'
    if qid == 'ar_age':
        return _Reading(engine._over_90(r, end), text, balance)
    if qid == 'ar_unpaid':
        if r['paid']:
            text = f'已收{_money(r["paid"])} · 仍欠{_money(balance)}'
        return _Reading(engine._unpaid(r, end), text, balance)
    return _Reading(True, text, balance)


def _coverage(source, qid, old, now, valid):
    _, unit, match = _LABELS[source]
    if old == now == valid:
        return f'按{match}核对，两期可比{valid}{unit}。'
    reason = ('缺期或风险未填' if qid == 'project_risk' else
              '缺期或上月已结清' if qid == 'ar_new' else
              '缺期、缺值或目标非正' if source == 'ledger' and '_target' in _LEDGER[qid][0] else '缺期或缺值')
    return f'上月{old}{unit}、本月{now}{unit}，按{match}可比{valid}{unit}，{reason}不计变化。'


def compare(snapshot, period, office, qid):
    """单题、单数据版本。None 表示无可比依据，空 rows 表示有可比对象但两期都未触发。"""
    if qid in _LEDGER:
        source = 'ledger'
        columns, rule = _LEDGER[qid]
        fields = columns.split()
    elif qid in _PROJECTS:
        source, rule = 'projects', _PROJECTS[qid]
    elif qid in _INVOICES:
        source, rule = 'receivables', _INVOICES[qid]
    else:
        return None
    if not period:
        return None
    previous = _shift(_period(period), -1)
    ends = month_end(previous), month_end(period)
    # 复用主引擎的业务主键去重与冲突拒绝逻辑，只为本题的两期记录建索引。
    rows = (r for r in snapshot.get(source, ()) if r['period'] in (period, previous))
    scope = engine._Scope({source: rows}, period, office)
    if scope.duplicates:
        return None
    old = scope.tables[source, previous]
    now = scope.tables[source, period]
    if not old or not now:
        return None
    counts = dict.fromkeys(_STATE_ORDER, 0)
    valid = 0
    ranked = []
    for key, current in now.items():
        prior = old.get(key)
        if not prior or prior['office'] != current['office']:
            continue
        if source == 'ledger':
            before, after = _ledger(qid, prior, fields), _ledger(qid, current, fields)
        else:
            read = _project if source == 'projects' else _invoice
            before, after = read(qid, prior, ends[0]), read(qid, current, ends[1])
        if before is None or after is None:
            continue
        if qid == 'ar_new' and engine._balance(prior) <= 0:
            continue
        valid += 1
        if not (before.hit or after.hit):
            continue
        state = 'clear' if not after.hit else 'ongoing' if before.hit else 'new'
        counts[state] += 1
        item = dict(key=key, office=current['office'], state=state,
                    before=before.text, after=after.text)
        amount = after.size if after.hit else before.size
        ranked.append(((_STATE_ORDER[state], -amount, item['office'], key), item))
    if not valid:
        return None
    ranked.sort(key=lambda pair: pair[0])
    return dict(previous=previous, source=source, keyLabel=_LABELS[source][0],
                coverage=_coverage(source, qid, len(old), len(now), valid), rule=rule, counts=counts,
                rows=[item for priority, item in ranked])
