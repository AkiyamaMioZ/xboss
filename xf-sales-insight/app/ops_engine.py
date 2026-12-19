"""可复核的经营问题。只有这里计算数值，模型和排序器只消费结果。

每道题读取同一版本、同一业务范围的原始行。金额以分计算，除法保留分数，
生成可读结果时才舍入。按会计月严格寻址，不能用最近一条记录代替缺月。
"""
from collections import defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP, localcontext
from fractions import Fraction
import re

from .analytics import _period, _shift
from .ops_catalog import SINGLE_OFFICE_TITLES, catalog
from .ops_io import KEYS, SCHEMA, STAGES, month_end

_LABELS = {key: {f['key']: f['label'] for f in spec['fields']} for key, spec in SCHEMA.items()}
_FLOW = {'orders': '订货', 'revenue': '收入', 'cash': '回款'}
_TARGET = {'orders': 'order_target', 'revenue': 'revenue_target', 'cash': 'cash_target'}
_MEASURES = (*_FLOW, *_TARGET.values())
_RULES = {}


class _Missing(Exception):
    """一题资料不足时，其他题仍然可以计算。"""


def _need(ok, reason):
    if not ok:
        raise _Missing(reason)


def _rule(func):
    _RULES[func.__name__] = func
    return func


def _num(value):
    with localcontext() as ctx:
        # 两个大额字段相乘的情景测算可能超出 Decimal 的默认精度。
        ctx.prec = 54
        if isinstance(value, Fraction):
            raw = Decimal(value.numerator) / Decimal(value.denominator)
        else:
            raw = Decimal(str(value))
        rounded = raw.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    if raw and not rounded:
        return '<0.01' if raw > 0 else '>−0.01'
    return f'{rounded:,f}'.rstrip('0').rstrip('.')


def _money(fen):
    if fen is None:
        return '未填'
    for scale, suffix in ((10**10, '亿元'), (10**6, '万元')):
        if abs(fen) >= scale:
            return _num(Fraction(fen, scale)) + suffix
    return _yuan(fen)


def _yuan(fen):
    return _num(Fraction(fen, 100)) + '元' if fen is not None else '未填'


def _ratio(num, den):
    return Fraction(num, den) if den > 0 else None


def _percent(num, den):
    return _ratio(100 * num, den)


def _show(value, unit='%'):
    if value is None:
        return '—'
    if unit == '元':
        return _money(value)
    shown = _num(value)
    if unit == '%' and shown == '100' and value != 100:
        return ('<' if value < 100 else '>') + '100%'
    return shown + unit


def _pct(num, den):
    return _show(_percent(num, den))


def _delta(n):
    return ('增加' + _money(n)) if n > 0 else ('减少' + _money(-n)) if n < 0 else '持平'


def _gap(n):
    return '还差' + _money(n) if n > 0 else '超出' + _money(-n) if n < 0 else '刚好达标'


def _month(period):
    return f'{period[:4]}年{int(period[4:])}月'


def _sum(rows, key):
    return sum(r[key] for r in rows.values())


def _count_share(num, den):
    return min(1., abs(num) / abs(den)) if den else float(bool(num))


def _plot(title, points, unit='元', kind='bar'):
    """保留完整明细，类别图按已排好的顺序截取，趋势图保留全部月份。"""
    pairs = [(str(label), v) for label, v in points if v is not None]
    if len(pairs) > 10 and kind != 'line':
        pairs = pairs[:10]
        title += '（前10项）'
    if kind == 'bar' and any(v < 0 for label, v in pairs):
        kind = 'diverging'
    scale = 1
    if unit == '元' and any(abs(v) >= 10**6 for _, v in pairs):
        unit, scale = '万元', 10**6
    elif unit == '元':
        scale = 100
    data = [dict(label=label, value=float(v / scale),
                 display=_yuan(v) if scale > 1 else _show(v, unit)) for label, v in pairs]
    return dict(title=title, unit=unit, type=kind, points=data)


def _grid(title, columns, rows):
    return dict(title=title, columns=columns.split(),
                rows=[[str(x) if x is not None else '—' for x in r] for r in rows])


def _answer(headline, summary, action, formula, reason, metrics, chart, table, tone='watch', strength=.5):
    # 重要性由异常方向和实际幅度共同决定。个人偏好由调用方另行加权。
    base, span = {'risk': (.62, .36), 'watch': (.34, .27),
                  'gain': (.39, .28), 'neutral': (.09, .13)}[tone]
    score = round(base + span * min(1., max(0., float(strength))), 5)
    return dict(available=True, score=score, tone=tone, headline=headline, summary=summary,
                action=action, formula=formula, reason=reason,
                metrics=[dict(label=m[0], value=str(m[1]), hint=m[2] if len(m) > 2 else '') for m in metrics],
                chart=chart, table=table)


def _screen(hits, total, headline, summary, action, formula, trigger, metrics,
            chart_title, columns, unit='元', tone='risk'):
    """条件筛查。每项含排序值、类目和完整明细行。空集有明确业务含义。"""
    hits.sort(key=lambda r: -r[0])
    if hits:
        chart = _plot(chart_title, ((r[1], r[0]) for r in hits), unit)
    else:
        chart = _plot('本次筛查范围', [('符合条件', 0), ('其余', total)], '项')
    return _answer(headline, summary, action, formula, trigger if hits else '本次筛查未发现符合条件的记录',
                   metrics, chart, _grid('符合条件的明细' if hits else '无符合条件的记录',
                                         columns, (r[2] for r in hits)),
                   tone if hits else 'neutral', _count_share(len(hits), total))


class _Scope:
    """同一次 evaluate 共享索引。先过滤代表处，快照按月及业务主键隔离。"""

    def __init__(self, snapshot, period, office):
        self.period, self.office = _period(period), office
        self.end = month_end(period)
        self.tables = defaultdict(dict)
        self.references = defaultdict(list)
        self.duplicates = set()
        # 本引擎最长回看 14 个月（最近三个月与上年同期），不引用未来数据。
        first = _shift(period, -14)
        for source, key in KEYS.items():
            for row in snapshot.get(source, ()):
                if not first <= row['period'] <= period or (office and row['office'] != office):
                    continue
                pos = source, row['period']
                ident = row[key]
                if ident in self.tables[pos]:
                    # 导入器已拒绝重复主键。若有调用方直接传入重复行，完全相同的
                    # 记录只计一次，冲突的快照不能自行挑一条作为月末结果。
                    prev = self.tables[pos][ident]
                    if any(prev.get(k) != row.get(k) for k in _LABELS[source]):
                        self.duplicates.add(pos)
                    continue
                self.tables[pos][ident] = row
                self.references[pos].append(dict(source=source, **{
                    k: row[k] for k in ('period', 'office', 'row', 'code', 'invoice', 'sheet') if k in row
                }))
        self.single = bool(office) or len(self.tables.get(('ledger', period), {})) == 1


class _Case:
    def __init__(self, scope):
        self.scope = scope
        self.end, self.period = scope.end, scope.period
        self.used = {}

    def get(self, source, offset=0, fields=()):
        pos = source, _shift(self.period, offset)
        label = f'{pos[1]} {self.scope.office} {SCHEMA[source]["label"]}'.replace('  ', ' ')
        rows = self.scope.tables.get(pos)
        _need(rows, label + '没有记录')
        _need(pos not in self.scope.duplicates, label + '存在冲突的重复主键')
        for field in fields:
            missing = next((row for row in rows.values() if row.get(field) is None), None)
            if missing:
                raise _Missing(f'{label}的{missing[KEYS[source]]}缺少{_LABELS[source][field]}')
        self.used[pos] = self.scope.references[pos]
        return rows

    def ledger(self, *fields):
        return self.get('ledger', fields=fields)

    def months(self, offsets, *fields):
        # 全部范围的总额比较要求两端代表处集合一致，避免缺一行被解释为业务下滑。
        result = [self.get('ledger', n, fields) for n in offsets]
        names = set().union(*result)
        for offset, rows in zip(offsets, result):
            missing = names.difference(rows)
            if missing:
                raise _Missing(_shift(self.period, offset) + ' 缺少' + '、'.join(sorted(missing)[:3]) + '的月度经营记录')
        return result

    def pair(self, *fields):
        return self.months((-1, 0), *fields)

    def ytd(self, *fields):
        return self.months(range(1 - self.end.month, 1), *fields)

    def invoices(self, offset=0):
        return self.get('receivables', offset, ('amount', 'paid', 'due'))


def evaluate(snapshot, period, office=''):
    """返回独立、可 JSON 序列化的经营题结果。绝不写入快照或读取个人数据。"""
    scope = _Scope(snapshot, period, office)
    result = catalog()
    for question in result:
        if scope.single:
            question['title'] = SINGLE_OFFICE_TITLES.get(question['id'], question['title'])
        case = _Case(scope)
        try:
            answer = _RULES[question['id']](case)
            answer['evidence'] = [r for refs in case.used.values() for r in refs]
        except _Missing as e:
            answer = dict(available=False, score=0., tone='neutral', headline='数据不足',
                          summary='', action='', reason=str(e), formula='', metrics=[],
                          chart=_plot('', []), table=_grid('', '', []), evidence=[])
        question.update(answer)
    return result


# 费用预算 --------------------------------------------------------------------


@_rule
def budget_pressure(c):
    rows = c.ledger('budget', 'expense')
    budget, spent = _sum(rows, 'budget'), _sum(rows, 'expense')
    groups = sorted(((r['expense'] - r['budget'], k) for k, r in rows.items()), reverse=True)
    exceeded = [(x, k) for x, k in groups if x > 0]
    extra = sum(x for x, k in exceeded)
    net = ('超支' if spent > budget else '结余') + _money(abs(spent - budget))
    detail = (f'{exceeded[0][1]}超支最多，超过预算{_money(exceeded[0][0])}。' if exceeded
              else '本期各代表处均未超过预算。')
    headline = f'{len(exceeded)}家超预算，整体{net}' if exceeded else f'本月未超预算，合计{net}'
    if c.scope.single:
        headline, detail = '本月费用' + net, ''
    return _answer(
        headline,
        f'本月费用{_money(spent)}，预算{_money(budget)}。{detail}',
        '先对照超支明细核实大额费用、调拨和审批记录，再决定是否调整额度。',
        '费用偏差为实际费用减可用预算。超支额只加正差，合计余量按全部代表处净额计算。零预算不算执行率。',
        '费用已超预算' if spent > budget else '局部超支被其他结余抵消' if exceeded else '费用在预算内',
        [('可用预算', _money(budget)), ('实际费用', _money(spent)), ('预算执行率', _pct(spent, budget)),
         ('超支合计', _money(extra), '仅含超过预算的部分')],
        _plot('费用偏差，正值为超支', ((k, x) for x, k in groups), kind='diverging'),
        _grid('代表处预算执行', '代表处 预算 费用 偏差 执行率',
              ((k, _yuan(rows[k]['budget']), _yuan(rows[k]['expense']), _yuan(x),
                _pct(rows[k]['expense'], rows[k]['budget'])) for x, k in groups)),
        'risk' if exceeded else 'neutral', _count_share(extra * 4, budget))


@_rule
def budget_room(c):
    rows = c.ledger('budget', 'expense', 'revenue', 'revenue_target')
    valid = [r for r in rows.values() if r['revenue_target'] > 0]
    _need(valid, '当月没有正数收入目标，无法判断收入达标状态')
    hits, gap = [], 0
    for r in valid:
        room = r['budget'] - r['expense']
        miss = r['revenue_target'] - r['revenue']
        if room > 0 and miss > 0:
            gap += miss
            hits.append((room, r['office'], (r['office'], _yuan(room), _yuan(miss),
                                             _pct(r['revenue'], r['revenue_target']))))
    reserve = sum(h[0] for h in hits)
    summary = f'有正数收入目标的{len(valid)}家中，符合两项条件的代表处合计收入缺口{_money(gap)}。'
    if c.scope.single:
        r = valid[0]
        summary = f'预算减费用为{_money(r["budget"] - r["expense"])}，收入目标{_gap(r["revenue_target"] - r["revenue"])}。'
    return _screen(
        hits, len(valid), f'{len(hits)}家收入未达标仍有{_money(reserve)}预算' if hits else '未发现预算有余且收入未达标的代表处',
        summary,
        '逐项查清剩余额度是否已有用途，确认短期能推进的签收或验收事项。',
        '只计预算大于费用，且收入低于正数收入目标的代表处。预算余量不折算成可实现收入。',
        '收入缺口与未用预算并存',
        [('符合条件', f'{len(hits)}家'), ('可用余量', _money(reserve)), ('收入缺口', _money(gap))],
        '未用预算', '代表处 预算余量 收入缺口 完成率', tone='watch')


