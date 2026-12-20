"""本机中文动作提取。已导入的历史文本保留原句，快捷输入先预览再保存。"""
from datetime import date
import re
import unicodedata

from . import ops_io
from .partner_io import ACTIONS, LEVELS, short_name

KINDS = [dict(key=k, label=v, five=i < 5) for i, (k, v) in enumerate(ACTIONS.items())]
PRIORITY = {'exec_visit': 180, 'benchmark': 120, 'training': 180, 'joint_visit': 180, 'org_link': 365, 'policy': 365}
REGULAR = {'benchmark': 180, 'exec_visit': 365}
LEVEL_NAMES = [
    ('中层', ('事业部总经理', '销售部经理', '总监', '处长', '主任', '主管', '部门经理', '区域经理', '中层')),
    ('高层', ('董事长', '总经理', '总裁', '副总', '总', '高层', 'CEO', 'CTO')),
    ('接口人', ('经理', '销售', '商务', '售前', '接口人', '工程师', '渠道', '专员'))]
TITLE = '|'.join(sorted({s for _, names in LEVEL_NAMES for s in names} |
                        {'销售总监', '销售经理', '副总经理', '副总裁', '市场总监', '客户经理', '渠道经理',
                         '政企总经理', '商务经理', '销售部总经理', '技术总监'}, key=len, reverse=True))
TITLE_START = re.compile(rf'^({TITLE})[\s\-·:：]*', re.I)
TITLE_END = re.compile(rf'[\s\-·:：]*({TITLE})$', re.I)
WHEN = re.compile(r'(?<!\d)(?:(?:(?P<y>20\d{2})[年./-])?(?P<m>0?[1-9]|1[0-2])[月./-]'
                  r'(?P<d>[012]?\d|3[01])(?:日|号)?|(?P<compact>0?[1-9][0123]\d|1[012][0123]\d)(?:日|号)?)(?!\d)(?!\s*(?:万元|亿元|亿|万|元|千|台|个|家|人|套|%))')
STAMP = re.compile(r'^【系统录入 ([a-zA-Z0-9_-]{1,60})】')
STOP = re.compile('(?:公司|集团|客户|项目|大会|会议|活动|交流|业务|团队|方案|渠道|产品|政策|部门|对接|对标|合作|讨论|一起|商务|经理|准备|沟通|联合|高层|销售|拜访|设备|战略|伙伴|本月|支持|新任|近期|负责人)')
INVALID = re.compile(r'(?<!\d)(?:20\d{2}[.年/-])?\d{1,2}[月./-]\d{1,2}(?:日|号)?(?!\d)')
EMPLOYEE = re.compile(r'(?:员工编号|工号)\s*[:：#]?\s*([a-zA-Z0-9_-]{1,64})(?![a-zA-Z0-9_-])')


def _level(title, default='未标注'):
    for label, names in LEVEL_NAMES:
        if any(s in title.upper() for s in names):
            return label
    return default


def dates(text, year):
    # Employee numbers can look like compact dates such as 0101.
    text = EMPLOYEE.sub(lambda m: ' ' * len(m[0]), text)
    for m in WHEN.finditer(text):
        if m['compact']:
            y, mo, d = year, int(m['compact'][:-2]), int(m['compact'][-2:])
        else:
            y, mo, d = int(m['y'] or year), int(m['m']), int(m['d'])
        try:
            day = date(y, mo, d)
        except ValueError:
            continue
        yield day.isoformat(), m.start(), m.end()


def events(text, year, stamps):
    lines = [line for line in text.splitlines() if not (
        (marker := STAMP.match(line.strip())) and marker[1] in stamps)]
    for part in re.split(r'[\r\n；;]+', '\n'.join(lines)):
        part = part.strip(' √\t')
        if not part:
            continue
        if (stamp := STAMP.match(part)) and stamp[1] in stamps:
            continue
        matches = list(dates(part, year))
        if not matches:
            yield None, part
        for day, _, _ in matches:
            # Use the entire verbatim line when several dates share one description.
            yield day, part


def _match_people(text, p, kind, names):
    """Recognize named participants only. Never use company names as employee keys."""
    default = '高层' if kind == 'exec_visit' else '未标注'
    people = {n: dict(name=n, title=v.get('title', ''), level=v.get('level', default), known=True)
              for n, v in names.items() if len(n) >= 2 and n in text}
    # Remove explicit partner mentions before extracting the person beside them.
    aliases = sorted({alias for n in (p['name'], *p['aliases'])
                      for alias in (n, short_name(n), n.removesuffix('公司')) if len(alias) >= 2}, key=len, reverse=True)
    for alias in aliases:
        text = text.replace(alias, '◇')
    text = WHEN.sub('', text)
    if '◇' in text:
        text = text.split('◇', 1)[1]
    elif re.search('拜访|会见|接待|接洽|对接|补充|新增|与', text):
        text = re.split('拜访|会见|接待|接洽|对接|补充|新增|与', text, 1)[-1]
    elif not TITLE_START.search(text):
        return list(people.values())
    lead = re.split(r'[，,。；;\n（(/]|沟通|确认|关注|对接|开展|推动|一起|讨论|交流|对标|带队|拜访', text)[0]
    for part in re.split('[、和与]', lead):
        part = part.strip(' -:：')
        title, name = '', part
        if prefix := TITLE_START.match(part):
            title, name = prefix[1], part[prefix.end():]
        elif suffix := TITLE_END.search(part):
            title, name = suffix[1], part[:suffix.start()]
        name = name.strip(' -:：')
        if STOP.search(name) or not re.fullmatch(r'[\u3400-\u9fff]{2,4}', name):
            continue
        if not title and len(name) > 3:
            continue
        current = names.get(name, {})
        title = title or current.get('title', '')
        people[name] = dict(name=name, title=title, level=_level(title, current.get('level', default)),
                            known=bool(current))
    return list(people.values())[:20]


