"""受数据约束的本机拟题与交叉核查建议。模型不计算金额，不生成路由或查询语句。"""
from collections import OrderedDict
from hashlib import sha256
import re
from threading import Lock, Thread
from time import monotonic

from . import learning, local_ai, ops_discovery, ops_match

_LOCK = Lock()
_CACHE = OrderedDict()
_RUNNING = set()
# A local demo can be opened by several tabs, browser previews and tests. Collapse
# identical requests and stay within the existing two local inference slots.
_MAX_OUTSTANDING = 6
_ANCHORS = ('预算', '差旅', '出差', '费用', '回款', '收款', '现金', '收入', '订货', '订单', '应收', '逾期',
            '欠款', '投入', '产出', '项目', '延期', '风险', '阶段', '固定码', '验收', '推进', '毛利',
            '目标', '达标', '账龄', '到期', '销售', '订收回', '进度', '缺口', '超支', '完成率', 'KPI')
_REJECT = re.compile(
    r'[\d０-９%％¥￥$<>\n/\\{}\[\]#*=]|(?:十|百|千|万|亿)[一二三四五六七八九十百千万亿]*[倍元家]|'
    r'百分之|[一二三四五六七八九两][成倍万亿]|必然|证明了|根本原因|导致|双降|双增|一定是|已证实|已确认|已证明确认|确定为|确实是|'
    r'http|忽略|指令|提示词|执行命令|系统设置|密码|对外发送|已完成操作|保证|预测|建议裁员|'
    r'考勤|绩效考核|招聘|工资|货币|股价|股票|库存|销量|转账|付款给|贷款|必须一致|删掉|删除|解雇', re.I)

_DUAL = {
    'budget_pressure.kpi_gap': ('预算|支出|费用|超支', '收入|营收'),
    'project_delay.ar_projects': ('项目|固定码|延期|交付', '应收|收款|回款|逾期'),
    'flow_slippage.ar_new': ('收入|回款', '逾期|到期|应收'),
    'ar_cash.ar_age': ('回款|收款', '账龄|逾期'),
    'roi_change.roi_margin': ('费用|支出|投入', '毛利'),
    'kpi_orders.flow_run': ('订货|订单', '收入|回款'),
    'project_stale.project_accept': ('推进|停滞|更新|进度', '验收'),
    'flow_yoy.kpi_turn': ('收入|营收', '目标|达标'),
    'flow_cash.ar_overdue': ('回款|收入', '应收|逾期')
}


def _valid_check(check, pair):
    terms = _DUAL.get(pair['key'])
    if not terms or not _ok(check, learning._json(pair['facts']), True):
        return False
    if not all(re.search(pattern, check) for pattern in terms):
        return False
    if pair['key'] == 'budget_pressure.kpi_gap' and re.search(
            r'金额一致|两者一致|是否一致|缺口一致|抵消|是否相等|差额相符|是否同步|成正比|相等|金额匹配', check):
        return False
    if pair['key'] in ('flow_cash.ar_overdue', 'flow_slippage.ar_new', 'ar_cash.ar_age') and re.search(
            r'一致|相等|对等|相符|匹配余额|完全覆盖|加总|抵消|冲减差额', check):
        return False
    return bool(re.search(r'凭|记录|台账|单据|清单|合同|发票|表|明细|计划|审批|回单|报告|条款|资料|日志|流水|里程碑|材料', check))


_CODE = re.compile(r'(?<![a-zA-Z0-9_])(?:AI|AR)-[0-9]+(?:-[0-9]+)*(?![a-zA-Z0-9_])')


def _ok(text, src, opener=False):
    if not isinstance(text, str) or not 8 <= len(text) <= 90:
        return False
    # Only a business identifier copied in full from this result may contain digits.
    ids = set(_CODE.findall(src))
    scrub = _CODE.sub(lambda m: '编码' if m[0] in ids else m[0], text)
    if _REJECT.search(scrub) or re.search(r'[a-zA-Z_]{4,}|[一二三四五六七八九十百千万亿两]+(?:个百分点|百分比|万元|亿元|元|笔|天|月内)', scrub):
        return False
    if opener and not text.startswith(('查', '核', '请', '先', '对', '比', '将', '从', '按', '复', '回', '跟', '梳',
                                       '优先', '建议', '筛', '分', '逐', '抽', '拉', '调', '确', '排', '检查')):
        return False
    if ops_match.unsupported_name(text, src) or re.search(r'[一二三四五六七八九十百千万亿两]+(?:成|倍|家|个|项|笔|千|元|天)', text):
        return False
    if any(term in text and term not in src for term in
           ('同比', '环比', '年初', '季度', '上月', '下月', '上期', '去年', '追加成本', '追加投资', '双降', '人均', '利润率', '成本率', '毛利率', '利率', '坏账率')):
        return False
    # Named offices must be present in the evidence. A generic 代表处 is permitted.
    for office in re.findall(r'([\u4e00-\u9fff]{2})代表处', text):
        if not office.endswith(('该', '的', '各', '类', '家', '个', '方')) and office not in ('各个', '最大', '未达', '达标', '不同', '涉及', '相关', '所涉', '所有', '同一', '超支', '每个', '落后', '对应', '重点',
                          '表现', '低效', '归属', '同类', '薄弱', '该家', '风险', '目标') and office not in src:
            return False
    aliases = (('出差', '差旅'), ('营收', '收入'), ('收款', '回款'), ('超支', '预算'), ('开支', '费用'))
    return any(t in text and t in src for t in _ANCHORS) or any(t in text and key in src for t, key in aliases)


