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
# Do not start a line of waiting workers for pages that may already be closed.
# The visible page will ask again when a slot is free. Duplicate polls still
# share the running job and completed checks can be read at any time.
_MAX_OUTSTANDING = local_ai.MAX_PARALLEL
_ANCHORS = ('预算', '差旅', '出差', '费用', '回款', '收款', '现金', '收入', '订货', '订单', '应收', '逾期',
            '欠款', '投入', '产出', '项目', '延期', '风险', '阶段', '固定码', '验收', '推进', '毛利',
            '目标', '达标', '账龄', '到期', '销售', '订收回', '进度', '缺口', '超支', '完成率', 'KPI')
_REJECT = re.compile(
    r'[\d０-９%％¥￥$<>\n/\\{}\[\]#*=]|(?:十|百|千|万|亿)[一二三四五六七八九十百千万亿]*[倍元家]|'
    r'百分之|[一二三四五六七八九两][成倍万亿]|必然|证明了|根本原因|导致|双降|双增|一定是|已证实|已确认|已证明确认|确定为|确实是|'
    r'http|忽略|指令|提示词|执行命令|系统设置|密码|对外发送|已完成操作|保证|预测|建议裁员|'
    r'考勤|绩效考核|招聘|工资|货币|股价|股票|库存|销量|转账|付款给|贷款|必须一致|删掉|删除|解雇|'
    r'充数|凑数|恶意|故意|弄虚作假|粉饰|串通|冒领|造假|欺瞒|舞弊|瞒报|虚报|欺诈|追责|失职|甩锅', re.I)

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


def _punctuate(text):
    """Normalize repeated question marks, without completing partial model replies."""
    if not isinstance(text, str):
        return text
    return re.sub(r'[?？]+$', '？', text.strip())


def _valid_check(check, pair):
    terms = _DUAL.get(pair['key'])
    if (not terms or not _ok(check, learning._json(pair['facts']), True)
            or _invalid_comparison(check) or _CAUSE.search(check)):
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
        if not office.endswith(('该', '的', '各', '类', '家', '个', '方', '跨')) and office not in ('各个', '最大', '未达', '达标', '不同', '涉及', '相关', '所涉', '所有', '同一', '超支', '每个', '落后', '对应', '重点',
                          '表现', '低效', '归属', '同类', '薄弱', '该家', '风险', '目标',
                          '否有', '存在', '部分', '某些', '本期', '本月', '其中', '本次') and office not in src:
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
            text = _punctuate(proposed.get('q'))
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
        question = _punctuate(resp.get('question'))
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


# The model supplies questions a source document could settle. The dashboard
# already knows the direction of the figures. Don't invent one in a hypothesis.
_CAUSE = re.compile(
    r'引起|造成|所致|归因|主因|带动|致使|导致|使得|促使|直接影响|推高|抬高|拉低|拉高|压低|拖累|'
    r'引发|因为|源于|引致|驱动|(?<![即使行促])使(?!用|能)|(?<![关体联])系(?!统|列|数|别)|与.{1,16}有关而非|'
    r'从而|因而|系因|因[^。？]{1,17}而(?!非)|证明|断定|已证实|显然|必然|完全解释|归咎|追责|涉嫌|'
    r'违规|违法|瞒报|舞弊|贪污|伪造|造假|私吞|挪用|故意|未经审批|虚报|诈骗|失职|欺诈|隐瞒'
)
_EVIDENCE = re.compile(
    r'明细|清单|记录|日志|凭证|单据|台账|发票|合同|原件|工单|回单|流水|分录|条款|协议|批复|'
    r'账期|日期|时点|时间|期间|科目|归属|计划|节点|排期|收款单|账单|附件|原始|快照|编号|对账|'
    r'资料|材料|清册|签章|进度表|审批|名单|底稿|凭据|版本|签字|纪要|里程碑|签收|凭单|登记|清分|报表|确认单|分解表|申请单|对照表|执行表|收据|核销单'
)
_HINTS = {
    'budget': '分别考虑费用凭证的业务归属和预算批复的适用范围。',
    'flow': '考虑订单对应的交付、验收、收入确认、收款凭据是否指向同一批业务。',
    'ar': '分别检查约定的到期条件、实际到账和核销。合同可分期，合同总额、单据原值、累计已收、未收余额不可互换。'
          '到期日是最后付款日，次日才逾期。查原合同或变更单约定了什么，再查交付和收款记录。',
    'roi': '核对投入与产出是否覆盖相同业务及期间，再核对费用科目的分摊依据。',
    'kpi': '分开核对实际记录和目标版本。检查目标分解依据、未确认业务的具体凭证。',
    'project': '分开核对原定里程碑、实际交付或验收记录，必要时查变更审批和阻塞工单。',
}


