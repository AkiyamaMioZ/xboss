"""伙伴经营口径。每个对象绑定一版地图、人员目录和只读合同快照，所有视图共用。"""
from collections import Counter, defaultdict
from copy import deepcopy
from hashlib import sha256
from datetime import date
from functools import cached_property
from urllib.parse import urlencode
import re

from . import partner_actions as act
from . import partner_io as io
from .partner_business import Business


def _unique(items, field):
    return list({r[field]: r for r in items if r and r.get(field)}.values())


def _pick(entry, *keys):
    return {k: entry.get(k) for k in keys}


def _day(as_of, iso):
    return (as_of - date.fromisoformat(iso)).days if iso else None


def _online(status):
    return status in ('在册', '活跃')


def _salient(r):
    return _pick(r, 'pid', 'name', 'pool', 'tier', 'core', 'owner', 'industry', 'rank')


def _scope_name(p):
    if p['pool'] == '产业':
        return '产业'
    found = next((name for name in ('政府', '综合制造', '教育', '安平', '医疗', '资源')
                  if name in p['industry']), None)
    return found or (p['industry'][:5] if p['industry'] and len(p['industry']) <= 8 else '其他')


class Portfolio:
    def __init__(self, state, directory, sales):
        self.meta, self.base, self.data = state.meta, state.base, state.data
        refs = (state.base, directory['revision'] if directory['source'] == self.meta['source'] else '',
                sales.revision if sales else '')
        self.dependency = sha256('\0'.join(str(k) for k in refs).encode()).hexdigest()[:24]
        self.logs = state.logs
        self.demo = self.meta['source'] == 'demo'
        self.as_of = self.meta['as_of']
        self.end = date.fromisoformat(self.as_of)
        self.start = self.end.replace(month=1, day=1).isoformat()
        self.directory = {p['emp_id']: p for p in directory['people']} if directory['source'] == self.meta['source'] else {}
        self.by_name = {}
        counts = Counter(p['name'] for p in self.directory.values())
        for emp, who in self.directory.items():
            if counts[who['name']] == 1 and len(who['name']) >= 2:
                self.by_name[who['name']] = who
        self.by_pid = defaultdict(list)
        self.actions, self.people = [], []
        self.partners = {}
        self.points = defaultdict(list)
        self._partners()
        self._activity()
        self.biz = Business(self, sales)
        self._watch()

    def mentioned(self, text):
        if self.demo:
            return [p for name, p in self.by_name.items() if name in text][:20]
        # Only explicit IDs link customer-provided records. Do not guess from a surname.
        found = [self.directory[k] for k in act.EMPLOYEE.findall(text) if k in self.directory]
        return _unique(found, 'emp_id')[:20]

    def _owner(self, r):
        owner_id = r.get('owner_id')
        if owner_id in self.directory:
            return self.directory[owner_id]
        if name := r.get('owner') or owner_id:
            # Keep unlinked names readable without opening a different employee's profile.
            return dict(emp_id='', name=name, team='', title='')
        return None

    def _partners(self):
        profiles = defaultdict(list)
        for r in self.data['rows']:
            profiles[r['pid']].append(r)
        for pid, rows in profiles.items():
            def pick(key, default=''):
                return next((r[key] for r in rows if r.get(key)), default)
            table = {k: pick(k) for k in ('history', *io.PROFILE)}
            owners = [self._owner(r) for r in rows]
            owners = _unique(owners, 'emp_id') + _unique([o for o in owners if o and not o['emp_id']], 'name')
            pool = '战核' if any(r.get('pool') == '战核' for r in rows) else pick('pool', '作战地图')
            rank = min((r['rank'] for r in rows if r.get('rank')), default=None)
            names = list(dict.fromkeys(r['name'] for r in rows))
            tier = pick('tier')
            industry = pick('category') or pick('industries') or pick('rep_office') or '其他'
            self.partners[pid] = dict(pid=pid, name=names[0], aliases=names[1:], code=pick('code'), pool=pool,
                                      rank=rank, core=pool == '战核' or bool(rank and rank <= 5),
                                      industry=industry, tier=tier, tier_label=io.TIERS.get(tier, '未标注'),
                                      role=table.get('isv') and '方案合作' or '渠道合作',
                                      owners=owners, owner=owners[0] if owners else None, table=table,
                                      supplier_pid=pick('supplier_pid'), rows=rows, people={}, actions=[], flags=[])
        self.owners = _unique((o for p in self.partners.values() for o in p['owners']), 'emp_id')

    def _contact(self, p, record, source):
        name = record.get('contact') or record.get('name')
        if not name:
            return
        people = p['people']
        if name not in people:
            people[name] = dict(pid=p['pid'], partner=p['name'], name=name, title='', level='未标注', note='',
                                phone='', status='在任', source=source, meets=0, last=None, focus=p['table']['focus'],
                                ours=[])
        c = people[name]
        for key in ('title', 'phone', 'status', 'note'):
            if record.get(key) and (not c.get(key) or source in ('快捷录入', '关键人物')):
                c[key] = record[key]
        if record.get('level') and record['level'] != '未标注' and (c['level'] == '未标注' or source in ('快捷录入', '关键人物')):
            c['level'] = record['level']
        if source in ('快捷录入', '关键人物'):
            c['source'] = source
        return c

    def _action(self, p, kind, day, text, origin, ours, theirs, note='', owner=None, listed_ids=None):
        if day and day > self.as_of:
            return
        # An explicit employee ID that no longer resolves must never silently
        # reassign another person's work to the current partner owner.
        explicit = listed_ids or ([] if self.demo else act.EMPLOYEE.findall(text))
        unmatched = len({k for k in explicit if k and k not in self.directory})
        implied = not ours and not any(explicit) and bool(owner or p['owner'])
        if implied:
            ours = [owner or p['owner']]
        matched = []
        for person in theirs:
            c = self._contact(p, dict(person, note=note), origin)
            if c:
                matched.append(c)
                if day:
                    c['meets'] += 1
                    c['last'] = max(day, c['last'] or '')
                    c['ours'] = _unique(c['ours'] + ours, 'emp_id')
        row = dict(partner=p['name'], pid=p['pid'], kind=kind, label=io.ACTIONS[kind], date=day,
                   text=text, ours=ours, source=origin, implied=implied, unmatched=unmatched,
                   theirs=matched, days=_day(self.end, day))
        p['actions'].append(row)
        self.actions.append(row)
        return row

    def _activity(self):
        for r in self.data['rows']:
            if r.get('contact'):
                title = r.get('title', '')
                self._contact(self.partners[r['pid']], dict(contact=r['contact'], phone=r.get('phone', ''),
                                                            title=title, level=act._level(title, '接口人')), '地图登记')
        for r in self.data['people']:
            self._contact(self.partners[r['pid']], r, '关键人物')
        stamps = {a.get('stamp') for a in self.data['actions'] if a.get('stamp')}
        dedup = set()
        for r in self.data['rows']:
            p = self.partners[r['pid']]
            for kind in io.ACTIONS:
                if not r.get(kind):
                    continue
                for day, text in act.events(r[kind], self.end.year, stamps):
                    key = p['pid'], day, kind, text
                    if key in dedup:
                        continue
                    dedup.add(key)
                    theirs = act._match_people(text, p, kind, p['people'])
                    a = self._action(p, kind, day, text, '动作原文', self.mentioned(text), theirs, owner=self._owner(r))
                    if a:
                        self.points[(r['sheet'], r['line'], kind)].append(a)
        for r in self.data['actions']:
            p = self.partners[r['pid']]
            ids = list(dict.fromkeys(filter(None, re.split(r'[、,，;；\s]+', r.get('ours', '')))))
            ours = [self.directory[k] for k in ids if k in self.directory] if ids else self.mentioned(r['action_text'])
            self._action(p, r['action_kind'], r['action_date'], r['action_text'], '动作明细', ours,
                         r.get('theirs', []), r.get('note', ''), listed_ids=ids)
        for log in self.logs:
            p = self.partners[log['pid']]
            if log['kind'] == 'contact':
                self._contact(p, log, '快捷录入')
            else:
                ours = [self.directory[k] for k in log['ours'] if k in self.directory]
                self._action(p, log['kind'], log['date'], log['text'], '快捷录入', ours,
                             log['theirs'], log.get('note', ''), listed_ids=log['ours'])
        for pid, p in self.partners.items():
            for c in p['people'].values():
                c.update(days=_day(self.end, c['last']),
                         complete=sum(map(bool, (c['name'], c['title'], c['level'] != '未标注', c['last'],
                                                 c['phone'], c['note'] or c['focus']))) / 6)
                self.people.append(c)
                self.by_pid[pid].append(c)
            p['actions'].sort(key=lambda a: a['date'] or '', reverse=True)
            p['relation'] = self._relation(p)
        self.people.sort(key=lambda c: (c['status'] != '已离任', c['last'] or ''), reverse=True)
        self.actions.sort(key=lambda a: a['date'] or '', reverse=True)

    def _relation(self, p):
        owner = p['owner'] or {}
        counterparts = {'高层': self.directory.get(owner.get('head_id')), '中层': self.directory.get(owner.get('manager_id')),
                        '接口人': p['owner']}
        levels, index = [], 0
        for level, weight in [('高层', 40), ('中层', 35), ('接口人', 25)]:
            contacts = [c for c in p['people'].values() if c['level'] == level]
            active = [c for c in contacts if c['status'] != '已离任']
            actions = [a for a in p['actions'] if a['date'] and any(
                c['level'] == level and c['status'] != '已离任' for c in a['theirs'])]
            last = actions[0]['date'] if actions else None
            days = _day(self.end, last)
            if last:
                status = '活跃' if days <= 90 else '在册' if days <= 180 else '断档'
            elif contacts and level == '高层' and len(contacts) != len(active):
                status = '需重建'
            else:
                status = '在册' if active and level == '接口人' else '空白'
            index += weight * {'活跃': 1, '在册': .6, '需重建': .3, '断档': .2, '空白': 0}[status]
            levels.append(dict(level=level, status=status, last=last, days=days, n180=sum(a['days'] <= 180 for a in actions),
                               contacts=[_pick(c, 'name', 'status', 'title') for c in contacts],
                               ours=_unique((o for a in actions if not a['implied'] for o in a['ours']), 'emp_id')))
        single = _online(levels[2]['status']) and not any(_online(l['status']) for l in levels[:2])
        latest, ytd = {}, Counter()
        for a in p['actions']:
            if a['date']:
                latest.setdefault(a['kind'], a['date'])
                if a['date'] >= self.start:
                    ytd[a['kind']] += 1
        cadence = act.PRIORITY if p['core'] else act.REGULAR
        overdue = [dict(kind=k, label=io.ACTIONS[k], interval=days, last=latest.get(k)) for k, days in cadence.items()
                   if k not in latest or _day(self.end, latest[k]) > days]
        return dict(levels=levels, counterparts=counterparts, single=single, index=round(index),
                    hi=levels[0]['status'], ytd=dict(ytd), last=latest, overdue=overdue)

    def _watch(self):
        self.lists, self.hits, self.opps, self.events = [], [], [], list(self.biz.events)
        active = defaultdict(list)
        for r in self.data['lists']:
            p = self.partners[r['pid']]
            valid = r['start'] <= self.as_of and (not r.get('end') or r['end'] >= self.as_of)
            entry = dict(pid=p['pid'], partner=p['name'], pool=p['pool'], tier=p['tier'], owner=p['owner'],
                         scope=r['scope'], level=r['flag'], start=r['start'], end=r.get('end'), active=valid,
                         source=r.get('source') or r.get('sheet', '伙伴台账'), reason=r.get('reason', '未填写原因'))
            self.lists.append(entry)
            if valid:
                active[p['pid']].append(entry)
                p['flags'].append(r['flag'])
        for o in self.data['opps']:
            pid = o.get('pid')
            card = self.by_name.get(o.get('owner')) if self.demo else None
            self.opps.append(dict(o, lists=active[pid], owner_card=card))
        for pid, lists in active.items():
            for entry in lists:
                p = self.partners[pid]
                def hit(kind, text, urgent=False):
                    severity = '高' if urgent and entry['level'] == '黑' else '中'
                    self.hits.append(dict(_pick(entry, 'pid', 'partner', 'scope', 'level', 'owner', 'start'),
                                          severity=severity, text=text, kind=kind))
                opps = [o for o in self.opps if o.get('pid') == pid and o.get('stage') not in ('完成', '流失', '关单', '已关闭', '已签约', '已取消')]
                if opps:
                    hit('在途机会', f'{len(opps)} 条在途记录，先查{opps[0].get("customer", "渠道")}的准入条件', True)
                # Sales records carry an accounting month, not a signature date.
                # A record in the start month can only be called post-start if the list began on the first.
                first = entry['start'][:7].replace('-', '')
                after = [c for c in self.biz.contracts[pid] if c['period'] > first or
                         (c['period'] == first and entry['start'].endswith('-01'))]
                same = [c for c in self.biz.contracts[pid] if c['period'] == first and not entry['start'].endswith('-01')]
                if after:
                    hit('合同入账', f'生效后入账 {len(after)} 笔，核对合同 {after[0]["contract_no"]} 的实际签订日', True)
                if same:
                    hit('生效当月', f'{len(same)} 笔与生效日同月入账，先查签订日')
                actions = [a for a in p['actions'] if a['date'] and a['date'] >= entry['start']]
                if actions:
                    hit('拓展动作', f'名单生效后登记 {len(actions)} 次，最近一次为 {actions[0]["date"]}')
                if not opps and not after and not same and not actions:
                    hit('地图留存', '仍在作战地图中，请核对当前合作范围')
        self.hits.sort(key=lambda h: h['severity'] != '高')
        for r in self.data['events']:
            if r['event_date'] > self.as_of:
                continue
            p = self.partners[r['pid']]
            self.events.append(dict(pid=p['pid'], partner=p['name'], kind=r.get('event_kind', '伙伴动态'),
                                    title=r['event_title'], date=r['event_date'], detail=r.get('detail', ''),
                                    polarity=r.get('polarity', 0), source=r.get('source') or r['sheet']))
        self.events.sort(key=lambda e: e['date'], reverse=True)

    @cached_property
    def metadata(self):
        return dict(self.meta, base=self.base, owners=self.owners,
                    partners=[_pick(p, 'pid', 'name', 'pool', 'code') for p in self.partners.values()],
                    workbook=self.meta['name'], imported_at=self.meta.get('created', ''), kinds=act.KINDS)

    def directory_view(self):
        """精简版只返回伙伴基本资料和负责人。未匹配的原工号仍可核对。"""
        rows = []
        for p in self.partners.values():
            owners = {}
            for row in p['rows']:
                code, recorded = row.get('owner_id', ''), row.get('owner', '')
                if not (code or recorded):
                    continue
                person = self.directory.get(code)
                key = (code, '' if person else recorded)
                owners[key] = dict(code=code, name=person['name'] if person else recorded,
                                   dept=person.get('dept', '') if person else '',
                                   position=person.get('position', '') if person else '', matched=bool(person))
            rows.append(dict(_pick(p, 'pid', 'name', 'aliases', 'code', 'pool', 'tier_label', 'industry'),
                             regions=p['table'].get('regions', ''), owners=list(owners.values())))
        return dict(rows=rows, source=self.meta['source'], as_of=self.as_of, name=self.meta['name'])

    @cached_property
    def relation_rows(self):
        rows = []
        for p in self.partners.values():
            rel = p['relation']
            rows.append(dict(_salient(p), levels=[_pick(l, 'level', 'status', 'last', 'days') for l in rel['levels']],
                             flags=list(dict.fromkeys(p['flags'])), **_pick(rel, 'index', 'hi', 'single', 'ytd', 'last', 'overdue')))
        return sorted(rows, key=lambda r: (not r['core'], r['index'], -len(r['overdue']), r['name']))

    def relations(self, query):
        pool = (query.get('pool') or ['focus'])[0]
        owners = set(query.get('owner', [])) - {''}
        if pool not in ('focus', 'all', *io.POOLS):
            raise ValueError('伙伴池无效')
        rows = [r for r in self.relation_rows if (pool in ('focus', 'all') or r['pool'] == pool) and
                (not owners or any(o['emp_id'] in owners for o in self.partners[r['pid']]['owners']))]
        filter_by = {k: v[0] for k, v in query.items() if v}
        if filter_by.get('gap') == '1':
            rows = [r for r in rows if (r['core'] or not self.metrics['focus']) and not _online(r['hi'])]
        if hi := filter_by.get('hi'):
            rows = [r for r in rows if r['hi'] == hi]
        if filter_by.get('late') == '1':
            rows = [r for r in rows if r['overdue']]
        if kind := filter_by.get('action'):
            rows = [r for r in rows if any(o['kind'] == kind for o in r['overdue'])]
        if filter_by.get('unlinked') in ('0', '1'):
            linked = filter_by['unlinked'] == '0'
            rows = [r for r in rows if bool(r['owner'] and r['owner']['emp_id']) == linked]
        if filter_by.get('single') == '1':
            rows = [r for r in rows if r['single']]
        if needle := filter_by.get('q'):
            rows = [r for r in rows if needle.casefold() in r['name'].casefold()]
        selected = {r['pid'] for r in rows}
        monthly = [dict(month=m, **{kind: 0 for kind in io.ACTIONS}) for m in range(1, self.end.month + 1)]
        for a in self.actions:
            if a['pid'] in selected and a['date'] and a['date'] >= self.start:
                monthly[int(a['date'][5:7])-1][a['kind']] += 1
        table = []
        for owner in self.owners:
            if owners and owner['emp_id'] not in owners:
                continue
            owned = [r for r in rows if owner in self.partners[r['pid']]['owners']]
            if not owned:
                continue
            relevant = [a for r in owned for a in self.partners[r['pid']]['actions'] if owner in a['ours'] and a['date']]
            table.append(dict(owner=owner, partners=len(owned), core=sum(r['pool'] == '战核' for r in owned),
                              single=sum(r['single'] for r in owned), actions_90=sum(a['days'] <= 90 for a in relevant),
                              kinds=sorted({a['kind'] for a in relevant if a['date'] >= self.start}),
                              overdue=sum(len(r['overdue']) for r in owned)))
        table.sort(key=lambda o: (-o['partners'], o['owner']['name']))
        return dict(as_of=self.as_of, rows=rows, kinds=act.KINDS, owners=table, monthly=monthly,
                    has_dated_actions=any(a['date'] and a['pid'] in selected for a in self.actions),
                    rules=dict(active=90, keep=180))

    def people_view(self, uid):
        recent = [dict(id=x['id'], pid=x['pid'], partner=self.partners[x['pid']]['name'], text=x['text'])
                  for x in reversed(self.logs) if x['uid'] == uid]
        return dict(rows=[{k: v for k, v in c.items() if k != 'phone'} for c in self.people],
                    recent_inputs=recent[:50], as_of=self.as_of, demo=self.demo)

    def watch(self):
        return dict(lists=self.lists, hits=self.hits, events=self.events, as_of=self.as_of, recipients=self.owners,
                    scopes=sorted({r['scope'] for r in self.lists}), linked=self.biz.linked)

    def digest(self, emp=''):
        if emp and emp not in {o['emp_id'] for o in self.owners}:
            raise ValueError('未找到对应负责人')
        relevant = [p for p in self.partners.values() if not emp or any(o['emp_id'] == emp for o in p['owners'])]
        pids = {p['pid'] for p in relevant}
        items = []
        def item(pid, kind, level, text):
            if pid not in pids:
                return
            items.append(dict(pid=pid, partner=self.partners[pid]['name'], text=text, kind=kind, level=level))
        for h in self.hits:
            item(h['pid'], h['scope'] + h['level'] + '名单', h['severity'], h['text'])
        for p in relevant:
            r = p['relation']
            if p['core'] and r['hi'] in ('需重建', '断档'):
                item(p['pid'], '高层关系', '中', f'高层联系{r["hi"]}，请核对当前对口人')
        for e in self.events:
            if e['date'][:7] == self.as_of[:7] and e['polarity'] < 0:
                item(e['pid'], e['kind'], '中', e['title'])
        for p in relevant:
            late = p['relation']['overdue']
            if self.actions and late and p['core']:
                item(p['pid'], '动作待补', '低', '、'.join(a['label'] for a in late[:3]) + f'等 {len(late)} 项待核实' if len(late) > 3
                     else '、'.join(a['label'] for a in late) + '待核实')
        items.sort(key=lambda i: ('高', '中', '低').index(i['level']))
        urgent = sum(i['level'] == '高' for i in items)
        if not emp:
            # The department brief aggregates routine reminders. Individual owners see every line.
            count = sum(x['level'] == '低' for x in items)
            if count > 1:
                items = [x for x in items if x['level'] != '低']
                items.append(dict(pid='', partner='', kind='动作待补', level='低',
                                  text=f'{count} 家重点伙伴有动作待核实，可按负责人查看'))
        card = dict(msg_type='interactive', card=dict(
            header=dict(template='red' if urgent else 'blue',
                        title=dict(tag='plain_text', content=f'伙伴提醒 · {self.as_of}')),
            elements=[dict(tag='div', text=dict(tag='plain_text',
                          content=' · '.join(x for x in [i['kind'], i['partner'], i['text']] if x)))
                      for i in items[:5]] + [dict(tag='note', elements=[dict(tag='plain_text',
                          content=f'共 {len(items)} 条提醒，其中高优先级 {urgent} 条。{" 演示资料" if self.demo else ""}')])]))
        return dict(items=items, card=card, total=len(items), high=urgent, as_of=self.as_of)

    def profile(self, pid):
        if pid not in self.partners:
            raise ValueError('该伙伴不在当前台账中')
        p = self.partners[pid]
        picker = lambda rows: [r for r in rows if r.get('pid') == pid]
        rel = p['relation']
        supplier = self.partners.get(p.get('supplier_pid'))
        return dict(_salient(p), code=p['code'], tier_label=p['tier_label'], role=p['role'], owners=p['owners'],
                    aliases=p['aliases'], supplier=_pick(supplier, 'name', 'pid') if supplier else None,
                    relation=rel, table=p['table'], rows=[_pick(r, 'sheet', 'line', 'category', 'name') for r in p['rows']],
                    actions=dict(_pick(rel, 'last', 'overdue', 'ytd'), timeline=p['actions'], total=len(p['actions'])),
                    people=self.by_pid[pid], resources=self.biz.resources.get(pid), business=self.biz.by_pid[pid],
                    watch=dict(lists=picker(self.lists), hits=picker(self.hits), events=picker(self.events)), opps=picker(self.opps))

    def person_work(self, emp_id):
        if emp_id not in self.directory:
            return None
        employee = self.directory[emp_id]
        pids = {pid for pid, p in self.partners.items() if employee in p['owners']}
        records = [a for a in self.actions if employee in a['ours'] and a['date']]
        if not pids and not records:
            return None
        owned = [dict(_pick(r, 'pid', 'name', 'tier', 'index', 'hi', 'single'), core=r['pool'] == '战核',
                      active_levels=sum(_online(l['status']) for l in r['levels']), kinds=sorted(r['ytd']),
                      overdue=[o['label'] for o in r['overdue']]) for r in self.relation_rows if r['pid'] in pids]
        ytd = [a for a in records if a['date'] >= self.start]
        return dict(as_of=self.as_of, owned=owned, single=sum(o['single'] for o in owned),
                    hits=[h for h in self.hits if h['pid'] in pids],
                    actions=dict(ytd=len(ytd), d90=sum(a['days'] <= 90 for a in records),
                                 by_kind=dict(Counter(a['label'] for a in ytd)),
                                 recent=[_pick(a, 'date', 'partner', 'label', 'text') for a in ytd[:15]]))

    def map_view(self, sheet=''):
        sheets = list(dict.fromkeys(r['sheet'] for r in self.data['rows']))
        sheet = sheet or sheets[0]
        if sheet not in sheets:
            raise ValueError('当前版本没有这张伙伴表')
        rows = []
        for r in self.data['rows']:
            if r['sheet'] != sheet:
                continue
            p = self.partners[r['pid']]
            owner = self._owner(r)
            cells = {}
            for kind in io.ACTIONS:
                point = list(self.points.get((sheet, r['line'], kind), ()))
                quick = []
                if r is p['rows'][0]:
                    imported = [a for a in p['actions'] if a['kind'] == kind and a['source'] in ('快捷录入', '动作明细')]
                    point += imported
                    quick = [_pick(a, 'text', 'date', 'source') for a in imported]
                text = r.get(kind, '')
                cells[kind] = dict(text=text, n=len(point), last=max((a['date'] for a in point if a['date']), default=''),
                                   quick=quick, who=sorted({c['name'] for a in point for c in a['theirs']}))
            rows.append(dict(_pick(r, 'seq', 'line', 'pid', 'code', 'name', 'category', 'rep_office', 'rank', 'group', 'history'),
                             owner=owner['name'] if owner else '', owner_emp=owner['emp_id'] if owner else '',
                             profile={k: r.get(k, '') for k in io.PROFILE}, actions=cells,
                             flags=list(dict.fromkeys(p['flags'])), pool=p['pool'], tier=p['tier']))
        head = dict(rep_office=any(r['rep_office'] for r in rows), group=io.GROUP,
                    actions=[dict(key=k, label=v) for k, v in io.ACTION_HEADERS.items()],
                    profile=[dict(key=k, label=v) for k, v in io.PROFILE.items()])
        return dict(meta=_pick(self.metadata, 'workbook', 'imported_at', 'as_of', 'source'),
                    sheet=sheet, sheets=sheets, rows=rows, templates=self.data['templates'], head=head,
                    opps=self.opps, opp_head=list(io.OPPS.values()), design=self.data['design'])

    def export(self):
        data = deepcopy(self.data)
        first = {}
        for r in data['rows']:
            first.setdefault(r['pid'], r)
        used = {r.get('stamp') for r in data['actions']}
        for log in self.logs:
            pid, kind = log['pid'], log['kind']
            if kind == 'contact':
                data['people'].append(dict(pid=pid, contact=log['name'], **_pick(log, 'title', 'level', 'phone', 'note')))
            else:
                stamp = f'Q{log["id"]}'
                while stamp in used:
                    stamp = 'Q' + sha256((stamp + self.base).encode()).hexdigest()[:20]
                used.add(stamp)
                data['actions'].append(dict(pid=pid, action_kind=kind, action_date=log['date'], action_text=log['text'],
                                            note=log.get('note'), ours='、'.join(log['ours']), theirs=log['theirs'], stamp=stamp))
                row = first[pid]
                previous = row.get(kind, '')
                appended = f'{io.PREFIX} {stamp}】{log["date"]} ' + ' '.join(log['text'].splitlines())
                if len(previous) + len(appended) < 7999:
                    row[kind] = (previous + '\n' + appended).lstrip('\n')
        return io.workbook(data, self.as_of, self.demo)

    @cached_property
    def matrix(self):
        start = date.fromisoformat(self.start)
        index = lambda d: (d - start).days // 7
        weeks = index(self.end) + 1
        months = [index(start.replace(month=i)) for i in range(1, self.end.month + 1)]
        rows = {k['key']: dict(k, cells=[0] * weeks) for k in act.KINDS}
        for a in self.actions:
            if a['date'] and a['date'] >= self.start:
                rows[a['kind']]['cells'][index(date.fromisoformat(a['date']))] += 1
        return dict(rows=list(rows.values()), weeks=weeks, months=months)

    @cached_property
    def metrics(self):
        core = [r for r in self.relation_rows if r['pool'] == '战核']
        focus = [r for r in self.relation_rows if r['core']]
        scope = focus or self.relation_rows
        points = [r for r in self.biz.resource_rows if r['quad'] != '待补资料']
        contacts = [c for c in self.people if c['status'] != '已离任']
        high = [c for c in contacts if c['level'] == '高层']
        owner_codes = len({r['pid'] for r in self.data['rows'] if r.get('owner_id')})
        scope_ids = {r['pid'] for r in scope}
        available = dict(watch=bool(self.lists),
                         relation=any(c['pid'] in scope_ids and c['level'] == '高层' for c in self.people),
                         people=bool(high), resources=bool(points), sales=self.biz.linked, opps=bool(self.opps),
                         owners=bool(self.directory), actions=bool(self.actions))
        return dict(available=available, high_contacts=len(high), owner_codes=owner_codes, total=len(self.partners), core=core, focus=focus, scope=scope,
                    gaps=[r for r in scope if not _online(r['hi'])],
                    single=sum(r['single'] for r in self.relation_rows),
                    actions=sum(bool(a['date'] and a['date'] >= self.start) for a in self.actions),
                    d90=sum(bool(a['date'] and a['days'] <= 90) for a in self.actions),
                    late=sum(bool(r['overdue']) for r in self.relation_rows),
                    late_count=sum(len(r['overdue']) for r in self.relation_rows),
                    contacts=contacts,
                    stale=sum(bool(c['level'] == '高层' and (not c['last'] or c['days'] > 180)) for c in contacts),
                    points=points, quads=dict(Counter(r['quad'] for r in points)),
                    active=sum(l['active'] for l in self.lists), high=sum(h['severity'] == '高' for h in self.hits),
                    unresolved=sum(not (p['owner'] and p['owner']['emp_id']) for p in self.partners.values()))

    def cockpit(self):
        stats, biz = self.metrics, self.biz
        core, gaps = stats['core'], stats['gaps']
        contacts = stats['contacts']
        active = stats['active']
        quads, points = stats['quads'], stats['points']
        ytd = unit = None
        if biz.total is not None:
            scale, unit = ((1e8, '亿') if abs(biz.total) >= 1e8 else (1e4, '万') if abs(biz.total) >= 1e4 else (1, '元'))
            ytd = f'{biz.total / scale:,.2f}'
        kpis = [
            dict(key='partners', label='在册伙伴', value=stats['total'], unit='家', sub=f'战核 {len(core)} 家'),
            dict(key='relation', label='单点关系', value=stats['single'], unit='家',
                 sub=f'高层联系待核 {len(gaps)} 家', status='watch' if stats['single'] else 'neutral'),
            dict(key='actions', label='近 90 天动作', value=stats['d90'], unit='次', sub=f'今年 {stats["actions"]} 次'),
            dict(key='business', label='归属合同金额', value=ytd or '—',
                 unit=unit or '', sub=f'{biz.n:,} 笔 · 报告金额' if biz.linked else biz.period, delta=biz.sync['partner_yoy'], spark=biz.sync['monthly_partner']),
            dict(key='resources', label='高投入待转化', value=quads.get('待转化', 0) if points else '—',
                 unit='家' if points else '', sub=f'可比 {len(points)} 家' if points else '待补投入或合同'),
            dict(key='watch', label='名单交叉命中', value=len(self.hits), unit='项',
                 sub=f'{active} 条生效 · {stats["high"]} 项优先', status='risk' if stats['high'] else 'neutral'),
        ]
        for kpi in kpis:
            if kpi['key'] == 'watch' and not stats['available']['watch']:
                kpi.update(value='—', unit='', sub='待补风险名单')
            if kpi['key'] == 'actions' and not stats['available']['actions']:
                kpi.update(value='—', unit='', sub='待补动作记录')
            if kpi['key'] == 'relation' and not self.people:
                kpi.update(value='—', unit='', sub='待补关键人物')
            elif kpi['key'] == 'relation' and not stats['available']['relation']:
                kpi.update(sub='待补高层联系')
        # Limit SVG work for large user workbooks; totals and exact lists still cover all rows.
        sectors = Counter(_scope_name(p) for p in self.partners.values())
        common = [s for s, _ in sectors.most_common(10)]
        if len(sectors) > len(common) and '其他' not in common:
            common.append('其他')
        pulse = {h['pid'] for h in self.hits}
        dg = self.digest()
        targets, used = [], set()
        for item in dg['items']:
            pid = item['pid']
            if not pid or pid in used:
                continue
            targets.append(dict(item, name=io.short_name(item['partner'])[:9]))
            used.add(pid)
            if len(targets) == 4:
                break
        nodes = []
        for pid, p in self.partners.items():
            level = _scope_name(p)
            sector = common.index(level) if level in common else common.index('其他')
            nodes.append(dict(_pick(p, 'pid', 'name', 'tier', 'pool'), hi=p['relation']['hi'], idx=p['relation']['index'],
                              ring=io.POOLS.index(p['pool']), sector=sector, ytd=biz.by_pid[pid]['ytd'], hit=pid in pulse))
        nodes.sort(key=lambda n: (n['pid'] not in used, not n['hit'], n['ring'], -(n['ytd'] or 0)))
        radar = dict(sectors=[dict(name=s, count=sum(n['sector'] == i for n in nodes)) for i, s in enumerate(common)],
                     nodes=nodes[:550], total=len(nodes), targets=targets,
                     rings=[dict(name=s, count=sum(n['pool'] == s for n in nodes)) for s in io.POOLS])
        levels = Counter(c['level'] for c in contacts)
        complete = sum(c['complete'] for c in contacts) / len(contacts) if contacts else None
        strips = [dict(pid=r['pid'], name=r['name'], s=[l['status'] for l in r['levels']]) for r in stats['scope']]
        dims = dict(relation=dict(gaps=gaps[:6], scope='重点' if stats['focus'] else '全部'),
                    actions=dict(overdue_partners=stats['late']),
                    people=dict(total=len(contacts), by_level={k: levels[k] for k in io.LEVELS}, complete=complete, stale=stats['stale']),
                    resources=dict(points=[_pick(p, 'pid', 'name', 'index', 'ytd', 'quad') for p in points],
                                   quads=quads, median_x=biz.median_x, median_y=biz.median_y),
                    business=dict(tiers=biz.tiers, linked=biz.linked, period=biz.period), watch=dict(hits=self.hits[:2], total=len(self.hits), high=stats['high'], lists=active, supplied=bool(self.lists)))
        return dict(kpis=kpis, available=stats['available'], radar=radar, strips=strips, dims=dims, as_of=self.as_of, demo=self.demo,
                    matrix=self.matrix, digest=dict(_pick(dg, 'total', 'high'), items=dg['items'][:24]), ticker=self.events[:24],
                    row_count=len(self.data['rows']))

    def summary(self):
        st, biz = self.metrics, self.biz
        total, high = st['total'], st['high']
        questions = []
        unavailable = {
            'watch': ('尚未提供风险名单，暂时无法核对在途业务。', [('风险名单', '待补资料')], '请补入名单范围、级别和生效日期。'),
            'relation': ('核查范围内缺少高层人物台账，无法判断联系是否中断。',
                         [('核查范围', f'{len(st["scope"])} 家'), ('高层联系', '待补资料')],
                         '请按伙伴补充高层姓名、任职状态和实际拜访日期。'),
            'actions': ('还没有拓展动作记录，无法核对跟进节奏。', [('动作记录', '待补资料')],
                        '可导入动作明细，或从伙伴档案补录拜访、对标和培训。'),
            'people': ('尚未登记在任高层，无法判断哪些人的拜访记录需要更新。', [('在任高层', '待补资料')],
                       '在关键人物表填写姓名、层级和任职状态，再核对接触日期。'),
            'resources': ('投入和合同数据尚不足以比较转化。', [('投入记录', f'{len(biz.resource_rows)} 家' if biz.resource_rows else '待补资料'),
                          ('归属合同', f'{biz.n} 笔' if biz.linked else '待匹配')],
                          '补齐至少两家伙伴的人、财、物六项投入及合同归属，先核对未匹配合同和缺失会计月。'),
            'sales': ('尚未匹配同来源销售合同，无法核对归属金额。', [('合同渠道', f'{len(self.data["deals"])} 笔' if self.data['deals'] else '待补资料'),
                      ('销售报告金额', '待匹配')], '在合同渠道表填写合同号，再核对同一期间的销售明细。'),
            'opps': ('当前地图未附项目机会点，尚无法核对渠道。', [('项目机会点', '待补资料')],
                     '请在项目机会点表填写项目阶段和渠道全称。'),
            'owners': ('尚未接入同来源的人员台账，无法确认伙伴负责人。',
                       [('在册伙伴', f'{total} 家'), ('已填负责人工号', f'{st["owner_codes"]} 家')],
                       '请接入人员台账，并核对地图上的负责人工号。'),
        }
        def add(key, title, summary, href, evidence, note, action, urgent=False, watch=True):
            available = st['available'][key]
            if not available:
                summary, evidence, action = unavailable[key]
                href = {'people': 'people.html', 'relation': 'relation.html', 'actions': 'relation.html?view=actions',
                        'owners': 'relation.html'}.get(key, href)
                urgent, watch = False, True
            questions.append(dict(id='partner_' + key, title=title, summary=summary, href='pt-' + href, available=available,
                                  severity='risk' if urgent else 'watch' if watch else 'good',
                                  evidence=[dict(label=k, value=str(v)) for k, v in evidence], note=note, action=action))
        scope = '战核及排名前五' if st['focus'] else '在册'
        gap_n, scope_n = len(st['gaps']), len(st['scope'])
        add('watch', '哪些伙伴的在途业务需要先核对名单？',
            f'生效名单 {st["active"]} 条，交叉命中 {len(self.hits)} 项，其中 {high} 项优先核对。'
            if self.lists else '尚未提供风险名单，无法判断在途业务是否命中。',
            'watch.html?tab=lists', [('生效名单', f'{st["active"]} 条'), ('交叉命中', f'{len(self.hits)} 项'), ('优先核对', f'{high} 项')],
            '按截止日检查名单有效期。同一伙伴可命中多个项目、合同或拓展记录。合同入账日不等同于签约日。',
            '先查在途项目的渠道归属，再核对名单原件、适用范围与实际签约日期。', urgent=bool(high), watch=bool(self.hits) or not self.lists)
        add('relation', '哪些重点伙伴的高层联系需要跟进？',
            f'{scope}伙伴中，有 {gap_n} 家近半年缺少高层接触记录。', 'relation.html?gap=1',
            [('核查范围', f'{scope_n} 家'), ('缺少高层联系', f'{gap_n} 家'), ('全表仅接口人在线', f'{st["single"]} 家')],
            '以近 180 天内的高层接触记录为准。没有记录时不能断定双方没有联系。',
            '先查最近拜访记录和对口人，再决定是否补访或更新人员变动。', watch=bool(gap_n))
        add('actions', '哪些伙伴的关键动作已经到期？',
            f'{st["late"]} 家伙伴有 {st["late_count"]} 项动作已超期或缺少日期。', 'relation.html?view=actions&late=1',
            [('近 90 天', f'{st["d90"]} 次'), ('本年累计', f'{st["actions"]} 次'), ('待核实', f'{st["late_count"]} 项')],
            '战核与行业前五按六项节奏核查，其他伙伴检查业务对标和高层拜访。未标日期的原文不计次数。',
            '按负责人查看超期项目，核对动作原文。已完成但缺记录的可直接补录。', watch=bool(st['late']))
        add('people', '哪些伙伴高层的联系方式和拜访记录需要更新？',
            f'{st["stale"]} 位在任高层近半年没有接触记录。', 'people.html?level=高层&stale=1',
            [('在任关键人物', f'{len(st["contacts"])} 人'), ('高层待核对', f'{st["stale"]} 人')],
            '同一伙伴内按姓名合并，已离任人员不计入。缺少拜访记录时一并提示。', '逐家确认对方任职情况，补全职务和最近一次接触日期。',
            watch=bool(st['stale']))
        n = st['quads'].get('待转化', 0)
        add('resources', '投入较多的伙伴中，哪些签约较少？',
            f'{len(st["points"])} 家具备可比资料，{n} 家投入较高、签约较少。' if st['points'] else '现有投入和合同数据不足，暂时无法判断转化。',
            'business.html?tab=resources&quad=待转化' if st['points'] else 'business.html?tab=resources',
            [('已填投入', f'{len(biz.resource_rows)} 家'), ('可比伙伴', f'{len(st["points"])} 家'),
             ('待转化', f'{n} 家' if st['points'] else '待补资料')],
            '投入指数取人、财、物对数归一后的均值。在可比伙伴内，以投入和合同归属金额各自的中位数分组。',
            '核对市场基金、试用样机与合同归属，再看是否有尚未落单的项目。', watch=bool(n) or not st['points'])
        add('sales', '今年有多少销售合同可以核对到伙伴？',
            f'{biz.period}，已关联 {biz.n} 笔，报告金额合计 {biz.total:,.2f} 元。' if biz.linked else '未能用合同号匹配同来源销售明细，暂不计算签约金额。',
            'business.html?tab=business', [('归属合同', f'{biz.n} 笔' if biz.linked else '待匹配'),
             ('销售报告金额', f'{biz.total:,.2f} 元' if biz.linked else '待匹配'), ('归属表未匹配', f'{biz.missing} 笔')],
            '按唯一合同号关联销售明细，金额取对应会计月的人民币报告金额。总代供货与签约口径重叠，不重复计算。',
            '核对没有匹配的合同号，再查看具体合同的项目和最终客户。', watch=not biz.linked or bool(biz.missing))
        linked = sum(bool(o.get('pid')) for o in self.opps)
        add('opps', '项目机会点的渠道都有对应伙伴吗？',
            f'{len(self.opps)} 条机会点中，{len(self.opps) - linked} 条还未对应到地图伙伴。' if self.opps else '当前地图未附项目机会点。',
            'map.html?tab=opps', [('项目机会点', f'{len(self.opps)} 条'), ('已匹配伙伴', f'{linked} 条')],
            '仅用完整伙伴名称或明确别名核对渠道。项目预计金额不计入签约额。', '核对渠道原文是否为企业全称，并补充项目阶段和预计招标时间。',
            watch=not self.opps or linked != len(self.opps))
        add('owners', '哪些伙伴还没有匹配到负责人？',
            f'{total} 家伙伴中，{st["unresolved"]} 家缺少可核对的负责人工号。', 'relation.html?unlinked=1',
            [('在册伙伴', f'{total} 家'), ('已匹配', f'{total - st["unresolved"]} 家'), ('待核实', f'{st["unresolved"]} 家')],
            '只按同来源的人员台账和负责人工号匹配。姓名相同不能作为关联依据。',
            '核对负责人工号字段和人力台账，避免因同名把伙伴分到其他人名下。', watch=bool(st['unresolved']))
        charts = {}
        def chart(key, title, unit, page, points):
            entries = []
            for label, value, filters in points:
                if not value:
                    continue
                display = f'{value:,.2f} 元' if unit == '元' else f'{value:,} {unit}'
                if unit == '元' and abs(value) >= 10000:
                    display = f'{value / 10000:,.2f} 万元'
                entries.append(dict(label=label, value=value, display=display,
                                    href=f'pt-{page}.html?' + urlencode(filters)))
            if entries:
                charts['partner_' + key] = dict(title=title, type='bar', unit=unit, points=entries)
        hits = Counter(h['kind'] for h in self.hits)
        chart('watch', '生效名单命中哪些业务', '项', 'watch',
              [(k, v, dict(tab='lists', hit=k)) for k, v in hits.most_common()])
        gaps = Counter(r['hi'] for r in st['gaps'])
        chart('relation', '重点伙伴的高层联系缺口', '家', 'relation',
              [(k, v, dict(gap=1, hi=k)) for k, v in gaps.most_common()])
        late = Counter(o['kind'] for r in self.relation_rows for o in r['overdue'])
        chart('actions', '各项动作待核实的伙伴数', '家', 'relation',
              [(io.ACTIONS[k], v, dict(view='actions', late=1, action=k)) for k, v in late.most_common()])
        absent = sum(c['level'] == '高层' and not c['last'] for c in st['contacts'])
        chart('people', '待更新的伙伴高层拜访记录', '人', 'people', [
            ('未记日期', absent, dict(level='高层', stale=1, contact='absent')),
            ('超过半年', st['stale'] - absent, dict(level='高层', stale=1, contact='expired'))])
        chart('resources', '投入与归属金额对照', '家', 'business',
              [(q, st['quads'].get(q), dict(tab='resources', quad=q)) for q in ('待转化', '双高', '需绑定', '观察')])
        if biz.linked:
            chart('sales', '各认证级别归属金额', '元', 'business',
                  [(t['label'], t['ytd'], dict(tab='business', tier=t['tier'])) for t in biz.tiers])
        chart('opps', '项目渠道与伙伴地图核对', '条', 'map', [
            ('待核对', len(self.opps) - linked, dict(tab='opps', matched=0)),
            ('已匹配', linked, dict(tab='opps', matched=1))])
        chart('owners', '负责人工号与人员台账核对', '家', 'relation', [
            ('待核对', st['unresolved'], dict(unlinked=1)), ('已匹配', total - st['unresolved'], dict(unlinked=0))])
        for question in questions:
            if question['available'] and question['id'] in charts:
                question['chart'] = charts[question['id']]
        return dict(self.meta, dependency=self.dependency, items=questions)
