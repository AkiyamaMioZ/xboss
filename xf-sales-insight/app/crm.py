"""Customer activity in the local workspace. A sale never counts as a visit."""
from datetime import date, timedelta
from uuid import uuid4

from . import analytics, learning, partner_api, crm_deals

CHANNELS = ('现场拜访', '线上会议', '电话沟通')


def _field(body, key, limit, required=False):
    value = body.get(key, '')
    if (not isinstance(value, str) or len(value) > limit or '\x00' in value
            or required and not value.strip()):
        raise ValueError('请检查必填项和文字长度')
    return value.strip()


def _day(body, key):
    raw = _field(body, key, 10, True)
    try:
        value = date.fromisoformat(raw)
        if value.isoformat() == raw and value.year >= 1900:
            return value
    except ValueError:
        pass
    raise ValueError('请填写有效日期')


def _directory(source, workspace):
    # The newest contract supplies the display name. Use the code even for homonyms.
    if (source.source == 'mock') != (workspace == 'demo'):
        return {}
    rows = source.query('customer_code,customer_name,rep_office,sub_industry', {}, '''
        WHERE contract_no IN (
            SELECT contract_no FROM (
                SELECT contract_no, row_number() OVER (
                    PARTITION BY customer_code ORDER BY period DESC, contract_no DESC
                ) AS newest FROM sales
            ) WHERE newest=1
        ) ORDER BY customer_code''')
    return {'c:' + r['customer_code']: dict(name=r['customer_name'], code=r['customer_code'],
                                          office=r['rep_office'], industry=r['sub_industry']) for r in rows}


