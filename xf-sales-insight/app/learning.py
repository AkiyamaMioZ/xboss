"""本机个人偏好、隔日推荐和分析反馈。由 server 在接受请求前调用 init。"""
from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
import json
import math
import os
import sqlite3
import time

from . import offline

_DEFAULT = Path(__file__).resolve().parents[1] / 'data' / 'learning.db'
_DB = _DEFAULT
_SHANGHAI = timezone(timedelta(hours=8))
_WEIGHTS = {'expose': 0, 'click': 1, 'open': 1, 'ask': 1.5, 'drill': 2,
            'keep': 2, 'go': 1, 'skip': -2, 'dwell': 1}
_SCHEMA = """
CREATE TABLE IF NOT EXISTS crm_versions (
 workspace TEXT PRIMARY KEY, revision INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_prospects (
 workspace TEXT, customer TEXT, name TEXT NOT NULL, office TEXT NOT NULL,
 PRIMARY KEY(workspace, customer)
);
CREATE TABLE IF NOT EXISTS crm_plans (
 workspace TEXT, customer TEXT, due TEXT NOT NULL, contact TEXT NOT NULL, purpose TEXT NOT NULL,
 PRIMARY KEY(workspace, customer)
);
CREATE TABLE IF NOT EXISTS crm_visits (
 id INTEGER PRIMARY KEY, workspace TEXT NOT NULL, customer TEXT NOT NULL, day TEXT NOT NULL,
 channel TEXT NOT NULL, contact TEXT NOT NULL, notes TEXT NOT NULL, followup TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crm_history ON crm_visits(workspace, day DESC, id DESC);
CREATE TABLE IF NOT EXISTS crm_deals (
 workspace TEXT NOT NULL, code TEXT NOT NULL, customer TEXT NOT NULL, partner TEXT NOT NULL,
 product TEXT NOT NULL, outcome TEXT NOT NULL, closed TEXT NOT NULL, contract TEXT NOT NULL,
 PRIMARY KEY(workspace,code)
);
CREATE UNIQUE INDEX IF NOT EXISTS crm_order ON crm_deals(workspace,contract) WHERE contract!='';
CREATE TABLE IF NOT EXISTS crm_links (
 visit INTEGER PRIMARY KEY REFERENCES crm_visits(id), emp_id TEXT NOT NULL, deal TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crm_deal_visits ON crm_links(deal);
CREATE TABLE IF NOT EXISTS crm_poc_accounts (
 workspace TEXT NOT NULL, customer TEXT NOT NULL, profile TEXT NOT NULL,
 PRIMARY KEY(workspace,customer)
);
CREATE TABLE IF NOT EXISTS crm_poc_terms (
 workspace TEXT NOT NULL, deal TEXT NOT NULL, terms TEXT NOT NULL,
 PRIMARY KEY(workspace,deal), FOREIGN KEY(workspace,deal) REFERENCES crm_deals(workspace,code)
);
CREATE TABLE IF NOT EXISTS crm_pocs (
 workspace TEXT NOT NULL, code TEXT NOT NULL, deal TEXT NOT NULL, record TEXT NOT NULL,
 PRIMARY KEY(workspace,code), FOREIGN KEY(workspace,deal) REFERENCES crm_poc_terms(workspace,deal)
);
CREATE TABLE IF NOT EXISTS crm_poc_changes (
 id INTEGER PRIMARY KEY, workspace TEXT NOT NULL, code TEXT NOT NULL,
 changed TEXT NOT NULL, previous TEXT NOT NULL, saved TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ops_forecasts (
 series TEXT NOT NULL, office TEXT NOT NULL, origin TEXT NOT NULL, revision TEXT NOT NULL,
 saved_at TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(series, office, origin)
);
CREATE TABLE IF NOT EXISTS behavior (
 ts INTEGER, day TEXT NOT NULL, uid TEXT NOT NULL, kind TEXT NOT NULL,
 item TEXT NOT NULL, dim TEXT NOT NULL, detail TEXT, weight REAL
);
CREATE INDEX IF NOT EXISTS behavior_window ON behavior(uid, day);
CREATE TABLE IF NOT EXISTS preferences (
 uid TEXT PRIMARY KEY, angle TEXT NOT NULL, note TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ops_meetings (
 uid TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(uid,id)
);
CREATE TABLE IF NOT EXISTS ops_focus (
 uid TEXT NOT NULL, id TEXT NOT NULL, state TEXT NOT NULL, updated TEXT NOT NULL,
 PRIMARY KEY(uid,id)
);
CREATE TABLE IF NOT EXISTS ops_alerts (
 uid TEXT NOT NULL, channel TEXT NOT NULL, office TEXT NOT NULL,
 rule TEXT NOT NULL, op TEXT NOT NULL, value TEXT NOT NULL, created TEXT NOT NULL,
 PRIMARY KEY(uid, channel, office, rule, op, value)
);
CREATE TABLE IF NOT EXISTS ops_actions (
 uid TEXT NOT NULL, revision TEXT NOT NULL, period TEXT NOT NULL, office TEXT NOT NULL, id TEXT NOT NULL,
 state TEXT NOT NULL, note TEXT NOT NULL, due TEXT NOT NULL, updated TEXT NOT NULL,
 PRIMARY KEY(uid,revision,period,office,id)
);
CREATE TABLE IF NOT EXISTS analyses (
 id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, uid TEXT NOT NULL,
 subject TEXT NOT NULL, question TEXT NOT NULL, facts TEXT NOT NULL, answers TEXT NOT NULL,
 context_key TEXT NOT NULL, dim TEXT NOT NULL,
 choice TEXT, choice_ts INTEGER, picked_angle TEXT, custom TEXT,
 status TEXT, check_note TEXT, reviewer TEXT, reviewed_at INTEGER,
 eligible INTEGER NOT NULL DEFAULT 0, batch INTEGER
);
CREATE INDEX IF NOT EXISTS history ON analyses(uid, choice_ts);
CREATE INDEX IF NOT EXISTS review_queue ON analyses(status, choice_ts);
CREATE INDEX IF NOT EXISTS unbatched ON analyses(eligible, batch);
CREATE UNIQUE INDEX IF NOT EXISTS independent ON analyses(uid,context_key) WHERE eligible = 1;
CREATE TABLE IF NOT EXISTS releases (
 id INTEGER PRIMARY KEY, base INTEGER NOT NULL, state TEXT NOT NULL,
 started INTEGER NOT NULL, finished INTEGER, model TEXT, report TEXT
);
"""


