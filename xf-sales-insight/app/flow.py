"""Daily signals, on-device commentary and follow-ups sharing the exact drill scope."""
import re
import threading
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from . import analytics, learning, local_ai, offline

_TZ = timezone(timedelta(hours=8))
_lock = threading.Lock()
_daily = {}


def _prepare(key, items):
    updated = local_ai.questions(items)
    with _lock:
        if _daily['key'] != key:
            return
        for c in items:
            if c['id'] in updated:
                text = updated[c['id']]
                c.update(text=text, ask=text, subject=dict(c['subject'], title=text))
        _daily.update(questions=items, ready=True, generated=len(updated))


def warmup():
    # The two public feeds must describe a single CSV snapshot, even during an import.
    with _lock:
        db = analytics._data()
        sm = analytics.summary(db)
        key = (datetime.now(_TZ).date().isoformat(), sm['revision'])
        if _daily.get('key') != key:
            items = analytics.candidates(db)
            _daily.update(key=key, questions=items, ready=False, generated=0)
            threading.Thread(target=_prepare, args=(key, [dict(c) for c in items]), daemon=True).start()
        return sm, dict(_daily)


def home(uid, path):
    sm, day = warmup()
    ranked = learning.rank(uid, day['questions'])
    if path == 'questions':
        return {'questions': ranked, 'day': day['key'][0], 'ready': day['ready'], 'revision': sm['revision'],
                'model_count': day['generated'], 'personalized': any('近期' in c['why'] for c in ranked)}
    ideas = [dict(c, score=c['rank_score'], evidence=list(c['evidence'].items())) for c in ranked]
    return {'summary': sm, 'ideas': ideas, 'generated_at': day['key'][0]}


def drill(body):
    return analytics.drill(body.get('subject'))


def explain(uid, body):
    d = drill(body)
    subject = d['subject']
    question = str(body.get('question') or subject['title'])[:300]
    pref = learning.preference(uid, subject)
    original = analytics.answers(d)
    answers, provider = local_ai.interpret(d, question, original, pref)
    if not offline.check(d['facts'], answers, '')[0]:
        answers, provider = original, '本地统计规则'
    first = pref['angle'] or offline.default_angle(question)
    answers.sort(key=lambda a: a['angle'] != first)
    aid = learning.store(uid, subject, question, d['facts'], answers)
    label = '风险' if first == 'risk' else '增长'
    return dict(id=aid, answers=answers, provider=provider, personalized=bool(pref['angle']),
                pref_hint=f'优先看{label}', version=pref['version'])


_GROUPS = {'产品段': 'product_seg', '客户': 'customer_name', '合同': 'contract_no',
           '产品': 'product_name', '项目': 'project_name', '行业': 'sub_industry', '代表处': 'rep_office',
           '地区': 'rep_office', '区域': 'rep_office', '部门': 'bu_lv1', '经营单元': 'bu_lv1',
           '业务线': 'bu_lv1', '报表项': 'report_item_l2', '采购': 'customer_name'}

# Match whole accounting periods before interpreting a bare year as a full year.
_MONTH = re.compile(r'(?<!\d)(?:(\d{4})(?:年|[-/.])?(\d{1,2})月?(?!\d)|(\d{1,2})月)')
_RANGE = r'至|到|[-~—–～]'
_CHILDREN = {'customer_name': ('customer_code', 'project_name', 'contract_no'),
             'project_name': ('contract_no',), 'product_seg': ('product_name',),
             'bu_lv1': ('bu_lv2',), 'sub_industry': ('sub_industry_detail',)}

_CODE = re.compile(r'(?:(合同|客户)(?:(编号|编码|代码|号))?[：:]?([a-zA-Z0-9_-]*\d[a-zA-Z0-9_-]*)'
                   r'|(?<![\da-zA-Z])((?:XF|C)\d+)(?![\da-zA-Z]))', re.I)


