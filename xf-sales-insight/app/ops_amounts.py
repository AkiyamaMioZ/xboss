"""直接查月度、近三月或年内金额。所有金额从同版月报的整数分复算。"""
from decimal import Decimal, ROUND_HALF_UP
import re

from .analytics import _shift

# Match the more specific measures first. Never interpret a target as an actual.
_GROUPS = (
    ('order_target', '订货目标', 'kpi_overview', r'(?:订货|定货|订单)额?的?目标|目标(?:订货|定货|订单)'),
    ('revenue_target', '收入目标', 'kpi_gap', r'(?:营业收入|收入|营收)额?的?目标|目标(?:营业收入|收入|营收)'),
    ('cash_target', '回款目标', 'kpi_overview', r'(?:回款|收款)额?的?目标|目标(?:回款|收款)'),
    ('budget', '费用预算', 'budget_pressure', r'(?:费用|可用|当月)?预算(?:金额|额)?'),
    ('travel', '差旅费', 'budget_travel', r'出差(?:费用|费|支出)|差旅(?:费用|费|支出)?'),
    ('gross_profit', '毛利', 'roi_margin', r'毛利(?:额|润)?'),
    ('expense', '实际费用', 'budget_pressure', r'费用|支出|开支|花了'),
    ('orders', '订货', 'flow_orders', r'订单|订货|定货|新签额'),
    ('revenue', '收入', 'kpi_gap', r'营业收入|收入|营收'),
    ('cash', '回款', 'kpi_overview', r'回款|收款|实收'),
)
_REVENUE = r'(?:营业收入|收入|营收)'
_VS_REVENUE = rf'(?:占(?:实际|总)?{_REVENUE}|[与和对]?{_REVENUE}的?比(?:值|重|例|率)?(?!上|去年|较))'
_TRIP = r'(?:差旅|出差)(?:费用|费|支出)?'
_RATIOS = {
    'gross_margin': ('毛利率', 'gross_profit', 'revenue', rf'毛利率|毛利额?{_VS_REVENUE}'),
    'expense_rate': ('费用收入比', 'expense', 'revenue', rf'(?<!差旅)(?<!出差)费用(?:率|{_VS_REVENUE})'),
    'trip_rate': ('差旅占费用比重', 'travel', 'expense',
                  rf'{_TRIP}的?(?:占(?:实际|总|全部)?费用|占比|比重|在(?:实际|总|全部)?费用中(?:占比|比重))'),
    'trip_revenue': ('差旅占收入比重', 'travel', 'revenue', _TRIP + _VS_REVENUE),
    'collection_rate': ('回款收入比', 'cash', 'revenue', '回款' + _VS_REVENUE),
}
_FIELDS = {k: (name, qid) for k, name, qid, _ in _GROUPS}
_GOALS = {'orders': 'order_target', 'revenue': 'revenue_target', 'cash': 'cash_target', 'expense': 'budget'}
_ACTUALS = {v: k for k, v in _GOALS.items()}
_KPI = r'(?:订货|定货|订单|营业收入|收入|营收|回款|收款)额?'
_SHARED_TARGET = re.compile(rf'{_KPI}(?:[、,，和与及跟]?{_KPI}){{1,2}}的?目标')
_LAST = r'上一?个?[月期]'
_YEAR_AGO = r'(?:去年|上年)的?(?:同期|同月)'
_SKIP = re.compile(
    '占比|比重|比例|连续|逾期|应收|欠款|未收|账龄|票据|未回款|利润率|毛利率|费用率|差旅率|回款率|投入产出|'
    '项目|客户|固定码|风险|异常|结构|最多|最少|最高|最低|哪些|多少家|多少个|怎么|去哪|花在|原因|'
    rf'费用比(?!预算|{_LAST}|{_YEAR_AGO})|'
    '部门|行业|产品|哪个|倍|几成|效率|覆盖|排名|排行|各家|各地|各代表处|每家|每个|哪家|哪里|哪几|分别列|'
    r'(?:\d+|[一二三四五六七八九十百千]+)[万亿元%]')