@contextmanager
def _db(write=False):
    cx = sqlite3.connect(_DB, timeout=10)
    cx.row_factory = sqlite3.Row
    try:
        with cx:
            cx.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
            yield cx
    finally:
        cx.close()


def init(path=None):
    """只在启动时初始化；关机打断的批次安全解锁，重新运行。"""
    global _DB
    _DB = Path(path or os.environ.get('XBOSS_LEARNING_DB') or _DEFAULT)
    _DB.parent.mkdir(parents=True, exist_ok=True)
    if not _DB.exists():
        _DB.touch(mode=0o600)
    with _db(True) as cx:
        cx.executescript(_SCHEMA)
        cx.execute('BEGIN IMMEDIATE')
        cx.execute("UPDATE analyses SET batch=NULL WHERE batch IN (SELECT id FROM releases WHERE state='running')")
        cx.execute("UPDATE releases SET state='interrupted',finished=? WHERE state='running'", (int(time.time()),))
    offline.kick(_DB)


def _user(uid):
    if not isinstance(uid, str) or not 0 < len(uid.strip()) <= 128:
        raise ValueError('无效的用户标识')
    return uid.strip()


def _text(value, limit=200):
    if value is None:
        return ''
    if not isinstance(value, str) or len(value) > limit:
        raise ValueError('文本格式或长度不符合要求')
    return value.strip()


