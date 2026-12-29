"""Human-labelled opportunities, never inferred from co-occurring names or dates."""
from datetime import timedelta
import re

from . import hr_store, partner_store

PRODUCTS = ('服务器', '软件系统', '其他')


def references(workspace):
    hr, partners = hr_store.read(), partner_store.read()
    origin = 'demo' if workspace == 'demo' else 'import'
    employees = {p['emp_id']: p['name'] for p in hr.data['people']} if hr.meta['source'] == origin else {}
    roster = {}
    if partners.meta['source'] == origin:
        for r in partners.data['rows']:
            roster.setdefault(r['pid'], r['name'] + (' · ' + r['code'] if r.get('code') else ''))
    return dict(employees=employees, partners=roster, hr_base=hr.base, partner_base=partners.base)


def link(cx, workspace, customer, visit, body, refs):
    from .crm import _field
    old = cx.execute('SELECT * FROM crm_links WHERE visit=?', (visit,)).fetchone()
    emp = _field(body, 'emp_id', 64) if 'emp_id' in body else old['emp_id'] if old else ''
    deal = _field(body, 'deal', 64) if 'deal' in body else old['deal'] if old else ''
    if (old and (old['emp_id'], old['deal']) != (emp, deal)
            and body.get('confirmed') is not True):
        raise ValueError('请先确认归属变更')
    if emp and (not old or old['emp_id'] != emp):
        if (emp not in refs['employees'] or body.get('hr_base') != refs['hr_base']
                or hr_store._active(cx)[1] != refs['hr_base']):
            raise ValueError('工号不在同来源在岗名录内或名录已更新，请刷新后核对')
    if deal and not cx.execute('SELECT 1 FROM crm_deals WHERE workspace=? AND customer=? AND code=?',
                               (workspace, customer, deal)).fetchone():
        raise ValueError('商机与客户不匹配')
    if old or emp or deal:
        cx.execute('INSERT OR REPLACE INTO crm_links VALUES(?,?,?)', (visit, emp, deal))


def save(cx, workspace, customer, body, today, refs):
    from .crm import _field, _day
    code = _field(body, 'code', 64, True)
    if not re.fullmatch(r'[\w./-]+', code):
        raise ValueError('商机编号仅支持文字、数字、点、横线、斜杠和下划线')
    product = _field(body, 'product', 32, True)
    partner = _field(body, 'partner', 240)
    old = cx.execute('SELECT * FROM crm_deals WHERE workspace=? AND code=?', (workspace, code)).fetchone()
    if bool(old) != (body.get('edit') is True) or old and old['customer'] != customer:
        raise ValueError('请使用唯一商机编号，已有商机请在列表中修改')
    if partner and (not old or partner != old['partner']):
        if (partner not in refs['partners'] or body.get('partner_base') != refs['partner_base']
                or partner_store._active(cx)[1] != refs['partner_base']):
            raise ValueError('伙伴档案已变更或来源不匹配，请刷新后核对')
    outcome = body.get('outcome')
    if product not in PRODUCTS or outcome not in ('open', 'won', 'lost'):
        raise ValueError('请核对产品和商机状态')
    if (old or outcome != 'open') and body.get('confirmed') is not True:
        raise ValueError('请确认商机及成交结果')
    closed, contract = '', ''
    if outcome != 'open':
        when = _day(body, 'closed')
        if when > today:
            raise ValueError('结案日期不得晚于今天')
        closed = when.isoformat()
    if outcome == 'won':
        contract = _field(body, 'contract', 120, True)
        if cx.execute('SELECT 1 FROM crm_deals WHERE workspace=? AND contract=? AND code!=?',
                      (workspace, contract, code)).fetchone():
            raise ValueError('合同号已关联其他商机，请勿重复计入')
    cx.execute("""INSERT INTO crm_deals VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(workspace,code) DO UPDATE SET partner=excluded.partner,product=excluded.product,
        outcome=excluded.outcome,closed=excluded.closed,contract=excluded.contract""",
               (workspace, code, customer, partner, product, outcome, closed, contract))


def seed(cx, customers, today, partners, employees):
    """Only used for new demo workspaces or an explicit one-time demo upgrade."""
    keys = sorted(customers)
    if len(keys) < 56:
        return
    hot = ['需求规格已确认，采购预算已批。', '预算已批，采购要求提供正式报价，安排技术评审。', '已完成技术评审，正在核对交付排期。']
    normal = ['了解现有部署情况，收集需求。', '交流系统配置和维护范围。', '介绍方案，约定下一轮沟通。']
    for i, key in enumerate(keys[:56]):
        product, bucket = PRODUCTS[i%2], i//2%3
        code = f'DEMO-{i+1:03}'
        won = (i//6)%8 < (2, 4, 6)[bucket]
        status = 'open' if i >= 48 else 'won' if won else 'lost'
        end = today - timedelta(days=60+i) if i < 48 else today
        partner = partners[i%len(partners)] if partners and i%3 else ''
        cx.execute("INSERT INTO crm_deals VALUES('demo',?,?,?,?,?,?,?)",
                   (code, key, partner, product, status, end.isoformat() if i < 48 else '',
                    'HT-'+code if status == 'won' else ''))
        for j in range(3):
            day = (end-timedelta(days=(3-j)*4)).isoformat()
            note = hot[j] if j<bucket else normal[j]
            channel = '现场拜访' if j == 0 or (i+j)%3 == 0 or product == '服务器' and j==1 else '线上会议'
            v = cx.execute("INSERT INTO crm_visits(workspace,customer,day,channel,contact,notes,followup) "
                           "VALUES('demo',?,?,?,?,?,'')", (key, day, channel, '演示联系人', product+' · '+note))
            cx.execute("INSERT INTO crm_links VALUES(?,'',?)", (v.lastrowid, code))
    from . import poc
    poc.seed(cx, today, employees)
