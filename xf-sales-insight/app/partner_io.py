"""伙伴地图、合同渠道和补充台账的输入契约。仅保留已识别字段。"""
from collections import defaultdict
from datetime import datetime
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape, quoteattr
import base64
import io
import posixpath
import random
import re
import zipfile

from . import analytics, learning, ops_io

SAMPLE = Path(__file__).resolve().parents[1] / 'data/samples/伙伴作战地图-演示.xlsx'
DEMO_DATE = '2026-11-30'
ACTIONS = dict(benchmark='业务对标', exec_visit='高层拜访', org_link='组织对接', training='赋能培训',
               joint_visit='联合拜访', policy='政策解读', circle='圈子活动')
ACTION_HEADERS = dict(ACTIONS, org_link='组织对接（高层+业务+渠道）', joint_visit='联合拜访客户')
GROUP = '关键动作-改善伙伴满意度 建立组织型关系'
PROFILE = dict(revenue='企业年营收/亿', regions='业务覆盖区域', industries='业务覆盖行业', top5='Top5客户',
               server_scale='服务器年销售规模/亿', vendors='主要合作厂商身份及\n合作规模情况',
               isv='ISV软件解决方案能力', focus='关注合作重点', contact='接口人', title='职务', phone='电话', email='邮箱')
TIERS = dict(总代='总代', 铂金='铂金', 金牌='金牌认证', 银牌='银牌认证', 注册二级='注册二级', 方案伙伴='ISV 方案伙伴')
POOLS = ('战核', '作战地图', '储备', '产业')
LEVELS = ('高层', '中层', '接口人', '未标注')
RESOURCES = dict(p_staff='专职对接人数', p_certified='认证工程师人数', p_stock_wan='备货垫资（万元）',
                 p_mkt_wan='联合市场（万元）', p_demo='样机台数', p_lab='联合实验室数',
                 o_mdf_wan='我方市场基金（万元）', o_demo='我方借测台数')
OPPS = dict(seq='序号', owner='商业owner', customer='客户', channel='渠道', product='产品', qty='数量/台',
            amount_text='金额', bid_text='招投标时间', stage='项目阶段', next_step='下一步计划', remark='备注')
BASE = dict(seq='序号', category='类别', history='合作历史备注', owner='owner', rank='排名', name='伙伴名称')
INFO = dict(code='伙伴编码', owner_id='负责人工号', pool='伙伴池', tier='认证级别', supplier='供货总代')
AUX = {
    'resources': ('资源投入', dict(name='伙伴名称', code='伙伴编码', **RESOURCES)),
    'deals': ('合同渠道', dict(name='伙伴名称', code='伙伴编码', contract='合同号')),
    'lists': ('风险名单', dict(name='伙伴名称', code='伙伴编码', scope='名单范围', flag='名单级别', start='生效日期',
                            end='到期日期', reason='原因', source='来源')),
    'events': ('伙伴动态', dict(name='伙伴名称', code='伙伴编码', event_date='动态日期', event_kind='动态类型',
                           event_title='动态标题', detail='详情', polarity='影响', source='来源')),
    'people': ('关键人物', dict(name='伙伴名称', code='伙伴编码', contact='接口人', title='职务', level='层级',
                           phone='电话', note='备注', status='在职状态')),
    'actions': ('动作明细', dict(name='伙伴名称', code='伙伴编码', action_date='动作日期', action_kind='动作类型',
                           action_text='动作内容', ours='我方工号', theirs='对方信息', note='备注', stamp='记录号')),
}
LABELS = {**BASE, **PROFILE, **INFO, **ACTION_HEADERS, 'rep_office': '代表处'}
for _, labels in AUX.values():
    LABELS.update(labels)
FIELDS = [dict(label=k, required=i == 0, note=v) for i, (k, v) in enumerate([
    ('伙伴名称', '同一伙伴在其他表沿用同名或伙伴编码，支持原有双行表头。'),
    ('伙伴编码', '同名企业请分别填写唯一编码。'),
    ('负责人工号', '按工号关联同来源的人力台账。只有姓名时仅展示姓名。'),
    ('类别、伙伴池、排名', '按行业、战核及排名前五的伙伴核对联系节奏。'),
    ('接口人、关键动作', '可填写职务、七项动作的日期和经过。无日期的动作不计入当年次数。'),
    ('资源投入、合同渠道', '按模板补充人财物投入。合同号与销售明细精确匹配，金额取自销售明细。'),
    ('风险名单、伙伴动态', '填写生效日期、名单范围和级别，或动态日期和标题。'),
])]
LIMITS = dict(max_bytes=ops_io.LIMITS['bytes'], formats=['xlsx', 'csv', 'tsv', 'txt', 'json'],
              files=ops_io.LIMITS['files'], rows=ops_io.LIMITS['rows'])
MAX_PARTNERS = 5000
EXAMPLES = ('例如', '举例', '示例：', '示例:')
PREFIX = '【系统录入'


