"""在本地训练解读排序器，不微调生成文本的大语言模型。

同问题下一对解读的对数概率比只取决于两者的 logit 差。以已发布排序器为
参考策略，用 DPO 的对数 sigmoid 目标更新稀疏线性权重，离线评测后再切版本。
"""
from collections import defaultdict
from decimal import Decimal
from hashlib import sha256
import json
import logging
import math
import re
import sqlite3
import threading
import time

THRESHOLD = 200
_CITE = re.compile(r'\[(F\d+)\]')
_NUMBER = re.compile(r'([+\-−]?\d+(?:,\d{3})*(?:\.\d+)?)\s*(个百分点|亿元?|万元?|元|[%％]|笔|家|个|人)?')
_SCALE = {'亿': 10**8, '亿元': 10**8, '万': 10**4, '万元': 10**4, '元': 1}


def _numbers(text):
    """使用原显示精度。单位可换算，负号、百分比和百分点不可混淆。"""
    for match in _NUMBER.finditer(text):
        n = Decimal(match[1].replace('−', '-').replace(',', ''))
        unit = match[2] or ''
        if unit in _SCALE:
            yield n * _SCALE[unit], '元'
        elif unit == '％':
            yield n, '%'
        else:
            yield n, unit


def _metric(label, unit):
    """只识别紧挨数值、语义明确的限定词。自由表述和间接推断留给人工核验。"""
    phrase = re.sub(r'[\s：:]+', '', label)
    phrase = re.sub(r'(?:为|是|达到|达|约|共计|合计|了|有|人民币)+$', '', phrase)
    if unit == '%':
        if re.search(r'占比|份额', phrase):
            return 'share' if phrase.endswith(('占比', '份额')) else ''
        if re.search(r'(?:变化率|变动率|增幅|降幅|增长率|增长|下降|下滑|减少|环比|同比)$', phrase):
            return 'rate'
    elif unit == '元':
        if re.search(r'(?:变动额|变化额|增长额|降幅|增量|变动|增加|减少|下降|下滑|增长)$', phrase):
            return 'delta'
        period = re.search(
            r'(本期|当期|本月|当月|上期|上月|对比期|上年同期|去年同期)'
            r'(?:的)?(?:报告|销售|合同)?(?:金额|收入|销售额|总额)?$', phrase)
        if period:
            return 'current' if period[1] in ('本期', '当期', '本月', '当月') else 'previous'
    return ''


def _invalid(text, labels, displayed):
    if any(tag not in labels for tag in _CITE.findall(text)):
        return '引用编号不存在'
    scopes = {kind for label in labels.values() for kind in ('同比', '环比') if kind in label}
    used = set(re.findall('同比|环比', text))
    if scopes and not used.issubset(scopes):
        return '同比、环比口径与原始事实不一致'
    # 以空格替换编号便于后续按原文位置检查数字后的引用。
    clean = _CITE.sub(lambda m: ' ' * len(m[0]), text)
    last_end = 0
    for match in _NUMBER.finditer(clean):
        value, unit = next(_numbers(match[0]))
        end = match.start() + len(match[0].rstrip())
        # 一句可有多项事实，上一项的数值及其涨跌方向不得串到本项。
        prefix = re.split(r'[，。！？;；,\n]', clean[last_end:match.start()])[-1].strip()
        last_end = end
        if not unit:
            # 金额、百分比按单位核对，型号、月份和合同标识单独识别。
            if any(match[1] in label for label in labels.values()):
                continue
            if clean[end:].lstrip().startswith(('年', '月', '日')):
                continue
        if re.search('(?:增长|增加|上升|提升|提高)(?:了|为|达)?$', prefix) and value < 0:
            return '增长方向与负数不一致'
        if re.search('(?:下降|减少|下滑|回落|降幅|降低)(?:了|为|达)?$', prefix):
            value = -abs(value)
        matching = {key for key, values in displayed.items() if (value, unit) in values}
        if not matching:
            return '找不到与「' + match[0].strip() + '」一致的事实'
        citation = _CITE.match(text[end:].lstrip())
        if citation and citation[1] not in matching:
            return '引用编号与数字不一致'
        requested = _metric(prefix, unit)
        if requested:
            # 不同指标可能恰好显示相同金额。明确引用时只检查对应事实。
            keys = [citation[1]] if citation else matching
            kinds = {_metric(labels[k], unit) for k in keys}
            if '' not in kinds and requested not in kinds:
                return '指标或期间与原始事实不一致'
    return ''


