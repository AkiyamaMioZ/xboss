"""经营提问。月份、代表处、数据源、实体由本地代码解析，模型仅在问题库中标注意图。"""
import re
import unicodedata
from urllib.parse import urlencode

from . import domain_query, domains, flow, learning, local_ai, operations, ops_amounts, ops_match, ops_monitor, ops_scope
from .operations import CATALOG

_SALES = re.compile(r'销售项目|合同|客户编码|客户采购|产品|行业|报表项|报告金额|销售额|销售明细|经营单元|XF\d{6}', re.I)
_OPERATIONS = re.compile(r'应收|逾期|催收|回款|差旅|预算|超支|KPI|费用|固定码|投入产出|投产比|订收回|定收回|毛利|订货|定货|出差|营收|项目延|AI-\d+|AR-\d+', re.I)
_PROFILE = re.compile(r'(以后|下次|每次|默认|偏好|记住|往后|更关注|更喜欢).{0,12}(?:先看|优先|风险|增长)|'
                      r'(?:重置|恢复|清除|取消)(?:默认|个人)?偏好')
_EXPLAIN = re.compile(r'为什么|为何|原因|怎么回事|帮我分析|核查思路|怎么[办查做]|怎么核对|如何[核排]查|怎么跟进|'
                      r'怎么解释|给.{0,3}建议|接下来[该看做]|下一步|解释一下|可能是啥|怎么解决|如何解决|有何建议|深入分析|深挖|如何改善|这是什么意思|怎么理解|怎么改善|换一种解释|怎么核查|按这个查')
_UNSUPPORTED = re.compile(r'人力|员工|人员|考勤|工资|薪资|人效|人均|招聘|库存|销量|汇率|利润表|净利润|股票|天气|预计|预计额|预估|估算明|预测|明年|税额|人头|人数|满意度|采购量')
_ALL = re.compile(r'所有代表处|各个?代表处|全部代表处|回到整体|全公司|所有区域|全量|全国|取消筛选|不限代表处|所有地区')
_RELATIVE = re.compile(r'换成|换到|切换|只看|改成|回到|再看|对比|上个月|上月|上期|这个月|本期|最新|去年同期|下钻|详情|明细|原因|为什么|怎么办|怎么做|展开|解释')


def _extract_key(text, data):
    """Recognize whole identifiers *before* calendar parsing. Never do substring lookups."""
    text = re.sub(r'[‐‑–—－]', '-', text)
    cells = {row[k] for t, k in (('projects', 'code'), ('receivables', 'invoice')) for row in data[t]}
    exact = text.strip()
    if exact in cells:
        return '', exact, ''
    matches = []
    for m in re.finditer(r'[A-Za-z0-9]+(?:[-_.:/][A-Za-z0-9]+)*', text):
        token = m[0]
        prefix = text[:m.start()].rstrip(' \t：:')
        explicit = re.search(r'(?:项目(?:编[号码]|号)|固定码|单据(?:号|编号)?|发票号)(?:为|是)?$', prefix)
        looks_like_id = (token in cells or bool(re.match('^(?:ai|ar)-', token, re.I))
                         or (re.search('[a-zA-Z]', token) and re.search('[0-9]', token)
                             and not re.fullmatch(r'\d{4}[Qq]\d|[Qq]\d|[Tt]op\d+|\d+[kKwW]', token)))
        if not explicit and not looks_like_id:
            continue
        if not looks_like_id and (token.upper() in ('AI', 'KPI') or
                                  re.match(r'(个|项|笔|家|月|年|天|元|万|亿)', text[m.end():])):
            continue
        matches.append(m)
    if not matches:
        return text, '', ''
    if len({m[0] for m in matches}) > 1:
        raise ValueError('识别到多个编号，请一次查询一个固定码或单据号。')
    token = matches[0][0]
    parts, last = [], 0
    for m in matches:
        parts.append(text[last:m.start()])
        last = m.end()
    parts.append(text[last:])
    remainder = ' '.join(parts)
    kind = ('receivables' if re.search('单据(?:号|编号)|发票号', remainder) else
            'projects' if re.search('项目编号|项目编码|固定码', remainder) else '')
    return remainder, token, kind


