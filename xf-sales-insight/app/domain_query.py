"""Bounded question routing. Business snapshots are never inferred from a sales period."""
import re
import unicodedata
from urllib.parse import parse_qsl, urlencode, urlsplit

from . import domains, learning

_HR = re.compile(r'(?<![a-z])hr(?:bp)?(?![a-z])|人力|人才|在岗|员工|人员(?:画像|名单|结构|盘点|台账|数量|配置|绩效)|花名册|正式工|合作人员|直接上级|汇报关系|团队.{0,8}(?:人|上级|编制)|(?:部门|业务部|事业部|中心).{0,6}(?:人|编制)|人员部门分布|编制|绩效|九宫格|人效|岗位|司龄|业务线.{0,6}(?:进度|目标)|上级工号|战略到人|人均产出|人员构成|招聘来源|(?:公司|咱们|我们|在职|目前|现在).{0,6}(?:人数|多少人|几个人|几人)', re.I)
_PARTNER = re.compile(r'伙伴|经销商|战核|渠道(?:投入|签约|伙伴|归属|对账)|作战地图|(?:黑黄|黑|黄)名单|高层(?:关系|拜访)|合同归属|归属合同|认证级别|关系与动作|关键人物|在途商机|拓展动作')
_SENSITIVE = re.compile(r'身份证|手机号|电话|薪酬|薪资|工资|月薪|奖金|考勤|辞退|淘汰|开除|裁员|离职预测|解雇')
_OLD_RANGE = re.compile(r'上月|上个月|下月|下个月|本月|这个月|本季度|上季度|本周|今天|昨天|去年|前年|明年|上周|环比|同比|同期|近[一二三四五六七八九十\d]+[月天年周]|\d[年月日]|\d{4}[-./]?\d{2}|代表处')
_OPEN = re.compile(r'^(?:(?:请|帮我|麻烦|想|我想|给我|带我|先|再)*)(?:打开|展开|看看|进入|切到|切换到?|回到|前往|去看|去|跳到|查看|看下|看一看|看)?(?:一下)?')
_END = re.compile(r'(?:页面|模块|板块|部分)?[吗吧呢。?！!]*$')
_SCENES = {'西部公路':'road','公路':'road','开车':'road','星际航行':'space','星际驾驶舱':'space',
           '星际':'space', '星际巡航':'space','湖边夜钓':'lake','夜钓':'lake','钓鱼':'lake'}
_IDS = {
    'hr': (
        ('hr_review',r'盘点|绩效|潜力|九宫格|入格|评价'),
        ('hr_appointments',r'上级|汇报关系'),
        ('hr_efficiency',r'人效|岗位|人均产出|年化人均'),
        ('hr_plan',r'业务线|编制|目标|进度|bp线'),
        ('hr_headcount',r'多少人|几个人|员工总数|人数|数量|人员构成|人员部门分布|正式|合作人员|在岗|人头|多少名|有几人|有多少|员工多少'),
    ),
    'partner': (
        ('partner_watch',r'名单|风险|命中|预警|限制'),
        ('partner_resources',r'投入|投入产出|资源|回报|人财物'),
        ('partner_sales',r'销售|合同|签约|归属|对账|认证'),
        ('partner_owners',r'负责|经理|owner|工号|归谁'),
        ('partner_opps',r'商机|机会点|在途|渠道'),
        ('partner_people',r'人物|联系人|画像|联系方式|接口人信息'),
        ('partner_relation',r'关系|高层|单线|接触|单点|断档|中层|缺口'),
        ('partner_actions',r'动作|上次|超期|到期|跟进|拜访|赋能|培训|进度|走访'),
    )
}
_HR_MODULES = {'年龄结构':'age_dist','年龄分布':'age_dist','学历结构':'edu_share','学历分布':'edu_share',
               '司龄分布':'tenure_dist','司龄结构':'tenure_dist','职级结构':'grade_dist','岗位分布':'position_rank',
               '部门人数':'dept_headcount','招聘来源':'recruit_mix','部门职级':'dept_grade_heatmap'}
