"""经营推送、口径、原始证据与本机跟进。所有读取均绑定数据版本、会计月和业务范围。"""
from collections import Counter
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from functools import lru_cache

from . import analytics, learning, meetings, ops_ai, ops_alerts, ops_amounts, ops_changes, ops_discovery, ops_engine, ops_store
from .ops_io import KEYS, SCHEMA

CATALOG = {q['id']: q for q in ops_engine.catalog()}
TOPICS = list(dict.fromkeys(q['topic'] for q in CATALOG.values()))
_STALE = '经营数据已更新，请刷新后按新版本查看。'


def _id(body):
    value = learning._text(body.get('id'), 60)
    if value not in CATALOG:
        raise ValueError('请选择问题库内的题目')
    return value


def scope(body):
    meta = ops_store.current()
    if body.get('revision') and body['revision'] != meta['revision']:
        raise ValueError(_STALE)
    p = learning._text(body.get('period'), 6) or meta['latest']
    o = learning._text(body.get('office'), 400)
    if p and p not in meta['periods']:
        raise ValueError(f'当前经营数据没有 {p} 会计期，请选择已接入的月份。')
    if o and o not in meta['offices']:
        raise ValueError('当前经营版本没有这个代表处，请重新选择。')
    return meta, p, o


def _snapshot(revision):
    data = ops_store.snapshot()
    if data['revision'] != revision:
        raise ValueError(_STALE)
    return data


def _sum(rows, key):
    if rows and all(r.get(key) is not None for r in rows):
        return sum(r[key] for r in rows)


def _decimal(value):
    return format(Decimal(value).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP), ',.2f')


def _percent(actual, target):
    if target is None or target <= 0:
        return ''
    rounded = _decimal(Decimal(actual) * 100 / target)
    if rounded == '100.00' and actual != target:
        return ('<' if actual < target else '>') + '100%'
    if actual and rounded in ('0.00', '-0.00'):
        return '<0.01%' if actual > 0 else '>−0.01%'
    return rounded + '%'


def _money(value):
    if value is None:
        return '未填'
    for scale, suffix in ((10**10, '亿元'), (10**6, '万元'), (100, '元')):
        if abs(value) >= scale or scale == 100:
            return _decimal(Decimal(value) / scale).rstrip('0').rstrip('.') + suffix


def _indicators(data, p, office):
    def rows(month):
        return [r for r in data['ledger'] if r['period'] == month and (not office or r['office'] == office)]

    now, prev = rows(p), rows(analytics._shift(p, -1))
    same = {r['office'] for r in now} == {r['office'] for r in prev}
    result = []
    for label, key, target, qid in (
        ('订货', 'orders', 'order_target', 'flow_orders'),
        ('收入', 'revenue', 'revenue_target', 'kpi_gap'),
        ('回款', 'cash', 'cash_target', 'flow_cash'),
        ('费用', 'expense', 'budget', 'budget_pressure')
    ):
        actual, goal, prior = _sum(now, key), _sum(now, target), _sum(prev, key)
        if actual is None:
            continue
        change = ''
        if same and prior is not None and prior > 0:
            change = _percent(actual - prior, prior)
            if actual > prior and change[0].isdigit():
                change = '+' + change
        result.append({'label': label, 'value': _money(actual), 'id': qid,
                       'actual': _decimal(Decimal(actual) / 100) + '元',
                       'target': _money(goal) if goal is not None else '',
                       'achievement': _percent(actual, goal),
                       'change': change})
    return result


@lru_cache(maxsize=6)
def _evaluate(path, revision, period, office):
    data = _snapshot(revision)
    if not period:
        return {}, []
    qs = ops_engine.evaluate(data, period, office)
    return {q['id']: q for q in qs}, _indicators(data, period, office)


def evaluate(meta, period, office):
    evaluated, indicators = _evaluate(str(learning._DB), meta['revision'], period, office)
    return evaluated, [k.copy() for k in indicators]


