"""个人经营提醒的八个口径。只计算调用方提供的月度快照，不读取或写入用户设置。"""
from collections import Counter
from datetime import date
from decimal import Decimal, ROUND_HALF_UP, localcontext
from fractions import Fraction
import operator
import re
import unicodedata

from .analytics import _period
from .ops_catalog import SINGLE_OFFICE_TITLES, catalog as question_catalog
from .ops_io import COLUMNS, KEYS, SCHEMA, STAGES, UNITS, month_end


_OPS = {'gt': ('超过', operator.gt), 'gte': ('不低于', operator.ge),
        'lt': ('低于', operator.lt), 'lte': ('不超过', operator.le)}
_RATES = {'revenue_rate': ('收入', 'revenue', 'revenue_target'), 'cash_rate': ('回款', 'cash', 'cash_target'),
          'orders_rate': ('订货', 'orders', 'order_target')}
_RULES = {
    'ar_days': ('应收逾期天数', 'receivables', '天', 'gt', '30',
                '逐笔核对月末仍有余额、已过到期日的应收。', '哪些应收逾期超过30天？'),
    'ar_balance': ('应收逾期余额', 'receivables', '万元', 'gt', '10',
                   '逐笔比较逾期单据的未收余额，不合并客户或代表处。', '哪些单据逾期余额超过10万元？'),
    'project_delay': ('未完项目延期天数', 'projects', '天', 'gt', '15',
                      '月末减计划完成日。暂停项目仍属未完。', '哪些未完项目延期超过15天？'),
    'project_idle': ('未完项目未推进天数', 'projects', '天', 'gte', '30',
                     '按最后一次实际推进日计，包含暂停项目。', '哪些项目至少30天没推进？'),
    'expense_overrun': ('代表处费用超支额', 'ledger', '万元', 'gt', '5',
                        '逐家比较当月实际费用超出预算的部分。', '哪些代表处费用超支超过5万元？'),
    'revenue_rate': ('收入目标达成率', 'ledger', '%', 'lt', '85',
                     '当月收入除以当月收入目标。目标为正才可判断。', '哪些代表处收入完成率不足85%？'),
    'cash_rate': ('回款目标达成率', 'ledger', '%', 'lt', '90',
                  '当月回款除以当月回款目标。目标为正才可判断。', '哪些代表处回款达成率低于90%？'),
    'orders_rate': ('订货目标达成率', 'ledger', '%', 'lt', '80',
                    '当月订货除以当月订货目标。目标为正才可判断。', '哪些代表处订货完成率不到八成？'),
}
_MAX = {'天': date.max.toordinal() - 1, '万元': 10**10, '%': 10**18}
_NUMERIC = re.compile(r'(?:(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?|\.[0-9]+)')


def catalog():
    return [dict(id=rule, label=label, source=source, unit=unit, operators=list(_OPS), defaultOp=op,
                 defaultValue=value, hint=hint, example=example)
            for rule, (label, source, unit, op, value, hint, example) in _RULES.items()]


def _plain(x):
    return unicodedata.normalize('NFKC', x).strip().lower()


def _number(value):
    if not isinstance(value, (str, int, float)) or isinstance(value, bool):
        raise ValueError('请填写非负数字。')
    if isinstance(value, int) and value.bit_length() > 80:
        raise ValueError('数值超出支持范围。')
    raw = format(Decimal(str(value)), 'f') if isinstance(value, float) else _plain(str(value))
    if len(raw) > 40 or not _NUMERIC.fullmatch(raw):
        raise ValueError('请填写非负数字，不要附单位或使用科学计数法。')
    return Decimal(raw.replace(',', ''))


def _trim(number):
    plain = format(number, 'f')
    return plain.rstrip('0').rstrip('.') if '.' in plain else plain


