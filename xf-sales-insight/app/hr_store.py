"""Versioned HR snapshots and append-only corrections in the local workspace."""
from collections import OrderedDict
from dataclasses import dataclass
from decimal import Decimal
from functools import cached_property
from hashlib import sha256
import json
import secrets
from threading import Lock
import time

from . import hr_demo, hr_io, import_review, learning, ops_io

_DEMO = 'hr-demo-1'
_STAGED, _CACHE = OrderedDict(), OrderedDict()
_ADJUSTMENTS = OrderedDict()
_LOCK = Lock()
_SCOPES = {'line': 'BP 线', 'expect': '岗位预期', 'output': '岗位产出', 'person': '个人目标与产出', 'issue': '协同事项'}
_SOURCES = {'manual': '手工', 'import': '表格导入', 'crawl': '系统采集', 'revert': '撤销', 'system': '系统'}
_LABELS = dict(target_rev='年度收入目标', hc_plan='HC 预算', actual_rev='实际收入', cost_budget='人力与费用预算',
               expected_per_head='预期人均产出', output_ytd='累计产出', target='年度目标', stage='阶段')


@dataclass(frozen=True)
class State:
    meta: dict
    data: dict
    edits: dict
    base: str

    @cached_property
    def model(self):
        from .hr_model import Workforce
        return Workforce(self)


def _init():
    with learning._db() as cx:
        if cx.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_active'").fetchone():
            return
    with learning._db(True) as cx:
        cx.execute('CREATE TABLE IF NOT EXISTS hr_active(id INTEGER PRIMARY KEY CHECK(id=1),'
                   'revision TEXT NOT NULL, generation INTEGER NOT NULL)')
        cx.execute('INSERT OR IGNORE INTO hr_active VALUES(1,?,0)', (_DEMO,))
        cx.execute('CREATE TABLE IF NOT EXISTS hr_versions(id INTEGER PRIMARY KEY,revision TEXT UNIQUE NOT NULL,'
                   'metadata TEXT NOT NULL)')
        cx.execute('CREATE TABLE IF NOT EXISTS hr_people(revision TEXT NOT NULL,emp_id TEXT NOT NULL,'
                   'dept TEXT NOT NULL,bp_line TEXT NOT NULL,position TEXT NOT NULL,record TEXT NOT NULL,'
                   'PRIMARY KEY(revision,emp_id))')
        cx.execute('CREATE TABLE IF NOT EXISTS hr_facts(revision TEXT NOT NULL,kind TEXT NOT NULL,'
                   'entity TEXT NOT NULL,record TEXT NOT NULL,PRIMARY KEY(revision,kind,entity))')
        cx.execute('CREATE TABLE IF NOT EXISTS hr_edits(id INTEGER PRIMARY KEY,revision TEXT NOT NULL,'
                   'ts INTEGER NOT NULL,uid TEXT NOT NULL,scope TEXT NOT NULL,key TEXT NOT NULL,field TEXT NOT NULL,'
                   'prev TEXT, value TEXT, prev_override TEXT,prev_source TEXT,source TEXT NOT NULL,'
                   'effective TEXT NOT NULL,batch TEXT NOT NULL,note TEXT)')
        cx.execute('CREATE INDEX IF NOT EXISTS hr_last ON hr_edits(revision,scope,key,field,id)')


def _active(cx):
    revision, num = cx.execute('SELECT revision,generation FROM hr_active WHERE id=1').fetchone()
    return revision, revision + ':' + str(num)


def _versions(cx):
    versions = [json.loads(row[0]) for row in cx.execute('SELECT metadata FROM hr_versions ORDER BY id DESC')]
    versions.append(dict(revision=_DEMO, source='demo', name='人力演示 · 虚构人员', as_of=hr_demo.AS_OF,
                         count=len(hr_demo.example()['people']), created='', demo=True))
    return versions


def sources():
    _init()
    with learning._db() as cx:
        revision, base = _active(cx)
        versions = _versions(cx)
    return dict(current=next(m for m in versions if m['revision'] == revision), versions=versions,
                limits=dict(max_bytes=ops_io.LIMITS['bytes'], formats=hr_io.FORMATS, max_people=10000),
                fields=hr_io.fields(), base=base)