def _comparison(meta, p, office, evaluated):
    """Compare actual flags, never the rank score. A missing prior month cannot clear a risk."""
    if not p or (prev := analytics._shift(p, -1)) not in meta['periods']:
        return evaluated
    older, _ = evaluate(meta, prev, office)
    result = {}
    for k, q in evaluated.items():
        before = older.get(k)
        state = ''
        if before and before['available'] and q['available']:
            if q['tone'] == 'risk':
                state = 'ongoing' if before['tone'] == 'risk' else 'new'
            elif before['tone'] == 'risk':
                state = 'clear'
        result[k] = dict(q, transition=state,
                         prior=before['headline'] if state else '')
    return result


def _personal(uid, meta, p, o):
    with learning._db() as cx:
        focus = {r['id']: r['state'] for r in cx.execute('SELECT id,state FROM ops_focus WHERE uid=?', (uid,))}
        rows = cx.execute('SELECT id,office,period,note,state,due,updated FROM ops_actions '
                          'WHERE uid=? AND revision=? ORDER BY updated DESC, rowid DESC',
                          (uid, meta['revision'])).fetchall()
    tasks = [dict(r, title=CATALOG[r['id']]['title'], topic=CATALOG[r['id']]['topic']) for r in rows
             if r['id'] in CATALOG]
    active = {t['id']: t for t in tasks if (t['office'], t['period']) == (o, p)}
    notes = {}
    for m in meetings.saved(uid, meta['source'] == 'demo')['meetings']:
        for item in m['items']:
            notes.setdefault(item['question_id'], {
                'id': m['id'], 'title': m['title'], 'scope': m['scope'], 'date': m['date'],
                'question': item['question'], 'quote': item['quote']})
    return focus, tasks, active, notes, learning.preference(uid)['angle']


def _rank(uid, evaluated, personal):
    focus, _, active, notes, angle = personal
    eligible = []
    boosted_topics = {CATALOG[k]['topic'] for k in notes if k in CATALOG and notes[k]['scope'] != 'guide'}
    for q in evaluated.values():
        if not q['available'] or focus.get(q['id']) == 'mute':
            continue
        k = q['id']
        signals, boost = [], 0.
        if k in active and active[k]['state'] == 'open':
            signals.append('待跟进')
            boost += .38
        if focus.get(k) == 'watch':
            signals.append('我关注的')
            boost += .55
        if k in notes:
            guide = notes[k]['scope'] == 'guide'
            signals.append('初次讨论' if guide else '会议关注')
            boost += .105 if guide else .46
        elif q['topic'] in boosted_topics:
            signals.append('会议相关专题')
            boost += .055
        if angle and (q['tone'], angle) in {('risk', 'risk'), ('gain', 'growth')}:
            signals.append('先看风险' if angle == 'risk' else '先看增长')
            boost += .085
        if q.get('transition') == 'new':
            signals.append('本月新预警')
            boost += .16
        elif q.get('transition') == 'clear':
            signals.append('本月未再触发')
            boost += .12
        eligible.append({'id': k, 'dim': q['topic'], 'score': q['score'] + boost, 'why': ' · '.join(signals)})
    ordered = learning.rank(uid, eligible)
    # Keep a severe outlier visible, even for a user with a very narrow interest history.
    high = [x for x in ordered if evaluated[x['id']]['tone'] == 'risk' and evaluated[x['id']]['score'] >= .8]
    # Match a stated direction immediately, including on phones with a single card.
    preferred = {'growth': 'gain', 'risk': 'risk'}.get(angle)
    lead = next((row for row in ordered if evaluated[row['id']]['tone'] == preferred), None)
    # Interleave subjects instead of filling both sides of the cockpit with near-duplicates.
    counts = Counter()
    result = []
    while ordered:
        def priority(item):
            occurrences = counts[item['dim']]
            return item['rank_score'] * (.65 ** occurrences) / (1.7 if result and result[-1]['dim'] == item['dim'] else 1)
        if not result and lead:
            best = lead
        elif len(result) == 1 and high and not any(i in high for i in result):
            best = high[0]
        else:
            best = max(ordered, key=priority)
        ordered.remove(best)
        counts[best['dim']] += 1
        result.append(best)
    return result


