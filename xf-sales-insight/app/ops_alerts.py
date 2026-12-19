"""本机个人条件提醒。只在明确保存后进入当月驾驶舱，演示与自有批次隔离。"""
from functools import lru_cache

from . import learning, ops_monitor, ops_store


def _channel(meta):
    return 'demo' if meta.get('demo') else 'import'


@lru_cache(maxsize=128)
def _summary(db, revision, p, office, rule, op, value):
    data = ops_store.snapshot()
    if data['revision'] != revision:
        raise ValueError('经营数据已更新，请刷新后按新版本查看。')
    card = ops_monitor.evaluate(data, p, office, dict(rule=rule, op=op, value=value))
    return dict(title=card['title'], headline=card['headline'], covered=card['covered'],
                total=card['total'], matches=len(card['rows']), source=card['source'])


def saved(uid, meta, period):
    if not period:
        return []
    with learning._db() as cx:
        rows = cx.execute('SELECT office,rule,op,value,created FROM ops_alerts WHERE uid=? AND channel=? '
                          'ORDER BY created DESC,rowid DESC', (uid, _channel(meta))).fetchall()
    cards = []
    for record in rows:
        r = dict(record)
        try:
            if r['office'] and r['office'] not in meta['offices']:
                raise ValueError('这批数据不含该代表处。')
            details = _summary(str(learning._DB), meta['revision'], period, r['office'],
                               r['rule'], r['op'], r['value'])
        except ValueError as exc:
            details = {'error': str(exc), 'matches': 0, 'covered': 0, 'total': 0}
        cards.append(dict(r, **details))
    return cards


def update(uid, meta, body, *, remove=False):
    """The caller already verified the displayed version. No synthetic trigger rows are stored."""
    spec = ops_monitor.normalize(body)
    office = learning._text(body.get('office'), 400)
    if not remove and office and office not in meta['offices']:
        raise ValueError('该代表处不属于当前版本。')
    if not body.get('revision') or body['revision'] != meta['revision'] or not meta['latest']:
        raise ValueError('请先确认当前经营数据版本。')
    args = (uid, _channel(meta), office, spec['rule'], spec['op'], spec['value'])
    with learning._db(True) as cx:
        if remove:
            result = cx.execute('DELETE FROM ops_alerts WHERE uid=? AND channel=? AND office=? '
                                'AND rule=? AND op=? AND value=?', args)
        else:
            result = cx.execute('INSERT OR IGNORE INTO ops_alerts VALUES(?,?,?,?,?,?,?)',
                                (*args, learning._now().isoformat()))
    return {'ok': True, 'changed': bool(result.rowcount), 'saved': not remove}


def preview(data, p, office, params):
    if not p:
        raise ValueError('请先接入经营数据。')
    spec = ops_monitor.normalize(params)
    result = ops_monitor.evaluate(data, p, office, spec)
    rows = result.pop('rows')
    term = learning._text(params.get('q'), 180).casefold()
    if term:
        filtered = [r for r in rows if any(term in v.casefold() for v in r['values']) or
                    term in r['office'].casefold() or term in r['key'].casefold()]
    else:
        filtered = rows
    return dict(result, **spec, office=office, period=p, revision=data['revision'], matches=len(rows)), filtered