def _seed(cx, customers, today):
    """Seed once so saved plans do not move every time the browser opens."""
    def day(delta):
        return (today + timedelta(days=delta)).isoformat()

    contacts = ['林经理', '周主任', '王工', '李总', '陈经理', '沈工']
    topics = [
        ('确认了新机房的交付窗口，客户希望分两批上线。', '周五前提供分批交付清单'),
        ('完成样机演示，客户关心高峰期的响应速度。', '补充并发测试报告'),
        ('与技术团队核对了现网配置，确认两处扩容需求。', '约技术负责人复核扩容方案'),
        ('采购团队反馈预算正在审批，希望先确定服务范围。', '发送服务范围对照表'),
        ('客户确认试用效果，提出补充两项兼容性测试。', '协调工程师安排联调'),
        ('回访运维团队，梳理了备件和培训需求。', '确认下一轮培训安排'),
    ]
    for i, customer in enumerate(sorted(customers)[:40]):
        contact = contacts[i % len(contacts)]
        for j in range(1 + i % 3):
            notes, followup = topics[(i + j) % len(topics)]
            cx.execute("INSERT INTO crm_visits(workspace,customer,day,channel,contact,notes,followup) "
                       "VALUES('demo',?,?,?,?,?,?)",
                       (customer, day(-((i * 7 + i // 4) % 38) - j * 16),
                        CHANNELS[(0, 0, 1, 0, 2)[(i + j) % 5]], contact, notes, followup))
        if i < 14:
            due = (-3, -1, 0, 0, 1, 2, 4, 5, 6, 9, 12, 14, 18, 23)[i]
            cx.execute("INSERT INTO crm_plans VALUES('demo',?,?,?,?)",
                       (customer, day(due), contact, topics[i % len(topics)][1]))


def _change(cx, action, workspace, customers, body, today, refs):
    if action == 'customer':
        name = _field(body, 'name', 120, True)
        office = _field(body, 'office', 60)
        if any(c['name'] == name and c['office'] == office for c in customers.values()):
            raise ValueError('客户已在该代表处的名录中')
        key = 'p:' + uuid4().hex
        cx.execute('INSERT INTO crm_prospects VALUES(?,?,?,?)', (workspace, key, name, office))
        return key

    key = body.get('customer')
    if not isinstance(key, str) or key not in customers:
        raise ValueError('请选择当前台账中的客户')
    if action == 'deal':
        crm_deals.save(cx, workspace, key, body, today, refs)
        return key
    contact = _field(body, 'contact', 80, action != 'cancel')
    if action == 'visit':
        day = _day(body, 'day')
        channel = body.get('channel')
        if day > today or channel not in CHANNELS:
            raise ValueError('请选择有效的交流方式和不晚于今天的日期')
        notes = _field(body, 'notes', 3000, True)
        followup = _field(body, 'followup', 400)
        fields = (day.isoformat(), channel, contact, notes, followup, workspace, key)
        if 'id' in body:
            record = body['id']
            if type(record) is not int or not 0 < record < 2**63:
                raise ValueError('无效的记录编号')
            updated = cx.execute('UPDATE crm_visits SET day=?,channel=?,contact=?,notes=?,followup=? '
                                 'WHERE workspace=? AND customer=? AND id=?', (*fields, record))
            if not updated.rowcount:
                raise ValueError('未找到原始交流记录')
            crm_deals.link(cx, workspace, key, record, body, refs)
            return key
        record = cx.execute('INSERT INTO crm_visits(day,channel,contact,notes,followup,workspace,customer) '
                            'VALUES(?,?,?,?,?,?,?)', fields)
        crm_deals.link(cx, workspace, key, record.lastrowid, body, refs)
        # Backfilling a visit, a phone call or editing minutes never closes a plan implicitly.
        if body.get('complete') is True:
            if channel != CHANNELS[0]:
                raise ValueError('只有现场拜访可以完成拜访计划')
            cx.execute('DELETE FROM crm_plans WHERE workspace=? AND customer=?', (workspace, key))
        if not body.get('due'):
            return key
        purpose = followup
    elif action == 'plan':
        purpose = _field(body, 'purpose', 400, True)
    elif action == 'cancel':
        cx.execute('DELETE FROM crm_plans WHERE workspace=? AND customer=?', (workspace, key))
        return key
    else:
        raise LookupError('无此销售操作')
    due = _day(body, 'due')
    if due < today:
        raise ValueError('下次拜访不能早于今天')
    if not purpose:
        raise ValueError('请填写下次拜访的跟进事项')
    cx.execute('INSERT OR REPLACE INTO crm_plans VALUES(?,?,?,?,?)',
               (workspace, key, due.isoformat(), contact, purpose))
    return key


def dispatch(method, action, query, body):
    routes = {'GET': ('workspace', 'partners', 'references', 'poc', 'poc/summary'),
              'POST': ('customer', 'plan', 'visit', 'cancel', 'deal', 'discovery', 'demo-deals',
                       'poc/preview', 'poc/commit', 'poc/analyze')}
    if action not in routes.get(method, ()):
        raise LookupError('无此销售视图')
    source = analytics._data()
    requested = (query.get('workspace') or [''])[0] if method == 'GET' else body.get('workspace')
    workspace = requested or ('demo' if source.source == 'mock' else 'local')
    if action == 'poc/summary' and workspace == 'demo' and source.source != 'mock':
        return dict(rows=[], employees={}, partners={}, alerts=[], workspace=workspace, unavailable=True)
    if workspace not in ('demo', 'local') or workspace == 'demo' and source.source != 'mock':
        raise ValueError('销售数据来源已变更，请刷新销售分析')
    if action.startswith('poc'):
        from . import poc
        data = dispatch('GET', 'workspace', {'workspace': [workspace]}, {})
        return poc.dispatch(action, data, query, body)
    if action == 'partners' and method == 'GET':
        return {'summary': partner_api.activity_totals(workspace == 'demo')}
    if action == 'references':
        from . import crm_discovery
        return dict(crm_deals.references(workspace), products=crm_deals.PRODUCTS, model=crm_discovery.provider())
    if action == 'discovery':
        from . import crm_discovery
        data = dispatch('GET', 'workspace', {'workspace': [workspace]}, {})
        if body.get('revision') != data['revision']:
            raise ValueError('交流数据已变化，请刷新后分析')
        return crm_discovery.analyze(data, body)

    today = learning._now().date()
    customers = _directory(source, workspace)
    refs = crm_deals.references(workspace) if (workspace == 'demo' or body.get('emp_id') or body.get('partner')) else {}
    with learning._db(True) as cx:
        first = cx.execute('INSERT OR IGNORE INTO crm_versions VALUES(?,0)', (workspace,))
        if workspace == 'demo' and first.rowcount:
            _seed(cx, customers, today)
            crm_deals.seed(cx, customers, today, list(refs['partners']), list(refs['employees']))
        version = cx.execute('SELECT revision FROM crm_versions WHERE workspace=?', (workspace,)).fetchone()[0]
        revision = f'{source.revision}:{workspace}:{version}'
        for r in cx.execute('SELECT * FROM crm_prospects WHERE workspace=?', (workspace,)):
            customers[r['customer']] = dict(name=r['name'], code='', office=r['office'])
        if method == 'POST':
            if body.get('revision') != revision:
                raise ValueError('台账已更新，请刷新后核对再保存')
            if action == 'demo-deals':
                if (workspace != 'demo' or body.get('confirmed') is not True or
                        cx.execute("SELECT 1 FROM crm_deals WHERE workspace='demo'").fetchone()):
                    raise ValueError('只允许在没有商机记录的演示台账中确认载入一次')
                crm_deals.seed(cx, customers, today, list(refs['partners']), list(refs['employees']))
                key = ''
            else:
                if action == 'deal' and body.get('outcome') == 'won' and source.source == 'csv':
                    rows = source.query('customer_code', {'contract_no': _field(body,'contract',120,True)})
                    if rows and 'c:'+rows[0]['customer_code'] != body.get('customer'):
                        raise ValueError('合同号已在销售台账中绑定其他客户，请核对客户编码')
                key = _change(cx, action, workspace, customers, body, today, refs)
            cx.execute('UPDATE crm_versions SET revision=revision+1 WHERE workspace=?', (workspace,))
            return {'customer': key}
        for r in cx.execute('SELECT * FROM crm_plans WHERE workspace=?', (workspace,)):
            due = date.fromisoformat(r['due'])
            if r['customer'] in customers:
                customers[r['customer']]['plan'] = dict(due=r['due'], contact=r['contact'],
                                                       purpose=r['purpose'], days=(due - today).days)
        visits = [dict(r) for r in cx.execute(
            "SELECT id,customer,day,channel,contact,notes,followup,coalesce(emp_id,'') AS emp_id,coalesce(deal,'') AS deal "
            'FROM crm_visits v LEFT JOIN crm_links l ON v.id=l.visit '
            'WHERE workspace=? ORDER BY day DESC,id DESC', (workspace,)) if r['customer'] in customers]
        deals = [dict(r) for r in cx.execute('SELECT code,customer,partner,product,outcome,closed,contract '
                                             'FROM crm_deals WHERE workspace=? ORDER BY rowid DESC', (workspace,))
                 if r['customer'] in customers]
    return dict(today=today.isoformat(), workspace=workspace, revision=revision,
                source='manual' if workspace == 'local' and source.source == 'mock' else source.source,
                demo_available=source.source == 'mock', channels=CHANNELS,
                customers=[dict(id=k, **v) for k, v in customers.items()], visits=visits, deals=deals)