def people_names(contacts):
    return {p['name']: p for p in contacts if p.get('name')}


def quick_parse(model, body):
    text = ops_io._text(body.get('text'), 500)
    if len(text) < 4:
        raise ValueError('请写清伙伴和需要记录的内容')
    pid = body.get('pid')
    if pid is not None and (not isinstance(pid, str) or pid not in model.partners):
        raise ValueError('伙伴版本已更新，请刷新后再试')
    warnings = []
    scores = {}
    if pid:
        scores[pid] = 10_000
    for key, p in model.partners.items():
        for name in [p['name'], *p['aliases']]:
            for label in (name, short_name(name), name.removesuffix('公司')):
                if len(label) >= 2 and label in text:
                    scores[key] = max(scores.get(key, 0), len(label))
    chosen = sorted(scores, key=lambda k: -scores[k])
    if not chosen:
        if len(model.partners) > 1:
            warnings.append('请手动选择伙伴')
    elif not pid:
        if len(chosen) > 1 and scores[chosen[0]] == scores[chosen[1]]:
            warnings.append('存在同名或简称相近的伙伴，请手动核对')
        else:
            pid = chosen[0]
    p = model.partners.get(pid, dict(name='', aliases=[]))
    candidates = [dict(pid=k, name=model.partners[k]['name']) for k in chosen[:12]]
    if not pid and len(model.partners) == 1:
        pid = next(iter(model.partners))
        p = model.partners[pid]
    normalized = unicodedata.normalize('NFKC', text)
    d = list(dates(normalized, model.end.year))
    if not d and INVALID.search(re.sub(r'\d+[.]\d+\s*(?:万元|亿元|万|元|%)', '', normalized)):
        raise ValueError('日期无效，请按实际拜访日期填写')
    day = d[0][0] if d else model.as_of
    if not d:
        warnings.append('未读到具体日期，暂用数据截止日，请核对')
    if len(d) > 1:
        warnings.append('每次记录一个动作，请核对日期')
    if day > model.as_of:
        warnings.append('动作晚于截止日，请核对日期')
    kind = next((key for pattern, key in [
        ('联合拜访|一起拜访|联访|联合走访', 'joint_visit'), ('培训|赋能', 'training'), ('政策|解读', 'policy'),
        ('活动|论坛|沙龙|圈子', 'circle'), ('组织对接|对等|对接', 'org_link'),
        ('对标|比对', 'benchmark'), ('拜访|高层|会见|走访', 'exec_visit')] if re.search(pattern, text)), 'benchmark')
    ours = model.mentioned(text)
    if not model.demo and any(k not in model.directory for k in EMPLOYEE.findall(text)):
        warnings.append('文中有未匹配的我方工号，请核对人员台账或手动指定参与人')
    theirs = _match_people(text, p, kind, people_names(model.by_pid.get(pid, [])))
    note = re.search(r'(?:关注|关心|备注|负责)[:： ]*([^，,。\n]{1,150})', text)
    return dict(base=model.base, revision=model.meta['revision'], text=text, date=day, pid=pid or '', kind=kind, candidates=candidates,
                ours=ours, explicit_ours=bool(not model.demo and EMPLOYEE.search(text)), theirs=theirs, note=note[1] if note else '', kinds=KINDS,
                tags=[k for k in ('返点', '授权', '供货', '招标', '资质', '交付', '备货') if k in text], warnings=warnings)


def validate(model, body):
    def person(record):
        if not isinstance(record, dict):
            raise ValueError('请检查对方信息')
        name = ops_io._text(record.get('name'), 80)
        title = ops_io._text(record.get('title', ''), 100)
        level = record.get('level', '未标注')
        if not name or level not in LEVELS or re.search(r'[|\r\n]', name + title):
            raise ValueError('请检查对方姓名、职务和层级')
        return dict(name=name, title=title, level=level)
    pid = ops_io._text(body.get('pid'), 100)
    kind = ops_io._text(body.get('kind'), 80)
    if pid not in model.partners:
        raise ValueError('未找到这家伙伴，请核对当前版本')
    text = ops_io._text(body.get('text'), 500)
    note = ops_io._text(body.get('note', ''), 180)
    if not text:
        raise ValueError('请填写原始记录')
    record = dict(pid=pid, kind=kind, text=text, note=note)
    if kind == 'contact':
        record.update(person(body), phone=ops_io._text(body.get('phone', ''), 60))
    elif kind in ACTIONS:
        day = ops_io._date(ops_io._text(body.get('date'), 50))
        if day > model.as_of:
            raise ValueError(f'动作日期不能晚于本版截止日 {model.as_of}')
        ours, theirs = body.get('ours', []), body.get('theirs', [])
        if not isinstance(ours, list) or not isinstance(theirs, list) or max(len(ours), len(theirs)) > 20:
            raise ValueError('请检查参与人员，每方人数不超过 20 人')
        if any(not isinstance(v, str) or v not in model.directory for v in ours):
            raise ValueError('我方工号与当前人力台账不符，请重新整理')
        record.update(date=day, ours=list(dict.fromkeys(ours)), theirs=[person(p) for p in theirs])
    else:
        raise ValueError('请核对关键动作类型')
    return record