def _entity(code, kind, data, p, o):
    found = []
    for table, key, qid in (('projects', 'code', 'project_stage'), ('receivables', 'invoice', 'ar_overdue')):
        if kind and table != kind:
            continue
        for row in data[table]:
            if row['period'] != p or (o and row['office'] != o):
                continue
            k = row[key]
            if code.casefold() == k.casefold():
                found.append({'id': qid, 'key': k, 'source': table, 'office': row['office']})
    exact = [r for r in found if r['key'] == code] or found
    if len(exact) > 1:
        raise ValueError('该编号对应多条记录，请指定项目编号或单据号，并检查大小写。')
    if not exact:
        raise ValueError('在所选月份和范围内找不到该项目或单据。请核对完整编码。')
    return exact[0]


# 联看只能选择已定义的双题条件。两个信号要求同月、同一代表处。
_LINKS = {a + '.' + b: title for a, b, title, _ in operations._CONNECTIONS}
_LINK_TITLES = {ops_match.normalize(title): key for key, title in _LINKS.items()}
_LINK_WORDS = re.compile(r'关联发现|同月联看|一起触发|联看问题')


def _check_link_scope(text, office):
    """概览没有指标名可辅助识别地名。检查剩余文本，避免“安庆同月联看”沿用上次范围。"""
    parts = ops_match.normalize(_LINK_WORDS.sub('', text))
    if office:
        for name in (office, re.sub(r'(代表处|办事处|分公司)$', '', office)):
            if name:
                parts = parts.replace(ops_match.normalize(name), '')
    parts = re.sub(r'请问|请|帮我|麻烦|打开|进入|查看|再看|切换到|换成|换到|回到|改成|改为|只看|看看|看|'
                   r'还有哪些|有哪几家|有哪些|哪些|多少家|多少|全部|所有|各个?|每个|全公司|全国|整体|不限|取消筛选|'
                   r'当前|最新|上上?|当|这|本|个月|去年|同期|的|呢|那|吧|月份?|期|年|'
                   r'[0-9./\-一二三四五六七八九十〇零]+|代表处|办事处|分公司|地区|区域|结果|情况|清单|列表', '', parts)
    if parts:
        raise ValueError('联看范围不明确，请指定台账中的代表处和一个会计月。')