def _caption(q):
    """Add magnitude to the headline, using only the question's computed metrics."""
    parts = {
        'roi_change': ('实际费用增加', '收入减少'),
        'flow_slippage': ('收入增加', '回款减少'),
        'kpi_gap': ('局部缺口', '超额完成'),
        'budget_pressure': ('超支合计', '预算执行率'),
        'ar_projects': ('可比单据', '涉及项目'),
        'project_shift': ('可比固定码', '转暂停'),
        'project_risk': ('风险栏空白', '已填项目额'),
        'kpi_rebound': ('前期缺口', '本月补回'),
        'flow_cash': ('回款收入比', '局部差额'),
        'kpi_cash': ('当前局部缺口', '最多可补'),
    }.get(q['id'])
    if not parts or q['tone'] != 'risk':
        return ''
    metrics = {m['label']: m['value'] for m in q['metrics']}
    if not all(metrics.get(k) and metrics[k] != '—' for k in parts):
        return ''
    return ' · '.join(k.removeprefix('实际').removeprefix('当前') + metrics[k] for k in parts)


def _short(q, personal, rank=None):
    focus, _, active, notes, _ = personal
    k = q['id']
    reasons = rank['why'].split(' · ') if rank and rank['why'] else []
    return dict({f: q.get(f) for f in ('id', 'topic', 'title', 'purpose', 'available', 'tone', 'headline',
                                         'reason', 'keywords', 'tables', 'action', 'transition', 'prior')},
                focus=focus.get(k, ''), note=notes.get(k), task=active.get(k),
                caption=_caption(q), why=reasons, metric=(q['metrics'] or [None])[0], question=q['title'])


def _selection(uid, params):
    meta, p, o = scope(params)
    evaluated, indicators = evaluate(meta, p, o)
    evaluated = _comparison(meta, p, o, evaluated)
    personal = _personal(uid, meta, p, o)
    ranked = _rank(uid, evaluated, personal)
    return meta, p, o, evaluated, indicators, personal, ranked


def feed(uid, params):
    meta, p, o, evaluated, indicators, personal, ranked = _selection(uid, params)
    ranks = {r['id']: r for r in ranked}
    questions = []
    for q in evaluated.values():
        questions.append(_short(q, personal, ranks.get(q['id'])))
    for kpi in indicators:
        if not evaluated[kpi['id']]['available']:
            kpi['id'] = ''
    return {'current': meta, 'period': p, 'office': o, 'topics': TOPICS, 'indicators': indicators,
            'today': learning._now().date().isoformat(), 'ordered': list(ranks), 'questions': questions,
            'connections': _spotlights(meta, p, o, ranked, personal[0]),
            'available': sum(q['available'] for q in questions), 'size': len(CATALOG), 'tasks': personal[1],
            'alerts': ops_alerts.saved(uid, meta, p),
            'angle': personal[-1], 'risks': sum(q['tone'] == 'risk' for q in questions)}


def _context(personal, ranked):
    focus, _, _, notes, angle = personal
    return {
        '已关注': [q['title'] for k, q in CATALOG.items() if focus.get(k) == 'watch'][:8],
        '优先联看': [title for a, b, title, _ in _CONNECTIONS if focus.get(f'{a}.{b}') == 'watch'],
        '会议中选定的经营问题': [i['question'] for i in notes.values()][:8],
        '近期阅读与提问方向': [CATALOG[r['id']]['title'] for r in ranked if '近期' in r['why']][:5],
        '偏好': {'risk': '先看风险', 'growth': '先看增长'}.get(angle, '均衡')
    }


