"""Personnel profiles from measured activity and recorded assessments.

No demographic is an input to the nine-box review or performance indicators.
Succession names come only from the supplied roster. Profiles are never sent
to the recommendation service or an LLM.
"""
from bisect import bisect_left, bisect_right
from functools import lru_cache
from statistics import median

from .hr_model import PERF, _avg, _group, _ratio, _total

_GRADES = {'A': 100, 'B+': 75, 'B': 50, 'C': 25, 'D': 0}
_BOX = {
    '22': (9, '高绩效 · 高潜力'), '21': (8, '中绩效 · 高潜力'), '12': (7, '高绩效 · 中潜力'),
    '20': (6, '低绩效 · 高潜力'), '11': (5, '中绩效 · 中潜力'), '02': (4, '高绩效 · 低潜力'),
    '10': (3, '低绩效 · 中潜力'), '01': (2, '中绩效 · 低潜力'), '00': (1, '低绩效 · 低潜力'),
}
_AXES = {
    'results': ('业绩达成', '目标与绩效', [('attain_pct', '进度达成', '%', .6), ('performance', '绩效分', '分', .4)]),
    'customer': ('客户经营', '月度记录', [('visits', '月均拜访', '次', .65), ('opportunities', '月均商机', '个', .35)]),
    'efficiency': ('费用效率', '产出与报销', [('expense_rate', '报销 / 产出', '%', -1)]),
    'diligence': ('出勤记录', '月度记录', [('attendance', '出勤率', '%', 1)]),
    'culture': ('团队协作', '已填调研', [('values_score', '价值观', '分', .4), ('engagement', '敬业度', '分', .35),
                                     ('collab_360', '协作', '分', .25)]),
    'growth': ('成长发展', '参培记录', [('hours', '本年学时', '小时', .65), ('cert_count', '认证通过', '门', .35)]),
}
_MIN_COHORT = 8


def assessment(p):
    grades = [(_GRADES[p[k]], .7 ** i) for i, k in enumerate(reversed(PERF)) if p.get(k) in _GRADES]
    perf = sum(g*w for g,w in grades) / sum(w for _,w in grades) if grades else None
    pot = p.get('potential')
    if p['emp_type'] != '正式' or perf is None or pot is None:
        return perf, None
    key = str(int(pot >= 42)+int(pot >= 70)) + str(int(perf >= 45)+int(perf >= 70))
    n, label = _BOX[key]
    return perf, dict(no=n, name=label, tier='top' if n >= 7 else 'mid' if n >= 4 else 'low', key=key)


def _percentile(values, value, reverse=False):
    # Average percentile rank for ties. A uniform cohort has score 50.
    below, above = bisect_left(values, value), bisect_right(values, value)
    result = 50 * (below + above - 1) / (len(values)-1)
    return 100-result if reverse else result


def _scale(value, factor=100):
    return round(value*factor, 3) if value is not None else None