def _norm(s):
    return re.sub(r'\s+', '', ops_io._plain(s))


HEADERS = {_norm(v): k for k, v in {**LABELS, **ACTIONS}.items()}
HEADERS.update({_norm(v): k for k, v in LABELS.items()})
HEADERS.update({_norm(k): k for k in LABELS})
for _key, _alts in {
    'name': '伙伴 合作伙伴 伙伴名 合作伙伴名称 渠道名称 伙伴全称 partner partner_name',
    'code': '伙伴编号 伙伴代码 partner_code', 'category': '行业 分类 伙伴类别 子行业',
    'owner': '负责人 伙伴经理 责任人 渠道经理', 'owner_id': '伙伴经理工号 负责人编号 owner工号 owner_id',
    'history': '合作历史 合作备注', 'rank': '行业排名', 'tier': '认证 认证等级 级别认证',
    'contract': '合同编号 签约合同号 contract_no', 'pool': '分组 是否战核 战核',
    'contact': '联系人 对方姓名 关键人物', 'title': '职位 联系人职务', 'phone': '手机号 联系电话',
    'p_staff': '专职对接 对接人数', 'p_certified': '认证工程师', 'p_demo': '样机', 'p_lab': '联合实验室',
    'scope': '名单类别', 'flag': '黑黄名单 风险级别', 'start': '生效日', 'end': '到期日',
    'level': '人物层级 联系人层级', 'status': '人员状态 任职状态', 'note': '备注说明',
}.items():
    HEADERS.update({_norm(s): _key for s in _alts.split()})


def _col(n):
    s = ''
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def _merges(file, sheet_idx):
    """Only inspect valid workbooks already constrained by ops_io._inputs."""
    if not file['name'].lower().endswith('.xlsx'):
        return {}
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(file['base64']))) as z:
        book = ET.fromstring(ops_io._xml(z, 'xl/workbook.xml'))
        sheet = book.findall('./{*}sheets/{*}sheet')[sheet_idx]
        rid = next(v for k, v in sheet.attrib.items() if k.endswith('}id'))
        rels = ET.fromstring(ops_io._xml(z, 'xl/_rels/workbook.xml.rels'))
        target = next(r.get('Target') for r in rels if r.get('Id') == rid)
        path = posixpath.normpath(posixpath.join('xl', target)).lstrip('/')
        out = {}
        for c in ops_io._fragments(ops_io._xml(z, path, ops_io._MAX_INFLATED), 'mergeCell'):
            match = re.fullmatch(r'([A-Z]{1,3})(\d{1,7}):\1(\d{1,7})', c.get('ref', ''))
            if match:
                out[match[1], int(match[2])] = int(match[3])
        return out


def _alias_list(name, demo=False):
    """Only explicit aliases can join private records. Preserve branch and company qualifiers."""
    expanded = ops_io._plain(name)
    previous = r'\((?:原名?|曾用名|别名)[: ]+([^)]*)\)'
    former = re.findall(previous, expanded)
    current = re.sub(r'\([^)]*\)' if demo else previous, '', expanded)
    parts = re.split(r'/(?![^()]*\))', current)
    return list(dict.fromkeys(k for k in (_norm(s) for s in (parts + former + [name])) if k))


def short_name(name):
    name = re.sub(r'[（(].*?[）)]', '', name).split('/')[0].strip()
    short = re.sub(r'(?:信息技术|信息安全|数据服务|系统集成|通信科技|软件|数智科技|网络科技|科技|技术)?(?:股份有限|有限责任|有限|股份|集团)?(?:公司)?$', '', name)
    return short if len(short) >= 2 else name


def _head(rows):
    for n, (line, cells) in enumerate(rows[:12]):
        if not cells:
            continue
        if '业务设计' in cells[0] and len(cells) <= 3:
            return 'design', n, {}, False
        headers = [_norm(c) for c in cells]
        if {'客户', '渠道'}.issubset(headers) and any(h in headers for h in ('招投标时间', '项目阶段', '产品')):
            keys = {_norm(v): k for k, v in OPPS.items()}
            return 'opps', n, {keys[h]: i for i, h in enumerate(headers) if h in keys}, False
        if not any(HEADERS.get(h) in ('name', 'code') for h in headers):
            continue
        paired = (n + 1 < len(rows) and any('关键动作' in h for h in headers)
                  and any(HEADERS.get(_norm(c)) in ACTIONS for c in rows[n + 1][1]))
        if paired:
            lower = [_norm(c) for c in rows[n + 1][1]]
            headers.extend([''] * max(0, len(lower) - len(headers)))
            for j, h in enumerate(lower):
                if h:
                    headers[j] = h
        mapping = {}
        for pos, h in enumerate(headers):
            key = HEADERS.get(h)
            if key in mapping:
                raise ValueError(f'相同字段出现多次，请核对 {LABELS[key]} 列')
            if key:
                mapping[key] = pos
        return 'map', n + int(paired), mapping, paired
    return None, 0, {}, False