def normalize(body):
    """返回确定的业务口径、比较符和阈值。数值一律使用该口径的显示单位。"""
    if not isinstance(body, dict):
        raise ValueError('请提供一个提醒条件。')
    rule, op = body.get('rule'), body.get('op')
    if not isinstance(rule, str) or rule not in _RULES:
        raise ValueError('请在个人提醒中选择支持的指标。')
    if not isinstance(op, str) or op not in _OPS:
        raise ValueError('请指定超过、不低于、低于或不超过。')
    unit = _RULES[rule][2]
    number = _number(body.get('value'))
    if number > _MAX[unit]:
        raise ValueError(f'阈值超出支持范围，最多 {_MAX[unit]}{unit}。')
    text = _trim(number)
    if unit == '天' and '.' in text:
        raise ValueError('天数请填写非负整数，按自然日比较。')
    if len(text.partition('.')[2]) > 6:
        raise ValueError('金额须能精确到人民币分，万元最多六位小数。' if unit == '万元' else '百分数最多六位小数。')
    return dict(rule=rule, op=op, value=text)


# 只识别紧挨明确数值的比较词。“回款低于收入”等指标间比较仍交给问题库。
_PREFIX = {
    'gt': ('>', '高于', '超过', '大于', '多于', '高过', '超出', '高出', '超', '长于'),
    'gte': ('>=', '≥', '不低于', '不少于', '不小于', '至少', '达到', '达', '已满', '满', '大于等于',
            '大于或等于', '不能低于', '不得低于'),
    'lt': ('<', '低于', '不足', '小于', '不到', '少于', '不满', '未满', '未达', '未达到', '不及', '没到'),
    'lte': ('<=', '≤', '不超过', '不超', '未超过', '没超过', '没有超过', '不高于', '不大于',
            '不多于', '至多', '最多', '小于等于', '小于或等于', '不能超过', '不得超过'),
}
_BEFORE = {word: op for op, words in _PREFIX.items() for word in words}
_AFTER = {'以上': 'gte', '及以上': 'gte', '以下': 'lte', '及以下': 'lte', '以内': 'lte'}
_COMPARISON = '|'.join(map(re.escape, sorted(_BEFORE, key=len, reverse=True)))
_PREFIX_RE = re.compile(rf'({_COMPARISON})(?:了)?(?:目标(?:值)?的?|预算的?)?$')
_SUFFIX_RE = re.compile('(' + '|'.join(_AFTER) + ')')
_DIGITS = '零〇一二三四五六七八九两'
_TRANS = str.maketrans(_DIGITS, '001234567892')
_COUNT = rf'(?:[0-9]+(?:,[0-9]+)*(?:\.[0-9]+)?|\.[0-9]+|[{_DIGITS}十百千]+(?:点[{_DIGITS}]+)?)'
_QUANTITY = re.compile(rf'(?P<prefix>百分之|人民币|¥|cny|rmb)?(?P<value>{_COUNT})'
                       rf'(?P<unit>千元|万元?|亿元?|元|分|天|日|%|成[0-9{_DIGITS}]?)?')
_AMBIGUOUS = '请一次只比较一个指标和一个阈值。多个条件请分开提问。'
_EXAMPLE = '请说明指标、比较方向和单位，例如“应收逾期超过30天”或“收入达成率低于85%”。'
_UNSUPPORTED = '暂不能按这个口径设置阈值。可查应收逾期天数和余额、项目延期和停滞、费用超支额或订收回目标达成率。'
_IDLE = re.compile('停滞|未更新|没(?:有)?更新|(?:未|没(?:有)?|无)(?:任何)?(?:推进|进展|进度|跟进|动静|动过|动)'
                   '|(?:上一?次|最后|最近)(?:一次)?(?:推进|更新)')
_RANGE = re.compile(rf'{_COUNT}(?:天|日|%|万元?|元|亿元?)?(?:~|—|至|到|/|-){_COUNT}(?:天|日|%|万|元|亿)')
_INTERVAL = re.compile(rf'{_COUNT}个?(?:月|星期|周|小时)(?:及?以上|及?以下|以内)')
_FOREIGN = re.compile(r'[$€£]|美元|美金|外币|港元|港币|欧元|日元|英镑|美刀|韩元|usd|eur|hkd|jpy|gbp')


