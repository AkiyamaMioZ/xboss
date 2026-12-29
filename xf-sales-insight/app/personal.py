"""Employee measures on the exact HR snapshot and CRM workspace."""
from collections import defaultdict
from decimal import Decimal

from . import learning

SALES = {'销售额', '签单额', '渠道签单额', '产品签单额', '合同销售额', '销售金额'}


def report(state, query):
    model = state.model
    data = model.productivity({**query, 'view': ['person']})
    space = 'demo' if state.meta['source'] == 'demo' else 'local'
    visits = defaultdict(dict)
    with learning._db() as cx:
        for r in cx.execute("""SELECT l.emp_id, replace(substr(v.day,1,7),'-','') AS month, count(*) AS n
            FROM crm_visits v JOIN crm_links l ON v.id=l.visit
            WHERE v.workspace=? AND v.channel='现场拜访' AND v.day BETWEEN ? AND ? AND l.emp_id!=''
            GROUP BY l.emp_id,month""", (space, model.as_of[:4]+'-01-01', model.as_of)):
            visits[r['emp_id']][r['month']] = r['n']
    for row in data['rows']:
        eid = row['emp_id']
        p = model.by_id[eid]
        sales, source = p.get('sales_ytd'), '人员台账'
        if sales is None and row['metric'] in SALES and not row['excluded']:
            sales, source = row['output'], row['metric']
        monthly = model.monthly.get(eid, {})
        details = []
        for month in p['active']:
            item = monthly.get(month, {})
            count = item.get('visits')
            recorded = visits[eid].get(month)
            details.append(dict(month=month, visits=count if count is not None else recorded,
                                source='月报' if count is not None else 'CRM' if recorded else '',
                                crm=recorded, expense=item.get('expense'), opportunities=item.get('opportunities')))
        def known(key):
            values = [Decimal(str(m[key])) for m in details if m[key] is not None]
            return float(sum(values)) if values else None
        row.update(sales=sales, sales_source=source if sales is not None else '', details=details,
                   target=model.goals[eid]['target'],
                   visits=known('visits'), expense=known('expense'), opportunities=known('opportunities'))
    return dict(data, as_of=model.as_of)
