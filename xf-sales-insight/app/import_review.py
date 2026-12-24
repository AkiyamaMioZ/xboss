"""按规范业务键复核台账。明细仅随预览保留，版本中保存统计和确认依据。"""
from collections import defaultdict
from decimal import Decimal
import json
import secrets

from . import hr_io, ops_io, partner_io

PAGE_SIZE = 20
REMOVED = '原记录未保留'
DUPLICATE = '合并完全重复行'
ORDINARY = '其他字段变化'
ADDED = '新增记录'


def location(row):
    source = row.get('origin', row)
    sheet, line = source.get('sheet'), source.get('row') or source.get('line')
    if source.get('file') and source['file'] != sheet:
        sheet = f'{source["file"]} / {sheet}'
    return ' · '.join(str(x) for x in (sheet, f'第 {line} 行' if line else '') if x)


def display(value):
    if value is None or value == '':
        return '空'
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False, sort_keys=True)
    if isinstance(value, tuple):
        return ' / '.join(display(v) for v in value)
    return str(value)


def yuan(value):
    return f'{Decimal(value) / 100:,.2f} 元' if value is not None else '空'


class Review:
    def __init__(self):
        self.counts = dict(added=0, changed=0, removed=0, unchanged=0, duplicates=0)
        self.items = defaultdict(list)
        self.totals = []
        self.checks = {}

    def add(self, group, table, key, changes, source=''):
        if group not in (ORDINARY, ADDED) and group not in self.checks:
            self.checks[group] = secrets.token_urlsafe(12)
        self.items[group].append((table, key, changes, source))

    def duplicate(self, table, key, first, row):
        self.counts['duplicates'] += 1
        self.add(DUPLICATE, table, key, [('保留首行，跳过重复行', location(first), location(row))])

    def compare(self, table, old, new, labels, protected, group, money=()):
        """一个业务键计一条，变更多个字段仍只计一次。"""
        def describe(row):
            # 新增和移除也展示关键值，便于区分改号、归属调整和实际撤销。
            parts = [location(row)]
            for field in ('name', 'dept', 'position', 'customer', 'owner_id', 'partner', 'amount', 'revenue', 'target'):
                value = row.get(field)
                if field in labels and value is not None:
                    text = yuan(value) if field in money else display(value)
                    parts.append(f'{labels[field]} {text}')
            return ' · '.join(filter(None, parts))

        for key, after in new.items():
            before = old.get(key)
            identity = ' · '.join(map(str, key)) if isinstance(key, tuple) else key
            if before is None:
                self.counts['added'] += 1
                self.add(ADDED, table, identity, [], describe(after))
                continue
            changes, critical = [], False
            for k, label in labels.items():
                a, b = before.get(k), after.get(k)
                if a != b:
                    fmt = yuan if k in money else display
                    changes.append((label, fmt(a), fmt(b)))
                    critical |= k in protected
            if changes:
                self.counts['changed'] += 1
                self.add(group if critical else ORDINARY, table, identity, changes, location(after))
            else:
                self.counts['unchanged'] += 1
        for key in old:
            if key in new:
                continue
            identity = ' · '.join(map(str, key)) if isinstance(key, tuple) else key
            self.counts['removed'] += 1
            self.add(REMOVED, table, identity, [], describe(old[key]))

    def page(self, group, offset=0):
        if not isinstance(group, str) or group not in self.items or type(offset) is not int or not 0 <= offset < len(self.items[group]):
            raise ValueError('请选择有效的差异范围')
        return dict(group=group, offset=offset, rows=self.items[group][offset:offset + PAGE_SIZE])

    def summary(self):
        order = [*self.checks, ORDINARY, ADDED]
        groups = [dict(label=k, count=len(self.items[k]), check=self.checks.get(k, ''))
                  for k in order if k in self.items]
        return dict(counts=self.counts.copy(), totals=self.totals, groups=groups,
                    page=self.page(groups[0]['label']) if groups else None, page_size=PAGE_SIZE)

    def confirm(self, body):
        reason = ''
        if self.checks:
            checks = body.get('checks')
            if (not isinstance(checks, list) or not all(isinstance(v, str) for v in checks)
                    or len(checks) != len(self.checks) or set(checks) != set(self.checks.values())):
                raise ValueError('请逐类确认本次预览的关键变更，再提交')
            reason = body.get('reason')
            if not isinstance(reason, str) or not 1 <= len(reason.strip()) <= 200:
                raise ValueError('请填写本次关键变更的确认原因，最多 200 字')
            reason = ops_io._text(reason.strip(), 200)
        return dict(counts=self.counts.copy(), confirmed={k: len(self.items[k]) for k in self.checks}, reason=reason)