def brief(uid, params):
    meta, p, o, evaluated, _, personal, ranked = _selection(uid, params)
    if not ranked:
        return {'state': 'empty', 'provider': '本地统计规则'}
    candidates = [evaluated[r['id']] for r in ranked[:6]]
    ctx = _context(personal, ranked)
    pairs = _spotlights(meta, p, o, ranked, personal[0])
    preferred = [a for a in pairs if a.get('preferred')]
    if preferred:
        # An explicit review takes precedence over a speculative pairing. The
        # remaining topics are still available when the user flips through.
        pairs, draft = preferred, None
    else:
        pool = _pair_stats(str(learning._DB), meta['revision'], p, o)[3]
        draft = ops_discovery.propose(pool, {r['id']: r['rank_score'] for r in ranked}, _STANDARD)
    key = [uid, meta['revision'], p, o, [q['id'] for q in candidates], ctx,
           [(a['office'], a['key']) for a in pairs], (draft['office'], draft['choices']) if draft else None]
    return ops_ai.job('daily', key, candidates, ctx, pairs, draft, retry=params.get('retry') == '1')


def _limited(q):
    # Response size stays bounded even when a query matches a large imported ledger.
    return dict({k: v for k, v in q.items() if k not in ('table', 'evidence')},
                table=dict(q['table'], rows=q['table']['rows'][:40], count=len(q['table']['rows'])),
                sources=dict(Counter(r['source'] for r in q['evidence'])),
                evidence_count=len(q['evidence']))


def detail(uid, params, explain=False):
    k = _id(params)
    meta, p, o, evaluated, _, personal, ranked = _selection(uid, params)
    if k not in evaluated:
        raise ValueError('请先接入经营数据')
    q = evaluated[k]
    related = [evaluated[r] for r in q['related'] if r in evaluated]
    if explain:
        if not q['available']:
            raise ValueError(q['reason'])
        ctx = _context(personal, ranked)
        key = [uid, meta['revision'], p, o, k, ctx]
        return ops_ai.job('detail', key, q, [a for a in related if a['available']], ctx,
                          retry=params.get('retry') == '1')
    rank = next((r for r in ranked if r['id'] == k), None)
    history = []
    if q['available']:
        prev = analytics._shift(p, -1)
        if prev in meta['periods']:
            older = evaluate(meta, prev, o)[0][k]
            if older['available']:
                history.append({'period': prev, 'headline': older['headline'], 'metrics': older['metrics']})
    change = _changes(str(learning._DB), meta['revision'], p, o, k) if q['available'] else None
    summary = {k: v for k, v in change.items() if k != 'rows'} if change else None
    if summary:
        summary['lead'] = next(iter(change['rows']), None)
    also = learning._text(params.get('also'), 60)
    discovery = ops_discovery.build(o, evaluated, k, also, _STANDARD) if also else None
    # A link from the complete list stays verifiable even when the reader has
    # muted it in their personal recommendations.
    if o and also and frozenset((k, also)) in _STANDARD:
        pairs = _pair_stats(str(learning._DB), meta['revision'], p, o)[0]
        discovery = next((a for a in pairs if {a['first'], a['next']} == {k, also}), None)
    return {'changes': summary, 'discovery': discovery,
            'question': dict(_limited(q), **_short(q, personal, rank)), 'period': p, 'office': o,
            'revision': meta['revision'], 'previous': history, 'related': [_short(r, personal) for r in related]}


@lru_cache(maxsize=4)
def _changes(path, revision, p, o, k):
    return ops_changes.compare(_snapshot(revision), p, o, k)