def _identifiers(text, meta, filters):
    """Resolve codes before month parsing. A contract number can contain a date."""
    contract = None
    code = None
    for match in _CODE.finditer(text):
        kind, prefix, token, bare = match.groups()
        token = token or bare
        if token[0].isdigit() and not prefix:
            if text[match.end():].startswith(('月', '年', '万', '元', '亿', '以上', '以下')) or _MONTH.fullmatch(token):
                continue
            raise ValueError('请用“合同号”或“客户编码”标明数字编号')
        if kind == '客户' or (bare and bare.upper().startswith('C')):
            if code:
                raise ValueError('请一次指定一个客户编码')
            matches = [s for s in meta['options']['customer_code'] if s in (token, token.upper())]
            if len(matches) != 1:
                raise ValueError('未找到唯一匹配的客户编码，请核对客户明细')
            code = matches[0]
        else:
            if contract:
                raise ValueError('请一次指定一个合同号')
            records = analytics.sales('records', {'contract_no': [token, token.upper()], 'size': ['2'],
                                                   'revision': meta['revision']})['rows']
            if len(records) != 1:
                raise ValueError('未找到唯一匹配的合同号，请核对合同明细')
            contract = records[0]
        text = text.replace(match[0], '', 1)
    if re.search(r'(?:合同|客户)(?:编号|编码|代码|号)[：:]?[a-zA-Z0-9]', text):
        raise ValueError('未识别完整编号，请核对客户编码或合同号')
    if code or contract:
        if code and contract and contract['customer_code'] != code:
            raise ValueError('合同与指定客户不匹配')
        if filters.get('customer_code') != (code or contract['customer_code']):
            for key in ('customer_name', 'project_name', 'contract_no', 'customer_code'):
                filters.pop(key, None)
        if code:
            filters['customer_code'] = code
        if contract:
            filters['contract_no'] = contract['contract_no']
    return text, contract, code


_BOUND = re.compile(r'(不超过|不高于|不低于|不少于|大于等于|小于等于|至少|至多|超过|高于|大于|低于|小于|少于|>=|<=|[<>≥≤])?'
                    r'(\d+(?:\.\d+)?)(亿|万)?(元)?(以上|以下|以内)?')


def _amounts(text, filters):
    """Monetary filters apply to individual contracts and are inclusive in SQL."""
    bounds = {}
    if re.search(r'\d[,，]\d|[零一二三四五六七八九十百千万两]+[万亿]', text):
        raise ValueError('请用不带千分位的阿拉伯数字指定合同金额，例如“单笔超过500万”')

    def parse(m):
        op, value, scale, yuan, suffix = m.groups()
        if not op and not suffix:
            if scale or yuan:
                raise ValueError('请指明合同金额范围，例如“单笔超过500万的合同”')
            return m[0]
        if (op and suffix) or text[m.end():].startswith(('月', '年', '个', '笔', '%', '％', 'e', 'E')):
            raise ValueError('请列出明确的单笔合同金额条件')
        amount = Decimal(value) * {'亿': 10**8, '万': 10**4, None: 1}[scale]
        cents = analytics._fen(format(amount.normalize(), 'f'))
        op = op or suffix
        if op in ('超过', '高于', '大于', '>'):
            cents += 1
        elif op in ('低于', '小于', '少于', '<'):
            cents -= 1
        lower = op in ('超过', '高于', '大于', '>', '>=', '≥', '不低于', '不少于', '大于等于', '至少', '以上')
        key = 'amount_min' if lower else 'amount_max'
        if key in bounds:
            raise ValueError('请至多指定一个金额下限和一个金额上限')
        bounds[key] = f'{Decimal(cents) / 100:.2f}'
        return ''

    remaining = _BOUND.sub(parse, text)
    if bounds:
        if re.search('增长率|涨幅|降幅|变动率|占比', text) or (
            re.search('客户|产品|项目|代表处|行业', text) and not re.search('合同|单笔', text)
        ):
            raise ValueError('金额筛选仅支持单笔合同，请明确指定合同金额范围')
        filters.update(bounds)
    return remaining, bool(bounds)


def _expand_month_range(text):
    return re.sub(r'(?<!\d)(\d{1,2})(' + _RANGE + r')(?=\d{1,2}月)', r'\1月\2', text)


