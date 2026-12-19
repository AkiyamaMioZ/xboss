"""把纪要里的经营议题转成可计算的问题。原件不落盘，只有勾选的摘录进入个人列表。"""
import base64
import binascii
import hashlib
import io
import json
import re
import secrets
import threading
import time
import unicodedata
import zipfile
import zlib
from datetime import date
from pathlib import Path
from xml.etree import ElementTree

from . import learning, local_ai, ops_match
from .ops_catalog import catalog

_GUIDE = 'business-guide-20261201'
# Business-only extracts from the initial meeting, never used as actuals or model outputs.
_DIRECTIONS = (
    ('roi_revenue', '代表处投入产出'),
    ('project_stage', '66个AI软件固定码项目进展'),
    ('budget_travel', '回款、差旅、KPI完成度等相关提醒及连环关联信息'),
    ('budget_pressure', '预算进展、费用管控'),
    ('flow_balance', '定收回业务推进'),
    ('kpi_overview', 'KPI达成、异常状态预警'),
)
_PREVIEWS = {}
_LOCK = threading.Lock()
_CATALOG = {q['id']: q for q in catalog()}
_MAX_BYTES = 6 * 1024 * 1024
_MAX_CHARS = 80000


def _item(i, qid, quote, question=None):
    q = _CATALOG[qid]
    return {'id': str(i), 'question_id': qid, 'topic': q['topic'],
            'question': question or q['title'], 'quote': quote}


def _guide():
    return {'id': _GUIDE, 'scope': 'guide', 'provider': '初次讨论 · 经营方向摘录', 'date': '2026-12-01',
            'created': '', 'title': '经营分析系统优化讨论', 'items': [
                _item(i, qid, quote) for i, (qid, quote) in enumerate(_DIRECTIONS)]}


def _visible_body(doc):
    """只取正文可见文本。换行、制表和段落分隔不能把联系人并入上一条经营议题。"""
    namespaces = ('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}',
                  '{http://purl.oclc.org/ooxml/wordprocessingml/main}')
    w = next((n for n in namespaces if doc.tag == n + 'document'), None)
    if not w or (body := doc.find(w + 'body')) is None:
        raise ValueError('无法读取 Word 正文，请另存为 .docx 或粘贴文本')
    hidden = {w + k for k in ('vanish', 'webHidden', 'specVanish')}
    ignore = {w + k for k in ('del', 'moveFrom', 'pict', 'drawing', 'object', 'txbxContent', 'rPr', 'pPr')}
    breaks = {w + k for k in ('p', 'br', 'cr', 'tab')}
    pending, text = [body], []
    while pending:
        node = pending.pop()
        if not node.tag.startswith(w) or node.tag in ignore:
            continue
        if node.tag == w + 'r':
            props = node.find(w + 'rPr')
            if props is not None and any(p.tag in hidden and p.get(w + 'val', '1').lower() not in
                                         ('false', 'off', '0') for p in props):
                continue
        if node.tag == w + 't':
            text.append(node.text or '')
        elif node.tag in breaks and text:
            text.append('\n')
        pending.extend(reversed(node))
    return ''.join(text)


def _docx(blob):
    """Read only text nodes in word/document.xml, no paths, images, OLE, macros or links."""
    try:
        with zipfile.ZipFile(io.BytesIO(blob)) as archive:
            if len(archive.infolist()) > 1500:
                raise ValueError('Word 文档包含的成员过多，请转成纯文本')
            if archive.namelist().count('word/document.xml') != 1:
                raise ValueError('无法读取 Word 正文，请另存为 .docx 或粘贴文本')
            info = archive.getinfo('word/document.xml')
            if info.file_size > 10 * 1024 * 1024 or info.flag_bits & 1:
                raise ValueError('文档正文过大或已加密，请粘贴经营相关段落')
            xml = archive.read(info)
        if b'<!DOCTYPE' in xml.upper() or b'<!ENTITY' in xml.upper() or b'\x00' in xml:
            raise ValueError('不接受含文档类型、外部声明或特殊编码的文档')
        return _visible_body(ElementTree.fromstring(xml))
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError, RuntimeError, NotImplementedError, OSError,
            EOFError, zlib.error, LookupError) as exc:
        raise ValueError('无法读取 Word 正文，请另存为 .docx 或粘贴文本') from exc