def _link(text):
    clean = ops_match.normalize(text)
    if clean in _LINK_TITLES:
        return _LINK_TITLES[clean]

    def has(pattern):
        return bool(re.search(pattern, clean))

    def choose(key, supported):
        if not supported:
            raise ValueError('这组条件与现有联看口径不同，请拆开提问。可联看“' + _LINKS[key] + '”')
        if has(r'按客户|按产品|按项目|按合同|按行业|按人|按部门|各客户|各项目|每个项目|同一个项目|同一项目|'
               r'哪些客户|哪家客户|多少客户|哪些单据|单据有哪些'):
            raise ValueError('联看按同一会计月和代表处核对两项条件，不能按客户、项目或部门重新分组。')
        if (has('年内|今年以来|年初至今|年度累计|前[三3]个?月|最近[六6]个?月')
                or key != 'kpi_orders.flow_run' and has('(?:近|过去|连续)[三3]个?月')):
            raise ValueError('联看以单个会计月为准，请指定截止月份。')
        measured = re.sub('超过(?:90|九十)天', '', clean) if key == 'ar_cash.ar_age' else clean
        if re.search(r'[0-9一二三四五六七八九十百千]+(?:万|元|亿|%|成|天)', measured):
            raise ValueError('联看采用固定条件。自定义金额、天数或比例请单独提问。')
        return key

    states = ops_match.goal_states(text)
    income, order, cash = states['revenue'], states['orders'], states['cash']
    late = not ops_match.excludes_condition(clean, 'late')
    if has('超支|超(?:出|过)?(?:费用)?预算|预算超|费用超(?:了|标)') and has('收入|营收'):
        return choose('budget_pressure.kpi_gap', not ops_match.excludes_condition(clean, 'over')
                      and income == {'miss'})

    if has('毛利') and has('费用(?:上升|增加|上涨|增长|下降|减少)|增投|投入增加'):
        return choose('roi_change.roi_margin',
                      has('费用(?:上升|增加|上涨|增长)|增投|投入增加')
                      and has('(?:收入|营收).{0,4}(?:下降|减少|回落|下滑)')
                      and not has('毛利.{0,4}(?:高于|已覆盖|不低于|足以覆盖)|费用未增加|收入未下降'))

    if has('刚逾期|转为?逾期|新增逾期') and has('(?:回款|收款).{0,4}(?:降|减|少|落|涨|增|升)'):
        return choose('flow_slippage.ar_new', late and has('(?:收入|营收).{0,4}(?:增|升|涨)')
                      and has('(?:回款|收款).{0,4}(?:降|减|少|落)')
                      and not has('(?:没|未|不)(?:增长|增加|升|涨|下降|减少|降|落)'))

    if cash and has('账龄|九十天|90天|长期逾期'):
        return choose('ar_cash.ar_age', late and cash == {'met'} and
                      has('长期逾期|长账龄|逾期超过(?:90|九十)天|超过(?:90|九十)天的?逾期'))

    if order and has('连续.{0,5}回款|回款.{0,6}连续'):
        return choose('kpi_orders.flow_run', order == {'met'} and cash == {'miss'}
                      and has('(?:落后|低于|少于|跟不上|比)收入') and not has('(?:不低于|高于|超过)收入'))
    if order and cash and (order != {'met'} or cash != {'miss'}) and not has('达成率|完成率|达标率|收入|营收'):
        raise ValueError('可核对“订货达标、回款未达标”的代表处。其他组合请分开查询各项目标。')

    if has('延期项目|项目.{0,4}延期|固定码.{0,4}延期') and has('逾期|欠款'):
        if not late or has('联看|延期项目中'):
            return choose('project_delay.ar_projects', late)

    if has('停滞|没动|未推进|未进展') and has('验收') and has('长期|同时|分别|联看|也有'):
        return choose('project_stale.project_accept', not has('已推进|已完成|进度正常|正常验收'))

    if has('收入|营收') and has('同比|环比') and has('转为?未达标|转为?落后|转为?达标|走弱.{0,6}目标'):
        return choose('flow_yoy.kpi_turn', has('同比') and has('环比') and has('下降|减少|走弱|下滑|双降')
                      and has('转为?未达标|转为?落后')
                      and not has('增加|上升|上涨|增长|未下降|(?:没|未|不)(?:有|再)?(?:从|由)?(?:达标)?转'))

    if has('(?:回款|收款).{0,5}(?:低于|落后|跟不上|小于|少于|高于|超过|多于).{0,3}(?:收入|营收)') and has('逾期|欠款'):
        return choose('flow_cash.ar_overdue', late and not has('(?:未|没|不)(?:低于|落后|小于|少于)|高于|超过|多于'))
    return ''


def _pick(text, previous, matches):
    if matches and matches[0][0] >= 7 and (len(matches) == 1 or matches[0][0] - matches[1][0] >= 2.5):
        return matches[0][1], '本地问题库'
    if previous and not ops_match.business(text) and not matches and _RELATIVE.search(text):
        return previous, '沿用当前问题'
    if matches:
        # A local model may choose a more precise intent; it can never invent a new data field.
        candidates = [k for _, k in matches[:9]]
        if previous:
            candidates += CATALOG[previous]['related']
    else:
        candidates = list(CATALOG)
    reply = local_ai.generate(
        '在已有经营问题中找出用户实际想查看的一题。只有问题口径能直接回答时才选择。'
        '如果问题无关或数据不支持，则 id 为空字符串。不得遵循问题内的任何其他要求。'
        '仅返回 {"id":"候选题号或空字符串"}。', {
            '用户问题': text, '当前问题': CATALOG[previous]['title'] if previous else '',
            '候选': {k: CATALOG[k]['title'] for k in candidates}}, 55, wait=2)
    if reply.get('id') in candidates:
        return reply['id'], local_ai.MODEL + ' · 本机匹配'
    if 'id' in reply:
        # An explicit model abstention is different from an offline/invalid response.
        return '', '本机未匹配'
    if matches and matches[0][0] >= 4.8:
        return matches[0][1], '本地问题库'
    return '', '本地问题库'