# Equating a point-in-time balance with a flow, the whole contract or the
# original invoice misleads on partial collections. A date can locate an
# amount in an audit trail, but cannot serve as its comparison value.
_MONEY = re.compile(r'金额|余额|余款|数额|总额|差额|原值|原额|账面值|总价|欠款额|回款额|未收额|收款额|项目额|合同额|订单额|累计已收|实际到账额')
_DATE = re.compile(r'日期|时间|月份|时点|期间|账期|到期日|收款日|付款日|入账日|到账日|起算日|开票日|截止日|确认日|交付日|完成日')
_EQUAL = re.compile(r'吻合|相符|相等|相同|同额|等同|一致|匹配|对等|冲抵|抵消|相抵|抵销|等于|相当|划等号')
_UNPAID = re.compile(r'余额|未收款|欠款额|余款|待收金额|尚未收回的金额|未收金额|未收额')
_OTHER_AMOUNT = re.compile(
    r'合同.{0,5}(?:金额|总价|款项总额|总额|价款)|合同额|项目(?:金额|总额|额)|订单(?:金额|总额|额)|'
    r'原值|原额|开票金额|发票金额|应收总额|累计已收|回款|收款额|收入|实收|已收金额|到账金额'
)


_UNFINISHED = re.compile(
    r'(?:是否(?:有|存在|已|为|需要|涉及|出现|存在未)?|存在|其中|包括|例如|有关的|依据的|以及|及其|是否已完成|逐项核对|'
    r'请核对|核实其|及|或|于|和|与|对比其|对应的|涉及的|[、，；：…])[\s？?!。]*$'
)
_OTHER_DAY = re.compile(r'今天|今日|当前日期|当前时间|当下|现在日期|系统日期|截至目前|截止目前|截至现在|截至当前')
_SCOPE_HINTS = {
    'ar_recovery': '只查上月末已逾期且两月可比的单据，分别看到账、冲回与核销。其他流水不在本题范围。',
    'project_due': '只检查所选月末之后即将到期的项目和计划日期、完成度的填报情况，别检查已过期的项目。',
    'ar_due': '只查月末以后即将到期的未清单据。先检查付款约定与到期日更新情况。',
    'flow_drivers': '只问下滑地区的收入确认、签收及冲销是否跨月。实际收入不由目标变动决定。',
    'kpi_effect': '分别看可比两期的订货口径和目标调整。若结果为未发现，只核实两期指标覆盖范围。',
    'roi_debt': '分别查收入和费用的期间归属凭证，再查逾期单据。应收台账不能代替费用归属凭证。',
}


def _invalid_comparison(text):
    # Formula and month-end membership are decided by the rule, never the model.
    if _UNFINISHED.search(text) or _OTHER_DAY.search(text):
        return True
    if re.search(r'分母|分子|重新计算公式|从.{0,8}(?:逾期|净收回).{0,6}(?:扣除|剔除)', text):
        return True
    if not _EQUAL.search(text) and '加总' not in text:
        return False
    if _UNPAID.search(text) and _OTHER_AMOUNT.search(text):
        return True
    if _EQUAL.search(text):
        if _MONEY.search(text) and _DATE.search(text):
            return True
        if '到期' in text and re.search(r'逾期(?:起算|开始|首日)|账龄起算|交付验收|验收日|签收日期|实际完成日', text):
            return True
        if _MONEY.search(text) and re.search(r'完成度|执行率|占比|比例|比率|进度|毛利率', text):
            return True
    return False