_WANT = re.compile(r'多少|金额|几块|规模|总额|总计|合计|总和|总共|数额|具体数字|查一下|报一下|^.{0,14}(?:呢|呢\?)$')
_GAP = re.compile('相差|差距|差额|差多少|差了|还差|缺口|达标|达成|完成|执行率|还剩|结余|剩余|用掉|还要|'
                  '差目标|距离目标|距目标|离目标|(?:费用|支出)比预算|预算比(?:实际|费用|支出)|'
                  '(?:目标|预算)[和与及、跟,，](?:实际|实绩)|(?:实际|实绩)(?:值|额)?[和与及、跟,，](?:目标|预算)')
_DIFFERENCE = re.compile(r'相差|差额|差距|差值|差异|差了?多少|[高低多少]了?多少')
_3M = re.compile(r'(?:最近|近|过去)[三3]个?月')
_YEAR = re.compile('年内|今年以来|年初至今|本年迄今|本年累计|今年累计|年度累计')
_COMPARE = {
    '上月': re.compile(rf'环比|[比较与和跟].{{0,3}}{_LAST}|{_LAST}(?:比|.{{0,8}}(?:相比|对比|比较))'),
    '去年同期': re.compile(rf'同比|[比较与和跟].{{0,3}}{_YEAR_AGO}|{_YEAR_AGO}(?:比|.{{0,8}}(?:相比|对比|比较))'),
}


def _fields(text):
    bare = re.sub(r'[订定]收回', '订货、收入、回款', text)
    # “订收回目标”三个指标共用“目标”二字，不能只把最末一项当成目标。
    if not re.search('实际|实绩', text):
        bare = _SHARED_TARGET.sub(lambda m: '、'.join(k + '目标' for k in re.findall(_KPI, m[0])), bare)
    matches = []
    for key, _, _, pattern in _GROUPS:
        if m := re.search(pattern, bare):
            matches.append((m.start(), key))
            bare = re.sub(pattern, lambda t: ' ' * len(t[0]), bare)
    return [k for _, k in sorted(matches)]


def _window(text, default='month'):
    if (_3M.search(text) or _YEAR.search(text)) and re.search(
            r'[和与及、,，](?:本月|当月|这个月)|(?:本月|当月|这个月)[和与及、,，]', text):
        raise ValueError('请将单月与累计金额分开查询。')
    if _3M.search(text):
        if _YEAR.search(text):
            raise ValueError('请将近三个月与年内累计分开查询。')
        return '3m'
    if _YEAR.search(text) or re.search('截至?.{0,8}累计', text):
        return 'ytd'
    if re.search('当月|单月|本月|这个月|本期|上个?[月期].{0,8}累计', text):
        return 'month'
    if '累计' in text:
        return 'ytd'
    if default not in ('month', '3m', 'ytd'):
        raise ValueError('请按单月、近三个月或年内累计查询。')
    return default


def _ratio_keys(basis):
    if basis in ('', None, 'actual', 'goal', 'difference'):
        return []
    if not isinstance(basis, str) or len(basis) > 100:
        raise ValueError('比率名称无效，请重新查询。')
    names = list(dict.fromkeys(basis.split(',')))
    if any(name not in _RATIOS for name in names):
        raise ValueError('比率名称无效，请重新查询。')
    return names


def _validate(keys):
    if not keys or any(k not in _FIELDS for k in keys):
        raise ValueError('请选择月度经营表里的金额字段。')
    return list(dict.fromkeys(keys))