def operations(review, old, new):
    for table, spec in ops_io.SCHEMA.items():
        code = ops_io.KEYS[table]
        labels = {f['key']: f['label'] for f in spec['fields']}
        money = {f['key'] for f in spec['fields'] if f['type'] == 'money'}
        before = {(r['period'], r[code]): r for r in old.get(table, ())}
        after = {(r['period'], r[code]): r for r in new[table]}
        protected = money | {'office', 'customer', 'name', 'project', 'due'}
        review.compare(spec['label'], before, after, labels, protected, spec['label'] + '关键字段', money)
        if table == 'ledger':
            # 只合计发生额，不把项目快照、应收余额跨月累加。区分缺失和零。
            for k in ('orders', 'revenue', 'cash', 'gross_profit', 'expense'):
                sums = [[r[k] for r in rows.values() if r[k] is not None] for rows in (before, after)]
                if any(sums):
                    review.totals.append([labels[k], *[f'{yuan(sum(s))}（{len(s)} 行）' if s else '未提供' for s in sums]])
            continue
        # 比较相邻快照，既包括新月份，也包括补报插入的历史月份。已确认过的相邻记录不重复提示。
        last, historical = {}, {}
        for key in sorted(before.keys() | after.keys()):
            if key not in after:
                historical[key[1]] = before[key]
                continue
            row = after[key]
            prev = last.get(key[1]) or historical.get(key[1])
            last[key[1]] = row
            if not prev:
                continue
            prev_key = prev['period'], key[1]
            changes = []
            for k in ('office', 'customer', 'project', 'amount', 'paid'):
                a, b = prev.get(k), row.get(k)
                if a == b or k == 'paid' and a < b:
                    continue
                if (prev_key in before and key in before and before[prev_key].get(k) == a
                        and before[key].get(k) == b):
                    continue
                fmt = yuan if k in money else display
                changes.append((labels[k], fmt(a), fmt(b)))
            if changes:
                review.add('跨月归属或金额变化、累计已收回退', spec['label'],
                           f"{key[1]} · {prev['period']} → {key[0]}", changes, location(row))


def workforce(review, state, data):
    old = state.data if state else {}
    for kind, (title, fields, keys, _) in hr_io._DEFS.items():
        def index(source):
            values = source.get(kind, {})
            if kind == 'people':
                return {r['emp_id']: r for r in values}
            if kind in ('lines', 'jobs'):
                return {k: v for k, v in values.items() if v}
            return {tuple(r[k] for k in keys): r for rows in values.values() for r in rows}

        selected = hr_io.PEOPLE if kind == 'people' else fields
        labels = {k: hr_io.label(k) for k in selected if k not in hr_io.MONTH_REVENUE}
        if kind == 'lines':
            labels['by_month'] = '分月收入（万元）'
        protected = set(hr_io.MONEY) | {'name', 'dept', 'bg', 'bp_line', 'position', 'mgr_id', 'emp_type',
                                        'min_dept', 'role', 'metric', 'perf', 'grade', 'by_month', 'hc_plan', 'hire'}
        review.compare(title, index(old), index(data), labels, protected, '人员归属、考核与人效')
    if state:
        # 旧版的手工修订不随整批导入迁移，即使本次工作簿与原始表完全一致也要单独说明。
        for (scope, key, field), edit in state.edits.items():
            if edit['value'] is not None:
                label = hr_io.label(field) if scope != 'issue' else '协同阶段'
                review.add('旧版修订不沿用', '人效修订', key, [(label, display(edit['value']), '仅保留在旧版')])


def partners(review, state, data):
    old = state.data if state else {}
    # 同一伙伴允许多个行业、联系人和地图行。按伙伴聚合，忽略行号、来源及排列顺序。
    def index(source, kind):
        groups = defaultdict(list)
        names = {}
        for r in source.get('rows', ()):
            if r.get('code'):
                names[r['pid']] = ('伙伴编码', r['code'])
            else:
                names.setdefault(r['pid'], ('伙伴名称', r['name']))
        for row in source.get(kind, ()):
            partner = names.get(row.get('pid'), ('渠道', row.get('channel', '未关联')))
            key = partner
            if kind == 'deals':
                key = row['contract']
            elif kind == 'actions' and row.get('stamp'):
                key = ('记录号', row['stamp'])
            fields = {k: display(v) for k, v in row.items() if k not in ('pid', 'supplier_pid', 'line', 'sheet', 'seq')}
            if kind in ('actions', 'deals'):
                fields['partner'] = ' · '.join(partner)
            groups[key].append(fields)
        result = {}
        for key, rows in groups.items():
            # 排整行，保留行业与负责人等字段之间的对应关系，不能将每列独立排序。
            rows.sort(key=lambda r: tuple(sorted(r.items())))
            keys = {k for r in rows for k in r}
            result[key] = {k: tuple(r.get(k) for r in rows) for k in keys}
            result[key]['records'] = len(rows)
        return result

    for kind, label in [('rows', '伙伴地图'), ('opps', '商机'), *((k, v[0]) for k, v in partner_io.AUX.items())]:
        before, after = index(old, kind), index(data, kind)
        fields = {k for side in (before, after) for r in side.values() for k in r}
        labels = {k: partner_io.LABELS.get(k, partner_io.OPPS.get(k, k)) for k in sorted(fields)}
        labels.update(partner='归属伙伴', group='分组', records='记录数')
        protected = {'name', 'code', 'owner', 'owner_id', 'tier', 'supplier', 'pool', 'contract', 'partner',
                     'rep_office', 'flag', 'scope', 'amount_text', 'records', *partner_io.RESOURCES}
        review.compare(label, before, after, labels, protected, '伙伴归属、认证与合同')
    if state and state.logs:
        review.add('旧版快捷录入不沿用', '伙伴地图', '快捷录入',
                   [('独立记录', f'{len(state.logs)} 条', '仅保留在旧版')])
