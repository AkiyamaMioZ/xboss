"""One field dictionary for the POC editor, preview, validation and CSV intake."""
import csv
from datetime import date
from decimal import Decimal
import io
import re

from . import learning

STAGES = ['申请', '价值评估', '资源确认', '测试执行', '技术确认', '转化跟踪', '已结束', '已终止']
TERMS = {
    'owner': ('销售负责人工号', 'employee'), 'sales': ('负责人姓名（无工号时）', 'text'),
    'amount': ('商机金额（元）', 'money'), 'margin': ('预计毛利率（%）', 'percent'),
    'before': ('验证前成交概率（%）', 'percent'), 'after': ('验证后成交概率（%）', 'percent'),
    'competitor': ('竞争对手', 'text'), 'technical': ('技术决策人', 'text'),
    'buyer': ('采购决策人', 'text'), 'need': ('客户关键诉求', 'memo'),
    'impact': ('测试影响采购', ['待核实', '是', '否']),
    'budget': ('预算金额（元）', 'money'), 'funding': ('预算来源', 'text'),
    'approval': ('预算审批', ['待确认', '审批中', '已批准', '未批准']),
    'funded': ('资金落实', ['待确认', '已落实', '未落实']),
    'expires': ('预算有效期至', 'date'), 'bid': ('招标日', 'date'),
    'window': ('采购窗口开始', 'date'), 'deadline': ('采购窗口结束', 'date'),
    'sign': ('预计签约日', 'date'), 'won_amount': ('实际合同金额（元）', 'money'),
    'loss': ('失单原因', 'memo')
}
RUN = {
    'code': ('POC编号', 'text'), 'deal': ('商机编号', 'text'), 'title': ('验证目标', 'text'),
    'stage': ('阶段', STAGES), 'start': ('测试开始日', 'date'), 'end': ('计划完成日', 'date'),
    'decision': ('投入决策', ['待评估', '同意投入', '暂缓', '不予投入']),
    'reason': ('决策依据或例外说明', 'memo'),
    'result': ('技术结论', ['待验证', '通过', '未通过']), 'finished': ('实际验证日', 'date'),
    'accepted': ('客户确认', ['待确认', '认可', '不认可']),
    'release': ('资源释放', ['未占用', '使用中', '已释放']),
    'next': ('下一步或终止原因', 'memo')
}
LINES = {
    'resources': {
        'kind': ('资源类型', ['设备', '人力', '差旅', '外采', '其他']),
        'name': ('资源名称或设备编号', 'text'), 'emp': ('投入人工号', 'employee'),
        'plan': ('预计数量', 'qty'), 'rate': ('预计单价（元）', 'money'),
        'used': ('实际数量', 'qty'), 'price': ('实际单价（元）', 'money')
    },
    'supports': {
        'kind': ('支持类型', ['产品', '研发', '售前', '设备', '高层协调', '其他']),
        'request': ('支持内容', 'text'), 'lead': ('支持负责人', 'text'),
        'due': ('最晚到位日', 'date'), 'state': ('支持进度', ['待安排', '协调中', '已到位', '取消'])
    },
    'tests': {
        'metric': ('验证指标', 'text'), 'pain': ('客户痛点', 'text'), 'advantage': ('差异化主张', 'text'),
        'environment': ('测试环境和方法', 'text'), 'criteria': ('验收标准', 'text'),
        'agreed': ('客户同意标准', ['待确认', '是', '否']), 'other': ('竞品结果', 'text'),
        'ours': ('我方实测', 'text'), 'verdict': ('单项结论', ['待测', '通过', '未通过', '持平']),
        'ack': ('客户认可结果', ['待确认', '是', '否']), 'influence': ('影响采购', ['待确认', '是', '否']),
        'evidence': ('报告编号或证据路径', 'text')
    }
}
SCHEMA = dict(run=RUN, terms=TERMS, **LINES)
LABELS = dict(resources='资源投入', supports='需要的支持', tests='可验证差异化')


def clean(raw, spec):
    if not isinstance(raw, dict) or raw.keys() - spec.keys():
        raise ValueError('含未定义字段，请重新载入模板')
    out = {}
    for key, (label, kind) in spec.items():
        value = learning._text(raw.get(key, ''), 1000 if kind == 'memo' else 240)
        if '\x00' in value:
            raise ValueError(label+'含有非法字符')
        if isinstance(kind, list):
            value = value or kind[0]
            if value not in kind:
                raise ValueError(label+'只能填 '+ ' / '.join(kind))
        elif value and kind == 'date':
            try:
                day = date.fromisoformat(value)
                if day.isoformat() != value or day.year < 1900:
                    raise ValueError()
            except ValueError:
                raise ValueError(label+'请用 YYYY-MM-DD')
        elif value and kind in ('money', 'percent', 'qty'):
            if not re.fullmatch(r'[0-9]{1,12}(?:\.[0-9]{1,2})?', value):
                raise ValueError(label+'需填非负数，最多两位小数')
            number = Decimal(value)
            if kind == 'percent' and number > 100 or kind == 'qty' and number > 100000:
                raise ValueError(label+'超过上限')
            value = format(number.normalize(), 'f')
        out[key] = value
    return out


