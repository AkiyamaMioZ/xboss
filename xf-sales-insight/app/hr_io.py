"""人力数据接入。每批为一份在岗快照，附表以工号、BP 线和岗位关联。"""
from collections import Counter, defaultdict
import csv
from datetime import date
from decimal import Decimal
import io
import re

from . import learning, ops_io

# Only these attributes can reach the personnel database. Salary, phone number,
# personal IDs and unrelated source columns are deliberately excluded.
_LABELS = {
    'emp_id': '工号 员工工号 员工编号 人员编号 员工ID employee_id',
    'name': '姓名 员工姓名 人员姓名 名字 employee_name',
    'dept': '部门 所在部门 部门名称 组织 组织名称 所属部门 department',
    'position': '岗位 岗位名称 职务 职位名称 职位 job',
    'emp_type': '人员类型 用工类型 员工类型 员工性质 人员性质',
    'bg': '事业群 事业部 BG名称', 'bp_line': 'BP线 业务线 经营单元LV2 line',
    'min_dept': '最小部门 团队 组别 二级部门 team', 'division': '分工 分工名称',
    'job_family': '职位族 岗位族', 'role': '角色 人员角色', 'cadre_title': '干部职务 干部头衔',
    'deputy_id': '接替人工号 代理人工号', 'reserve_id': '储备人工号 后备工号',
    'mgr_id': '上级工号 直接上级工号 主管工号 直属主管工号 manager_id',
    'age': '年龄 年龄(岁)', 'hire': '入职日期 入司日期 入职时间', 'tenure': '司龄 司龄(年) 在岗年限',
    'work_years': '工龄 工龄(年) 工作年限', 'grade': '职级 个人职级', 'edu': '学历 最高学历',
    'recruit_type': '招聘类型 招聘来源', 'recruit_scene': '招聘场景',
    'perf': '本期绩效 最近绩效 最新绩效 绩效 绩效结果 绩效等级',
    'perf_prev': '上期绩效', 'perf_old': '上上期绩效 前两期绩效',
    'potential': '潜力分 潜力评分 潜力 盘点潜力分',
    'mlt_eval': '中长期评价', 'eval_3y': '3年评估 三年评估',
    'target': '个人年度目标 年度目标 个人目标 目标金额', 'output_ytd': '个人累计产出 实际产出 个人产出 累计产出',
    'sales_ytd': '个人累计销售额 个人销售额 累计销售额 销售额',
    'expected_per_head': '岗位预期人均产出 预期人均产出 岗位预期', 'metric': '产出口径 考核指标',
    'target_rev': '年度收入目标 BP线年度目标', 'actual_rev': '累计收入 实际收入 BP线累计收入',
    'hc_plan': 'HC预算 编制 计划编制 编制预算', 'cost_budget': '人力与费用预算',
    'labor': '岗位累计人力成本 岗位人力成本', 'expense': '报销额 报销金额 费用 报销',
    'visits': '客户拜访 拜访次数 客户拜访次数', 'opportunities': '新增商机 商机数',
    'attendance': '出勤率 出勤率(%)', 'leave': '请假天数 请假(天)', 'trip': '出差天数 出差(天)',
    'overtime': '加班小时 加班时长 加班(小时)', 'hours': '培训学时 学时',
    'values_score': '价值观评价', 'engagement': '敬业度', 'collab_360': '360协作',
    'month': '月份 期间 会计期 年月 period', 'output': '当月产出 月度产出',
    'action': '关键动作 行动项', 'due': '截止日 截止日期', 'status': '完成状态 动作状态 状态',
    'course': '课程名称 课程', 'category': '类别 课程类别', 'passed': '是否通过',
    'date': '日期 记录日期', 'event': '履历事项 事项', 'detail': '履历说明 事项说明',
    'as_of': '基准日 快照日期 统计日期 统计截止日 snapshot',
    'demo': '示例标记',
}
MONTH_REVENUE = [f'month_revenue_{i:02}' for i in range(1, 13)]
for _index, _key in enumerate(MONTH_REVENUE, 1):
    _LABELS[_key] = f'{_index}月收入 {_index:02}月收入 当年{_index}月收入'
