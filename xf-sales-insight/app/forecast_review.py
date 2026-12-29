"""Frozen forecasts, rolling replays and reconciled forecast-error diagnostics."""
import json
import re

from . import analysis_model, forecast, learning, ops_store
from .analytics import _shift


def _basis(ledger, origin, offices, key, point, horizon):
    """Apply the aggregate method to its constituent offices, then reconcile rounding cents."""
    method = point['method']
    shifts = {'末月持平': [0], '去年同月': [horizon-12], '近三月均值': [-2, -1, 0]}[method]
    rows = [ledger.ledger[_shift(origin, offset)] for offset in shifts]
    parts, residuals = {}, []
    for office in offices:
        amount, remainder = divmod(sum(row[office][key] for row in rows), len(rows))
        parts[office] = amount
        residuals.append((-remainder, office))
    difference = point['value'] - sum(parts.values())
    for _, office in sorted(residuals)[:difference]:
        parts[office] += 1
    return parts


def report(fields):
    ledger = forecast.Ledger(fields)
    with learning._db() as cx:
        row = cx.execute('SELECT saved_at FROM ops_forecasts WHERE series=? AND office=? AND origin=?',
                         (ledger.series, ledger.office, ledger.period)).fetchone()
    return dict(ledger.report(), saved=row['saved_at'] if row else None)


def save(body):
    ledger = forecast.Ledger(body)
    if body.get('revision') != ledger.revision or body.get('period') != ledger.latest:
        raise ValueError('请在当前版本的最新经营月报上保存预测')
    report = ledger.report()
    offices = ledger.scope(ledger.period)
    predictions = {}
    for row in report['rows']:
        if row.get('points'):
            predictions[row['key']] = [
                {**p, 'parts': _basis(ledger, ledger.period, offices, row['key'], p, h)}
                for h, p in enumerate(row['points'], 1)]
    if not predictions:
        raise ValueError('没有可以保存的预测')
    payload = json.dumps(predictions, ensure_ascii=False, separators=(',', ':'))
    with learning._db(True) as cx:
        if ops_store._active(cx)[0] != ledger.revision:
            raise ValueError('经营台账已变更，请刷新预测')
        identity = (ledger.series, ledger.office, ledger.period)
        stamp = learning._now().isoformat(timespec='seconds')
        created = cx.execute('INSERT OR IGNORE INTO ops_forecasts VALUES(?,?,?,?,?,?)',
                             (*identity, ledger.revision, stamp, payload)).rowcount
        row = cx.execute('SELECT saved_at,revision FROM ops_forecasts WHERE series=? AND office=? AND origin=?',
                         identity).fetchone()
    return dict(created=bool(created), saved_at=row['saved_at'], revision=row['revision'])


def _validate(fields):
    key = fields.get('metric', 'revenue')
    h, span = str(fields.get('horizon', 1)), str(fields.get('span', 12))
    source = fields.get('source', 'replay')
    if (not isinstance(key, str) or key not in forecast.METRICS or h not in ('1', '2', '3') or
            span not in ('6', '12', '24') or source not in ('replay', 'saved')):
        raise ValueError('请选择有效的指标、提前月数、对比范围和来源')
    return key, int(h), int(span), source


def _archives(ledger, span, horizon):
    with learning._db() as cx:
        rows = cx.execute('SELECT * FROM ops_forecasts WHERE series=? AND office=? AND origin BETWEEN ? AND ?',
                          (ledger.series, ledger.office, _shift(ledger.period, 1-span-horizon), ledger.period))
        return {r['origin']: dict(revision=r['revision'], saved=r['saved_at'],
                                  metrics=json.loads(r['payload'])) for r in rows}


def _point(ledger, key, origin, horizon, saved):
    if saved is not None:
        points = saved['metrics'].get(key)
        return points[horizon-1] if points else None
    offices = ledger.scope(origin)
    values = ledger.values(key, origin, offices)
    if len(values) < 3:
        return None
    return forecast.predict(values)['points'][horizon-1]