def check(facts, answers, custom):
    """筛查数值、单位、涨跌、口径、引文；业务判断的相关性仍须人工核验。"""
    if not facts or not all(f.get('id') and f.get('text') for f in facts):
        return False, '缺少可核验的事实'
    labels = {f['id']: str(f.get('label', '')) for f in facts}
    displayed = {f['id']: set(_numbers(str(f['text']))) for f in facts}
    if not any(displayed.values()) or len(labels) != len(facts):
        return False, '事实缺少可核验的数值或编号重复'
    for answer in answers:
        if not answer.get('text') or answer.get('unverified'):
            return False, '原解读存在未核实的内容'
        for field in ('title', 'text'):
            error = _invalid(answer.get(field, ''), labels, displayed)
            if error:
                return False, '原解读' + error
    if custom:
        if len(set(re.findall(r'[\w\u4e00-\u9fff]', custom))) < 4:
            return False, '请提供完整观点'
        if any(a['text'].strip() == custom for a in answers):
            return False, '自填内容与原解读完全相同'
        error = _invalid(custom, labels, displayed)
        if error:
            return False, error
        if not _NUMBER.search(_CITE.sub('', custom)):
            return True, '未发现可比数字，请人工核实观点与口径'
    return True, '数字与当时的事实一致，仍需确认解读口径' if custom else '数字与当时的事实一致'


def _features(answer, dim):
    angle = answer.get('angle')
    if angle == 'custom':
        text = answer['text']
        positive = len(re.findall('增长|提升|增量|拉动|机会|扩大|回升', text))
        negative = len(re.findall('风险|下滑|流失|回落|下降|拖累|减少|隐患', text))
        signal = (positive - negative) / (positive + negative + 1)
    else:
        signal = 1 if angle == 'growth' else -1
    values = {'angle': signal, 'custom': float(angle == 'custom')}
    if dim:
        values['dim:' + dim] = signal
    return values


def preferred(model, dim):
    score = model.get('angle', 0) + model.get('dim:' + dim, 0)
    return 'growth' if score > 0 else 'risk' if score < 0 else ''


def default_angle(question):
    """未形成个人偏好且排序器不区分两个角度时，评测和线上使用同一规则。"""
    return 'risk' if re.search('风险|下[滑降]|减少|拖累|回落|降幅', question) else 'growth'


def _pairs(row):
    """在一个已锁定的快照内配对。C 的两个偏好对各占半票。"""
    a, b = json.loads(row['answers'])
    dim = row['dim']
    if row['choice'] == 'c':
        own = {'angle': 'custom', 'text': row['custom']}
        samples = [(own, a, .5), (own, b, .5)]
    else:
        samples = [(a, b, 1)] if row['choice'] == 'a' else [(b, a, 1)]
    for win, lose, weight in samples:
        left, right = _features(win, dim), _features(lose, dim)
        yield ({key: left[key] - right[key] for key in left}, weight)


def _dot(model, diff):
    return sum(model.get(k, 0) * v for k, v in diff.items())


def _fit(reference, pairs):
    # 梯度为 beta * sigmoid(-beta * (delta_model - delta_reference)) * (x+ - x-)。
    beta = .5
    model = reference.copy()
    total = sum(w for _, w in pairs)
    for _ in range(40):
        gradient = defaultdict(float)
        for diff, weight in pairs:
            margin = beta * (_dot(model, diff) - _dot(reference, diff))
            step = weight * beta / (1 + math.exp(margin))
            for key, feature in diff.items():
                gradient[key] += step * feature
        for key, g in gradient.items():
            model[key] = max(-6., min(6., model.get(key, 0) + .25 * g / total))
    return model


def _accuracy(model, pairs):
    points = 0.
    for diff, weight, question in pairs:
        d = _dot(model, diff)
        # 自填答案无线上默认位置。仅 A/B 平局时按线上实际的默认顺序记分。
        if d == 0 and not diff['custom']:
            d = diff['angle'] * (1 if default_angle(question) == 'growth' else -1)
        points += weight * (1 if d > 0 else .5 if d == 0 else 0)
    return round(points / sum(w for _, w, _ in pairs), 4) if pairs else 0.