PEOPLE = ('emp_id name dept position emp_type bg bp_line min_dept division job_family role cadre_title '
          'mgr_id deputy_id reserve_id age hire tenure work_years grade edu recruit_type recruit_scene perf_old perf_prev perf '
          'potential mlt_eval eval_3y target output_ytd metric values_score engagement collab_360 sales_ytd').split()
LINE = ['target_rev', 'actual_rev', 'hc_plan', 'cost_budget']
JOB = ['expected_per_head', 'labor']
MONTH = 'output expense visits opportunities attendance leave trip overtime'.split()
MASTER = PEOPLE + LINE + ['expected_per_head', 'as_of']
CORE = ['emp_id', 'name', 'dept', 'position']
MONEY = {'target', 'output_ytd', 'sales_ytd', 'target_rev', 'actual_rev', 'cost_budget', 'labor', 'expected_per_head', 'output', 'expense', *MONTH_REVENUE}
FORMATS = ['xlsx', 'csv', 'tsv', 'txt', 'json']
_DEFS = {
    'people': ('在岗人员', MASTER, CORE, '一人一行。年度目标和个人累计产出以万元为单位。'),
    'lines': ('商业计划', ['bp_line', *LINE, *MONTH_REVENUE], ['bp_line'], '每条业务线一行，收入单位为万元。各月收入填当月数，可按月累计。'),
    'jobs': ('岗位预期', ['bp_line', 'position', *JOB], ['bp_line', 'position'], '岗位成本填团队汇总，至少五人才可接入。'),
    'monthly': ('月度记录', ['emp_id', 'month', *MONTH], ['emp_id', 'month'], '当年同一工号每月一行。出勤率填写百分数。'),
    'actions': ('关键动作', ['emp_id', 'action', 'due', 'status'], ['emp_id', 'action', 'due'], '状态为未开始、进行中、已完成或延期。'),
    'training': ('参培记录', ['emp_id', 'date', 'course', 'category', 'hours', 'passed'], ['emp_id', 'date', 'course'], '是否通过可填是或否。'),
    'career': ('履历', ['emp_id', 'date', 'event', 'detail'], ['emp_id', 'date', 'event'], '仅填写工作相关履历。'),
}
NUMBERS = {
    # (minimum, maximum, whole number)
    'age': (0, 120, True), 'grade': (0, 100, True), 'tenure': (0, 100, False),
    'work_years': (0, 100, False), 'potential': (0, 100, False), 'hc_plan': (0, 1000000, True),
    'values_score': (0, 5, False), 'engagement': (0, 100, False), 'collab_360': (0, 5, False),
    'leave': (0, 31, False), 'trip': (0, 31, False), 'overtime': (0, 744, False),
    'visits': (0, 100000, True), 'opportunities': (0, 100000, True), 'hours': (0, 10000, False),
}
ALIASES = {re.sub(r'\s+', '', ops_io._plain(s)): k for k, aliases in _LABELS.items()
           for s in [k, *aliases.split()]}
DEMO = 'xBoss虚构人员'
REQUIRED = dict(zip(CORE, ['文本格式，保留前导零', '可使用化名', '支持列名“组织”', '支持列名“职位”']))


def label(key):
    return _LABELS[key].split()[0] + ('（万元）' if key in MONEY else '')


def fields():
    notes = dict(REQUIRED, as_of='同批使用同一个 YYYY-MM-DD',
                 emp_type='正式或合作，缺省为正式', bp_line='缺省按部门归组',
                 mgr_id='与在岗工号匹配', target='人民币万元', output_ytd='截至基准日，人民币万元',
                 sales_ytd='年初至基准日，人民币万元。与个人累计产出分开填报。',
                 potential='只接收已确认的 0–100 分', perf='A、B+、B、C、D')
    return [dict(key=k, label=label(k), required=k in CORE, note=v) for k, v in notes.items()]


def sheets():
    return [dict(name=title, columns=[label(k) for k in keys], note=note)
            for title, keys, _, note in _DEFS.values()]