def detect(text, body, relative):
    """Return validated keys, time window and the requested comparison, or None for the library."""
    text = re.sub(r'\s+', '', text)
    if re.search(rf'(?:毛利(?:额|润)?|{_TRIP})的?目标', text):
        raise ValueError('当前经营表只记录订货、收入、回款目标和费用预算。')
    if re.search(rf'(?:{_KPI}|毛利)的?预算', text):
        raise ValueError('台账中的预算专指费用预算。订货、收入和回款可直接查各自的目标。')
    if '回款率' in text and not re.search('达成|完成|收入|目标', text):
        raise ValueError('请说明分母。可查“回款目标达成率”或“回款收入比”。')
    if re.search('各家平均|每家平均|平均每家|代表处平均|平均每个|每单|平均每天', text):
        raise ValueError('暂不计算按家、按天或按单均值。可查询合计或连续月份的月均值。')
    if re.search(r'近[六6]个?月|过去[六6]个?月|此前|前[三3]个?月', text):
        return None
    previous = body.get('metric')
    if previous and (not isinstance(previous, str) or len(previous) > 180):
        raise ValueError('金额字段无效')
    explicit = _fields(text)
    compare = [key for key, pattern in _COMPARE.items() if pattern.search(text)]
    inherit = previous and not explicit and (relative or compare or _GAP.search(text)
                                              or re.search('实际|实绩|目标|月均|平均', text))
    followup = inherit or (previous and re.search('呢[?？]?$', text))
    window = _window(text, (body.get('window') or 'month') if followup else 'month')
    if re.search(r'过去|最近', text) and window == 'month' and not re.search('最近一', text):
        return None
    if compare and window != 'month' and (explicit or inherit):
        raise ValueError('环比和同比目前按单月金额对照，请指定一个会计月。')

    rates = [name for name, (_, _, _, pattern) in _RATIOS.items() if re.search(pattern, text)]
    if inherit and not re.search('实际|实绩|目标|达成|执行率', text):
        rates = _ratio_keys(body.get('basis'))
    if rates and not re.search('排名|哪|多少家|每家|各代表处|最高|最低|项目|客户|逾期|应收', text):
        if compare or re.search('增长|增加|下降|变化|对比|上升|较上|比上', text):
            raise ValueError('比率暂不支持跨期比较。请分别查询两个月的比率。')
        if _GAP.search(text):
            raise ValueError('请将目标达成、预算执行与其他比率分开查询。')
        keys = [key for name in rates for key in _RATIOS[name][1:3]]
        keys.extend(previous.split(',') if inherit else explicit)
        return {'metric': ','.join(_validate(keys)), 'basis': ','.join(rates), 'window': window, 'compare': []}
    if _SKIP.search(text):
        return None
    if '比值' in text and len(explicit) >= 2:
        raise ValueError('暂不支持这两项金额的比值。可查毛利率、费用收入比、回款收入比或差旅占比。')
    if not explicit and not inherit:
        return None

    keys = _validate(previous.split(',')) if inherit else explicit
    goals = bool(inherit and body.get('basis') == 'goal')
    if inherit and not _GAP.search(text):
        if re.search('实际|实绩', text):
            keys = list(dict.fromkeys(_ACTUALS.get(k, k) for k in keys))
            goals = False
        elif '目标' in text:
            if any(k not in _GOALS and k not in _ACTUALS for k in keys):
                raise ValueError('这项金额没有对应目标。可查订货、收入、回款目标或费用预算。')
            keys = list(dict.fromkeys(_GOALS.get(k, k) for k in keys))
            goals = False

    # 单月订货和回款分别与收入对照时，保留题库已有的逐家分析。
    pair = len(keys) == 2 and not compare and (
        inherit and body.get('basis') == 'difference' or _DIFFERENCE.search(text))
    if pair and not re.search('达成|达标|完成|缺口|还差|各差|预算|离目标|差目标', text):
        if window == 'month' and set(keys) in ({'orders', 'revenue'}, {'cash', 'revenue'}):
            return None
        if _GOALS.get(keys[0]) != keys[1] and _GOALS.get(keys[1]) != keys[0]:
            return {'metric': ','.join(keys), 'basis': 'difference', 'window': window, 'compare': []}

    if compare and (goals or re.search('达成|达标|完成率|执行率|缺口|还差|结余|剩余|还剩', text)):
        raise ValueError('环比和同比目前比较金额。请分别查询两个月的目标达成或预算执行情况。')
    if _GAP.search(text) and not compare:
        if len(keys) > 1 and not re.search('目标|达标|达成|完成|预算|各差|缺口', text):
            return None
        keys = list(dict.fromkeys(_ACTUALS.get(k, k) for k in keys))
        if any(k not in _GOALS for k in keys):
            return None
        if not _WANT.search(text) and not re.search('还差|达成率|完成率|差目标|缺口|执行率|结余|剩余|超了|够了', text):
            return None
        if re.search(r'(?:如果|假设|全部|全额).*(?:收回|追回)|未达标的', text):
            return None
        goals = True
    elif explicit and not _WANT.search(text) and not (window != 'month' and not re.search('目标|趋势|压力|效率|比|连续|执行|增长|覆盖|情况|变化|下降|异常|缺口', text)):
        return None
    if re.search('超支|超预|增加|减少|增长|下降|差额|差了|多了|少了|相比|对比|比较', text) and not (compare or goals):
        return None
    if re.search('月均|平均', text) and window == 'month':
        return None
    return {'metric': ','.join(keys), 'basis': 'goal' if goals else 'actual', 'window': window,
            'compare': compare}


