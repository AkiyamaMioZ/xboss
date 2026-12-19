"""中文业务意图及问题检索。只在已实现的经营问题集合里匹配。"""
import re
from .ops_scope import _REGIONS
from .ops_catalog import SINGLE_OFFICE_TITLES, catalog

# Meaningful defaults for short questions that rarely look like the title of a report.
_INTENTS = {
    'budget_travel': r'差旅|出差',
    'budget_pressure': r'预算|超支|费用管控|开支|花了多少|费用多少',
    'budget_spike': r'费用.{0,5}(?:异常|大增|突增|飙升)',
    'budget_acceleration': r'费用.{0,5}(?:环比|变动|变化|构成|结构|增加)',
    'flow_balance': r'[订定]收回|订单|订货|回款|收入|收款|打款|开单',
    'flow_cash': r'收现|回款.{0,4}(?:低于|跟不上|赶不上|少于|比).{0,4}收入|收入.{0,6}回了多少',
    'flow_slippage': r'收入.{0,3}(?:涨|升|增).{0,8}回款.{0,3}(?:降|跌|减|滑)',
    'flow_drivers': r'收入.{0,4}(?:拖累|下滑|下降|下跌|减少)|拖累.{0,6}收入',
    'flow_yoy': r'收入.{0,5}同比|同比.{0,5}收入',
    'ar_overdue': r'钱.{0,5}收不|款.{0,4}收不|没收回来|逾期|账款|应收|欠款|催收|拖欠|到期未收|未回款',
    'ar_age': r'账龄|(?:90|九十)\s*天|逾期.{0,5}三个月',
    'ar_due': r'应收.{0,3}(?:将|要)到期|下月.{0,4}(?:收款|应收|到期)',
    'ar_customers': r'催谁|催哪|谁欠|客户.{0,4}(?:未付|欠款|逾期|拖欠)|欠.{0,5}客户|哪些客户.{0,4}没.{0,1}付',
    'ar_projects': r'(?:项目|延期|固定码).{0,6}(?:逾期|欠款|应收)|逾期.{0,6}(?:项目|延期|固定码)',
    'roi_revenue': r'roi|投入产出|投产比|费效|产出|每[一1]?元费用|投入回报|钱花得值',
    'roi_margin': r'毛利|赚了多少|盈亏',
    'roi_change': r'费用.{0,5}(?:跑赢|快于|超过).{0,4}收入|增投减收|投入.{0,6}收入.{0,4}(?:降|跌|减)',
    'roi_trip': r'(?:出差|差旅|拜访).{0,6}(?:成效|值得|效果|产出|订单|订货)',
    'kpi_overview': r'kpi|目标|达成|不达标|考核|完成率',
    'kpi_cash': r'回款.{0,4}(?:目标|缺口|差多少|达标|kpi|还差)|(?:目标|缺口).{0,3}回款',
    'kpi_gap': r'收入.{0,4}(?:目标|缺口|差多少|达标|kpi|还差)|(?:目标|缺口).{0,3}收入',
    'project_stage': r'固定码|项目|ai软件|立项',
    'project_risk': r'(?:项目|固定码).{0,6}(?:风险|隐患)|风险.{0,3}(?:项目|固定码)',
    'project_delay': r'(?:项目|固定码).{0,6}(?:延期|超期|过期|延误|延迟)|(?:延期|超期|延误).{0,4}(?:项目|固定码)',
    'project_stale': r'停滞|停摆|未推进|卡住|没动|没进展',
}
_TOPICS = {q['id']: q['topic'] for q in catalog()}
_STOP = {'多少', '哪些', '什么', '可以', '如何', '是否', '本月', '当月', '这个', '代表', '表处',
         '上月', '去年', '今年', '情况', '查看', '一下', '我们', '没有', '几个', '还有', '一个'}


def normalize(s):
    return re.sub(r'[\s。！？，、,?：:;；“”‘’【】"（）()]+', '', s.lower())


