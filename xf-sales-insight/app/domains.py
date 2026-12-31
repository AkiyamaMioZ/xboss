"""Shared boundaries for specialist sources. Only aggregate, dated findings reach the home feed."""
from importlib import import_module
import math
import re
from urllib.parse import urlencode, urlsplit

from . import learning

NAMES = {'hr': '人力资源', 'partner': '伙伴经营'}
MODULES = ['operations', 'sales', *NAMES]
PAGES = {
    'hr': {
        'hr-efficiency.html': ('人均效益', '岗位人效', '岗位效率', '人均产出', '人力资源', '人力经营', '人力', 'HR', 'HR看板', '人力看板'),
        'hr-efficiency.html?sheet=plan': ('业务线收入进度', '组织规划', '编制预算'),
        'hr-efficiency.html?sheet=people': ('组织关系', '人员名单', '花名册'),
        'hr-efficiency.html?sheet=roster&tier=none': ('盘点评价缺口', '人才盘点'),
        'hr-efficiency.html?sheet=module': ('部门人数', '人才结构', '员工结构', '人员结构'),
        'hr-data.html': ('人效录入', '人效数据录入', '人力数据维护', '数据维护', 'HR数据维护'),
        'insights.html?mode=hr': ('人效分析', '人力问题', '人力分析', 'HR分析', '人力发现', '人力问题分析', 'HR问题'),
        'sources.html#hr': ('导入人力', '接入人力', '人员台账', '人力数据接入', 'HR数据接入'),
    },
    'partner': {
        'pt-cockpit.html': ('伙伴信息', '伙伴经营', '伙伴看板', '伙伴'),
        'pt-cockpit.html?view=owners': ('负责人对应', '伙伴负责人'),
        'pt-cockpit.html?sheet=relation': ('伙伴关系', '关系与动作', '伙伴动作'),
        'pt-cockpit.html?sheet=people': ('关键人物', '伙伴联系人'),
        'pt-cockpit.html?sheet=business': ('伙伴签约', '伙伴经营数据'),
        'pt-cockpit.html?sheet=business&tab=resources': ('伙伴投入', '资源投入'),
        'pt-cockpit.html?sheet=watch': ('名单命中', '黑黄名单', '伙伴提醒'),
        'pt-cockpit.html?sheet=map': ('伙伴机会点', '项目渠道'),
        'insights.html?mode=partner': ('伙伴问题', '伙伴发现', '伙伴分析', '伙伴问题分析'),
        'sources.html#partner': ('导入伙伴', '接入伙伴', '伙伴台账', '伙伴数据接入'),
    },
}


def _adapter(domain):
    if not isinstance(domain, str) or domain not in NAMES:
        raise ValueError('请选择经营表、人力资源或伙伴经营')
    # The module path is selected exclusively from the two supported names.
    return import_module(f'.{domain}_api', __package__)


def dispatch(domain, method, path, query, body, uid):
    return _adapter(domain).dispatch(method, path, query, body, learning._user(uid))


def _url(domain, revision, key=''):
    fields = {'mode': domain, 'revision': revision}
    if key:
        fields['id'] = key
    return 'insights.html?' + urlencode(fields)


def _allowed(domain, target):
    path = urlsplit(target)
    return (not path.netloc and not path.scheme and path.path in PAGES[domain]
            and target.startswith(path.path) and '\\' not in target)


def _chart(domain, chart, fallback):
    if not chart or not chart.get('points'):
        return None
    points = []
    for value in chart['points'][:12]:
        n = value['value']
        if not isinstance(n, (int, float)) or not math.isfinite(n):
            raise ValueError('专题图表含无效数值')
        href = value.get('href') or fallback
        points.append(dict(label=str(value['label']), value=n, display=str(value['display']),
                           href=href if _allowed(domain, href) else fallback))
    return dict(type='bar', title=str(chart['title']), unit=str(chart['unit']), points=points)


def _summary(domain, uid):
    info = _adapter(domain).summary()
    source = info['source']
    if source not in ('demo', 'import', 'empty'):
        raise ValueError('资料来源不明确，请重新核对')
    meta = {key: info[key] for key in ('source', 'name', 'as_of', 'revision', 'count')}
    if info.get('dependency'):
        # Restoring a workbook does not restore the linked HR directory or sales file.
        # Pin the whole analysis, keeping the import API's own revision untouched.
        meta['revision'] += '.' + info['dependency']
    meta.update(domain=domain, label=NAMES[domain], url=_url(domain, meta['revision']),
                home=next(iter(PAGES[domain])), intake='sources.html#' + domain)
    with learning._db() as cx:
        focus = dict(cx.execute("SELECT id,state FROM ops_focus WHERE uid=? AND id LIKE ?",
                                (uid, domain + ':%')))
    candidates = []
    for item in info['items']:
        key = item['id']
        if not re.fullmatch(r'[a-z0-9_]{1,60}', key):
            raise ValueError('无效的问题标识')
        if not _allowed(domain, item['href']):
            raise ValueError('无效的专题页')
        q = {field: item[field] for field in ('id', 'title', 'summary', 'href', 'severity')}
        q.update(evidence=[dict(label=str(e['label']), value=str(e['value']))
                           for e in item.get('evidence', [])],
                 note=item.get('note', ''), action=item.get('action', ''),
                 url=_url(domain, meta['revision'], key), focus=focus.get(domain + ':' + key, ''))
        q['chart'] = _chart(domain, item.get('chart'), item['href'])
        q['available'] = item.get('available', True)
        q['dim'] = NAMES[domain]
        q['score'] = {'risk': 1, 'watch': .78, 'good': .6}.get(q['severity'], .5)
        candidates.append(q)
    ranked = learning.rank(uid, candidates)
    ranked.sort(key=lambda item: (not item['available'], {'watch': -1, 'mute': 1}.get(item['focus'], 0)))
    for item in ranked:
        for field in ('dim', 'rank_score', 'score'):
            item.pop(field, None)
    return dict(meta, items=ranked)