class Profiles:
    def __init__(self, model):
        self.model = model
        self.formal = [p for p in model.people if p['emp_type'] == '正式']
        self.teams = _group(self.formal, lambda p: p.get('mgr_id'))
        self.jobs = _group(self.formal, lambda p: p['position'])
        self.families = _group(self.formal, lambda p: p['job_family'])
        self.boxes = {p['emp_id']: assessment(p) for p in self.formal}
        self.values = {p['emp_id']: self._measure(p) for p in self.formal}
        self._cohort = lru_cache(maxsize=512)(self._distribution)

    def _measure(self, p):
        eid, model = p['emp_id'], self.model
        training = [r for r in model.data['training'].get(eid, []) if r['date'][:4] == model.as_of[:4]]
        goal, (performance, box) = model.goals[eid], self.boxes[eid]
        rate = self._team_attain(eid) if goal['cadre'] else goal['attain']
        expense = _total(model.month_values(p, 'expense'))
        rates = model.month_values(p, 'attendance')
        attendance = _avg(rates, 6) if rates and None not in rates else None
        return dict(attain_pct=_scale(rate), performance=_scale(performance, 1),
                    hours=_total(t.get('hours') for t in training),
                    cert_count=sum(c.get('passed') is True for c in training)
                        if training and all(c.get('passed') is not None for c in training) else None,
                    visits=_avg(model.month_values(p, 'visits')), opportunities=_avg(model.month_values(p, 'opportunities')),
                    attendance=_scale(attendance), expense_rate=_scale(_ratio(expense, goal['output'])),
                    engagement=p.get('engagement'), values_score=p.get('values_score'), collab_360=p.get('collab_360'))

    def _team_attain(self, eid):
        return _avg((self.model.goals[p['emp_id']]['attain'] for p in self.teams.get(eid, []) if p['role'] != '干部'), 6)

    def _peers(self, p):
        job = p['position']
        if len(self.jobs[job]) >= _MIN_COHORT or not p['job_family']:
            return '岗位', job, self.jobs[job]
        family = p['job_family']
        return '职位族', family, self.families[family]

    def _distribution(self, kind, name):
        members = (self.jobs if kind == '岗位' else self.families)[name]
        return {key: sorted(self.values[p['emp_id']][key] for p in members if
                            self.values[p['emp_id']][key] is not None and
                            (p.get('tenure') is None or p['tenure'] >= .25))
                for _, _, entries in _AXES.values() for key, *_ in entries}

    def _axes(self, p):
        kind, name, peers = self._peers(p)
        cohort = self._cohort(kind, name)
        evidence = self.values[p['emp_id']]
        axes = []
        new = p.get('tenure') is not None and p['tenure'] < .25
        for axis, (title, source, entries) in _AXES.items():
            subs, scores = [], []
            for key, label, unit, weight in entries:
                v = evidence[key]
                values = cohort[key]
                measured = len(values) >= _MIN_COHORT and v is not None and not new
                subs.append(dict(label=label, value=v, unit=unit, peer=round(median(values), 3) if measured else None))
                if measured:
                    scores.append(abs(weight) * _percentile(values, v, weight < 0))
            complete = len(scores) == len(entries)
            formula = '、'.join(f'{s[1]} {int(abs(s[3])*100)}%' for s in entries) if len(entries) > 1 else (
                '比例越低，费用效率越高' if axis == 'efficiency' else '按同组出勤率排位')
            if not complete:
                formula = '在岗未满三个月' if new else '缺少记录或同组有效样本不足八人'
            axes.append(dict(key=axis, label=title, source=source, subs=subs,
                             score=int(sum(scores)+.5) if complete else None, formula=formula))
        values = [d['score'] for d in axes]
        return dict(kind=kind, name=name, n=len(peers)), axes, round(sum(values) / len(values)) if None not in values else None

    def _tags(self, p):
        tags = []
        if p['role'] == '员工' and p.get('mgr_id') not in self.model.by_id:
            tags.append('待核对上级')
        if self.boxes[p['emp_id']][1] is None:
            tags.append('待补盘点')
        if any(a['status'] == '延期' for a in self.model.data['actions'].get(p['emp_id'], [])):
            tags.append('有延期动作')
        if p.get('tenure') is not None and p['tenure'] < .25:
            tags.append('新人')
        return tags

    def directory(self):
        rows, tags = [], set()
        model = self.model
        for p in self.formal:
            eid = p['emp_id']
            row = {k: p[k] for k in ('emp_id', 'name', 'position', 'dept', 'role', 'cadre_title', 'grade', 'bg')}
            _, dims, score = self._axes(p)
            t = self._tags(p)
            tags.update(t)
            row.update(line=p['bp_line'], team=p['min_dept'], tags=t, composite=score,
                       dims={d['key']: d['score'] for d in dims}, attain=self._team_attain(eid)
                       if p['role'] == '干部' else model.goals[eid]['attain'])
            rows.append(row)
        options = {k: sorted({p[k] for p in rows}) for k in ('dept', 'position', 'role', 'bg', 'line')}
        return dict(options=options, tags=sorted(tags), total=len(rows), rows=rows, period=model.period, base=model.state.base)

    def _team(self, p):
        if p['role'] != '干部':
            return None
        members = self.teams.get(p['emp_id'], [])
        tiers = {k: 0 for k in ('top', 'mid', 'low')}
        for other in members:
            box = self.boxes[other['emp_id']][1]
            if box is not None:
                tiers[box['tier']] += 1
        successors = {'ready': [], 'soon': []}
        for key, readiness in [('deputy_id', 'ready'), ('reserve_id', 'soon')]:
            other = self.model.by_id.get(p.get(key))
            if other is not None and other['emp_type'] == '正式':
                successors[readiness].append({k: other[k] for k in ('emp_id', 'name', 'position', 'grade')})
        engagement = [r['engagement'] for r in members if r.get('engagement') is not None]
        return dict(scope_label='直属团队', direct=len(members), scope=len(members), attain=self._team_attain(p['emp_id']),
                    engagement=_avg(engagement) if len(engagement) >= 5 else None, pending=len(members)-sum(tiers.values()),
                    tiers=tiers, successors=successors)

    def portrait(self, eid):
        model, m = self.model, self.model.by_id[eid]
        p = {k: m.get(k) for k in ('emp_id', 'name', 'position', 'dept', 'bg', 'role', 'cadre_title', 'grade', 'edu',
                                 'tenure', 'work_years', 'metric', 'origin')}
        if m['emp_type'] != '正式':
            return dict(p, partner=True, source=model.state.meta['source'], base=model.state.base, note='合作人员仅参与在岗人数和岗位分析，不参加个人绩效盘点。')
        mgr = model.by_id.get(m.get('mgr_id'))
        peer, dims, composite = self._axes(m)
        perf, box = self.boxes[eid]
        data = model.data
        training = [r for r in data['training'].get(eid, []) if r['date'][:4] == model.as_of[:4]]
        culture = [{k: m.get(k) for k in ('values_score', 'engagement', 'collab_360')}]
        if any(v is not None for v in culture[0].values()):
            culture[0]['period'] = model.as_of
        else:
            culture = []
        series = {k: [model.monthly.get(eid, {}).get(month, {}).get(k) for month in model.months]
                  for k in ('output', 'visits', 'overtime', 'expense')}
        actions = [dict(r) for r in data['actions'].get(eid, [])]
        try:
            # HR stays usable when the independent partner data is unavailable.
            from . import partner_api
            work = partner_api.person_work(eid, model.state.meta['source'])
        except (ImportError, ValueError, LookupError):
            work = None
            p['partner_unavailable'] = True
        if work:
            for title, done, total in (
                ('战核伙伴高层活跃', sum(x['core'] and x['hi'] == '活跃' for x in work['owned']),
                 sum(bool(x['core']) for x in work['owned'])),
                ('建立多层对接', sum(x.get('active_levels', 0) >= 2 for x in work['owned']),
                 sum('active_levels' in x for x in work['owned'])),
                ('五项行为已覆盖', sum(bool(work['actions']['by_kind'].get(k)) for k in
                               ('业务对标', '高层拜访', '组织对接', '赋能培训', '联合拜访')), 5),
            ):
                if total and (title != '五项行为已覆盖' or work['owned']):
                    actions.append(dict(action=f'{title} {done}/{total}', status='已完成' if done >= total else '进行中',
                                        source='伙伴经营', due=None))
        p.update(partner=False, partner_work=work, team=m['min_dept'], tags=self._tags(m),
                 manager=dict(name=mgr['name'], emp_id=mgr['emp_id']) if mgr else None,
                 peer=peer, dims=dims, composite=composite, goal=model.goals[eid], actions=actions, team_info=self._team(m),
                 period=model.period, box=box, perf_score=round(perf, 2) if perf is not None else None,
                 potential=m['potential'], months=model.months, series=series, career=sorted(data['career'].get(eid, []),
                 key=lambda r: r['date'], reverse=True), culture=culture,
                 attendance=dict(rate=_avg(model.month_values(m, 'attendance'), 6),
                                 leave=_total(model.month_values(m, 'leave')), overtime=_avg(model.month_values(m, 'overtime')),
                                 trip=_avg(model.month_values(m, 'trip'))),
                 training=dict(hours=self.values[eid]['hours'], courses=len(training) if training else None,
                               certs=[t['course'] for t in training if t.get('passed')],
                               recent=sorted(training, key=lambda r: r['date'], reverse=True)[:10]),
                 source=model.state.meta['source'], base=model.state.base)
        return p