def _outside_scope(key, hypothesis, verify):
    # The reporting date is always the selected month-end. A query about an
    # upcoming deadline cannot silently become a query about delinquencies.
    text = hypothesis + '。' + verify
    if key in ('project_due', 'ar_due') and re.search(
            r'已过期|已经?逾期|逾期单据|已延期|超过计划|已过(?:了)?(?:计划|到期)|(?:到期|完成)(?:日期|日)?(?:已过|早于|已经过)|逾期未', text):
        return True
    if key == 'ar_recovery':
        if re.search(r'(?:所有|全部|全量|每笔|每一笔)(?:本月|本期|当月)?(?:银行)?(?:到账|收款|回款|实收|交易流水)|'
                     r'(?:本月|本期|当月)(?:到账|回款|收款)(?:流水|记录)?(?:全部|均|都)', text):
            return True
        # Original value changes rule out a comparable invoice by definition.
        if re.search(r'原值.{0,3}(?:变更|调整|变化|不同|改变|不一致)', hypothesis) and re.search(
                r'可比单据|纳入可比|计入可比|仍被纳入|仍被计入', hypothesis):
            return True
    if key in ('ar_customers', 'ar_overdue', 'ar_age', 'ar_unpaid') and re.search(
            r'到期日.{0,5}(?:尚未|还未|未到|晚于).{0,5}(?:月末|期末|观察日)|逾期单据.{0,5}尚未到期', hypothesis):
        return True
    if re.search(r'费用(?:归属|发生|入账|分摊|核算)', hypothesis) and not re.search(r'费用|开支|支出|报销|分摊', verify):
        return True
    return False