def _compact(text):
    # 数值内部的点和逗号必须保留，9.0 天与内置题中的 90 天不同。
    return re.sub(r'[\s。!?、:;“”"‘’]|[,.](?!\d)', '', text)


_TITLES = {_compact(_plain(t)) for t in [*(q['title'] for q in question_catalog()), *SINGLE_OFFICE_TITLES.values()]}


def _spoken(raw):
    """处理“三十五”“一百零二”“一点五”，避免猜测“一百二”代表 102 还是 120。"""
    digits = raw.translate(_TRANS).replace('点', '.')
    if re.search('[千百十]', digits):
        whole, mark, part = digits.partition('.')
        m = re.fullmatch(r'(?:([1-9])千)?(?:0?([1-9])百)?(?:0?([1-9]?)十)?(?:0?([1-9]))?', whole)
        if not m or re.search('[千百][1-9]$', whole):
            raise ValueError('中文数值有歧义，请用阿拉伯数字写明阈值。')
        value = sum(int(v or 1) * scale for v, scale in zip(m.groups(), (1000, 100, 10, 1)) if v is not None)
        digits = str(value) + mark + part
    return _number(digits)


def _quantity(m):
    prefix, unit = m['prefix'], m['unit'] or ''
    value = Decimal(100) if prefix == '百分之' and m['value'] == '百' else _spoken(m['value'])
    if prefix == '百分之':
        if unit and unit != '%':
            raise ValueError(_EXAMPLE)
        unit = '%'
    if prefix in ('人民币', '¥', 'cny', 'rmb'):
        if unit and unit not in ('元', '千元', '万', '万元', '亿', '亿元', '分'):
            raise ValueError(_EXAMPLE)
        unit = unit or '元'
    if unit.startswith('成'):
        if len(unit) == 2 and value != int(value):
            raise ValueError(_EXAMPLE)
        value = value * 10 + int(unit[1:].translate(_TRANS) or 0)
        unit = '%'
    if unit in ('天', '日'):
        return '天', value
    if unit == '%':
        return '%', value
    if unit in ('万', '亿'):
        unit += '元'
    if unit in UNITS:
        return '万元', value * UNITS[unit] / UNITS['万元']
    raise ValueError('阈值需要明确单位。天数请写“天”，金额请写“元”或“万元”，达成率请写“%”。')


