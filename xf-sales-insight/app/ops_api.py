"""本机经营数据、问题、纪要服务。"""
from . import domains, learning, local_ai, meetings, operations, ops_alerts, ops_monitor, ops_query, ops_review, ops_store


def dispatch(method, path, query, body, uid):
    uid = learning._user(uid)
    # One import pipeline at the UI boundary, each business ledger owns its schema,
    # validation, revision history and rollback. Unknown names must never write to ops.
    if path in ('sources', 'preview', 'differences', 'commit', 'restore', 'template.xlsx', 'template.csv'):
        names = query.get('domain', [])
        if len(names) > 1 or (names and 'domain' in body and body['domain'] != names[0]):
            raise ValueError('一次只能接入一类数据')
        name = names[0] if names else body.get('domain', 'operations')
        if name != 'operations':
            return domains.dispatch(name, method, path, query, body, uid)
    if method == 'GET':
        fields = {key: v[0] for key, v in query.items() if v}
        if path in ('forecast', 'forecast/review'):
            from . import forecast_review
            return forecast_review.report(fields) if path == 'forecast' else forecast_review.review(fields)
        if path == 'domains':
            return domains.discover(fields.get('domain'), uid)
        if path == 'domain/explain':
            return domains.explain(uid, fields)
        if path == 'domain/detail':
            return domains.detail(uid, fields)
        if path == 'sources':
            return dict(ops_store.overview(), modules=domains.MODULES)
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
            result = operations.feed(uid, fields)
            if fields.get('include') == 'domains':
                result['domains'] = domains.recommendations(uid)
            return result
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
        if path in ('forecast/save', 'forecast/analyze'):
            from . import forecast_review
            return forecast_review.save(body) if path == 'forecast/save' else forecast_review.analyze(body)
        if path == 'review/preview':
            return ops_review.preview(uid, body)
        if path == 'review/apply':
            return ops_review.apply(uid, body)
        if path == 'suggest':
            return ops_store.suggest(body)
        if path == 'preview':
            return ops_store.preview(body)
        if path == 'differences':
            return ops_store.pending_import(body)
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
        if path == 'domain/focus':
            return domains.focus(uid, body)
        if path == 'focus':
            return operations.focus(uid, body)
        if path in ('alerts/save', 'alerts/remove'):
            return ops_alerts.update(uid, ops_store.current(), body, remove=path.endswith('remove'))
        if path == 'task':
            return operations.task(uid, body)
        if path == 'query':
            return ops_query.query(uid, body)
    raise LookupError('无此经营接口')