def _json(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)


def _now():
    return datetime.now(_SHANGHAI)


def events(body):
    """服务端按北京时间记日，避免浏览器时钟漂移改变当日排序。"""
    uid = _user(body.get('uid'))
    now = _now()
    day = now.date().isoformat()
    items = body.get('items', [body])
    if not isinstance(items, list) or len(items) > 500:
        raise ValueError('单次最多记录 500 条事件')
    rows = []
    for event in items:
        if not isinstance(event, dict):
            raise ValueError('事件格式不符合要求')
        kind = event.get('kind') or event.get('action')
        if kind == 'exposure':
            kind = 'expose'
        if not isinstance(kind, str) or kind not in _WEIGHTS:
            continue
        item = str(event.get('item') or event.get('id') or '')[:160]
        dim = str(event.get('dim') or '')[:80]
        weight = _WEIGHTS[kind]
        if kind == 'dwell':
            ms = event.get('dwell_ms')
            if not isinstance(ms, (int, float)) or ms < 1000:
                continue
            weight = min(1.5, ms / 30000)
        rows.append((int(now.timestamp()), day, uid, kind, item, dim,
                     str(event.get('text') or '')[:300], weight))
    if rows:
        with _db(True) as cx:
            cx.executemany('INSERT INTO behavior VALUES(?,?,?,?,?,?,?,?)', rows)
    return {'ok': True, 'recorded': len(rows)}


def rank(uid, candidates):
    """问题和维度双层兴趣。当天不回灌，近期、长期窗口分别按 3、30 天半衰。"""
    today = _now().date()
    with _db() as cx:
        rows = cx.execute("""
          SELECT day,item,dim,SUM(kind='expose') AS views,SUM(weight) AS intent
          FROM behavior WHERE uid=? AND day>=? AND day<? GROUP BY day,item,dim
        """, (_user(uid), (today - timedelta(days=120)).isoformat(), today.isoformat())).fetchall()
    signals = defaultdict(lambda: [0., 0.])
    for row in rows:
        days = (today - datetime.fromisoformat(row['day']).date()).days - 1
        decay = .7 * 2**(-days / 3) + .3 * 2**(-days / 30)
        for axis in ('item', 'dim'):
            if row[axis]:
                pair = signals[axis, row[axis]]
                pair[0] += row['views'] * decay
                pair[1] += row['intent'] * decay

    def interest(axis, key):
        views, intent = signals[axis, key]
        # 有曝光、无回应就略降权。平滑先验与 tanh 避免单次大量点击挤占整屏。
        return math.tanh((intent - .25 * views) / (4 + views))

    ordered = []
    for candidate in candidates:
        item = str(candidate.get('id') or candidate.get('qid') or '')
        dim = candidate.get('dim') or ''
        direct, topic = interest('item', item), interest('dim', dim)
        gain = .9 * direct + .65 * topic
        base = float(candidate.get('score', 0))
        score = (base + .08) * math.exp(max(-.9, min(1.1, gain)))
        why = candidate.get('why') or ''
        if gain > .08:
            reason = '近期关注过这个问题' if direct >= topic else '近期常看同一维度'
            why = ' · '.join(filter(None, (reason, why)))
        ordered.append(dict(candidate, rank_score=round(score, 8), why=why))
    return sorted(ordered, key=lambda q: -q['rank_score'])


def _active(cx):
    return cx.execute("SELECT * FROM releases WHERE state='released' ORDER BY id DESC LIMIT 1").fetchone()