@_rule
def budget_ytd(c):
    periods = c.ytd('budget', 'expense')
    detail, points = [], []
    budget = spent = gross = 0
    for rows in periods:
        period = next(iter(rows.values()))['period']
        b, e = _sum(rows, 'budget'), _sum(rows, 'expense')
        budget, spent, gross = budget + b, spent + e, gross + max(e - b, 0)
        points.append((period, e - b))
        detail.append((period, _yuan(b), _yuan(e), _yuan(e - b), _yuan(budget - spent)))
    peak, value = max(points, key=lambda x: x[1])
    focus = f'{_month(peak)}超支最多，达{_money(value)}。' if value > 0 else '各月合计均未超预算。'
    return _answer(
        '年内累计' + ('超支' if spent > budget else '结余') + _money(abs(spent - budget)),
        f'一月至本期累计支出{_money(spent)}，预算{_money(budget)}。{focus}',
        '对照峰值月份的审批单与费用归属月，确认结余额度是否允许跨月调剂。',
        '逐月汇总一月至所选月的发生额。月度偏差为费用减预算，累计余量为累计预算减累计费用。',
        '累计预算已用尽' if spent >= budget else '曾有月份超支' if gross else '累计费用在预算内',
        [('累计预算', _money(budget)), ('累计支出', _money(spent)), ('累计执行率', _pct(spent, budget)),
         ('超支月份合计', _money(gross))],
        _plot('每月费用偏差', points, kind='line'),
        _grid('年内费用轨迹', '会计期 预算 费用 当月偏差 累计余量', detail),
        'risk' if spent > budget else 'watch' if gross else 'neutral', _count_share(gross * 6, budget))


@_rule
def budget_acceleration(c):
    prev, now = c.pair('expense', 'travel')
    exp = _sum(now, 'expense') - _sum(prev, 'expense')
    trip = _sum(now, 'travel') - _sum(prev, 'travel')
    other = exp - trip
    rows = []
    for k, r in now.items():
        e, t = r['expense'] - prev[k]['expense'], r['travel'] - prev[k]['travel']
        rows.append((k, _yuan(t), _yuan(e - t), _yuan(e)))
    return _answer(
        '费用环比' + _delta(exp), f'差旅费{_delta(trip)}，其他支出{_delta(other)}。两项合计费用{_delta(exp)}。',
        '对照差旅与非差旅的费用明细，先核查金额变动最大的项目。',
        '其他支出为实际费用减差旅费。两项本月减上月的变化严格相加为费用总变化。',
        '两类费用反向变动' if trip * other < 0 else '拆解本月费用变化',
        [('上月费用', _money(_sum(prev, 'expense'))), ('本月费用', _money(_sum(now, 'expense'))),
         ('差旅变动', _money(trip)), ('其他变动', _money(other))],
        _plot('两类支出环比增减', [('差旅费', trip), ('其他支出', other)], kind='diverging'),
        _grid('费用增减明细', '代表处 差旅变动 其他变动 费用总变动', rows),
        'watch' if exp > 0 else 'neutral', _count_share(exp * 4, _sum(prev, 'expense')))


@_rule
def budget_travel(c):
    prev, now = c.pair('expense', 'travel')
    valid = [k for k in now if min(now[k]['expense'], prev[k]['expense']) > 0]
    _need(valid, '本月和上月需有实际费用均大于零的同一代表处，才能比较差旅占比')
    hits = []
    for k in valid:
        a, b = (_percent(d[k]['travel'], d[k]['expense']) for d in (prev, now))
        if b > a:
            hits.append((b - a, k, (k, _show(a), _show(b), _show(b - a, '个百分点'),
                                    _yuan(now[k]['travel'] - prev[k]['travel']))))
    top = max(hits, default=None)
    summary = f'{len(valid)}家可比较，有{len(hits)}家差旅占比上升。所选范围本月差旅总额{_money(_sum(now, "travel"))}。'
    if c.scope.single:
        k = valid[0]
        old, cur = prev[k], now[k]
        summary = (f'差旅占比从上月的{_pct(old["travel"], old["expense"])}变为本月的{_pct(cur["travel"], cur["expense"])}。'
                   f'差旅费{_delta(cur["travel"] - old["travel"])}。')
    return _screen(
        hits, len(valid), f'{top[1]}差旅占比上升{_show(top[0], "个百分点")}' if top else '未发现差旅占比上升',
        summary,
        '比对出差申请与票据，并核查其他支出减少对差旅占比的影响。',
        '差旅占比为差旅费除以实际费用。只比较两期费用均为正的代表处，以本月占比减上月占比。',
        '差旅占用的费用份额上升',
        [('占比上升', f'{len(hits)}家'), ('可比范围', f'{len(valid)}/{len(now)}家'),
         ('整体差旅占比', _pct(_sum(now, 'travel'), _sum(now, 'expense')))],
        '差旅占比升幅', '代表处 上月占比 本月占比 升幅 差旅金额变动', '个百分点', tone='watch')


@_rule
def budget_cut(c):
    prev, now = c.pair('budget', 'expense')
    hits, cuts = [], 0
    for k, r in now.items():
        cut, saving = prev[k]['budget'] - r['budget'], prev[k]['expense'] - r['expense']
        if cut > 0:
            cuts += 1
            if cut > saving:
                hits.append((cut - saving, k, (k, _yuan(cut), _yuan(-saving), _yuan(cut - saving))))
    gap = sum(h[0] for h in hits)
    summary = f'{cuts}家预算较上月下调，其中{len(hits)}家实际节约额低于预算削减额。'
    if c.scope.single:
        summary = (f'预算较上月{_delta(_sum(now, "budget") - _sum(prev, "budget"))}，'
                   f'实际费用{_delta(_sum(now, "expense") - _sum(prev, "expense"))}。')
    return _screen(
        hits, len(now), f'{len(hits)}家费用压降不足，差{_money(gap)}' if hits else '未发现预算下调后费用少降的情况',
        summary,
        '检查已签合同、固定开支和费用入账时差，调整剩余可控支出。',
        '筛选预算下调的代表处。压降差额为预算削减额减费用节约额，费用增加时节约额为负。',
        '费用收缩慢于预算下调',
        [('下调预算', f'{cuts}家'), ('压降不足', f'{len(hits)}家'), ('少降金额', _money(gap))],
        '费用压降差额', '代表处 预算削减 费用变动 压降差额', tone='watch')


def _streak(c, upper, lower, heading, lead, condition, action, require_target=False):
    periods = c.months((-2, -1, 0), upper, lower)
    hits, valid = [], 0
    for k in periods[-1]:
        if require_target and any(d[k][upper] <= 0 for d in periods):
            continue
        valid += 1
        gaps = [d[k][upper] - d[k][lower] for d in periods]
        if all(x > 0 for x in gaps):
            hits.append((sum(gaps), k, (k, *map(_yuan, gaps), _yuan(sum(gaps)))))
    _need(valid, '连续三个月都需要正数回款目标，才能判断连续未达标')
    gap = sum(h[0] for h in hits)
    prefix = '' if c.scope.single else f'{len(hits)}家'
    summary = f'{valid}家可比代表处中，{len(hits)}家{heading}。{lead}'
    if c.scope.single:
        labels = _LABELS['ledger']
        values = '、'.join(_money(_sum(d, upper) - _sum(d, lower)) for d in periods)
        summary = f'最近三个月，{labels[upper]}减{labels[lower]}依次为{values}。{lead}'
    return _screen(
        hits, valid, f'{prefix}{heading}，累计差额{_money(gap)}' if hits else f'未发现{heading}的代表处',
        summary,
        action, f'从{_shift(c.period, -2)}到{c.period}逐月比较，{condition}。只汇总连续三个月都符合条件的差额。',
        heading, [('符合条件', f'{len(hits)}家'), ('可比范围', f'{valid}/{len(periods[-1])}家'), ('累计差额', _money(gap))],
        '连续三月累计差额', '代表处 ' + ' '.join(_shift(c.period, n) for n in (-2, -1, 0)) + ' 累计差额')


@_rule
def budget_streak(c):
    return _streak(c, 'expense', 'budget', '连续三个月超支', '每个月单独判断超支。',
                   '实际费用大于可用预算', '检查连续发生的费用科目，判断是否需要调整预算基数或审批节奏。')


@_rule
def budget_spike(c):
    *history, now = c.months((-3, -2, -1, 0), 'expense')
    hits, valid = [], 0
    for k, r in now.items():
        mean = Fraction(sum(d[k]['expense'] for d in history), 3)
        if mean <= 0:
            continue
        valid += 1
        if r['expense'] * 10 > mean * 13:
            rise = r['expense'] - mean
            hits.append((rise, k, (k, _yuan(mean), _yuan(r['expense']), _yuan(rise), _pct(rise, mean))))
    _need(valid, '前三个月费用均值均不为正，无法判断相对增幅')
    summary = f'{valid}家有正数基线，本月其中{len(hits)}家费用增幅超过30%。'
    if c.scope.single:
        baseline = Fraction(sum(_sum(d, 'expense') for d in history), 3)
        amount = _sum(now, 'expense')
        summary = f'前三个月平均费用{_money(baseline)}，本月{_money(amount)}，相对变化{_pct(amount - baseline, baseline)}。'
    return _screen(
        hits, valid, f'{len(hits)}家费用比前三月均值高出三成以上' if hits else '未发现费用较前三月均值上升超三成',
        summary,
        '先按费用单据确认集中报销或一次性采购，再决定是否收紧审批。',
        '基线为本月之前连续三个月的平均费用。只计基线为正且本月费用严格大于基线1.3倍的代表处。',
        '本月费用较前三月均值上升超30%',
        [('异常范围', f'{len(hits)}家'), ('可比范围', f'{valid}/{len(now)}家'),
         ('高于均值合计', _money(sum(h[0] for h in hits)))],
        '比基线多支出', '代表处 前三月均值 本月费用 超出金额 增幅')


@_rule
def budget_base(c):
    rows = c.ledger('budget', 'expense')
    hits = [(r['expense'], k, (k, _yuan(r['budget']), _yuan(r['expense'])))
            for k, r in rows.items() if r['budget'] == 0 and r['expense'] > 0]
    spent = sum(h[0] for h in hits)
    return _screen(
        hits, len(rows), f'零预算支出合计{_money(spent)}' if hits else '未发现零预算支出',
        (f'本月费用预算{_money(_sum(rows, "budget"))}，实际费用{_money(_sum(rows, "expense"))}。' if c.scope.single else
         f'{len(rows)}家代表处中，有{len(hits)}家预算为零且实际发生费用。'),
        '对照调整单核查预算调拨生效日及临时支出授权。',
        '只筛选可用预算明确为零且实际费用大于零的记录，空白预算不能视为零。',
        '有费用但无预算额度',
        [('零预算支出', _money(spent)), ('涉及代表处', f'{len(hits)}家'), ('全部费用', _money(_sum(rows, 'expense')))],
        '零预算下发生的费用', '代表处 预算 实际费用')


@_rule
def budget_yoy(c):
    old, now = c.months((-12, 0), 'expense', 'budget')
    delta_b = _sum(now, 'budget') - _sum(old, 'budget')
    delta_e = _sum(now, 'expense') - _sum(old, 'expense')
    diff = delta_b - delta_e
    groups = sorted((r['budget'] - old[k]['budget'] - r['expense'] + old[k]['expense'], k)
                    for k, r in now.items())
    return _answer(
        '预算余量同比' + _delta(diff),
        f'与{_month(_shift(c.period, -12))}相比，预算{_delta(delta_b)}，费用{_delta(delta_e)}。',
        '先复核余量收窄的代表处，确认预算调整、费用归属和一次性支出。',
        '预算余量为预算减费用。余量同比变化等于预算同比增量减费用同比增量。',
        '预算余量比去年同期更紧' if diff < 0 else '核对预算与费用同比增量',
        [('预算变动', _money(delta_b)), ('费用变动', _money(delta_e)), ('余量变动', _money(diff))],
        _plot('预算余量同比变化', ((k, x) for x, k in groups), kind='diverging'),
        _grid('去年同期至本月', '代表处 预算变动 费用变动 余量变动',
              ((k, _yuan(now[k]['budget'] - old[k]['budget']), _yuan(now[k]['expense'] - old[k]['expense']),
                _yuan(x)) for x, k in groups)),
        'watch' if diff < 0 else 'neutral', _count_share(diff * 4, _sum(old, 'budget')))


# 订货、收入、回款 -------------------------------------------------------------


def _covered_flows(periods, targets=False):
    """只在整项指标资料齐备时计算该项。不同代表处的空白行不零填。"""
    usable, reasons = {}, []
    for key, label in _FLOW.items():
        fields = (key, _TARGET[key]) if targets else (key,)
        missing = next(((r, f) for d in periods for r in d.values() for f in fields if r.get(f) is None), None)
        if missing:
            r, field = missing
            reasons.append(f'{r["period"]}{r["office"]}缺少{_LABELS["ledger"][field]}')
        else:
            usable[key] = label
    _need(usable, '，'.join(reasons))
    return usable, reasons


@_rule
def flow_balance(c):
    prev, now = c.pair()
    items, reasons = _covered_flows((prev, now))
    base, cur = ({k: _sum(d, k) for k in items} for d in (prev, now))
    diff = {key: cur[key] - base[key] for key in items}
    lead = max(diff, key=lambda k: abs(diff[k]))
    answer = _answer(
        _FLOW[lead] + '环比' + _delta(diff[lead]) if diff[lead] or len(items) == 1 else '可比金额环比均持平',
        '本月' + '，'.join(f'{v}{_money(cur[k])}，环比{_delta(diff[k])}' for k, v in items.items()) + '。' +
        ('另有指标未纳入，' + '，'.join(reasons) + '。' if reasons else ''),
        '根据变化金额，复核相关新签、验收确认或到账日期是否跨月。',
        '只比较各代表处两期齐全的指标，按变化金额的绝对值确认波动最大项。上月基数非正时不展示增长率。',
        '复核' + '、'.join(items.values()) + '环比', [(v, _money(cur[k]), '环比' + _delta(diff[k])) for k, v in items.items()],
        _plot('可比金额环比变化', ((v, diff[k]) for k, v in items.items()), kind='diverging'),
        _grid('订收回发生额', '指标 上月 本月 增减 环比',
              ((v, _yuan(base[k]), _yuan(cur[k]), _yuan(diff[k]), _pct(diff[k], base[k])) for k, v in items.items())),
        'watch' if diff[lead] < 0 else 'gain' if diff[lead] else 'neutral', _count_share(diff[lead] * 3, base[lead]))
    if reasons:
        answer['title'] = '、'.join(items.values()) + '本月环比变化如何？'
    return answer