def evaluate(rows, reference):
    # 将整个问题分配到训练集或留出集，同一问题的两个 C 对不能跨集合。
    questions = {r['question'].strip() for r in rows}
    ordered = sorted(questions, key=lambda x: sha256(x.encode()).digest())
    # 至少两道独立评测题，同时保留至少一道训练题。样本不足时维持原版。
    holdout = min(max(0, len(ordered) - 1), max(2, round(len(ordered) / 5)))
    withheld = set(ordered[:holdout])
    train, test, ab = [], [], []
    passed = 0
    for row in rows:
        ok, _ = check(json.loads(row['facts']), json.loads(row['answers']), row['custom'])
        if not ok:
            continue
        passed += 1
        pairs = list(_pairs(row))
        if row['question'].strip() in withheld:
            scored = [(diff, weight, row['question']) for diff, weight in pairs]
            test.extend(scored)
            if row['choice'] in ('a', 'b'):
                ab.extend(scored)
        else:
            train.extend(pairs)
    report = dict(count=len(rows), checked=passed, train_pairs=len(train), test_pairs=len(test),
                  held_questions=len(withheld), ab_count=len(ab))
    if passed < len(rows) or not train or not test:
        report['reason'] = '数字未全部通过复核或独立问题不足'
        return None, report
    candidate = _fit(reference, train)
    before, after = _accuracy(reference, test), _accuracy(candidate, test)
    ab_before, ab_after = _accuracy(reference, ab), _accuracy(candidate, ab)
    report.update(baseline=before, candidate=after, ab_baseline=ab_before, ab_candidate=ab_after)
    # 自填风格无法直接在两个线上角度间排序，必须另外通过独立 A/B 留出集。
    if len(ab) < 10 or len(withheld) < 2:
        report['reason'] = '留出集的独立问题或 A/B 反馈不足'
    elif after >= .6 and after >= before + .05 and ab_after >= .6 and ab_after >= ab_before + .05:
        report['reason'] = '整体和 A/B 留出集均通过'
        return candidate, report
    else:
        report['reason'] = '留出集没有达到发布标准'
    return None, report


def _claim(cx):
    """在调用方写事务内锁定至多一批。"""
    if cx.execute("SELECT 1 FROM releases WHERE state='running'").fetchone():
        return None
    available = cx.execute('SELECT count(*) FROM analyses WHERE eligible=1 AND batch IS NULL').fetchone()[0]
    if available < THRESHOLD:
        return None
    base = cx.execute("SELECT id FROM releases WHERE state='released' ORDER BY id DESC LIMIT 1").fetchone()
    rid = cx.execute("INSERT INTO releases(base,state,started) VALUES(?,'running',?)",
                     (base[0] if base else 0, int(time.time()))).lastrowid
    cx.execute("""
      UPDATE analyses SET batch=? WHERE id IN (
        SELECT id FROM analyses WHERE eligible=1 AND batch IS NULL ORDER BY choice_ts,id LIMIT ?
      )
    """, (rid, THRESHOLD))
    return rid


def _worker(path, rid):
    """不在训练时持有 SQLite 写锁。新反馈只能进入下一批次。"""
    while rid:
        cx = sqlite3.connect(path, timeout=10)
        cx.row_factory = sqlite3.Row
        try:
            rows = cx.execute('SELECT * FROM analyses WHERE batch=? ORDER BY id', (rid,)).fetchall()
            base = cx.execute('SELECT model FROM releases WHERE id=(SELECT base FROM releases WHERE id=?)',
                              (rid,)).fetchone()
            try:
                model, report = evaluate(rows, json.loads(base['model']) if base else {})
                state = 'released' if model else 'rejected'
            except Exception:
                logging.exception('离线排序器评测失败')
                model, report, state = None, {'reason': '训练任务失败，保留原版'}, 'failed'
            with cx:
                cx.execute('BEGIN IMMEDIATE')
                cx.execute("""
                  UPDATE releases SET state=?,model=?,report=?,finished=? WHERE id=? AND state='running'
                """, (state, json.dumps(model), json.dumps(report, ensure_ascii=False), int(time.time()), rid))
                rid = _claim(cx)
        finally:
            cx.close()


def kick(path):
    cx = sqlite3.connect(path, timeout=10)
    try:
        with cx:
            cx.execute('BEGIN IMMEDIATE')
            rid = _claim(cx)
    finally:
        cx.close()
    if rid:
        threading.Thread(target=_worker, args=(path, rid), name='xboss-offline', daemon=True).start()
