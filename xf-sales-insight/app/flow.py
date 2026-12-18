"""Daily signals, on-device commentary and follow-ups sharing the exact drill scope."""
import re
import threading
from datetime import datetime, timedelta, timezone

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
    sm = analytics.summary()
    key = (datetime.now(_TZ).date().isoformat(), sm['revision'])
    with _lock:
        if _daily.get('key') != key:
            items = analytics.candidates()
            _daily.update(key=key, questions=items, ready=False, generated=0)
            threading.Thread(target=_prepare, args=(key, [dict(c) for c in items]), daemon=True).start()
        return sm, dict(_daily)


def home(uid, path):
    sm, day = warmup()
    ranked = learning.rank(uid, day['questions'])
    if path == 'questions':
        return {'questions': ranked, 'day': day['key'][0], 'ready': day['ready'],
                'model_count': day['generated'], 'personalized': any('近期' in c['why'] for c in ranked)}
    ideas = [dict(c, score=c['rank_score'], evidence=list(c['evidence'].items())) for c in ranked]
    return {'summary': sm, 'ideas': ideas, 'generated_at': day['key'][0]}


def drill(body):
    subject = body.get('subject')
    d = analytics.drill(subject)
    if subject.get('revision') and subject['revision'] != d['revision']:
        raise ValueError('数据已更新，请重新打开分析以核对最新金额。')
    d['subject']['revision'] = d['revision']
    return d


def explain(uid, body):
    d = drill(body)
    subject = d['subject']
    question = str(body.get('question') or subject['title'])[:300]
    pref = learning.preference(uid, subject)
    original = analytics.answers(d)
    answers, provider = local_ai.interpret(d, question, original, pref)
    if not offline.check(d['facts'], answers, '')[0]:
        answers, provider = original, '本地统计规则'
    first = pref['angle']
    if not first:
        first = 'risk' if re.search('风险|下[滑降]|减少|拖累|回落|降幅', question) else 'growth'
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


def _periods(text, latest, filters):
    """Change only explicitly mentioned periods. Never silently ignore a bad month."""
    if re.search(r'季度|[一二三四五六七八九十]+月|[Qq]\d|近\d+个月|下个月|下月|明年|月\d+日|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?!\d)', text):
        raise ValueError('请用会计月份或月份范围，例如 2026年10月至11月')
    # "10至11月" and "10月到11月" follow the same path.
    text = re.sub(r'(?<!\d)(\d{1,2})(至|到|~|～)(?=\d{1,2}月)', r'\1月\2', text)
    year = filters['period_to'][:4]
    if '今年' in text:
        year = latest[:4]
    if '去年' in text.replace('去年同期', ''):
        year = str(int(latest[:4]) - 1)
    dates = list(_MONTH.finditer(text))
    if dates:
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
        start = end = analytics._shift(filters['period_to'], -1)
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
    explicit = {}
    for word, key, value in sorted(values, key=lambda x: -len(x[0])):
        if not word or word not in text:
            continue
        if key in explicit:
            raise ValueError('同一维度请一次指定一个筛选值，或选择全部查看对比')
        explicit[key] = value
        text = text.replace(word, ' ')
    # Reject unrecognized office names rather than reporting the prior office's amount.
    if 'rep_office' in explicit and any(
        office.endswith('代表处') and re.search(re.escape(office[:-3]) + r'(和|或|与|、|及)', text)
        for office in meta['options'].get('rep_office', [])
    ):
        raise ValueError('同一维度请一次指定一个筛选值，或选择全部查看对比')
    generic = r'(各[个家地]?|按|哪[些个]?|那[些个]|什么|所有|其[他它]|全部|每个|不同|看|查|对比|比较|的|到|个|分|一下|[年月，。、,；;])$'
    for m in re.finditer(r'代表处', text):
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
    return text, bool(explicit)


def _subject(text, parent):
    meta = analytics.sales('meta', {})
    period = meta['periods'][-1]
    filters = dict(parent.get('filters', {}))
    filters.setdefault('period_from', period)
    filters.setdefault('period_to', period)
    compact = re.sub(r'\s+', '', text)
    if re.search('利润|成本|库存|明天|预测|毛利|人效|工资|招聘|天气|销量|采购量|合同数量|市占率', compact):
        raise ValueError('当前数据只覆盖销售报告金额和合同，暂时无法回答这个问题。')
    dated = _periods(compact, period, filters)
    compare = parent.get('compare', 'mom')
    if dated and filters['period_from'] != filters['period_to']:
        compare = 'yoy'
    if '同比' in compact or '去年同期' in compact:
        compare = 'yoy'
    elif '环比' in compact:
        compare = 'mom'
    rest, named = _entities(compact, meta, filters)
    group = next((v for k, v in _GROUPS.items() if k in rest), '')
    if not group and re.search(r'明细|逐笔|每一笔', rest):
        group = 'contract_no'
    if not (group or named or dated or re.search(
            '收入|增长|下滑|销售|金额|同比|环比|产出|业绩|变化|签约|减少|下降|占比|趋势|回落|风险|明细|贡献|降幅|拖累|增量|去年同期', rest)):
        raise ValueError('请输入经营问题，例如“北京代表处哪些产品收入同比增长？”')
    group = group or parent.get('group', 'product_name')
    focus = 'share' if '占比' in text else ('fall' if re.search('减少|风险|下降|回落|下滑|拖累', text) else 'rise')
    return dict(type='sales', id=parent.get('id', 'ask.' + group), title=text, group=group, dim=group,
                filters=filters, compare=compare, rule=f'{group}.{compare}.{focus}')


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
    pages = {'经营总览':'overview', '多维分析':'analysis','明细查询':'detail',
             '客户洞察':'customer','反馈核验':'review','启动台':'index'}
    for name, page in pages.items():
        if name in text and re.search('打开|进入|切换|去看|回到', text):
            return dict(provider='rule', reply='正在打开'+name,
                        actions=[dict(type='navigate', page=page+'.html', label='打开'+name)])
    if '撤销' in text:
        return dict(provider='rule', reply='撤销上一步页面操作。', actions=[dict(type='undo',label='撤销')])
    parent = {k: v[0] if isinstance(v, list) and v else v for k, v in body.get('context', {}).get('filters', {}).items() if v}
    try:
        subject = _subject(text, {'filters':parent} if parent else {})
        d = analytics.drill(subject)
    except ValueError as exc:
        return dict(provider='rule',reply=str(exc))
    if '明细' in text or '只看' in text:
        params = dict(subject['filters'])
        if '金额' in text:
            params.update(sort='amount_cny',dir='asc' if '从低到高' in text else 'desc')
        return dict(provider='rule', reply='已应用筛选，正在打开合同明细。', actions=[
            dict(type='navigate', page='detail.html', params=params, label='筛选合同明细')])
    a, b = analytics.answers(d)
    report = d['period']+' · '+d['scope']+'\n'+a['text']+'\n'+b['text']
    return dict(provider='rule',reply=re.sub(r'\[F\d+\]','', report),sources=[
        dict(url=d['detail_url'], label='核对合同明细',system='经营分析')] )
