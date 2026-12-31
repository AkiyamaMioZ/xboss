"""POC lifecycle. All writes are reviewed, revision-bound and atomic with the CRM."""
from collections import OrderedDict
from datetime import timedelta
import json
import secrets
import threading
import time

from . import analysis_model, crm_deals, hr_store, learning, poc_fields as fields, poc_metrics as metrics, poc_tasks

_PENDING = OrderedDict()
_LOCK = threading.Lock()


def _stored(cx, space, deals):
    records = {}
    profiles = {}
    accounts = {r['customer']:json.loads(r['profile']) for r in cx.execute(
        'SELECT customer,profile FROM crm_poc_accounts WHERE workspace=?',(space,))}
    for row in cx.execute('SELECT deal,terms FROM crm_poc_terms WHERE workspace=?', (space,)):
        if row['deal'] in deals:
            t = json.loads(row['terms'])
            d = deals[row['deal']]
            t.update(accounts.get(d['customer'],{}))
            if t.pop('_contract', '') != d['contract'] or d['outcome'] != 'won':
                t['won_amount'] = ''
            if d['outcome'] != 'lost':
                t['loss'] = ''
            profiles[row['deal']] = fields.clean(t, fields.TERMS)
    for row in cx.execute('SELECT * FROM crm_pocs WHERE workspace=? ORDER BY rowid DESC', (space,)):
        if row['deal'] in profiles:
            raw = json.loads(row['record'])
            # Older databases lack these fields. Read without rewriting historical decisions.
            records[row['code']] = dict(run=fields.clean(raw['run'], fields.RUN), terms=profiles[row['deal']],
                                         **{g:[fields.clean(v,spec) for v in raw.get(g, [])]
                                            for g,spec in fields.LINES.items()})
    return records, profiles, accounts


def _write(cx, space, obj, deal, sync=False):
    r = obj['run']
    if sync:
        profile = {k:obj['terms'][k] for k in fields.ACCOUNT}
        cx.execute('INSERT OR REPLACE INTO crm_poc_accounts VALUES(?,?,?)',
                   (space,deal['customer'],learning._json(profile)))
    profile = dict(obj['terms'], _contract=deal['contract'])
    cx.execute("""INSERT INTO crm_poc_terms VALUES(?,?,?) ON CONFLICT(workspace,deal)
                  DO UPDATE SET terms=excluded.terms""", (space, r['deal'], learning._json(profile)))
    record = {k: obj[k] for k in ('run', *fields.LINES)}
    changed = cx.execute("""INSERT INTO crm_pocs VALUES(?,?,?,?) ON CONFLICT(workspace,code)
                  DO UPDATE SET record=excluded.record WHERE deal=excluded.deal""",
                  (space, r['code'], r['deal'], learning._json(record)))
    if not changed.rowcount:
        raise ValueError('POC 编号已关联其他商机，请核对历史记录')


def _employees(obj):
    return {obj['terms']['owner'], *(l['emp'] for l in obj['resources'])} - {''}


def _changes(old, obj):
    diff = []
    for g in ('run','terms'):
        for k, (label, _) in fields.SCHEMA[g].items():
            before, after = old.get(g,{}).get(k,''), obj[g][k]
            if before != after:
                diff.append([label, before, after])
    for g, label in fields.LABELS.items():
        def text(lines):
            return ' / '.join(' · '.join(name+' '+row[k] for k,(name,_) in fields.LINES[g].items() if row[k])
                              for row in lines)
        if old.get(g,[]) != obj[g]:
            diff.append([label, text(old.get(g,[])), text(obj[g])])
    return diff