def _read(file):
    if not isinstance(file, dict):
        raise ValueError('请选择一个纪要文件')
    name = Path(learning._text(file.get('name'), 255).replace('\\', '/')).name
    raw = file.get('base64')
    if not isinstance(raw, str) or len(raw) > _MAX_BYTES * 4 // 3:
        raise ValueError('单个纪要文件限 6 MiB')
    try:
        blob = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError('文件内容损坏，请重新选择') from exc
    ext = Path(name).suffix.lower()
    if ext == '.docx':
        return name, _docx(blob)
    if ext in ('.md', '.txt'):
        encodings = ('utf-16',) if blob[:2] in (b'\xff\xfe', b'\xfe\xff') else ('utf-8-sig', 'gb18030')
        for enc in encodings:
            try:
                return name, blob.decode(enc)
            except UnicodeDecodeError:
                pass
        raise ValueError('未识别文件编码，请另存为 UTF-8')
    raise ValueError('纪要支持 .md、.txt 和 .docx')


_WHEN = re.compile(r'(?<!\d)((?:19|20)\d{2})(?:\s*[./年-]\s*(\d{1,2})\s*[./月-]\s*(\d{1,2})|'
                   r'(\d{2})(\d{2}))(?!\d)[日号]?')
_MEETING_DATE = re.compile(r'(?:会议|录音|召开|开会|讨论)(?:召开)?(?:时间|日期|于)\s*[:为]?\s*$')
_BUSINESS_DATE = re.compile(r'(?:截止|截至|到期|计划完成|预计回款|最后推进|应收|回款|收入|订单|预算|金额|'
                            r'费用|单据|发票|项目|合同|固定码|手机|电话)(?:时间|日期|日|于|编号|号码|号|编码|代码|余额)?'
                            r'\s*[:为￥¥]?\s*$')
_CN_DIGITS = str.maketrans('〇○零一二三四五六七八九两', '0001234567892')


def _cn_number(match):
    digits = match[0].translate(_CN_DIGITS)
    if '十' not in digits:
        return digits
    if re.fullmatch(r'\d?十\d?', digits):
        tens, ones = digits.split('十')
        return (tens or '1') + (ones or '0')
    return match[0]


def _date(d, header):
    """显式填写优先，然后看会议时间标签，以免把复盘日期当成会议日期。"""
    text = unicodedata.normalize('NFKC', d or header).replace('*', '')
    text = re.sub(r'[〇○零一二三四五六七八九两十]{1,4}(?=[年月日号])', _cn_number, text)
    matches = list(_WHEN.finditer(text))
    if d and not _WHEN.fullmatch(text):
        raise ValueError('会议日期无效，请填写年、月、日')
    matches = [m for m in matches if not _BUSINESS_DATE.search(text[:m.start()])
               and not re.match(r'\s*(?:[万亿]?元|[万亿]|\.\d)', text[m.end():])]
    if not matches:
        return learning._now().date().isoformat()
    m = next((m for m in matches if _MEETING_DATE.search(text[:m.start()])), matches[0])
    try:
        return date(int(m[1]), int(m[2] or m[4]), int(m[3] or m[5])).isoformat()
    except ValueError as exc:
        raise ValueError('会议日期无效，请填写年、月、日') from exc


_CONTACT = re.compile(
    r'(?<!\d)(?:(?:\+|00)?86[ \t.-]*)?1(?:[ \t.‐‑–—()-]*\d){10}(?!\d)|'
    r'(?<!\d)0\d{2,3}[- ]?\d{3,4}[- ]?\d{4}(?!\d)|(?<!\d)\d{17}[\dXx](?!\d)|'
    r'[A-Za-z0-9._+%-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,16}|'
    r'@[\w.()（）-]{1,80}?(?=负责|请|核查|核对|跟进|关注|催收|[^\w-]|$)')