def preference(uid, subject=None):
    """显式设置优先，其次是个人近期选择，未形成个人偏好时使用已发布的排序器。"""
    uid = _user(uid)
    dim = str((subject or {}).get('dim') or '')
    with _db() as cx:
        active = _active(cx)
        pref = cx.execute('SELECT * FROM preferences WHERE uid=?', (uid,)).fetchone()
        history = cx.execute("""
          SELECT picked_angle,choice_ts,dim FROM analyses
          WHERE uid=? AND picked_angle IS NOT NULL ORDER BY choice_ts DESC,id DESC LIMIT 200
        """, (uid,)).fetchall()
    out = {'version': active['id'] if active else 0, 'angle': '', 'note': '', 'source': 'default'}
    if pref:
        out['note'] = pref['note']
        if pref['angle']:
            return dict(out, angle=pref['angle'], source='explicit')
    now = time.time()
    if history:
        votes = defaultdict(float)
        for r in history:
            match = 1.8 if dim and dim == r['dim'] else 1
            votes[r['picked_angle']] += match * .5**((now - r['choice_ts']) / (60 * 86400))
        return dict(out, angle=max(votes, key=votes.get), source='history')
    if active:
        weights = json.loads(active['model'])
        preferred = offline.preferred(weights, dim)
        if preferred:
            out.update(angle=preferred, source='model')
    return out


def set_preference(uid, angle, note=''):
    uid = _user(uid)
    if angle not in ('', 'growth', 'risk'):
        raise ValueError('请选择增长、风险或自动')
    with _db(True) as cx:
        cx.execute('INSERT OR REPLACE INTO preferences VALUES(?,?,?)', (uid, angle, _text(note, 2000)))
    return preference(uid)


def store(uid, subject, question, facts, answers):
    """A/B 回答及同一时点的事实快照只由后台写入，不信任反馈里重传的版本。"""
    uid = _user(uid)
    if len(answers) != 2 or {a.get('angle') for a in answers} != {'growth', 'risk'}:
        raise ValueError('两份解读应分别标明增长和风险角度')
    question = _text(question, 1000) or str(subject.get('title') or '')
    context = [question, [(f.get('label'), f.get('value'), f.get('text')) for f in facts],
               {k: subject.get(k) for k in ('filters','dim','value','period','compare','group')}]
    key = sha256(_json(context).encode()).hexdigest()
    with _db(True) as cx:
        cur = cx.execute("""
            INSERT INTO analyses(ts,uid,subject,question,facts,answers,context_key,dim)
            VALUES(?,?,?,?,?,?,?,?)
        """, (int(time.time()), uid, _json(subject), question, _json(facts),
              _json(answers), key, str(subject.get('dim') or '')))
        return str(cur.lastrowid)


def _get(cx, aid, uid=None):
    if not isinstance(aid, (str, int)):
        raise ValueError('缺少分析编号')
    row = cx.execute('SELECT * FROM analyses WHERE id=?', (str(aid),)).fetchone()
    if not row or (uid is not None and row['uid'] != _user(uid)):
        raise ValueError('未找到这次分析')
    return row


def lookup(uid, id):
    with _db() as cx:
        row = _get(cx, id, _user(uid))
    return {'subject': json.loads(row['subject']), 'question': row['question'],
            'facts': json.loads(row['facts']), 'answers': json.loads(row['answers'])}


def _eligible(cx, row, choice, text):
    """同一用户对同一问题、同一份数据重开分析，只投一票。"""
    if choice == 'none':
        return False, '只记录反馈，不推断两版优先级'
    prior = cx.execute('SELECT 1 FROM analyses WHERE uid=? AND context_key=? AND eligible=1',
                       (row['uid'], row['context_key'])).fetchone()
    if prior:
        return False, '这份数据的相同问题已有反馈，不重复计入训练'
    return offline.check(json.loads(row['facts']), json.loads(row['answers']), text)