def _periods(text, latest, filters):
    """Change only explicitly mentioned periods. Never silently ignore a bad month."""
    recent = re.search(r'(?:近|过去)([\d一二两三四五六七八九十]+)个?月', text)
    if recent:
        units = '一二三四五六七八九'
        n = recent[1].replace('两', '二')
        months = int(n) if n.isdigit() else {**{s: i for i, s in enumerate(units, 1)},
                                             '十': 10, '十一': 11, '十二': 12}.get(n, 0)
        if not 1 <= months <= 120 or re.search(r'月|年(?!同期)|季度', text.replace(recent[0], '', 1)):
            raise ValueError('请指定一个连续的月份范围，例如“近3个月”')
        filters.update(period_from=analytics._shift(latest, 1 - months), period_to=latest)
        return True
    if re.search(r'季度|[一二三四五六七八九十]+月|[Qq]\d|近.*[年月周天日]|下个月|下月|明年|月\d+日|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?!\d)', text):
        raise ValueError('请用会计月份或月份范围，例如 2026年10月至11月')
    # "10-11月" and "10月到11月" follow the same path.
    text = _expand_month_range(text)
    year = filters['period_to'][:4]
    if '今年' in text:
        year = latest[:4]
    if '去年' in text.replace('去年同期', ''):
        year = str(int(latest[:4]) - 1)
    dates = list(_MONTH.finditer(text))
    if '半年' in text:
        years = re.findall(r'(\d+)年', text)
        if dates or len(years) > 1 or (years and len(years[0]) != 4) or len(re.findall('[上下]半年', text)) != 1:
            raise ValueError('请指定上半年、下半年或具体会计月份')
        year = years[0] if years else year
        start, end = (year + '01', year + '06') if '上半年' in text else (year + '07', year + '12')
        if year == latest[:4]:
            end = min(end, latest)
    elif dates:
        if len(dates) > 2 or (len(dates) == 2 and not re.fullmatch(_RANGE, text[dates[0].end():dates[1].start()])):
            raise ValueError('请指定一个会计月，或用“至”连接起止月份')
        periods = []
        for m in dates:
            year = m[1] or year
            month = int(m[2] or m[3])
            if not 1 <= month <= 12:
                raise ValueError('月份应在 1 至 12 之间')
            periods.append(f'{year}{month:02d}')
        start, end = periods[0], periods[-1]
        if len(periods) == 1 and '累计' in text:
            start = end[:4] + '01'
    elif '上月' in text or '上个月' in text:
        start = end = analytics._shift(filters['period_to'], -2 if '上上' in text else -1)
    elif '本月' in text or '这个月' in text:
        start = end = latest
    elif re.search(r'\d+年|今年|累计|全年|去年(?!同期)', text):
        years = re.findall(r'(\d+)年', text)
        if years and (len(years) != 1 or len(years[0]) != 4):
            raise ValueError('请指定四位年份，例如 2026年')
        year = years[0] if years else year
        start, end = year + '01', min(latest, year + '12')
    else:
        return False
    filters.update(period_from=start, period_to=end)
    return True