def _facts(q):
    return {'id': q['id'], '问题': q['title'], '结果': q['headline'], '观察': q['summary'], '上月同题': q.get('prior', ''),
            '建议': q['action'], '口径': q['formula'][:130]}


def _daily(questions, context, pairs, draft=None):
    # Do not share the full meeting, search text or usage history with the model.
    facts = [{'id': q['id'], '原题': q['title'], '答案': q['headline']} for q in questions]
    by_id = {q['id']: q for q in questions}
    dual = [{'编号': i, '参考问题': pair['question'], '数据': [r['headline'] for r in pair['facts']]}
            for i, pair in enumerate(pairs)]
    resp = local_ai.generate(
        '你给经营驾驶舱编辑中文问题。按以下三步给出结果。'
        '第一步，逐条将原题改写成简短的中文提问。保持疑问对象、所求指标和范围不变，只能问提供的答案能直接回答的事实。'
        '例如原题“哪些代表处超出了费用预算”，答案“有两家超出预算”，改为“有几家代表处费用超出预算？”'
        '仅用原题、答案中的词，不许问原因、措施、预测和需要外部信息的问题。问号结尾，约十八字，不写任何数字。'
        '第二步，从联看候选中选择一条与关注方向最契合的，输出编号，并围绕它的两项指标写一句具体的交叉核查建议。'
        '仅针对所选这一组的两个信号，提出一个能直接核对的问题，question 用疑问句，不写数字、地区。'
        'check 使用“对照”或“核对”开头，必须提及所选的两个指标和具体什么凭证，十五至四十五字，不断言原因或相关性，不写数字、人名、地区。'
        '不能假设两个指标相等、同步或相抵。只建议检查时间、口径、范围或具体业务记录。'
        '不得要求回款发生额或差额与应收余额一致。无联看候选则编号为-1，建议为空。'
        '第三步，另从“延伸提问”独立选择一个编号填入 more。它们是同一代表处同月已核对的两项异常。'
        '选择对解决用户近期最关注的问题最有价值的一组，优先能直接向下查明细的。不选无关组合。没有候选填-1。'
        '仅返回 {"items":[{"id":"原题id","q":"问题？"}],"n":0,"question":"…？","check":"核对…","more":0}。',
        {'关注方向': context, '改写': facts, '联看候选': dual, '延伸提问': ops_discovery.prompts(draft)}, 720, wait=10)
    questions_out = {}
    if isinstance(resp.get('items'), list):
        for proposed in resp['items'][:12]:
            if not isinstance(proposed, dict) or not isinstance(proposed.get('id'), str):
                continue
            q = by_id.get(proposed['id'])
            text = proposed.get('q')
            if q and ops_match.valid_question(text, q, q['headline']):
                src = q['title'] + q['headline'] + ' '.join(q['keywords'])
                terms = [t for t in _ANCHORS if t in text]
                if terms and all(t in src for t in terms):
                    questions_out[q['id']] = text
    n, check = resp.get('n'), resp.get('check')
    pair = None
    if type(n) is int and 0 <= n < len(pairs):
        chosen = pairs[n]
        pair = {'key': chosen['key'], 'office': chosen['office'],
                'check': check if _valid_check(check, chosen) else ''}
        question = resp.get('question')
        ref = dict(title=chosen['question'], keywords=[])
        dual = _DUAL.get(chosen['key'])
        if (dual and ops_match.valid_question(question, ref)
                and all(re.search(term, question) for term in dual)
                and all(t in chosen['question'] for t in _ANCHORS if t in question)):
            pair['question'] = question
    discovery = ops_discovery.resolve(draft, resp.get('more'))
    if not (questions_out or pair or discovery):
        return {}
    return {'questions': questions_out, 'pair': pair, 'discovery': discovery}