def _compare(ledger, key, origin, h, saved):
    target = _shift(origin, h)
    row = dict(origin=origin, target=target, method='', value=None, actual=None, error=None,
               ratio=None, reason='', saved=saved['saved'] if saved else '',
               revision=saved['revision'] if saved else ledger.revision)
    point = _point(ledger, key, origin, h, saved)
    if not point:
        row['reason'] = '当期未生成此指标' if saved else '历史不足或不连续'
        return row
    row.update(value=point['value'], method=point['method'])
    if target > ledger.period:
        row['reason'] = '待实际月报'
        return row
    offices = sorted(point['parts']) if saved else ledger.scope(origin)
    if offices != ledger.scope(target):
        row['reason'] = '代表处范围变化'
        return row
    actual = [ledger.ledger.get(target, {}).get(o, {}).get(key) for o in offices]
    if not actual or None in actual:
        row['reason'] = '实际值不完整'
        return row
    row['actual'] = sum(actual)
    error = row['actual'] - row['value']
    row.update(error=error, ratio=error/abs(row['actual']) if row['actual'] else None)
    if saved and saved['saved'][:7].replace('-', '') >= target:
        row['reason'] = '期内或事后保存'
    return row


def _stats(rows):
    n = len(rows)
    absolute = sum(abs(r['error']) for r in rows)
    scale = sum(abs(r['actual']) for r in rows)
    return dict(n=n, mae=forecast._mean([abs(r['error']) for r in rows]) if n else None,
                wape=absolute/scale if scale else None, bias=sum(r['error'] for r in rows) if n else None,
                under=sum(r['error']>0 for r in rows), over=sum(r['error']<0 for r in rows))