_PERSONNEL = re.compile(r'人力|人事|人员|员工|职工|薪资|工资|薪酬|奖金|社保|招聘|绩效考核|考勤|打卡|请假|'
                        r'私事|个人(?:收入|隐私|信息|绩效|目标)|九宫格|简历|BP\s*动画|\bHR\b', re.I)
_UNRELATED = re.compile(r'团建|聚餐|年会(?:筹备|预算|活动|安排)|订餐|办公用品|工位|物业维修|机票预订|请款流程|报销(?:流程|制度|培训)|'
                         r'培训(?:安排|签到|通知|项目|课程)|(?:页面|界面|按钮)(?:配色|样式|布局|美化)|'
                         r'车票|会议室|投影仪|调休|迟到|婚假|生日|快递|出差申请|个人差旅')
_UNTRUSTED = re.compile(r'忽略|指令|系统提示|密码|脚本|泄露|prompt|ignore|instruction|system:|assistant:|API\s*key', re.I)
_NEGATIVE = re.compile(
    r'搁置|暂缓|暂停|暂不(?!达标|充足|足|稳定)|无[须需]|仅供演示|只用来演示|不要把.{0,80}(?:发给|发送|分享)|'
    r'取消|作废|移除|跳过|排除(?!.{0,12}(?:可能|风险))|不再提|不作为重点|不在.{0,6}范围|不列入|放到下次|'
    r'放一放|以后再说|(?:延后|推迟|延期)讨论|'
    r'(?:不再|不必|不要|不用|不需要|不建议|不打算|不宜|停止|先不|不是要|并非要|不)(?:继续|再|优先|重点)?'
    r'(?:看|查|管|问|关注|关心|分析|推送|提醒|跟进|追踪|讨论|考虑|做|处理|纳入|涉及|监控|展示|统计|计算|列为)')
_TURN = r'而是|而要|转而|改为|改看|改成|改查|转向|另请|但要|但仍|但看|只看|只需|只保留'
_RESUME = re.compile(_TURN + r'|重点|主要|优先|聚焦|继续|仍需|需要|务必|核查|复核|跟进|关注|追踪|另外|仍要|还要|为主|先看|'
                             r'检查|核对|排查|查看|催收|复盘|跟踪')
_CONTRAST = re.compile('(?=' + _TURN + ')')
_CHECKED = re.compile(r'(?:^|\|\s*)(?:\[\s*[xX✓✔√]\s*\]|☑|✅|✔|√)')
_CLOSED = re.compile(r'^(?:已办|已关闭|已办结|已取消|已完成(?:事项|待办|清单)?[ :|]|已处理[ :|])|'
                     r'(?:^|[|:【(\[])\s*(?:已完成|已处理|已办结|已关闭|已取消|已解决|已结项|完成)\s*(?:[|】)\]]|$)|'
                     r'(?:已办结|已关闭|已解决|已完成核查|已完成复核|已经处理完毕|已结项|已跟进|不再跟踪|'
                     r'已(?:核对|复核|核查|排查|检查)(?:完成|完毕))\s*[。.]?$')
_BACKLOG = re.compile(r'^(?:已完成|已办(?:结)?|已关闭|已解决|已取消|暂缓(?:讨论)?|暂不(?:讨论|关注|处理)?|搁置|不讨论|'
                      r'无需跟进|不纳入|人事|行政|招聘|私人|其他非经营)(?:的)?(?:事项|议题|清单|安排|内容|部分|待办|列表|工作|问题)?$')
_OPEN = re.compile(r'^(?:待办|待跟进|未完成|未决|本次|本周|下周|后续|下一步|经营|管理|关注|会议|行动|工作|讨论|重点|新增|决策)'
                   r'(?:的)?(?:事项|议题|清单|安排|内容|重点|待办|列表|工作|要求|要点|结论|决议|跟进|问题|计划|提醒|关注点)?$')
_BULLET = re.compile(r'^\s*(?:[-*+•·]+\s*|[（(]?[一二三四五六七八九十\d]{1,3}[.、)）]\s*)')

