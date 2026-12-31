"""One field dictionary for the POC editor, preview, validation and CSV intake."""
import csv
from datetime import date
from decimal import Decimal
import io
import re

from . import learning

STAGES = ['待调研','调研中','待评估','资源准备中','测试中','整改复测中','待验收','已暂停','已完成','已终止']
OLD_STAGES = dict(zip(['申请','价值评估','资源确认','测试执行','技术确认','转化跟踪','已结束'],
                      ['待调研','待评估','资源准备中','测试中','待验收','已完成','已完成']))
EXECUTION = {'测试中','整改复测中','待验收','已完成'}
ACCOUNT = ('industry','region','account_level')
LEVELS = ['待定', '战略', '核心', '商业', '一般']
CATEGORIES = ['功能', '性能', '兼容性', '解决方案', '业务场景']
YES_NO = ['待确认', '是', '否']
FACILITY = ['待确认', '满足', '不满足', '不适用']
TERMS = {
    'industry': ('行业', 'text'), 'region': ('区域', 'text'),
    'account_level': ('客户等级', LEVELS), 'project_level': ('项目等级', LEVELS),
    'purchase': ('预计采购日期', 'date'), 'application': ('主要应用场景', 'text'),
    'pm': ('产品经理对接人', 'text'),
    'tracking': ('在跟商机状态', ['跟进中','暂停跟进']),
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
    'code': ('POC编号', 'text'), 'deal': ('机会点编码', 'text'), 'title': ('项目名称', 'text'),
    'objective': ('采购目标与验证目的','memo'), 'manager': ('本项目产品经理（如不同）','text'),
    'technical_contact': ('客户技术对接人','text'), 'plan_note': ('方案与资源评估依据','memo'),
    'categories': ('测试类别', 'types'), 'focus': ('测试重点', 'memo'),
    'contacted': ('是否有前期沟通', YES_NO), 'brief': ('前期沟通要点', 'memo'),
    'support_mode': ('支持方式', ['待确认', '远程', '现场', '远程与现场']),
    'site': ('现场设备设施是否支持', ['待确认', '支持', '部分支持', '不支持', '不适用']),
    'power': ('供电', FACILITY), 'cooling': ('机柜与散热', FACILITY),
    'network': ('网络连通', FACILITY), 'access': ('远程接入授权', FACILITY),
    'site_note': ('现场缺口与解决措施', 'memo'),
    'model_state': ('模型准备情况', ['待确认', '已有模型', '需要选型', '不涉及']),
    'model': ('模型名称与版本', 'text'), 'precision': ('精度与量化', 'text'),
    'tuning': ('需要微调', YES_NO), 'algorithm': ('需要算法开发', YES_NO),
    'knowledge': ('需要知识库', YES_NO), 'dataset': ('数据与授权准备', ['待确认', '已就绪', '未就绪', '不适用']),
    'ai_scope': ('模型及知识库需求说明', 'memo'), 'performance': ('模型性能需求', 'memo'),
    'stage': ('阶段', STAGES), 'start': ('测试开始日', 'date'), 'end': ('计划完成日', 'date'),
    'decision': ('投入决策', ['待评估', '同意投入', '暂缓', '不予投入']),
    'reason': ('决策依据或例外说明', 'memo'),
    'result': ('技术结论', ['待验证','通过','有条件通过','部分通过','未通过']), 'finished': ('实际验证日', 'date'),
    'accepted': ('客户确认', ['待确认', '认可', '不认可']),
    'release': ('资源释放', ['未占用', '使用中', '已释放']),
    'next': ('下一步或终止原因', 'memo')
}
LINES = {
    'tasks': {
        'task_id': ('任务编号','text'), 'task_name': ('任务名称','text'),
        'category': ('任务类别', CATEGORIES), 'critical': ('关键任务',['是','否']),
        'assignee': ('任务负责人','text'), 'due_on': ('任务计划完成日','date'),
        'target': ('任务验收要求','memo'), 'context': ('任务测试条件','memo'),
        'target_scene': ('关联场景编号','text')
    },
    'attempts': {
        'task_ref': ('实测所属任务编号','text'), 'tested_on': ('实测日期','date'),
        'operator': ('测试人','text'), 'change': ('测试环境与整改内容','memo'),
        'observed': ('本次实测结果','memo'), 'judgment': ('本次结论',['待核验','通过','未通过']),
        'report': ('本次报告依据','text'), 'comparable': ('本次口径一致',YES_NO),
        'load': ('本次并发','positive'), 'delay': ('本次首字延迟 P95（ms）','metric'),
        'throughput': ('本次总吞吐（token/s）','metric'), 'accuracy': ('本次准确率（%）','percent')
    },
    'scenes': {
        'scene': ('业务场景', 'text'), 'department': ('使用部门', 'text'),
        'scene_id': ('场景编号','text'), 'users': ('使用人数','positive'),
        'peak': ('高峰时段与业务量','text'), 'priority': ('场景优先级',['待定','高','中','低']),
        'expected': ('业务效果与响应要求','text'),
        'workload': ('业务流程与样本', 'memo'),
        'concurrency': ('目标并发', 'positive'), 'measured': ('实测并发', 'positive'),
        'inputs': ('输入长度（token）', 'positive'), 'outputs': ('输出长度（token）', 'positive'),
        'ttft': ('目标首字延迟 P95（ms）', 'metric'), 'actual_ttft': ('实测首字延迟 P95（ms）', 'metric'),
        'speed': ('目标总吞吐（token/s）', 'metric'), 'actual_speed': ('实测总吞吐（token/s）', 'metric'),
        'quality': ('目标准确率（%）', 'percent'), 'actual_quality': ('实测准确率（%）', 'percent'),
        'matched': ('测试口径一致', YES_NO), 'basis': ('样本口径与报告编号', 'text')
    },
    'hardware': {
        'device': ('测试硬件型号', 'text'), 'units': ('设备台数', 'positive'),
        'cpu': ('CPU 配置', 'text'), 'ram': ('单机内存（GB）', 'metric'),
        'accelerator': ('GPU 或加速卡型号', 'text'), 'cards': ('单机卡数', 'positive'),
        'vram': ('单卡显存（GB）', 'metric'), 'disk': ('存储配置', 'text'),
        'nic': ('网络配置', 'text'), 'stack': ('系统、驱动与推理框架版本', 'text')
    },
    'rivals': {
        'offer': ('竞品报价与交付周期','text'), 'edge': ('我方可验证优势','text'),
        'vendor': ('竞品厂商或方案', 'text'), 'delivery': ('对手交付内容与进度', 'text'),
        'trial': ('对手测试结果', 'text'), 'satisfaction': ('客户对竞品满意度', ['未知','满意','一般','不满意']),
        'source': ('竞品信息来源', ['待核实','客户反馈','测试报告','我方观察','伙伴反馈']),
        'proof': ('竞品依据与客户原话', 'memo')
    },
    'resources': {
        'from_day': ('占用起始日','date'), 'to_day': ('预计释放日','date'),
        'returned': ('实际释放日','date'), 'origin': ('资源来源与归属','text'),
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
LABELS = dict(tasks='测试任务', attempts='实测记录', scenes='业务场景调研', hardware='测试硬件', rivals='竞品交付与评价',
              resources='资源投入', supports='需要的支持', tests='可验证差异化')


def clean(raw, spec):
    if not isinstance(raw, dict) or raw.keys() - spec.keys():
        raise ValueError('含未定义字段，请重新载入模板')
    out = {}
    for key, (label, kind) in spec.items():
        value = learning._text(raw.get(key, ''), 1000 if kind == 'memo' else 240)
        if '\x00' in value:
            raise ValueError(label+'含有非法字符')
        if isinstance(kind, list):
            if key == 'stage':
                value = OLD_STAGES.get(value, value)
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
        elif value and kind == 'types':
            selected = set(re.split(r'[\s,，、/;；|]+', value))
            if selected - set(CATEGORIES):
                raise ValueError('测试类别限 '+ ' / '.join(CATEGORIES))
            value = '、'.join(c for c in CATEGORIES if c in selected)
        elif value and kind == 'positive':
            if not re.fullmatch(r'[1-9][0-9]{0,8}', value):
                raise ValueError(label+'需填正整数')
        elif value and kind in ('money', 'percent', 'qty', 'metric'):
            if not re.fullmatch(r'[0-9]{1,12}(?:\.[0-9]{1,2})?', value):
                raise ValueError(label+'需填非负数，最多两位小数')
            number = Decimal(value)
            if kind == 'metric' and number <= 0 and key not in ('actual_speed','throughput'):
                raise ValueError(label+'需大于零')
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
        raise ValueError('请填写项目名称及唯一 POC 编号，编号限 64 个文字、数字、点、斜杠、横线或下划线')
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
    if r['stage'] in EXECUTION and r['decision'] != '同意投入':
        raise ValueError('执行测试前请确认投入决策')
    if r['stage'] == '已完成' and r['result'] == '待验证':
        raise ValueError('请先登记技术结论和实际验证日')
    if r['stage'] in ('已终止','已暂停') and not r['next']:
        raise ValueError('请填写暂停或终止原因')
    obj = dict(run=r, terms=t)
    for group, spec in LINES.items():
        values = raw.get(group, [])
        limit = 500 if group == 'attempts' else 40
        if not isinstance(values, list) or len(values) > limit:
            raise ValueError(LABELS[group]+'限 '+str(limit)+' 行')
        obj[group] = [clean(v, spec) for v in values]
        if len(set(map(learning._json, obj[group]))) != len(values):
            raise ValueError(LABELS[group]+'中有重复明细，请合并同类项')
    for group, key in (('scenes','scene'), ('hardware','device'), ('rivals','vendor')):
        if any(not v[key] for v in obj[group]):
            raise ValueError('请填写'+LINES[group][key][0])
    if r['model_state']=='不涉及' and (r['model'] or r['tuning']=='是'):
        raise ValueError('已有模型或需要微调时请核对模型准备情况')
    for line in obj['resources']:
        if (line['from_day'] and any(day and day < line['from_day'] for day in (line['to_day'],line['returned']))
                or line['returned'] > today):
            raise ValueError('请核对资源占用日期，实际释放日不能晚于今天')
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
        aliases = {'商机编号':'机会点编码','验证目标':'项目名称'}
        headers = [aliases.get(s.strip(),s.strip()) for s in next(reader, [])]
        schema['客户名称'] = ('check','customer')
        if len(set(headers)) != len(headers) or not {'POC编号','机会点编码','项目名称'} <= set(headers):
            raise ValueError('首行请保留 POC编号、机会点编码、项目名称，列名不能重复')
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
            item = rows.setdefault(code, dict(run={}, terms={}, check={}, **{k:[] for k in LINES}))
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