def _investigation(h, v, facts, other):
    evidence = [facts, other] if other else [facts]
    src = learning._json(evidence)
    if not isinstance(h, str) or not isinstance(v, str):
        return False

    def scope_terms(s):
        # Only accept the already-defined KPI scope. Keep other numbers and
        # new deadlines subject to the same validation as before.
        if facts['id'] in ('kpi_all', 'kpi_overview', 'kpi_ytd') and '三项' in src:
            s = re.sub('三项(?=实际|指标|目标|业务|KPI|完成率)', '各项', s)
        if '连续三月' in facts['结果'] or '连续三个月' in facts['问题']:
            s = s.replace('三个月', '三月')
        return s

    if not (_ok(scope_terms(h), src) and h.startswith('是否') and h.endswith(('?', '？'))
            and _ok(scope_terms(v), src, True)):
        return False
    text = h + '。' + v
    if _CAUSE.search(text) or not _EVIDENCE.search(v) or re.search(r'\d', text):
        return False
    if ops_match.unsupported_name(text, '') or re.search(
            r'(?:本期|本月|当月|今年).{0,22}(?:改变|调整|影响|计入|改写|扩大|缩小|提高|增加|减少|降低|计至|冲减|冲抵|回溯到)'
            r'.{0,5}(?:去年|上年|上月|上期)', text):
        return False
    if re.search(r'(?:去年|上年|上月|上期).{0,10}(?:与|取决于|和|受|因|由于).{0,3}(?:本期|本月|当月|今年).{0,10}(?:有关|相关|影响|所致|造成)', h):
        return False
    if re.search(r'(?:收入|回款|订货|订单)(?:下滑|减少|增长|回落|下降|增加).{0,12}目标.{0,4}(?:调整|变更|改变)', h):
        return False
    observed = '。'.join(f[k] for f in evidence for k in ('结果', '观察'))
    if any(word in text and word not in observed for word in ('去年', '去年同期', '前月', '最久', '最多', '最少', '最晚', '最早')):
        return False
    if any(term in text and term not in observed for term in (
            '连续', '最高', '最低', '首次', '进一步', '恶化', '反弹', '恶性', '再次', '始终', '同比', '环比')):
        return False
    if _invalid_comparison(h) or _invalid_comparison(v) or _outside_scope(facts['id'], h, v):
        return False
    # “回款已到账但尚未完成核销” contains no statement about completing a target.
    claims = re.sub('完成(?=核销|到账|确认|最终确认|验收|入账|签收|审批|登记|开票|交付|录入|付款|结项)', '办理', text)
    if not ops_match.consistent_question(claims, {'title': observed}):
        return False
    # A negative result is not a license to speculate about a non-existent row.
    if facts['结果'].startswith(('未发现', '没有', '本月没有', '未完项目暂无', '可核对客户中未发现')):
        if not re.search(r'覆盖|漏|完整|补录|空白|未填|错|缺|重复|遗漏|口径|及时|录入|未入|误|归属|更新|登记|范围|齐全|同步', text):
            return False
    return True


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
        '你是经营复盘主持人。阅读主问题与实际观察，提出三条不同的待核实情况，供经理选择核查方向。'
        '第一条核对业务实质，第二条检查记录口径，第三条可参考一条关联题。每条需单独成立，且紧扣主问题。'
        'hypothesis 以“是否”开头、中文问号结尾。只问尚缺证据的具体条件。例如“是否有已通过验收的项目尚缺客户签收单？”'
        'verify 以“核对”“对照”或“查阅”开头，写出具体凭证和要查的字段，以及缺少的证据或要检查的业务条件。'
        '不要用“是否一致、匹配、相符、相等”收尾。日期只用于核对日期或先后顺序，不能和金额比。'
        '不要假设不同业务字段、金额或日期相等，不修改既定口径，不提分母分子或重算。'
        '观察时点一律为所选会计月末。核查只限主问题中的业务对象，不扩大至全部交易。'
        '若未发现异常，只检查记录覆盖、漏登、重复或口径，不能假定存在该异常。'
        '禁止归因或声称影响。禁用使、造成、导致、推高、拉低、所致。禁止推断趋势、大小、涨跌、反转、排名、达标状态。'
        '只用中性业务用语，不评价个人或组织动机。不要把已被计算口径排除的情况当作本题的核查对象。'
        '不写具体月份、地区、编号、数字、英文、姓名，一律使用“相关代表处”“相关客户”“该项目”。'
        '假设和验证每句十五至四十字，分别至少一次使用本题实际指标的原名。英文题号只能填在related。'
        '仅返回 {"paths":[{"hypothesis":"是否…？","verify":"核对…","related":"关联题id或空字符串"}]}。',
        {'主问题': target, '关联': comparisons, '分析方向': context,
         '核查提示': _HINTS[q['id'].split('_')[0]] + _SCOPE_HINTS.get(q['id'], ''),
         '本题未发现异常': q['tone'] == 'neutral'}, 600, wait=10)
    paths, seen = [], set()
    if isinstance(response.get('paths'), list):
        for row in response['paths'][:4]:
            if not isinstance(row, dict):
                continue
            h, v, r = _punctuate(row.get('hypothesis')), row.get('verify'), row.get('related')
            related_fact = next((o for o in other if o['id'] == r), None)
            if _investigation(h, v, facts, related_fact) and h not in seen and v not in seen:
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
        if mode == 'domain':
            from . import domain_advice
            result = domain_advice.generate(*args)
        else:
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
            return {'state': 'busy', 'provider': local_ai.MODEL}
        _RUNNING.add(key)
        Thread(target=_run, args=(key, mode, args), name='xboss-' + mode, daemon=True).start()
    return {'state': 'pending', 'provider': local_ai.MODEL}
