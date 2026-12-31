"""Project task plans, append-only trial history and current acceptance evidence."""
from collections import defaultdict
from datetime import date
from decimal import Decimal
import re

from . import poc_survey
from .poc_fields import CATEGORIES, EXECUTION

MEASURED = dict(measured='load', actual_ttft='delay', actual_speed='throughput',
                actual_quality='accuracy', matched='comparable', basis='report')
ID = re.compile(r'[\w./-]{1,64}')


def history(obj):
    groups = defaultdict(list)
    for attempt in obj['attempts']:
        groups[attempt['task_ref']].append(attempt)
    return groups


def measured(scene, trial):
    return {**scene, **{key:trial[field] for key,field in MEASURED.items()}}


def effective_scenes(obj):
    groups = history(obj)
    latest = {t['target_scene']:groups[t['task_id']][-1]
              for t in obj['tasks'] if t['target_scene'] and groups[t['task_id']]}
    return [measured(s,latest[s['scene_id']]) if s['scene_id'] in latest else s for s in obj['scenes']]


def validate(obj, old, today):
    r = obj['run']
    tasks = {t['task_id']: t for t in obj['tasks']}
    if len(tasks)!=len(obj['tasks']):
        raise ValueError('同一项目的任务编号不能重复')
    scenes = {s['scene_id']:s for s in obj['scenes'] if s['scene_id']}
    if len(scenes)!=sum(bool(s['scene_id']) for s in obj['scenes']):
        raise ValueError('同一项目的场景编号不能重复')
    used = set()
    for k,t in tasks.items():
        if not ID.fullmatch(k) or not t['task_name'] or not t['target']:
            raise ValueError('任务需填写有效编号、任务名称与验收要求')
        key = t['target_scene']
        if key:
            if key not in scenes or key in used:
                raise ValueError('关联场景必须存在，同一场景的量化实测只能归属一项任务')
            used.add(key)
    selected = set(r['categories'].split('、')) | {t['category'] for t in tasks.values()}
    r['categories'] = '、'.join(c for c in CATEGORIES if c in selected)
    if old:
        if obj['attempts'][:len(old['attempts'])] != old['attempts']:
            raise ValueError('实测历史仅可追加，请保留原始记录并登记复测')
        prior = history(old)
        for t in old['tasks']:
            key = t['task_id']
            if not prior[key]:
                continue
            if key not in tasks or any(t[k]!=tasks[key][k] for k in t if k not in ('assignee','due_on')):
                raise ValueError('已有实测，不能删除任务或改写验收条件，请新建任务')
            if t['target_scene']:
                original = next(s for s in old['scenes'] if s['scene_id']==t['target_scene'])
                if scenes[t['target_scene']]!=original:
                    raise ValueError('已有实测，不能改写历史场景与目标，请另建场景')
        if len(obj['attempts'])>len(old['attempts']) and r['stage'] not in EXECUTION:
            raise ValueError('请先确认投入并将项目推进至测试中')
    groups = history(obj)
    for key, trials in groups.items():
        if key not in tasks:
            raise ValueError('实测所属任务编号不存在')
        last = r['start']
        for i,a in enumerate(trials):
            if not a['tested_on'] or not a['observed'] or not a['operator']:
                raise ValueError('每次实测需填写实测日期、测试人及结果')
            if a['tested_on'] < last or a['tested_on'] > today:
                raise ValueError('请按测试时间顺序追加，日期不能早于测试开始日或晚于今天')
            last = a['tested_on']
            if i and not a['change']:
                raise ValueError('复测需记录整改内容或复测原因')
            sid = tasks[key]['target_scene']
            if sid and a['judgment']=='通过':
                checks = poc_survey.compare(measured(scenes[sid],a))
                if checks['checks'] and checks['status']!='已达标':
                    raise ValueError('关联场景的目标未达标或口径待核，不能登记通过')
            if not sid and any(a[k] for k in ('load','delay','throughput','accuracy')):
                raise ValueError('请先关联相应业务场景再填写量化实测')
    if obj['attempts']:
        if r['decision']!='同意投入' or r['stage'] not in EXECUTION | {'已暂停','已终止'}:
            raise ValueError('开展测试前需同意投入，并推进项目阶段至测试中')
        if r['finished'] and r['finished'] < max(a['tested_on'] for a in obj['attempts']):
            raise ValueError('技术结论日期不能早于最新测试，复测后请重新验收')
    if r['result']!='待验证' and r['stage'] in ('已暂停','已终止') and (
            not old or (old['run']['result'],old['run']['finished']) != (r['result'],r['finished'])):
        raise ValueError('暂停或终止项目只能保留已有技术结论，不能新增验收')
    if r['result']=='有条件通过' and not r['reason']:
        raise ValueError('请填写有条件通过的依据与遗留问题')


