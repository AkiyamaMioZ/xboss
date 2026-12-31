"""Headcount, business plans, job productivity and management follow-ups.

All amounts are reported in RMB 10,000. Measures with different meanings
remain separate. Missing figures never become zero or demo data.
"""
from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal
from functools import cached_property
from statistics import mean
from urllib.parse import urlencode

from . import hr_io

MIN_GROUP = 5
DIMENSIONS = {
    'dept': '部门', 'min_dept': '最小部门', 'position': '岗位', 'division': '分工', 'emp_type': '人员类型',
    'bg': '事业群', 'bp_line': 'BP 线', 'role': '角色', 'job_family': '职位族', 'edu': '学历',
    'grade': '个人职级', 'recruit_type': '招聘类型', 'recruit_scene': '招聘场景',
    'age_band': '年龄段', 'tenure_band': '司龄段',
}
SENIOR = 18
PERIODS = ('上上期', '上期', '本期')
PERF = ('perf_old', 'perf_prev', 'perf')
AGE = ['25 岁以下', '25–29 岁', '30–34 岁', '35–39 岁', '40–44 岁', '45 岁及以上']
TENURE = ['未满 1 年', '1–3 年', '3–5 年', '5–10 年', '10 年及以上']
UNSET = '未填'
SUPPORT = {'销售助理', '业务运营专员'}
STAGES = ['共同诊断', '对齐问题', '分工行动', '复盘调整']
CLOSED = '已闭环'


def _total(rows):
    items = list(rows)
    if not items or any(x is None for x in items):
        return None
    return round(sum(items), 6)


def _avg(values, digits=2):
    present = [x for x in values if x is not None]
    return round(mean(present), digits) if present else None


def _ratio(a, b):
    return round(a / b, 8) if a is not None and b else None


def _pct(value):
    return '—' if value is None else f'{int(value*100+0.5)}%'


def _money(value):
    if value is None:
        return '—'
    return (f'{value/10000:.2f} 亿' if value >= 10000 else f'{value:,.2f}'.rstrip('0').rstrip('.') + ' 万')


def _status(value):
    if value is None:
        return 'neutral'
    number = int(value * 100 + .5)
    return 'good' if number >= 100 else 'watch' if number >= 90 else 'risk'


def _group(rows, key):
    grouped = defaultdict(list)
    for p in rows:
        grouped[key(p)].append(p)
    return grouped


def _band(value, cuts, labels):
    return labels[sum(value >= t for t in cuts)] if value is not None else None


def _label(p, k):
    return str(p[k]) if p.get(k) is not None else UNSET


def _option(key, v):
    ordered = {'age_band': AGE, 'tenure_band': TENURE, 'edu': ['博士', '硕士', '本科', '大专及以下'],
               'emp_type': ['正式', '合作'], 'role': ['干部', '员工', '合作']}.get(key, [])
    return (v == UNSET, ordered.index(v) if v in ordered else 99, int(v) if key == 'grade' and v.isdigit() else 0, v)


def _stats(rows):
    formal = [p for p in rows if p['emp_type'] == '正式']
    ages, grades, edus = ([p[k] for p in formal if p[k] is not None] for k in ('age', 'grade', 'edu'))
    return dict(cnt=len(rows), formal=len(formal), partners=len(rows)-len(formal), n_age=len(ages),
                avg_age=_avg(ages), under35=sum(a < 35 for a in ages), n_grade=len(grades), avg_grade=_avg(grades),
                senior=sum(g >= SENIOR for g in grades), avg_tenure=_avg(p['tenure'] for p in formal),
                n_edu=len(edus), master_plus=sum(e in ('硕士', '博士', '硕士研究生', '博士研究生') for e in edus))


def _link(page, **params):
    if page in ('hr-plan', 'hr-module', 'hr-people', 'hr-roster', 'hr-review'):
        sheet = 'roster' if page == 'hr-review' else page.removeprefix('hr-')
        return dict(page='hr-efficiency.html', params=dict(sheet=sheet, **params))
    if page == 'hr-efficiency' and params.get('pos'):
        params['sheet'] = 'position'
    return dict(page=page + '.html', params=params)


def _href(link):
    return link['page'] + ('?' + urlencode(link['params'], doseq=True) if link['params'] else '')


def _combine_sources(rows, field):
    sources = {r[field] for r in rows}
    return next(iter(sources)) if len(sources) == 1 else 'mixed'


def _verdict(s):
    att, gap, hc = s['attain'], s['hc_gap'], s['hc_plan']
    if att is None:
        return dict(status='neutral', text='待补收入或目标')
    delta = int(abs(att - 1)*100+.5)
    if gap is None:
        return dict(status=_status(att), text='待补编制预算')
    over = gap > 2 and gap > hc * .03
    under = gap < -3 and -gap > hc * .05
    if att < .995 and gap >= 0:
        text = ('超编' if over else '编制已足') + f'，进度差 {delta}%'
    elif att >= .995 and under:
        text = f'缺编 {-gap} 人，已达进度'
    else:
        text = '进度相符' if not delta else f'进度{"领先" if att > 1 else "落后"} {delta}%'
    return dict(status=_status(att), text=text)


def _weighted(rows, field, weight):
    return _ratio(sum(r[field]*r[weight] for r in rows if r[field] is not None),
                  sum(r[weight] for r in rows if r[field] is not None))


