"""本机经营数据、问题、纪要服务。"""
from . import learning, local_ai, meetings, operations, ops_alerts, ops_monitor, ops_query, ops_review, ops_store


def dispatch(method, path, query, body, uid):
    uid = learning._user(uid)
    if method == 'GET':
        fields = {key: v[0] for key, v in query.items() if v}
        if path == 'sources':
            return ops_store.overview()
        if path == 'review.xlsx':
            return ops_review.template()
        if path == 'review':
            return ops_review.current(uid)
        if path == 'template.xlsx':
            return ops_store.template(fields.get('demo') == '1')
        if path == 'meetings':
            return dict(meetings.saved(uid, ops_store.current()['source'] == 'demo'), model=local_ai.status())
        if path == 'model':
            return local_ai.status()
        if path == 'current':
            return ops_store.current()
        if path == 'feed':
            return operations.feed(uid, fields)
        if path == 'linked':
            return operations.linked(fields)
        if path == 'brief':
            return operations.brief(uid, fields)
        if path in ('changes', 'changes.csv'):
            return operations.changes(fields, export=path.endswith('.csv'))
        if path in ('detail', 'explain'):
            return operations.detail(uid, fields, explain=path == 'explain')
        if path == 'evidence':
            return operations.evidence(fields)
        if path == 'alerts':
            return {'catalog': ops_monitor.catalog()}
        if path in ('matches', 'matches.csv'):
            return operations.matches(fields, export=path.endswith('.csv'))
        if path == 'amount':
            return operations.amount(fields)
        if path == 'table':
            return operations.evidence(fields, ledger=True)
        if path == 'rows.csv':
            return operations.evidence(fields, ledger=fields.get('mode') == 'data', export=True)
        if path == 'entity':
            return operations.entity(fields)
    else:
        body = dict(body, uid=uid)
        if path == 'review/preview':
            return ops_review.preview(uid, body)
        if path == 'review/apply':
            return ops_review.apply(uid, body)
        if path == 'suggest':
            return ops_store.suggest(body)
        if path == 'preview':
            return ops_store.preview(body)
        if path == 'commit':
            return ops_store.commit(body)
        if path == 'restore':
            return ops_store.restore(body)
        if path == 'meeting/preview':
            return meetings.preview(body)
        if path == 'meeting/save':
            return meetings.save(body)
        if path == 'meeting/remove':
            return meetings.remove(body)
        if path == 'meeting/restore':
            return meetings.remove(body, restore=True)
        if path == 'focus':
            return operations.focus(uid, body)
        if path in ('alerts/save', 'alerts/remove'):
            return ops_alerts.update(uid, ops_store.current(), body, remove=path.endswith('remove'))
        if path == 'task':
            return operations.task(uid, body)
        if path == 'query':
            return ops_query.query(uid, body)
    raise LookupError('无此经营接口')