def months(period, window):
    if window not in ('month', '3m', 'ytd', '', None):
        raise ValueError('不支持该台账时间范围。')
    n = 3 if window == '3m' else int(period[4:]) if window == 'ytd' else 1
    return [_shift(period, offset) for offset in range(1 - n, 1)]


def _money(fen):
    return f'{Decimal(fen) / 100:,.2f}元'


def _ratio(a, b):
    if b <= 0:
        return ''
    d = (Decimal(a) * 100 / b).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
    if d == 100 and a != b:
        return '<100%' if a < b else '>100%'
    if not d and a:
        return '<0.01%' if a > 0 else '>−0.01%'
    return f'{d:,.2f}%'


def _vs_goal(key, actual, rows):
    if key not in _GOALS:
        return ''
    target = _GOALS[key]
    budget = key == 'expense'
    name = '预算' if budget else '目标'
    if any(row.get(target) is None for row in rows):
        return name + '未填全，无法判断缺口'
    total = sum(row[target] for row in rows)
    amount = name + ' ' + _money(total) + ' · '
    if actual is None:
        return amount + '实际金额未填全，无法判断缺口'
    if total <= 0 and not budget:
        return amount + '目标合计不为正，无法判断达成情况'
    diff = actual - total
    label = ('超支' if diff > 0 else '结余') if budget else ('超出' if diff > 0 else '还差')
    detail = label + _money(abs(diff)) if diff else ('刚好用完' if budget else '刚好达标')
    rate = (' · ' + ('执行率' if budget else '达成率') + _ratio(actual, total)) if total > 0 else ''
    return amount + detail + rate


def _comparison(data, period, office, key, total, offices):
    result = []
    for label, offset in (('上月', -1), ('去年同期', -12)):
        prev = _shift(period, offset)
        old = [r for r in data['ledger'] if r['period'] == prev and (not office or r['office'] == office)]
        value, change = '', '缺数或代表处范围不同，未比较'
        if len(old) == len(offices) and {r['office'] for r in old} == offices and all(r.get(key) is not None for r in old):
            prior = sum(r[key] for r in old)
            value = _money(prior)
            diff = total - prior
            change = ('增加' if diff > 0 else '减少') + _money(abs(diff)) if diff else '持平'
            if diff and prior > 0:
                change += '（' + _ratio(diff, prior) + '）'
        result.append({'label': label, 'value': value, 'change': change})
    return result