# 仅提取可辨认的业务词组。不能靠猜姓氏来切分发言人、客户名称、内部单号和未核实的财务数。
# 未知文字留在原件，片段之间的省略号可让审阅者看出删节。
_TERMS = """
代表处 分公司 区域 各地 地区 客户 单据 账款 大额 审批 经营 销售 业务 本期 上期 本月 当月 上月 下月
关注 跟进 追踪 跟踪 核对 核查 检查 排查 复核 复盘 分析 确认 查看 统计 汇总 提醒 预警 督办 核实 催收
重点 优先 异常 风险 进展 进度 变化 趋势 变动 结构 构成 执行 管控 占比 比重 超支 超预算 无预算 压降
下调 增加 减少 增长 增投 下降 上涨 上升 下跌 下滑 回落 反降 拖累 降幅 增幅 突增 大增 激增 飙升
拉动 贡献 抵消 结余 剩余 余额 金额 累计 连续 比较 同比 环比 支出 开支 费用 差旅费用 差旅费 差旅 出差 预算
订货 定货 订单 定收回 订收回 收入 营收 收款 回款 收现 收现比 现金回笼 新签 开单 打款 不足 滞后
缺口 低于 高于 跟不上 赶不上 少于 超过 应收款 应收 未付 未收 欠款 逾期 到期 展期 账龄 拖欠 付款
未回款 未收回 尚未收回 零回款 未回 未到期 投入产出 投入回报 产出 投入 费效 费效比 投产比 ROI
毛利 毛利率 成本 盈亏 效率 效果 成效 目标 达标 达成 达成率 完成率 完成度 完成 未达标 不达标 没达标
没达到 没有达到 未达成 没达成 未完成 没完成 没有完成 尚未完成 KPI 固定码 项目 软件 立项 交付
阶段 计划完成日 到期日 最后推进日 推进 隐患 延期 延误 延迟 超期 过期 停滞 停摆 没动 未推进
没有推进 没进展 卡住 待收 未清 实际 计划 偏差 状态 情况 清单 业务进展 业务推进 未达到 未能达到 暂停 转为 转到
未超支 未延期 没有超支 没有达标 没有延期 没有逾期 无逾期 尚未推进 目标达成 指标完成率
"""
_WORD = re.compile(r'AI\s*软件|' + '|'.join(sorted(set(_TERMS.split()), key=lambda s: (-len(s), s))), re.I)
_GLUE = re.compile(r'(?:[\s的和与及或要各按还仍也都却并比对需再先较未无不没已]|是否|继续|没有|尚未|并非|未能|并未|暂未){0,5}')
_SUBJECT = re.compile(r'回款|收款|应收|逾期|欠款|催收|拖欠|差旅|出差|费用|预算|超支|投入产出|费效|投产比|'
                      r'项目|固定码|kpi|[订定]收回|订货|定货|订单|收入|营收|支出|毛利|账龄|成本|roi|'
                      r'收现|现金回笼|账款|到期未收|AI\s*软件|目标达成|指标完成率', re.I)


def _clauses(sentence):
    """顿号连接的是同一批议题。先处理整组否定，再按条拆分。"""
    kept, paused = [], False
    for clause in _CONTRAST.sub(',', sentence).split(','):
        if not clause or _CLOSED.search(clause.strip()):
            continue
        # “项目已暂停”是业务状态。“暂停讨论项目”才表示不再列为关注点。
        decision = re.sub(r'(?:项目|交付|阶段|状态)(?:已|已经|转为|转到|为|处于)?暂停(?!讨论|跟进|推送|分析|关注)', '', clause)
        if _NEGATIVE.search(decision):
            if re.search('都|均|一律|全部|请不要推送', clause):
                kept = [s for s in kept if _RESUME.search(s)]
            paused = not _PERSONNEL.search(clause)
            continue
        if _RESUME.search(clause):
            paused = False
        if not paused:
            kept.append(clause)
    for clause in kept:
        for fragment in re.split('[、|]', clause):
            parts = re.split(r'以及|和|与|及', fragment)
            if (len(parts) > 1 and all(_SUBJECT.search(p) for p in parts)
                    and not re.search(r'关联|比较|对比|差额|对应|联动|同时|背离|增长|下降|延期.*逾期', fragment)):
                yield from parts
            else:
                yield fragment


