"""POC costs in cents, with one commercial exposure per opportunity."""
from collections import defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from statistics import median

from .poc_fields import STAGES
from . import poc_survey, poc_tasks


def rounded(number):
    return int(number.quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def cost(item, actual):
    quantity, rate = ('used', 'price') if actual else ('plan', 'rate')
    return rounded(Decimal(item[quantity])*Decimal(item[rate])*100) if item[quantity] else None


def calculate(obj, today):
    r, t = obj['run'], obj['terms']
    lines, tests = obj['resources'], obj['tests']
    planned = sum(cost(l, False) for l in lines) if lines else None
    booked = [cost(l, True) for l in lines if l['used']]
    actual = sum(booked) if booked else None
    if max(planned or 0, actual or 0) > 10**14:
        raise ValueError('资源金额过大，请核对数量和单价')
    progress = poc_tasks.progress(obj,today)
    effective = poc_tasks.effective_scenes(obj)
    survey = poc_survey.assess(dict(obj, scenes=effective),today)
    for original,s,c in zip(obj['scenes'],effective,survey['scenarios']):
        c['basis'] = s['basis']
        c['source'] = ('最近一次任务实测' if original is not s else '历史场景实测'
                       if any(s[k] for k in ('measured','actual_ttft','actual_speed','actual_quality')) else '调研目标')
    flags = [f['title'] for f in survey['findings'] if f['urgent']]
    problem = poc_tasks.acceptance_problem(obj, progress, survey, today)
    if problem:
        flags.insert(0, '验收依据待核对')
    if progress['overdue']:
        flags.append('任务逾期')
    if progress['failed']:
        flags.append('关键任务未通过' if any(t['critical'] and t['current']=='未通过'
                    for t in progress['items']) else '非关键任务未通过')
    if any(l['kind']=='设备' and not l['returned'] and l['to_day'] and l['to_day']<today
           and r['release']!='已释放' for l in lines):
        flags.append('设备归还逾期')
    if t['approval'] != '已批准' or not t['budget'] or Decimal(t['budget']) == 0:
        flags.append('预算未确认')
    elif t['amount'] and Decimal(t['budget']) < Decimal(t['amount']):
        flags.append('预算低于商机金额')
    if t['funded'] != '已落实':
        flags.append('资金待落实')
    if t['expires'] and t['expires'] < max(today, t['window'], t['sign']):
        flags.append('预算有效期不足')
    if not t['window'] or not t['deadline']:
        flags.append('采购窗口不完整')
    elif t['deadline'] < today:
        flags.append('采购窗口已过')
    elif t['sign'] and not t['window'] <= t['sign'] <= t['deadline']:
        flags.append('签约日在采购窗口外')
    if not lines:
        flags.append('未测算资源')
    if not any(m['criteria'] and m['advantage'] for m in tests):
        flags.append('缺少可验证差异')
    if not (tests or obj['tasks']) or any(m['agreed'] != '是' for m in tests):
        flags.append('验收标准待确认')
    if any(not s['lead'] or not s['due'] for s in obj['supports'] if s['state'] in ('待安排','协调中')):
        flags.append('支持安排不完整')
    if any(s['due'] and s['due'] < today for s in obj['supports'] if s['state'] in ('待安排','协调中')):
        flags.append('支持逾期')
    if r['result'] == '待验证':
        if r['end'] and r['end'] < today:
            flags.append('测试逾期')
        if t['window'] and (date.fromisoformat(t['window'])-date.fromisoformat(today)).days <= 14 and t['deadline'] >= today:
            flags.append('临近采购仍待验证')
    if planned is not None and actual is not None and actual > planned:
        flags.append('资源超支')
    if r['release'] == '使用中' and r['stage'] in STAGES[-2:]:
        flags.append('资源待释放')
    return dict(planned=planned, actual=actual, unreported=len(lines)-len(booked), flags=flags,
                acceptance_problem=problem, verified_pass=r['result']=='通过' and not problem,
                survey=survey, progress=progress)


def evaluate(terms, planned, actual):
    def value(key):
        return Decimal(terms[key]) if terms[key] else None
    amount, margin, before, after = map(value, ['amount','margin','before','after'])
    gross = rounded(amount*margin) if None not in (amount, margin) else None
    gain = None
    if None not in (gross, before, after, planned):
        gain = rounded(amount*margin*(after-before)/100) - planned
    return dict(amount=int(amount*100) if amount is not None else None,
                gross=gross, gain=gain, ratio=float(planned/(amount*100)) if amount and planned is not None else None,
                overrun=(actual-planned)/planned if planned and actual is not None else None)


def _resource_conflicts(records, today):
    """Equipment and employees are shared across offices within one workspace."""
    busy = defaultdict(list)
    for obj in records:
        r = obj['run']
        obj['conflicts'] = [[] for _ in obj['resources']]
        if r['release']!='已释放' and (r['stage'] in STAGES[3:7] or r['release']=='使用中'):
            for idx,line in enumerate(obj['resources']):
                start,end = line['from_day'] or r['start'],line['to_day'] or r['end']
                if r['release']=='使用中' and end and end<today:
                    end = today
                if (line['kind'] == '设备' or line['emp']) and not line['returned'] and start and end>=today:
                    busy[(line['kind'], line['emp'] or line['name'])].append((start,end,obj,idx))
    for group in busy.values():
        scheduled = []
        for start,end,current,idx in sorted(group,key=lambda x:x[0]):
            scheduled = [entry for entry in scheduled if entry[0]>=start]
            for _, other, other_idx in scheduled:
                if current is other:
                    continue
                for this, pos, that in ((current,idx,other),(other,other_idx,current)):
                    key = that['run']['code']
                    if key not in this['conflicts'][pos]:
                        this['conflicts'][pos].append(key)
            scheduled.append((end,current,idx))


def summary(records, deals, customers, today, *, workspace_records=None):
    _resource_conflicts(records if workspace_records is None else workspace_records, today)
    groups, employees, partners = defaultdict(list), {}, {}
    for obj in records:
        r = obj['run']
        obj.update(calculate(obj, today))
        groups[r['deal']].append(obj)
        if r['stage'] in STAGES[-2:]:
            obj['flags'] = [f for f in obj['flags'] if f in ('资源超支', '资源待释放','设备归还逾期','验收依据待核对')
                            or (f=='实测存在缺口' and r['result']=='通过')]
        if any(obj['conflicts']):
            obj['flags'].append('资源排期重叠')
    rows = []
    for code, items in groups.items():
        deal = deals[code]
        t = items[0]['terms']
        planned = sum(i['planned'] for i in items) if all(i['planned'] is not None for i in items) else None
        actual = sum(i['actual'] or 0 for i in items) if any(i['actual'] is not None for i in items) else None
        calc = evaluate(t, planned, actual)
        eligible = [o for o in items if o['run']['stage']!='已终止' and
                    (not deal['closed'] or (o['run']['finished'] or o['run']['start'])<=deal['closed'])]
        passed = bool(eligible) and all(o['verified_pass'] for o in eligible)
        active = [o for o in items if o['run']['stage'] not in STAGES[-2:] and o['run']['stage']!='已暂停']
        if deal['outcome'] == 'open':
            for o in items:
                r = o['run']
                if o['verified_pass'] and (date.fromisoformat(today)-date.fromisoformat(r['finished'])).days > 60:
                    o['flags'].append('通过超 60 天未签约')
                if o in active and calc['gain'] is not None and calc['gain'] < 0:
                    o['flags'].append('预计增量收益为负')
        weighted = None
        if (deal['outcome']=='open' and t['tracking']!='暂停跟进' and passed and
                all(o['run']['accepted']=='认可' and o['run']['stage']!='已暂停' for o in eligible)
                and t['approval']=='已批准' and t['funded']=='已落实' and t['budget'] and t['amount']
                and Decimal(t['budget']) >= Decimal(t['amount']) > 0 and t['after'] and t['sign'] >= today
                and t['window'] and t['window'] <= t['sign'] <= t['deadline']
                and (not t['expires'] or t['expires'] >= t['sign'])):
            weighted = rounded(Decimal(t['amount'])*Decimal(t['after']))
        row = dict(deal=code, outcome=deal['outcome'], partner=deal['partner'], product=deal['product'],
                   planned=planned, actual=actual, count=len(items), passed=passed, weighted=weighted,
                   complete=all(o['actual'] is not None and not o['unreported'] for o in items), tracking=t['tracking'],
                   sign=t['sign'], office=customers[deal['customer']]['office'],
                   unreported=sum(i['unreported'] for i in items), **calc)
        rows.append(row)
        def track(store, key):
            return store.setdefault(key, dict(n=0, deals=0, won=0, lost=0, cost=0, days=0, known=0))
        if deal['partner']:
            p = track(partners, deal['partner'])
            p['n'] += len(items)
            p['deals'] += 1
            p['cost'] += actual or 0
            p['known'] += int(actual is not None)
            if deal['outcome'] != 'open':
                p[deal['outcome']] += 1
        seen = set()
        for o in items:
            ids = {t['owner']} if t['owner'] else set()
            for l in o['resources']:
                if l['emp']:
                    ids.add(l['emp'])
                    if l['used']:
                        e = track(employees,l['emp'])
                        e['days'] += int(Decimal(l['used'])*100)
                        e['known'] += 1
            for eid in ids:
                e = track(employees,eid)
                e['n'] += 1
                if eid not in seen:
                    e['deals'] += 1
                    if deal['outcome'] != 'open':
                        e[deal['outcome']] += 1
                seen.add(eid)
    for obj in records:
        d = deals[obj['run']['deal']]
        obj['recommendation'] = (poc_survey.recommendation(obj) if d['outcome']=='open' else
            ('复盘成交' if d['outcome']=='won' else '复盘失单','核实商业结果、投入成本和资源释放情况。'))
    return dict(rows=rows, employees=employees, partners=partners, stats=poc_tasks.stats(records,rows,deals))


def observations(records, deals, rows):
    """Counts and denominators for the UI and optional model. No names or free text."""
    result = []
    def add(label, cohort):
        closed = [d for d in cohort if d['outcome'] != 'open']
        result.append(dict(label=label, total=len(cohort), closed=len(closed),
                           won=sum(d['outcome']=='won' for d in closed)))
    linked = {r['deal'] for r in rows}
    add('已登记 POC', rows)
    add('未登记 POC', [d for d in deals.values() if d['code'] not in linked])
    add('相关项目均技术通过', [r for r in rows if r['passed']])
    add('尚未全部技术通过', [r for r in rows if not r['passed']])
    add('技术通过但失单', [r for r in rows if r['passed'] and r['outcome']=='lost'])
    for product in sorted({r['product'] for r in rows}):
        add(product, [r for r in rows if r['product']==product])
    for label, condition in (
            ('客户认可关键指标', lambda o: o['run']['finished'] and
                o['run']['finished'] <= (deals[o['run']['deal']]['closed'] or '9999-12-31') and
                any(m['ack']=='是' and m['influence']=='是' and m['verdict']=='通过' for m in o['tests'])),
            ('预算获批且资金落实', lambda o: o['terms']['approval']=='已批准' and o['terms']['funded']=='已落实'),
            ('发生资源超支', lambda o: '资源超支' in o['flags']),
            ('发生过复测', lambda o:o['progress']['repeats']>0),
            ('已进行前期沟通', lambda o:o['run']['contacted']=='是'),
            ('未进行前期沟通', lambda o:o['run']['contacted']=='否'),
            ('现场条件有缺口', lambda o:any(f['title']=='现场条件有缺口' for f in o['survey']['findings'])),
            ('有场景实测未达标', lambda o:o['survey']['failed'] and o['run']['finished'] and
                o['run']['finished'] <= (deals[o['run']['deal']]['closed'] or '9999-12-31'))):
        codes = {o['run']['deal'] for o in records if condition(o)}
        add(label, [r for r in rows if r['deal'] in codes])
    return result


def segments(records, deals, rows):
    """Local drill-downs. Stop technical evidence at the close date, count each deal once per group."""
    dimensions = ('metric','competitor','customer','owner','partner','product','industry','region','account_level',
                  'project_level','category','application','department','support_mode','contacted','model_need',
                  'satisfaction','site','pm','scene','equipment','task','retest')
    results = {k:defaultdict(set) for k in dimensions}
    by_code = {r['deal']: r for r in rows}
    elapsed = {}
    for obj in records:
        r, t = obj['run'], obj['terms']
        d = deals[r['deal']]
        code = d['code']
        for key, value in (('customer', d['customer']), ('partner', d['partner']), ('product', d['product']),
                           ('owner', t['owner']), ('competitor', t['competitor'])):
            if value:
                results[key][value].add(code)
        for key in ('industry','region','account_level','project_level','application'):
            if t[key]:
                results[key][t[key]].add(code)
        if d['closed'] and (r['finished'] or r['start']) > d['closed']:
            continue
        if r['manager'] or t['pm']:
            results['pm'][r['manager'] or t['pm']].add(code)
        for task in obj['tasks']:
            results['task'][task['task_name']].add(code)
        for task in obj['progress']['items']:
            if task['count']:
                results['retest']['发生复测' if task['count']>1 else '仅首次测试'].add(code)
        for key in ('support_mode','contacted','site'):
            results[key][r[key]].add(code)
        for category in filter(None,r['categories'].split('、')):
            results['category'][category].add(code)
        for key,label in [('tuning','微调'),('knowledge','知识库'),('algorithm','算法开发')]:
            if r[key]=='是':
                results['model_need'][label].add(code)
        for rival in obj['rivals']:
            results['competitor'][rival['vendor']].add(code)
            results['satisfaction'][rival['satisfaction']].add(code)
        for scene in obj['scenes']:
            for key in ('department','scene'):
                if scene[key]:
                    results[key][scene[key]].add(code)
        for line in obj['hardware']:
            results['equipment'][line['device']].add(code)
        if not r['finished']:
            continue
        if by_code[code]['passed'] and r['stage']!='已终止' and r['result']=='通过' and d['outcome']=='won':
            days = (date.fromisoformat(d['closed'])-date.fromisoformat(r['finished'])).days
            elapsed[code] = min(elapsed.get(code, days), days)
        for m in obj['tests']:
            if m['verdict']=='通过' and m['ack']=='是':
                results['metric'][m['metric']].add(code)

    def describe(value, codes):
        subset = [by_code[k] for k in sorted(codes)]
        durations = [elapsed[k] for k in codes if k in elapsed]
        costs = [r['actual'] for r in subset if r['actual'] is not None]
        return dict(label=value, codes=sorted(codes), deals=len(codes), projects=sum(r['count'] for r in subset),
                    cost=sum(costs) if costs else None, covered=len(costs),
                    closed=sum(r['outcome']!='open' for r in subset), won=sum(r['outcome']=='won' for r in subset),
                    median=median(durations) if durations else None, timed=len(durations))
    return {k:sorted((describe(name,codes) for name,codes in groups.items()),
                     key=lambda r:(-r['closed'],-r['projects'],r['label'])) for k,groups in results.items()}
