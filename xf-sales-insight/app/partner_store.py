"""本机伙伴台账。版本和快捷录入分开存储，回到旧版时恢复该版的录入。"""
from collections import OrderedDict
from dataclasses import dataclass
import json
import secrets
from threading import Lock
import time

from . import analytics, import_review, learning, ops_io, partner_io

_STAGED, _CACHE = OrderedDict(), OrderedDict()
_LOCK = Lock()
_DEMO = 'pt-demo-1'


@dataclass(frozen=True)
class State:
    meta: dict
    data: dict
    logs: list
    base: str


def _init():
    with learning._db() as cx:
        if cx.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pt_active'").fetchone():
            return
    with learning._db(True) as cx:
        cx.execute('CREATE TABLE IF NOT EXISTS pt_active(id INTEGER PRIMARY KEY CHECK(id=1),'
                   'revision TEXT NOT NULL, generation INTEGER NOT NULL)')
        cx.execute('INSERT OR IGNORE INTO pt_active VALUES(1,?,0)', (_DEMO,))
        cx.execute('CREATE TABLE IF NOT EXISTS pt_versions(id INTEGER PRIMARY KEY, revision TEXT UNIQUE NOT NULL,'
                   'metadata TEXT NOT NULL)')
        cx.execute('CREATE TABLE IF NOT EXISTS pt_facts(revision TEXT NOT NULL, kind TEXT NOT NULL,'
                   'pid TEXT, line INTEGER NOT NULL, record TEXT NOT NULL, PRIMARY KEY(revision,kind,line))')
        cx.execute('CREATE INDEX IF NOT EXISTS pt_partner ON pt_facts(revision,pid,kind)')
        cx.execute('CREATE TABLE IF NOT EXISTS pt_logs(id INTEGER PRIMARY KEY,revision TEXT NOT NULL,'
                   'ts INTEGER NOT NULL,uid TEXT NOT NULL,pid TEXT NOT NULL,record TEXT NOT NULL,revoked INTEGER)')
        cx.execute('CREATE INDEX IF NOT EXISTS pt_changes ON pt_logs(revision,revoked,id)')


def _active(cx):
    rev, gen = cx.execute('SELECT revision,generation FROM pt_active WHERE id=1').fetchone()
    return rev, f'{rev}:{gen}'


def _versions(cx):
    versions = [json.loads(r[0]) for r in cx.execute('SELECT metadata FROM pt_versions ORDER BY id DESC')]
    versions.append(dict(partner_io.demo()[1], demo=True))
    return versions


def sources():
    _init()
    with learning._db() as cx:
        rev, base = _active(cx)
        versions = _versions(cx)
    return dict(current=next(m for m in versions if m['revision'] == rev), base=base, versions=versions,
                fields=partner_io.FIELDS, limits=partner_io.LIMITS)


def read():
    _init()
    with learning._db() as cx:
        rev, base = _active(cx)
        key = str(learning._DB.resolve()), base
        with _LOCK:
            if key in _CACHE:
                return _CACHE[key]
        if rev == _DEMO:
            data, meta = partner_io.demo()
        else:
            meta = json.loads(cx.execute('SELECT metadata FROM pt_versions WHERE revision=?', (rev,)).fetchone()[0])
            data = {k: [] for k in ('rows', 'templates', 'opps', 'design', *partner_io.AUX)}
            for kind, text in cx.execute('SELECT kind,record FROM pt_facts WHERE revision=? ORDER BY kind,line', (rev,)):
                data[kind].append(json.loads(text))
        logs = [dict(id=row['id'], uid=row['uid'], **json.loads(row['record']))
                for row in cx.execute('SELECT * FROM pt_logs WHERE revision=? AND revoked IS NULL ORDER BY id', (rev,))]
    state = State(meta, data, logs, base)
    with _LOCK:
        _CACHE[key] = state
        while len(_CACHE) > 2:
            _CACHE.popitem(last=False)
    return state


def _expire():
    while _STAGED:
        oldest = next(iter(_STAGED.values()))
        if (oldest['until'] > time.monotonic() and len(_STAGED) <= 5
                and sum(x['size'] for x in _STAGED.values()) <= 100_000):
            return
        _STAGED.popitem(last=False)


def _warnings(data, meta):
    if meta['source'] == 'demo':
        return [dict(row=0, field='', message='这份工作簿已标记为演示。请使用空白模板填写自有数据。')]
    warnings = []
    if data['deals']:
        try:
            sales = analytics._data()
            existing = {r['contract_no'] for r in sales.query('contract_no', dict(period_to=meta['as_of'][:7].replace('-', '')))} if sales and sales.source == 'csv' else set()
        except (ValueError, OSError):
            existing = set()
        missing = sum(d['contract'] not in existing for d in data['deals'])
        if missing:
            warnings.append(dict(row=0, field='合同号',
                                 message=f'{missing} 笔合同尚未匹配截止月内的自有销售明细。只核算已匹配记录，演示合同不参与。'))
    if any(any(key not in r for key in tuple(partner_io.RESOURCES)[:6]) for r in data['resources']):
        warnings.append(dict(row=0, field='资源投入', message='部分伙伴投入字段不全，仅展示原值，不参与指数排名。'))
    if owner_ids := {r['owner_id'] for r in data['rows'] if r.get('owner_id')}:
        from . import hr_api
        hr = hr_api.contacts()
        linked = {p['emp_id'] for p in hr['people']} if hr['source'] == 'import' else set()
        if missing := len(owner_ids - linked):
            warnings.append(dict(row=0, field='负责人工号',
                                 message=f'{missing} 个工号尚未匹配自有人员台账，可先导入地图再接入人力。'))
    return warnings