def _entities(text, meta, filters):
    """Match specific values before generic labels (软件收入 before 软件)."""
    keys = ('project_name', 'customer_name', 'rep_office', 'bu_lv1', 'bu_lv2', 'product_name',
            'report_item_l2', 'product_seg', 'sub_industry_detail', 'sub_industry')
    values = [(re.sub(r'\s+', '', value), key, value)
              for key in keys for value in meta['options'].get(key, [])]
    # Resolve a city only after longer customer, project and complete office names.
    aliases = {}
    for office in meta['options'].get('rep_office', []):
        city = office.removesuffix('代表处').replace(' ', '')
        if city != office and len(city) >= 2:
            aliases.setdefault(city, []).append(office)
    collisions = {word for word, _, _ in values} & aliases.keys()
    values.extend((city, 'rep_office', offices[0]) for city, offices in aliases.items() if city not in collisions)
    positions = {}
    explicit = {}
    for word, key, value in sorted(values, key=lambda x: -len(x[0])):
        if not word or word not in text or word in ('收入', '销售额', '报告金额'):
            continue
        if word in aliases and (word in collisions or len(aliases[word]) != 1):
            raise ValueError('简称不唯一，请指定完整的代表处或业务名称')
        if key in explicit:
            raise ValueError('同一维度请一次指定一个筛选值，或选择全部查看对比')
        positions[key] = text.index(word)
        explicit[key] = value
        text = text.replace(word, ' ' * len(word))
    generic = r'(各[个家地]?|按|哪[些个]?|那[些个]|什么|所有|其[他它]|全部|每个|不同|看|查|对比|比较|的|到|个|分|一下|[年月，。、,；;])$'
    for m in re.finditer(r'代表处|地区|区域', text):
        prefix = text[:m.start()].rstrip()
        if prefix and not re.search(generic, prefix):
            raise ValueError('未识别代表处，请使用明细中的名称，例如“北京代表处”')
    for name, key in _GROUPS.items():
        if re.search(r'(?:全部|所有|其他|其它|各个?)(?:的)?' + name, text):
            filters.pop(key, None)
            for child in _CHILDREN.get(key, ()):
                filters.pop(child, None)
    for key, value in explicit.items():
        if filters.get(key) != value:
            for child in _CHILDREN.get(key, ()):
                filters.pop(child, None)
    filters.update(explicit)
    return text, sorted(explicit, key=positions.get)


# Once dates, bounds, IDs and named entities have been resolved, only query
# vocabulary may remain. Unmatched business names must never widen the scope.
_QUERY_WORDS = re.compile(
    r'近[一二两三四五六七八九十\d]+个?月|过去[一二两三四五六七八九十\d]+个?月|'
    r'\d{4}年|上上?个?月|这个月|本月|本期|当月|今年|去年|全年|[上下]半年|累计|同期|'
    r'报告金额|销售额|销售|营业收入|营收|收入|金额|签约|产出|业绩|合同|单笔|每一笔|逐笔|明细|'
    r'经营单元|业务线|报表项|客户|产品段?|项目|行业|代表处|地区|区域|部门|采购|'
    r'同比|环比|变化率?|变动额?|增长率?|下降|降低|减少|下滑|下跌|回落|增加|提升|'
    r'增量|增速|涨幅|降幅|幅度|下拉|拖累|拉动|贡献|带来|来源|占比|比例|风险|趋势|'
    r'合计|总计|总额|汇总|整体|情况|表现|排名|排行|排序|集中度|分布|构成|差异|'
    r'从低到高|从高到低|最大|最小|最多|最少|最高|最低|最快|最慢|'
    r'哪[些个家笔类一]*|为什么|什么|怎么|多少|如何|怎样|有何|几家|原因|'
    r'请问|麻烦|帮我|给我|一下|查询|查看|分析|对比|比较|展示|显示|列出|打开|'
    r'然后|全部|所有|其他|其它|每个|不同|各[个家地]?|本公司|全公司|'
    r'[请问想要我能否可先再只看查按分和与及的了呢吗是有为到至在比对把下个呀啊]|'
    r'[\s，。？?！!、,；;：:~—–～-]+')


def _check_query(rest, text):
    unparsed = _QUERY_WORDS.sub('', _MONTH.sub(' ', _expand_month_range(rest)))
    if unparsed:
        raise ValueError(f'未识别“{text}”中的全部条件，请核对客户名称、编码或其他筛选条件。')