def _revenue_comparison(c, key, action, note):
    rows = c.ledger(key, 'revenue')
    amount, revenue = _sum(rows, key), _sum(rows, 'revenue')
    gaps = sorted(((r['revenue'] - r[key], k) for k, r in rows.items()), reverse=True)
    deficit = sum(max(x, 0) for x, k in gaps)
    label = _FLOW[key]
    verdict = ('低于收入' + _money(revenue - amount) if amount < revenue else
               '高于收入' + _money(amount - revenue) if amount > revenue else '与收入持平')
    summary = f'{sum(x > 0 for x, k in gaps)}家代表处{label}低于收入，单算这些代表处差额为{_money(deficit)}。'
    if c.scope.single or not deficit:
        summary = f'本月{label}{_money(amount)}，收入{_money(revenue)}。'
    return _answer(
        f'本月{label}{verdict}',
        summary + note,
        action,
        f'按本月收入减{label}排序，正值表示{label}偏低。整体比率为合计{label}除以合计收入，收入非正时不计算。',
        f'存在{label}低于收入的区域' if deficit else f'{label}均不低于收入',
        [(label, _money(amount)), ('收入', _money(revenue)), (label + '收入比', _pct(amount, revenue)),
         ('局部差额', _money(deficit), '只加正差')],
        _plot('收入减' + label, ((k, x) for x, k in gaps), kind='diverging'),
        _grid('本月规模对照', f'代表处 {label} 收入 收入减{label} {label}收入比',
              ((k, _yuan(rows[k][key]), _yuan(rows[k]['revenue']), _yuan(x),
                _pct(rows[k][key], rows[k]['revenue'])) for x, k in gaps)),
        'risk' if amount < revenue else 'watch' if deficit else 'neutral', _count_share(deficit * 3, revenue))


@_rule
def flow_orders(c):
    return _revenue_comparison(c, 'orders', '复核新签时间和在手项目消耗，确认后续可交付的订单储备。',
                               '当期订货与收入可能来自不同批次，差额不代表在手订单余额。')


@_rule
def flow_cash(c):
    return _revenue_comparison(c, 'cash', '对照客户约定付款节点和实际到账记录，确认本期差额是否延续。',
                               '回款可能对应前期收入，当月差额不能替代应收余额。')


def _opposite_changes(c, up, down, action):
    prev, now = c.pair(up, down)
    hits, growth = [], 0
    for k, r in now.items():
        rise, fall = r[up] - prev[k][up], prev[k][down] - r[down]
        if rise > 0 and fall > 0:
            growth += rise
            hits.append((fall, k, (k, _yuan(rise), _yuan(fall), _yuan(r[up]), _yuan(r[down]))))
    a, b = _LABELS['ledger'][up], _LABELS['ledger'][down]
    fall = sum(h[0] for h in hits)
    reason = a + '上升、' + b + '下降'
    headline = f'{len(hits)}家{reason}' if hits else f'未发现{reason}的代表处'
    observation = (f'符合条件的代表处合计{a}增加{_money(growth)}，{b}减少{_money(fall)}。两项变动的原因仍需核实。'
                   if hits else f'本月与上月逐家比较，共核对{len(now)}家代表处。')
    if c.scope.single and hits:
        headline = f'{a}{_delta(_sum(now, up) - _sum(prev, up))}，{b}{_delta(_sum(now, down) - _sum(prev, down))}'
        observation = f'本月{a}{_money(_sum(now, up))}，{b}{_money(_sum(now, down))}。'
    return _screen(
        hits, len(now), headline, observation,
        action, f'对同一代表处比较本月和上月，只计{a}增加且{b}减少的情况。按{b}减少额从高到低排列。',
        reason, [('涉及代表处', f'{len(hits)}家'), (a + '增加', _money(growth)), (b + '减少', _money(fall))],
        b + '减少额', f'代表处 {a}增加 {b}减少 本月{a} 本月{b}')


@_rule
def flow_diverge(c):
    return _opposite_changes(c, 'orders', 'revenue', '核实新增订货的交付周期，再对照本月验收进度和收入确认清单。')


@_rule
def flow_slippage(c):
    return _opposite_changes(c, 'revenue', 'cash', '按客户定位回款推迟的单据，区分未到期、付款延迟和账期调整。')


@_rule
def flow_run(c):
    return _streak(c, 'revenue', 'cash', '连续三月回款低于收入', '收入与回款的累计差额不能直接当作应收余额。',
                   '收入高于回款', '复核连续三个月的到账流水和账期，确定主要欠款客户及下一次催收日期。')


@_rule
def flow_drivers(c):
    prev, now = c.pair('revenue')
    if c.scope.single:
        a, b = _sum(prev, 'revenue'), _sum(now, 'revenue')
        return _answer(
            '本月收入' + _delta(b - a), f'上月收入{_money(a)}，本月收入{_money(b)}。',
            '对照大额收入确认节点，核实采购与验收是否跨月。',
            '收入变化为本月收入减上月收入。上月收入非正时不展示增长率。', '核对本月收入变化',
            [('上月收入', _money(a)), ('本月收入', _money(b)), ('环比', _pct(b - a, a))],
            _plot('两个月的收入', [(_shift(c.period, -1), a), (c.period, b)]),
            _grid('本月与上月收入对照', '代表处 上月收入 本月收入 金额变化 环比',
                  [(next(iter(now)), _yuan(a), _yuan(b), _yuan(b - a), _pct(b - a, a))]),
            'risk' if b < a else 'gain' if b > a else 'neutral', _count_share(b - a, a))
    groups = sorted((r['revenue'] - prev[k]['revenue'], k) for k, r in now.items())
    gain, loss = sum(max(x, 0) for x, k in groups), sum(max(-x, 0) for x, k in groups)
    if gain and loss:
        headline = f'{groups[0][1]}收入减少{_money(-groups[0][0])}'
    elif loss:
        headline = '收入减少' + _money(loss) + '，无增长项'
    else:
        headline = '收入增长' + _money(gain) + '，无下滑项' if gain else '各代表处收入均持平'
    focus = f'其中{groups[0][1]}占全部降幅的{_pct(-groups[0][0], loss)}。' if loss else ''
    return _answer(
        headline,
        f'增长项合计{_money(gain)}，下滑项合计{_money(loss)}，净额{_delta(gain - loss)}。{focus}',
        '按降幅排序核查客户采购节奏、交付和验收时间，再确认是否需要跨区支持。',
        '逐家用本月收入减上月收入。增长项加正差，下滑项加负差的绝对值，净变化为两者之差。',
        '增长与下滑相互抵消' if gain and loss else '复核区域收入变化',
        [('增长合计', _money(gain)), ('下滑合计', _money(loss)), ('净变化', _money(gain - loss))],
        _plot('收入环比变化，先看下滑项', ((k, x) for x, k in groups), kind='diverging'),
        _grid('收入变化来源', '代表处 上月收入 本月收入 金额变化 环比',
              ((k, _yuan(prev[k]['revenue']), _yuan(now[k]['revenue']), _yuan(x),
                _pct(x, prev[k]['revenue'])) for x, k in groups)),
        'risk' if loss > gain else 'watch' if loss else 'gain' if gain else 'neutral',
        _count_share(loss if loss else gain, _sum(prev, 'revenue')))


@_rule
def flow_yoy(c):
    year, prev, now = c.months((-12, -1, 0), 'revenue')
    current = _sum(now, 'revenue')
    old, last = _sum(year, 'revenue'), _sum(prev, 'revenue')
    yoy, mom = current - old, current - last
    direction = ('同比、环比反向' if yoy * mom < 0 else '同比、环比均上升' if min(yoy, mom) > 0 else
                 '同比、环比均下降' if max(yoy, mom) < 0 else '同比、环比均持平' if yoy == mom == 0 else
                 '同比持平' if yoy == 0 else '环比持平')
    return _answer(
        f'收入{direction}',
        f'本月收入{_money(current)}，较去年同期{_delta(yoy)}，较上月{_delta(mom)}。',
        '对照两期基数和大额合同确认日，复核季节性与一次性收入的影响。',
        '同比分母取去年同月，环比分母取上月。用金额差判断方向，分母非正时增长率留空。',
        '收入变化方向出现分歧' if yoy * mom < 0 else '对照长短期收入趋势',
        [('本月收入', _money(current)), ('同比', _pct(yoy, old), _delta(yoy)), ('环比', _pct(mom, last), _delta(mom))],
        _plot('收入对照', [(_shift(c.period, -12), old), (_shift(c.period, -1), last), (c.period, current)]),
        _grid('三期同口径收入', '代表处 去年同期 上月 本月 同比 环比',
              ((k, _yuan(year[k]['revenue']), _yuan(prev[k]['revenue']), _yuan(r['revenue']),
                _pct(r['revenue'] - year[k]['revenue'], year[k]['revenue']),
                _pct(r['revenue'] - prev[k]['revenue'], prev[k]['revenue'])) for k, r in now.items())),
        'risk' if max(yoy, mom) < 0 else 'gain' if min(yoy, mom) > 0 else 'watch',
        max(_count_share(yoy * 2, old), _count_share(mom * 2, last)))


@_rule
def flow_concentration(c):
    prev, now = c.pair('orders')
    _need(len(now) > 1, '剔除头部后比较订货，需选择至少两家代表处')
    groups = sorted(((r['orders'], k) for k, r in now.items()), reverse=True)
    _need(groups[0][0] > 0, '本月各代表处订货均未超过零，无法判断头部订货集中度')
    heads = {k for x, k in groups if x == groups[0][0]}
    _need(len(heads) < len(now), '所有代表处订货并列，剔除头部后没有可比较的代表处')
    total, last = _sum(now, 'orders'), _sum(prev, 'orders')
    lead = sum(now[k]['orders'] for k in heads)
    other = total - lead
    baseline = last - sum(prev[k]['orders'] for k in heads)
    rest = other - baseline
    headline = '剔除订货第一名，其他地区' + _delta(rest)
    return _answer(
        headline, f'本月头部{len(heads)}家订货{_money(lead)}，全部订货环比{_delta(total - last)}。'
        f'剔除相同代表处后，其余地区上月{_money(baseline)}、本月{_money(other)}。',
        '检查大额签单的可持续性，复盘其余地区的商机储备。',
        '按本月订货确定第一名，并列第一全部剔除。比较剩余代表处两个月的合计订货。基数非正时比率留空。',
        '剔除头部后订货转弱' if rest < 0 else '检验订货是否依赖头部地区',
        [('头部占比', _pct(lead, total)), ('整体环比', _pct(total - last, last)), ('剔除后环比', _pct(rest, baseline))],
        _plot('本月各代表处订货', ((k, x) for x, k in groups)),
        _grid('头部与其他地区', '代表处 分组 上月订货 本月订货 增减',
              ((k, '头部' if k in heads else '其他', _yuan(prev[k]['orders']), _yuan(x),
                _yuan(x - prev[k]['orders'])) for x, k in groups)),
        'risk' if rest < 0 < total - last else 'watch', _count_share(lead, total))


@_rule
def flow_trend(c):
    periods = c.months(range(-5, 1))
    items, reasons = _covered_flows(periods)
    base, cur = ({key: sum(_sum(m, key) for m in window) for key in items}
                 for window in (periods[:3], periods[3:]))
    diff = {key: cur[key] - base[key] for key in items}
    lead = min(diff, key=diff.get)
    headline = f'近三月{_FLOW[lead]}减少{_money(-diff[lead])}' if diff[lead] < 0 else '近三月订收回均未减少'
    if reasons:
        headline = f'近三月{_FLOW[lead]}' + _delta(diff[lead])
    answer = _answer(
        headline,
        f'{_month(_shift(c.period, -2))}至{_month(c.period)}，' +
        '，'.join(f'{v}{_money(cur[k])}（较前三月{_delta(diff[k])}）' for k, v in items.items()) + '。' +
        ('其余指标未纳入，' + '，'.join(reasons) + '。' if reasons else ''),
        '对照最近六个月的逐月明细，判断变化集中在单月还是多个连续月份。',
        '以所选月为末月，把连续六个月拆成前后两个三月区间。按资料齐全的指标比较各区间发生额之和。',
        '跨月规模收缩' if diff[lead] < 0 else '核对半年经营节奏',
        [(v, _money(cur[k]), '较前三月' + _delta(diff[k])) for k, v in items.items()],
        _plot('两段三个月发生额之差', ((v, diff[k]) for k, v in items.items()), kind='diverging'),
        _grid('连续六个月发生额', '会计期 ' + ' '.join(items.values()),
              ((_shift(c.period, n - 5), *(_yuan(_sum(d, k)) for k in items)) for n, d in enumerate(periods))),
        'watch' if diff[lead] < 0 else 'gain' if any(diff.values()) else 'neutral',
        max(_count_share(diff[k] * 3, base[k]) for k in items))
    if reasons:
        answer['title'] = '、'.join(items.values()) + '最近三个月与此前三个月相比如何？'
    return answer