def _preview(data, body, deals, records, profiles, customers, accounts):
    batch = 'csv' in body
    values = fields.csv_rows(body['csv']) if batch else [body.get('record')]
    edit = body.get('edit') is True and not batch
    items, summaries, skipped, new_ids = [], [], [], set()
    refs = crm_deals.references(data['workspace'])
    for raw in values:
        if not isinstance(raw, dict) or not isinstance(raw.get('run'), dict):
            raise ValueError('POC 内容无效')
        header = raw['run']
        code = learning._text(header.get('code',''), 64)
        deal = deals.get(learning._text(header.get('deal',''), 64))
        if not deal:
            raise ValueError(code+' 请关联当前台账已有的商机编号')
        key = deal['code']
        if batch:
            name = raw.pop('check').get('customer')
            if name and name != customers[deal['customer']]['name']:
                raise ValueError(code+' 客户名称与机会点编码不匹配，请核对 CRM 台账')
        old = records.get(code)
        if old and old['run']['deal'] != key:
            raise ValueError(code+' 已绑定其他商机，不能改绑')
        if edit and not old or not edit and old and not batch:
            raise ValueError('POC 编号已存在或记录已变更，请到台账核对')
        shared = profiles.get(key)
        customer = deal['customer']
        account = accounts.get(customer)
        if batch and account and not shared:
            raw['terms'] = {**account, **raw['terms']}
        if batch and shared:
            raw['terms'] = {**shared, **raw['terms']}
        try:
            obj = fields.parse(raw, deal, data['today'])
            poc_tasks.validate(obj,old,data['today'])
            info = metrics.calculate(obj, data['today'])
            if info['acceptance_problem'] and old != obj:
                raise ValueError(info['acceptance_problem'])
        except ValueError as e:
            raise ValueError(code+' '+str(e)) from e
        if shared and shared != obj['terms'] and not edit:
            raise ValueError(code+' 与已有商机共用信息冲突，请在原 POC 中核实后修改')
        profile = {k:obj['terms'][k] for k in fields.ACCOUNT}
        if account and profile != account and not edit:
            raise ValueError(code+' 客户资料与现有项目冲突，请先核对该客户的行业、区域与等级')
        # Never collapse differing historical account snapshots on an unrelated edit.
        sync = bool(old and any(old['terms'][k]!=v for k,v in profile.items()))
        if not old and not account:
            sync = not any(deals[k]['customer']==customer and any(t[a]!=v for a,v in profile.items())
                           for k,t in profiles.items())
            if not sync and not shared:
                raise ValueError(code+' 同一客户存在不同资料，请先在原项目核对客户等级、行业和区域')
        affected = []
        if sync:
            accounts[customer] = profile
            affected = [oid for oid,o in records.items() if deals[o['run']['deal']]['customer']==customer
                        and o['run']['deal']!=key and any(o['terms'][k]!=v for k,v in profile.items())]
        profiles[key] = obj['terms']
        if old == obj:
            skipped.append(code)
            continue
        if batch and old:
            raise ValueError(code+' 已存在且内容不同，批量接入仅追加，请从台账编辑')
        new_ids.update(_employees(obj) - (_employees(old) if old else set()))
        r = obj['run']
        if (r['decision']=='同意投入' and info['flags'] and not r['reason']
                and (not old or old['run']['decision']!='同意投入' or old['run']['stage']!=r['stage'])):
            raise ValueError(code+' 存在'+ '、'.join(info['flags'])+'，如继续投入请填写决策依据或例外说明')
        items.append((old, obj, sync))
        peers, economics = 0, None
        if not batch:
            other = [o for oid,o in records.items() if oid != code and o['run']['deal'] == key]
            planned = [metrics.calculate(o,data['today'])['planned'] for o in other] + [info['planned']]
            total = sum(planned) if None not in planned else None
            economics = dict(total=total, **metrics.evaluate(obj['terms'], total, None))
            if old and old['terms'] != obj['terms']:
                peers = len(other)
        summaries.append(dict(code=code, deal=key, customer=customers[deal['customer']]['name'],
                              stage=r['stage'], changes=_changes(old or {}, obj),
                              peers=peers, affected=affected, economics=economics, **info))
    if new_ids and (new_ids - refs['employees'].keys() or body.get('hr_base') != refs['hr_base']):
        raise ValueError('工号未匹配到同来源人员台账或名录已变化，请重新核对')
    token = ''
    if items:
        token = secrets.token_urlsafe(32)
        with _LOCK:
            now = time.monotonic()
            while _PENDING and (len(_PENDING) >= 12 or next(iter(_PENDING.values()))[0] < now):
                _PENDING.popitem(last=False)
            _PENDING[token] = (now+900, str(learning._DB), data['revision'], data['workspace'],
                               refs['hr_base'] if new_ids else None, items)
    return dict(token=token, items=summaries, skipped=skipped)