def choose(body):
    uid = _user(body.get('uid'))
    choice = body.get('choice')
    custom = _text(body.get('custom'), 2000)
    if custom and choice == 'none':
        choice = 'c'
    if choice not in ('a', 'b', 'none', 'c') or bool(custom) != (choice == 'c'):
        raise ValueError('请选择 A、B、都不喜欢，或填写完整的 C 版')
    if custom and len(custom) < 6:
        raise ValueError('请补充完整的判断，至少 6 个字')
    with _db(True) as cx:
        row = _get(cx, body.get('id'), uid)
        if row['choice']:
            raise ValueError('这次分析已记录反馈，请勿重复提交')
        angle = None
        if choice in ('a', 'b'):
            angle = json.loads(row['answers'])[0 if choice == 'a' else 1]['angle']
        valid, note = _eligible(cx, row, choice, custom)
        accepted = bool(valid and angle)
        cx.execute("""
           UPDATE analyses SET choice=?,choice_ts=?,picked_angle=?,custom=?,status=?,
             check_note=?,eligible=? WHERE id=?
        """, (choice, int(time.time()), angle, custom or None, 'pending' if custom else None,
              note, int(accepted), row['id']))
    if accepted:
        offline.kick(_DB)
    return {'ok': True, 'eligible': accepted, 'note': note,
            'custom': {'note': note, 'status': 'pending'} if custom else None}


def review(status):
    if status not in ('pending', 'verified', 'rejected'):
        raise ValueError('未知的核验状态')
    with _db() as cx:
        rows = cx.execute('SELECT * FROM analyses WHERE status=? ORDER BY choice_ts DESC,id DESC', (status,)).fetchall()
    return {'items': [
        {'id': r['id'], 'ts': r['choice_ts'], 'uid': r['uid'], 'subject': json.loads(r['subject']),
         'question': r['question'], 'text': r['custom'], 'check_note': r['check_note'],
         'facts': json.loads(r['facts']), 'answers': json.loads(r['answers']), 'eligible': bool(r['eligible'])}
        for r in rows]}


def verify(body):
    status = body.get('status')
    if status not in ('verified', 'rejected'):
        raise ValueError('请选择通过或驳回')
    reviewer = _user(body.get('uid') or body.get('reviewer'))
    with _db(True) as cx:
        row = _get(cx, body.get('id'))
        if row['status'] != 'pending':
            raise ValueError('这条反馈不在待核验队列')
        valid, note = _eligible(cx, row, 'c', row['custom'])
        accepted = valid and status == 'verified'
        cx.execute("""
          UPDATE analyses SET status=?,reviewer=?,reviewed_at=?,eligible=?,check_note=? WHERE id=?
        """, (status, reviewer, int(time.time()), int(accepted), note, row['id']))
    if accepted:
        offline.kick(_DB)
    return {'ok': True, 'eligible': accepted, 'note': note}


def stats():
    with _db() as cx:
        active = _active(cx)
        counts = cx.execute("""
          SELECT COUNT(choice) total, SUM(status='pending') pending, SUM(eligible) valid,
                 SUM(eligible*(1+(choice='c'))) pairs, SUM(eligible AND batch IS NULL) ready,
                 SUM(choice='none') neither FROM analyses
        """).fetchone()
        history = cx.execute('SELECT * FROM releases ORDER BY id DESC LIMIT 8').fetchall()
    return {**{k: counts[k] or 0 for k in counts.keys()}, 'threshold': offline.THRESHOLD,
            'version': active['id'] if active else 0, 'base': active['base'] if active else 0,
            'runs': [{'id': r['id'], 'state': r['state'], 'base': r['base'],
                      'report': json.loads(r['report'] or '{}')} for r in history]}


def rollback(body):
    _user(body.get('uid'))
    with _db(True) as cx:
        current = _active(cx)
        if not current or str(body.get('version')) != str(current['id']):
            raise ValueError('线上版本已变化，请刷新后重试')
        if cx.execute("SELECT 1 FROM releases WHERE state='running'").fetchone():
            raise ValueError('请等待本轮离线评测完成')
        cx.execute("UPDATE releases SET state='rolled_back' WHERE id=?", (current['id'],))
    return stats()
