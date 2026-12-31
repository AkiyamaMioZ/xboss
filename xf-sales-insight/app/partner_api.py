"""本机伙伴经营服务。只向驾驶舱提供汇总发现，人员画像经同来源工号单独查询。"""
from threading import RLock

from . import analytics, hr_api, learning, partner_actions, partner_io, partner_store
from .partner_model import Portfolio

_LOCK = RLock()
_LATEST = None


def _model():
    global _LATEST
    state = partner_store.read()
    contacts = hr_api.contacts()
    try:
        sales = analytics._data()
    except (ValueError, OSError):
        sales = None
    if sales is not None and (sales.source == 'mock') != (state.meta['source'] == 'demo'):
        sales = None
    key = (str(learning._DB.resolve()), state.base, contacts['revision'], sales.revision if sales else '')
    with _LOCK:
        if _LATEST is None or _LATEST[0] != key:
            _LATEST = key, Portfolio(state, contacts, sales)
        return _LATEST[1]


def summary():
    return _model().summary()


def activity_totals(demo):
    """Sales only receives portfolio totals from the corresponding source."""
    model = _model()
    if model.demo != demo:
        return None
    stats = model.metrics
    return dict(as_of=model.as_of, total=stats['total'], core=len(stats['core']),
                actions=stats['d90'] if stats['available']['actions'] else None,
                due=stats['late'] if stats['available']['actions'] else None)


def person_work(emp_id, source):
    model = _model()
    return model.person_work(emp_id) if model.meta['source'] == source else None


def dispatch(method, path, query, body, uid):
    uid = learning._user(uid)
    if method == 'GET':
        if path == 'sources':
            return partner_store.sources()
        if path == 'template.xlsx':
            if query.get('demo') == ['1']:
                data, meta = partner_io.demo()
                return partner_io.workbook(data, meta['as_of'], True)
            return partner_io.workbook()
        model = _model()
        if path == 'evidence':
            from .evidence import partner_rows
            return partner_rows(model, query, uid)
        fields = {k: v[0] for k, v in query.items() if v}
        views = {
            'meta': lambda: model.metadata,
            'directory': model.directory_view,
            'summary': model.summary,
            'cockpit': model.cockpit,
            'relations': lambda: model.relations(query),
            'people': lambda: model.people_view(uid),
            'business': lambda: model.biz.view(model),
            'watch': model.watch,
            'digest': lambda: model.digest(fields.get('emp', '')),
            'profile': lambda: model.profile(fields.get('pid', '')),
            'map': lambda: model.map_view(fields.get('sheet', '')),
            'export': model.export,
        }
        if path in views:
            return views[path]()
    elif method == 'POST':
        if path == 'preview':
            return partner_store.preview(uid, body)
        if path == 'differences':
            return partner_store.pending_import(uid, body)
        if path == 'commit':
            return partner_store.commit(uid, body)
        if path == 'restore':
            return partner_store.restore(body)
        if path == 'parse':
            return partner_actions.quick_parse(_model(), body)
        if path == 'save':
            model = _model()
            record = partner_actions.validate(model, body)
            return partner_store.save(uid, body.get('base'), record)
        if path == 'revoke':
            return partner_store.revoke(uid, body)
        if path == 'feishu':
            raise ValueError('本机只提供卡片预览和导出，不会向外发送')
    raise LookupError('无此伙伴经营接口')