def changes(params, *, export=False):
    k = _id(params)
    meta, p, o = scope(params)
    record = _changes(str(learning._DB), meta['revision'], p, o, k)
    if not record:
        raise ValueError('两期没有可比记录。')
    states = {'new': '新增', 'ongoing': '持续', 'clear': '本月未再触发'}
    state = learning._text(params.get('state'), 20)
    if state and state not in states:
        raise ValueError('请重新选择变化状态。')
    term = learning._text(params.get('q'), 180).casefold()
    rows = [r for r in record['rows'] if (not state or r['state'] == state) and
            (not term or term in r['office'].casefold() or term in r['key'].casefold())]
    if export:
        office = [] if record['source'] == 'ledger' else ['代表处']
        return _csv(['状态', record['keyLabel'], *office, record['previous'], p, '判断条件'],
                    ([states[r['state']], r['key'], *([r['office']] if office else []),
                      r['before'], r['after'], record['rule']] for r in rows))
    return dict(_page(rows, params), revision=meta['revision'], period=p, office=o,
                **{key: value for key, value in record.items() if key != 'rows'})


def _display(row, field):
    v = row.get(field['key'])
    if v is None:
        return '—'
    if field['type'] == 'money':
        return _decimal(Decimal(v) / 100)
    return str(v) + ('%' if field['type'] == 'progress' else '')


def _columns(table):
    return [f['label'] + ('（元）' if f['type'] == 'money' else '') for f in SCHEMA[table]['fields']]


def _page(rows, params):
    offset = max(0, int(params.get('offset') or '0'))
    size = min(100, max(1, int(params.get('limit') or '40')))
    return {'rows': rows[offset:offset+size], 'offset': offset, 'count': len(rows)}


def matches(params, *, export=False):
    meta, p, o = scope(params)
    info, rows = ops_alerts.preview(_snapshot(meta['revision']), p, o, params)
    if export:
        return _csv(['会计期', '筛查条件', *info['columns']], ([p, info['title'], *r['values']] for r in rows))
    return dict(info, **_page(rows, params))


def amount(params):
    meta, p, o = scope(params)
    if not p:
        raise ValueError('请先接入经营数据')
    return ops_amounts.summarize(_snapshot(meta['revision']), p, o, params)


def evidence(params, *, ledger=False, export=False):
    meta, p, o = scope(params)
    if not p:
        raise ValueError('请先接入经营数据')
    q = None if ledger else evaluate(meta, p, o)[0][_id(params)]
    if q and not q['available']:
        raise ValueError(q['reason'])
    term = learning._text(params.get('q'), 180).lower()
    if q and params.get('source') == 'result':
        grid = q['table']
        rows = [r for r in grid['rows'] if not term or any(term in s.lower() for s in r)]
        if export:
            return _csv(grid['columns'], rows)
        return dict(_page(rows, params), columns=grid['columns'], title=grid['title'])
    t = params.get('source') or ('ledger' if ledger else q['evidence'][0]['source'])
    if t not in KEYS:
        raise ValueError('数据来源无效')
    key, fields = KEYS[t], SCHEMA[t]['fields']
    data = _snapshot(meta['revision'])
    if ledger:
        periods = ops_amounts.months(p, params.get('window')) if t == 'ledger' else [p]
        refs = {(r['period'], r[key]) for r in data[t] if r['period'] in periods and (not o or r['office'] == o)}
    else:
        refs = {(ref['period'], ref[key]) for ref in q['evidence'] if ref['source'] == t}
        if not refs:
            raise ValueError('该表未参与这项计算')
    rows = [r for r in data[t] if (r['period'], r[key]) in refs and
            (not term or any(term in str(v).lower() for v in r.values() if isinstance(v, str)))]
    rows.sort(key=lambda r: (-int(r['period']), r['sheet'], r['row']))
    if export:
        return _csv(_columns(t) + ['来源', '行号'],
                    ([_display(r, f) for f in fields] + [r['sheet'], str(r['row'])] for r in rows))
    page = _page(rows, params)
    page['rows'] = [{'values': [_display(r, f) for f in fields], 'key': r[key], 'sheet': r['sheet'],
                     'row': r['row'], 'period': r['period'], 'office': r['office']} for r in page['rows']]
    return dict(page, columns=_columns(t), title=SCHEMA[t]['label'], source=t, total=len(refs))