def progress(obj, today):
    groups = history(obj)
    lines = []
    for t in obj['tasks']:
        trials = groups[t['task_id']]
        current = trials[-1]['judgment'] if trials else '待测试'
        late = bool(t['due_on'] and t['due_on'] < today and current!='通过')
        lines.append(dict(key=t['task_id'], first=trials[0]['judgment'] if trials else '',
                          count=len(trials), current=current, overdue=late, critical=t['critical']=='是'))
    tested = sum(bool(x['count']) for x in lines)
    passed = sum(x['current']=='通过' for x in lines)
    critical = sum(x['critical'] and x['current']!='通过' for x in lines)
    failed = sum(x['current']=='未通过' for x in lines)
    advice = ('待制定任务' if not lines else '关键任务待通过' if critical else
              '可提交技术验收' if passed==len(lines) else '非关键任务待核对')
    return dict(items=lines, total=len(lines), tested=tested, passed=passed, failed=failed,
                critical=critical, overdue=sum(x['overdue'] for x in lines),
                attempts=len(obj['attempts']), repeats=len(obj['attempts'])-tested, advice=advice)


def acceptance_problem(obj, progress, survey, today):
    """Use the same evidence gate for new decisions and pre-existing ledger entries."""
    r = obj['run']
    if r['result'] == '待验证':
        return ''
    if r['decision'] != '同意投入' or r['stage'] not in EXECUTION | {'已暂停', '已终止'}:
        return '登记技术结论前须同意投入并进入测试阶段'
    if not r['finished'] or r['finished'] > today or r['finished'] < r['start'] or any(
            trial['tested_on'] > r['finished'] for trial in obj['attempts']):
        return '请核对实际验证日与最近一次实测日期'
    if r['result'] not in ('通过', '有条件通过'):
        return ''
    if progress['total']:
        if progress['critical'] or (r['result']=='通过' and progress['passed'] != progress['total']):
            return '关键任务必须全部通过，非关键任务有缺口时请登记有条件通过并注明依据'
        if not progress['passed']:
            return '请先补充通过的任务实测记录'
    elif not survey['passed'] and not any(
            m['criteria'] and m['agreed']=='是' and m['ours'] and m['verdict']=='通过' for m in obj['tests']):
        return '没有验收实测依据，请补充任务实测、达标场景或已确认标准的单项实测'
    if r['result']=='通过':
        if any(s['checks'] and s['status']!='已达标' for s in survey['scenarios']):
            return '存在未达标或待核验的量化场景，请补充同口径实测后再登记通过'
        if any(m['verdict']=='未通过' for m in obj['tests']):
            return '存在未通过的验收指标，请核对实测结论'
    return ''


def stats(records, rows, deals):
    tasks = [t for o in records for t in o['progress']['items']]
    trials = [t for t in tasks if t['count']]
    tested = [o for o in records if o['run']['result']!='待验证' and not o['acceptance_problem']]
    costs = [o['actual'] for o in records if o['actual'] is not None and not o['unreported']]
    periods = [(date.fromisoformat(o['run']['finished'])-date.fromisoformat(o['run']['start'])).days
               for o in tested if o['run']['stage']=='已完成' and o['run']['start']]
    closed = [d for d in rows if d['outcome']!='open']
    won = sum(d['outcome']=='won' for d in closed)
    accepted = [d for d in closed if d['passed']]
    amounts = [d['amount'] for d in rows if d['amount'] is not None]
    budgets = {o['run']['deal']:o['terms']['budget'] for o in records if o['terms']['budget']}
    return dict(projects=len(records), customers=len({deals[d['deal']]['customer'] for d in rows}),
                deals=len(rows), amount=sum(amounts) if amounts else None, known=len(amounts),
                budget=sum(int(Decimal(b)*100) for b in budgets.values()) if budgets else None,
                budgets=len(budgets), tasks=len(tasks), attempts=sum(t['count'] for t in tasks),
                repeats=sum(t['count']-1 for t in trials), tested=len(trials),
                first_pass=sum(t['first']=='通过' for t in trials), repeated=sum(t['count']>1 for t in trials),
                passed=sum(o['verified_pass'] for o in tested), verdicts=len(tested),
                unverified=sum(bool(o['acceptance_problem']) for o in records),
                won=won, closed=len(closed), technical_closed=len(accepted),
                technical_won=sum(d['outcome']=='won' for d in accepted),
                mean_days=sum(periods)/len(periods) if periods else None, durations=len(periods),
                mean_cost=sum(costs)/len(costs) if costs else None, complete=len(costs),
                cost_per_win=sum(d['actual'] for d in closed)/won if won and all(
                    d['actual'] is not None and not d['unreported'] and d['complete'] for d in closed) else None)