def preview(uid, body):
    current = read()
    previous = current if current.meta['source'] == 'import' else None
    review = import_review.Review()
    report = dict(columns=['伙伴名称', '负责人工号', '类别', '认证级别', '来源表', '行号'], rows=[],
                  count=0, name='', as_of='', source='import', errors=[], warnings=[], sheets=[])
    token = ''
    try:
        data, meta, issues = partner_io.prepare(body, duplicate=review.duplicate if body.get('deduplicate') is True else None)
    except ValueError as err:
        report['errors'].append(dict(row=0, field='', message=str(err)))
    else:
        report.update(meta, **issues)
        report['rows'] = [[r.get(k, '') for k in ('name', 'owner_id', 'category', 'tier', 'sheet', 'line')]
                          for r in data['rows'][:6]]
        if not report['errors']:
            report['warnings'].extend(_warnings(data, meta))
            if previous:
                report['warnings'].insert(0, dict(message='本次按整批替换伙伴台账。旧版及快捷记录可从版本记录恢复。',
                                                  field='', row=0))
            import_review.partners(review, previous, data)
            report['review'] = review.summary()
            token = secrets.token_urlsafe(32)
            with _LOCK:
                _STAGED[token] = dict(uid=uid, db=str(learning._DB.resolve()), meta=meta, data=data,
                                      base=current.base, review=review, until=time.monotonic() + ops_io.LIMITS['ttl'],
                                      size=sum(len(d) for d in data.values()))
                _expire()
                if token not in _STAGED:
                    report['errors'].append(dict(row=0, field='', message='本次台账展开后超过 10 万条，请精简后重试'))
                    token = ''
    return dict(report, ok=bool(token), token=token, base=current.base, demo=report['source'] == 'demo')


def pending_import(uid, body, *, consume=False):
    token = body.get('token')
    with _LOCK:
        _expire()
        info = _STAGED.get(token) if isinstance(token, str) else None
        if not info or info['uid'] != uid or info['db'] != str(learning._DB.resolve()):
            raise ValueError('伙伴预览已失效，请重新校验')
        if body.get('base') != info['base']:
            raise ValueError('请确认预览时的伙伴版本')
        if not consume:
            return info['review'].page(body.get('group'), body.get('offset'))
        audit = info['review'].confirm(body)
        del _STAGED[token]
        return info, audit


def commit(uid, body):
    info, audit = pending_import(uid, body, consume=True)
    revision = 'pt-' + secrets.token_hex(12)
    meta = dict(info['meta'], revision=revision, review=audit, demo=info['meta']['source'] == 'demo',
                created=learning._now().strftime('%Y-%m-%d %H:%M'))
    with learning._db(True) as cx:
        if info['base'] != _active(cx)[1]:
            raise ValueError('伙伴记录已变更，请重新预览后确认')
        cx.execute('INSERT INTO pt_versions(revision,metadata) VALUES(?,?)', (revision, learning._json(meta)))
        cx.executemany('INSERT INTO pt_facts VALUES(?,?,?,?,?)',
                       ((revision, kind, row.get('pid') if isinstance(row, dict) else None, line, learning._json(row))
                        for kind, records in info['data'].items() for line, row in enumerate(records)))
        cx.execute('UPDATE pt_active SET revision=?,generation=generation+1 WHERE id=1', (revision,))
    return sources()


def restore(body):
    _init()
    revision = body.get('revision')
    with learning._db(True) as cx:
        if _active(cx)[1] != body.get('base'):
            raise ValueError('伙伴记录已变更，请刷新后再切换')
        if not any(m['revision'] == revision for m in _versions(cx)):
            raise ValueError('未找到伙伴版本')
        cx.execute('UPDATE pt_active SET revision=?,generation=generation+1 WHERE id=1', (revision,))
    return sources()


def save(uid, base, row):
    with learning._db(True) as cx:
        rev, active = _active(cx)
        if active != base:
            raise ValueError('伙伴记录已变更，请刷新并重新整理')
        log = cx.execute('INSERT INTO pt_logs(revision,ts,uid,pid,record) VALUES(?,?,?,?,?)',
                         (rev, int(time.time()), uid, row['pid'], learning._json(row))).lastrowid
        cx.execute('UPDATE pt_active SET generation=generation+1 WHERE id=1')
    return dict(id=log, saved=True)


def revoke(uid, body):
    _init()
    log = body.get('id')
    if type(log) is not int or not 0 < log < 2**63:
        raise ValueError('录入编号无效')
    with learning._db(True) as cx:
        rev, _ = _active(cx)
        row = cx.execute('UPDATE pt_logs SET revoked=? WHERE id=? AND uid=? AND revision=? AND revoked IS NULL',
                         (int(time.time()), log, uid, rev))
        if not row.rowcount:
            raise ValueError('仅可撤销当前版本中本人尚未撤销的录入')
        cx.execute('UPDATE pt_active SET generation=generation+1 WHERE id=1')
    return dict(id=log, revoked=True)