def _subject(text, parent):
    meta = analytics.sales('meta', {})
    if parent.get('revision') and parent['revision'] != meta['revision']:
        raise ValueError('数据已更新，请重新打开分析后再追问。')
    period = meta['periods'][-1]
    filters = dict(parent.get('filters', {}))
    filters.setdefault('period_from', period)
    filters.setdefault('period_to', period)
    compact = re.sub(r'\s+', '', text)
    if re.search('利润|成本|库存|明天|预测|毛利|人效|工资|招聘|天气|销量|采购量|合同数量|市占率', compact):
        raise ValueError('当前数据只覆盖销售报告金额和合同，暂时无法回答这个问题。')
    compact, has_amount = _amounts(compact, filters)
    compact, contract, code = _identifiers(compact, meta, filters)
    dated = _periods(compact, period, filters)
    if contract:
        if not dated and 'period_from' not in parent.get('filters', {}):
            filters.update(period_from=contract['period'], period_to=contract['period'])
        if not filters['period_from'] <= contract['period'] <= filters['period_to']:
            raise ValueError('该合同不在所选会计期内，请核对合同号或月份')
    compare = parent.get('compare', 'mom')
    annual = '累计' in compact or (not _MONTH.search(compact) and re.search(r'半年|今年|去年|全年|\d{4}年', compact))
    if dated and (filters['period_from'] != filters['period_to'] or annual):
        compare = 'yoy'
    if '同比' in compact or '去年同期' in compact:
        compare = 'yoy'
    elif '环比' in compact:
        compare = 'mom'
    rest, named = _entities(compact, meta, filters)
    _check_query(rest, text)
    income = bool(re.search('收入|销售额|营收', rest)) or (
        'report_item_l2' in named and filters['report_item_l2'].endswith('收入'))
    if (code and 'customer_name' in named) or (contract and 'contract_no' not in filters):
        raise ValueError('请单独指定客户名称、客户编码或合同号，避免筛选冲突')
    if 'customer_name' in named and meta.get('customer_labels'):
        # An unambiguous alias identifies the whole customer, including earlier names.
        codes = analytics.sales('agg', {'customer_name': filters['customer_name'], 'dims': 'customer_code',
                                        'revision': meta['revision']})['rows']
        if len(codes) != 1:
            raise ValueError('客户名称与编码不是一一对应，请使用客户编码查询')
        code = codes[0]['customer_code']
        filters.pop('customer_name')
        filters['customer_code'] = code
    group = next((v for k, v in _GROUPS.items() if k in rest), '')
    if not group and re.search(r'明细|逐笔|每一笔', rest):
        group = 'contract_no'
    if not (group or named or dated or contract or code or has_amount or income or re.search(
            '收入|增长|下滑|销售|金额|同比|环比|产出|业绩|变化|签约|减少|下降|占比|趋势|回落|风险|明细|贡献|降幅|拖累|增量|去年同期', rest)):
        raise ValueError('请输入经营问题，例如“北京代表处哪些产品收入同比增长？”')
    target = None
    if '占比' in text and contract and group in ('', 'contract_no'):
        group, target = 'contract_no', filters.pop('contract_no')
    elif '占比' in text and code and group in ('', 'customer_name'):
        group, target = 'customer_name', meta.get('customer_labels', {}).get(code)
        if not target:
            names = analytics.sales('agg', {'customer_code': [code], 'dims': ['customer_name'],
                                            'revision': meta['revision']})['rows']
            if len(names) != 1:
                raise ValueError('该客户编码有多个名称，请先核对客户档案')
            target = names[0]['customer_name']
        filters.pop('customer_code')
    elif '占比' in text and named and (not group or group in named):
        # A named numerator is a point of interest inside the peer group, not a filter on the denominator.
        group = group or named[-1]
        if group not in analytics.GROUPS:
            raise ValueError('该维度暂不支持占比，请尝试产品、客户或代表处')
        target = filters.pop(group)
        prior = parent.get('filters', {}).get(group)
        if isinstance(prior, list) and target in prior:
            filters[group] = prior
    if income:
        filters = analytics.revenue_scope(meta, filters)
    if not group:
        group = parent.get('group', 'product_name')
        if contract or has_amount:
            group = 'contract_no'
        elif code:
            group = 'customer_name'
    focus = 'share' if '占比' in text else ('fall' if re.search('减少|风险|下降|回落|下滑|拖累', text) else 'rise')
    subject = dict(type='sales', id=parent.get('id', 'ask.' + group), revision=meta['revision'], title=text, group=group, dim=group,
                   filters=filters, compare=compare, rule=f'{group}.{compare}.{focus}')
    if target:
        subject['share_target'] = target
    return subject