def _value(raw, key):
    if isinstance(raw, ops_io._Invalid):
        raise ValueError(str(raw))
    if isinstance(raw, ops_io._ExcelNumber) and key in ('contract', 'code', 'owner_id'):
        if not re.fullmatch(r'[0-9]{1,15}', raw):
            raise ValueError('编号请改用文本格式，避免丢失精度')
    size = 8000 if key in (*ACTIONS, *PROFILE, 'action_text', 'note', 'theirs', 'history', 'next_step', 'remark', 'detail') else 255
    val = ops_io._text(raw, size)
    if not val:
        return ''
    if key in ('rank', *RESOURCES):
        if key.endswith('_wan'):
            amount = ops_io._money(raw, '万元', '万元', isinstance(raw, ops_io._ExcelNumber))
            if amount < 0:
                raise ValueError('投入金额不能小于零')
            return amount / 1000000
        if not re.fullmatch(r'[0-9]{1,8}', val) or (key == 'rank' and not int(val)):
            raise ValueError('排名须为正整数' if key == 'rank' else '人数或数量须为非负整数')
        return int(val)
    if key in ('start', 'end', 'event_date', 'action_date'):
        return ops_io._date(val)
    if key == 'tier':
        if val in ('未认证', '未签约', '无', '—'):
            return ''
        val = {**{_norm(v): k for k, v in TIERS.items()}, 'isv': '方案伙伴', '注册二级经销商': '注册二级'}.get(_norm(val), val)
        if val not in TIERS:
            raise ValueError('请选择总代、铂金、金牌、银牌、注册二级或方案伙伴')
    if key == 'pool':
        val = {'1': '战核', '是': '战核', '0': '作战地图', '否': '作战地图', '渠道': '储备', '产业伙伴': '产业'}.get(val, val)
        if val not in POOLS:
            raise ValueError('伙伴池应为战核、作战地图、储备或产业')
    if key == 'status':
        val = {'离任': '已离任', '离职': '已离任', '已离职': '已离任', '在职': '在任', '任职': '在任'}.get(val, val)
        if val not in ('在任', '已离任'):
            raise ValueError('在职状态应为在任或已离任')
    if key == 'level' and val not in LEVELS:
        raise ValueError('层级应为高层、中层、接口人或未标注')
    if key == 'flag':
        val = val.removesuffix('名单')
        if val not in ('黑', '黄'):
            raise ValueError('名单级别应为黑或黄')
    if key == 'polarity':
        if val not in ('-1', '0', '1', '正面', '中性', '负面'):
            raise ValueError('影响应为正面、中性或负面')
        return {'正面': 1, '中性': 0, '负面': -1, '-1': -1, '0': 0, '1': 1}[val]
    if key == 'action_kind':
        val = HEADERS.get(_norm(val), val)
        if val not in ACTIONS:
            raise ValueError('动作类型不在七项动作中')
    if key == 'theirs':
        # Spreadsheet record is plain text. Keep an explicit, editable name/title/level list.
        people = []
        for item in val.splitlines():
            fields = item.split('|')
            if len(fields) != 3 or fields[2] not in LEVELS or not fields[0]:
                raise ValueError('对方信息每行按 姓名|职务|层级 填写')
            people.append(dict(zip(('name', 'title', 'level'), fields)))
        return people
    return val


def _entry(values, name, index, line, errors):
    out = {}
    for key, p in index.items():
        if p >= len(values):
            continue
        try:
            v = _value(values[p], key)
            if v != '':
                out[key] = v
        except ValueError as exc:
            if len(errors) < 30:
                errors.append(dict(message=f'「{name}」{exc}', row=line, field=LABELS.get(key, OPPS.get(key))))
    return out


def _supplements(row):
    for key, selected in [('resources', tuple(RESOURCES)), ('deals', ('contract',)), ('lists', ('flag', 'scope')),
                          ('events', ('event_date', 'event_title')), ('actions', ('action_date', 'action_kind')),
                          ('people', ('level', 'status'))]:
        if any(s in row for s in selected):
            yield key


def _row_error(key, row):
    fields = {'lists': ('scope', 'flag', 'start'), 'events': ('event_date', 'event_title'),
              'people': ('contact',), 'actions': ('action_date', 'action_kind', 'action_text')}
    missing = [LABELS[k] for k in fields.get(key, ()) if not row.get(k)]
    if missing:
        return '请补全' + '、'.join(missing)
    if key == 'lists' and row.get('end') and row['end'] < row['start']:
        return '名单到期日早于生效日'