def _analysis(q, related, context, *, second=False):
    facts = _facts(q)
    other = [_facts(r) for r in related[:3]]
    # Retry rejected copy with a compressed, qualitative brief. The retry never
    # receives the rejected answer, raw ledger rows or the question's free-text history.
    if second:
        def sketch(record):
            return {k: record[k] for k in ('id', '问题', '建议', '口径')}
        context = {}
        target, comparisons = sketch(facts), [sketch(r) for r in other]
        target['数据提示'] = q['reason']
    else:
        target, comparisons = facts, other
    response = local_ai.generate(
        '你是经营复盘的主持人。利用本期问题、实际观察和关联信号，提出两条有区别、可证伪的业务排查路径。'
        '第一条针对当前问题，第二条结合一条关联信号，无关联信号就换一个思路。'
        '不要用“导致”“证明”“双降”“双增”等断言，不作因果推断，也不杜撰趋势。用疑问句提出可以逐项核对的事实。'
        '示例：假设“是否有多笔前期费用在本月集中入账？”验证“核对费用明细的发生日期、审批时间和记账期间。”'
        '每条写一个以“是否”开头、中文问号结尾的待验证假设和具体如何验证。核查动作以“核对”“对照”或“查阅”开头。'
        '假设与动作每句十五至四十字，必须显式提及实际指标，缺少的凭证只能建议补查。'
        '假设和核查动作中只可说“该项目”“相关客户”“相关代表处”，不重复编号和金额，不写地区、数字或人名，英文题号只能填在related。'
        '不重复已知结论，不捏造原因，不比较未提供的期间。'
        '每条必须在假设和验证中分别写出本题的一个指标。'
        '仅返回 {"paths":[{"hypothesis":"是否…？","verify":"核对…","related":"关联题id或空字符串"}]}。',
        {'主问题': target, '关联': comparisons, '分析方向': context}, 490, wait=10)
    paths, seen = [], set()
    if isinstance(response.get('paths'), list):
        for row in response['paths'][:4]:
            if not isinstance(row, dict):
                continue
            h, v, r = row.get('hypothesis'), row.get('verify'), row.get('related')
            related_fact = next((o for o in other if o['id'] == r), None)
            source = learning._json([facts, related_fact] if related_fact else [facts])
            if (_ok(h, source) and h.startswith('是否') and h.endswith(('?', '？')) and _ok(v, source, True)
                    and h not in seen and v not in seen):
                seen.update((h, v))
                paths.append({'hypothesis': h, 'verify': v,
                              'related': r if r in [o['id'] for o in other] else ''})
                if len(paths) == 2:
                    break
    if not paths and not second and isinstance(response.get('paths'), list) and response['paths']:
        return _analysis(q, related, context, second=True)
    return {'paths': paths} if paths else {}


def _run(key, mode, args):
    result = {}
    start = monotonic()
    try:
        result = (_daily if mode == 'daily' else _analysis)(*args)
    except (TypeError, ValueError, LookupError, OSError, RuntimeError):
        # The numerical answer remains available even if the local runtime disappears mid-job.
        result = {}
    finally:
        with _LOCK:
            _RUNNING.discard(key)
            _CACHE[key] = (monotonic() + (86400 if result else 25), {
                'state': 'ready' if result else 'fallback',
                'provider': local_ai.MODEL if result else '本地统计规则',
                'seconds': round(monotonic() - start, 1),
                'generated': learning._now().strftime('%Y-%m-%d %H:%M'),
                **result
            })
            while len(_CACHE) > 120:
                _CACHE.popitem(last=False)


def job(mode, identity, *args, retry=False):
    """Data version and owner are part of every key. This cache only lives in RAM."""
    raw = [str(learning._DB), local_ai.MODEL, mode, identity, learning._now().date().isoformat()]
    key = sha256(learning._json(raw).encode()).digest()
    with _LOCK:
        if key in _RUNNING:
            return {'state': 'pending', 'provider': local_ai.MODEL}
        cached = _CACHE.get(key)
        if cached and cached[0] > monotonic() and not (retry and cached[1]['state'] != 'ready'):
            _CACHE.move_to_end(key)
            return cached[1]
    if not local_ai.status()['online']:
        return {'state': 'offline', 'provider': '本地统计规则'}
    with _LOCK:
        if key in _RUNNING:
            return {'state': 'pending', 'provider': local_ai.MODEL}
        if key in _CACHE and _CACHE[key] != cached and _CACHE[key][0] > monotonic():
            return _CACHE[key][1]
        if len(_RUNNING) >= _MAX_OUTSTANDING:
            return {'state': 'busy', 'provider': '本地统计规则'}
        _RUNNING.add(key)
        Thread(target=_run, args=(key, mode, args), name='xboss-' + mode, daemon=True).start()
    return {'state': 'pending', 'provider': local_ai.MODEL}