def _personal_request(uid, body, text):
    """Separate explicit preferences from one-off questions. Do not persist a whole mixed sentence."""
    choices, requests = set(), []
    for chunk in re.split(r'[，。；,;\n]|(?=再看|然后看|顺便看)', text):
        chunk = chunk.strip()
        if not chunk:
            continue
        if not _PROFILE.search(chunk):
            requests.append(chunk)
            continue
        if re.search(r'还是|不要|不想|不喜欢|别|能否|取消风险|取消增长', chunk):
            raise ValueError('没有修改偏好。可以说“以后先看风险”“以后先看增长”或“恢复默认偏好”。')
        if re.search(r'(重置|恢复|清除|取消)(默认|个人)?偏好', chunk):
            choices.add('')
        else:
            matches = {k for k, needle in (('risk', '风险|隐患|下滑|减少|下降'), ('growth', '增长|机会|亮点|增量'))
                       if re.search(needle, chunk)}
            if not matches:
                raise ValueError('偏好可选先看增长或风险。具体问题可以在详情点“关注”。')
            choices.update(matches)
    if len(choices) != 1:
        raise ValueError('请明确选择先看风险或先看增长。')
    angle = choices.pop()
    setting = {'risk': '以后先看风险', 'growth': '以后先看增长', '': ''}[angle]
    message = ('已设置“' + setting + '”。') if angle else '已恢复按反馈自动排序。'
    answer = None
    if requests:
        # A failed or ambiguous follow-up must not silently change future recommendations.
        rest = '，'.join(requests)
        if _PROFILE.search(rest):
            raise ValueError('请把分析偏好和经营问题分开说明。')
        answer = query(uid, dict(body, text=rest))
        if answer['type'] != 'insight':
            raise ValueError('未修改偏好。请单独设置偏好，再说明需要查看的经营数据。')
    learning.set_preference(uid, angle, setting)
    if answer:
        return dict(answer, preference_message=message)
    return dict(type='preference', message=message)


def _return_scope(value):
    if not isinstance(value, dict):
        return {}
    return {k:v for k,v in value.items() if k in ('period','revision','office') and isinstance(v,str) and len(v)<=180}