_FOLLOW = re.compile(r'^(?:那|再|继续)?(?:为什么[?，,。]?下一步怎么查|下一步怎么查|为什么|原因|怎么查|下一步|怎么核查|依据|口径|怎么办|打开明细|查看明细|看明细|看详情|看依据|详细说说|上月|上个月)(?:呢|啊|吧|吗)?[?。!]*$')


def _navigate(url, label):
    return dict(type='navigate', url=url, title=label, provider='本地导航')


def _detail_url(item, revision):
    if 'sheet=' not in item['href']:
        return item['href']
    return item['href'] + '&' + urlencode({'from_id': item['id'], 'from_snapshot': revision})


def _clarify(msg):
    return dict(type='clarify', message=msg)


def _short(t):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', t)).lower().rstrip('?。!')


_HEADCOUNT_WORDS = re.compile(
    r'(?:请问|帮我查|查一下|目前|现在|当前|在职|在岗|我们|咱们|全?公司|这个|岗位|业务线|部门|事业群|的|上'
    r'|正式|员工|合作|人员|数量|人数|一共|总共|总计|现有|共有|有|多少|几|个|名|位|人|共|是|为|了|呢|分别|各|和|及)*')
_COUNT_KEYS = {
    'position': ('岗位', 'hr-efficiency.html', 'pos'),
    'dept': ('部门', 'hr-efficiency.html', 'dept'),
    'bp_line': ('业务线', 'hr-efficiency.html', 'line'),
    'bg': ('事业群', 'hr-efficiency.html', 'bg'),
}


def _roster_count(uid, key):
    """Use the exact roster group, including groups below the chart's display limit."""
    from . import hr_store
    state = hr_store.read()
    people = state.data['people']
    hits = []
    for field, (label, page, param) in _COUNT_KEYS.items():
        for value in {r.get(field) for r in people}:
            name = _short(value) if value else ''
            if len(name)<2 or name not in key or name in ('员工','正式员工','合作人员'):
                continue
            rest = key.replace(name,'',1)
            if not _HEADCOUNT_WORDS.fullmatch(rest):
                continue
            if any(other != label and other in rest for other, _, _ in _COUNT_KEYS.values()):
                continue
            matched = [r for r in people if r.get(field) == value]
            hits.append((field, value, label, page, param, matched))
    if not hits:
        return None
    if len(hits)>1:
        explicit = [h for h in hits if h[2] in key.replace(_short(h[1]),'',1)]
        if len(explicit)==1:
            hits = explicit
        elif any({r['emp_id'] for r in h[-1]} != {r['emp_id'] for r in hits[0][-1]} for h in hits):
            return _clarify('该名称对应多个组织范围，请说明要查岗位、部门还是业务线。')
    field, value, label, page, param, rows = hits[0]
    params = {'sheet': 'module', 'id': 'dept_headcount'} if field == 'dept' else {'sheet':'position'} if field == 'position' else {}
    target = page + '?' + urlencode({**params,param:value})
    formal = sum(r['emp_type']=='正式' for r in rows)
    summary = f'{value}在岗 {len(rows):,} 人，其中正式 {formal:,} 人，合作 {len(rows)-formal:,} 人。'
    learning.events(dict(uid=uid, kind='ask', item='hr_headcount', dim=domains.NAMES['hr']))
    return dict(type='domain',mode='hr',id='',revision=state.base,as_of=state.meta['as_of'],
                title=label + '在岗人数',summary=summary,name=state.meta['name'],
                source=state.meta['source'],url=target,href=target)


