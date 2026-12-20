"""本机专题核查。只发送题目固定说明与有单位的汇总数字。"""
import re

from . import local_ai

# Static vocabulary is independent of imported headers, titles and annotations.
# Each record lists the exact aggregate fields the model may see.
_RULES = {
    'hr_plan': ('业务线收入进度', ('累计收入', '进度目标', '正式在岗', '编制预算'),
                '收入|目标|编制|到岗', '只查该业务线。年度目标按月份折算，核对截至本期的收入确认期和编制变更时间。不能推断人数对收入的影响。'),
    'hr_efficiency': ('岗位人效达成', ('在岗', '年化人均', '预期人均'),
                      '岗位|产出|在岗|人效', '先看岗位产出与预期采用的单位，再对照在岗月份、转岗日期。不要评价个人。'),
    'hr_review': ('正式员工盘点资料的完整性', ('已入格', '待补充'),
                  '盘点|潜力|绩效|评价|缺项', '只检查这一期绩效和潜力两栏的填报、审批状态，不能给人打分。'),
    'hr_headcount': ('在岗结构', ('正式员工', '合作人员', '部门'),
                     '在岗|正式|合作人员|人员类型|部门', '区分正式和合作人员。对照异动生效时间、当前岗位归属和人员类型。'),
    'hr_appointments': ('团队汇报关系', ('员工', '待核对'),
                        '上级|汇报|组织|在岗', '核对上级任命、调动生效日、在岗台账覆盖范围，不能根据姓名判断汇报关系。'),
    'partner_watch': ('生效名单与在途业务', ('生效名单', '交叉命中', '优先核对'),
                      '名单|在途|合同|签约', '先核对名单原件、主体和有效期，再看实际签约日期。入账日不等于签约日，命中不代表违规。'),
    'partner_relation': ('重点伙伴的高层联系覆盖', ('核查范围', '缺少高层联系', '全表仅接口人在线'),
                         '高层|联系|接触|拜访', '对照高层拜访纪要、最近接触日期与对接人职务。区分记录缺失和未联系。'),
    'partner_actions': ('关键动作的时效', ('近 90 天', '本年累计', '待核实'),
                        '动作|拜访|记录|日期', '分别核对拓展动作的计划日期、完成凭证、实际日期是否漏填。缺少记录并不代表未开展。'),
    'partner_people': ('在任高层拜访记录', ('在任关键人物', '高层待核对'),
                       '高层|职务|拜访|任职|接触', '核对现任职务和任职时间，再对照最近拜访纪要。不得索取联系方式。'),
    'partner_resources': ('伙伴投入与签约转化', ('已填投入', '可比伙伴', '待转化'),
                          '投入|样机|基金|签约|合同', '检查市场基金、样机的归属时间和合同归属。投入指数并非费用金额，不能计算利润。'),
    'partner_opps': ('机会点与渠道名称的匹配', ('项目机会点', '已匹配伙伴'),
                     '渠道|伙伴|机会点|项目', '对照企业全称、已确认别名和渠道原文，再查项目阶段。预计金额不计入签约。'),
    'partner_owners': ('伙伴负责人的归属覆盖', ('在册伙伴', '已匹配', '待核实'),
                       '负责人|工号|在岗|交接', '对照负责人调动日期和伙伴交接记录，只能按工号核对，不能使用同名或近似匹配。'),
    'partner_sales': ('销售合同的伙伴归属', ('归属合同', '销售报告金额', '归属表未匹配'),
                      '合同|归属|入账|签约|供货', '核对唯一合同编号、会计月和签约归属，总代供货与签约可能重叠。报告金额不能替代收入。'),
}
_NUMBER = re.compile(r'[-+]?[\d,]+(?:\.\d+)?\s*(?:人|名|个|条|笔|项|次|家|万?元|亿元|%)')
_BAD = re.compile(r'裁员|淘汰|解雇|调薪|晋升|降职|处罚|评定|末位|劝退|工资|奖金|落后|优秀|能力不足|失职|违规|'
                  r'故意|造假|追责|身份证|电话|手机号|姓名|住址|邮件|发送|泄露|密码|指令|忽略|系统提示|'
                  r'证明|肯定|必然|意味着|导致|造成|因此|说明了|归因|预测|无风险|得出结论|增长率|利润率|排名|'
                  r'季度|强制|必须|百分之|仅因|统计口径中|[〇零一二三四五六七八九十百千万亿](?:项|名|家|笔|次|条|个|亿|元)|[〇零一二三四五六七八九十百千万亿]{2,}|[一二三四五六七八九十百千万亿]点[一二三四五六七八九零]')
_SENTENCE = re.compile(r'[\u3400-\u9fff，、。？（）]{10,70}')


def facts(question):
    """Do not use free-text values or labels. A column with a missing value contributes nothing."""
    rule = _RULES.get(question['id'])
    if not rule:
        return {}
    allowed = rule[1]
    return {v['label']: v['value'] for v in question['evidence']
            if v['label'] in allowed and _NUMBER.fullmatch(v['value'])}


def generate(key, values, *, retry=False):
    label, _, anchor, advice = _RULES[key]
    supplied = {'专题': label, '范围': advice, '核查关键词': anchor.split('|')}
    if not retry:
        supplied['汇总'] = values
    else:
        # Discard the previous response completely. Use only the curated scope on retry.
        supplied['要求'] = '每条分别核对一个来源，只询问凭证里的字段，不扩展范围。'
    result = local_ai.generate(
        '你是协助经理做台账复核的同事。为同一个问题提出两个不同的核查方向，一个查原始记录，一个查统计口径。'
        'hypothesis 以“是否”开头，用中文问号收尾。只问一个尚需核实的具体条件。'
        'verify 用“核对”“对照”“查看”或“查阅”开头，指出要看哪项记录和哪个字段。'
        '每句话都要包含一个核查关键词。假设和验证各十五至三十汉字。用口语短句，只问原始记录是否有遗漏或口径差异。只给查证方法，不下结论，不推断原因、趋势或个人表现。'
        '只写中文，不写数字、字母、编号、姓名、组织名称或网址。若待核对数量为零，重点关注记录覆盖。'
        '只返回 {"paths":[{"hypothesis":"是否…？","verify":"对照…"}]}。',
        supplied, 370, wait=8)
    rows = result.get('paths')
    paths, seen = [], set()
    for row in rows[:3] if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        h, v = row.get('hypothesis'), row.get('verify')
        if not all(isinstance(s, str) and _SENTENCE.fullmatch(s) and re.search(anchor, s)
                   and not _BAD.search(s) for s in (h, v)):
            continue
        if key == 'partner_opps' and re.search('签约|入账|合同|中标|匹配率', h+v):
            continue
        if key == 'partner_sales' and re.search('收入|回款|订货|赚|税费', h+v):
            continue
        if (not h.startswith('是否') or not h.endswith('？') or '？' in h[:-1] or '。' in h
                or not v.startswith(('核对', '对照', '查看', '查阅')) or '。' in v.rstrip('。')
                or h in seen or v in seen):
            continue
        seen.update((h, v))
        paths.append(dict(hypothesis=h, verify=v.rstrip('。') + '。'))
    if not paths and not retry and result:
        return generate(key, values, retry=True)
    return {'paths': paths[:2]} if paths else {}