def _csv(columns, rows):
    import csv
    import io
    import re
    out = io.StringIO(newline='')
    writer = csv.writer(out)
    writer.writerow(columns)

    def safe(value):
        if (value.lstrip().startswith(('=', '@', '+', '-', '＝', '＋', '－', '＠')) or
                value.startswith(('\t', '\r', '\n'))) and not re.fullmatch(r'-?[0-9,.]+%?', value):
            return "'" + value
        return value

    for row in rows:
        writer.writerow([safe(x) for x in row])
    return out.getvalue().encode('utf-8-sig')


def _record_parts(data, period, source, key, office):
    """One business key, never another project selected by an office-wide risk ranking."""
    row = next(r for r in data[source] if r['period'] == period and r['office'] == office and
               r[KEYS[source]] == key)
    wanted = ('stage', 'progress', 'plan_date', 'updated', 'amount', 'paid', 'due', 'project', 'risk')
    parts = [field['label'] + ' ' + _display(row, field) + ('元' if field['type'] == 'money'
             and row.get(field['key']) is not None else '') for field in SCHEMA[source]['fields']
             if field['key'] in wanted and (field['key'] != 'risk' or row.get('risk'))]
    if source == 'projects':
        invoices = [r for r in data['receivables'] if r['period'] == period and r['office'] == office
                    and r.get('project') == key]
    else:
        invoices = [row]
    split = len(parts)
    if not invoices:
        parts.append('同月同代表处未匹配到固定码关联单据，无法判断应收或逾期情况。')
    else:
        late = [r for r in invoices if ops_engine._late(r, ops_engine.month_end(period))]
        balance = ops_engine._yuan(sum(ops_engine._balance(r) for r in invoices))
        overdue = ops_engine._yuan(sum(ops_engine._balance(r) for r in late))
        if source == 'projects':
            parts.append(f'按固定码关联{len(invoices)}笔应收')
        parts += [f'未收余额{balance}', f'其中逾期{len(late)}笔，逾期余额{overdue}']
    return {'record': ' · '.join(parts), 'association': ' · '.join(parts[split:])}


def record(data, period, source, key, office):
    return _record_parts(data, period, source, key, office)['record']


def entity(params):
    """Strict business-key history, never showing later periods or a different office."""
    meta, p, o = scope(params)
    source = learning._text(params.get('source'), 30)
    value = learning._text(params.get('key'), 400)
    if source not in KEYS or not value:
        raise ValueError('请选择项目、代表处或单据')
    key = KEYS[source]
    data = _snapshot(meta['revision'])
    rows = sorted([r for r in data[source] if r[key] == value and r['period'] <= p and (not o or r['office'] == o)],
                  key=lambda r: r['period'], reverse=True)
    if not rows:
        raise ValueError('当前范围内没有该记录')
    label, fields = SCHEMA[source]['label'], SCHEMA[source]['fields']
    if source == 'projects':
        linked = [dict(key=r['invoice'], label=r['invoice'], source='receivables') for r in data['receivables']
                  if r['period'] == p == rows[0]['period'] and r.get('project') == value and r['office'] == rows[0]['office']]
    elif source == 'receivables':
        linked = [dict(key=r['code'], label=r['code'], source='projects') for r in data['projects']
                  if r['period'] == p == rows[0]['period'] and r['code'] == rows[0].get('project')
                  and r['office'] == rows[0]['office']]
    else:
        linked = []
    page = _page(rows, params)
    page['rows'] = [{'values': [_display(r, f) for f in fields], 'sheet': r['sheet'], 'row': r['row'],
                     'period': r['period'], 'office': r['office']} for r in page['rows']]
    current = rows[0]['period'] == p
    summary = (_record_parts(data, p, source, value, rows[0]['office'])
               if current and source != 'ledger' else {'record': '', 'association': ''})
    return dict(page, key=value, title=label, source=source, columns=_columns(source),
                linked=linked, current=current, **summary)