def _load(cx, rev):
    if rev == _DEMO:
        return hr_demo.example()
    data = {k: {} for k in ('lines', 'jobs', 'monthly', 'actions', 'career', 'training')}
    data['people'] = [json.loads(row[0]) for row in cx.execute(
        'SELECT record FROM hr_people WHERE revision=? ORDER BY rowid', (rev,))]
    for kind, key, record in cx.execute('SELECT kind,entity,record FROM hr_facts WHERE revision=?', (rev,)):
        data[kind][key] = json.loads(record)
    return data


def _snapshot(cx):
    rev, base = _active(cx)
    key = (str(learning._DB.resolve()), base)
    with _LOCK:
        if key in _CACHE:
            return _CACHE[key]
    meta = next(v for v in _versions(cx) if v['revision'] == rev)
    edits = {}
    for r in cx.execute('SELECT * FROM hr_edits WHERE revision=? AND id IN '
                        '(SELECT max(id) FROM hr_edits WHERE revision=? GROUP BY scope,key,field)', (rev, rev)):
        edits[r['scope'], r['key'], r['field']] = dict(id=r['id'], value=json.loads(r['value']), source=r['effective'])
    state = State(meta, _load(cx, rev), edits, base)
    with _LOCK:
        _CACHE[key] = state
        while len(_CACHE) > 2:
            _CACHE.popitem(last=False)
    return state


def read():
    _init()
    with learning._db() as cx:
        return _snapshot(cx)


def _expire():
    while _STAGED:
        first = next(iter(_STAGED.values()))
        if first['until'] > time.monotonic() and len(_STAGED) <= 5 and sum(x['size'] for x in _STAGED.values()) <= 60_000:
            return
        _STAGED.popitem(last=False)


def preview(uid, body):
    current = read()
    review = import_review.Review()
    report, data = hr_io.prepare(body, duplicate=review.duplicate if body.get('deduplicate') is True else None)
    token = ''
    if report['ok']:
        previous = current if current.meta['source'] == 'import' else None
        if previous:
            report['warnings'].insert(0, dict(message='整批切换人员和附表，旧版及其修订可从历史记录恢复。', row=0, field=''))
        import_review.workforce(review, previous, data)
        report['review'] = review.summary()
        token = secrets.token_urlsafe(32)
        with _LOCK:
            meta = {k: report[k] for k in ('name', 'count', 'as_of', 'demo')}
            _STAGED[token] = dict(uid=uid, db=str(learning._DB.resolve()), base=current.base, data=data, review=review,
                                  meta=meta, until=time.monotonic()+ops_io.LIMITS['ttl'],
                                  size=len(data['people']) + sum(len(rows) for k in
                                  ('monthly', 'actions', 'career', 'training') for rows in data[k].values()))
            _expire()
    return dict(report, token=token, base=current.base)


def pending_import(uid, body, *, consume=False):
    token = body.get('token')
    with _LOCK:
        _expire()
        staged = _STAGED.get(token) if isinstance(token, str) else None
        if not staged or staged['uid'] != uid or staged['db'] != str(learning._DB.resolve()):
            raise ValueError('人员预览已过期或已经提交，请重新校验')
        if staged['base'] != body.get('base'):
            raise ValueError('请确认预览时的人员版本')
        if not consume:
            return staged['review'].page(body.get('group'), body.get('offset'))
        audit = staged['review'].confirm(body)
        del _STAGED[token]
        return staged, audit


def commit(uid, body):
    staged, audit = pending_import(uid, body, consume=True)
    rev = 'hr-' + secrets.token_hex(12)
    meta = dict(staged['meta'], revision=rev, review=audit, source='demo' if staged['meta']['demo'] else 'import',
                created=learning._now().strftime('%Y-%m-%d %H:%M'))
    with learning._db(True) as cx:
        if staged['base'] != _active(cx)[1]:
            raise ValueError('人员数据已变更，请重新预览后再确认')
        cx.execute('INSERT INTO hr_versions(revision,metadata) VALUES(?,?)', (rev, learning._json(meta)))
        cx.executemany('INSERT INTO hr_people VALUES(?,?,?,?,?,?)',
                       ((rev, p['emp_id'], p['dept'], p['bp_line'], p['position'], learning._json(p))
                        for p in staged['data']['people']))
        cx.executemany('INSERT INTO hr_facts VALUES(?,?,?,?)',
                       ((rev, kind, key, learning._json(value)) for kind, rows in staged['data'].items()
                        if kind != 'people' for key, value in rows.items()))
        cx.execute('UPDATE hr_active SET revision=?,generation=generation+1 WHERE id=1', (rev,))
    return sources()


