"""Evidence checks for one POC project. Never infer an acceptance decision."""
from datetime import date
from decimal import Decimal

MEASURES = (
    ('concurrency','measured','并发','路', False),
    ('ttft','actual_ttft','首字延迟 P95','ms', True),
    ('speed','actual_speed','总吞吐','token/s', False),
    ('quality','actual_quality','准确率','%', False),
)


def compare(scene):
    target, actual = scene['concurrency'], scene['measured']
    checks = []
    for key, measured, label, unit, smaller in MEASURES:
        goal, value = scene[key], scene[measured]
        if not goal and not value:
            continue
        gap = None
        if not goal:
            state = '未定目标'
        elif not value:
            state = '待实测'
        elif scene['matched'] != '是':
            state = '待核口径'
        elif key != 'concurrency' and (not target or not actual or int(actual) < int(target)):
            state = '并发未验证'
        else:
            # Negative headroom always denotes a shortfall. Accuracy uses percentage points.
            delta = (Decimal(goal)-Decimal(value)) if smaller else (Decimal(value)-Decimal(goal))
            state = '达标' if delta >= 0 else '未达标'
            gap = format(abs(delta),'f')
        checks.append(dict(key=key, label=label, unit=unit, goal=goal, value=value,
                           op='≤' if smaller else '≥', state=state, gap=gap))
    states = {c['state'] for c in checks}
    status = ('未达标' if '未达标' in states else '已达标' if states == {'达标'} else '待核验')
    return dict(status=status, checks=checks)


def assess(obj, today):
    r,t = obj['run'],obj['terms']
    findings = []
    def add(title, note, page, urgent=False):
        findings.append(dict(title=title,note=note,page=page,urgent=urgent))
    scenarios = [compare(s) for s in obj['scenes']]
    if not r['categories'] or not r['focus']:
        add('测试范围待补','明确测试类别和决定客户验收的关键指标。','project')
    if r['contacted']!='是':
        add('前期沟通待核对','请销售与业务部门确认测试目标，核对商机交流记录。','project')
    if t['impact']=='待核实':
        add('采购关联待核实','向采购决策人确认测试结果是否影响采购，以及哪些指标必须达标。','project')
    if not (t['owner'] or t['sales']) or not (r['manager'] or t['pm']):
        add('对接人待补','请列明销售和产品经理两位对接人。','project')
    if not t['purchase']:
        add('采购日期待确认','向采购决策人确认预计采购日，签约日另行记录。','project')
    else:
        if (t['window'] and t['purchase'] < t['window']) or (t['deadline'] and t['purchase'] > t['deadline']):
            add('采购日超出窗口','请核对窗口起止日和预计采购日。','project',True)
        if t['expires'] and t['purchase'] > t['expires']:
            add('采购前预算到期','请复核预算续期或新的采购安排。','project',True)
        if r['end'] > t['purchase'] and r['result']=='待验证':
            add('测试晚于采购','当前测试排期无法在采购前交付结果，请重新安排验收。','project',True)
        elif r['result']=='待验证' and t['purchase'] < today:
            add('已过预计采购日','尚未记录技术结论，请更新采购进展。','project',True)
    facility = {'power':'供电','cooling':'机柜与散热','network':'网络'}
    if '远程' in r['support_mode']:
        facility['access'] = '远程授权'
    missing = [label for k,label in facility.items() if r[k]=='不满足']
    if r['site'] in ('部分支持','不支持') or missing:
        add('现场条件有缺口',('、'.join(missing) or '现场设施')+'待解决，请明确整改负责人和到位时间。','site',True)
    elif r['site']=='待确认' or '远程' in r['support_mode'] and r['access']!='满足':
        add('环境待核对','复核现场条件和远程授权后再约定测试时间。','site')
    if r['support_mode']=='待确认':
        add('支持方式待定','确认远程、现场或两者结合。','site')
    if '性能' in r['categories'] and not obj['hardware']:
        add('缺少测试配置','记录设备型号、加速卡和软件栈，便于复测。','site')
    if any(r[k]=='是' for k in ('tuning','knowledge','algorithm')) and r['dataset']!='已就绪':
        add('数据准备待核对','核对训练样本或知识来源、数据授权和独立评测集。','site',r['dataset']=='未就绪')
    if not obj['scenes'] or any(not s['department'] or ('性能' in r['categories'] and not s['concurrency']) for s in obj['scenes']):
        add('场景调研待补','按部门记录实际场景。性能测试另填目标并发，部门峰值不直接累加。','scenes')
    failed = sum(item['status']=='未达标' for item in scenarios)
    incomplete = sum(item['status']=='待核验' for item in scenarios)
    if failed:
        i = next(i for i,s in enumerate(scenarios) if s['status']=='未达标')
        gaps = []
        for c in scenarios[i]['checks']:
            if c['state']=='未达标':
                unit = '个百分点' if c['key']=='quality' else c['unit']
                direction = '超出' if c['op']=='≤' else '还差'
                gaps.append(f"{c['label']}{direction} {c['gap']} {unit}")
        note = obj['scenes'][i]['scene']+'的'+'，'.join(gaps)+'。'
        if failed>1:
            note += f'另有 {failed-1} 个场景需复测。'
        add('实测存在缺口',note,'tasks',True)
    if any(item['status']=='待核验' and item['checks'] for item in scenarios):
        add('实测证据待补',f'{incomplete} 个场景缺少可比结果。请核对样本、负载和测试条件。','scenes')
    for rival in obj['rivals']:
        if rival['satisfaction']=='不满意':
            add('竞品反馈待验证',rival['vendor']+' · '+(rival['edge'] or '请把客户不满意的具体原因转成同口径的对照测试，留存依据。'),'rivals')
    if any(c['source']=='待核实' for c in obj['rivals']) or (t['competitor'] and not obj['rivals']):
        add('竞品信息待核实','补记对手交付、实测结果、客户评价及信息来源。','rivals')
    findings.sort(key=lambda f:not f['urgent'])
    return dict(scenarios=scenarios, findings=findings, failed=failed, incomplete=incomplete,
                passed=sum(c['status']=='已达标' for c in scenarios),
                days=(date.fromisoformat(t['purchase'])-date.fromisoformat(today)).days if t['purchase'] else None)