class Workforce:
    """All outputs of a request are computed on one immutable version."""
    STAGES, CLOSED = STAGES, CLOSED

    def __init__(self, state):
        self.state, self.data = state, state.data
        self.as_of = state.meta['as_of']
        end = date.fromisoformat(self.as_of)
        self.months = [f'{end.year:04}{n:02}' for n in range(1, end.month+1)]
        self.period = f'{end.year} 年 ' + (f'1–{end.month} 月' if end.month > 1 else '1 月')
        self.progress = end.month / 12
        self.people, self.by_id = [], {}
        for source in self.data['people']:
            p = dict(source)
            p['age_band'] = _band(p['age'], (25, 30, 35, 40, 45), AGE)
            p['tenure_band'] = _band(p['tenure'], (1, 3, 5, 10), TENURE)
            start = (p.get('hire') or '')[:7].replace('-', '')
            p['active'] = [m for m in self.months if not start or m >= start]
            p['support'] = p['position'] in SUPPORT and p.get('target') is None and p.get('output_ytd') is None
            self.people.append(p)
            self.by_id[p['emp_id']] = p
        self.by_line = _group(self.people, lambda p: p['bp_line'])
        self.by_position = _group(self.people, lambda p: p['position'] + '@' + p['bp_line'])
        self.monthly = {eid: {r['month']: r for r in rows} for eid, rows in self.data['monthly'].items()}

    def cell(self, scope, key, field, original):
        edit = self.state.edits.get((scope, key, field))
        if edit and edit['value'] is not None:
            return dict(value=edit['value'], sys=original, source=edit['source'])
        return dict(value=original, sys=original, source='system')

    def month_values(self, p, field):
        records = self.monthly.get(p['emp_id'], {})
        return [records.get(m, {}).get(field) for m in p['active']]

    @cached_property
    def meta(self):
        options = {k: sorted({_label(p, k) for p in self.people}, key=lambda v: _option(k, v))
                   for k in DIMENSIONS}
        return dict(self.state.meta, snapshot=self.as_of, updated_at=self.as_of, period=self.period, options=options,
                    groupable=list(DIMENSIONS), fields=[dict(key=k, label=v) for k, v in DIMENSIONS.items()],
                    senior_grade=SENIOR, perf_periods=[dict(key=k, label=PERIODS[i], order=i) for i, k in enumerate(PERF)],
                    base=self.state.base)

    def structure(self, path, query):
        filters = {k: set(query[k]) for k in DIMENSIONS if query.get(k)}
        rows = [p for p in self.people if all(_label(p, k) in opts for k, opts in filters.items())]
        if path == 'kpi':
            return _stats(rows)
        if path == 'people':
            visible = ('emp_id name dept min_dept position emp_type grade age tenure edu perf_old perf_prev perf '
                       'mlt_eval eval_3y potential').split()
            return dict(rows=[{k: p[k] for k in visible} for p in rows])
        keys = [part.strip() for s in query.get('dims', []) for part in s.split(',')]
        if not 1 <= len(keys) <= 4 or len(set(keys)) != len(keys) or any(k not in DIMENSIONS for k in keys):
            raise ValueError('请选择有效的人力统计维度')
        groups = _group(rows, lambda p: tuple(_label(p, k) for k in keys))
        return dict(rows=[dict(_stats(group), **dict(zip(keys, dims))) for dims, group in groups.items()])

    @cached_property
    def goals(self):
        result = {}
        for p in self.people:
            eid = p['emp_id']
            target = self.cell('person', eid, 'target', p.get('target'))
            value = p.get('output_ytd')
            if value is None:
                value = _total(self.month_values(p, 'output'))
            actual = self.cell('person', eid, 'output_ytd', value)
            aimed = round(target['value'] * self.progress, 6) if target['value'] is not None else None
            result[eid] = dict(target=target['value'], output=actual['value'], target_src=target['source'],
                               output_src=actual['source'], progress_target=aimed, attain=_ratio(actual['value'], aimed),
                               support=p['support'], cadre=p['role'] == '干部', cells=dict(target=target, output_ytd=actual))
        return result

    @cached_property
    def line_stats(self):
        out = {}
        for line, rows in self.by_line.items():
            meta = self.data['lines'][line]
            fields = {k: self.cell('line', line, k, meta.get(k)) for k in hr_io.LINE}
            s = {k: v['value'] for k, v in fields.items()}
            formal = sum(p['emp_type'] == '正式' for p in rows)
            target, rev, hc = s['target_rev'], s['actual_rev'], s['hc_plan']
            aimed = round(target*self.progress, 6) if target is not None else None
            actions = [a for p in rows for a in self.data['actions'].get(p['emp_id'], [])]
            accountable = [p for p in rows if not p['support'] and p['role'] != '干部']
            set_count = sum(self.goals[p['emp_id']]['target'] is not None for p in accountable)
            fte = sum(len(p['active']) for p in rows)/len(self.months)
            s.update(line=line, bg=rows[0]['bg'], formal=formal, partners=len(rows)-formal,
                     target_src=fields['target_rev']['source'], actual_src=fields['actual_rev']['source'],
                     hc_src=fields['hc_plan']['source'], hc_gap=formal - hc if hc is not None else None,
                     support=False, progress_target=aimed, attain=_ratio(rev, aimed),
                     expected_per_head=_ratio(target, hc), per_head=_ratio(rev, fte * self.progress),
                     cascade=_ratio(set_count, len(accountable)), actions=dict(total=len(actions),
                     done=sum(a['status'] == '已完成' for a in actions)),
                     positioning=meta.get('positioning'), cells=fields)
            s['verdict'] = _verdict(s)
            out[line] = s
        return out

    @cached_property
    def job_stats(self):
        result = {}
        for key, rows in self.by_position.items():
            job = self.data['jobs'][key]
            p0 = rows[0]
            formal = sum(p['emp_type'] == '正式' for p in rows)
            people = [p for p in rows if p['role'] != '干部' and not p['support']]
            goals = [self.goals[p['emp_id']] for p in people]
            # Never combine dissimilar output units, even when a position title is reused.
            metrics = {p.get('metric') or '累计产出' for p in people}
            mixed = len(metrics) > 1
            fte = sum(len(p['active']) for p in rows) / len(self.months)
            fte_out = sum(len(p['active']) for p in people) / len(self.months)
            expense = _total(_total(self.month_values(p, 'expense')) for p in rows)
            actual = self.cell('output', key, 'output_ytd', _total(g['output'] for g in goals) if not mixed else None)
            expected = self.cell('expect', key, 'expected_per_head', job.get('expected_per_head'))
            labor = job.get('labor') if len(rows) >= MIN_GROUP else None
            out_src = actual['source']
            if out_src == 'system' and any(g['output_src'] != 'system' for g in goals):
                out_src = 'person'
            per_head = _ratio(actual['value'], fte_out*self.progress)
            result[key] = dict(line=p0['bp_line'], position=p0['position'], heads=formal, partners=len(rows)-formal,
                               fte=fte, fte_out=fte_out, accountable=len(people), labor=labor, expense=expense,
                               metric='多种产出口径' if mixed else next(iter(metrics), ''), mixed=mixed,
                               cadre=all(p['role'] == '干部' for p in rows), support=all(p['support'] for p in rows),
                               output=actual['value'], output_src=out_src, per_head=per_head,
                               expected=expected['value'], expected_src=expected['source'],
                               attain=_ratio(per_head, expected['value']), cells=dict(output_ytd=actual, expected_per_head=expected))
        return result

    def editable(self, scope):
        if scope == 'line':
            return [dict(key=k, label=k, group=row['bg'], values=row['cells']) for k, row in self.line_stats.items()]
        if scope in ('expect', 'output'):
            field = 'expected_per_head' if scope == 'expect' else 'output_ytd'
            return [dict(key=k, label=row['position'], group=row['line'], heads=row['heads']+row['partners'],
                         values={field: row['cells'][field]}) for k, row in self.job_stats.items()
                    if row['accountable'] and not row['mixed']]
        if scope == 'person':
            return [dict(key=p['emp_id'], label=p['name'], group=p['bp_line'], position=p['position'],
                         values=self.goals[p['emp_id']]['cells']) for p in self.people if p['role'] != '干部' and not p['support']]
        if scope == 'issue':
            return [dict(key=i['id'], values=dict(stage=self.cell('issue', i['id'], 'stage', STAGES[0])))
                    for i in self.issues()]
        raise ValueError('请选择有效的修订范围')

    def allocate(self, scope, body):
        field = 'expected_per_head' if scope == 'expect' else 'output_ytd'
        lines, pos = body.get('lines'), body.get('position')
        if (not isinstance(lines, list) or not lines or not isinstance(pos, str) or
                any(not isinstance(k, str) or k not in self.by_line for k in lines) or
                len(set(lines)) != len(lines) or 'value' not in body or body.get('field') != field):
            raise ValueError('请检查岗位、BP 线与要调整的字段')
        keys = [pos+'@'+line for line in lines if pos+'@'+line in self.job_stats]
        jobs = [self.job_stats[k] for k in keys]
        if not jobs or len({j['metric'] for j in jobs}) > 1 or any(j['mixed'] or not j['accountable'] for j in jobs):
            raise ValueError('岗位口径不一致，请分别选择各条 BP 线调整')
        if body['value'] is None:
            return [dict(key=k, field=field, value=None) for k in keys]
        try:
            value = hr_io.number(field, format(Decimal(str(body['value'])), 'f')
                                 if isinstance(body['value'], float) else str(body['value']))
        except ValueError as exc:
            raise ValueError('请输入非负的万元金额，最多保留六位小数') from exc
        vals = [j['cells'][field]['value'] for j in jobs]
        if len(jobs) > 1 and any(v is None for v in vals):
            raise ValueError('请先逐条补齐 BP 线的岗位数据，再调整汇总值')
        if scope == 'expect':
            current = _weighted(jobs, 'expected', 'fte_out')
            values = [round(value * v / current, 6) if current else value for v in vals]
        else:
            weights = vals if _total(vals) else [j['fte_out'] for j in jobs]
            cents = round(Decimal(str(value)) * 1_000_000)
            shares = [Decimal(cents) * Decimal(str(w)) for w in weights]
            total = sum(Decimal(str(w)) for w in weights)
            shares = [s / total for s in shares]
            amounts = [int(v) for v in shares]
            for i in sorted(range(len(keys)), key=lambda i: amounts[i]-shares[i])[:cents-sum(amounts)]:
                amounts[i] += 1
            values = [v/1_000_000 for v in amounts]
        return [dict(key=k, field=field, value=v) for k, v in zip(keys, values)]

    def selected(self, query):
        bg, lines = query.get('bg', []), query.get('line', [])
        return [s for s in self.line_stats.values() if (not bg or s['bg'] in bg) and
                (not lines or s['line'] in lines)]

    def plan(self, query):
        lines = self.selected(query)
        selected = query.get('sel', [''])[0]
        sel = next((s for s in lines if s['line'] == selected), None)
        totals = _total(s['target_rev'] for s in lines)
        actual = _total(s['actual_rev'] for s in lines)
        hc = _total(s['hc_plan'] for s in lines)
        formal, contractors = (sum(s[k] for s in lines) for k in ('formal', 'partners'))
        actions = sum(s['actions']['total'] for s in lines)
        done = sum(s['actions']['done'] for s in lines)
        flow = [
            ('SP', '年度目标', _money(totals), '收入计划', ''),
            ('BP', '累计收入', _money(actual), self.period, ''),
            ('BP', '进度达成', _pct(_ratio(actual, totals*self.progress if totals else None)), '按自然月折算', ''),
            ('组织', '编制预算', hc if hc is not None else '—', '正式员工', ''),
            ('组织', '实际在岗', formal + contractors, f'正式 {formal}', f'合作 {contractors}'),
            ('人', '关键动作', actions if actions else '—', '涉及各岗位', ''),
            ('人', '已经完成', _pct(_ratio(done, actions)), '已完成 / 已登记', f'{done} / {actions}' if actions else ''),
        ]
        detail = None
        if sel:
            line = sel['line']
            rec = self.data['lines'][line]
            positions = [{k: r[k] for k in ('position', 'heads', 'partners', 'attain')}
                         for r in self.job_stats.values() if r['line'] == line]
            late = [dict(action=a['action'], emp_id=p['emp_id'], name=p['name'], position=p['position'], due=a['due'])
                    for p in self.by_line[line] for a in self.data['actions'].get(p['emp_id'], []) if a['status'] == '延期']
            trend, subtotal = [], 0
            for i, month in enumerate(self.months, 1):
                if subtotal is not None and month in rec.get('by_month', {}):
                    subtotal += rec['by_month'][month]
                    cum = round(subtotal, 6)
                else:
                    subtotal = cum = None
                if month == self.months[-1]:
                    cum = sel['actual_rev']
                trend.append(dict(month=month, cum=cum, plan=round(sel['target_rev']*i/12, 6)
                                  if sel['target_rev'] is not None else None))
            gap = sel['hc_gap']
            remaining = sel['target_rev'] - sel['actual_rev'] if sel['actual_rev'] is not None and sel['target_rev'] is not None else None
            info = dict(sel, insight=sel['verdict']['text'],
                        forecast=('待补收入及年度目标' if remaining is None else '离年度目标还差 ' + _money(remaining)
                                  if remaining > 0 else '已达到年度目标'),
                        rationale='待核对编制预算' if gap is None else f'正式 {sel["formal"]} 人，预算 {sel["hc_plan"]} 人')
            detail = dict(stats=info, positions=positions, late_actions=sorted(late, key=lambda a: a['due']), trend=trend)
        return dict(lines=lines, detail=detail, flow=[dict(step=a, title=b, value=c, label=d, sub=e)
                    for a,b,c,d,e in flow], period=self.period, base=self.state.base)

    def productivity(self, query):
        """Department totals and individual performance use the same roster and personal edits."""
        view = query.get('view', ['dept'])[0]
        if view not in ('dept', 'person'):
            raise ValueError('请选择部门或个人')
        lines = {s['line'] for s in self.selected(query)}
        roster = [p for p in self.people if p['bp_line'] in lines]
        departments = _group(roster, lambda p: (p['bg'], p['dept']))
        selected = query.get('dept', [])
        rows = []
        for (bg, dept), group in sorted(departments.items()):
            if selected and dept not in selected:
                continue
            measures = []
            for p in group:
                goal = self.goals[p['emp_id']]
                excluded = '团队口径' if goal['cadre'] else '支撑岗位' if goal['support'] else ''
                months = len(p['active'])
                actual = None if excluded else goal['output']
                item = dict(metric=p.get('metric') or p['position'] + '产出', months=months,
                            output=actual, annual=_ratio(actual, months / 12),
                            target=None if excluded else goal['target'],
                            progress_target=None if excluded else goal['progress_target'],
                            attain=None if excluded else goal['attain'], excluded=excluded)
                if not excluded:
                    measures.append(item)
                if view == 'person':
                    rows.append(dict(item, bg=bg, dept=dept, line=p['bp_line'], position=p['position'],
                                     emp_id=p['emp_id'], name=p['name'], emp_type=p['emp_type']))
            if view == 'person':
                continue
            # A shared BP line does not establish the revenue attributable to each department.
            keys = {p['bp_line'] for p in group}
            shared = any(self.line_departments[k] > 1 for k in keys)
            revenue = None if shared else _total(self.line_stats[k]['actual_rev'] for k in keys)
            months = sum(len(p['active']) for p in group)
            parts = []
            for metric, items in sorted(_group(measures, lambda r: r['metric']).items()):
                output = _total(r['output'] for r in items)
                target = _total(r['progress_target'] for r in items)
                parts.append(dict(metric=metric, count=len(items), output=output, progress_target=target,
                                  annual=_ratio(output, sum(r['months'] for r in items) / 12),
                                  attain=_ratio(output, target)))
            comparable = [r['attain'] for r in measures if r['attain'] is not None]
            rows.append(dict(dept=dept, bg=bg, count=len(group), accountable=len(measures),
                             reported=sum(r['output'] is not None for r in measures),
                             comparable=len(comparable), met=sum(v >= 1 for v in comparable),
                             revenue=revenue, annual=_ratio(revenue, months / 12), shared=shared, parts=parts))
        return dict(rows=rows, period=self.period, base=self.state.base,
                    departments=sorted({dept for _, dept in departments}),
                    lines=[s['line'] for s in self.line_stats.values()
                           if not query.get('bg') or s['bg'] in query['bg']])

    @cached_property
    def line_departments(self):
        return {line: len({p['dept'] for p in group}) for line, group in self.by_line.items()}

    def efficiency(self, query):
        chosen = self.selected(query)
        scope = [s['line'] for s in chosen]
        groups = _group([j for j in self.job_stats.values() if j['line'] in scope], lambda j: j['position'])
        rows = []
        for position, jobs in groups.items():
            heads = sum(r['heads'] for r in jobs)
            partners = sum(r['partners'] for r in jobs)
            fte = sum(r['fte'] for r in jobs)
            capacity = sum(r['fte_out'] for r in jobs)
            mixed = len({r['metric'] for r in jobs}) > 1 or any(r['mixed'] for r in jobs)
            support = all(r['support'] for r in jobs)
            cadre = all(r['cadre'] for r in jobs)
            labor = _total(j['labor'] for j in jobs)
            expense = _total(j['expense'] for j in jobs)
            actual = None if mixed else _total(j['output'] for j in jobs)
            per_head = _ratio(actual, capacity * self.progress)
            expected = None if mixed or any(j['expected'] is None for j in jobs) else _weighted(jobs, 'expected', 'fte_out')
            if expected is not None:
                expected = round(expected, 6)
            rows.append(dict(position=position, metric='分线核对，口径不同' if mixed else jobs[0]['metric'],
                             heads=heads, partners=partners, fte=fte, labor=labor, labor_hidden=heads+partners < MIN_GROUP,
                             expense=expense, output=actual, per_head=per_head, expected=expected,
                             attain=_ratio(per_head, expected), mixed=mixed, cadre=cadre, support=support,
                             output_src=_combine_sources(jobs, 'output_src'), expected_src=_combine_sources(jobs, 'expected_src'),
                             roi=_ratio(actual, _total([labor, expense])), lines=jobs))
        labor = _total(r['labor'] for r in rows)
        expense = _total(r['expense'] for r in rows)
        fte = sum(r['fte'] for r in rows)
        rev = _total(s['actual_rev'] for s in chosen)
        for row in rows:
            row['weight'] = row['heads'] + row['partners']
        kpis = dict(heads=sum(r['heads'] for r in rows), partners=sum(r['partners'] for r in rows),
                    labor=labor, expense=expense, fte=fte, revenue=rev,
                    per_head_rev=_ratio(rev, fte*self.progress), roi=_ratio(rev, _total([labor, expense])),
                    attain=_weighted(rows, 'attain', 'weight'))
        return dict(rows=rows, lines=[dict(line=s['line'], bg=s['bg']) for s in self.line_stats.values()],
                    single_line=scope[0] if len(scope) == 1 else None, scope_lines=scope, period=self.period,
                    kpis=kpis, min_group=MIN_GROUP, progress=self.progress, base=self.state.base)


    def _missing_managers(self, people):
        return [p for p in people if p['role'] == '员工' and p.get('mgr_id') not in self.by_id]

    def issues(self, query=None):
        query = query or {}
        issues = []

        def add(key, title, detail, owner, link):
            step = self.cell('issue', key, 'stage', STAGES[0])['value']
            issues.append(dict(id=key, title=title, detail=detail, owner=owner, link=link, stage=step))

        for line in self.selected(query):
            name = line['line']
            link = _link('hr-plan', sel=name)
            if line['attain'] is not None and _status(line['attain']) == 'risk':
                add('plan@'+name, name+'收入落后', '进度达成 ' + _pct(line['attain']), '业务主管', link)
            if line['hc_gap'] is not None and line['hc_gap'] < -3 and -line['hc_gap'] > line['hc_plan']*.05:
                add('hc@'+name, name+'编制缺口', f'差 {-line["hc_gap"]} 人，核对需求', 'HRBP', link)
            if line['attain'] is None or line['hc_plan'] is None:
                add('missing@'+name, name+'待补计划', '核对收入、目标与编制', '经营管理', _link('hr-data', tab='line'))
            count = len(self._missing_managers(self.by_line[name]))
            if count:
                add('manager@'+name, name+'上级待核对', f'{count} 人未匹配主管', 'HRBP',
                    _link('hr-people', line=name, tag='待核对上级'))
            late = sum(a['status'] == '延期' for p in self.by_line[name]
                       for a in self.data['actions'].get(p['emp_id'], []))
            if late:
                add('actions@'+name, name+'动作延期', f'{late} 项待核对', '业务主管', link)
        return issues

    def cockpit(self, query):
        lines = self.selected(query)
        rows = [p for line in lines for p in self.by_line[line['line']]]
        formal = [p for p in rows if p['emp_type'] == '正式']
        staff = [p for p in formal if p['role'] == '员工']
        leaders = [p for p in formal if p['role'] == '干部']
        hp = self.efficiency(query)
        k = hp['kpis']
        hc = _total(s['hc_plan'] for s in lines)
        complete = [s for s in lines if s['attain'] is not None]
        goals = [self.goals[p['emp_id']] for p in staff if not p['support']]
        qualified = [g for g in goals if g['attain'] is not None]
        checked = sum(_rated(p) for p in formal)
        missing = self._missing_managers(rows)
        deadline = [a for p in rows for a in self.data['actions'].get(p['emp_id'], [])]
        done, late = (sum(a['status'] == status for a in deadline) for status in ('已完成', '延期'))
        staff_of_manager = Counter(p['mgr_id'] for p in staff if p.get('mgr_id') in self.by_id)
        hr_over = sum(s['hc_gap'] is not None and s['hc_gap'] > 2 and s['hc_gap'] > s['hc_plan']*.03 for s in lines)
        hr_below = sum(s['hc_gap'] is not None and s['hc_gap'] < -3 and -s['hc_gap'] > s['hc_plan']*.05 for s in lines)
        count_plans = sum(s['hc_plan'] is not None for s in lines)
        with_staff = sum(p['emp_id'] in staff_of_manager for p in leaders)
        on_target = sum(_status(s['attain']) == 'good' for s in complete)
        progress = _ratio(k['revenue'], _total(s['progress_target'] for s in lines))
        kpis = [
            dict(key='headcount', label='在岗人数', value=f'{len(rows):,}', unit='人',
                 sub=f'正式 {len(formal)} · 合作 {len(rows)-len(formal)}'),
            dict(key='hc', label='正式编制', value=f'{hc:,}' if hc is not None else '—', unit='人',
                 sub=f'已填 {count_plans} / {len(lines)} 条 BP 线'),
            dict(key='revenue', label='累计收入', value=_money(k['revenue']), sub='统计至 ' + self.as_of),
            dict(key='attain', label='收入进度', value=_pct(progress), sub='累计收入 / 进度目标', status=_status(progress)),
            dict(key='efficiency', label='人效达成', value=_pct(k['attain']), sub='按有效岗位人数加权', status=_status(k['attain'])),
            dict(key='late', label='延期动作', value=str(late) if deadline else '—', unit='项',
                 sub=f'共登记 {len(deadline)} 项' if deadline else '暂无关键动作记录'),
        ]
        bg = query.get('bg', [])

        def go(page, **params):
            return _link(page, **params, **({'bg': bg} if bg else {}))

        def metric(label, value, note, link, unit=''):
            return dict(label=label, value=value if value is not None else '—', note=note, link=link,
                        unit=unit if value is not None else '')

        def coverage(title, scores, insight):
            measured = {k: round(v*100) if v is not None else None for k, v in scores.items()}
            return dict(title=title, scores=measured, score=next(iter(measured.values())), insight=insight)

        plan, people, jobs = go('hr-plan'), go('hr-people'), go('hr-efficiency')
        org = dict(
            hrbp=dict(title='人手配置', lens='正式编制', metrics=[
                metric('在岗人数', len(rows), '含合作人员', go('hr'), '人'),
                metric('超编业务线', hr_over if count_plans else None, '多于2人且超3%', plan, '条'),
                metric('缺编业务线', hr_below if count_plans else None, '少逾3人且超5%', plan, '条')]),
            shared=coverage('业务线达标率', {
                '进度达标': _ratio(on_target, len(complete)),
                '预算已填': _ratio(count_plans, len(lines)),
                '收入已填': _ratio(sum(s['actual_rev'] is not None for s in lines), len(lines)),
            }, f'{len(complete)} 条可核对的业务线中，{on_target} 条达到进度目标'),
            mgr=dict(title='经营进度', lens='年初至今', metrics=[
                metric('收入进度', _pct(progress), '按月份折算目标', plan),
                metric('人效达成', _pct(k['attain']), '按岗位人数加权', jobs),
                metric('累计费用', _money(k['expense']), '各月报销合计', jobs)]))
        cadre = dict(
            hrbp=dict(title='管理架构', lens='按直接上级核对', metrics=[
                metric('在岗干部', len(leaders), '按台账角色', go('hr-people', role='干部'), '人'),
                metric('有直属员工', with_staff, '至少一位员工', go('hr-people', role='干部'), '人'),
                metric('上级待核对', len(missing), '未填或工号未匹配', go('hr-people', tag='待核对上级'), '人')]),
            shared=coverage('上级关联率', {
                '匹配上级': _ratio(len(staff)-len(missing), len(staff)),
                '带队干部': _ratio(with_staff, len(leaders)),
                '已填职务': _ratio(sum(bool(p.get('cadre_title')) for p in leaders), len(leaders)),
            }, '只按上级工号连接直属员工，未找到的工号留空'),
            mgr=dict(title='关键动作', lens='全团队', metrics=[
                metric('已登记', len(deadline) if deadline else None, '有明确截止日', plan, '项'),
                metric('已完成', done if deadline else None, '按记录统计', plan, '项'),
                metric('已延期', late if deadline else None, '超过截止日未完成', plan, '项')]))
        staff_block = dict(
            hrbp=dict(title='人才结构', lens='正式员工', metrics=[
                metric('正式人数', len(formal), '含干部', go('hr', emp_type='正式'), '人'),
                metric('已入格', checked, '绩效和潜力齐备', go('hr-review'), '人'),
                metric('资料待补', len(formal)-checked, '缺绩效或潜力', go('hr-roster', tier='none'), '人')]),
            shared=coverage('盘点覆盖率', {
                '完成入格': _ratio(checked, len(formal)),
                '已填潜力': _ratio(sum(p['potential'] is not None for p in formal), len(formal)),
                '已有绩效': _ratio(sum(any(p[k] for k in PERF) for p in formal), len(formal)),
            }, '缺少确认的绩效或潜力分时保留空值'),
            mgr=dict(title='目标与产出', lens='承担个人目标的员工', metrics=[
                metric('已有目标', sum(g['target'] is not None for g in goals), '按个人年度目标', people, '人'),
                metric('已有产出', sum(g['output'] is not None for g in goals), '按个人累计产出', people, '人'),
                metric('进度达成', _pct(_ratio(sum(_status(g['attain']) == 'good' for g in qualified),
                                               len(qualified))), '达标人数 / 可核对人数', people)]))
        return dict(kpis=kpis, matrix=dict(org=org, cadre=cadre, staff=staff_block),
                    issues=self.issues(query), stages=STAGES, closed=CLOSED, snapshot=self.as_of,
                    period=self.period, base=self.state.base)

    @cached_property
    def profiles(self):
        from .hr_profiles import Profiles
        return Profiles(self)