def restore(body):
    _init()
    with learning._db(True) as cx:
        if _active(cx)[1] != body.get('base'):
            raise ValueError('人员数据已变更，请刷新后再切换')
        if not any(v['revision'] == body.get('revision') for v in _versions(cx)):
            raise ValueError('人员版本不存在')
        cx.execute('UPDATE hr_active SET revision=?,generation=generation+1 WHERE id=1', (body['revision'],))
    return sources()


def history(query):
    state = read()
    args = [state.meta['revision']]
    conditions = ['revision=?']
    for key in ('scope', 'key', 'field'):
        if query.get(key):
            conditions.append(key + '=?')
            args.append(query[key][0])
    args.append(max(1, min(2000, int(query.get('limit', ['200'])[0]))))
    with learning._db() as cx:
        rows = cx.execute('SELECT * FROM hr_edits WHERE ' + ' AND '.join(conditions) + ' ORDER BY id DESC LIMIT ?', args)
        out = []
        for r in rows:
            item = {k: r[k] for k in ('id', 'ts', 'scope', 'key', 'field', 'source', 'batch', 'note')}
            current = state.edits.get((r['scope'], r['key'], r['field']), {})
            actor = r['uid']
            item.update(is_current=r['id'] == current.get('id'), prev=json.loads(r['prev']),
                        value=json.loads(r['value']), scope_label=_SCOPES[r['scope']], label=_LABELS[r['field']],
                        source_label=_SOURCES[r['source']], actor='本机' if actor == 'anon' else actor[-6:])
            out.append(item)
        return dict(rows=out, base=state.base)


def _rows(model, scope, raw):
    if not isinstance(raw, list) or not 1 <= len(raw) <= 10000:
        raise ValueError('每批需提交 1 至 10,000 个调整值')
    if scope not in _SCOPES:
        raise ValueError('请选择正确的调整范围')
    seen, rows = set(), []
    available = {r['key']: r['values'] for r in model.editable(scope)}
    for r in raw:
        if not isinstance(r, dict):
            raise ValueError('调整行应为对象')
        key = ops_io._text(r.get('key', ''), 180)
        field = ops_io._text(r.get('field', ''), 40)
        value = r.get('value')
        result = dict(key=key, field=field, raw=str(value)[:64])
        rows.append(result)
        try:
            cell = available.get(key, {}).get(field)
            if not cell:
                raise ValueError('请核对工号、岗位、BP 线和可调整字段')
            if 'value' not in r:
                raise ValueError('未提供调整值')
            if (key, field) in seen:
                raise ValueError('同一批不能重复调整同一项')
            seen.add((key, field))
            if scope == 'issue':
                if value not in model.STAGES + [model.CLOSED]:
                    raise ValueError('协同阶段无效')
            elif value is not None:
                if isinstance(value, (bool, list, dict)):
                    raise ValueError('请填写有效数字')
                if isinstance(value, float):
                    value = format(Decimal(str(value)), 'f')
                value = hr_io.number(field, str(value).strip())
            new = cell['sys'] if value is None else value
            changed = cell['source'] != 'system' if value is None else cell['value'] != value
            result.update(status='changed' if changed else 'unchanged', old=cell['value'], new=new, override=value)
        except ValueError as e:
            result.update(status='error', error=str(e))
    return rows


def _append(cx, state, uid, scope, change, source, batch, note, effective=None):
    key, field = change['key'], change['field']
    previous = state.edits.get((scope, key, field)) or {}
    effective = effective or ('system' if change['override'] is None else source)
    cx.execute('INSERT INTO hr_edits(revision,ts,uid,scope,key,field,prev,value,prev_override,prev_source,'
               'source,effective,batch,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
               (state.meta['revision'], int(time.time()), uid, scope, key, field,
                learning._json(change['old']), learning._json(change['override']),
                learning._json(previous.get('value')), previous.get('source', 'system'),
                source, effective, batch, note))