def template(demo=False):
    keys = [*MASTER, 'demo'] if demo else MASTER
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([label(key) for key in keys])
    if demo:
        from .hr_demo import example, AS_OF
        data = example()
        for p in data['people']:
            line = p['bp_line']
            r = {**p, **data['lines'][line], 'as_of': AS_OF, 'demo': DEMO,
                 'expected_per_head': data['jobs'][p['position'] + '@' + line].get('expected_per_head')}
            writer.writerow([r.get(k, '') for k in keys])
    return out.getvalue().encode('utf-8-sig')


def _header(raw):
    t = re.sub(r'\s+', '', ops_io._plain(raw))
    if t in ALIASES:
        return ALIASES[t], ''
    key, unit = ops_io._header(t)
    money = ALIASES.get(key)
    return (money, unit) if money in MONEY else (None, '')


def number(k, v):
    if k in MONEY:
        if len(v) > 80:
            raise ValueError('金额过长')
        amount = ops_io._money(v, '万元', '万元')
        if amount < 0 or amount > 10**15:
            raise ValueError('金额须在 0 至 10 亿万元之间')
        return amount / 1_000_000
    lo, hi, integer = NUMBERS[k]
    if len(v) > 32 or not re.fullmatch(r'\d+(?:\.\d+)?', v):
        raise ValueError('请填写非负数')
    val = Decimal(v)
    if not lo <= val <= hi or (integer and val != int(val)):
        raise ValueError(f'请填写 {lo} 至 {hi} 之间的' + ('整数' if integer else '数值'))
    return int(val) if integer else float(val)


def _value(raw, k, unit):
    if isinstance(raw, ops_io._Invalid):
        raise ValueError(str(raw))
    v = ops_io._text(raw, 220 if k in ('detail', 'action') else 80)
    if not v:
        return None
    if k in MONEY:
        amount = ops_io._money(v, unit or '万元', '万元', isinstance(raw, ops_io._ExcelNumber))
        if amount < 0 or amount > 10**15:
            raise ValueError('请确认非负金额及币种')
        return amount / 1_000_000
    if k in NUMBERS:
        return number(k, v)
    if k == 'attendance':
        if '%' not in v and '％' not in v and 0 < ops_io._progress(v) <= 1:
            raise ValueError('请写明百分号，例如 98%')
        return ops_io._progress(v) / 100
    if k in ('as_of', 'due', 'date', 'hire'):
        return ops_io._date(v)
    if k == 'month':
        return ops_io._period(v)
    if k in ('emp_id', 'mgr_id', 'deputy_id', 'reserve_id'):
        if isinstance(raw, ops_io._ExcelNumber) and len(v.lstrip('0')) > 15:
            raise ValueError('长工号请改为文本，避免丢失精度')
        if not re.fullmatch(r'[\w.\-]{1,64}', v) or ops_io._summary_key(v):
            raise ValueError('请使用由文字、数字、点、短横线或下划线组成的工号')
    if k in ('bp_line', 'position', 'dept') and ('@' in v or '|' in v or ops_io._summary_key(v)):
        raise ValueError('分组名称不能是汇总行或含 @、|')
    if k == 'demo' and v != DEMO:
        raise ValueError('请勿改写示例标记，自有人员请使用空白模板')
    if k in ('emp_type', 'role'):
        v = {'正式员工': '正式' if k == 'emp_type' else '员工', '正式人员': '正式', '自有': '正式',
             '合作人员': '合作', '外包人员': '合作', '外包': '合作', '管理者': '干部', '主管': '干部'}.get(v, v)
    choices = {'emp_type': ('正式', '合作'), 'role': ('员工', '干部', '合作'),
               'status': ('进行中', '未开始', '延期', '已完成'), 'passed': ('是', '否')}
    if k.startswith('perf'):
        v = v.upper().replace('＋', '+')
        choices[k] = ('A', 'B+', 'B', 'C', 'D')
    if k in choices and v not in choices[k]:
        raise ValueError('可选值为' + '、'.join(choices[k]))
    if k == 'passed':
        return v == '是'
    if '\r' in v or '\n' in v or '\t' in v or v in ('__proto__', 'constructor', 'prototype'):
        raise ValueError('请使用单行有效文本')
    return v