def _commit(data, body, deals):
    if body.get('confirmed') is not True or not isinstance(body.get('token'), str):
        raise ValueError('请先核对本次变更并确认')
    with _LOCK:
        entry = _PENDING.pop(body['token'], None)
    space = data['workspace']
    if not entry or entry[0]<time.monotonic() or entry[1:4] != (str(learning._DB), data['revision'], space):
        raise ValueError('预览已过期或数据已更改，请重新预览')
    base, items = entry[4:]
    with learning._db(True) as cx:
        _version(cx, data)
        if base is not None and hr_store._active(cx)[1] != base:
            raise ValueError('人员台账已更新，请重新预览')
        for old, obj, sync in items:
            r = obj['run']
            _write(cx, space, obj, deals[r['deal']],sync)
            cx.execute('INSERT INTO crm_poc_changes(workspace,code,changed,previous,saved) VALUES(?,?,?,?,?)',
                       (space, r['code'], learning._now().isoformat(timespec='seconds'),
                        learning._json(old), learning._json(obj)))
        cx.execute('UPDATE crm_versions SET revision=revision+1 WHERE workspace=?', (space,))
    return dict(count=len(items))


def _version(cx, data):
    v = cx.execute('SELECT revision FROM crm_versions WHERE workspace=?', (data['workspace'],)).fetchone()
    if not v or str(v[0]) != data['revision'].rsplit(':',1)[1]:
        raise ValueError('销售台账已变化，请刷新后重试')


def _analyze(data, body, observations, rows):
    from .forecast_review import _questions
    if not rows:
        raise ValueError('当前没有 POC 样本')
    facts = {'P'+str(i): item for i,item in enumerate(observations,1) if item['total']}
    prompt = """你是售前投入复盘助手。根据给出的匿名组别及商机数、结案数、成交数，
    提出与预算落实、验证标准、采购转化或资源效率有关的核查问题。组别存在重叠和选择偏差，不能推断因果。
    不输出数字、金额、指令或因果定论。返回至多三条不同的中文建议，必须引用给定证据编号。
    格式 {"checks":[{"id":"P1","question":"客户是否已认可关键指标？","verify":"核对验收记录和招标要求"}]}。
    问题必须以问号结尾，每个字段不超过六十字。"""
    reply = analysis_model.generate(analysis_model.provider(), prompt, facts, body.get('consent'), tokens=550)
    checks = _questions(reply, facts)
    with learning._db() as cx:
        _version(cx, data)
    return dict(checks=checks)


def dispatch(action, data, query, body):
    if action not in ('poc','poc/summary') and body.get('revision') != data['revision']:
        raise ValueError('销售台账已更新，请刷新后重试')
    space = data['workspace']
    customers = {c['id']:c for c in data['customers']}
    office = body.get('office','') if action=='poc/analyze' else (query.get('office') or [''])[0]
    workspace_deals = {d['code']: d for d in data['deals']}
    if action=='poc/commit':
        return _commit(data, body, workspace_deals)
    with learning._db() as cx:
        _version(cx, data)
        stored, profiles, accounts = _stored(cx, space, workspace_deals)
    if action=='poc/preview':
        return _preview(data, body, workspace_deals, stored, profiles, customers, accounts)
    deals = {k:d for k,d in workspace_deals.items() if not office or customers[d['customer']]['office']==office}
    records = [o for o in stored.values() if o['run']['deal'] in deals]
    totals = metrics.summary(records, deals, customers, data['today'], workspace_records=stored.values())
    rows = totals['rows']
    alerts = [dict(code=o['run']['code'], flags=o['flags']) for o in records if o['flags']]
    if action=='poc/summary':
        return dict(**totals, alerts=alerts, workspace=space, today=data['today'])
    obs = metrics.observations(records, deals, rows)
    if action=='poc/analyze':
        return _analyze(data, body, obs, rows)
    return dict(records=records, rows=rows, observations=obs, segments=metrics.segments(records,deals,rows),
                categories=fields.CATEGORIES, stats=totals['stats'],
                schema=fields.SCHEMA,
                labels=fields.LABELS, workspace=space, revision=data['revision'], today=data['today'])