# 应收月末快照 ---------------------------------------------------------------


def _balance(r):
    return r['amount'] - r['paid']


def _days(end, iso):
    return (end - date.fromisoformat(iso)).days


def _late(r, end):
    return _balance(r) > 0 and _days(end, r['due']) > 0


def _over_90(r, end):
    return _late(r, end) and _days(end, r['due']) > 90


def _unpaid(r, end):
    return _late(r, end) and r['paid'] == 0


def _open_invoices(c):
    return [r for r in c.invoices().values() if _balance(r) > 0]


def _ar_grid(invoices, end):
    return _grid('应收单据', '单据号 代表处 客户 到期日 逾期天数 原值 累计已收 余额',
                 ((r['invoice'], r['office'], r.get('customer'), r['due'], max(0, _days(end, r['due'])),
                   _yuan(r['amount']), _yuan(r['paid']), _yuan(_balance(r))) for r in invoices))


def _by_office(c):
    """对账只用实际有应收快照的代表处。没有单据行不意味着余额为零。"""
    open_amount, overdue = defaultdict(int), defaultdict(int)
    for r in c.invoices().values():
        k = r['office']
        open_amount[k] += _balance(r)
        overdue[k] += _balance(r) if _late(r, c.end) else 0
    return dict(open_amount), dict(overdue)


def _matching_offices(c, *fields):
    records = c.ledger(*fields)
    _, late = _by_office(c)
    offices = sorted(records.keys() & late.keys())
    _need(offices, '当月经营表和应收表没有同名代表处，无法交叉核对')
    return records, late, offices


@_rule
def ar_overdue(c):
    balances, late = _by_office(c)
    total, debt = sum(balances.values()), sum(late.values())
    opened = sorted(_open_invoices(c), key=lambda r: (_late(r, c.end), _balance(r)), reverse=True)
    count = sum(_late(r, c.end) for r in opened)
    ratio = '，占' + _pct(debt, total) if total else ''
    return _answer(
        f'台账逾期{_money(debt)}{ratio}' if debt else '台账没有逾期余额',
        f'截至{c.end}，重点应收有{len(opened)}笔未收清，余额{_money(total)}。其中{count}笔已逾期。',
        '先确认大额逾期单的到期日和实际到账，再按客户排定催收时点。',
        '每笔月末余额为应收原值减累计已收。到期日早于月末且余额为正才算逾期。逾期率为逾期余额除以台账未收余额。',
        '重点应收存在逾期' if count else '核验应收余额',
        [('未收余额', _money(total)), ('逾期余额', _money(debt)), ('逾期率', _pct(debt, total)),
         ('未逾期余额', _money(total - debt))],
        _plot('各代表处逾期余额', sorted(late.items(), key=lambda pair: -pair[1])),
        _ar_grid(opened, c.end), 'risk' if debt else 'neutral', _count_share(debt, total))


@_rule
def ar_age(c):
    buckets = {'1–30天': 0, '31–60天': 0, '61–90天': 0, '超过90天': 0}
    overdue = [r for r in _open_invoices(c) if _late(r, c.end)]
    overdue.sort(key=lambda r: r['due'])
    count = 0
    for r in overdue:
        days = _days(c.end, r['due'])
        label = '1–30天' if days <= 30 else '31–60天' if days <= 60 else '61–90天' if days <= 90 else '超过90天'
        buckets[label] += _balance(r)
        count += _over_90(r, c.end)
    total, long = sum(buckets.values()), buckets['超过90天']
    return _answer(
        f'{count}笔超过90天，合计{_money(long)}' if count else '暂无逾期超过90天的余额',
        f'台账有{len(overdue)}笔逾期，余额{_money(total)}。' +
        (f'最长逾期{_days(c.end, overdue[0]["due"])}天。' if overdue else ''),
        '按逾期天数核实争议单和付款承诺，优先复盘超过90天的未结事项。',
        '月末日减到期日为逾期天数。只计未清余额，恰好90天记在61至90天档。',
        '长期欠款待处理' if count else '复核逾期结构',
        [('超90天余额', _money(long)), ('占逾期余额', _pct(long, total)), ('超90天单据', f'{count}笔')],
        _plot('按逾期天数分层', buckets.items()), _ar_grid(overdue, c.end),
        'risk' if count else 'neutral', _count_share(long, total))


@_rule
def ar_customers(c):
    debt, counts = defaultdict(int), defaultdict(int)
    total = unnamed = 0
    for r in _open_invoices(c):
        if _late(r, c.end):
            total += _balance(r)
            if r.get('customer'):
                debt[r['customer']] += _balance(r)
                counts[r['customer']] += 1
            else:
                unnamed += _balance(r)
    _need(debt or not total, '逾期单据均缺少客户名称，无法按客户汇总')
    ranking = sorted(debt.items(), key=lambda x: (-x[1], x[0]))
    top = sum(x for k, x in ranking[:3])
    n = min(3, len(ranking))
    return _answer(
        f'已知客户前{n}名占逾期余额{_pct(top, total)}' if n else '台账没有逾期客户',
        (f'{ranking[0][0]}的{counts[ranking[0][0]]}笔单据合计逾期{_money(ranking[0][1])}。' if n else '当前无逾期余额。')
        + (f'另有{_money(unnamed)}未填客户，未参加排名。' if unnamed else ''),
        '按同名客户核对跨代表处单据，商定统一联系人和分批收款计划。',
        '按客户名称合并逾期余额，按余额降序取前三名，同额按名称排序。分母含客户未填的全部逾期余额。',
        '逾期集中在少数客户' if total and 2 * top >= total else '客户欠款集中度',
        [('已知逾期客户', f'{len(debt)}家'), ('前三名合计', _money(top)), ('全部逾期', _money(total))],
        _plot('客户逾期余额', ranking or [('逾期余额', 0)]),
        _grid('逾期客户', '客户 逾期单据 逾期余额 占全部逾期',
              ((k, counts[k], _yuan(x), _pct(x, total)) for k, x in ranking)),
        'watch' if total else 'neutral', _count_share(top, total))