def _directory(rows, errors, demo=False):
    """Resolve exact codes first. Without a code only a full, unambiguous name can merge."""
    known, codes, aliases = {}, {}, defaultdict(set)
    for row in sorted(rows, key=lambda r: (not r.get('code'), _norm(r['name']))):
        name, code = row['name'], row.get('code')
        keys = _alias_list(name, demo)
        if code:
            if code in known and known[code].isdisjoint(keys) and len(errors) < 30:
                errors.append(dict(message=f'「{row["sheet"]}」同一伙伴编码指向不同名称', row=row['line'], field='伙伴编码'))
            known.setdefault(code, set()).update(keys)
            pid = codes.setdefault(code, 'P' + sha256(('code:' + code).encode()).hexdigest()[:12])
        else:
            matches = set().union(*(aliases[k] for k in keys))
            if len(matches) > 1 and len(errors) < 30:
                errors.append(dict(message=f'「{row["sheet"]}」同名伙伴有多个候选，请补充编码', row=row['line'], field='伙伴编码'))
            pid = sorted(matches)[0] if matches else 'P' + sha256(('name:' + keys[0]).encode()).hexdigest()[:12]
        row['pid'] = pid
        for key in keys:
            aliases[key].add(pid)
    return codes, aliases


def _resolve(name, code, codes, names, demo=False):
    matches = set().union(*(names.get(k, set()) for k in _alias_list(name, demo)))
    if code:
        return codes.get(code) if not name or codes.get(code) in matches else None
    return next(iter(matches)) if len(matches) == 1 else None