def _kind(keys):
    # Detail exports may repeat name, department and position alongside each employee ID.
    if 'emp_id' in keys:
        for k, fields in [('training', {'course', 'date'}), ('actions', {'action', 'due'}),
                          ('career', {'event', 'date'}), ('monthly', {'month'})]:
            if fields <= keys and (k != 'monthly' or keys.intersection(MONTH)):
                return k
    if set(CORE).issubset(keys):
        return 'people'
    for k, anchor in [('training', 'course'), ('actions', 'action'), ('career', 'event'),
                      ('monthly', 'month'), ('jobs', 'position'), ('lines', 'bp_line')]:
        if anchor in keys and (k != 'jobs' or keys.intersection(JOB)) and (k != 'lines' or keys.intersection([*LINE, *MONTH_REVENUE])):
            return k
    if keys.intersection(CORE):
        return 'people'
    return None


def _normalize_person(row):
    p = {k: row.get(k) for k in PEOPLE}
    p['emp_type'] = p['emp_type'] or ('合作' if p['role'] == '合作' else '正式')
    p['role'] = p['role'] or ('合作' if p['emp_type'] == '合作' else '员工')
    if (p['emp_type'] == '合作') != (p['role'] == '合作'):
        raise ValueError('人员类型与角色不一致')
    p['bp_line'] = p['bp_line'] or p['dept']
    p['bg'] = p['bg'] or '未分事业群'
    p['min_dept'] = p['min_dept'] or p['dept']
    p['origin'] = row['origin']
    return p