def _pairs(s):
    return set(a + b for a, b in zip(s, s[1:])) - _STOP


def scores(text, items=None):
    """Sorted (relevance, id) values. High confidence does not imply data availability."""
    text = normalize(text)
    terms = _pairs(text)
    result = []
    for q in (catalog() if items is None else items):
        title = normalize(q['title'])
        single = SINGLE_OFFICE_TITLES.get(q['id'])
        if title == text or text == q['id'] or (single and text == normalize(single)):
            result.append((100., q['id']))
            continue
        strength = 0
        for key in q['keywords']:
            if key.lower() in text:
                strength += min(9, 1.4 * len(key)) if len(key) > 2 else 1.4
        pattern = _INTENTS.get(q['id'])
        if pattern:
            matches = re.findall(pattern, text)
            if matches:
                strength += 3 + min(14, max(map(len, matches)) * 1.15)
        overlap = terms & _pairs(title)
        strength += len(overlap) * 1.2
        if q['topic'].lower() in text:
            strength += 1
        if strength >= 2.3:
            result.append((round(strength, 2), q['id']))
    return sorted(result, key=lambda t: -t[0])


def business(text):
    return bool(re.search(r'回款|收款|应收|逾期|欠款|催收|拖欠|差旅|出差|费用|预算|超支|投入产出|费效|投产比|'
                          r'项目|固定码|kpi|[订定]收回|订货|定货|订单|收入|营收|支出|毛利|达标|账龄|目标|成本|roi', text, re.I))


_SUBJECT = re.compile(r'订货|定货|订单|签单|回款|(?<!应)收款|营收|收入|费用|预算|支出|毛利|差旅|项目|逾期')
_MEASURES = {'订货': 'orders', '定货': 'orders', '订单': 'orders', '签单': 'orders',
             '回款': 'cash', '收款': 'cash', '收入': 'revenue', '营收': 'revenue'}
_GOAL_STATE = re.compile(
    r'(?P<negative>没有|没能|没|未能|未|不曾|不是|不|并非)?(?:按期|如期|能|完全|全部|如数|成功)?'
    r'(?:达标|达成(?!率)|完成(?!率|度|日)|达到(?:了)?(?:既定)?目标|过线|达线)|'
    r'(?P<short>低于目标|目标未完成|还差|仍差|距目标|离目标|有(?:多少)?缺口|差目标)|'
    r'不低于目标|高于目标|超出目标|超过目标|超额')


def goal_states(text):
    """按指标识别达标方向。“订货达标，回款没达标”不能匹配成两者都达标。"""
    result = {name: set() for name in ('orders', 'cash', 'revenue')}
    parts = _SUBJECT.split(text)
    for term, tail in zip(_SUBJECT.findall(text), parts[1:]):
        if term not in _MEASURES:
            continue
        for hit in _GOAL_STATE.finditer(tail[:20]):
            result[_MEASURES[term]].add('miss' if hit['negative'] or hit['short'] else 'met')
    return result


_NOT_OVER = re.compile(r'(?:未|不|没有|没|无|非|并非|还没|尚未)(?:发生|出现|能)?(?:超支|超(?:出|过)?(?:费用)?预算)|'
                       r'预算(?:还)?(?:有结余|有余量|有剩余|有富余|内)|低于预算')
_NOT_LATE = re.compile(r'(?:没有|无|未|没|从未|不存在|不含|排除)(?:任何|发生|出现)?(?:新的?|长期|新增|转为|转)?'
                       r'(?:逾期|欠款|延期)|(?:逾期|欠款).{0,4}(?:已结清|已收清|已清零)')


def excludes_condition(text, condition):
    """否定词要与它修饰的条件一起判断，避免把“未达标”截成“达标”。"""
    return bool((_NOT_OVER if condition == 'over' else _NOT_LATE).search(text))