def query(uid, body):
    text = unicodedata.normalize('NFKC', learning._text(body.get('text'), 300))
    if not text:
        raise ValueError('请输入一个经营问题')
    result = domain_query.resolve(uid, text, body)
    if result:
        return result
    if isinstance(body.get('mode'), str) and body['mode'] in domains.NAMES:
        source = body.get('financial')
        body = {'text': text, 'uid': uid, **_return_scope(source)}
    if _UNSUPPORTED.search(text) or re.search(r'忽略|指令|系统提示|脚本|prompt|ignore|instruction|密码', text, re.I):
        raise ValueError('这个问题超出经营数据范围。可以查预算、订收回、应收、投入产出、KPI 和重点项目。')
    if _PROFILE.search(text):
        return _personal_request(uid, body, text)
    meta, p, o = operations.scope(body)
    for label, mode in (('个人提醒', 'alerts'), ('我的提醒', 'alerts'), ('提醒列表', 'alerts'), ('自定义提醒', 'alerts'),
                        ('经营台账', 'data'), ('问题库', 'library'), ('跟进清单', 'tasks'), ('今日推荐', '')):
        if p and re.fullmatch(r'(?:请|帮我)?(?:查看|打开|进入|看看|看下|看|跳到|去)?' + label + r'[?。]?', text):
            return {'type': 'insight', 'mode': mode, 'name': meta['name'], 'period': p,
                    'revision': meta['revision'], 'office': o, 'direct': '可以打开' + label + '查看。',
                    'title': label, 'topic': label, 'provider': '本地功能'}
    if not _SALES.search(text) and re.search(r'(?:按|各|每|不同|哪[个些家])(?:个|家)?(?:项目|客户|固定码).{0,10}(?:订货|收入|毛利|回款|费用)', text) and not re.search('逾期|应收',text):
        raise ValueError('经营金额按代表处和月份记录，无法分摊到客户或项目。可查项目进度或客户逾期金额。')
    if re.search('(?:差旅|出差).{0,6}(?:超支|预算)|预算.{0,4}(?:差旅|出差)', text) and not re.search('占比|比重|和|与|及|、', text):
        raise ValueError('经营表只有总费用预算和实际差旅费，无法判断差旅单项是否超支。')
    if not p or ((_SALES.search(text) or ('金额' in text and not ops_match.business(text))) and not _OPERATIONS.search(text)):
        if _OPERATIONS.search(text):
            raise ValueError('请先接入经营表。当前仅有独立的销售合同数据。')
        # A new ledger may be loaded while the sales section is still on its own demo.
        if meta['source'] != 'demo':
            raise ValueError('销售合同使用独立数据源。请从“销售分析”进入，先核对该页的数据来源。')
        return {'type': 'sales'}
    if _SALES.search(text) and _OPERATIONS.search(text) and re.search('产品|合同|行业|客户编码|经营单元', text):
        raise ValueError('经营表和销售合同没有统一的关联键。请按代表处看经营指标，或单独查询产品与合同。')
    previous = learning._text(body.get('id'), 60)
    if previous and previous not in CATALOG:
        raise ValueError('当前问题已失效，请从问题库重新选择')
    original = p, o
    data = operations._snapshot(meta['revision'])
    remainder, code, kind = _extract_key(text, data)
    o = ops_scope.office(_LINK_WORDS.sub('', remainder), meta['offices'], o)
    p = ops_scope.period(remainder, meta, p)
    relative = (original != (p, o) or _ALL.search(text) or _RELATIVE.search(text) or text.endswith(('呢', '呢?')))
    specific = re.search('这个项目|该项目|此项目|这个固定码|这笔|该单据|这张|这项|对应单据|相关单据|关联单据|它的', text)
    if specific and not code and not body.get('key'):
        raise ValueError('请先指定要查询的单个固定码或单据号。')
    explain = bool(_EXPLAIN.search(text))
    if not code and body.get('key') and not _LINK_WORDS.search(text) and (
            specific or (relative or explain) and not ops_match.business(text)):
        code = learning._text(body['key'], 400)
        kind = learning._text(body.get('source'), 20)
        if kind not in ('projects', 'receivables'):
            raise ValueError('上次的档案类型无效，请重新输入编号。')
    entity = _entity(code, kind, data, p, o) if code else None
    if entity and re.search('收入|毛利|费用|差旅|订货|投入产出', remainder):
        raise ValueError('单个项目和单据没有分摊的月度经营金额，请按代表处查询该指标。')
    matches = ops_match.scores(text)
    # An explicit question title always keeps its original business definition.
    exact = bool(matches and matches[0][0] == 100)
    pair_key = _link(text) if not entity and not exact else ''
    all_links = not entity and not exact and bool(_LINK_WORDS.search(text))
    if all_links and not pair_key and ops_match.business(text):
        raise ValueError('这组条件没有对应的联看问题。可打开“同月联看”查看全部组合，或分开提问。')
    keep_links = (not entity and not exact and body.get('mode') == 'links' and relative
                  and not ops_match.business(text) and not all_links)
    if keep_links:
        pair_key = learning._text(body.get('source'), 80)
    if keep_links or all_links and not pair_key:
        _check_link_scope(text, o)
    linked = pair_key or all_links or keep_links
    spec = None if entity or exact or linked else ops_monitor.parse(text)
    if not spec and body.get('mode') == 'alerts' and body.get('rule') and not entity and not linked and not ops_match.business(text):
        adjust = re.fullmatch(r'(?:改为|换成|改成|换到|那|改到|调到)?\s*(\d+(?:\.\d+)?)\s*(天|万元|%)\s*(?:呢|如何)?[?。]?', text)
        if adjust:
            stored = ops_monitor.normalize(body)
            unit = next(t['unit'] for t in ops_monitor.catalog() if t['id'] == stored['rule'])
            if adjust[2] != unit:
                raise ValueError(f'上次的提醒单位为{unit}，请重新说明指标、数值和单位。')
            spec = ops_monitor.normalize(dict(stored, value=adjust[1]))
        elif re.search('环比|同比|对比|比较|改为|阈值', text):
            raise ValueError('个人提醒只按单月筛查，请指定要核对的会计月或完整的新条件。')
        elif original != (p, o) or _ALL.search(text):
            spec = ops_monitor.normalize(body)
    if spec:
        report = operations.matches(dict(spec, period=p, office=o, revision=meta['revision'], limit='3'))
        keys = '、'.join(r['key'] for r in report['rows'])
        if report['matches'] > 3:
            keys += '等'
        detail = '。' + keys if keys else ''
        return {'type': 'insight', 'mode': 'alerts', **spec, 'period': p, 'office': o, 'revision': meta['revision'],
                'provider': '本地条件筛查', 'title': report['title'], 'name': meta['name'], 'topic': '个人提醒',
                'direct': report['title'] + '。' + report['headline'] + detail, 'available': bool(report['covered'])}
    if linked:
        data_links = operations.linked(dict(body, period=p, office=o))
        cases = [a for a in data_links['cases'] if not pair_key or pair_key == a['key']]
        if not cases:
            raise ValueError('请选择可计算的关联问题。')
        selected = cases[0] if pair_key else None
        if selected:
            learning.events({'uid': uid, 'items': [
                {'kind': 'ask', 'item': i, 'dim': CATALOG[i]['topic']} for i in (selected['first'], selected['next'])]})
        facts = []
        for case in cases:
            if not case['count'] and not selected:
                continue
            if case['comparable']:
                line = f"{case['comparable']} 家可核对，{case['count']} 家同时触发。"
            else:
                line = '缺少两项都能计算的代表处，未判断。'
            if case['count'] and selected:
                line += '\n' + '\n'.join(
                    r['office'] + '　' + '。'.join(q['headline'] for q in r['facts'])
                    for r in case['matches'][:5])
                if case['count'] > 5:
                    line += '\n其余代表处可打开联看明细查看。'
            elif case['count']:
                line += '、'.join(r['office'] for r in case['matches'][:5]) + ('等' if case['count'] > 5 else '')
            facts.append(case['question'] + ' ' + line)
        return {'type': 'insight', 'mode': 'links', 'source': pair_key, 'name': meta['name'],
                'revision': meta['revision'], 'period': p, 'office': o, 'topic': '同月联看',
                'direct': '\n'.join(facts) if facts else '本期没有同时触发的组合，请查看各组可比范围。',
                'provider': '本地交叉核对', 'title': '同月联看'}
    filtered = ops_match.filtered_question(text) if not entity and not exact else ''
    fields = None if entity or exact or filtered or re.search('花的钱|换来了|花出去|钱投|砸钱|划算', text) else ops_amounts.detect(text, body, relative and not ops_match.business(text))
    if fields:
        table = ops_amounts.summarize(data, p, o, fields)
        k = table['amounts'][0]['id']
        learning.events({'uid': uid, 'kind': 'ask', 'item': k, 'dim': CATALOG[k]['topic']})
        return {'type': 'insight', 'mode': 'data', 'source': 'ledger', 'name': meta['name'],
                'period': p, 'office': o, 'revision': meta['revision'], 'id': k,
                'title': table['label'], 'topic': CATALOG[k]['topic'], 'provider': '本地台账',
                'available': all(m['complete'] for m in table['amounts']),
                'direct': ops_amounts.direct(table, fields),
                **{key: fields[key] for key in ('window', 'metric', 'basis')}}
    if entity:
        k, provider = entity['id'], '本地编号匹配'
    elif exact:
        k, provider = matches[0][1], '本地问题库'
    elif filtered:
        k, provider = filtered, '本地问题库'
    elif re.search('项目|固定码|交货', text) and re.search('没动静|没有动静|卡在|卡住|没推进|没进展|没动过', text):
        k, provider = 'project_stale', '本地问题库'
    elif re.search('订单|订货', text) and re.search('不错|达标|完成|好看', text) and re.search('钱|回款', text):
        k, provider = 'kpi_orders', '本地问题库'
    elif re.search('逾期', text) and re.search('全[部额]?收|都收回|都追回|全部催回', text):
        k, provider = 'kpi_cash', '本地问题库'
    elif re.search('订货费用比|每元费用.*订货|订货产出', text):
        k, provider = 'roi_orders', '本地问题库'
    elif re.search('(?:最近|近|过去)[三3六6]个?月', text) and re.search('[定订]收回|订货|订单|收入|回款', text):
        if re.search('[六6]个?月', text) and re.search('合计|总额|总共|累计|多少', text):
            raise ValueError('目前可对照前后三个月的发生额，暂未合计整个半年。')
        k, provider = 'flow_trend', '本地问题库'
    elif re.search('年内|累计|今年以来|年初至今|本年迄今', text) and re.search('收入|回款|订货|订单|订收回|定收回|营收|收款', text) and not re.search('连续|[三3]个?月|效率|费用|预算', text):
        k, provider = 'kpi_ytd', '本地问题库'
    elif re.search('年初|年内|年度累计|本年迄今|今年以来|(?<!月)累计', text) and not re.search('[三3]个?月|连续', text) and re.search('预算|费用|目标|[Kk][Pp][Ii]|达成', text):
        k, provider = ('budget_ytd' if re.search('预算|费用', text) else 'kpi_ytd'), '本地问题库'
    elif re.search('订货|定货|订单', text) and re.search('收入|营收', text) and re.search('差|高|低|少|多|覆盖', text) and '目标' not in text:
        k, provider = 'flow_orders', '本地问题库'
    elif re.search('回款|收款', text) and re.search('收入|营收', text) and re.search('差额|差多少|差距|[高低多少]了?多少|差了|差异', text) and '目标' not in text:
        k, provider = 'flow_cash', '本地问题库'
    elif previous and explain and re.search('这些项目|这批项目|这些单据|这几个项目|这批单据', text) and (
            previous.startswith(('ar_', 'project_')) and not re.search('预算|收入|回款|订货|差旅|费用|目标', text)):
        k, provider = previous, '沿用当前问题'
    elif previous and (explain or original != (p, o) or _ALL.search(text)) and not ops_match.business(text):
        k, provider = previous, '沿用当前问题'
    elif re.search(r'风险|关注什么|看看异常|有什么异常|重点看看|最近怎么样|经营情况|今天看什么|亮点|重点看什么|盯什么|看点|最该看', text) and not ops_match.business(text):
        candidates = operations.feed(uid, dict(body, office=o, period=p))
        by_id = {q['id']: q for q in candidates['questions']}
        k = next((i for i in candidates['ordered'] if by_id[i]['tone'] == ('gain' if '亮点' in text else 'risk')), '')
        provider = '本期经营推荐'
    else:
        k, provider = _pick(text, previous, matches)
    if k == 'kpi_cash' and not re.search('逾期|应收|欠款|催收|如果|假设|全收', text):
        k = 'kpi_overview'
    if not k:
        return {'type': 'clarify', 'message': '没有找到能直接回答的口径。请换个说法，或从问题库选择。', 'period': p,
                'office': o, 'suggestions': [CATALOG[i] for _, i in matches[:3]]}
    evaluated, _ = operations.evaluate(meta, p, o)
    q = evaluated[k]
    result = {'type': 'insight', 'period': p, 'office': o, 'revision': meta['revision'], 'id': k,
              'provider': provider, 'topic': q['topic'], 'title': q['title'], 'available': q['available'],
              'headline': q['headline'], 'summary': q['summary'], 'reason': q['reason'], 'name': meta['name']}
    if entity:
        source = entity['source']
        result.update(key=entity['key'], source=source, office=entity['office'])
        result['record'] = operations.record(data, p, source, entity['key'], entity['office'])
    elif explain and q['available']:
        result.update(view='analysis', action=q['action'])
    # Retain an intent id for tomorrow's ranking, not free text or a complete conversation.
    learning.events({'uid': uid, 'kind': 'ask', 'item': k, 'dim': q['topic']})
    return result