def summarize(data, period, office, params):
    """Amounts and coverage for both a direct answer and a bookmarked view."""
    if not isinstance(params.get('metric'), str):
        raise ValueError('金额字段无效')
    keys = _validate(params['metric'].split(','))
    window = params.get('window') or 'month'
    basis = params.get('basis')
    rates = _ratio_keys(basis)
    span = months(period, window)
    label = ('年内累计' if window == 'ytd' else '近三月合计' if window == '3m' else '当月发生额')
    if window == 'month' and (basis == 'goal' or any(k in _ACTUALS for k in keys)):
        label = '当月计划额' if all(k in _ACTUALS for k in keys) else '当月计划与实际'
    rows = [r for r in data['ledger'] if r['period'] in span and (not office or r['office'] == office)]
    offices = {r['office'] for r in rows}
    invalid = (not rows or len(rows) != len(offices) * len(span)
               or len({(r['office'], r['period']) for r in rows}) != len(rows))
    amounts = []
    totals = {}
    for key in keys:
        tag, related = _FIELDS[key]
        actual, comparison, goal, average = '', [], '', ''
        complete = False
        if invalid:
            actual = '该月没有经营记录' if not rows and len(span) == 1 else '月份或代表处不齐或重复，未汇总'
        elif missing := sum(1 for r in rows if r.get(key) is None):
            actual = f'{missing} 行未填，未汇总'
            if basis == 'goal':
                goal = _vs_goal(key, None, rows)
        else:
            total = sum(r[key] for r in rows)
            totals[key] = total
            actual = _money(total)
            complete = True
            goal = _vs_goal(key, total, rows)
            if basis == 'goal' and key in _GOALS:
                complete = all(r.get(_GOALS[key]) is not None for r in rows)
            if window != 'month':
                average = '月均 ' + _money((Decimal(total) / len(span)).quantize(Decimal(1), rounding=ROUND_HALF_UP))
            if window == 'month':
                comparison = _comparison(data, period, office, key, total, offices)
        if window == 'ytd' and key in ('expense', 'budget'):
            related = 'budget_ytd'
        elif window == 'ytd' and key in (*_GOALS, *_ACTUALS):
            related = 'kpi_ytd'
        elif window == '3m' and key in ('orders', 'revenue', 'cash'):
            related = 'flow_trend'
        amounts.append(dict(key=key, label=tag, id=related, complete=complete, actual=actual,
                            comparison=comparison, goal=goal, average=average))
    lines = []
    for rate_key in rates:
        title, num, den, _ = _RATIOS[rate_key]
        if num not in keys or den not in keys:
            raise ValueError('比率与金额字段不一致，请重新查询。')
        desc = f'{title}（{_FIELDS[num][0]} ÷ {_FIELDS[den][0]}）'
        if num not in totals or den not in totals:
            result = '原表金额不完整，未计算'
        else:
            result = _ratio(totals[num], totals[den]) or '分母不为正，未计算'
        lines.append(desc + '　' + result)
    if basis == 'difference':
        if len(keys) != 2:
            raise ValueError('请指定两项金额计算差额。')
        a, b = keys
        first, second = _FIELDS[a][0], _FIELDS[b][0]
        if a not in totals or b not in totals:
            lines.append(f'{first}与{second}有缺数，未计算差额')
        else:
            diff = totals[a] - totals[b]
            direction = '高' if diff > 0 else '低'
            lines.append(first + '比' + second + direction + _money(abs(diff)) if diff else first + '与' + second + '持平')
    return dict(amounts=amounts, count=len(rows), label=label, periods=span, offices=len(offices), ratio=' · '.join(lines))


def direct(info, params):
    lines = [info['ratio']] if info['ratio'] else []
    for field in info['amounts']:
        parts = [field['label'] + ' ' + field['actual']]
        if field['average']:
            parts.append(field['average'])
        if field['goal'] and params['basis'] == 'goal':
            parts.append(field['goal'])
        for c in field['comparison']:
            if c['label'] in params['compare']:
                parts.append('较' + c['label'] + c['change'])
        lines.append('，'.join(parts))
    prefix = info['label'] + ' · ' if params['window'] != 'month' else ''
    return prefix + ' · '.join(lines)