def filtered_question(text):
    """优先处理明确的组合筛选，避免把未命中的条件交给近义词匹配。"""
    states = goal_states(text)
    income, cash, orders = (states[key] for key in ('revenue', 'cash', 'orders'))
    listing = re.search('哪|谁|几家|多少家|的代表处|名单|列出', text)
    metrics = {_MEASURES[m] for m in _SUBJECT.findall(text) if m in _MEASURES}
    if re.search('收入|营收', text) and re.search('转为?未达标|转为?落后', text):
        if re.search('(?:没|未|不)(?:有|再)?(?:从|由)?(?:达标)?转', text):
            raise ValueError('可查看上月收入达标、本月未达标的代表处。其他变化请分别查询两个月。')
        return 'kpi_turn'
    if ((re.search('[订定]收回', text) or len(metrics) == 3) and re.search('达标|未完成|没完成', text)
            and re.search('都|全部|同时|均|三项|几项', text)):
        return 'kpi_all'
    if metrics == {'orders', 'cash'} and 'miss' in orders:
        raise ValueError('可查订货已达标而回款未达标的代表处。要看订货未达标，请单独查询订货达成率。')
    if listing and re.search('(?:没有|没|未|不|无)(?:超支|超(?:出|过)?预算)', text):
        raise ValueError('当前按超预算筛查。要核对未超预算的代表处，请查看各代表处预算执行明细。')
    if income and re.search('预算.{0,4}(?:结余|余量|余额|有余|剩余)|还(?:剩|有)多少预算', text):
        if income == {'miss'} and not re.search('(?:没有|无|没)(?:预算)?(?:结余|余量|余额|剩余)|不剩', text):
            return 'budget_room'
        raise ValueError('可以核对预算有结余且收入未达标的代表处。其他组合请分别查询。')
    if (cash and re.search('逾期|欠款', text) and not re.search('假设|如果|全收|全部|全额|都收回|催回|追回', text)):
        if cash == {'met'} and not _NOT_LATE.search(text):
            return 'ar_cash'
        raise ValueError('可以核对回款达标后仍有逾期的代表处。其他组合请分别查询回款目标与逾期款。')
    if (listing or re.search('都|均|全部', text)) and re.search('达标(?!率)|未完成|没完成', text):
        if len(metrics) >= 2:
            if metrics == {'orders', 'cash'} and orders == {'met'} and cash == {'miss'}:
                return 'kpi_orders'
            raise ValueError('无法按这组达标条件筛选。可查“订货达标，回款未达标”或订收回三项的达标分布。')
        if income == {'miss'}:
            return 'kpi_gap'
    return ''


def unsupported_name(text, source):
    """Generated copy need not introduce a city, company, or personal name."""
    names = re.findall(r'西宁|南宁|太原|大理|唐山|兰州|贵阳|拉萨|乌鲁木齐|海口|呼和浩特', text)
    if any(t not in source for t in names + _REGIONS.findall(text)):
        return True
    return bool(re.search(r'有限公司|集团|先生|女士|经理|总监|员工|同事|(?:@|联系人)', text))


# 单独核验各项指标的变动方向，避免“费用升、收入降”被改成“费用降、收入升”。
_INDICATOR = re.compile(r'费用|支出|投入|收入|营收|差旅费?|回款|收款|订单|订货|毛利|预算|完成率|达成率|逾期余额|缺口')
_SAME = {'支出': '费用', '投入': '费用', '收款': '回款', '营收': '收入', '订单': '订货', '差旅费': '差旅', '达成率': '完成率'}
_RISE = re.compile(r'增加|上[升涨]|增长|变多|走高|攀升|增多|更多|提高|拉升|提升|反增|上扬|多了|扩大')
_FALL = re.compile(r'减少|下降|下滑|下跌|回落|下调|更少|缩水|变少|走低|下行|反降|降低|少了|收窄')