def _rated(p):
    return p['potential'] is not None and any(p[k] for k in PERF)


def summary(state):
    """Non-identifying cues shared by cockpit, data intake and analysis."""
    model = state.model
    items = []

    def item(id_, title, text, page, evidence, note, action, severity='watch', **params):
        items.append(dict(id=id_, title=title, summary=text, href=_href(_link(page, **params)), severity=severity,
                          evidence=[dict(label=k, value=str(v)) for k, v in evidence], note=note, action=action))

    count = len(model.people)
    formal = [p for p in model.people if p['emp_type'] == '正式']
    lines = [s for s in model.line_stats.values() if s['attain'] is not None and
             s['formal'] + s['partners'] >= MIN_GROUP]
    if lines:
        line = min(lines, key=lambda r: r['attain'])
        item('hr_plan', '哪条业务线的收入进度最慢？',
             f'{line["line"]}达到进度目标的 {_pct(line["attain"])}，在 {len(lines)} 条可核对的业务线中最低。',
             'hr-plan', [('累计收入', _money(line['actual_rev']) + '元'), ('进度目标', _money(line['progress_target']) + '元'),
                         ('正式在岗', f'{line["formal"]} 人'), ('编制预算', f'{line["hc_plan"]} 人' if line['hc_plan'] is not None else '未填')],
             '年度目标按统计月份折算。只比较五人及以上且目标、收入齐全的业务线。',
             '先核对收入确认时间，再对照人员配置和延期动作。', _status(line['attain']), sel=line['line'])
    else:
        item('hr_plan', '哪条业务线的收入进度最慢？', '当前没有同时满足人数与收入计划要求的业务线。', 'hr-plan',
             [('业务线', f'{len(model.line_stats)} 条'), ('可比较', '0 条')],
             '只比较五人及以上且目标、收入齐全的业务线。', '按业务线核对在岗人数和年度计划。')
    jobs = [r for r in model.efficiency({})['rows'] if r['attain'] is not None and r['weight'] >= MIN_GROUP]
    if jobs:
        job = min(jobs, key=lambda r: r['attain'])
        item('hr_efficiency', '哪个岗位的人效达成率最低？',
             f'{job["position"]}人均产出达成率 {_pct(job["attain"])}，可按业务线复核。',
             'hr-efficiency', [('在岗', f'{job["weight"]} 人'), ('年化人均', _money(job['per_head'])+'元'),
                                ('预期人均', _money(job['expected'])+'元')],
             '按在岗月数折年，岗位口径不一致、缺少预期或不足五人的组不参加比较。',
             '点开岗位，分别核对各条业务线的产出和预期。', _status(job['attain']), pos=job['position'])
    else:
        item('hr_efficiency', '哪个岗位的人效达成率最低？', '当前没有同时满足人数和口径要求的岗位。', 'hr-efficiency',
             [('岗位', f'{len({p["position"] for p in model.people})} 个'), ('可比较', '0 个')],
             '仅展示五人及以上且预期、产出完整的岗位。', '核对岗位人数、预期人均产出和实际产出。')
    item('hr_headcount', '正式员工和合作人员各有多少？',
         f'在岗 {count} 人，其中正式 {len(formal)} 人，合作 {count-len(formal)} 人。', 'hr-module',
         [('正式员工', f'{len(formal)} 人'), ('合作人员', f'{count-len(formal)} 人'),
          ('部门', f'{len({p["dept"] for p in model.people})} 个')], '按当前快照的唯一工号统计。',
         '选择部门查看人员类型构成。', 'good', id='dept_headcount')
    checked = sum(_rated(p) for p in formal)
    item('hr_review', '还有多少正式员工缺盘点评价？',
         f'{len(formal)-checked} 人缺绩效或潜力分，尚未入格。' if checked < len(formal) else
         ('正式员工均已填报绩效和潜力分。' if formal else '当前没有正式员工。'), 'hr-roster',
         [('已入格', f'{checked} 人'), ('待补充', f'{len(formal)-checked} 人')],
         '只使用台账中的评价。合作人员不纳入盘点。', '按部门检查缺失记录，与主管确认填报进度。',
         'watch' if len(formal) > checked else 'good', tier='none')
    missing = model._missing_managers(model.people)
    item('hr_appointments', '哪些团队还需核对直接上级？',
         f'{len({p["dept"] for p in missing})} 个部门有 {len(missing)} 位员工未匹配直接上级。' if missing
         else '未发现员工与直接上级的工号缺口。', 'hr-people',
         [('员工', f'{sum(p["role"]=="员工" for p in formal)} 人'), ('待核对', f'{len(missing)} 人')],
         '员工上级工号需出现在本批在岗人员表，干部和合作人员除外。',
         '核对上级工号和组织变更记录。', 'watch' if missing else 'good', **({'tag':'待核对上级'} if missing else {}))
    def chart(question, title, unit, groups, page, link, descending=True):
        if not groups:
            return
        points = []
        for name, value in sorted(groups, key=lambda r: (-r[1] if descending else r[1], r[0]))[:8]:
            points.append(dict(label=name, value=value,
                               display=(f'{value:g}%' if unit == '%' else f'{value:,} {unit}'),
                               href=_href(_link(page, **link(name)))))
        entry = next(item for item in items if item['id'] == question)
        entry['chart'] = dict(title=title, type='bar', unit=unit, points=points)

    chart('hr_plan', '业务线收入进度达成率', '%',
          [(s['line'], round(s['attain']*100, 1)) for s in lines],
          'hr-plan', lambda name: dict(sel=name), descending=False)
    chart('hr_efficiency', '岗位年化人均产出达成率', '%',
          [(r['position'], round(r['attain']*100, 1)) for r in jobs],
          'hr-efficiency', lambda name: dict(pos=name), descending=False)
    departments = _group(model.people, lambda p: p['dept'])
    groups = {k: members for k, members in departments.items() if len(members) >= MIN_GROUP}
    chart('hr_headcount', '各部门在岗人数', '人', [(name, len(members)) for name, members in groups.items()],
          'hr-module', lambda name: dict(id='dept_headcount', dept=name))
    pending = Counter(p['dept'] for p in formal if not _rated(p))
    chart('hr_review', '各部门待补盘点评价人数', '人',
          [(k, pending[k]) for k in groups if pending[k]],
          'hr-roster', lambda name: dict(tier='none', dept=name))
    unlinked = Counter(p['dept'] for p in missing)
    linked = Counter(p['dept'] for p in model.people if p['role']=='员工' and p['mgr_id'] in model.by_id)
    if missing:
        chart('hr_appointments', '各部门未匹配直接上级人数', '人',
              [(k, unlinked[k]) for k in groups if unlinked[k]],
              'hr-people', lambda name: dict(tag='待核对上级', dept=name))
    else:
        chart('hr_appointments', '各部门已匹配上级的员工人数', '人',
              [(k, linked[k]) for k in groups if linked[k]],
              'hr-people', lambda name: dict(role='员工', dept=name))
    # Sparse ledgers keep the methods and data-entry links but are not ranked as findings.
    staff = [p for p in formal if p['role'] == '员工']
    availability = {
        'hr_plan': bool(lines), 'hr_efficiency': bool(jobs), 'hr_headcount': bool(count),
        'hr_review': len(formal) >= MIN_GROUP and any(p['potential'] is not None or any(p[k] for k in PERF)
                                                          for p in formal),
        'hr_appointments': len(staff) >= MIN_GROUP and any(p.get('mgr_id') for p in staff),
    }
    for cue in items:
        cue['available'] = availability[cue['id']]
        if not cue['available']:
            cue.pop('chart', None)
    return dict(state.meta, items=items, base=state.base, revision=state.base)


def view(state, path, query):
    model = state.model
    if path == 'meta':
        return model.meta
    if path in ('people', 'agg', 'kpi'):
        return dict(model.structure(path, query), base=state.base)
    if path in ('cockpit', 'plan', 'efficiency', 'productivity'):
        return getattr(model, path)(query)
    if path == 'editable':
        return dict(rows=model.editable(query.get('scope', ['line'])[0]), base=state.base)
    if path == 'directory':
        return model.profiles.directory()
    if path == 'portrait':
        emp = query.get('emp', [''])[0]
        if emp not in model.by_id:
            raise LookupError('人员不在当前在岗快照中')
        return model.profiles.portrait(emp)
    raise LookupError('无此人力接口')
