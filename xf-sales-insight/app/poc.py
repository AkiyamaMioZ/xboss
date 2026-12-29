"""POC lifecycle. All writes are reviewed, revision-bound and atomic with the CRM."""
from collections import OrderedDict
from datetime import timedelta
import json
import secrets
import threading
import time

from . import analysis_model, crm_deals, hr_store, learning, poc_fields as fields, poc_metrics as metrics

_PENDING = OrderedDict()
_LOCK = threading.Lock()


def _stored(cx, space, deals):
    records = {}
    profiles = {}
    for row in cx.execute('SELECT deal,terms FROM crm_poc_terms WHERE workspace=?', (space,)):
        if row['deal'] in deals:
            t = json.loads(row['terms'])
            d = deals[row['deal']]
            if t.pop('_contract', '') != d['contract'] or d['outcome'] != 'won':
                t['won_amount'] = ''
            if d['outcome'] != 'lost':
                t['loss'] = ''
            profiles[row['deal']] = t
    for row in cx.execute('SELECT * FROM crm_pocs WHERE workspace=? ORDER BY rowid DESC', (space,)):
        if row['deal'] in profiles:
            records[row['code']] = dict(json.loads(row['record']), terms=profiles[row['deal']])
    return records, profiles


def _write(cx, space, obj, deal):
    r = obj['run']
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


def _preview(data, body, deals, records, profiles, customers):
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
        old = records.get(code)
        if old and old['run']['deal'] != key:
            raise ValueError(code+' 已绑定其他商机，不能改绑')
        if edit and not old or not edit and old and not batch:
            raise ValueError('POC 编号已存在或记录已变更，请到台账核对')
        shared = profiles.get(key)
        if batch and shared:
            raw['terms'] = {**shared, **raw['terms']}
        try:
            obj = fields.parse(raw, deal, data['today'])
            info = metrics.calculate(obj, data['today'])
        except ValueError as e:
            raise ValueError(code+' '+str(e)) from e
        if shared and shared != obj['terms'] and not edit:
            raise ValueError(code+' 与已有商机共用信息冲突，请在原 POC 中核实后修改')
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
        items.append((old, obj))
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
                              peers=peers, economics=economics, **info))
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
        for old, obj in items:
            r = obj['run']
            _write(cx, space, obj, deals[r['deal']])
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
    deals = {d['code']:d for d in data['deals'] if not office or customers[d['customer']]['office']==office}
    if action=='poc/commit':
        return _commit(data, body, deals)
    with learning._db() as cx:
        _version(cx, data)
        stored, profiles = _stored(cx, space, deals)
    if action=='poc/preview':
        return _preview(data, body, deals, stored, profiles, customers)
    records = list(stored.values())
    totals = metrics.summary(records, deals, customers, data['today'])
    rows = totals['rows']
    alerts = [dict(code=o['run']['code'], flags=o['flags']) for o in records if o['flags']]
    if action=='poc/summary':
        return dict(**totals, alerts=alerts, workspace=space, today=data['today'])
    obs = metrics.observations(records, deals, rows)
    if action=='poc/analyze':
        return _analyze(data, body, obs, rows)
    return dict(records=records, rows=rows, observations=obs, segments=metrics.segments(records,deals,rows),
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
        raw['terms']['competitor'] = ['方案甲','方案乙','方案丙'][i%3]
        if i%2:
            raw['tests'][0].update(metric='推理吞吐量',advantage='同等功耗下吞吐提升',
                                   criteria='每秒不少于一千词元',ours=('每秒一千二百词元' if tested else ''))
        if employees:
            raw['terms'].update(owner=employees[i%len(employees)], sales='')
            raw['resources'][0]['emp'] = employees[(i+1)%len(employees)]
        _write(cx, 'demo', fields.parse(raw, d, today.isoformat()), d)
