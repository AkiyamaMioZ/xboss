"""Local HR domain: shared menu and partner code can read only the summary or directory."""
from . import learning


def contacts():
    """Partner owners are matched by source and exact employee ID, never by display name."""
    from . import hr_store
    state = hr_store.read()
    rows = state.data['people']
    by_id = {p['emp_id']: p for p in rows}
    def entry(p):
        mgr = by_id.get(p.get('mgr_id'))
        return dict(emp_id=p['emp_id'], name=p['name'], team=p.get('min_dept') or p['dept'],
                    title=p.get('cadre_title') or p['position'], dept=p['dept'],
                    position=p['position'], bg=p['bg'],
                    manager_id=mgr['emp_id'] if mgr else None, head_id=mgr.get('mgr_id') if mgr else None)
    return dict(source=state.meta['source'], revision=state.base,
                people=[entry(p) for p in rows if p['emp_type'] == '正式'])


def summary():
    from . import hr_model, hr_store
    return hr_model.summary(hr_store.read())


def dispatch(method, path, query, body, uid):
    from . import hr_io, hr_store
    uid = learning._user(uid)
    if method == 'GET':
        if path == 'sources':
            return hr_store.sources()
        if path == 'template.xlsx':
            from . import hr_workbook
            return hr_workbook.workbook(query.get('demo') == ['1'])
        if path == 'template.csv':
            return hr_io.template(query.get('demo') == ['1'])
        if path == 'sheets':
            return dict(sheets=hr_io.sheets())
        if path == 'summary':
            return summary()
        if path == 'edits':
            return hr_store.history(query)
        if path == 'evidence':
            from .evidence import hr_rows
            return hr_rows(hr_store.read(), query)
        if path == 'personal':
            from . import personal
            return personal.report(hr_store.read(), query)
        from . import hr_model
        return hr_model.view(hr_store.read(), path, query)
    if method == 'POST':
        if path == 'preview':
            return hr_store.preview(uid, body)
        if path == 'differences':
            return hr_store.pending_import(uid, body)
        if path == 'commit':
            return hr_store.commit(uid, body)
        if path == 'restore':
            return hr_store.restore(body)
        if path in ('edit', 'import', 'undo'):
            return hr_store.modify(uid, path, body)
    raise LookupError('无此人力接口')