def _identify(text, before, unit):
    income = bool(re.search('收入|营收', text))
    cash = bool(re.search('回款|收款|回收款', text))
    orders = bool(re.search('订货|定货|订单|签单', text))
    rate = re.search('达成|完成率|完成度|目标|kpi|完成比例', text)
    project = re.search('项目|固定码|交付', text)
    idle = _IDLE.search(text)
    delay = re.search('延期|延误|超期|超时|延迟|过计划(?:完成)?日|晚于计划', text)
    overdue = re.search('逾期|超期', text)
    invoice = re.search('应收|单据|欠款|票据|发票|逾期款|逾期余额|到期未收', text)
    expense = re.search('超支|超预算|(?:超过|超出|高于)预算|比预算(?:高|多)|预算超(?:出|标|额)', text)
    if re.search(r'(?:比|较|相比)(?:上个?月|上期|去年|前期)|同期|上月相比|新(?:增|转为)逾期', text):
        raise ValueError('个人提醒按所选会计月的数值比较，暂不支持与其他月份的变化量比较。')
    if re.search('同比|环比|增幅|涨幅|下降|降幅|百分点|增长|累计|年内|年初|年度|全年|连续.{1,3}个月|工作日|'
                 '执行率|毛利率|收现比|占比|差旅|出差|逾期率|未达成率|未完成率', text):
        raise ValueError(_UNSUPPORTED)
    if re.search('且|同时|有风险|只看暂停|验收中|正在交付|处于.{1,5}阶段|分文未收|一分未收', text):
        raise ValueError(_AMBIGUOUS)
    if (sum((income, cash, orders)) > 1 and rate) or sum(map(bool, (expense, idle, delay and not invoice))) > 1:
        raise ValueError(_AMBIGUOUS)
    if (invoice and (idle or project)) or (expense and (invoice or overdue or project or rate)):
        raise ValueError(_AMBIGUOUS)
    if unit == '%':
        if not rate or invoice or project or expense or overdue or not any((income, cash, orders)):
            raise ValueError('百分比提醒请明确订货、收入或回款的目标达成率，如“收入完成率低于85%”。')
        if re.search(r'(?:比|较)目标|(?:超(?:过|出)?|高于|低于|少于|多于)目标(?!的)', text):
            raise ValueError('请直接写目标达成率。例如超过目标一成，可以问“收入达成率超过110%”。')
        return 'revenue_rate' if income else 'cash_rate' if cash else 'orders_rate'
    if rate and any((income, cash, orders)):
        raise ValueError('目标达成率请使用百分数，例如“回款达成率低于90%”。')
    if expense:
        if unit != '万元':
            raise ValueError('费用超支额请使用人民币金额，如“费用超支超过5万元”。')
        return 'expense_overrun'
    if project and not invoice and (idle or delay or overdue):
        if unit != '天':
            raise ValueError('项目延期和未推进时间请按自然日填写，例如“项目延期超过15天”。')
        return 'project_idle' if idle else 'project_delay'
    if overdue or invoice and re.search('过期|到期未收', text):
        if re.search('原值|票面金额|发票金额|已收|已回款|已收款|已到账|实收', text):
            raise ValueError('逾期金额提醒比较的是单据原值减去累计已收后的余额。请按未收余额提问。')
        if ('客户' in text or unit == '万元' and re.search(
                r'按代表处|哪[些家个]代表处|每[个家]代表处|各代表处|总余额|合计|汇总', text)):
            raise ValueError('逾期提醒按单据逐笔判断，暂不能按客户或代表处合计后筛选。请按单据提问。')
        if unit == '天' and not re.search(r'(?:金额|余额|应收额|欠款额)(?:在|需|已)?$', before):
            return 'ar_days'
        if unit == '万元' and '天数' not in before:
            return 'ar_balance'
        raise ValueError('应收逾期天数请用“天”，单笔逾期余额请用“元”或“万元”。')
    raise ValueError(_UNSUPPORTED)


