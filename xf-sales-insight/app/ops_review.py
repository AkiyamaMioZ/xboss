"""评审表回流。只提取题号、题名及推荐意见，不读作经营数据，也不交给模型。"""
import base64
from pathlib import Path

from . import learning, operations, ops_io

_TEMPLATE = Path(__file__).resolve().parent.parent / 'resources' / 'review-v5.xlsx'
_LIMIT = 3 * 1024**2
_SHEETS = {'问题清单': ('Q', '题号', '经营问题'), '专题联看': ('L', '编号', '联看问题')}
_STATES = {'优先': 'watch', '暂缓': 'mute', '保留': '', '待补充': '', '': ''}
_BOOK = {
    f'Q{i:02}': (q['id'], q['topic'], q['title'])
    for i, q in enumerate(operations.CATALOG.values(), 1)
}
_BOOK.update({
    f'L{i:02}': (f'{a}.{b}', '专题联看', title)
    for i, (a, b, title, _) in enumerate(operations._CONNECTIONS, 1)
})
_BY_ID = {k: dict(id=k, code=code, topic=topic, title=title) for code, (k, topic, title) in _BOOK.items()}


def template():
    return _TEMPLATE.read_bytes()


def _column(cells, index):
    return cells[index].strip() if index < len(cells) else ''


def _sheet(name, rows, choices):
    prefix, number, title = _SHEETS[name]
    keys = (number, title, '评审意见')
    columns = None
    seen = set()
    for line, cells in rows:
        if line > 200:
            raise ValueError(f'{name} 超出评审表范围，请使用本版模板')
        if columns is None:
            labels = [s.strip() for s in cells]
            if not all(k in labels for k in keys):
                continue
            if any(labels.count(k) != 1 for k in keys):
                raise ValueError(f'{name} 表头重复，请核对题号、题名和评审意见列')
            columns = [labels.index(k) for k in keys]
            continue
        code, question, vote = (_column(cells, i) for i in columns)
        if not (code or question or vote):
            continue
        if code in seen:
            raise ValueError(f'{name} 第 {line} 行题号重复，请检查排序和编号')
        if not code.startswith(prefix) or code not in _BOOK or _BOOK[code][2] != question:
            raise ValueError(f'{name} 第 {line} 行题号与问题不匹配，请对照本版模板核对')
        if vote not in _STATES:
            raise ValueError(f'{name} 第 {line} 行评审意见无效，请用下拉选项或留空')
        seen.add(code)
        choices[_BOOK[code][0]] = _STATES[vote]
    if not seen:
        raise ValueError(f'{name} 缺少题号、题名或评审意见列，请使用本版模板')


def read(file):
    if not isinstance(file, dict) or not str(file.get('name', '')).lower().endswith('.xlsx'):
        raise ValueError('请选择填写后的 XLSX 评审表')
    data = file.get('base64')
    if not isinstance(data, str) or not data or len(data) > _LIMIT * 4 // 3:
        raise ValueError('评审表不能为空，大小不超过 3 MB')
    try:
        book = base64.b64decode(data, validate=True)
    except ValueError as exc:
        raise ValueError('无法读取评审表，请重新选择文件') from exc
    choices, seen = {}, set()
    for name, rows, hidden, _ in ops_io._xlsx(book, {'expanded': 0}):
        if name not in _SHEETS:
            continue
        if hidden or name in seen:
            raise ValueError(f'请检查 {name} 是否隐藏或重复')
        _sheet(name, rows, choices)
        seen.add(name)
    if not choices:
        raise ValueError('找不到问题清单或专题联看，请使用本版评审模板')
    return choices


def _preferences(cx, uid):
    return {row['id']: row['state'] for row in cx.execute(
        'SELECT id,state FROM ops_focus WHERE uid=?', (uid,)) if row['id'] in _BY_ID}


def _row(item, before, after=''):
    return {**_BY_ID[item], 'from': before, 'state': after}


def _current(states):
    return [_row(k, states[k]) for k in _BY_ID if k in states]


def current(uid):
    with learning._db() as cx:
        return dict(current=_current(_preferences(cx, uid)))


def preview(uid, body):
    # Nothing is staged. Return only preset labels plus an optimistic before/after pair.
    choices = read(body.get('file'))
    with learning._db() as cx:
        before = _preferences(cx, uid)
    rows = [_row(k, before.get(k, ''), state) for k, state in choices.items() if state and state != before.get(k)]
    ignored = sum(not v for v in choices.values())
    return dict(changes=rows, current=_current(before), ignored=ignored, unchanged=len(choices) - ignored - len(rows))


def apply(uid, body):
    rows = body.get('changes')
    if not isinstance(rows, list) or not 1 <= len(rows) <= len(_BOOK):
        raise ValueError('请选择需要修改的评审意见')
    with learning._db(True) as cx:
        before, changed = _preferences(cx, uid), set()
        now = learning._now().isoformat()
        for row in rows:
            if not isinstance(row, dict):
                raise ValueError('评审变更格式无效')
            key, state = row.get('id'), row.get('state')
            if not isinstance(key, str) or key not in _BY_ID or key in changed or state not in ('', 'watch', 'mute'):
                raise ValueError('问题或推荐意见无效，请重新选择')
            if row.get('from') != before.get(key, ''):
                raise ValueError('个人推荐已变更，请重新查看当前偏好或重新预览评审表')
            if state == row['from']:
                raise ValueError('请选择需要修改的意见')
            if state:
                cx.execute('INSERT OR REPLACE INTO ops_focus VALUES (?,?,?,?)', (uid, key, state, now))
            else:
                cx.execute('DELETE FROM ops_focus WHERE uid=? AND id=?', (uid, key))
            changed.add(key)
        return dict(count=len(changed), current=_current(_preferences(cx, uid)))