def prepare(body, *, duplicate=None):
    errors, warnings = [], []

    def add(msg, at=None, k='', warn=False):
        issues = warnings if warn else errors
        if len(issues) >= 30:
            return
        issues.append(dict(message=msg, row=(at or {}).get('row', 0), field=label(k) if k else '',
                           sheet=(at or {}).get('sheet', '')))

    as_of = ops_io._date(ops_io._text(body['as_of'], 32)) if body.get('as_of') else None
    records = defaultdict(list)
    file_markers = set()
    seen = {}
    for _, file, sheet, rows, hidden, marked in ops_io._inputs(body.get('files')):
        if hidden or not rows:
            continue
        found = []
        for idx, (n, columns) in enumerate(rows[:12]):
            mapping = [_header(c) for c in columns]
            keys = {k for k, _ in mapping if k}
            table = _kind(keys)
            if table:
                found.append((len(keys), -idx, table, mapping, keys))
        if not found:
            add(f'跳过未识别的工作表「{sheet}」', warn=True)
            continue
        _, neg, table, mapping, keys = max(found, key=lambda item: item[:2])
        title, cols, required, _ = _DEFS[table]
        n, columns = rows[-neg]
        loc = dict(row=n, sheet=sheet, file=file)
        missing = set(required) - keys
        if missing:
            add(f'{title}缺少' + '、'.join(label(k) for k in sorted(missing)), loc)
            continue
        selected = [(i, k, u) for i, (k, u) in enumerate(mapping) if k in cols or k == 'demo']
        if len({k for _, k, _ in selected}) < len(selected):
            add('表头存在重复字段，请核对列名', loc)
            continue
        other = [c for i, c in enumerate(columns) if c.strip() and not any(j == i for j, _, _ in selected)]
        if other:
            add(f'「{sheet}」中 {len(other)} 列不进入人员快照，包括' + '、'.join(c[:20] for c in other[:3]), loc, warn=True)
        if any(k in MONEY for _, k, _ in selected):
            if any(ops_io._plain(c) in ops_io._MONEY_META for c in other):
                add('请先将每列金额统一为人民币，在对应列名中写明单位并移除独立单位或币种列', loc)
            if any(k in MONEY and not unit for _, k, unit in selected):
                add('未标单位的金额列按人民币万元读取，请确认单位', loc, warn=True)
        for n, cells in rows[1-neg:]:
            loc = dict(row=n, sheet=sheet, file=file)
            if any(c.strip() for c in cells[len(columns):]):
                add('数据列多于表头列，请核对分隔符与千分位', loc)
                continue
            row = dict(origin=loc)
            for i, k, unit in selected:
                try:
                    value = _value(cells[i] if i < len(cells) else '', k, unit)
                    if value is None and k in required:
                        raise ValueError('必填项为空')
                    row[k] = value
                except ValueError as e:
                    add(str(e), loc, k)
            if not all(row.get(k) for k in required):
                continue
            if row.get('as_of'):
                if as_of and as_of != row['as_of']:
                    add('一批人员只支持一个基准日', loc, 'as_of')
                as_of = row['as_of']
            if marked and table == 'people' and row.get('demo') != DEMO:
                add('工作簿含演示标记，自有数据请粘贴到空白模板', loc)
            file_markers.add(marked or row.get('demo') == DEMO)
            if duplicate is not None:
                business_keys = ('emp_id',) if table == 'people' else required
                identity = table, tuple(row[k] for k in business_keys)
                first = seen.setdefault(identity, row)
                if first is not row:
                    diff = [label(k) for k in cols if first.get(k) != row.get(k)]
                    if diff:
                        add(f'{title}业务键重复，与{first["origin"]["sheet"]}第{first["origin"]["row"]}行冲突，'
                            + '请核对' + '、'.join(diff), loc)
                    else:
                        duplicate(title, ' · '.join(identity[1]), first, row)
                    continue
            records[table].append(row)
    if not as_of:
        as_of = learning._now().date().isoformat()
        add(f'未填基准日，暂按 {as_of} 计算，请核对后确认', warn=True)
    if not records['people']:
        add('请选择至少含工号、姓名、部门、岗位四列的在岗人员表')
    if len(records['people']) > 10000:
        add('单次最多接入 10,000 名在岗人员')
    if any(not r.get('emp_type') and r.get('role') != '合作' for r in records['people']):
        add('未注明人员类型的记录按正式员工统计', warn=True)
    if any(not r.get('bp_line') for r in records['people']):
        add('未注明 BP 线的记录按部门归组，请确认名称一致', warn=True)
    marks = {r.get('demo') for r in records['people']}
    demo = DEMO in marks
    if len(file_markers) > 1 or demo and len(marks) != 1:
        add('虚构人员示例不能与自有人员混合导入')
    if demo:
        add('示例版本仍标记为虚构数据，请勿混入自有记录', warn=True)
    data = _assemble(records, as_of, add)
    name = ops_io._text(body.get('name', ''), 72) or ('人力示例' if demo else '在岗人员') + ' · ' + as_of
    sample = [*CORE, 'bp_line', 'emp_type']
    report = dict(ok=not errors, name=name, count=len(data['people']), as_of=as_of, demo=demo,
                  errors=errors, warnings=warnings, columns=[label(k) for k in sample],
                  rows=[[r[k] for k in sample] for r in data['people'][:5]])
    return report, data