def parse(text):
    """只处理单一比较。普通经营问题返回 None，不明确或不支持的阈值要求澄清。"""
    if not isinstance(text, str):
        raise ValueError(_EXAMPLE)
    raw = _plain(text)
    if not raw or _compact(raw) in _TITLES:
        return None
    text = re.sub(r'\s+', '', raw)
    if _RANGE.search(text):
        raise ValueError(_AMBIGUOUS)
    if _INTERVAL.search(text):
        raise ValueError('请把时间阈值写成自然日，例如“逾期超过30天”。')
    if _FOREIGN.search(text) and re.search(rf'[{_DIGITS}0-9十百千]', text):
        raise ValueError('金额提醒只比较人民币，请先换算为元或万元。')
    measured, conditions = [], []
    for m in _QUANTITY.finditer(text):
        if m[0] in ('一分', '1分') and re.match('钱?[都也]?[未没]', text[m.end():]):
            continue
        a = _PREFIX_RE.search(text[:m.start()])
        b = _SUFFIX_RE.match(text[m.end():])
        if m['unit'] or m['prefix']:
            measured.append(m)
        if not a and not b and text[:m.start()].endswith('比') and m['unit']:
            reverse = re.match('低|少|高|多', text[m.end():])
            if reverse:
                conditions.append((m, 'lt' if reverse[0] in ('低', '少') else 'gt', m.start()))
                continue
        if not a and not b:
            continue
        left = _BEFORE[a[1]] if a else ''
        right = _AFTER[b[1]] if b else ''
        if right and a and a[0].endswith('预算'):
            left = ''
        if left and right and left != right:
            raise ValueError('比较方向有歧义，请明确是否包含临界值。')
        conditions.append((m, left or right, a.start() if a else m.start()))
    if not conditions:
        # 不让“逾期30天”“延期两个月”等模糊表达落入内置的 90 天或 30 天口径。
        if measured and _IDLE.search(text):
            raise ValueError('请说明未推进天数是否包含临界值，例如“项目满30天没有推进”或“项目超过30天没有推进”。')
        if (measured and re.search('逾期|超期|延期|计划完成日|超支|超预算|达成率|完成率', text)
                or re.search(rf'(?:{_COMPARISON}|[=≠]|过)(?:约|将近|[-+~])?[0-9{_DIGITS}十百千半]', text)):
            raise ValueError(_EXAMPLE)
        return None
    if len(conditions) > 1 or len(measured) > 1 or re.search(r'(?<=\d)\s+(?=\d)', raw):
        raise ValueError(_AMBIGUOUS)
    m, op, pos = conditions[0]
    if (_PREFIX_RE.search(text[:pos]) and not text[:pos].endswith('预算') or
            re.search(r'(?:不|非|没有|并非|不是|别|未|[<>=≠≤≥~+-])$', text[:pos])):
        raise ValueError(_EXAMPLE)
    tail = text[m.end():]
    if (re.match(r'[0-9.+万千百亿%元天日成点]|左右|半|工作日', tail)
            or m['unit'] in ('万', '亿') and tail.startswith(tuple(_DIGITS))
            or re.search(r'约|大概|差不多|大约', text[max(0, pos-3):pos])
            or tail.startswith('多') and not text[:pos].endswith('比')):
        raise ValueError('请写明一个精确数值和单位，避免范围、近似值或混合单位。')
    with localcontext() as ctx:
        ctx.prec = 55
        unit, value = _quantity(m)
    rule = _identify(text, text[:pos], unit)
    return normalize(dict(rule=rule, op=op, value=_trim(value)))


# 筛查结果区分三种状态。缺必要字段时不能判断；确知已完成或已收清时条件不成立；
# 其余情况用精确的天数、整数分或分数比较，不把界面四舍五入的值拿来判断。
class _Incomplete(Exception):
    pass


def _fen(row, key, label, signed=False):
    value = row.get(key)
    if type(value) is not int or not signed and value < 0:
        raise _Incomplete(label + '缺失或无效')
    return value


def _age(row, key, label, end):
    try:
        return (end - date.fromisoformat(row.get(key))).days
    except (ValueError, TypeError):
        raise _Incomplete(label + '缺失或无效') from None


def _measure(row, rule, end):
    if rule in ('ar_days', 'ar_balance'):
        amount = _fen(row, 'amount', '应收原值')
        paid = _fen(row, 'paid', '累计已收')
        if paid > amount:
            raise _Incomplete('累计已收高于原值')
        if paid == amount:
            return None
        days = _age(row, 'due', '到期日', end)
        if days > 0:
            return days if rule == 'ar_days' else amount - paid
        return None
    if rule in ('project_delay', 'project_idle'):
        if row.get('stage') not in STAGES:
            raise _Incomplete('阶段不明')
        if row['stage'] == '完成':
            return None
        if rule == 'project_delay':
            days = _age(row, 'plan_date', '计划完成日', end)
            return days if days > 0 else None
        days = _age(row, 'updated', '最后推进日', end)
        if days < 0:
            raise _Incomplete('最后推进日晚于月末')
        return days
    if rule == 'expense_overrun':
        diff = _fen(row, 'expense', '实际费用') - _fen(row, 'budget', '费用预算')
        return diff if diff > 0 else None
    label, actual, goal = _RATES[rule]
    target = _fen(row, goal, label + '目标')
    if not target:
        raise _Incomplete(label + '目标为零')
    return Fraction(100 * _fen(row, actual, label, signed=True), target)