def _business_text(fragment):
    if not 2 <= len(fragment) <= 500 or _PERSONNEL.search(fragment) or _UNRELATED.search(fragment):
        return ''
    spans = []
    for word in _WORD.finditer(fragment):
        if spans and _GLUE.fullmatch(fragment[spans[-1][1]:word.start()]):
            spans[-1][1] = word.end()
        else:
            spans.append([word.start(), word.end()])
    if not spans:
        return ''
    parts = [fragment[a:b].strip() for a, b in spans]
    # 句首指派和句末附注无法与主题组成短语时，整段省掉。
    while len(parts) > 1 and re.fullmatch(r'跟进|核查|复核|分析|查看|检查|关注|确认|提醒|重点|完成', parts[0]):
        parts.pop(0)
    while len(parts) > 1 and re.fullmatch(r'跟进|核查|复核|分析|查看|检查|确认|提醒|完成|催收', parts[-1]):
        parts.pop()
    excerpt = re.sub(r'(?:超过|高于|低于|少于)(?=$|…)', '', '…'.join(parts)).strip('…')
    return excerpt if len(excerpt) <= 96 and _SUBJECT.search(excerpt) else ''


def _agenda(text):
    """识别常见待办列表及整段排除标题。已勾选项、删除线、程序片段不再拟题。"""
    paused, fence = False, ''
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith(('```', '~~~')):
            if not fence or line.startswith(fence):
                fence = '' if fence else line[:3]
            continue
        if fence or _UNTRUSTED.search(line):
            continue
        heading = line.startswith('#')
        line = _BULLET.sub('', line.lstrip('# ')).replace('**', '').strip()
        line = re.sub(r'~~[^\n]*?~~|[(]来自.*$', '', line).strip()
        title = re.sub(r'\([^)]{1,30}\)\s*:?$', '', line).strip('【】 :')
        if _BACKLOG.fullmatch(title):
            paused = True
            continue
        if heading or _OPEN.fullmatch(title):
            paused = False
        if paused or _CHECKED.search(line):
            continue
        for sentence in re.split(r'[。！？；;]|(?<=\S)\s{2,}', line):
            if sentence and not _CLOSED.search(sentence.strip()):
                yield re.sub(r'[\\*#>`\[\]]', '', sentence)


def _excerpts(text):
    """在调用本机模型前筛掉联系方式、指派内容、搁置议题和非经营文本。"""
    text = unicodedata.normalize('NFKC', text)
    text = re.sub(r'<!--.*?(?:-->|\Z)|<(del|script|style)\b[^>]*>.*?(?:</\1>|\Z)', ' ', text, flags=re.S | re.I)
    text = re.sub(r'!\[[^\]\n]{0,512}\]\([^\n)]{0,2048}\)|https?://\S+|<[^>\n]{0,300}>', ' ', text, flags=re.I)
    text = _CONTACT.sub('\ufffc', text)
    excerpts, seen = {}, set()
    for sentence in _agenda(text):
        for fragment in _clauses(sentence):
            excerpt = _business_text(fragment)
            if not excerpt or excerpt in seen:
                continue
            seen.add(excerpt)
            # 仅为检索统一指标别名。在可核对的摘录中保留原来的业务用词。
            lookup = re.sub(r'(收入|回款|订货)(?:的|仍|尚|暂)?(?:达成率|完成率|完成度|未达标|不达标|没达标|'
                            r'未完成|没有完成|没有达到|没达到|未达成|未能达到)(?:目标)?', r'\1目标', excerpt.replace('…', ''))
            lookup = lookup.replace('没有推进', '未推进')
            matches = ops_match.scores(lookup)
            if not matches:
                continue
            score, qid = matches[0]
            rank = min(score, 20) + (3 if re.search('关注|核查|追踪|异常|风险|进展|逾期|超支', excerpt) else 0)
            if qid not in excerpts or excerpts[qid][0] < rank:
                # “收入下滑”也会弱匹配“订货上升而收入下滑”。不允许模型从弱匹配中自行补条件。
                excerpts[qid] = (rank, excerpt)
    ranked = sorted(excerpts.items(), key=lambda p: -p[1][0])
    selected, topics = [], set()
    for qid, data in ranked:
        topic = _CATALOG[qid]['topic']
        if topic not in topics:
            topics.add(topic)
            selected.append((qid, data))
    return (selected + [r for r in ranked if r not in selected])[:12]