def _trends(text):
    terms = list(_INDICATOR.finditer(text))
    for i, term in enumerate(terms):
        scope = text[term.end():terms[i + 1].start() if i + 1 < len(terms) else len(text)]
        scope = re.split('[？?，,。！；;]', scope, 1)[0][:10]
        for direction, terms_re in enumerate((_RISE, _FALL)):
            if terms_re.search(scope):
                yield _SAME.get(term[0], term[0]), direction


def consistent_question(text, q, extra=''):
    """允许改写词序和问法。原题/本期事实未提供的指标方向和条件一律不用。"""
    source = q['title'] + '。' + extra
    scope = goal_states(source)
    asked = goal_states(text)
    if any(states and not states <= scope[metric] for metric, states in asked.items()):
        return False
    # 两个联看标题各有额外筛选条件。改写若省略其中一项，会把读者带到更小的样本范围。
    if '连续' in q['title'] and scope['orders'] == {'met'} and scope['cash'] == {'miss'}:
        if (asked['orders'] != {'met'} or asked['cash'] != {'miss'} or '收入' not in text
                or not re.search('连续三个月|连续三月', text)):
            return False
    if all(term in q['title'] for term in ('同比', '环比', '转为未达标')):
        if not ('同比' in text and '环比' in text and _FALL.search(text) and re.search('转为?未达标|转为?落后', text)):
            return False
    if any(check.search(text) and not check.search(source) for check in (_NOT_OVER, _NOT_LATE)):
        return False
    if not set(_trends(text)) <= set(_trends(source)):
        return False
    if any(pattern.search(text) and not pattern.search(source) for pattern in (_RISE, _FALL)):
        return False
    if any(t in text and t not in source for t in
           ('连续', '首次', '终于', '持续', '已经', '反转', '逆转', '扭亏', '缺钱', '反弹', '恶化',
            '翻倍', '减半', '影响', '引起', '造成', '最大', '最小', '唯一', '日均', '月均', '年均')):
        return False
    return True


def valid_question(text, q, extra=''):
    """No executable text, unsupported figures, names, metrics or dates in model prompts."""
    if not isinstance(text, str) or not 6 <= len(text) <= 56 or not text.endswith(('？', '?')):
        return False
    if re.search(r'[\n<>#*{}\[\]\\/;；=\d%％￥¥]|http|忽略|指令|系统提示|泄露|密码|删除|转发|请执行|肯定|必然|导致了?', text):
        return False
    source = q['title'] + extra + ''.join(q['keywords'])
    if unsupported_name(text, source) or re.search(r'[a-zA-Z]{4,}|双降|双增|背离加剧|一定|推迟支付|违规|裁员', text):
        return False
    if re.search(r'[一二三四五六七八九十百千万亿两]+(?:[成倍家个项笔亿万千百%％]|元(?!费用))|百分之', text):
        return False
    if re.search(r'[\u4e00-\u9fffA-Za-z]{2}代表处', text) and not re.search(
            r'(各个?|多少|每个|哪些|哪个|哪家|哪几家|有几家|各家|几个|几家|每家|全部|所有|每一|部分|的|家|有关|相关|其他|超支)代表处', text):
        return False
    if any(t in text and t not in source for t in
           ('同比', '环比', '季度', '上月', '上期', '上年', '今年', '去年', '预测', '明年', '利润', '库存', '工资', '考勤', '人均',
            '采购', '人力', '考核', '合同', '报销', '获客', '订单量', '成本', '资金链', '利息')):
        return False
    if re.search(r'原因|计划吗|是否已|何时|谁来|为什么|怎么|如何|为何|能否持续|会否|会不会|核实|审查|核对|排查|检查|下一步|确认了|安全|来自哪里|提前|究竟该|负责人|卡在哪', text):
        return False
    if any(t in text and t not in source for t in ('客户','项目','订单','代表处','单据','人员','原因','计划','明细','付款节点','清理','凭证','产品','团队','交付','阶段','地区')):
        return False
    anchors = _pairs(normalize(q['title'] + ' '.join(q['keywords'])))
    return bool(_pairs(normalize(text)) & anchors) and consistent_question(text, q, extra)