def _yuan(fen):
    whole, fraction = divmod(abs(fen), 100)
    return ('-' if fen < 0 else '') + f'{whole:,}.{fraction:02d}元'


def _percentage(value, threshold):
    # 84.99999% 在 85% 以下时应显示“<85%”，不能显示成恰好达标。
    with localcontext() as ctx:
        ctx.prec = 55
        digits = max(2, -threshold.as_tuple().exponent)
        exact = Decimal(value.numerator) / value.denominator
        shown = exact.quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP)
    for boundary in (threshold, Decimal(100)):
        if shown == boundary and boundary != value:
            return ('<' if value < boundary else '>') + _trim(boundary) + '%'
    if not shown and value:
        return ('<' if value > 0 else '>−') + _trim(Decimal(1).scaleb(-digits)) + '%'
    return _trim(shown) + '%'


def _details(rule):
    if rule in ('ar_days', 'ar_balance'):
        return ('单据号 代表处 客户 到期日 逾期天数 应收原值 累计已收 逾期余额',
                '逐笔用应收原值减累计已收。仅判断月末余额为正、到期日早于月末的单据。逾期天数为月末日减到期日。',
                '按单据核对付款约定、最新到账和催收进展。')
    if rule == 'project_delay':
        return ('固定码 代表处 项目名称 阶段 进度 计划完成日 延期天数',
                '未完项目的计划完成日早于月末才算延期。延期天数为月末日减计划完成日，暂停项目仍属未完。',
                '按固定码核实延期原因，更新下一次交付或验收节点。')
    if rule == 'project_idle':
        return ('固定码 代表处 项目名称 阶段 进度 最后推进日 未推进天数',
                '未推进天数为月末日减最后推进日，月末当天推进计零天。完成项目排除，暂停项目仍属未完。',
                '核对最后推进日和阻碍进度的事项，明确下一次可验证的进展。')
    if rule == 'expense_overrun':
        return ('代表处 费用预算 实际费用 超支额',
                '按代表处用当月实际费用减当月费用预算。只比较正差额，零预算仍可判断，各处结余不抵扣超支。',
                '复核预算调整、生效月份和费用入账凭据，再确认是否需要调整额度。')
    name = _RATES[rule][0]
    return (f'代表处 当月{name} {name}目标 达成率',
            f'按代表处用当月{name}除以当月{name}目标再乘100%。目标必须为正，按原值比较后再显示百分比。',
            f'核对当月{name}目标与实际记录，确认差异对应的业务进展。')


def _values(row, rule, score, threshold, end):
    if rule in ('ar_days', 'ar_balance'):
        return [row['invoice'], row['office'], row.get('customer'), row['due'],
                f"{_age(row, 'due', '到期日', end)}天", _yuan(row['amount']), _yuan(row['paid']),
                _yuan(row['amount'] - row['paid'])]
    if rule in ('project_delay', 'project_idle'):
        progress = row.get('progress')
        return [row['code'], row['office'], row.get('name'), row['stage'],
                f'{progress}%' if progress is not None else None,
                row['updated' if rule == 'project_idle' else 'plan_date'], f'{score}天']
    if rule == 'expense_overrun':
        return [row['office'], _yuan(row['budget']), _yuan(row['expense']), _yuan(score)]
    _, actual, goal = _RATES[rule]
    return [row['office'], _yuan(row[actual]), _yuan(row[goal]), _percentage(score, threshold)]