def focus(uid, body):
    k, state = _id(body), body.get('state')
    if state not in ('watch', 'mute', ''):
        raise ValueError('请选择关注或减少推荐')
    with learning._db(True) as cx:
        if state:
            cx.execute('INSERT OR REPLACE INTO ops_focus VALUES (?,?,?,?)',
                       (uid, k, state, learning._now().isoformat()))
        else:
            cx.execute('DELETE FROM ops_focus WHERE uid=? AND id=?', (uid, k))
    return {'id': k, 'state': state}


def task(uid, body):
    k = _id(body)
    if not body.get('period') or not body.get('revision'):
        raise ValueError('跟进必须指定会计期和数据版本')
    meta, p, o = scope(body)
    state, due = body.get('state'), learning._text(body.get('due'), 10)
    note = learning._text(body.get('note'), 350)
    if state not in ('open', 'done', 'remove'):
        raise ValueError('无效的跟进状态')
    if due:
        try:
            due = date.fromisoformat(due).isoformat()
        except ValueError as exc:
            raise ValueError('跟进日应为有效日期') from exc
    q = evaluate(meta, p, o)[0][k]
    if not q['available']:
        raise ValueError('缺少数据，暂时无法跟进此结论')
    key = (uid, meta['revision'], p, o, k)
    with learning._db(True) as cx:
        if ops_store._active(cx)[0] != meta['revision']:
            raise ValueError(_STALE)
        if state != 'remove':
            cx.execute('INSERT OR REPLACE INTO ops_actions VALUES (?,?,?,?,?,?,?,?,?)',
                       (*key, state, note or q['action'], due, learning._now().strftime('%Y-%m-%d %H:%M')))
        else:
            cx.execute('DELETE FROM ops_actions WHERE uid=? AND revision=? AND period=? AND office=? AND id=?', key)
    return {'ok': True, 'state': state}


# Pairs are business questions, not causal claims. Re-evaluate *both* for the same
# office/accounting month. Never join two aggregate rankings on their ordinal position.
_CONNECTIONS = (
    ('budget_pressure', 'kpi_gap', '超预算的同时，收入距目标还差多少？', '核对超支项目的投放时间和对应收入确认计划。'),
    ('project_delay', 'ar_projects', '延期项目中，哪些还有逾期未收的款项？', '按固定码核对计划完成日、应收到期日与实际交付凭据。'),
    ('flow_slippage', 'ar_new', '收入增长、回款下降的同时，哪些款项刚转逾期？', '对照本月转逾期单据和回款清单，核对是否为同一批业务。'),
    ('ar_cash', 'ar_age', '本月回款达标，账上还有多少长期逾期款？', '对照回款记录和长账龄单据，核对回款是否冲抵历史欠款。'),
    ('roi_change', 'roi_margin', '费用上升、收入下降，毛利还够覆盖费用吗？', '核对新增费用归属期间及相关业务的毛利。'),
    ('kpi_orders', 'flow_run', '订货达标、回款未达标，连续三个月回款比收入少多少？', '将订货进度与开票回款计划逐项核对。'),
    ('project_stale', 'project_accept', '有多少项目长期未推进，验收环节有哪些需复核？', '比对两份清单的固定码，核实验收材料和最后推进日期。'),
    ('flow_yoy', 'kpi_turn', '收入同比环比均下降，从达标转为未达标，还差多少？', '查阅收入确认清单，核对目标变化及本月调整项。'),
    ('flow_cash', 'ar_overdue', '本月回款低于收入，期末还压着多少逾期款？', '按客户核对未收单据和当月回款，区分历史欠款与当月差额。'),
)


_STANDARD = {frozenset((a, b)) for a, b, *_ in _CONNECTIONS}