def prepare(body, *, duplicate=None):
    """Build a normalized, immutable snapshot. Never write during preview."""
    files = body.get('files')
    errors, warnings, sheets = [], [], []
    data = dict(rows=[], templates=[], opps=[], design=[], **{key: [] for key in AUX})
    aux, markers, dates, used = [], set(), set(), set()
    seen = {}
    batches = list(ops_io._inputs(files))
    sample = SAMPLE.read_bytes()
    originals = {i for i, f in enumerate(files) if base64.b64decode(f['base64']) == sample}
    builtin = len(files) == 1 and 0 in originals
    for idx, filename, rawtitle, rows, hidden, demo in batches:
        title = rawtitle
        if title in used:
            title = f'{filename} · {rawtitle}'
            if title in used:
                title = f'{title} ({idx})'
        used.add(title)
        if hidden or not rows:
            continue
        if rawtitle == '统计快照' and rows[0][1][:1] == ['数据截至'] and len(rows) > 1:
            dates.add(ops_io._date(ops_io._text(rows[1][1][0], 50)))
            continue
        typ, n, index, paired = _head(rows)
        if not typ:
            if len(warnings) < 20:
                warnings.append(dict(row=0, field='', message=f'跳过未识别的工作表「{title}」'))
            continue
        fi, si = map(int, idx.split(':'))
        markers.add(demo or fi in originals)
        stem = Path(rawtitle).stem if rawtitle == filename else rawtitle
        hinted = next((k for k, (label, _) in AUX.items() if label == stem), None)
        if not paired and len(batches) == 1 and stem != rawtitle:
            # A single CSV can carry contact, resource or contract fields alongside the map.
            hinted = None
        merged = _merges(files[fi], si) if paired else {}
        if typ == 'design':
            section, heads = '标题', []
            for line, cells in rows:
                if line == rows[0][0]:
                    data['design'].append(dict(section=section, col=0, text=ops_io._text(cells[0], 2000)))
                elif not heads:
                    heads = cells
                else:
                    section = cells[0] or section
                    for j, text in enumerate(cells[1:], 1):
                        if text and j < len(heads):
                            data['design'].append(dict(section=ops_io._text(section, 255), col=j,
                                                       head=ops_io._text(heads[j], 255), text=ops_io._text(text, 8000)))
            continue
        group, until, count = '', 0, 0
        for line, values in rows[n + 1:]:
            if len(errors) >= 30:
                break
            row = _entry(values, title, index, line, errors)
            if not row:
                continue
            row.update(sheet=title, line=line)
            if typ == 'opps':
                if row.get('customer') or row.get('channel'):
                    data['opps'].append(row)
                    count += 1
                continue
            if row.get('seq', '').startswith(EXAMPLES) or row.get('name', '').startswith(EXAMPLES):
                continue
            if not row.get('name') and not row.get('code'):
                if set(row) <= {'sheet', 'line', 'seq'}:  # blank template row
                    continue
                errors.append(dict(message=f'「{title}」缺少伙伴名称或编码', row=line, field='伙伴名称'))
                continue
            if row.get('name') and ops_io._summary_key(row['name']):
                errors.append(dict(message=f'「{title}」请移除合计或小计', row=line, field='伙伴名称'))
                continue
            if line > until:
                group = ''
            if '战核' in row.get('seq', ''):
                group = row['seq']
                until = merged.get((_col(index['seq'] + 1), line), line)
            if group:
                row.update(group=group, pool='战核')
            # 地图允许同一伙伴多行。仅折叠同一张表内所有识别字段均相同的地图行。
            kinds = list(_supplements(row))
            keyed = all(k in ('resources', 'deals') or (k == 'actions' and row.get('stamp')) for k in kinds)
            if duplicate is not None and not hinted and row.get('name') and keyed:
                identity = ('map', title, learning._json({k: v for k, v in row.items() if k not in ('sheet', 'line')}))
                first = seen.setdefault(identity, row)
                if first is not row:
                    duplicate('伙伴地图', row.get('code') or row['name'], first, row)
                    continue
            # Supplement sheets can appear before or after the map in a workbook.
            if hinted and hinted not in kinds:
                kinds.append(hinted)
            for key in kinds:
                if problem := _row_error(key, row):
                    errors.append(dict(message=f'「{title}」{problem}', row=line, field=AUX[key][0]))
                    continue
                aux.append((key, row))
            if not hinted and row.get('name'):
                kept = {k: v for k, v in row.items() if k in (*BASE, *PROFILE, *INFO, *ACTIONS,
                                                              'rep_office', 'sheet', 'line', 'group')}
                if 'level' in row or 'status' in row:
                    # Preserve explicitly provided contact classification from a flat ledger.
                    kept.pop('contact', None)
                data['rows'].append(kept)
            elif not kinds:
                errors.append(dict(message=f'「{title}」需要提供伙伴名称', row=line, field='伙伴名称'))
            count += 1
        if not count and typ == 'map' and paired:
            data['templates'].append(title)
        if count:
            sheets.append(dict(name=title, count=count))
    if not data['rows']:
        errors.append(dict(row=0, field='伙伴名称', message='请在伙伴地图或单表中填写伙伴名称'))
    if len(markers) > 1:
        errors.append(dict(row=0, field='', message='演示工作簿与自有数据请分开导入'))
    source = 'demo' if True in markers else 'import'
    if len(dates) > 1:
        errors.append(dict(row=0, field='数据截至', message='同一批表格截止日不一致'))
    as_of = ops_io._date(ops_io._text(body['as_of'], 50)) if body.get('as_of') else (
        next(iter(dates), DEMO_DATE if source == 'demo' else datetime.now(learning._SHANGHAI).date().isoformat()))
    if as_of < '1901-01-01' or as_of > '9998-12-31':
        raise ValueError('截止日期应在 1901 至 9998 年以内')
    if dates and next(iter(dates)) != as_of:
        warnings.append(dict(message='已按本次输入的截止日重新计算统计范围', row=0, field='数据截至'))
    demo = source == 'demo'
    codes, names = _directory(data['rows'], errors, demo)
    protected = defaultdict(dict)
    for r in data['rows']:
        for key in ('tier', 'supplier'):
            if r.get(key) and protected[r['pid']].setdefault(key, r[key]) != r[key] and len(errors) < 30:
                errors.append(dict(message='同一伙伴的认证级别或供货总代不一致', row=r['line'], field=LABELS[key]))
    contracts, resources, stamps = set(), set(), set()
    for typ, row in aux:
        if len(errors) >= 30:
            break
        pid = _resolve(row.get('name', ''), row.get('code'), codes, names, demo)
        if not pid:
            errors.append(dict(message=f'「{row["sheet"]}」无法唯一关联到地图伙伴，请核对编码和名称',
                               row=row['line'], field='伙伴名称'))
            continue
        item = {k: v for k, v in row.items() if k in AUX[typ][1] or k in ('sheet', 'line')}
        item['pid'] = pid
        unique = {'deals': 'contract', 'resources': 'pid', 'actions': 'stamp'}.get(typ)
        if duplicate is not None and unique and item.get(unique):
            first = seen.setdefault((typ, item[unique]), item)
            if first is not item:
                diff = [k for k in (*AUX[typ][1], 'pid') if first.get(k) != item.get(k)]
                if diff:
                    errors.append(dict(message=f'「{row["sheet"]}」业务键重复，与{first["sheet"]}第{first["line"]}行冲突，'
                                       '请核对' + '、'.join(LABELS.get(k, '归属伙伴') for k in diff),
                                       row=row['line'], field=AUX[typ][0]))
                else:
                    duplicate(AUX[typ][0], item.get('contract') or item.get('stamp') or item.get('code') or item.get('name'),
                              first, item)
                continue
        if typ == 'deals':
            if not item.get('contract'):
                errors.append(dict(message='请填写合同号', row=row['line'], field='合同号'))
                continue
            if item['contract'] in contracts:
                errors.append(dict(message='合同号重复，每笔合同只能归属于一个伙伴', row=row['line'], field='合同号'))
            contracts.add(item['contract'])
        elif typ == 'resources':
            if pid in resources:
                errors.append(dict(message='同一伙伴重复填写投入数据，请合成一行', row=row['line'], field='资源投入'))
            resources.add(pid)
        elif typ == 'actions':
            stamp = row.get('stamp')
            if stamp and stamp in stamps:
                errors.append(dict(message='动作记录号重复', row=row['line'], field='记录号'))
            elif stamp:
                stamps.add(stamp)
        data[typ].append(item)
    for row in data['opps']:
        channel = row.get('channel', '')
        row['pid'] = _resolve(channel, None, codes, names, demo)
        if demo and not row['pid'] and (m := re.search(r'[（(]([^()（）]+)[）)]', channel)):
            row['pid'] = _resolve(m[1], None, codes, names, demo)
    for row in data['rows']:
        if row.get('supplier'):
            row['supplier_pid'] = codes.get(row['supplier']) or _resolve(row['supplier'], None, codes, names, demo)
            if not row['supplier_pid'] or row['supplier_pid'] == row['pid']:
                errors.append(dict(message='供货总代无法在地图中唯一找到，请核对编码或名称', row=row['line'], field='供货总代'))
                break
    count = len({r['pid'] for r in data['rows']})
    if count > MAX_PARTNERS:
        errors.append(dict(message=f'地图超过 {MAX_PARTNERS} 家伙伴，请分批维护', row=0, field='伙伴名称'))
    if source == 'import' and data['rows']:
        if not data['deals']:
            warnings.append(dict(message='没有合同渠道表。签约指标将留空，其他分析仍可用。', row=0, field='合同号'))
        missing = len({r['pid'] for r in data['rows']} - {r['pid'] for r in data['rows'] if r.get('owner_id')})
        if missing:
            warnings.append(dict(message=f'{missing} 家伙伴未填写负责人工号，不会按姓名猜测人力归属。', row=0, field='负责人工号'))
    if any(r.get('action_date', '') > as_of for r in data['actions']):
        warnings.append(dict(message='有晚于截止日的动作，保留原记录但不计入当前分析', row=0, field='动作日期'))
    name = ops_io._text(body.get('name') or files[0]['name'], 120) or '伙伴地图'
    if builtin:
        _supplement_demo(data)
    meta = dict(name=name, as_of=as_of, count=count, source=source)
    return data, meta, dict(errors=errors[:30], warnings=warnings[:20], sheets=sheets)