def _assemble(records, as_of, add):
    people, lines, jobs = {}, {}, {}
    bg, counts = {}, Counter()
    snapshot = date.fromisoformat(as_of)

    def group(store, key, fields, row):
        d = store.setdefault(key, {})
        for k in fields:
            if row.get(k) is not None:
                if k in d and d[k] != row[k]:
                    add(f'{key} 的同一分组有不同取值，请核对', row['origin'], k)
                d[k] = row[k]

    for row in records['people']:
        try:
            p = _normalize_person(row)
        except ValueError as e:
            add(str(e), row['origin'])
            continue
        eid, line = p['emp_id'], p['bp_line']
        if eid in people:
            add('工号重复，请保留一条在岗记录', p['origin'], 'emp_id')
            continue
        people[eid] = p
        if p['hire']:
            delta = (snapshot - date.fromisoformat(p['hire'])).days
            if delta < 0:
                add('入职日期晚于基准日', p['origin'], 'hire')
            else:
                p['tenure'] = round(delta / 365.2425, 2)
        if line in bg and bg[line] != p['bg']:
            add('同一 BP 线对应多个事业群，请核对归属', p['origin'], 'bp_line')
        bg[line] = p['bg']
        group(lines, line, LINE, row)
        code = p['position'] + '@' + line
        group(jobs, code, JOB, row)
        counts[code] += 1
    seen = set()
    for p in people.values():
        key = p['emp_id']
        path = set()
        while key in people and key not in seen:
            if key in path:
                add('上级工号存在循环引用', p['origin'], 'mgr_id')
                break
            path.add(key)
            key = people[key].get('mgr_id')
        seen.update(path)
        for field in ('deputy_id', 'reserve_id'):
            code = p.get(field)
            if code and (p['role'] != '干部' or code not in people or code == p['emp_id'] or
                         people[code]['emp_type'] != '正式'):
                add('请在干部行填写另一位在岗正式员工的工号', p['origin'], field)
        if p.get('deputy_id') and p['deputy_id'] == p['reserve_id']:
            add('接替人和储备人不能重复', p['origin'], 'reserve_id')
        if p['mgr_id'] and p['mgr_id'] not in people:
            add('上级工号未出现在本批人员中，暂不关联', p['origin'], 'mgr_id', warn=True)
    for k, store, fields in [('lines', lines, [*LINE, *MONTH_REVENUE]), ('jobs', jobs, JOB)]:
        for r in records[k]:
            key = (r['position'] + '@' if k == 'jobs' else '') + r['bp_line']
            if key not in store:
                add(f'{key} 没有对应在岗人员，请核对岗位与 BP 线', r['origin'])
                continue
            if r.get('labor') is not None and counts[key] < 5:
                add('不足 5 人的分组不接入人力成本', r['origin'], 'labor')
            group(store, key, fields, r)
    end = as_of[:7].replace('-', '')
    for key, line in lines.items():
        by_month = {}
        for i, field in enumerate(MONTH_REVENUE, 1):
            amount = line.pop(field, None)
            if amount is None:
                continue
            if i > snapshot.month:
                add(f'{key} 的实际收入月份晚于基准日', k=field)
            by_month[f'{snapshot.year:04}{i:02}'] = amount
        if by_month:
            line['by_month'] = by_month
            if len(by_month) == snapshot.month:
                total = round(sum(by_month.values()), 6)
                if line.get('actual_rev') is not None and line['actual_rev'] != total:
                    add(f'{key} 的当月收入合计与累计收入不一致', k='actual_rev')
                else:
                    line['actual_rev'] = total
            elif len(by_month) < snapshot.month:
                add(f'{key} 的各月收入未填齐，只展示可以核对的月份', warn=True)
    linked = {}
    for table in ('monthly', 'training', 'actions', 'career'):
        attached = defaultdict(list)
        unique = set()
        for r in records[table]:
            eid = r['emp_id']
            if eid not in people:
                add('工号不在本批在岗人员表中', r['origin'], 'emp_id')
                continue
            identity = tuple(r[k] for k in _DEFS[table][2])
            if identity in unique:
                add('同一工号的同一条附表记录重复，请核对', r['origin'])
            unique.add(identity)
            if table == 'monthly' and (r['month'][:4] != end[:4] or r['month'] > end):
                add('月度记录须在基准日当年且不晚于快照月份', r['origin'], 'month')
            if table == 'monthly' and people[eid].get('hire') and r['month'] < people[eid]['hire'][:7].replace('-', ''):
                add('月度记录早于入职月份', r['origin'], 'month')
            if table in ('training', 'career') and r['date'] > as_of:
                add('日期晚于快照日', r['origin'], 'date')
            if table == 'actions' and r.get('status') != '已完成':
                r['status'] = '延期' if r['due'] < as_of else r.get('status') or '未开始'
            attached[eid].append(r)
        linked[table] = dict(attached)
    return dict(people=list(people.values()), lines=lines, jobs=jobs, **linked)