@lru_cache(maxsize=6)
def _pair_stats(path, revision, period, office):
    if not period:
        return [], {}, 0, {}
    data = _snapshot(revision)
    if office:
        groups = {office: data}
    else:
        groups = {}
        for table in KEYS:
            for r in data[table]:
                if r['period'] <= period:
                    if r['office'] not in groups:
                        groups[r['office']] = {key: [] for key in KEYS}
                    groups[r['office']][table].append(r)
    # Scope the extra scan on very wide imports. The full question results are
    # always calculated above. The spotlight is an optional selection, not a ranking.
    groups = {name: subset for name, subset in groups.items()
              if any(row['period'] == period for t in KEYS for row in subset[t])}
    if len(groups) > 100:
        return [], {}, len(groups), {}
    pairs, coverage, pool = [], Counter(), {}
    for name, subset in groups.items():
        by_id = {q['id']: q for q in ops_engine.evaluate(subset, period, name) if q['available']}
        pool[name] = ops_discovery.collect(by_id)
        for a, b, question, check in _CONNECTIONS:
            if a not in by_id or b not in by_id:
                continue
            coverage[f'{a}.{b}'] += 1
            if by_id[a]['tone'] == by_id[b]['tone'] == 'risk':
                pairs.append(dict(office=name, first=a, next=b, question=question, check=check,
                                  intensity=round(by_id[a]['score'] + by_id[b]['score'], 6),
                                  key=f'{a}.{b}', facts=[{k: by_id[i][k] for k in ('id', 'title', 'headline', 'summary')}
                                                       for i in (a, b)]))
    return pairs, coverage, len(groups), pool


def linked(params):
    """All same-office pairs, regardless of the user's recommendation settings."""
    meta, period, office = scope(params)
    pairs, coverage, count, _ = _pair_stats(str(learning._DB), meta['revision'], period, office)
    if count > 100:
        raise ValueError('所选范围超过100家代表处，请先选择一家代表处再联看。')
    cases = []
    for a, b, question, check in _CONNECTIONS:
        key = f'{a}.{b}'
        items = sorted([pair for pair in pairs if pair['key'] == key],
                       key=lambda row: (-row['intensity'], row['office']))
        cases.append(dict(first=a, next=b, key=key, question=question, check=check, count=len(items),
                          comparable=coverage.get(key, 0), matches=items))
    return dict(period=period, office=office, count=count, cases=cases,
                revision=meta['revision'], matches=sum(case['count'] for case in cases))


def _spotlights(meta, p, o, ranked, focus):
    weights = {r['id']: r['rank_score'] for r in ranked}
    pairs, _, _, _ = _pair_stats(str(learning._DB), meta['revision'], p, o)
    matches = [dict(a, preferred=focus.get(a['key']) == 'watch') for a in pairs
               if a['first'] in weights and a['next'] in weights and focus.get(a['key']) != 'mute']
    # Two offices can have the same pair but very different exposure. Keep the
    # result independent of spreadsheet row order, and include a real code link if possible.
    matches.sort(key=lambda a: (not a['preferred'], -(weights[a['first']] + weights[a['next']] + a['intensity']),
                                -a['intensity'], a['office'], a['key']))
    if o:
        # A link opened from the company view must remain accessible even if
        # this office has many higher-ranked matches.
        return matches
    chosen, offices, keys = [], set(), set()
    anchored = None if any(a['preferred'] for a in matches) else next(
        (a for a in matches if a['key'] == 'project_delay.ar_projects'), None)
    for a in matches:
        if anchored and a['office'] == anchored['office'] and a is not anchored:
            continue
        if len(chosen) == 3 and anchored and anchored not in chosen:
            chosen.append(anchored)
            break
        if a['key'] in keys or (not o and a['office'] in offices):
            continue
        chosen.append(a)
        keys.add(a['key'])
        offices.add(a['office'])
        if len(chosen) >= 4:
            break
    return chosen