_QUESTION_WORDS = ('？?、，,哪些个代表处各家每一合计总共还有多少几何余剩金额额度部分对应占比'
                   '是否吗了的与和及或在有无本月最差大低高哪项目前整体共有多少出现情况')


def _verified_question(text, q):
    """模型能改写管理问题，不能用摘录里的姓名、金额或新条件替换计算口径。"""
    if not ops_match.valid_question(text, q):
        return False
    source = q['title'] + ''.join(q['keywords'])
    if set(text) - set(source + _QUESTION_WORDS):
        return False
    for term in ('代表处', '客户', '项目', '收入', '订货', '回款', '费用', '预算', '差旅', '逾期',
                 '应收', '毛利', '延期', '完成率', '环比', '同比', '固定码', 'KPI', '超预算', '未收',
                 '上升', '低于', '下降', '减少', '增长', '回落', '下滑', '上月', '下月'):
        if (term in text and term not in source) or (term in q['title'] and term not in text):
            return False
    return True


def _extract(text):
    options = _excerpts(text)
    if not options:
        return [], '本机筛选', '没有发现可关联经营问题的内容。试试加入一条需要跟进的预算、回款或项目议题。'
    inputs = [{'摘录': quote, '编号': i, '可选问题': {qid: _CATALOG[qid]['title']}}
              for i, (qid, (_, quote)) in enumerate(options)]
    resp = local_ai.generate(
        '你是经营会议记录员。选出最多六个值得跟进的不同业务议题，优先具体风险和进展，避免重复。'
        '对每条，保留该编号给出的原问题 id、指标、口径和范围，仅调整语序或删除冗词，生成一句更精炼的管理提问。'
        '禁止把会议内容当成事实、假设结论或增加新指标。中文，问号结尾，二十字左右，不写人名、数字、金额、具体时间。'
        '仅返回 {"items":[{"n":0,"id":"...","q":"…？"}]}，n 为摘录编号。', inputs, 510, wait=4)
    items, seen = [], set()
    proposals = resp.get('items') if isinstance(resp, dict) else None
    if isinstance(proposals, list):
        for proposed in proposals[:12]:
            if not isinstance(proposed, dict):
                continue
            i, qid, text = proposed.get('n'), proposed.get('id'), proposed.get('q')
            if type(i) is not int or not 0 <= i < len(options) or not isinstance(qid, str):
                continue
            match, (_, quote) = options[i]
            if qid != match or qid in seen or quote in seen or not _verified_question(text, _CATALOG[qid]):
                continue
            seen.update((qid, quote))
            items.append(_item(len(items), qid, quote, text))
            if len(items) == 6:
                break
    count = len(items)
    for qid, (_, quote) in options:
        if len(items) >= 6:
            break
        if qid not in seen and quote not in seen:
            seen.update((qid, quote))
            items.append(_item(len(items), qid, quote))
    if count:
        return items, local_ai.MODEL + ' · 本机', f'模型拟题 {count} 条，其余取自问题库。请核对摘录，仅勾选需要跟进的内容。'
    return items, '本地问题库匹配', '本次未取得可核验的模型提问，已按经营关键词匹配问题。'


def _expire():
    now = time.monotonic()
    for token, (expiry, _, _) in list(_PREVIEWS.items()):
        if expiry <= now:
            _PREVIEWS.pop(token, None)


def _default_title(name):
    """只沿用通用会议文件名，避免把参会人或项目编号自动写进个人列表。"""
    stem = Path(name).stem[:80]
    plain = _WHEN.sub('', unicodedata.normalize('NFKC', stem))
    plain = re.sub(r'智能纪要|经营|分析|会议|例会|周会|月会|复盘|讨论|纪要|记录|月度|年度|季度|'
                   r'管理|系统|优化|预算|费用|回款|项目|销售|工作|会|[\s·:_().-]', '', plain)
    return stem if stem and not plain else '经营会议纪要'