def _records(snapshot, source, period, office):
    records = {}
    for row in snapshot.get(source, ()):
        if row.get('period') != period or office and row.get('office') != office:
            continue
        key = row.get(KEYS[source])
        if not isinstance(key, str) or not key or not row.get('office'):
            raise ValueError('经营记录缺少有效主键或代表处，请核对当前批次。')
        if key in records:
            if any(records[key].get(k) != row.get(k) for k in COLUMNS[source]):
                raise ValueError('同一会计期存在冲突的重复主键，请核对当前批次。')
            continue
        records[key] = row
    return records


def evaluate(snapshot, period, office, spec):
    """按会计月和代表处筛查。返回所有命中项及覆盖范围，不在计算层裁掉明细。"""
    normalized = normalize(spec)
    rule, op, value = normalized['rule'], normalized['op'], normalized['value']
    label, source, unit = _RULES[rule][:3]
    word, compare = _OPS[op]
    if unit == '天':
        word = {'gte': '至少', 'lt': '不足'}.get(op, word)
    title = label + word + value + unit
    if not isinstance(period, str):
        raise ValueError('会计期应为 YYYYMM')
    end = month_end(_period(period))
    threshold = Decimal(value)
    cutoff = int(threshold * UNITS['万元']) if unit == '万元' else Fraction(threshold)
    columns, formula, action = _details(rule)
    if unit == '万元':
        formula += f'阈值为{_yuan(cutoff)}，按整数分比较。'
    records = _records(snapshot, source, period, office)
    skipped, hits = Counter(), []
    for key, row in records.items():
        try:
            score = _measure(row, rule, end)
        except _Incomplete as e:
            skipped[str(e)] += 1
            continue
        if score is not None and compare(score, cutoff):
            hits.append((score, key, row))
    high = op in ('gt', 'gte')
    hits.sort(key=lambda x: (-x[0] if high else x[0], x[1]))
    rows = [dict(key=k, office=r['office'], values=['—' if v is None else str(v)
                 for v in _values(r, rule, score, threshold, end)]) for score, k, r in hits]
    count, total = len(rows), len(records)
    covered = total - sum(skipped.values())
    if source == 'ledger':
        summary = f'截至{end}，{total}家代表处有月度经营记录，其中{covered}家可判断。'
    else:
        noun = '个项目' if source == 'projects' else '笔应收'
        summary = f'截至{end}，{office or "所选范围"}共{total}{noun}，其中{covered}{noun[0]}可判断。'
    if skipped:
        summary += '未判断的记录中，' + '、'.join(f'{reason}{n}条' for reason, n in skipped.items()) + '。'
    if not total:
        headline = '本期没有' + SCHEMA[source]['label'] + '记录'
        action = '请核对会计月和代表处，或补充对应的数据表。'
    elif not covered:
        headline = '本期记录均无法判断'
        action = '请核对缺失或无效的字段，再重新筛查。'
    elif not count:
        headline = '可判断的记录中没有符合条件的' + {'ledger': '代表处', 'projects': '项目', 'receivables': '单据'}[source]
        action = '先补齐未判断的记录，再复核结果。' if skipped else '可调整比较方向或阈值，查看其他范围。'
    elif source == 'receivables':
        total_due = sum(r['amount'] - r['paid'] for _, _, r in hits)
        headline = f'{count}笔应收符合条件，逾期余额合计{_yuan(total_due)}'
    elif source == 'projects':
        longest = max(v for v, _, _ in hits)
        status = '延期' if rule == 'project_delay' else '未推进'
        headline = f'{count}个未完项目符合条件，{status}最长{longest}天'
    elif rule == 'expense_overrun':
        headline = f'{count}家代表处符合条件，超支合计{_yuan(sum(v for v, _, _ in hits))}'
    else:
        extreme = '最高' if high else '最低'
        headline = f'{count}家代表处符合条件，{_RATES[rule][0]}达成率{extreme}{_percentage(hits[0][0], threshold)}'
    return dict(title=title, source=source, unit=unit, headline=headline, summary=summary, formula=formula,
                action=action, covered=covered, total=total, columns=columns.split(), rows=rows)