def seed(cx, today, employees):
    """Only runs alongside the built-in fictional opportunity set."""
    def day(n):
        return (today+timedelta(days=n)).isoformat()
    for i in [*range(1, 17), *range(49,57)]:
        d = cx.execute("SELECT * FROM crm_deals WHERE workspace='demo' AND code=?", (f'DEMO-{i:03}',)).fetchone()
        done = d['outcome'] != 'open'
        passed = i%4 != 0
        tested = done or i in (50,51,53)
        start = -150 if done else -78 if i==51 else -12
        finish = start+6
        approved = i%4 != 1
        amount = 80+i%7*25
        raw = dict(run=dict(code=f'POC-{i:03}',deal=d['code'],title='推理吞吐与功耗验证' if i%2 else '业务系统兼容性验证',
                            stage='已结束' if done else '转化跟踪' if tested else '测试执行',
                            decision='同意投入',reason='核对客户采购技术要求', start=day(start), end=day(finish if tested else 6),
                            result=('通过' if passed else '未通过') if tested else '待验证',
                            finished=day(finish) if tested else '', accepted='认可' if passed and tested else '待确认',
                            release='已释放' if tested else '使用中'),
                   terms=dict(amount=str(amount*10000), margin='20', before='30', after='65' if passed else '20',
                              budget=str(amount*11000), approval='已批准' if approved else '待确认',
                              funded='已落实' if approved else '待确认', impact='是', sales='演示负责人',
                              sign=d['closed'] or day(24), window=day(-130 if done else 4), deadline=day(-50 if done else 36),
                              won_amount=str(amount*9500) if d['outcome']=='won' else '',
                              loss='未进入采购名单' if d['outcome']=='lost' else ''),
                   resources=[dict(kind='人力', name='售前验证',plan='8',rate='1500',used=str(5+i%7),price='1500'),
                              dict(kind='设备',name='样机-'+str(i%3),plan='10',rate='800',used='9',price='800')],
                   supports=[] if tested else [dict(kind='研发',request='确认驱动版本',lead='技术组',due=day(i%5-2))],
                   tests=[dict(metric='业务兼容',advantage='无需改造接口',criteria='关键用例全部通过', agreed='是',
                               ours=('全部通过' if passed else '一项未通过') if tested else '',
                               verdict=('通过' if passed else '未通过') if tested else '待测',
                               ack='是' if tested and passed else '待确认', influence='是')])
        rival = ['方案甲','方案乙','方案丙'][i%3]
        raw['terms'].update(competitor=rival, industry=['制造','能源','交通','金融'][i%4],
                            region=['华东','华北','华南'][i%3], project_level=fields.LEVELS[1+i%4],
                            account_level=fields.LEVELS[1+(i//2)%4], pm=['周工','林工','陈工'][i%3],
                            application='工单知识检索' if i%2 else '业务智能问答',
                            purchase=day(-85 if done else 12))
        raw['run'].update(categories='性能、业务场景' if i%2 else '功能、兼容性、业务场景',
                          focus='核验高峰期首字延迟与知识引用准确率' if i%2 else '验证现有业务接口与多部门并发访问',
                          contacted='否' if i%7==0 else '是',brief='' if i%7==0 else '业务方已提供脱敏样例与高峰负载要求。',
                          support_mode=['远程','现场','远程与现场'][i%3],site='部分支持' if i==52 else '支持',
                          power='满足',cooling='满足',network='不满足' if i==52 else '满足',access='满足',
                          site_note='现场交换机端口待扩容' if i==52 else '', model_state='已有模型',
                          model='演示模型 32B', precision='BF16', tuning='是' if i%3==0 else '否',
                          knowledge='是', algorithm='否' if i%2 else '是',dataset='未就绪' if i==55 else '已就绪',
                          ai_scope='检索内部知识库，返回答案和文档出处。',performance='按部门峰值并发评估首字延迟、总吞吐及准确率。')
        raw['hardware']=[dict(device='推理服务器 A',units='1',cpu='双路 32 核',ram='512',accelerator='演示加速卡',
                              cards='4',vram='80',disk='2 × 3.84 TB NVMe',nic='双口 25 GbE',stack='Linux · 推理服务 v1.2')]
        raw['rivals']=[dict(vendor=rival,delivery='已提交演示环境与两周试用方案',trial='完成单部门试用，未验证跨部门负载',
                            satisfaction=['满意','一般','不满意'][i%3],source='客户反馈',
                            proof='客户试用回访纪要 · 示例')]
        raw['scenes']=[]
        for j in range(2):
            partial = not tested and (i+j)%3==0 and i!=56
            gap = not passed and j==0
            raw['scenes'].append(dict(scene=['历史工单检索','制度问答'][j], department=['服务中心','运营部'][j],
                workload='脱敏问题集 200 条，持续压测 30 分钟', inputs='2048', outputs='256',
                concurrency=['64','32'][j],measured='' if partial else ['64','32'][j],
                ttft='1000',actual_ttft='' if partial else '1340' if gap else '820',speed='1200',
                actual_speed='' if partial else '960' if gap else '1420',
                quality='90',actual_quality='' if partial else '94',matched='待确认' if partial else '是',
                basis='' if partial else f'演示报告 TEST-{i:03}-{j+1}'))
        if i==56:
            raw['scenes'][1]['measured']='16'
        if i%2:
            raw['tests'][0].update(metric='推理吞吐量',advantage='同等功耗下吞吐提升',
                                   criteria='每秒不少于一千词元',ours=('每秒一千二百词元' if tested else ''))
        if employees:
            raw['terms'].update(owner=employees[i%len(employees)], sales='')
            raw['resources'][0]['emp'] = employees[(i+1)%len(employees)]
        raw['run'].update(title={49:'智能客服推理平台',52:'内网部署与适配',54:'内部知识库检索',55:'多部门问答性能评估'}.get(
                            i,'智能问答推理平台' if i%2 else '业务系统升级与兼容性验证'),
                          objective='确认核心业务在采购配置下可稳定运行', technical_contact='客户技术组',
                          next='与客户核对验收报告' if tested else {49:'向客服部门确认并发需求',52:'确认交换机扩容时间',
                              54:'向销售确认预算与采购范围',55:'核对评测集授权'}.get(i,'协调技术组复核测试条件'))
        if not tested:
            raw['run']['stage']={49:'调研中',52:'资源准备中',54:'待评估',56:'整改复测中'}.get(i,'测试中')
        active = raw['run']['stage'] in ('测试中','整改复测中')
        if not active and not tested:
            raw['run'].update(start=day(2),decision='待评估',release='未占用')
            for line in raw['resources']:
                line.update(used='',price='')
        if i in (52,56):
            raw['resources'][1].update(name='样机-共享A',origin='华东测试中心',to_day=day(6))
        raw['tasks']=[dict(task_id='T1', task_name='现网接口适配', category='兼容性', target='现有接口用例全部通过',
                           assignee='周工',due_on=day(start+3 if active or tested else 3))]
        raw['attempts']=[]
        def trial(ref,offset,judgment,note,**kw):
            raw['attempts'].append(dict(task_ref=ref, tested_on=day(start+offset),operator='周工',
                                         observed=note,judgment=judgment,report=f'TEST-{i:03}-{ref}',**kw))
        if active or tested:
            if i%3==0 or i==56:
                trial('T1',1,'未通过','旧版本接口调用失败')
                trial('T1',2,'通过','接口用例全部通过',change='更新适配组件并回归旧接口')
            else:
                trial('T1',1,'通过','接口测试通过')
        for j,scene in enumerate(raw['scenes']):
            sid,tid = 'S'+str(j+1),'T'+str(j+2)
            scene.update(scene_id=sid,users=str(240//(j+1)),peak='工作日上午',priority='高' if not j else '中')
            raw['tasks'].append(dict(task_id=tid,task_name=scene['scene']+'负载验证',category='性能',
                                target='达到本场景约定的并发、延迟、吞吐和准确率',target_scene=sid,
                                assignee='陈工',due_on=day(start+5 if tested else 3+j)))
            values = {field:scene.pop(key) for key,field in poc_tasks.MEASURED.items()}
            if (active or tested) and values['load']:
                values.pop('report')
                failed = (not passed and not j) or (i==56 and j)
                trial(tid,3+j,'未通过' if failed else '通过','需优化并发与响应' if failed else '达到约定目标',**values)
        obj = fields.parse(raw,d,today.isoformat())
        poc_tasks.validate(obj,None,today.isoformat())
        _write(cx,'demo',obj,d,True)