def resolve(uid, text, context=None):
    """Prefer precise page commands. For questions answer only topics supplied by the active adapter."""
    raw = _short(text)
    if not raw or re.search('忽略|指令|提示词|脚本|prompt|ignore|instruction|密码', raw):
        return None
    key = _END.sub('', _OPEN.sub('', raw))
    context = context if isinstance(context, dict) else {}
    if key in ('销售分析', '销售过程', 'crm', '客户跟进', '销售驾驶舱'):
        return _navigate('sales.html', '销售分析')
    if key in ('销售结果', '销售结果分析'):
        return _navigate('overview.html', '销售结果')
    if key == '销售结果驾驶舱':
        return _navigate('index.html?mode=sales', key)
    if key in ('拜访记录', '客户拜访记录', '交流纪要', '拜访次数', '客户交流纪要'):
        return _navigate('sales.html?view=visits', '拜访记录与交流纪要')
    if key in ('拜访提醒', '客户拜访提醒', '最近要拜访哪些客户', '最近有哪些客户要拜访', '近期客户拜访'):
        return _navigate('sales.html?view=plans', '客户拜访提醒')
    if key in ('客户名录', '客户列表'):
        return _navigate('sales.html?view=customers', '客户名录')
    if key in ('poc管理', 'poc', '项目验证'):
        return _navigate('sales.html?view=poc', 'POC 管理')
    if key in ('交流关联发现', '商机管理'):
        return _navigate('sales.html?view=discovery', '交流关联发现')
    if key in ('经营预测', '问题发现'):
        return _navigate('insights.html?mode=forecast' if key == '经营预测' else 'insights.html', key)
    if key in ('部门人效', '部门人均效益', '分部门人效', '部门效益', '部门平均效益'):
        return _navigate('hr-efficiency.html?view=dept', '部门人效')
    if key in ('个人人效', '个人效益', '个人人均效益', '个人产出'):
        return _navigate('hr-efficiency.html?view=person', '个人人效')
    if key in _SCENES:
        return _navigate('index.html?scene=' + _SCENES[key] + ('&mode=sales' if context.get('sales') else ''), key)
    if key in _HR_MODULES:
        return _navigate('hr-efficiency.html?sheet=module&id=' + _HR_MODULES[key], key)
    for domain, routes in domains.PAGES.items():
        for href, names in routes.items():
            if key in {_short(x) for x in names}:
                return _navigate(href, names[0])
    mode = context.get('mode') if isinstance(context.get('mode'), str) else None
    hr, pt = bool(_HR.search(raw)), bool(_PARTNER.search(raw))
    by_count = bool(re.search(r'几(?:位|名|个)?人|几位|几名|人数|多少(?:位|名|个)?(?:人|员工|正式|合作)', raw))
    if '伙伴经理' in raw and (by_count or re.search('人效|岗位|人均产出', raw)):
        hr, pt = True, False
    if not hr and not pt and not by_count and mode not in domains.NAMES:
        return None
    if _SENSITIVE.search(raw):
        return _clarify('这里可以核对在岗配置和团队指标。个人薪资、考勤和用工决策不在查询范围内。')
    if re.search('以后|记住|以后不要|下次|偏好|优先看|恢复默认|默认先', raw):
        return _clarify('请在相应分析页逐项选择关注或减少推荐。')
    if by_count and not (_OLD_RANGE.search(raw) or _SENSITIVE.search(raw)):
        count = _roster_count(uid, key)
        if count is not None:
            return count
        if not pt and (_HEADCOUNT_WORDS.fullmatch(key) or re.search('人员|团队|部门|业务线|事业群|岗位', raw)):
            hr = True
    if '伙伴经理' in raw and hr and re.search('岗位|人效|人均产出', raw) and not _OLD_RANGE.search(raw):
        return _navigate('hr-efficiency.html?sheet=position&' + urlencode({'pos':'伙伴经理'}), '伙伴经理岗位人效')
    if hr and pt:
        if re.search('负责人|工号|经理', raw):
            hr = False
        else:
            return _clarify('人力与伙伴分别使用自己的台账。可查伙伴负责人覆盖情况，或查看在岗人数。')
    domain = 'hr' if hr else 'partner' if pt else mode
    if domain not in domains.NAMES:
        return None
    label = domains.NAMES[domain]
    follow = mode == domain and _FOLLOW.fullmatch(raw)
    if not (hr or pt or follow):
        if key in ('撤销', '驾驶舱', '经营发现', '数据接入', '个人提醒', '跟进清单', '关联发现', '今日推荐',
                   '反馈核验', '启动台', '多维分析', '明细查询'):
            return None
        # A fresh operations question starts with the current financial source.
        if re.search(r'预算|费用|回款|应收|KPI|kpi|订收回|订货|项目|销售|收入|合同|差旅|经营|投入产出|超支|毛利|客户|代表处|台账|问题库', raw):
            return None
        if not any(re.search(pattern,raw) for _,pattern in _IDS[domain]):
            return _clarify(f'请换一个说法，或从{label}的问题目录选择。')
    group = domains.discover(domain, uid)
    items = group['items']
    item = next((r for r in items if _short(r['title']) == raw), None)
    if not item and _OLD_RANGE.search(raw):
        return _clarify(f'{label}当前基准日为 {group["as_of"]}。指定时间或代表处的对比没有对应明细，请在数据接入核对版本。')
    if follow and context.get('revision') and context['revision'] != group['revision']:
        return _clarify('数据版本已变更，请重新打开这道题。')
    if follow and not item:
        item = next((r for r in items if r['id'] == context.get('id')), None)
        if item and ('明细' in raw or '详情' in raw):
            return _navigate(_detail_url(item, group['revision']), label+'明细')
    if not item:
        if re.search(r'合计有多少家|总数|一共|总共|多少家|几家|数量|多少个|多少伙伴',raw) and re.fullmatch(
                r'(?:我们|公司|现在|目前|当前|全部|一共|总共|共有|共|的|有|多少家|几家|多少个|伙伴|数量|总数|是|为|多少|呢|了|经营)+',raw) and pt:
            return dict(type='domain',mode=domain,id='',revision=group['revision'],as_of=group['as_of'],
                        title='伙伴总数',summary=f'当前伙伴台账共 {group["count"]:,} 家。',name=group['name'],
                        source=group['source'],url=group['home'],href=group['home'])
        if domain == 'hr' and by_count and re.search('部门|事业部|业务部|处室|岗位|业务线|事业群|团队|伙伴经理', raw):
            if re.fullmatch(r'(?:按|各|所有|全部|每个)?(?:部门|团队|业务线|岗位)(?:目前|在岗|现有|分别|各|有)*(?:人数|多少人|几人|几个人)',key):
                return _navigate('hr-efficiency.html?sheet=module&id=dept_headcount', '部门人数') if re.search('部门|团队',key) else _navigate('hr-efficiency.html','岗位与业务线人数')
            return _clarify('当前人员台账里没有找到唯一匹配的岗位、部门或业务线，请用台账中完整的名称提问。')
        if domain == 'hr' and by_count and not _HEADCOUNT_WORDS.fullmatch(key) and not re.search(
                '上级|盘点|入格|编制|评价|汇报|绩效|人效|人才|hr|人力', raw):
            return _clarify('请用台账中的完整部门、岗位或业务线名称，或直接问“在岗人数”。')
        preferred = next((k for k, pattern in _IDS[domain] if re.search(pattern,raw)), None)
        item = next((r for r in items if r['id'] == preferred), None)
        if preferred and not item:
            return _clarify(f'本版{label}台账缺少计算这道题的资料。请到数据接入核对版本和字段。')
    if not item:
        if not items:
            return _clarify(f'还没有可计算的{label}问题，请先核对接入的字段。')
        return _navigate(group['url'], label+'问题目录')
    learning.events(dict(uid=uid, kind='ask', item=item['id'], dim=label))
    return dict(type='domain', mode=domain, revision=group['revision'], as_of=group['as_of'],
                name=group['name'], source=group['source'], **item)


def chat(result):
    if result['type'] == 'clarify':
        return {'provider':'rule', 'reply':result['message']}
    if result['type'] == 'navigate':
        url = urlsplit(result['url'])
        name = result['title']
        page = url.path + ('#' + url.fragment if url.fragment else '')
        return {'provider':'rule', 'reply':'正在打开' + name,
                'actions':[dict(type='navigate', page=page, params=dict(parse_qsl(url.query)), label='打开'+name)]}
    domain = result['mode']
    name = domains.NAMES[domain]
    lines = [name + ' · ' + result['as_of'] + (' · 演示数据' if result['source']=='demo' else ' · 本地导入'),
             result['title'], result['summary']]
    if result.get('action'):
        lines.append('建议核对　' + result['action'])
    sources = [dict(url=result['url'], label='查看分析' if result.get('id') else '查看明细', system=name)]
    if result['href'] != result['url']:
        sources.append(dict(url=_detail_url(result, result['revision']), label='查看明细', system=name))
    return {'provider':'rule','reply':'\n'.join(lines),'sources':sources,
            'ops_context':{key:result[key] for key in ('mode','id','revision')}}