def recommendation(obj):
    """Explain the next decision with observable reasons. Never alter the user's decision."""
    r,t,p = obj['run'],obj['terms'],obj['progress']
    flags = obj['flags']
    if obj['acceptance_problem']:
        return ('核对验收依据', obj['acceptance_problem'])
    if r['stage'] in ('已完成','已终止'):
        return ('跟踪商业结果' if r['stage']=='已完成' else '复盘终止原因',
                r['next'] or '复核客户反馈、资源释放和最终商机结果。')
    if r['stage']=='已暂停' or t['tracking']=='暂停跟进' or r['decision'] in ('暂缓','不予投入'):
        return ('暂缓新增投入',r['next'] or '请先核实恢复条件和下一次跟进日期。')
    if p['failed'] or obj['survey']['failed']:
        return ('先处理测试缺口','按未通过项核对测试条件，记录整改原因后复测。')
    blocked = [x for x in flags if x in ('现场条件有缺口','数据准备待核对','资源排期重叠','预算低于商机金额',
        '测试晚于采购','采购前预算到期','采购日超出窗口','已过预计采购日','采购窗口已过','预计增量收益为负')]
    if blocked:
        return ('建议暂缓新增投入','请先处理'+'、'.join(blocked)+'。')
    if p['total'] and p['passed']==p['total']:
        return ('建议安排验收','已建任务均通过，请核对客户认可和采购条件。')
    missing = [label for label,ok in [('前期沟通',r['contacted']=='是'),('预计采购日',t['purchase']),
        ('预算审批',t['approval']=='已批准' and t['budget']),('资金落实',t['funded']=='已落实'),
        ('采购关联',t['impact']=='是'),('验收任务',p['total']),('资源测算',obj['planned'] is not None)] if not ok]
    if missing:
        return ('建议补充调研','请核实'+'、'.join(missing)+'。')
    if not flags and t['project_level'] in ('战略','核心') and t['account_level'] in ('战略','核心'):
        return ('建议优先评估投入','客户与项目均为战略或核心等级，审批与测试计划已登记。')
    return ('建议按计划推进','按任务和支持需求核对排期，投入仍需负责人确认。')