def _supplement_demo(data):
    """Only the bundled, byte-identical demo gets these synthetic ledgers."""
    manager_names = ['杜娜', '白娜', '刘杰知', '侯天雨', '廖明', '王华书', '王辉涵',
                     '韩怡', '严平', '陆书伟', '向欣', '陆怡立']
    owners = {name: f'H{i:04d}' for i, name in enumerate(manager_names, 1)}
    rows = defaultdict(list)
    for r in data['rows']:
        rows[r['pid']].append(r)
    core = set(r['pid'] for r in data['rows'] if r.get('pool') == '战核')
    keys = sorted(rows, key=lambda k: (k not in core, k))
    ranked = [k for k in keys if any(r.get('rank') for r in rows[k])]
    opp_ids = [o['pid'] for o in data['opps'] if o.get('pid')]
    names = {k: rows[k][0]['name'] for k in keys}
    channel = keys[:124]
    weights, distributors = [], []
    rnd = random.Random(79120)
    for i, pid in enumerate(keys):
        r = rows[pid][0]
        if i < len(channel):
            r['tier'] = ('总代' if i < 4 else ('铂金', '金牌', '银牌', '注册二级', '方案伙伴')[i % 5])
            if r['tier'] == '总代':
                distributors.append(pid)
            elif r['tier'] in ('金牌', '银牌', '注册二级'):
                top = rnd.choice(distributors)
                r.update(supplier_pid=top, supplier=names[top])
            weights.append(1 + rnd.random() ** 3 * 28)
        if pid in core:
            r['pool'] = '战核'
        elif i > len(keys) - 12:
            r['pool'] = '产业'
        elif not any(v['sheet'] == '子行业已筛选' for v in rows[pid]):
            r['pool'] = '储备'
        else:
            r['pool'] = '作战地图'
        for record in rows[pid]:
            if record.get('owner') in owners:
                record['owner_id'] = owners[record['owner']]
        if (i < 138 or pid in ranked) and not any(v.get('owner_id') for v in rows[pid]):
            person = manager_names[(i + 2) % len(manager_names)]
            r.update(owner=person, owner_id=owners[person])
        if pid in channel:
            data['resources'].append(dict(pid=pid, p_staff=rnd.randint(0, 18), p_certified=rnd.randint(1, 56),
                                          p_stock_wan=rnd.randint(10, 3800), p_mkt_wan=rnd.randint(0, 270),
                                          p_demo=rnd.randint(1, 41), p_lab=rnd.randint(0, 2),
                                          o_mdf_wan=rnd.randint(2, 90), o_demo=rnd.randint(0, 7), sheet='演示投入'))
    # Contract references only. The model reads dates, customers and amounts from analytics.
    for p, contract, _, bg, *_ in analytics._demo():
        if bg not in ('政企 BG', '渠道与生态 BG'):
            continue
        if bg == '渠道与生态 BG' or rnd.random() < .52:
            pid = rnd.choices(channel, weights=weights)[0]
            data['deals'].append(dict(pid=pid, contract=contract))
    for n, pid in enumerate(list(dict.fromkeys(opp_ids + keys[7:13]))):
        data['lists'].append(dict(pid=pid, scope=('公司', '部门', '政府采购', '军队采购')[n % 4],
                                  flag='黑' if n < 2 else '黄', start='2026-09-01',
                                  end='2026-10-30' if n == 5 else '', source='演示名单',
                                  reason=('渠道备案待复核', '交付文件待复查', '资质证明待更新')[n % 3]))
    for n, pid in enumerate(keys[10:26]):
        data['events'].append(dict(pid=pid, event_date=f'2026-11-{30 - n:02d}',
                                   event_title=('联合演示环境已交付', '年度认证待复核', '更新供货周期', '联合交流会排期确认')[n % 4],
                                   event_kind=('产品', '认证', '供货', '合作')[n % 4],
                                   source='演示动态', polarity=(1, -1, 0, 1)[n % 4]))
    # Mark synthetic activity separately from records actually found in the workbook.
    for i, pid in enumerate(keys[:70]):
        for j, level in enumerate(LEVELS[:3]):
            if (i + j) % 4 == 0:
                continue
            name = '卢钟陆黄沈陶罗高梁彭江卓林魏'[(i + j) % 14] + '岑景嘉初和思若云'[(i // 14 + j) % 8] + '安言华宁羽文柯舟仁'[i % 9]
            title = ('副总经理', '市场总监', '客户经理')[j]
            status = '已离任' if j == 0 and i % 9 == 0 else '在任'
            data['people'].append(dict(pid=pid, contact=name, title=title, level=level, status=status, sheet='演示人员'))
            if i % 5 == 1:
                continue
            kind = ('exec_visit', 'org_link', tuple(ACTIONS)[i % 7])[j]
            data['actions'].append(dict(pid=pid, action_date=f'2026-{(i + 4 * j) % 11 + 1:02d}-{(i * 3) % 24 + 1:02d}',
                                        action_kind=kind, action_text=f'{ACTIONS[kind]}，核对联合项目的支持计划',
                                        theirs=[dict(name=name, title=title, level=level)], sheet='演示动作'))


@lru_cache(maxsize=1)
def demo():
    encoded = base64.b64encode(SAMPLE.read_bytes()).decode()
    data, meta, report = prepare(dict(files=[dict(name=SAMPLE.name, base64=encoded)]))
    if report['errors']:
        raise ValueError('演示地图无法读取，请重新解压运行包')
    meta.update(name='伙伴经营 · 虚构数据', revision='pt-demo-1', created='')
    return data, meta


def _sheet_xml(rows, paired=False, groups=()):
    """Emit only inline text and validated numeric cells, never executable formulas."""
    width = max(map(len, rows))
    cols, content = [], []
    header_height = 2 if paired else 1
    for i in range(width):
        label = rows[0][i] if i < len(rows[0]) else ''
        w = 36 if label in ('伙伴名称', '原因', '备注', '详情', '动态标题', '动作内容') else 20
        if paired:
            w = 10 if i in (0, 4) else 34 if i in (2, 5, *range(6, 13)) else 22
        cols.append(f'<col min="{i+1}" max="{i+1}" width="{w}" style="4" customWidth="1"/>')
    for n, row in enumerate(rows, 1):
        cells = []
        for j, v in enumerate(row, 1):
            if v in ('', None):
                continue
            pos = _col(j) + str(n)
            if isinstance(v, (float, int)):
                cells.append(f'<c r="{pos}"><v>{v}</v></c>')
            else:
                style = 2 if n <= header_height and v == '伙伴名称' else 1 if n <= header_height else 4
                value = str(v)
                if len(value) > 32767:
                    raise ValueError('单元格内容过长，请分批导出伙伴记录')
                cells.append(f'<c r="{pos}" t="inlineStr" s="{style}"><is><t xml:space="preserve">{escape(value)}</t></is></c>')
        height = 30 if n <= header_height else 22
        content.append(f'<row r="{n}" ht="{height}" customHeight="1">{"".join(cells)}</row>')
    area = f'A1:{_col(width)}{len(rows)}'
    extra = f'<autoFilter ref="{area}"/>'
    if paired:
        refs = ['A1:A2', 'B1:B2', 'C1:C2', 'E1:E2', 'F1:F2', 'G1:M1', 'N1:Y1', 'Z1:AD1', *groups]
        extra = f'<mergeCells count="{len(refs)}">' + ''.join(f'<mergeCell ref="{r}"/>' for r in refs) + '</mergeCells>'
    return (f'<worksheet xmlns="{ops_io._NS}"><dimension ref="{area}"/>'
            f'<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="{header_height}" '
            f'topLeftCell="B{header_height+1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>'
            f'<cols>{"".join(cols)}</cols><sheetData>{"".join(content)}</sheetData>{extra}</worksheet>')


def _sheets(data, as_of):
    grouped = defaultdict(list)
    labels = {}
    if data:
        for r in data['rows']:
            grouped[r['sheet']].append(r)
            labels.setdefault(r['pid'], dict(name=r['name'], code=r.get('code', '')))
    else:
        grouped['伙伴地图'] = []
    for name in (data or {}).get('templates', []):
        grouped[name] = []
    for name, entries in grouped.items():
        office = any('rep_office' in r for r in entries) or (not entries and data)
        rows = [['序号', '代表处' if office else '类别', '合作历史备注', '', '排名', '伙伴名称', GROUP,
                 *([''] * 6), '伙伴画像', *([''] * 11), '联动信息'],
                ['', '', '', 'owner', '', '', *ACTION_HEADERS.values(), *PROFILE.values(), *INFO.values()]]
        groups, first = [], 0
        for n, r in enumerate(entries, 3):
            cells = [r.get('seq', ''), r.get('rep_office' if office else 'category', '')]
            for k in [*list(BASE)[2:], *ACTIONS, *PROFILE, *INFO]:
                cells.append(r.get(k, ''))
            if r.get('group') and cells[0]:
                if first and n - first > 1:
                    groups.append(f'A{first}:A{n-1}')
                first = n
            elif first and not r.get('group'):
                if n - first > 1:
                    groups.append(f'A{first}:A{n-1}')
                first = 0
            rows.append(cells)
        if first and len(rows) > first:
            groups.append(f'A{first}:A{len(rows)}')
        yield name, _sheet_xml(rows, True, groups)
    for key, (title, headers) in AUX.items():
        rows = [list(headers.values())]
        for r in (data or {}).get(key, []):
            row = {**r, **labels[r['pid']]}
            if key == 'actions':
                row['action_kind'] = ACTIONS[row['action_kind']]
                row['theirs'] = '\n'.join('|'.join(str(p.get(k) or '') for k in ('name', 'title', 'level'))
                                          for p in row.get('theirs', []))
            rows.append([row.get(k, '') for k in headers])
        yield title, _sheet_xml(rows)
    opps = [[o.get(k, '') for k in OPPS] for o in (data or {}).get('opps', [])]
    yield '商业市场项目机会点', _sheet_xml([list(OPPS.values()), *opps])
    if data and data['design']:
        records = data['design']
        heads = {r['col']: r['head'] for r in records if r.get('head')}
        if heads:
            width = max(heads)
            title = records[0]['text']
            cells = [[title], ['', *(heads.get(i, '') for i in range(1, width + 1))]]
            for section in dict.fromkeys(d['section'] for d in records if d.get('col')):
                columns = [[d['text'] for d in records if d['section'] == section and d['col'] == col]
                           for col in range(1, width + 1)]
                for n in range(max(map(len, columns))):
                    cells.append([section if not n else '', *(col[n] if n < len(col) else '' for col in columns)])
            yield '商业市场业务设计', _sheet_xml(cells)
    if as_of:
        yield '统计快照', _sheet_xml([['数据截至'], [as_of]])


def workbook(data=None, as_of=None, demo_data=False):
    out = io.BytesIO()
    sheets, types, rels = [], [], []
    reserved = {label for label, cols in AUX.values()} | {'商业市场业务设计', '商业市场项目机会点', '统计快照'}
    used = set()
    rel = 'http://schemas.openxmlformats.org/package/2006/relationships'
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
    ns = ops_io._RELS
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        def put(path, xml):
            archive.writestr(path, (ops_io._XML + xml).encode('utf-8'))
        for i, (title, xml) in enumerate(_sheets(data, as_of), 1):
            label = re.sub(r'[\[\]:*?/\\\r\n]', '_', title).strip("' ")[:31] or '伙伴'
            blocked = used | ({n.casefold() for n in reserved} if GROUP in xml else set())
            stem, suffix = label, i
            while label.casefold() in blocked:
                label = stem[:24] + f' ({suffix})'
                suffix += 1
            used.add(label.casefold())
            path = f'worksheets/sheet{i}.xml'
            sheets.append(f'<sheet name={quoteattr(label)} sheetId="{i}" r:id="rId{i}"/>')
            rels.append(f'<Relationship Id="rId{i}" Type="{ns}/worksheet" Target="{path}"/>')
            types.append(f'<Override PartName="/xl/{path}" ContentType="{mime}.worksheet+xml"/>')
            put('xl/' + path, xml)
        marker = f'<definedNames><definedName name="{ops_io._DEMO_MARKER}" hidden="1">1</definedName></definedNames>' if demo_data else ''
        put('xl/workbook.xml', f'<workbook xmlns="{ops_io._NS}" xmlns:r="{ns}"><sheets>{"".join(sheets)}</sheets>{marker}</workbook>')
        put('xl/styles.xml', ops_io._STYLES)
        put('xl/_rels/workbook.xml.rels', f'<Relationships xmlns="{rel}">{"".join(rels)}'
            f'<Relationship Id="styles" Type="{ns}/styles" Target="styles.xml"/></Relationships>')
        put('_rels/.rels', f'<Relationships xmlns="{rel}"><Relationship Id="rId1" '
            f'Type="{ns}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        put('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            f'<Override PartName="/xl/workbook.xml" ContentType="{mime}.sheet.main+xml"/>'
            f'<Override PartName="/xl/styles.xml" ContentType="{mime}.styles+xml"/>{"".join(types)}</Types>')
    return out.getvalue()
