"""让本机模型从同一代表处的本月异常中选一对新问题，两侧事实沿用各自口径。"""
from itertools import combinations

# Only single-office signals for which a risk outcome implies this specific condition.
# Each side has an observation, a follow-up question, and a source to check.
_SIGNALS = {
    'budget_pressure': ('费用超了预算', '超出费用预算多少', '费用审批单'),
    'flow_cash': ('回款低于收入', '回款比收入少多少', '收入确认单和收款流水'),
    'flow_run': ('回款连续落后收入', '连续三月回款落后收入多少', '近三月收入与回款清单'),
    'flow_drivers': ('月收入回落', '收入较上月减少多少', '两月收入明细'),
    'flow_diverge': ('订货增加而收入减少', '订货与收入分别变动了多少', '订货和交付记录'),
    'flow_slippage': ('收入增加而回款减少', '收入与回款分别变动了多少', '收入确认日和收款日'),
    'ar_overdue': ('账上有逾期款', '期末逾期余额有多大', '逾期单据和核销记录'),
    'ar_age': ('有逾期超过九十天的单据', '长期逾期的款项还有多少', '长账龄应收清单'),
    'ar_new': ('有应收刚转逾期', '哪些款项本月刚转逾期', '转逾期单据的付款条款'),
    'roi_change': ('费用增加而收入减少', '费用与收入分别变动了多少', '费用明细与收入确认日期'),
    'roi_margin': ('毛利低于费用', '毛利还差多少才能覆盖费用', '毛利和费用科目'),
    'kpi_gap': ('收入目标未完成', '收入距目标还有多远', '收入目标和确认明细'),
    'kpi_streak': ('回款连续未达标', '连续三月回款目标还差多少', '近三月回款目标和实际到账'),
    'kpi_orders': ('订货达标而回款落后', '订货已达标，回款还差多少', '订货进度和收款计划'),
    'project_delay': ('有项目延期', '有哪些项目已过计划日', '项目交付计划'),
    'project_stale': ('有项目长期未推进', '哪些项目长期没有推进', '项目最后推进记录'),
    'project_risk': ('项目有风险记录', '哪些未完成项目有风险记录', '项目风险登记表'),
    'project_accept': ('有项目停在验收环节', '哪些验收项目进度停滞', '验收记录和项目进度表'),
}


def collect(by_id):
    """Keep small derived aggregates. Do not give the pairing model any raw rows or names."""
    return {k: {f: q[f] for f in ('id', 'title', 'topic', 'tone', 'headline', 'score', 'available')}
            for k, q in by_id.items() if k in _SIGNALS and q['available'] and q['tone'] == 'risk'}


def compatible(a, b, existing):
    return (a in _SIGNALS and b in _SIGNALS and a.split('_')[0] != b.split('_')[0]
            and frozenset((a, b)) not in existing)


def propose(offices, weights, existing):
    """Choose a relevant office and let the model choose a new pair *within* it."""
    candidates = []
    for office in sorted(offices):
        active = offices[office]
        priority = {k: weights[k] + active[k]['score'] for k in active if k in weights}
        # One trigger per topic reduces the chance of two copies of the same metric.
        keep, seen = [], set()
        for k in sorted(priority, key=lambda i: (-priority[i], i)):
            topic = active[k]['topic']
            if topic not in seen:
                seen.add(topic)
                keep.append(k)
        eligible = [(a, b) for a, b in combinations(keep, 2) if compatible(a, b, existing)]
        if not eligible:
            continue
        strength = max(priority[a] + priority[b] for a, b in eligible)
        keys = [k for k in keep if any(k in pair for pair in eligible)]
        candidates.append((strength, office, keys, eligible))
    if not candidates:
        return None
    _, office, keys, choices = max(candidates, key=lambda row: row[0])
    return {'office': office, 'active': {k: offices[office][k] for k in keys}, 'choices': choices}


def prompts(draft):
    if not draft:
        return []
    return [{'编号': i, '观察': _SIGNALS[a][0], '追问': _SIGNALS[b][1] + '？'}
            for i, (a, b) in enumerate(draft['choices'])]


def build(office, by_id, a, b, existing):
    """Recheck on landing, even for a hand-edited URL or a link saved from an old session."""
    if not office or not compatible(a, b, existing):
        return None
    if not all(k in by_id and by_id[k]['available'] and by_id[k]['tone'] == 'risk' for k in (a, b)):
        return None
    return dict(first=a, next=b, key=a + '.' + b, office=office, adaptive=True,
                question=f'{_SIGNALS[a][0]}，{_SIGNALS[b][1]}？',
                check=f'先查{_SIGNALS[a][2]}，再查{_SIGNALS[b][2]}，核对两者的业务范围。',
                facts=[{f: by_id[k][f] for f in ('id', 'title', 'headline')} for k in (a, b)])


def resolve(draft, i):
    if not draft or type(i) is not int or not 0 <= i < len(draft['choices']):
        return None
    a, b = draft['choices'][i]
    return build(draft['office'], draft['active'], a, b, set())