@_rule
def ar_due(c):
    groups = {'1–7天': 0, '8–14天': 0, '15–21天': 0, '22–28天': 0, '29–30天': 0}
    due, opened = [], _open_invoices(c)
    for r in opened:
        days = -_days(c.end, r['due'])
        if 1 <= days <= 30:
            groups[list(groups)[(days - 1) // 7]] += _balance(r)
            due.append(r)
    peak = max(groups, key=groups.get)
    total = sum(groups.values())
    return _answer(
        f'未来30天有{_money(total)}到期' if due else '未来30天没有到期余额',
        f'{len(due)}笔单据将在月末后30天内到期。' + (f'第{peak}最集中，金额{_money(groups[peak])}。' if due else ''),
        '在集中到期前核对开票材料和客户付款批次，逐笔确认预计到账日。',
        '以月末次日为第1天，统计未来1至30天到期的未收余额，最后一组为两天。到期金额不等于实际到账预测。',
        '即将到期的应收待确认' if due else '核对近期到期分布',
        [('临近到期', f'{len(due)}笔'), ('到期余额', _money(total)), ('集中区间', peak if due else '—')],
        _plot('距月末的到期日分布', groups.items()),
        _ar_grid(sorted(due, key=lambda r: r['due']), c.end),
        'watch' if due else 'neutral', _count_share(total, sum(map(_balance, opened))))


def _paired(c, source):
    """同一固定码或单号跨月连接。未匹配记录从变化计算中排除。"""
    if source == 'receivables':
        prev, now = c.invoices(-1), c.invoices()
    else:
        prev, now = c.get(source, -1), c.get(source)
    pairs = [(prev[k], r) for k, r in now.items() if k in prev and r['office'] == prev[k]['office']]
    _need(pairs, f'上月与本月没有代表处及{_LABELS[source][KEYS[source]]}相同的可比记录')
    return prev, now, pairs


@_rule
def ar_new(c):
    prev, now, pairs = _paired(c, 'receivables')
    end = month_end(_shift(c.period, -1))
    hits = []
    for a, b in pairs:
        if _balance(a) > 0 and not _late(a, end) and _late(b, c.end):
            hits.append((_balance(b), b['invoice'], (b['invoice'], b['office'], b.get('customer'),
                                                    a['due'], b['due'], _days(c.end, b['due']), _yuan(_balance(b)))))
    total = sum(h[0] for h in hits)
    return _screen(
        hits, len(pairs), f'{len(hits)}笔转为逾期，余额{_money(total)}' if hits else '可比单据未出现新增逾期',
        f'{len(now)}笔本期单据中，{len(pairs)}笔与上期匹配。只计上月未清且未逾期、本月已逾期的单据。',
        '复核转逾期单据的签收、开票和付款审批节点，落实首次催收反馈。',
        '按同代表处同单据号匹配两个月末，分别按当期到期日判断逾期。新出现或缺失的单据不计入转逾期。',
        '上月正常的应收转为逾期',
        [('两期匹配', f'{len(pairs)}笔'), ('转为逾期', f'{len(hits)}笔'), ('转逾期余额', _money(total))],
        '转逾期余额', '单据号 代表处 客户 上月到期日 本月到期日 逾期天数 本月余额')


@_rule
def ar_recovery(c):
    prev, now, pairs = _paired(c, 'receivables')
    end = month_end(_shift(c.period, -1))
    overdue = [a for a in prev.values() if _late(a, end)]
    matched = [(a, b) for a, b in pairs if _late(a, end) and a['amount'] == b['amount']]
    _need(not overdue or matched, '上月逾期单据在本月没有同代表处、同单号、原值相同的记录，无法核实回收')
    base = sum(_balance(a) for a, b in matched)
    recovered = sum(b['paid'] - a['paid'] for a, b in matched)
    exclude = len(overdue) - len(matched)
    return _answer(
        f'上月逾期单净收回{_money(recovered)}' if recovered >= 0 and base else
        f'逾期单累计已收净减少{_money(-recovered)}' if base else '上月无逾期单据',
        f'上月{len(overdue)}笔逾期，{len(matched)}笔可比，本月末仍欠{_money(base - recovered)}。'
        + (f'{exclude}笔未匹配或原值变化，不能推定已收回。' if exclude else ''),
        '核对净收回金额与到账流水，单独确认冲回、变更原值及未匹配的单据。',
        '只计上月逾期且两月同代表处、单号、原值的记录。净收回为累计已收之差，回收率分母是可比单上月末余额。',
        '逾期单回收仍有缺口' if base > recovered else '复核实际回收',
        [('可比逾期余额', _money(base)), ('本月净收回', _money(recovered)), ('净回收率', _pct(recovered, base)),
         ('排除单据', f'{exclude}笔')],
        _plot('各单本月净收回', sorted(((b['invoice'], b['paid'] - a['paid']) for a, b in matched),
                                    key=lambda item: -abs(item[1])) or [('本月净收回', 0)], kind='diverging'),
        _grid('上月逾期单据回收', '单据号 代表处 上月余额 上月累计已收 本月累计已收 本月净收回 本月余额',
              ((a['invoice'], a['office'], _yuan(_balance(a)), _yuan(a['paid']), _yuan(b['paid']),
                _yuan(b['paid'] - a['paid']), _yuan(_balance(b))) for a, b in matched)),
        'watch' if base > recovered else 'gain' if base else 'neutral', _count_share(base - recovered, base))


@_rule
def ar_drift(c):
    prev, now, pairs = _paired(c, 'receivables')
    hits = []
    for a, b in pairs:
        if b['due'] > a['due'] and _balance(b) > 0:
            later = _days(date.fromisoformat(b['due']), a['due'])
            hits.append((_balance(b), b['invoice'], (b['invoice'], b['office'], a['due'], b['due'],
                                                    later, _yuan(_balance(b)))))
    total = sum(h[0] for h in hits)
    return _screen(
        hits, len(pairs), f'{len(hits)}笔展期未清，余额{_money(total)}' if hits else '未发现展期未清的可比单据',
        f'两期有{len(pairs)}笔单据可比，{len(hits)}笔到期日比上月记录更晚且仍有余额。',
        '对照补充协议、客户书面确认和原付款节点，确认账期调整依据。',
        '同代表处同单号，本月到期日晚于上月记录的到期日且仍有余额。只加本月末余额。',
        '未清单据的到期日推迟',
        [('可比较', f'{len(pairs)}笔'), ('展期未清', f'{len(hits)}笔'), ('相关余额', _money(total))],
        '展期未清余额', '单据号 代表处 原到期日 新到期日 延后天数 未收余额', tone='watch')


@_rule
def ar_unpaid(c):
    opened = _open_invoices(c)
    hits = [(_balance(r), r['invoice'], (r['invoice'], r['office'], r.get('customer'), r['due'],
                                        _days(c.end, r['due']), _yuan(_balance(r))))
            for r in opened if _unpaid(r, c.end)]
    total = sum(h[0] for h in hits)
    overdue = sum(_balance(r) for r in opened if _late(r, c.end))
    return _screen(
        hits, len(opened), f'{len(hits)}笔逾期未收首款，共{_money(total)}' if hits else '未发现逾期且累计已收为零的单据',
        f'本期台账逾期余额{_money(overdue)}，其中累计已收为零的单据余额{_money(total)}。',
        '先核查付款前置条件是否具备，再落实每张单据的首次付款日期。',
        '到期日早于月末、余额为正且累计已收为零。占比的分母为台账全部逾期余额。',
        '已过约定日期仍无首笔回款',
        [('零回款逾期单', f'{len(hits)}笔'), ('未收余额', _money(total)), ('占逾期余额', _pct(total, overdue))],
        '逾期未收首款', '单据号 代表处 客户 到期日 逾期天数 金额')


def _delayed(r, end):
    return r.get('stage') in STAGES and r['stage'] != '完成' and r.get('plan_date') and _days(end, r['plan_date']) > 0


@_rule
def ar_projects(c):
    projects = c.get('projects')
    invoices = c.invoices()
    linked = defaultdict(list)
    comparable, codes = 0, set()
    for r in invoices.values():
        p = projects.get(r.get('project'))
        if not p or p['office'] != r['office'] or p.get('stage') not in STAGES:
            continue
        if p['stage'] != '完成' and not p.get('plan_date'):
            continue
        comparable += 1
        codes.add(p['code'])
        if _late(r, c.end) and _delayed(p, c.end):
            linked[p['code']].append(r)
    _need(comparable, '当月应收缺少可匹配的同代表处项目固定码，或关联项目缺少阶段、计划完成日')
    hits = []
    for code, records in linked.items():
        p = projects[code]
        debt = sum(map(_balance, records))
        hits.append((debt, code, (code, p['office'], p.get('name'), _days(c.end, p['plan_date']),
                                  len(records), _yuan(debt))))
    total = sum(h[0] for h in hits)
    headline = f'{len(hits)}个延期项目有{_money(total)}逾期款' if hits else '可核对的项目未发现延期且逾期'
    if len(hits) == 1:
        headline = f'{hits[0][1]} 延期且有{_money(total)}逾期款'
    return _screen(
        hits, len(codes), headline,
        f'{len(invoices)}笔应收中有{comparable}笔可按固定码核对。延期项目下有{sum(map(len, linked.values()))}笔逾期单。',
        '逐码核对交付进度与付款条款，确认逾期款是否依赖尚未完成的节点。',
        '同月、同代表处、同固定码匹配。未完成且已过计划日，关联单据也已逾期才计入。只加应收余额，每个固定码计一次。',
        '项目进度与回款同时承压',
        [('涉及项目', f'{len(hits)}个'), ('逾期余额', _money(total)), ('可比单据', f'{comparable}/{len(invoices)}笔')],
        '延期项目关联逾期余额', '固定码 代表处 项目 延期天数 逾期单据 逾期余额')


@_rule
def ar_cash(c):
    rows, late, offices = _matching_offices(c, 'cash', 'cash_target')
    valid = [k for k in offices if rows[k]['cash_target'] > 0]
    _need(valid, '经营与应收可匹配的代表处均无正数回款目标')
    hits = [(late[k], k, (k, _yuan(rows[k]['cash']), _yuan(rows[k]['cash_target']),
                          _pct(rows[k]['cash'], rows[k]['cash_target']), _yuan(late[k]))) for k in valid
            if late[k] and rows[k]['cash'] >= rows[k]['cash_target']]
    total = sum(h[0] for h in hits)
    return _screen(
        hits, len(valid), (('' if c.scope.single else f'{len(hits)}家') + f'回款达标，仍有{_money(total)}逾期'
                           if hits else '可比范围未发现回款达标仍有逾期'),
        f'{len(rows)}家经营记录中有{len(valid)}家可比，{len(hits)}家完成当月回款目标但仍有逾期余额。',
        '将月度回款达标与历史欠款清理分开检查，落实逾期客户后续安排。',
        '只核对同月有应收记录和正数回款目标的代表处。回款不低于目标且逾期余额为正时列出。',
        '当月回款达标仍有逾期余额',
        [('符合条件', f'{len(hits)}家'), ('逾期余额', _money(total)), ('可比范围', f'{len(valid)}/{len(rows)}家')],
        '回款达标区域的逾期余额', '代表处 当月回款 回款目标 完成率 逾期余额')


# 代表处投入产出 -------------------------------------------------------------


def _efficiency(rows):
    valid = {k: r for k, r in rows.items() if r['expense'] > 0}
    _need(valid, '当期没有正数实际费用，不能计算每元费用的产出')
    ranking = sorted(((Fraction(r['revenue'], r['expense']), k) for k, r in valid.items()), reverse=True)
    return valid, ranking


@_rule
def roi_revenue(c):
    rows = c.ledger('expense', 'revenue')
    valid, ranking = _efficiency(rows)
    cost, revenue = _sum(valid, 'expense'), _sum(valid, 'revenue')
    rate = Fraction(revenue, cost)
    low, k = ranking[-1]
    highlight = f'{k}每元费用对应{_num(low)}元收入。' if len(valid) > 1 else ''
    return _answer(
        f'每元费用对应{_num(rate)}元收入',
        f'有正数费用的{len(valid)}家代表处合计费用{_money(cost)}，收入{_money(revenue)}。' + highlight,
        '按收入费用比核对高低两端的业务结构，再看毛利与实际回款能否支撑投入。',
        '收入费用比为当月收入除以实际费用。只计费用为正的代表处，整体按两项金额之和相除。仅反映同期规模关系。',
        '用同一口径比较收入产出效率',
        [('每元费用对应收入', _num(rate) + '元'), ('纳入费用', _money(cost)), ('可比范围', f'{len(valid)}/{len(rows)}家')],
        _plot('收入费用比', ((k, x) for x, k in ranking), '倍'),
        _grid('投入与产出', '代表处 费用 收入 收入费用比',
              ((k, _yuan(valid[k]['expense']), _yuan(valid[k]['revenue']), _show(x, '倍')) for x, k in ranking)),
        'watch', _count_share(rate - low, rate))


@_rule
def roi_margin(c):
    rows = c.ledger('gross_profit', 'expense')
    cost, margin = _sum(rows, 'expense'), _sum(rows, 'gross_profit')
    groups = sorted((r['gross_profit'] - r['expense'], k) for k, r in rows.items())
    deficit = sum(max(-x, 0) for x, k in groups)
    n = sum(x < 0 for x, k in groups)
    headline = f'{n}家毛利未覆盖费用，缺{_money(deficit)}' if n else '各代表处毛利均能覆盖费用'
    if c.scope.single:
        headline = f'毛利还差{_money(deficit)}才能覆盖费用' if n else '毛利已覆盖经营费用'
    return _answer(
        headline,
        f'合计毛利{_money(margin)}，经营费用{_money(cost)}。两者相减为{_money(margin - cost)}。',
        '优先拆解毛利不足区域的销售结构、折扣及费用科目，核实潜在改善项。',
        '覆盖差额为毛利减费用，未覆盖金额仅加负差的绝对值。该差额未扣除其他损益项目，不能当作净利润。',
        '存在毛利低于费用的区域' if n else '复核毛利覆盖程度',
        [('毛利', _money(margin)), ('费用', _money(cost)), ('毛利减费用', _money(margin - cost)),
         ('局部未覆盖', _money(deficit))],
        _plot('毛利减费用', ((k, x) for x, k in groups), kind='diverging'),
        _grid('毛利覆盖费用', '代表处 毛利 费用 差额 覆盖率',
              ((k, _yuan(rows[k]['gross_profit']), _yuan(rows[k]['expense']), _yuan(x),
                _pct(rows[k]['gross_profit'], rows[k]['expense'])) for x, k in groups)),
        'risk' if n else 'gain', _count_share(deficit * 3, cost))


@_rule
def roi_change(c):
    return _opposite_changes(c, 'expense', 'revenue', '核实新增投入对应的项目和预期见效月，逐一复盘本月收入缩减的原因。')


@_rule
def roi_cash(c):
    prev, now = c.pair('expense', 'cash')
    hits, valid = [], 0
    for k, r in now.items():
        if r['expense'] > 0 and prev[k]['expense'] > 0:
            valid += 1
            a, b = (Fraction(d[k]['cash'], d[k]['expense']) for d in (prev, now))
            if a > b:
                hits.append((a - b, k, (k, _show(a, '倍'), _show(b, '倍'), _show(a - b, '倍'),
                                        _yuan(r['cash'] - prev[k]['cash']), _yuan(r['expense'] - prev[k]['expense']))))
    _need(valid, '本月和上月需有实际费用都为正的同一代表处，才能比较回款效率')
    top = max(hits, default=None)
    return _screen(
        hits, valid, f'{top[1]}每元费用对应的回款少了{_num(top[0])}元' if top else '可比代表处的回款费用比均未下降',
        f'{valid}家两期费用均为正，其中{len(hits)}家每元费用对应的回款减少。',
        '同时核实费用基数变化和回款节奏，再检查大额逾期单据。',
        '回款费用比为回款除以费用。按上月比值减本月比值排序，差值单位为倍数，零费用不参与比较。',
        '每元费用对应的回款减少',
        [('效率下降', f'{len(hits)}家'), ('可比范围', f'{valid}/{len(now)}家'),
         ('最大降幅', _show(top[0], '倍') if top else '0倍')],
        '回款费用比下降值', '代表处 上月比值 本月比值 下降值 回款变动 费用变动', '倍', tone='watch')


@_rule
def roi_trip(c):
    old, prev, now = c.months((-2, -1, 0))
    c.get('ledger', -2, ('travel',))
    c.get('ledger', -1, ('travel', 'orders'))
    c.get('ledger', 0, ('orders',))
    groups = []
    for k, r in now.items():
        trip = prev[k]['travel'] - old[k]['travel']
        if trip > 0:
            groups.append((r['orders'] - prev[k]['orders'], k, trip))
    groups.sort()
    count = sum(x <= 0 for x, k, t in groups)
    return _answer(
        f'差旅增加后，{count}家订货未增' if groups else '上月没有差旅增加的代表处',
        f'上月有{len(groups)}家差旅费环比增加。这些代表处本月订货合计{_delta(sum(x for x, k, t in groups))}。'
        if groups else f'已比较{len(now)}家代表处的前两个月差旅费。',
        '对照上月出访计划和相关商机状态，按真实采购周期核实后续签单。',
        '先筛上月差旅高于上上月的代表处，再看本月订货减上月订货。先后变化不能单独证明差旅带来订单。',
        '差旅增加后次月订货未增' if count else '复核差旅后的订货变化',
        [('上月差旅增加', f'{len(groups)}家'), ('本月订货未增', f'{count}家'),
         ('差旅增量', _money(sum(t for x, k, t in groups)))],
        (_plot('上月差旅增加地区的本月订货变化', ((k, x) for x, k, t in groups), kind='diverging') if groups
         else _plot('上月差旅费环比变化', ((k, prev[k]['travel'] - old[k]['travel']) for k in now), kind='diverging')),
        _grid('差旅至次月订货', '代表处 上月差旅增量 上月订货 本月订货 本月订货变化',
              ((k, _yuan(t), _yuan(prev[k]['orders']), _yuan(now[k]['orders']), _yuan(x)) for x, k, t in groups)),
        'watch' if count else 'neutral', _count_share(count, len(groups)))


@_rule
def roi_weights(c):
    rows = c.ledger('gross_profit', 'expense')
    _need(len(rows) >= 2, '比较费用与毛利份额需要至少两家代表处')
    cost, margin = _sum(rows, 'expense'), _sum(rows, 'gross_profit')
    _need(cost > 0 and margin > 0, '比较份额需要合计费用和合计毛利均为正')
    groups = []
    for k, r in rows.items():
        a, b = _percent(r['expense'], cost), _percent(r['gross_profit'], margin)
        groups.append((a - b, k, a, b))
    groups.sort(reverse=True)
    delta, leader, share, contribution = groups[0]
    return _answer(
        f'{leader}费用份额高出{_show(delta, "个百分点")}' if delta > 0 else '费用份额和毛利贡献份额相同',
        f'{leader}占全部费用的{_show(share)}，贡献毛利的{_show(contribution)}。'
        f'有{sum(x > 0 for x, k, a, b in groups)}家费用份额高于毛利份额。',
        '分解毛利率和固定费用差异，核实是否有仍在投入期的项目。',
        '费用份额减毛利份额，均以所选范围金额合计为分母。负毛利按实际值计入，可产生负的贡献份额。',
        '资源份额与毛利贡献存在差距' if delta else '复核资源分配',
        [('最大正差', _show(delta, '个百分点')), ('合计费用', _money(cost)), ('合计毛利', _money(margin))],
        _plot('费用份额减毛利份额', ((k, x) for x, k, a, b in groups), '个百分点', 'diverging'),
        _grid('资源分配与毛利贡献', '代表处 费用份额 毛利份额 份额差',
              ((k, _show(a), _show(b), _show(x, '个百分点')) for x, k, a, b in groups)),
        'watch' if delta else 'neutral', _count_share(delta, 15))


@_rule
def roi_profit(c):
    prev, now = c.pair('gross_profit', 'revenue')
    hits, valid = [], 0
    for k, r in now.items():
        if min(prev[k]['revenue'], r['revenue']) <= 0:
            continue
        valid += 1
        a, b = (Fraction(d[k]['gross_profit'], d[k]['revenue']) for d in (prev, now))
        if a > b:
            exact = (a - b) * r['revenue']
            # 测算按每家代表处的分位金额汇总，避免大量互素的收入分母累乘。
            diff = (2 * exact.numerator + exact.denominator) // (2 * exact.denominator)
            hits.append((diff, k, (k, _show(a * 100), _show(b * 100), _yuan(r['revenue']),
                                    _yuan(r['gross_profit']), _yuan(diff))))
    _need(valid, '测算毛利率影响需要有两期收入均为正的代表处')
    impact = sum(h[0] for h in hits)
    return _screen(
        hits, valid, f'毛利率回落，测算少{_money(impact)}毛利' if hits else '可比代表处毛利率均未下降',
        f'{valid}家可比较，其中{len(hits)}家毛利率下降。测算只替换毛利率，保持本月实际收入不变。',
        '对照产品组合、折扣与单位成本核实毛利率变化，避免将测算额当作实际损失。',
        '在两期收入均为正的代表处中，仅计毛利率下降项。本月收入乘以上月与本月毛利率之差，逐家四舍五入到分后汇总。',
        '毛利率下降的敏感性测算',
        [('毛利率下降', f'{len(hits)}家'), ('测算影响', _money(impact)), ('可比范围', f'{valid}/{len(now)}家')],
        '按上月毛利率测算的少得毛利', '代表处 上月毛利率 本月毛利率 本月收入 本月毛利 测算差额', tone='watch')


@_rule
def roi_orders(c):
    periods = c.months((-14, -13, -12, -2, -1, 0), 'expense', 'orders')
    totals = [defaultdict(int), defaultdict(int)]
    groups = []
    for k in periods[-1]:
        values = [{field: sum(d[k][field] for d in months) for field in ('orders', 'expense')}
                  for months in (periods[:3], periods[3:])]
        if any(r['expense'] <= 0 for r in values):
            continue
        for g, r in zip(totals, values):
            for field in r:
                g[field] += r[field]
        a, b = (Fraction(r['orders'], r['expense']) for r in values)
        groups.append((b - a, k, a, b))
    _need(groups, '两段三个月的合计费用需均为正，才能对比订货投入产出')
    groups.sort()
    a, b = (Fraction(r['orders'], r['expense']) for r in totals)
    change = '上升' if b > a else '下降' if b < a else '持平'
    return _answer(
        '近三月订货费用比同比' + change,
        f'每元费用对应的订货由上年同期{_num(a)}元变为{_num(b)}元。'
        f'{len(groups)}家可比，{sum(x < 0 for x, k, p, q in groups)}家比值下降。',
        '优先复核订货产出下降的区域，核实跨月签单和费用入账时点。',
        '比较含本月的连续三个月及其上年同期。每段用合计订货除以合计费用，仅计两段费用均为正的代表处。',
        '订货产出同比' + change,
        [('上年同期', _show(a, '倍')), ('近三月', _show(b, '倍')), ('可比范围', f'{len(groups)}/{len(periods[-1])}家')],
        _plot('订货费用比同比变化', ((k, x) for x, k, p, q in groups), '倍', 'diverging'),
        _grid('三个月合计订货与费用之比', '代表处 上年同期 近三月 变化',
              ((k, _show(p, '倍'), _show(q, '倍'), _show(x, '倍')) for x, k, p, q in groups)),
        'watch' if b < a else 'gain' if b > a else 'neutral', _count_share((b - a) * 3, a))


@_rule
def roi_peers(c):
    rows = c.ledger('revenue', 'cash', 'expense')
    valid, ranking = _efficiency(rows)
    _need(len(valid) >= 2, '整体对标至少需要两家费用为正的代表处')
    cost = _sum(valid, 'expense')
    rev_avg, cash_avg = (Fraction(_sum(valid, k), cost) for k in ('revenue', 'cash'))
    hits = []
    for rev, k in ranking:
        r = valid[k]
        cash = Fraction(r['cash'], r['expense'])
        if rev < rev_avg and cash < cash_avg:
            hits.append((r['expense'], k, (k, _yuan(r['expense']), _show(rev, '倍'), _show(cash, '倍'))))
    return _screen(
        hits, len(valid), f'{len(hits)}家收入与回款效率均低于整体' if hits else '未发现两项效率均低于整体的代表处',
        f'{len(valid)}家正费用代表处每元费用合计对应收入{_num(rev_avg)}元、回款{_num(cash_avg)}元。',
        '按费用规模优先复盘，区分业务结构差异、投入周期和现金回收进度。',
        '仅比较费用为正的代表处。整体收入费用比和回款费用比均用合计金额相除，两项都严格低于整体才列出。',
        '收入和回款产出同时低于整体',
        [('两项均低', f'{len(hits)}家'), ('整体收入费用比', _show(rev_avg, '倍')), ('整体回款费用比', _show(cash_avg, '倍'))],
        '双低代表处当月费用', '代表处 费用 收入费用比 回款费用比', tone='watch')


@_rule
def roi_debt(c):
    rows = c.ledger('revenue', 'expense')
    valid, ranking = _efficiency(rows)
    balances, late = _by_office(c)
    high = ranking[0][0]
    names = [k for x, k in ranking if x == high]
    missing = [k for k in names if k not in late]
    _need(not missing, '、'.join(missing[:3]) + '缺少本月应收快照')
    total, debt = sum(balances[k] for k in names), sum(late[k] for k in names)
    leader = names[0] if len(names) == 1 else f'并列的{len(names)}家代表处'
    formula = ('收入费用比为收入除以正数费用。' if c.scope.single else
               '在当月费用为正的代表处中，选收入除以费用最高者，并列全部纳入。')
    return _answer(
        f'{leader}有{_money(debt)}逾期' if debt else f'{leader}无逾期余额',
        f'{leader}每元费用对应收入{_num(high)}元。相关台账未收余额{_money(total)}，其中逾期{_money(debt)}。',
        '将收入产出和客户回款表现一起核验，先处理有争议的逾期款。',
        formula + '按同月同代表处核对重点应收记录。',
        '台账仍有逾期款' if debt else '复核收入产出与应收质量',
        [('收入费用比', _show(high, '倍')), ('逾期余额', _money(debt)), ('逾期率', _pct(debt, total)),
         ('可比代表处', f'{len(valid)}家')],
        _plot('逾期和未逾期余额', [('逾期', debt), ('未逾期', total - debt)]),
        _grid('核对投入产出与应收', '代表处 收入费用比 未收余额 逾期余额 逾期率',
              ((k, _show(high, '倍'), _yuan(balances[k]), _yuan(late[k]), _pct(late[k], balances[k])) for k in names)),
        'watch' if debt else 'neutral', _count_share(debt, total))


# 业务目标。三项独立判断，零目标不能算作达标或未达标。--------------------------


def _kpis(c, cumulative):
    periods = c.ytd() if cumulative else [c.ledger()]
    items, reasons = _covered_flows(periods, targets=True)
    values = {k: (sum(_sum(d, k) for d in periods), sum(_sum(d, _TARGET[k]) for d in periods)) for k in items}
    rates = {k: _percent(a, b) for k, (a, b) in values.items()}
    valid = [k for k in items if rates[k] is not None]
    _need(valid, '可核对指标无正数目标，无法计算完成率。' + '，'.join(reasons))
    lowest = min(valid, key=rates.get)
    label = '年内累计' if cumulative else '本月'
    if cumulative:
        headline = '年内' + _FLOW[lowest] + _gap(values[lowest][1] - values[lowest][0])
        summary = '，'.join(f'{_FLOW[k]}{_money(values[k][0])}（目标{_gap(values[k][1] - values[k][0])}）'
                           for k in valid)
        action = '核对各月目标调整记录，按累计缺口重排下一月的订货、交付和收款安排。'
        chart = _plot('年内目标减实际，正值为缺口', ((_FLOW[k], values[k][1] - values[k][0]) for k in valid),
                      kind='diverging')
    else:
        headline = _FLOW[lowest] + '完成率' + _show(rates[lowest])
        summary = '，'.join(_FLOW[k] + '完成' + _show(rates[k]) for k in valid)
        action = '核实完成率较低指标的目标拆分、未兑现任务和可补进度。'
        chart = _plot('可比业务目标完成率', ((_FLOW[k], rates[k]) for k in valid), '%')
    excluded = [name for k, name in items.items() if k not in valid]
    if excluded:
        reasons.append('、'.join(excluded) + '没有正数目标')
    answer = _answer(
        headline, f'{label}{summary}。' + ('其余指标未纳入，' + '，'.join(reasons) + '。' if reasons else ''),
        action, ('从一月至所选月按代表处累计。' if cumulative else '按当月发生额计算。') +
        '仅比较资料齐全且合计目标为正的指标。整体完成率为实际合计除以目标合计，含零目标地区的实际额。各项独立计算。',
        f'{_FLOW[lowest]}完成率最低' if len(valid) > 1 else '当前可核对的业务目标',
        [(_FLOW[k] + '完成率', _show(rates[k]), _gap(b - a) if b else '无正数目标') for k, (a, b) in values.items()],
        chart,
        _grid(label + '业务目标', '指标 实际 目标 完成率 目标减实际',
              ((_FLOW[k], _yuan(a), _yuan(b), _show(rates[k]), _yuan(b - a) if b else '—')
               for k, (a, b) in values.items())),
        'risk' if rates[lowest] < 100 else 'gain', _count_share(100 - rates[lowest], 35))
    if reasons:
        answer['title'] = label + '、'.join(_FLOW[k] for k in valid) + '目标完成得如何？'
    return answer


@_rule
def kpi_overview(c):
    return _kpis(c, False)


@_rule
def kpi_gap(c):
    rows = c.ledger('revenue', 'revenue_target')
    gaps = sorted(((r['revenue_target'] - r['revenue'], k) for k, r in rows.items() if r['revenue_target'] > 0),
                  reverse=True)
    _need(gaps, '本月没有正数收入目标，无法按目标核算缺口')
    gross = sum(max(x, 0) for x, k in gaps)
    extra = sum(max(-x, 0) for x, k in gaps)
    untargeted = sum(r['revenue'] for r in rows.values() if not r['revenue_target'])
    net = gross - extra - untargeted
    note = f'{gaps[0][1]}占局部缺口{_pct(gaps[0][0], gross)}。' if gross else '有目标的区域均已达标。'
    if c.scope.single:
        summary = f'本月收入{_money(_sum(rows, "revenue"))}，目标{_money(_sum(rows, "revenue_target"))}。'
    else:
        summary = f'{len(gaps)}家有收入目标，未达标地区合计差{_money(gross)}，达标地区合计超出{_money(extra)}。'
        summary += '另有零目标地区收入' + _money(untargeted) + '计入整体。' if untargeted else note
    return _answer(
        '本月收入目标' + _gap(net),
        summary,
        '核对未兑现收入对应的验收节点及收入确认依据。',
        '整体缺口取目标合计减实际合计，含零目标地区的收入。局部仅比较正数目标，逐家目标减收入，正差合计为局部缺口。',
        '存在收入目标缺口' if gross or net > 0 else '当月收入目标已完成',
        [('合计待补', _money(max(net, 0))), ('局部缺口', _money(gross)), ('超额完成', _money(extra))],
        _plot('收入目标减实际，正值为缺口', ((k, x) for x, k in gaps), kind='diverging'),
        _grid('各代表处收入目标', '代表处 收入 目标 完成率 目标减收入',
              ((k, _yuan(rows[k]['revenue']), _yuan(rows[k]['revenue_target']),
                _pct(rows[k]['revenue'], rows[k]['revenue_target']), _yuan(x)) for x, k in gaps)),
        'risk' if net > 0 else 'watch' if gross else 'gain',
        _count_share(gross * 4, sum(rows[k]['revenue_target'] for x, k in gaps)))


@_rule
def kpi_cash(c):
    rows, late, offices = _matching_offices(c, 'cash', 'cash_target')
    groups = []
    for k in offices:
        if rows[k]['cash_target'] <= 0:
            continue
        gap = max(0, rows[k]['cash_target'] - rows[k]['cash'])
        groups.append((max(0, gap - late[k]), k, gap))
    _need(groups, '有应收记录的代表处均缺少正数回款目标，无法测算催收上限')
    groups.sort(reverse=True)
    gross, remain = sum(x for r, k, x in groups), sum(r for r, k, x in groups)
    return _answer(
        f'逐家测算，逾期款全收回仍差{_money(remain)}' if remain else '测算逾期款可覆盖各地缺口' if gross else '可比范围回款均已达标',
        f'{len(rows)}家中有{len(groups)}家可核对，当月回款缺口合计{_money(gross)}。'
        f'假设各自台账的逾期款全额收回，最多能补{_money(gross - remain)}。',
        '对照客户付款承诺，核实剩余缺口需要落实的其他收款来源。不要把假设回款计为已到账。',
        '只比较有应收记录且回款目标为正的代表处。逐家计算目标减已回款再减逾期余额，负值归零后相加，不跨区抵消。',
        '催清逾期仍无法补足局部回款缺口' if remain else '核对催收上限',
        [('当前局部缺口', _money(gross)), ('最多可补', _money(gross - remain)), ('测算仍缺', _money(remain))],
        _plot('按全部逾期款收回测算的剩余缺口', ((k, r) for r, k, x in groups)),
        _grid('回款缺口情景测算', '代表处 当前缺口 逾期余额 最多可补 测算仍缺',
              ((k, _yuan(x), _yuan(late[k]), _yuan(x - r), _yuan(r)) for r, k, x in groups)),
        'risk' if remain else 'watch' if gross else 'neutral', _count_share(remain, gross))


@_rule
def kpi_orders(c):
    rows = c.ledger('orders', 'cash', 'order_target', 'cash_target')
    valid = [r for r in rows.values() if min(r['order_target'], r['cash_target']) > 0]
    _need(valid, '没有同时具备正数订货目标与回款目标的代表处')
    hits = []
    for r in valid:
        if r['orders'] >= r['order_target'] and r['cash'] < r['cash_target']:
            gap = r['cash_target'] - r['cash']
            hits.append((gap, r['office'], (r['office'], _pct(r['orders'], r['order_target']),
                                           _pct(r['cash'], r['cash_target']), _yuan(gap))))
    total = sum(h[0] for h in hits)
    return _screen(
        hits, len(valid), (('' if c.scope.single else f'{len(hits)}家') + f'订货达标，回款距目标还差{_money(total)}'
                           if hits else '未发现订货达标而回款落后的代表处'),
        f'两项目标均为正的{len(valid)}家中，{len(hits)}家订货达到目标但回款未完成。',
        '复盘付款节点与收款责任，核对新签和存量合同的回款安排。',
        '当月订货和回款目标均为正，订货不低于目标且回款低于目标。回款缺口按代表处单独汇总。',
        '签单达标与现金回笼存在差异',
        [('符合条件', f'{len(hits)}家'), ('回款缺口', _money(total)), ('可比范围', f'{len(valid)}/{len(rows)}家')],
        '订货达标区域的回款缺口', '代表处 订货完成率 回款完成率 回款缺口')


@_rule
def kpi_all(c):
    rows = c.ledger(*_MEASURES)
    groups, counts = [], [0, 0, 0, 0]
    for k, r in rows.items():
        if all(r[x] > 0 for x in _TARGET.values()):
            rates = [_percent(r[x], r[t]) for x, t in _TARGET.items()]
            count = sum(x >= 100 for x in rates)
            counts[count] += 1
            groups.append((count, k, rates))
    _need(groups, '至少一家代表处需要同时具备正数订货、收入和回款目标')
    if c.scope.single:
        n, office, rates = groups[0]
        headline = f'三项目标中{n}项达标'
        summary = '，'.join(label + '完成' + _show(x) for label, x in zip(_FLOW.values(), rates)) + '。'
    else:
        headline = f'{counts[3]}家全部达标，{counts[0]}家三项落后'
        summary = f'{len(rows)}家中有{len(groups)}家三项目标齐备。{counts[1]}家仅完成一项，{counts[2]}家完成两项。'
    return _answer(
        headline, summary,
        '核对全未达标区域的共同约束，安排有针对性的支持和复盘。',
        '三项目标均为正才参与。对每家代表处分别判断订货、收入、回款是否达到各自目标，再统计达标项数。',
        '存在三项均未达标的代表处' if counts[0] else '达标项数分布',
        [('全部达标', f'{counts[3]}家'), ('三项均落后', f'{counts[0]}家'), ('可比范围', f'{len(groups)}/{len(rows)}家')],
        _plot('各达标项数对应的代表处数量', ((f'{i}项达标', x) for i, x in enumerate(counts)), '家'),
        _grid('各代表处完成率', '代表处 达标项数 订货 收入 回款',
              ((k, n, *map(_show, rates)) for n, k, rates in sorted(groups))),
        'risk' if counts[0] else 'watch' if counts[3] < len(groups) else 'gain', _count_share(counts[0], len(groups)))


@_rule
def kpi_turn(c):
    prev, now = c.pair('revenue', 'revenue_target')
    valid = [k for k in now if min(now[k]['revenue_target'], prev[k]['revenue_target']) > 0]
    _need(valid, '至少一家代表处需同时具备本月和上月的正数收入目标')
    hits = []
    for k in valid:
        a, b = prev[k], now[k]
        gap = b['revenue_target'] - b['revenue']
        if a['revenue'] >= a['revenue_target'] and gap > 0:
            hits.append((gap, k, (k, _pct(a['revenue'], a['revenue_target']), _pct(b['revenue'], b['revenue_target']),
                                  _yuan(b['revenue'] - a['revenue']), _yuan(b['revenue_target'] - a['revenue_target']),
                                  _yuan(gap))))
    total = sum(h[0] for h in hits)
    return _screen(
        hits, len(valid), (('' if c.scope.single else f'{len(hits)}家') + f'收入转为未达标，差{_money(total)}'
                           if hits else '未发现收入由达标转为落后的代表处'),
        f'{len(valid)}家两期目标可比，{len(hits)}家上月达标而本月低于目标。',
        '逐家对照收入变化与目标调整，再核对延期交付和验收清单。',
        '只比较连续两个月均有正数收入目标的代表处。上月收入不低于目标且本月低于目标才列出。',
        '收入目标达成状态转弱',
        [('转未达标', f'{len(hits)}家'), ('本月收入缺口', _money(total)), ('可比范围', f'{len(valid)}/{len(now)}家')],
        '由达标转落后的本月收入缺口', '代表处 上月完成率 本月完成率 收入变动 目标变动 收入缺口')


@_rule
def kpi_streak(c):
    return _streak(c, 'cash_target', 'cash', '连续三月回款未达标', '各月待补金额按月相加。',
                   '回款目标为正且回款低于目标', '对照三个月的收款计划和银行流水，核实反复延期的回款承诺。', True)


@_rule
def kpi_ytd(c):
    return _kpis(c, True)


@_rule
def kpi_effect(c):
    prev, now = c.pair('orders', 'order_target')
    valid = [k for k in now if min(now[k]['order_target'], prev[k]['order_target']) > 0]
    _need(valid, '至少一家代表处需同时具备本月和上月的正数订货目标')
    hits = []
    for k in valid:
        a, b = prev[k], now[k]
        old, cur = (_percent(r['orders'], r['order_target']) for r in (a, b))
        if b['orders'] > a['orders'] and cur < old:
            hits.append((old - cur, k, (k, _yuan(b['orders'] - a['orders']), _yuan(b['order_target'] - a['order_target']),
                                        _show(old), _show(cur), _show(old - cur, '个百分点'))))
    top = max(hits, default=None)
    return _screen(
        hits, len(valid), f'{len(hits)}家订货增加，完成率却下滑' if hits else '未发现订货增而完成率降的代表处',
        f'有{len(valid)}家两期目标可比。' +
        (f'{top[1]}完成率下降{_show(top[0], "个百分点")}，降幅最大。' if top else ''),
        '核对目标调整、冲回记录和新增商机储备，分别评估绝对增量及目标达成。',
        '两个月订货目标均为正，本月订货高于上月且本月完成率低于上月。按上月减本月的完成率差排序。',
        '订货增长与目标达成率反向',
        [('符合条件', f'{len(hits)}家'), ('最大降幅', _show(top[0], '个百分点') if top else '0个百分点'),
         ('可比范围', f'{len(valid)}/{len(now)}家')],
        '订货完成率降幅', '代表处 订货变动 目标变动 上月完成率 本月完成率 降幅', '个百分点', tone='watch')


@_rule
def kpi_rebound(c):
    old, prev, now = c.months((-2, -1, 0), 'orders', 'order_target')
    valid = [k for k in now if all(d[k]['order_target'] > 0 for d in (old, prev, now))]
    _need(valid, '连续三个月都需要正数订货目标，才能核对追赶情况')
    groups = []
    for k in valid:
        gap = sum(d[k]['order_target'] - d[k]['orders'] for d in (old, prev))
        if gap > 0:
            extra = now[k]['orders'] - now[k]['order_target']
            groups.append((max(0, gap - extra), k, gap, extra))
    groups.sort(reverse=True)
    total = sum(g for r, k, g, x in groups)
    caught = sum(min(g, max(x, 0)) for r, k, g, x in groups)
    remain = sum(r for r, k, g, x in groups)
    return _answer(
        f'前期落后的{len(groups)}家仍差{_money(remain)}订货' if remain else '本月超额订货已补足前期缺口' if groups else '前两月未出现累计订货缺口',
        f'{len(valid)}家可比，其中{len(groups)}家前两月累计订货缺口{_money(total)}。本月超额部分补回{_money(caught)}，'
        f'本月新增缺口{_money(remain - total + caught)}。',
        '核实前期欠进度地区的本月签单是否可持续，安排剩余商机的成交节点。',
        '只跟踪三个月目标均为正且前两月合计未达标的代表处。逐家用前期缺口减本月超额，负值归零。本月未达标会扩大缺口。',
        '前两月订货缺口仍未补足' if remain else '复核滚动订货达成',
        [('前期缺口', _money(total)), ('本月补回', _money(caught)), ('滚动待补', _money(remain))],
        _plot('前期欠进度代表处的三月累计缺口', [(k, r) for r, k, g, x in groups] or [('累计缺口', 0)]),
        _grid('前两个月有订货缺口的代表处', '代表处 前期缺口 本月实际减目标 已补回 仍缺',
              ((k, _yuan(g), _yuan(x), _yuan(min(g, max(x, 0))), _yuan(r)) for r, k, g, x in groups)),
        'risk' if remain else 'gain' if total else 'neutral', _count_share(remain, total))


# 固定码月末快照 -------------------------------------------------------------


def _active_projects(c, *fields, stage=None):
    """只有适用的未完项目才要求相应字段。遗漏数量必须与答案一同展示。"""
    usable, skipped = [], 0
    for r in c.get('projects').values():
        if r.get('stage') not in STAGES:
            skipped += 1
        elif r['stage'] != '完成' and (not stage or r['stage'] == stage):
            if any(r.get(k) is None for k in fields):
                skipped += 1
            else:
                usable.append(r)
    required = '、'.join(_LABELS['projects'][k] for k in ('stage', *fields))
    _need(usable or not skipped, f'项目快照缺少可核对的{required}，{skipped}个固定码无法判断')
    return usable, skipped


def _coverage(skipped):
    return f'另有{skipped}个项目字段不全，未作判断。' if skipped else ''


def _project_amount(rows):
    known = [r['amount'] for r in rows if r.get('amount') is not None]
    value = _money(sum(known)) if known or not rows else '未填'
    return ('已填项目额', value, f'{len(known)}/{len(rows)}个项目已填' if rows else '')


def _progress(value):
    # 项目筛查使用八成、九成两条界线，避免把 89.999% 显示成已达到九成。
    text = _show(value)
    if text in ('80%', '90%') and value < int(text[:-1]):
        return '<' + text
    return text


def _project_info(r):
    return r['code'], r['office'], r.get('name'), r.get('stage'), _progress(r.get('progress')), _yuan(r.get('amount'))


_PROJECT_COLS = '固定码 代表处 项目 阶段 进度 项目额'


@_rule
def project_stage(c):
    rows = c.get('projects')
    counts = {s: 0 for s in STAGES}
    for r in rows.values():
        stage = r.get('stage') if r.get('stage') in STAGES else '阶段不明'
        counts[stage] = counts.get(stage, 0) + 1
    unknown, done, paused = counts.get('阶段不明', 0), counts['完成'], counts['暂停']
    known = len(rows) - unknown
    _need(known, f'本月{len(rows)}个固定码均缺少明确阶段，无法判断进度')
    return _answer(
        f'{len(rows)}个固定码，{done}个已完成',
        f'本月末有{known - done}个明确未完成，其中{counts["交付"]}个在交付、{counts["验收"]}个在验收、{paused}个暂停。'
        + (f'还有{unknown}个阶段不明。' if unknown else ''),
        '先核对暂停和验收清单，逐个确认恢复条件、待签材料及下一次推进时间。',
        '仅取所选月末快照，按固定码去重。完成按阶段标记判断，暂停仍属未完成。完成占比仅以阶段明确的固定码为分母。',
        '项目已进入验收或暂停阶段' if paused or counts['验收'] else '复核项目阶段分布',
        [('固定码', f'{len(rows)}个'), ('已完成', f'{done}个'), ('完成占比', _pct(done, known), f'阶段明确{known}个'),
         ('暂停', f'{paused}个')],
        _plot('各阶段固定码数量', counts.items(), '个'),
        _grid('本期固定码清单', _PROJECT_COLS + ' 计划完成日 最后推进日',
              ((*_project_info(r), r.get('plan_date'), r.get('updated')) for r in rows.values())),
        'watch' if known > done else 'gain', _count_share(paused + counts['验收'], known))


@_rule
def project_delay(c):
    active, skipped = _active_projects(c, 'plan_date')
    delayed = [r for r in active if _delayed(r, c.end)]
    hits = []
    for r in delayed:
        days = _days(c.end, r['plan_date'])
        hits.append((days, r['code'], (*_project_info(r), r['plan_date'], days)))
    amount = _project_amount(delayed)
    top = max(hits, default=None)
    return _screen(
        hits, len(active), f'{len(hits)}个项目延期，最长{top[0]}天' if top else '可核对项目未发现延期',
        f'截至{c.end}，{len(active)}个未完项目可核对计划日。' +
        (f'{top[1]}已过计划日{top[0]}天。' if top else '') + _coverage(skipped),
        '对照原计划复核延期最久的固定码，明确交付阻塞与下一次可验证节点。',
        '未完成且计划完成日早于月末即延期。延期天数为月末减计划日。项目额仅加已填金额，不能视为延期损失。',
        '计划完成日已过，项目仍未完成',
        [('延期', f'{len(hits)}个'), ('占可比未完项目', _pct(len(hits), len(active))), amount],
        '已过计划完成日的天数', _PROJECT_COLS + ' 计划完成日 延期天数', '天')


@_rule
def project_due(c):
    active, skipped = _active_projects(c, 'plan_date', 'progress')
    due = [r for r in active if 1 <= -_days(c.end, r['plan_date']) <= 30]
    flagged = [r for r in due if r['progress'] < 80]
    hits = [(100 - Fraction(str(r['progress'])), r['code'],
             (*_project_info(r), r['plan_date'], -_days(c.end, r['plan_date']))) for r in flagged]
    return _screen(
        hits, len(active), f'{len(hits)}个项目未来30天到期且进度不足八成' if hits else '未发现临近到期且进度不足八成的项目',
        f'未来30天有{len(due)}个可核对的未完项目到期，其中{len(hits)}个完成度低于80%。' + _coverage(skipped),
        '先核对剩余天数和待完成事项，确认是否需要调配交付、测试或验收资源。',
        '从月末次日起算1至30天内计划完成，阶段未完成且完成度严格低于80%。图中进度缺口为100%减当前完成度。',
        '交付日临近且完成度低于80%',
        [('未来30天到期', f'{len(due)}个'), ('低于八成', f'{len(hits)}个'), _project_amount(flagged)],
        '距完成的进度缺口', _PROJECT_COLS + ' 计划完成日 剩余天数', '个百分点')


def _stale(r, end):
    return _days(end, r['updated']) > 30


def _accept_stalled(r, end):
    return r['stage'] == '验收' and r['progress'] >= 90 and _days(end, r['updated']) >= 14


@_rule
def project_stale(c):
    active, skipped = _active_projects(c, 'updated')
    flagged = [r for r in active if _stale(r, c.end)]
    hits = [(_days(c.end, r['updated']), r['code'], (*_project_info(r), r['updated'],
                                                    _days(c.end, r['updated']))) for r in flagged]
    top = max(hits, default=None)
    return _screen(
        hits, len(active), f'{len(hits)}个项目超过30天未推进' if hits else '未发现超过30天未推进的项目',
        f'有{len(active)}个未完项目可核对。' +
        (f'{top[1]}距上次推进已{top[0]}天。' if top else '') + _coverage(skipped),
        '联系项目团队核实最后一次实质推进和记录更新时间，约定下一里程碑。',
        '阶段未完成，月末日减最后推进日严格大于30天。暂停项目也会列出，尚需核实是否漏报。',
        '最后推进记录已超过30天',
        [('超过30天', f'{len(hits)}个'), ('可核对未完项目', f'{len(active)}个'), _project_amount(flagged)],
        '距最后推进日的天数', _PROJECT_COLS + ' 最后推进日 未推进天数', '天')


_NO_RISK = re.compile(
    r'(?:0|none|no|false|norisk|否|正常|一切正常|'
    r'(?:当前|目前|现阶段|本月|暂时)?(?:尚未发现|暂未发现|未发现|未见|没有|暂无|无)(?:任何|明显|已知)?(?:风险(?:事项|点)?|异常)?)'
)


def _risk_record(r):
    """None 是空白，空字符串是已填否定值，其余返回原始风险描述。"""
    value = (r.get('risk') or '').strip()
    if value in ('', '-', '—', '--'):
        return None
    # 整句匹配。含“但”、限定范围或补充说明的风险必须留给业务人员复核。
    label = re.sub(r'\s+', '', value.casefold()).rstrip('。.!！;；')
    return '' if _NO_RISK.fullmatch(label) else value


@_rule
def project_risk(c):
    active, skipped = _active_projects(c)
    described = [r for r in active if _risk_record(r) is not None]
    flagged = [r for r in described if _risk_record(r)]
    counts = {s: sum(r['stage'] == s for r in flagged) for s in STAGES if s != '完成'}
    peak = max(counts, key=counts.get)
    blank = len(active) - len(described)
    coverage = f'{blank}个未完项目风险栏空白，仍需核实。' if blank else '未完项目均已填写风险栏。'
    action = '逐条复核风险原文、阻塞环节和解除条件。' if flagged else '定期复查未完项目的推进情况。'
    if blank:
        action += '对风险栏空白的项目补充确认。'
    if not active:
        coverage = '本月有明确阶段的项目均已完成。'
        action = '核对已完项目的验收和结项凭证。'
    return _answer(
        f'{len(flagged)}个未完项目有风险记录' if flagged else '未完项目暂无已登记风险' if active else '本月没有未完项目',
        (f'{peak}阶段有{counts[peak]}个风险项目。' if flagged else '') +
        coverage + _coverage(skipped),
        action,
        '仅统计未完固定码中填写风险描述的项目，排除空白和“无风险”“正常”等明确否定值。空白不能证明项目安全。',
        ('未完项目有风险描述' if flagged else '检查风险登记覆盖情况' if blank
         else '风险栏均未报告异常' if active else '未完项目清单为空'),
        [('有风险记录', f'{len(flagged)}个'), ('风险栏空白', f'{len(active) - len(described)}个'), _project_amount(flagged)],
        _plot('有风险记录的项目阶段', counts.items(), '个'),
        _grid('未完项目风险原文', _PROJECT_COLS + ' 原始风险',
              ((*_project_info(r), r['risk']) for r in flagged)),
        'risk' if flagged else 'neutral', _count_share(len(flagged), len(active)))


def _stage_change(a, b):
    if a == b:
        return '未变'
    if b == '暂停':
        return '转暂停'
    if a == '暂停':
        return '恢复'
    return '推进' if STAGES.index(b) > STAGES.index(a) else '回退'


@_rule
def project_shift(c):
    prev, now, pairs = _paired(c, 'projects')
    counts = {'推进': 0, '回退': 0, '转暂停': 0, '恢复': 0, '未变': 0}
    changes = []
    for a, b in pairs:
        if a.get('stage') in STAGES and b.get('stage') in STAGES:
            direction = _stage_change(a['stage'], b['stage'])
            counts[direction] += 1
            if direction != '未变':
                changes.append((b['code'], b['office'], b.get('name'), a['stage'], b['stage'], direction))
    valid = sum(counts.values())
    _need(valid, '两期匹配的固定码缺少明确阶段，无法判断阶段变化')
    alerts = counts['回退'] + counts['转暂停']
    return _answer(
        f'{counts["推进"]}个项目推进，{alerts}个回退或转暂停',
        f'本月{len(now)}个项目中，{valid}个可与上月核对阶段。{counts["恢复"]}个从暂停恢复，{counts["未变"]}个阶段未变。',
        '对回退和转暂停项目核对里程碑验收依据，确认是重开、状态修正还是业务阻塞。',
        '只比同代表处、同固定码且两期阶段明确的项目。按商机、立项、签约、交付、验收、完成依次判断方向，暂停与恢复单列。',
        '出现阶段回退或转暂停' if alerts else '观察项目阶段流转',
        [('可比固定码', f'{valid}个'), ('阶段推进', f'{counts["推进"]}个'), ('回退', f'{counts["回退"]}个'),
         ('转暂停', f'{counts["转暂停"]}个')],
        _plot('两期阶段变化', counts.items(), '个'),
        _grid('发生阶段变化的项目', '固定码 代表处 项目 上月阶段 本月阶段 变化', changes),
        'risk' if alerts else 'gain' if changes else 'neutral', _count_share(alerts or len(changes), valid))


@_rule
def project_slip(c):
    prev, now, pairs = _paired(c, 'projects')
    valid = [(a, b) for a, b in pairs if a.get('plan_date') and b.get('plan_date')]
    _need(valid, '两期匹配的固定码缺少计划完成日，无法判断计划是否推迟')
    hits, flagged = [], []
    for a, b in valid:
        later = _days(date.fromisoformat(b['plan_date']), a['plan_date'])
        if later > 0:
            flagged.append(b)
            hits.append((later, b['code'], (b['code'], b['office'], b.get('name'), b.get('stage'),
                                           a['plan_date'], b['plan_date'], later, _yuan(b.get('amount')))))
    return _screen(
        hits, len(valid), f'{len(hits)}个项目计划完成日后移' if hits else '未发现计划完成日后移的可比项目',
        f'本月有{len(now)}个固定码，其中{len(valid)}个可与上月核对计划日。' +
        (f'最长后移{max(h[0] for h in hits)}天。' if hits else ''),
        '核对计划变更单、客户确认和新里程碑，检查是否影响交付承诺。',
        '同代表处同固定码，本月计划完成日晚于上月登记的计划日才计入。改期与实际超期分别判断。',
        '交付计划向后调整',
        [('计划后移', f'{len(hits)}个'), ('可比范围', f'{len(valid)}/{len(now)}个'), _project_amount(flagged)],
        '计划完成日后移天数', '固定码 代表处 项目 阶段 原计划日 现计划日 后移天数 项目额', '天', tone='watch')


@_rule
def project_progress(c):
    prev, now, pairs = _paired(c, 'projects')
    candidates = [(a, b) for a, b in pairs if a.get('stage') == b.get('stage')
                  and b.get('stage') in STAGES and b['stage'] != '完成']
    unknown = sum(a.get('stage') not in STAGES or b.get('stage') not in STAGES for a, b in pairs)
    valid = [(a, b) for a, b in candidates if a.get('progress') is not None and b.get('progress') is not None]
    _need(valid or (not candidates and not unknown), '缺少连续两期的项目阶段或完成度，不能判断同阶段进度变化')
    counts, detail = {'回退': 0, '持平': 0, '增加': 0}, []
    for a, b in valid:
        change = Fraction(str(b['progress'])) - Fraction(str(a['progress']))
        counts['回退' if change < 0 else '持平' if change == 0 else '增加'] += 1
        if change <= 0:
            detail.append((b['code'], b['office'], b.get('name'), b['stage'], _progress(a['progress']),
                           _progress(b['progress']), _show(change, '个百分点')))
    return _answer(
        f'{counts["持平"]}个项目进度持平，{counts["回退"]}个回退' if valid else '两期没有同阶段未完项目',
        f'本月{len(now)}个固定码中，有{len(valid)}个未完项目阶段不变且进度可比，{counts["增加"]}个进度上升。'
        + _coverage(unknown + len(candidates) - len(valid)),
        '核实进度持平或回退项目的里程碑记录，排查进度修订、返工和填报延迟。',
        '同代表处同固定码，阶段不变且未完成。用本月完成度减上月完成度，以百分点表示差额。',
        '未完项目出现同阶段停滞或回退' if detail else '复核同阶段进度',
        [('可比较', f'{len(valid)}个'), ('进度持平', f'{counts["持平"]}个'), ('进度回退', f'{counts["回退"]}个')],
        _plot('同阶段未完项目的进度变化', counts.items(), '个'),
        _grid('持平或回退的项目', '固定码 代表处 项目 阶段 上月进度 本月进度 变化', detail),
        'risk' if counts['回退'] else 'watch' if detail else 'neutral', _count_share(len(detail), len(valid)))


@_rule
def project_accept(c):
    active, skipped = _active_projects(c, 'progress', 'updated', stage='验收')
    flagged = [r for r in active if _accept_stalled(r, c.end)]
    hits = [(_days(c.end, r['updated']), r['code'],
             (*_project_info(r), r['updated'], _days(c.end, r['updated']))) for r in flagged]
    return _screen(
        hits, len(active), f'{len(hits)}个验收项目进度达九成，至少两周未推进' if hits else '未发现高进度验收项目两周未推进',
        f'{len(active)}个验收阶段项目可核对进度和最后推进日，其中{len(hits)}个同时满足两项条件。' + _coverage(skipped),
        '核实客户验收排期、遗留问题及待签材料，明确下一次验收动作。',
        '阶段为验收，完成度至少90%，且上次推进距月末至少14天。高完成度不直接计为已验收。',
        '验收接近完成但已有两周未推进',
        [('符合条件', f'{len(hits)}个'), ('可比验收项目', f'{len(active)}个'), _project_amount(flagged)],
        '验收项目未推进天数', _PROJECT_COLS + ' 最后推进日 未推进天数', '天')


@_rule
def project_customer(c):
    active, skipped = _active_projects(c, 'plan_date')
    delayed = [r for r in active if _delayed(r, c.end)]
    groups = defaultdict(list)
    for r in delayed:
        if r.get('customer'):
            groups[r['customer']].append(r)
        else:
            skipped += 1
    _need(groups or not delayed, '延期项目均缺少客户名称，无法合并同一客户的固定码')
    hits, projects = [], []
    for name, rows in groups.items():
        if len(rows) >= 2:
            projects.extend(rows)
            hits.append((len(rows), name, (name, len(rows), max(_days(c.end, r['plan_date']) for r in rows),
                                           '、'.join(r['code'] for r in rows))))
    return _screen(
        hits, len(groups), f'{len(hits)}家客户同时有多个项目延期' if hits else '可核对客户中未发现多项目同时延期',
        f'按客户归集后，共有{len(projects)}个延期项目涉及同一客户的多项交付。' + _coverage(skipped),
        '按客户合并延期清单，检查多个固定码是否依赖共同的交付资源或客户条件。',
        '仅计阶段未完成且已过计划日的项目，以客户名称合并。至少两个不同固定码同时延期才列出。',
        '同一客户多个项目延期',
        [('符合条件的客户', f'{len(hits)}家'), ('涉及固定码', f'{len(projects)}个'), _project_amount(projects)],
        '同一客户延期固定码数量', '客户 延期项目数 最长延期天数 固定码', '个')