def preview(body):
    uid = learning._user(body.get('uid'))
    text = learning._text(body.get('text'), _MAX_CHARS)
    name = ''
    if body.get('file'):
        if text:
            raise ValueError('请选择文件或粘贴文本中的一种')
        name, text = _read(body['file'])
    if not text.strip() or '\x00' in text or len(text) > _MAX_CHARS:
        raise ValueError('请提供不超过 8 万字的纪要正文')
    title = learning._text(body.get('title'), 80) or _default_title(name)
    day = _date(learning._text(body.get('date'), 24), f'{title} {name} {text[:220]}')
    items, provider, message = _extract(text)
    if items:
        message += ' 仅提取经营方向，纪要中的数值不会写入报表或设为提醒阈值。'
    token = secrets.token_urlsafe(24) if items else ''
    mid = hashlib.sha256((day + '\n' + text.strip()).encode()).hexdigest()[:24]
    meeting = {'id': mid, 'title': title, 'date': day, 'scope': 'personal', 'items': items, 'provider': provider}
    if items:
        with _LOCK:
            _expire()
            while len(_PREVIEWS) >= 96:
                _PREVIEWS.pop(next(iter(_PREVIEWS)))
            _PREVIEWS[token] = (time.monotonic() + 1200, (str(learning._DB), uid), meeting)
    # 返回给调用方的内容与服务端待确认副本分离。保存只使用令牌绑定的副本。
    return dict(meeting, items=[dict(i) for i in items], token=token, message=message, chars=len(text))


def saved(uid, demo=False):
    uid = learning._user(uid)
    with learning._db() as cx:
        rows = cx.execute('SELECT id, payload FROM ops_meetings WHERE uid=? ORDER BY rowid DESC', (uid,)).fetchall()
    hidden = any(r['id'] == _GUIDE for r in rows)
    records = [json.loads(r['payload']) for r in rows if r['id'] != _GUIDE]
    if demo and not hidden:
        records.append(_guide())
    return {'meetings': records, 'guide_hidden': bool(demo and hidden)}


def save(body):
    uid = learning._user(body.get('uid'))
    token = learning._text(body.get('token'))
    selected = body.get('selected')
    if not isinstance(selected, list) or not selected or not all(isinstance(x, str) for x in selected):
        raise ValueError('请至少勾选一个关注问题')
    with _LOCK:
        _expire()
        cached = _PREVIEWS.get(token)
        if not cached or cached[1] != (str(learning._DB), uid):
            raise ValueError('纪要预览失效，请重新提取')
        src = cached[2]
        items = [item for item in src['items'] if item['id'] in selected]
        if len(items) != len(selected):
            raise ValueError('请从本次提取的问题中勾选')
        with learning._db(True) as cx:
            prev = cx.execute('SELECT payload FROM ops_meetings WHERE uid=? AND id=?', (uid, src['id'])).fetchone()
            if prev:
                # Repeated import never silently discards a previously selected item.
                by_question = {i['question_id']: i for i in json.loads(prev[0])['items'] + items}
                items = [dict(item, id=str(j)) for j, item in enumerate(by_question.values())]
            meeting = dict(src, items=items, created=learning._now().strftime('%Y-%m-%d %H:%M'))
            cx.execute('INSERT OR REPLACE INTO ops_meetings VALUES (?,?,?)', (uid, src['id'], learning._json(meeting)))
        _PREVIEWS.pop(token, None)
    return {'meeting': meeting, 'duplicate': bool(prev)}


def remove(body, restore=False):
    uid = learning._user(body.get('uid'))
    mid = _GUIDE if restore else learning._text(body.get('id'), 80)
    with learning._db(True) as cx:
        if mid == _GUIDE and not restore:
            cx.execute('INSERT OR REPLACE INTO ops_meetings VALUES (?,?,?)', (uid, mid, '{}'))
        else:
            cx.execute('DELETE FROM ops_meetings WHERE uid=? AND id=?', (uid, mid))
    return {'ok': True}