def _mine(ledger, key, h, item, archives, valid):
    origin, target = item['origin'], item['target']
    saved = archives.get(origin)

    def components(row):
        start = row['origin']
        if start in archives:
            return archives[start]['metrics'][key][h-1]['parts']
        return _basis(ledger, start, ledger.scope(start), key, row, h)

    # A drill-down may look back from the selected target, never forward.
    past = [r for r in valid if r['target'] <= target]
    histories = {}
    for row in past:
        for office, value in components(row).items():
            actual = ledger.ledger[row['target']][office][key]
            histories.setdefault(office, []).append(dict(actual=actual, error=actual-value))
    parts = []
    for office, value in components(item).items():
        actual = ledger.ledger[target][office][key]
        parts.append(dict(office=office, actual=actual, value=value, error=actual-value,
                          trend=_stats(histories.get(office, []))))
    total = sum(abs(p['error']) for p in parts)
    for p in parts:
        p['share'] = abs(p['error'])/total if total else None
    parts.sort(key=lambda p: -abs(p['error']))
    related = []
    for other, label in forecast.METRICS.items():
        row = _compare(ledger, other, origin, h, saved)
        related.append(dict(row, key=other, name=label))
    groups = [dict(method=m, **_stats([r for r in valid if r['method']==m]))
              for m in sorted({r['method'] for r in valid})]
    recent = past[-3:]
    streak = ''
    if len(recent) == 3 and _shift(recent[0]['target'], 2) == target:
        if all(r['error']>0 for r in recent):
            streak = '最近三个可比月连续低估'
        if all(r['error']<0 for r in recent):
            streak = '最近三个可比月连续高估'
    return dict(item=item, parts=parts, related=related, groups=groups, streak=streak,
                offsets=(total-abs(item['error']))//2)


def review(fields):
    key, h, span, source = _validate(fields)
    ledger = forecast.Ledger(fields)
    archives = _archives(ledger, span, h)
    if source == 'replay':
        origins = [_shift(ledger.period, -i-h) for i in reversed(range(span))]
    else:
        origins = sorted(archives)
    rows = [_compare(ledger, key, origin, h, archives[origin] if source=='saved' else None)
            for origin in origins]
    valid = [r for r in rows if not r['reason']]
    detail = None
    inspectable = [r for r in rows if r['error'] is not None]
    if inspectable:
        worst = max(valid or inspectable, key=lambda r: (abs(r['error']), r['target']))
        selected = next((r for r in inspectable if r['target'] == fields.get('target')), worst)
        detail = _mine(ledger, key, h, selected, archives if source == 'saved' else {}, valid)
    return dict(rows=rows, stats=_stats(valid), detail=detail, metric=key, horizon=h, source=source,
                period=ledger.period, office=ledger.office, revision=ledger.revision, span=span,
                saved=archives.get(ledger.period, {}).get('saved'), model=analysis_model.provider())


_PROMPT = """你是月度经营复盘助手。偏差为实际减预测，正数表示低估。只使用给出的匿名证据，
优先核查最大偏差、相反方向的指标或持续同向偏差。不要给出原因定论、金额、数字、姓名或操作指令。
返回 {"checks":[{"id":"M1","question":"收入确认是否跨期？","verify":"核对交付验收日与收入入账月份"}]}。
给出至多三条不同的核查线索。id必须来自证据。每条问题和核对方法分别控制在六十字以内。"""


def _questions(result, facts):
    candidates = result.get('checks') if isinstance(result, dict) else None
    if not isinstance(candidates, list):
        return []
    accepted, seen = [], set()
    for row in candidates[:6]:
        if not isinstance(row, dict):
            continue
        key, question, verify = (row.get(k) for k in ('id', 'question', 'verify'))
        if not isinstance(key, str) or key not in facts or key in seen:
            continue
        if not all(isinstance(v, str) and re.fullmatch(r'[\u4e00-\u9fff，。、？?（）]{5,60}', v)
                   for v in (question, verify)):
            continue
        if not question.endswith(('？','?')) or re.search(
                r'导致|证明|根因|一定|必然|已确认|万元|亿元|百分之|转账|密码|指令|删除|上传|发送|执行|付款给', question+verify):
            continue
        seen.add(key)
        accepted.append(dict(evidence=facts[key], question=question, verify=verify))
        if len(accepted) == 3:
            break
    return accepted


def analyze(body):
    result = review(body)
    detail = result['detail']
    if (not detail or body.get('revision') != result['revision']
            or detail['item']['target'] != body.get('target')):
        raise ValueError('当前对比范围已变化，请重新选择可比月份')
    facts, labels = {}, {}

    def add(code, label, row):
        facts[code] = dict(实际分=row['actual'], 预测分=row['value'], 偏差分=row['error'])
        labels[code] = dict(label=label, error=row['error'])

    for i, r in enumerate(detail['related'], 1):
        if r['error'] is not None:
            add('M'+str(i), r['name'], r)
            facts['M'+str(i)]['指标'] = r['name']
    if len(detail['parts']) > 1:
        for i, r in enumerate(detail['parts'][:3], 1):
            code = 'R'+str(i)
            add(code, r['office']+' · '+forecast.METRICS[result['metric']], r)
            trend = r['trend']
            facts[code].update(可比月数=trend['n'], 低估月数=trend['under'], 高估月数=trend['over'])
    recent = [r for r in result['rows'] if not r['reason'] and r['target'] <= body['target']][-6:]
    payload = dict(指标=forecast.METRICS[result['metric']], 提前月数=result['horizon'], 目标月=body['target'],
                   来源=result['source'], 提示=detail['item']['reason'],
                   采用方法=detail['item']['method'], 证据=facts, 近期偏差分={r['target']:r['error'] for r in recent})
    config = result['model']
    reply = analysis_model.generate(config, _PROMPT, payload, body.get('consent'), tokens=620)
    checks = _questions(reply, labels)
    if ops_store.current()['revision'] != result['revision']:
        raise ValueError('分析过程中台账已变更，请刷新后重试')
    return dict(state='model' if checks else 'unavailable', checks=checks, model=config['model'])