def parse(raw, deal, today):
    if not isinstance(raw, dict) or raw.keys() - SCHEMA.keys():
        raise ValueError('请核对 POC 数据')
    r, t = clean(raw.get('run'), RUN), clean(raw.get('terms', {}), TERMS)
    if not re.fullmatch(r'[\w./-]{1,64}', r['code']) or not r['title']:
        raise ValueError('请填写验证目标及唯一 POC 编号，编号限 64 个文字、数字、点、斜杠、横线或下划线')
    if not deal or r['deal'] != deal['code']:
        raise ValueError('请关联当前工作区已有的商机编号')
    if t['owner'] and t['sales']:
        raise ValueError('已选工号，请清空手填负责人姓名')
    if t['won_amount'] and deal['outcome'] != 'won' or t['loss'] and deal['outcome'] != 'lost':
        raise ValueError('请先在商机台账核对成交或失单结果')
    for a, b in ((r['start'], r['end']), (r['start'], r['finished']), (t['window'], t['deadline'])):
        if a and b and a > b:
            raise ValueError('开始日不得晚于结束日或实际验证日')
    if r['finished'] > today or (r['result'] != '待验证') != bool(r['finished']):
        raise ValueError('技术结论与实际验证日须同时填写，实际验证日不能晚于今天')
    if r['stage'] in STAGES[3:7] and r['decision'] != '同意投入':
        raise ValueError('执行测试前请确认投入决策')
    if r['stage'] in STAGES[5:7] and r['result'] == '待验证':
        raise ValueError('请先登记技术结论和实际验证日')
    if r['stage'] == '已终止' and not r['next']:
        raise ValueError('请填写终止原因')
    obj = dict(run=r, terms=t)
    for group, spec in LINES.items():
        values = raw.get(group, [])
        if not isinstance(values, list) or len(values) > 40:
            raise ValueError('每类明细限 40 行')
        obj[group] = [clean(v, spec) for v in values]
        if len(set(map(learning._json, obj[group]))) != len(values):
            raise ValueError(LABELS[group]+'中有重复明细，请合并同类项')
    for line in obj['resources']:
        if not (line['name'] and line['plan'] and line['rate']):
            raise ValueError('每项资源需填写名称、预计数量和单价，无成本请填 0')
        if bool(line['used']) != bool(line['price']):
            raise ValueError('实际数量和实际单价须成对填写，未发生可留空')
        if line['emp'] and line['kind'] != '人力':
            raise ValueError('投入人工号只能用于人力资源行')
    if any(not s['request'] for s in obj['supports']):
        raise ValueError('请填写每项支持的内容')
    for test in obj['tests']:
        if not test['metric'] or test['verdict'] != '待测' and not (test['criteria'] and test['ours']):
            raise ValueError('请填写验证指标，已测项目还需验收标准和我方实测结果')
    if r['result'] == '通过' and any(a['verdict'] == '未通过' for a in obj['tests']) and not r['reason']:
        raise ValueError('存在未通过的指标，请补充整体通过的依据')
    return obj


def csv_rows(text):
    """Repeat the POC code on continuation rows. Never infer a deal from a customer name."""
    if not isinstance(text, str) or len(text.encode('utf-8')) > 1024*1024:
        raise ValueError('请选择 1 MB 以内的 UTF-8 CSV')
    schema = {label: (section, k) for section, spec in SCHEMA.items() for k, (label, kind) in spec.items()}
    rows = {}
    reader = csv.reader(io.StringIO(text.lstrip('\ufeff')), strict=True)
    try:
        headers = [s.strip() for s in next(reader, [])]
        if len(set(headers)) != len(headers) or not {'POC编号','商机编号','验证目标'} <= set(headers):
            raise ValueError('首行请保留 POC编号、商机编号、验证目标，列名不能重复')
        if set(headers)-schema.keys():
            raise ValueError('模板中没有此列 '+next(iter(set(headers)-schema.keys()))[:60])
        for n, cells in enumerate(reader, 2):
            if not any(v.strip() for v in cells):
                continue
            if n > 501 or len(cells) != len(headers):
                raise ValueError(f'请核对第 {n} 行列数及总行数（最多 500 行）')
            code = cells[headers.index('POC编号')].strip()
            if not code:
                raise ValueError(f'第 {n} 行缺 POC 编号')
            item = rows.setdefault(code, dict(run={}, terms={}, resources=[], supports=[], tests=[]))
            parts = {k: {} for k in LINES}
            for label, value in zip(headers, cells):
                value = value.strip()
                if not value:
                    continue
                group, key = schema[label]
                target = parts[group] if group in parts else item[group]
                if key in target and target[key] != value:
                    raise ValueError(f'第 {n} 行 {label} 与同一 POC 的信息冲突')
                target[key] = value
            for k, part in parts.items():
                if part:
                    item[k].append(part)
    except csv.Error:
        raise ValueError('CSV 格式有误，请核对分隔符和引号')
    if not rows:
        raise ValueError('未找到可导入的记录')
    return list(rows.values())