def discover(domain, uid):
    if domain is not None:
        return _summary(domain, uid)
    # An unreadable optional source must not hide another source or the monthly report.
    groups = {}
    for key in NAMES:
        try:
            groups[key] = _summary(key, uid)
        except Exception as exc:
            groups[key] = dict(label=NAMES[key], domain=key, source='unavailable',
                               error='暂时无法读取' + NAMES[key], items=[], error_type=type(exc).__name__)
    return {'domains': groups}


def recommendations(uid):
    """Return a light feed. Never attach a roster, chart points, source file names or links to people."""
    result = {}
    for key, group in discover(None, learning._user(uid))['domains'].items():
        items = [{field: item[field] for field in ('id', 'title', 'summary', 'url', 'severity', 'focus')}
                 for item in group['items'] if item['available'] and item['focus'] != 'mute'
                 and (key != 'hr' or item['id'] == 'hr_efficiency')][:3]
        meta = {field: group[field] for field in
                ('domain', 'label', 'source', 'as_of', 'revision', 'url', 'count', 'error') if field in group}
        result[key] = dict(meta, items=items)
    return result


# Navigation only. Related questions retain their own revision and reporting date.
_RELATED = {
    'hr_headcount': ('hr_plan', 'partner_owners'),
    'hr_plan': ('hr_efficiency', 'hr_headcount'),
    'hr_efficiency': ('hr_plan', 'hr_review'),
    'hr_appointments': ('hr_headcount', 'partner_owners'),
    'hr_review': ('hr_appointments', 'hr_efficiency'),
    'partner_owners': ('hr_headcount', 'partner_actions'),
    'partner_watch': ('partner_opps', 'partner_sales'),
    'partner_opps': ('partner_watch', 'partner_actions'),
    'partner_actions': ('partner_people', 'partner_relation'),
    'partner_people': ('partner_relation', 'partner_owners'),
    'partner_relation': ('partner_people', 'partner_actions'),
    'partner_sales': ('partner_resources', 'partner_owners'),
    'partner_resources': ('partner_sales', 'partner_opps')
}


def _related(group, key, uid):
    for target in _RELATED.get(key, ()):
        domain = target.split('_')[0]
        if domain == group['domain']:
            other = group
        else:
            try:
                other = _summary(domain, uid)
            except Exception:
                # A missing optional adapter must not block reading the active question.
                continue
            if other['source'] != group['source']:
                continue
        q = next((x for x in other['items'] if x['id'] == target), None)
        if q and q['available'] and q['focus'] != 'mute':
            yield dict(domain=domain, label=NAMES[domain], as_of=other['as_of'],
                       title=q['title'], url=q['url'], id=target)


def detail(uid, fields):
    domain = fields.get('domain') or fields.get('mode')
    group = _summary(domain, uid)
    if fields.get('revision') and fields['revision'] != group['revision']:
        raise ValueError(f'{NAMES[domain]}数据版本已变更，请打开当前版本重新核对')
    key = fields.get('id')
    if not key and not group['items']:
        return dict(group, question=None)
    item = next((q for q in group['items'] if not key or q['id'] == key), None)
    if item is None:
        raise ValueError(f'本版{NAMES[domain]}数据没有这道题，请查看当前问题')
    if fields.get('include') == 'related' and item['available']:
        group['related'] = list(_related(group, item['id'], uid))
    return dict(group, question=item)


def focus(uid, body):
    item = detail(uid, body)
    if not body.get('id') or not item['question']:
        raise ValueError('请选择一个现有问题')
    key = item['domain'] + ':' + item['question']['id']
    state = body.get('state')
    if state not in ('', 'watch', 'mute'):
        raise ValueError('请选择关注或减少推荐')
    with learning._db(True) as cx:
        if state:
            cx.execute('INSERT OR REPLACE INTO ops_focus VALUES (?,?,?,?)',
                       (uid, key, state, learning._now().isoformat()))
        else:
            cx.execute('DELETE FROM ops_focus WHERE uid=? AND id=?', (uid, key))
    return {'id': body['id'], 'state': state}


def explain(uid, fields):
    from . import domain_advice, ops_ai
    data = detail(uid, fields)
    q = data.get('question')
    if not q or not fields.get('id') or not fields.get('revision'):
        raise ValueError('请先打开当前版本的专题问题')
    metrics = domain_advice.facts(q)
    if not q['available'] or len(metrics) < 2 or not q.get('chart'):
        return {'state': 'empty', 'provider': '本地统计规则'}
    return ops_ai.job('domain', [uid, data['domain'], data['revision'], q['id'], metrics],
                      q['id'], metrics, retry=fields.get('retry') == '1')