def follow(uid, body):
    text = body.get('text')
    if not isinstance(text, str) or len(text) > 300 or not text.strip():
        raise ValueError('请输入问题或分析偏好')
    parent = learning.lookup(uid, body['id'])['subject'] if body.get('id') else {}
    # Classify intent per clause. “先看客户明细” is a query, not a permanent preference.
    angle, pref_text, queries = None, '', []
    for clause in re.split(r'[，。；,;\n]|(?=再看|然后看)', text):
        clause = clause.strip()
        if not clause:
            continue
        if re.search(r'恢复默认|(?:恢复|重置|清除|取消).*(?:偏好|优先)|默认偏好', clause):
            angle = ''
        elif re.search('以后|更关注|偏好|下次|记住|更喜欢|每次|默认先看', clause):
            if re.search('风险|下降|下滑|回落|减少|隐患|负面|降幅', clause):
                angle = 'risk'
            elif re.search('增长|机会|新增|亮点|增量|提升', clause):
                angle = 'growth'
            else:
                raise ValueError('目前可设置“以后先看风险”“以后先看增长”或“恢复默认偏好”。')
        else:
            queries.append(clause)
            continue
        pref_text = clause
    result = {}
    if queries:
        query = '，'.join(queries)
        subject = _subject(query, parent)
        subject['from'] = '继续追问' if parent else '经营提问'
        d = drill({'subject': subject})
        result.update(subject=d['subject'], question=query, message='已按当前条件展开')
    if angle is not None:
        learning.set_preference(uid, angle, pref_text if angle else '')
        result['message'] = {'risk':'下次解读会先看风险。','growth':'下次解读会先看增长。','':'已恢复按反馈自动排序。'}[angle]
    if not result:
        raise ValueError('请输入问题或分析偏好')
    return result


def chat(body):
    text = str(body['messages'][-1]['content'])[:300]
    pages = {'销售总览':'overview', '经营总览':'overview', '多维分析':'analysis','明细查询':'detail',
             '客户洞察':'customer','反馈核验':'review','启动台':'index'}
    for name, page in pages.items():
        if name in text and re.search('打开|进入|切换|去看|回到', text):
            return dict(provider='rule', reply='正在打开'+name,
                        actions=[dict(type='navigate', page=page+'.html', label='打开'+name)])
    if '撤销' in text:
        return dict(provider='rule', reply='撤销上一步页面操作。', actions=[dict(type='undo',label='撤销')])
    context = body.get('context', {})
    parent = {k: v[0] if isinstance(v, list) and len(v) == 1 else v
              for k, v in context.get('filters', {}).items() if v}
    if context.get('page') == 'customer.html' and context.get('page_state', {}).get('code'):
        parent['customer_code'] = context['page_state']['code']
    try:
        subject = _subject(text, {'filters':parent, 'revision':context.get('revision')})
        d = analytics.drill(subject)
    except ValueError as exc:
        return dict(provider='rule',reply=str(exc))
    if '明细' in text or '只看' in text:
        params = dict(d['subject']['filters'])
        if params.get('contract_no'):
            return dict(provider='rule', reply='正在打开合同详情。', actions=[
                dict(type='navigate', page='contract.html', params={'no': params['contract_no']}, label='核对合同')])
        if '金额' in text:
            params.update(sort='amount_cny',dir='asc' if '从低到高' in text else 'desc')
        return dict(provider='rule', reply='已应用筛选，正在打开合同明细。', actions=[
            dict(type='navigate', page='detail.html', params=params, label='筛选合同明细')])
    a, b = analytics.answers(d)
    report = d['period']+' · '+d['scope']+'\n'+a['text']+'\n'+b['text']
    return dict(provider='rule',reply=re.sub(r'\[F\d+\]','', report),sources=[
        dict(url=d['detail_url'], label='核对合同明细',system='经营分析')] )