def _undo(cx, state, uid, body):
    column = 'batch' if body.get('batch') else 'id'
    selector = body.get(column)
    if ((column == 'id' and type(selector) is not int) or
            (column == 'batch' and not isinstance(selector, str))):
        raise ValueError('请选择要撤销的修订')
    rows = cx.execute('SELECT * FROM hr_edits WHERE revision=? AND ' + column + '=?',
                      (state.meta['revision'], selector)).fetchall()
    count = 0
    for r in rows:
        cell = state.edits.get((r['scope'], r['key'], r['field']))
        if not cell or r['id'] != cell['id'] or r['source'] == 'revert':
            continue
        cmd = dict(key=r['key'], field=r['field'], old=cell['value'], override=json.loads(r['prev_override']))
        _append(cx, state, uid, r['scope'], cmd, 'revert', '', f'撤销第 {r["id"]} 条修订', r['prev_source'])
        count += 1
    if not count:
        raise ValueError('选中的修订已失效或已被撤销')
    return dict(count=count)


def _verify_batch(state, uid, scope, source, rows, body, dry_run):
    # 保留短期校验值，避免在服务内再留一份人员明细。任何行、版本或来源变化均须重验。
    content = [str(learning._DB.resolve()), state.base, uid, scope, source, rows]
    fingerprint = sha256(learning._json(content).encode()).digest()
    with _LOCK:
        now = time.monotonic()
        while _ADJUSTMENTS and next(iter(_ADJUSTMENTS.values()))[0] <= now:
            _ADJUSTMENTS.popitem(last=False)
        if dry_run:
            token = secrets.token_urlsafe(32)
            _ADJUSTMENTS[token] = (now + ops_io.LIMITS['ttl'], fingerprint)
            if len(_ADJUSTMENTS) > 16:
                _ADJUSTMENTS.popitem(last=False)
            return token
        token = body.get('confirmation')
        if not isinstance(token, str) or _ADJUSTMENTS.get(token, (0, None))[1] != fingerprint:
            raise ValueError('人效调整未确认或内容已变化，请重新预览并确认')
        del _ADJUSTMENTS[token]


def modify(uid, path, body):
    _init()
    dry_run = body.get('dry_run', False)
    if not isinstance(dry_run, bool):
        raise ValueError('请明确是否仅预览')
    with learning._db(not dry_run) as cx:
        state = _snapshot(cx)
        if (not dry_run or 'base' in body) and body.get('base') != state.base:
            raise ValueError('人员数据已变更，请刷新页面后再提交')
        if path == 'undo':
            if dry_run:
                raise ValueError('撤销不支持预览模式')
            result = _undo(cx, state, uid, body)
        else:
            scope = ops_io._text(body.get('scope', ''), 30)
            source = body.get('source', 'import' if path == 'import' else 'manual')
            if source not in ('manual', 'import', 'crawl'):
                raise ValueError('调整来源无效')
            note = ops_io._text(body.get('note', ''), 200)
            if path == 'edit':
                if 'position' in body and scope in ('expect', 'output'):
                    raw = state.model.allocate(scope, body)
                else:
                    raw = [body]
            else:
                raw = body.get('rows')
            rows = _rows(state.model, scope, raw)
            counts = {s: sum(r['status'] == s for r in rows) for s in ('error', 'changed', 'unchanged')}
            result = dict(rows=rows, counts=counts, batch='')
            if not dry_run and counts['error']:
                raise ValueError(next(r['error'] for r in rows if 'error' in r) + '，本批未写入')
            if path == 'import' and counts['changed'] and not counts['error']:
                result['confirmation'] = _verify_batch(state, uid, scope, source, rows, body, dry_run)
            if not dry_run and counts['changed']:
                result['batch'] = secrets.token_hex(10)
                for r in rows:
                    if r['status'] == 'changed':
                        _append(cx, state, uid, scope, r, source, result['batch'], note)
        if not dry_run and (path == 'undo' or result['counts']['changed']):
            cx.execute('UPDATE hr_active SET generation=generation+1 WHERE id=1')
        result['base'] = _active(cx)[1]
        return result