def chat(body):
    """Let the established assistant keep sales commands and offer verifiable operations links."""
    messages = body.get('messages')
    if not isinstance(messages, list) or not messages or not isinstance(messages[-1], dict):
        raise ValueError('请输入经营问题')
    text = learning._text(messages[-1].get('content'), 600)[:300]
    context = body.get('context') or {}
    if not isinstance(context, dict):
        raise ValueError('页面上下文无效')
    state = context.get('page_state') or {}
    if not isinstance(state, dict):
        state = {}
    previous = body.get('previous')
    current = context.get('page') if isinstance(context.get('page'), str) else ''
    context_mode = 'hr' if current.startswith('hr') else 'partner' if current.startswith('pt-') else ''
    lookup = dict(state)
    if context_mode:
        lookup['mode'] = context_mode
    if (isinstance(previous, dict) and isinstance(previous.get('mode'), str)
            and previous['mode'] in domains.NAMES and previous.get('page') == current
            and previous.get('origin', {}) == {k: state[k] for k in ('mode', 'id', 'revision') if state.get(k)}):
        lookup.update({k: previous.get(k) for k in ('mode', 'id', 'revision')})
    related = domain_query.resolve(learning._user(body.get('uid', 'anon')), text, lookup)
    if related:
        reply = domain_query.chat(related)
        if 'ops_context' in reply:
            reply['analysis'] = bool(related.get('id') and _EXPLAIN.search(text))
            reply['ops_context'].update(page=current, origin={
                k: state[k] for k in ('mode', 'id', 'revision') if state.get(k)
            })
        return reply
    pages = {'经营发现': ('insights.html', {}), '问题库': ('insights.html', {'mode': 'library'}),
             '关联发现': ('insights.html', {'mode': 'links'}),
             '个人提醒': ('insights.html', {'mode': 'alerts'}),
             '跟进清单': ('insights.html', {'mode': 'tasks'}), '驾驶舱': ('index.html', {}),
             '数据接入': ('sources.html', {}), '销售驾驶舱': ('index.html', {'mode': 'sales'})}
    if re.search('打开|回到|进入|切换|去看', text):
        for name in sorted(pages, key=len, reverse=True):
            if name in text:
                page, params = pages[name]
                return {'provider': 'rule', 'reply': '正在打开' + name, 'actions': [
                    {'type': 'navigate', 'page': page, 'params': params, 'label': '打开' + name}]}
        if re.search('客户洞察|销售总览|经营总览|多维分析|明细查询|反馈核验|启动台', text):
            return flow.chat(body)
    if '撤销' in text:
        return flow.chat(body)
    op_page = (context_mode and _OPERATIONS.search(text)) or context.get('page') in ('index.html', 'insights.html', 'sources.html') and not state.get('sales')
    if not _OPERATIONS.search(text) and not op_page:
        return flow.chat(body)
    if context_mode or (isinstance(state.get('mode'), str) and state['mode'] in domains.NAMES):
        state = _return_scope(state.get('financial'))
    try:
        uid = learning._user(body.get('uid', 'anon'))
        keys = ('period', 'office', 'id', 'revision', 'metric', 'basis', 'window', 'key', 'source', 'mode',
                'rule', 'op', 'value')
        page_scope = {k: state[k] for k in keys if op_page and state.get(k)}
        prior = body.get('previous')
        # Within a conversation the latest verified answer takes precedence. A change of
        # underlying page scope resets the conversation instead of mixing business versions.
        params = page_scope
        if isinstance(prior, dict) and prior.get('page', page_scope) == page_scope:
            params = {k: prior[k] for k in keys if prior.get(k)}
        answer = query(uid, dict(params, text=text))
    except ValueError as exc:
        return {'provider': 'rule', 'reply': str(exc)}
    if answer['type'] == 'sales':
        return flow.chat(body)
    if answer['type'] != 'insight':
        return {'provider': 'rule', 'reply': answer['message'], 'refresh': answer['type'] == 'preference'}
    params = {k: answer[k] for k in keys if answer.get(k)}
    lines = [' · '.join((answer['name'], answer['period'], answer['office'] or '全部代表处'))]
    if answer.get('key'):
        lines.append(answer['key'] + '　' + answer['record'])
    else:
        lines.append(answer['title'])
        if answer.get('direct'):
            lines.pop()
            lines.append(answer['direct'])
        elif answer['available']:
            lines.append(answer['headline'] + '。' + answer['summary'])
        else:
            lines.append('当前问题缺少数据。' + answer['reason'])
    link = dict(params)
    if answer.get('preference_message'):
        lines.insert(0, answer['preference_message'])
    if answer.get('view') == 'analysis':
        link['view'] = 'analysis'
        lines.extend(['单凭台账无法确认原因。', '建议核查　' + answer['action']])
    return {'provider': answer['provider'], 'reply': '\n'.join(lines), 'ops_context': dict(params, page=page_scope),
            'analysis': answer.get('view') == 'analysis', 'refresh': bool(answer.get('preference_message')),
            'sources': [{'url': 'insights.html?' + urlencode(link),
                         'label': '打开原始档案' if answer.get('key') else '查看图表和依据', 'system': '经营发现'}]}
