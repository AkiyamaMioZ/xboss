"""经营数据的输入契约、无依赖工作簿转换及整批质量检查。"""
import base64
import calendar
import csv
import io
import json
import posixpath
import re
import unicodedata
import zipfile
import zlib
from collections import Counter
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape

LIMITS = dict(files=12, bytes=12 * 1024**2, rows=50000, ttl=900)
UNITS = {'元': 100, '万元': 1000000, '亿元': 10000000000, '千元': 100000, '分': 1}
STAGES = ('商机', '立项', '签约', '交付', '验收', '完成', '暂停')
KEYS = {'ledger': 'office', 'projects': 'code', 'receivables': 'invoice'}
_MONEY = '月发生额，默认人民币元'
_FIELDS = {
    'period': ('会计期', 'period', '如 202611 或 2026-11', '会计期间 会计月 会计月份 会计年月 月份 年月 账期 期间 月度 报告期 月 报表月份 报表日期 业务月份 统计月份 日期 month'),
    'office': ('代表处', 'text', '不同表使用一致的全称', '代表处名称 所属代表处 区域 区域名称 大区 业务区域 办事处 办事处名称 分公司 rep_office'),
    'budget': ('费用预算', 'money', _MONEY, '可用费用预算 可用预算 预算 预算金额 月预算 当月预算 费用预算额 费用预算金额'),
    'expense': ('实际费用', 'money', _MONEY, '费用 实际支出 已用费用 费用发生额 费用合计 费用金额 费用总额 实际开支 预算执行额 费用支出 expenses'),
    'travel': ('差旅费', 'money', '实际费用中的差旅支出', '差旅 差旅费用 差旅支出 差旅费金额 其中差旅 其中差旅费 travel_expense'),
    'orders': ('订货额', 'money', _MONEY, '订货 定货 订单 订单额 订货金额 订单金额 新增订货 实际订货 实际订货额 签单额 新签额 订货达成 订货实际 订货实际额 bookings'),
    'revenue': ('收入', 'money', _MONEY, '营业收入 营收 销售收入 收入额 确认收入 收入金额 实际收入 实际营收 收入达成 收入实际 收入实际额 销售额'),
    'cash': ('回款', 'money', _MONEY, '回款额 收款额 回款金额 收款 实际回款 实际回款额 销售回款 回款达成 回款实际 回款实际额 collections'),
    'order_target': ('订货目标', 'money', '当月订货目标', '订单目标 定货目标 订货计划 订货KPI 订货目标额 目标订货额 订货指标 签单目标 orders_target'),
    'revenue_target': ('收入目标', 'money', '当月收入目标', '收入计划 收入KPI 收入目标额 目标收入 收入指标 销售目标 营收目标'),
    'cash_target': ('回款目标', 'money', '当月回款目标', '回款计划 回款KPI 回款目标额 目标回款 目标回款额 回款指标 收款目标 collections_target'),
    'gross_profit': ('毛利', 'money', '当月毛利额，可为负', '毛利额 毛利润 毛利金额 销售毛利 实际毛利'),
    'code': ('固定码', 'text', '同月全表唯一，建议文本格式', '项目固定码 项目号 项目编号 项目编码 项目代码 AI软件固定码 project_code'),
    'name': ('项目名称', 'text', '重点项目简称', '销售项目名称 项目名 项目 项目全称 project_name'),
    'customer': ('客户', 'text', '同一客户使用相同名称', '客户名 客户名称 最终客户 最终客户名称 甲方 单位名称 开票客户 customer_name'),
    'stage': ('阶段', 'stage', '、'.join(STAGES), '项目状态 项目阶段 当前阶段 所处阶段 状态 进展阶段 status'),
    'progress': ('完成度', 'progress', '0 至 100 或百分比，如 68%', '进度 进度百分比 完成率 项目进度 完成比例 当前进度 项目完成度'),
    'plan_date': ('计划完成日', 'date', '如 2026-12-31', '计划日期 计划完成日期 计划完工日期 预计完成日 预计完成日期 计划完成时间 计划交付日 计划交付日期'),
    'updated': ('最后推进日', 'date', '不晚于当月最后一天', '最后更新时间 最近推进日期 最近推进日 最后推进日期 更新日期 更新时间 最后更新日 最后更新日期 最近跟进日 最新进展日期 updated_at'),
    'risk': ('风险', 'text', '已核实无风险可填“无风险”，尚未核实请留空', '风险描述 风险说明 已知风险 风险点 风险事项 风险原因 阻塞事项'),
    'invoice': ('单据号', 'text', '同月全表唯一，建议文本格式', '发票号 发票号码 发票编号 单据编号 应收编号 应收单号 应收单据号 账单号 invoice_no'),
    'paid': ('累计已收', 'money', '截至月末已收金额，未收请填 0', '累计已收金额 已收 已收款 已收金额 已收款金额 已回款 已回款额 已回款金额 累计收款 累计回款 累计回款额 累计实收金额'),
    'due': ('到期日', 'date', '合同约定到期日，如 2026-12-31', '应收到期日 到期日期 到期时间 应收日期 约定回款日 约定付款日 应回款日期 due_date'),
    'project': ('关联固定码', 'text', '可选，关联同月项目固定码', '项目编码 关联项目 关联项目固定码 项目固定码 固定码 关联项目编号 项目编号 project_code'),
}
_TABLES = {
    'ledger': ('代表处月度经营', 'period office budget expense travel orders revenue cash order_target revenue_target cash_target gross_profit',
               'period office', '经营 经营表 月度经营 经营台账 经营月报 预算费用 代表处月报 订收回 KPI'),
    'projects': ('重点项目', 'period office code name customer stage amount progress plan_date updated risk',
                 'period office code', '项目 AI软件固定码 固定码项目 项目进展 项目台账 固定码 重点项目月末快照 project'),
    'receivables': ('重点应收', 'period office invoice customer amount paid due project',
                    'period office invoice amount paid due', '应收 应收款 应收台账 应收明细 应收账款 重点应收月末快照 receivable'),
}
_AMOUNT = {
    'projects': ('项目额', 'money', '项目总额，默认人民币元', '金额 合同金额 合同额 项目金额 项目总额 项目合同额'),
    'receivables': ('应收原值', 'money', '应收原始金额，默认人民币元', '金额 原值 票面金额 应收 应收额 应收金额 开票金额 发票金额 应收总额'),
}


def _field(table, key):
    return _AMOUNT[table] if key == 'amount' else _FIELDS[key]


def _schema(table):
    label, keys, required, _ = _TABLES[table]
    fields = []
    for key in keys.split():
        title, kind, hint, _ = _field(table, key)
        fields.append(dict(key=key, label=title, type=kind, hint=hint, required=key in required.split()))
    return dict(label=label, fields=fields)


SCHEMA = {t: _schema(t) for t in _TABLES}
COLUMNS = {t: [f['key'] for f in s['fields']] for t, s in SCHEMA.items()}


def month_end(period):
    year, month = int(period[:4]), int(period[4:])
    return date(year, month, calendar.monthrange(year, month)[1])


# 标准 OOXML，不依赖安装 Excel。第一行是可直接映射的表头，行号也是核对证据的行号。
_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
_DEMO_MARKER = 'xBossDemoV5'
_STYLES = f"""<styleSheet xmlns="{_NS}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;[Red](#,##0.00);0.00"/></numFmts>
<fonts count="3">
<font><sz val="11"/><color rgb="FF152737"/><name val="等线"/></font>
<font><b/><sz val="11"/><color rgb="FFE7F2F5"/><name val="等线"/></font>
<font><b/><sz val="11"/><color rgb="FFFFCE89"/><name val="等线"/></font>
</fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF102B42"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>"""


def _worksheet(table, rows, color):
    fields = SCHEMA[table]['fields']
    columns, rules, headers, data = [], [], [], []
    for i, field in enumerate(fields):
        key, kind, label = field['key'], field['type'], field['label']
        letter = chr(65 + i)
        if kind == 'money':
            label += '（元）'
        elif kind == 'progress':
            label += '（%）'
        width = {'risk': 35, 'name': 32, 'customer': 24, 'office': 18, 'invoice': 21}.get(
            key, 21 if kind == 'money' else 18)
        style = 3 if kind == 'money' else 0 if kind == 'progress' else 4
        columns.append(f'<col min="{i+1}" max="{i+1}" width="{width}" style="{style}" customWidth="1"/>')
        title = ('必填 · ' if field['required'] else '可选 · ') + label
        hint = field['hint'] + ('。本行至少填写一项金额。' if table == 'ledger' and key == 'office' else '')
        rule = (f'allowBlank="1" showInputMessage="1" promptTitle="{title}" prompt="{hint}" '
                f'sqref="{letter}2:{letter}{LIMITS["rows"]+1}"')
        if kind == 'stage':
            rules.append(f'<dataValidation type="list" {rule}><formula1>"{",".join(STAGES)}"</formula1></dataValidation>')
        else:
            rules.append(f'<dataValidation type="none" {rule}/>')
        headers.append(f'<c r="{letter}1" t="inlineStr" s="{2 if field["required"] else 1}"><is><t>{label}</t></is></c>')
    for j, row in enumerate(rows, 2):
        cells = []
        for i, field in enumerate(fields):
            value = row[field['key']]
            if value is None:
                continue
            address = chr(65 + i) + str(j)
            if field['type'] == 'money':
                cells.append(f'<c r="{address}" s="3"><v>{Decimal(value) / 100:.2f}</v></c>')
            elif field['type'] == 'progress':
                cells.append(f'<c r="{address}"><v>{value}</v></c>')
            else:
                cells.append(f'<c r="{address}" t="inlineStr" s="4"><is><t>{escape(str(value))}</t></is></c>')
        data.append(f'<row r="{j}">{"".join(cells)}</row>')
    area = f'A1:{chr(64+len(fields))}{1+len(rows)}'
    return f"""<worksheet xmlns="{_NS}">
<sheetPr><tabColor rgb="{color}"/></sheetPr><dimension ref="{area}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="1">
<pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/>
</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="21"/><cols>{''.join(columns)}</cols>
<sheetData><row r="1" ht="33" customHeight="1">{''.join(headers)}</row>{''.join(data)}</sheetData>
<autoFilter ref="{area}"/><dataValidations count="{len(rules)}">{''.join(rules)}</dataValidations>
</worksheet>"""


def workbook(tables=None):
    out = io.BytesIO()
    sheets, types, rels = [], [], []
    rel = 'http://schemas.openxmlformats.org/package/2006/relationships'
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
    colors = ('FF29CAB7', 'FFFFC580', 'FFEF8575')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        def put(path, xml):
            archive.writestr(path, (_XML + xml).encode('utf-8'))
        for i, (t, spec) in enumerate(SCHEMA.items(), 1):
            path = f'worksheets/sheet{i}.xml'
            sheets.append(f'<sheet name="{spec["label"]}" sheetId="{i}" r:id="rId{i}"/>')
            rels.append(f'<Relationship Id="rId{i}" Type="{_RELS}/worksheet" Target="{path}"/>')
            types.append(f'<Override PartName="/xl/{path}" ContentType="{mime}.worksheet+xml"/>')
            put('xl/' + path, _worksheet(t, tables[t] if tables else [], colors[i-1]))
        marker = f'<definedNames><definedName name="{_DEMO_MARKER}" hidden="1">1</definedName></definedNames>' if tables else ''
        put('xl/workbook.xml', f'<workbook xmlns="{_NS}" xmlns:r="{_RELS}"><sheets>{"".join(sheets)}</sheets>{marker}</workbook>')
        put('xl/styles.xml', _STYLES)
        put('xl/_rels/workbook.xml.rels', f'<Relationships xmlns="{rel}">{"".join(rels)}'
            f'<Relationship Id="styles" Type="{_RELS}/styles" Target="styles.xml"/></Relationships>')
        put('_rels/.rels', f'<Relationships xmlns="{rel}"><Relationship Id="rId1" '
            f'Type="{_RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        put('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            f'<Override PartName="/xl/workbook.xml" ContentType="{mime}.sheet.main+xml"/>'
            f'<Override PartName="/xl/styles.xml" ContentType="{mime}.styles+xml"/>{"".join(types)}</Types>')
    return out.getvalue()


# 输入只在内存中解析。压缩包成员不落盘，不执行公式或访问任何关系目标网址。
_MAX_COLUMNS = 128
_MAX_SHEETS = 48
_MAX_INFLATED = 64 * 1024**2
_XML_LIMIT = 8 * 1024**2
_MAX_ISSUES = 30


class _Invalid(str):
    """保留单元格错误的具体位置。未选中列里的公式不影响其它列。"""


class _ExcelNumber(str):
    """只对 XLSX 数值格识别办公软件产生的浮点尾差，文本和 JSON 不做近似。"""


_BOOK_ERRORS = (zipfile.BadZipFile, KeyError, TypeError, OSError, ET.ParseError,
                EOFError, NotImplementedError, zlib.error)


def _xml(book, name, limit=_XML_LIMIT):
    member = book.getinfo(name)
    if member.file_size > limit:
        raise ValueError('Excel 表过大，请删除空白区域、图像后重试')
    raw = book.read(member)
    if b'\x00' in raw or re.search(br'<!\s*(DOCTYPE|ENTITY)\b', raw, re.I):
        raise ValueError('工作簿包含不支持的 XML 声明')
    return raw


def _fragments(raw, tag):
    for _, node in ET.iterparse(io.BytesIO(raw)):
        if node.tag.rsplit('}', 1)[-1] == tag:
            yield node
            node.clear()


def _rich(node):
    # 仅拼接实际文本，不混入拼音注音。
    return ''.join(t.text or '' for el in node if el.tag.endswith('}t') or el.tag.endswith('}r')
                   for t in ([el] if el.tag.endswith('}t') else el.findall('{*}t')))


def _styles(book):
    if 'xl/styles.xml' not in book.namelist():
        return []
    root = ET.fromstring(_xml(book, 'xl/styles.xml'))
    codes = {int(el.get('numFmtId')): el.get('formatCode', '')
             for el in root.findall('./{*}numFmts/{*}numFmt')}
    styles = []
    for el in root.findall('./{*}cellXfs/{*}xf'):
        num = int(el.get('numFmtId', '0'))
        display = _plain(codes.get(num, ''))
        code = re.sub(r'"[^"]*"|\[[^\]]*\]|\\.', '', display)
        # [$-409] 是区域格式，[$¥-804] 是人民币格式，[$$-409] 才带美元符号。
        currency = re.sub(r'\[\$([^\]-]*)(?:-[^\]]+)?\]', r'\1', display)
        # 自定义格式可以把单位写在数字之后，如 0.00"万" 和 0"分"。
        # 先统一全称和简称，再判断各段格式的单位是否冲突。
        unit_text = re.sub(r'["\\\s]', '', currency)
        units = {_EXTRA_UNITS.get(u, u) for u in _FORMAT_UNITS.findall(unit_text)}
        if _UNSUPPORTED_UNIT.search(currency) or _UNSUPPORTED_UNIT.search(unit_text):
            styles.append(_Invalid('Excel 数值格式含外币或不支持的单位，请先换算为人民币'))
        elif len(units) > 1 or re.search(r'[0#?],+(?![0#?,])', code):
            styles.append(_Invalid('Excel 自定义格式含缩放或多种单位，请先核对原值和单位'))
        elif num in (9, 10) or '%' in code:
            styles.append('%')
        elif 14 <= num <= 17 or num == 22 or 27 <= num <= 36 or 50 <= num <= 58 or re.search('[yd]', code):
            styles.append('date')
        elif units:
            styles.append(units.pop())
        elif re.fullmatch('0{2,30}', code):
            styles.append(code)
        else:
            styles.append('')
    return styles


def _cell(cell, shared, styles, epoch1904):
    if cell.find('{*}f') is not None:
        return _Invalid('公式格请先复制并粘贴为值，系统不执行公式')
    kind = cell.get('t', 'n')
    if kind == 'inlineStr':
        node = cell.find('{*}is')
        return _rich(node) if node is not None else ''
    value = cell.findtext('{*}v', '')
    if kind == 'e':
        return _Invalid('Excel 错误值，请先修正')
    if not value:
        return ''
    try:
        if kind == 's':
            if not value.isdecimal():
                raise ValueError
            return shared[int(value)]
        if kind in ('str', 'd'):
            return value
        if kind != 'n':
            return _Invalid('不支持的单元格类型，请改为文本或数字')
        number = Decimal(value)
        if not number.is_finite() or abs(number.as_tuple().exponent) > 40 or len(value) > 60:
            raise ValueError
        index = int(cell.get('s', '0'))
        if index < 0:
            raise ValueError
        fmt = styles[index] if index or styles else ''
        if isinstance(fmt, _Invalid):
            return fmt
        if fmt == 'date':
            serial = int(number)
            if number < 0 or (serial == 60 and not epoch1904):
                return _Invalid('Excel 日期无效')
            origin = date(1904, 1, 1) if epoch1904 else date(1899, 12, 31)
            return (origin + timedelta(days=serial - int(not epoch1904 and serial > 60))).isoformat()
        if fmt == '%':
            return format(number * 100, 'f') + '%'
        text = str(int(number)) if number == int(number) else format(number, 'f')
        if fmt in UNITS:
            text += fmt
        elif fmt and number == int(number):
            text = text.zfill(len(fmt))
        return _ExcelNumber(text)
    except (InvalidOperation, ValueError, OverflowError, IndexError):
        return _Invalid('Excel 单元格数值或格式无效')


def _excel_rows(book, path, shared, styles, epoch1904):
    previous = 0
    for row in _fragments(_xml(book, path, _MAX_INFLATED), 'row'):
        number = int(row.get('r', previous + 1))
        if not previous < number <= 1048576:
            raise ValueError('Excel 行号无效或重复')
        previous = number
        cells = {}
        for cell in row.findall('{*}c'):
            address = cell.get('r')
            if address:
                m = re.fullmatch(r'([A-Z]{1,3})([0-9]{1,7})', address)
                if not m or int(m[2]) != number:
                    raise ValueError(f'第 {number} 行单元格坐标无效')
                index = 0
                for ch in m[1]:
                    index = index * 26 + ord(ch) - 64
            else:
                index = max(cells, default=0) + 1
            value = _cell(cell, shared, styles, epoch1904)
            if not value:
                continue
            if index > _MAX_COLUMNS or index in cells:
                raise ValueError(f'第 {number} 行存在重复列或超过 {_MAX_COLUMNS} 列')
            cells[index] = value
        if cells:
            yield number, [cells.get(i, '') for i in range(1, max(cells) + 1)]


def _xlsx(data, budget):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as book:
            entries = book.infolist()
            budget['expanded'] += sum(m.file_size for m in entries)
            if len(entries) > 1024 or budget['expanded'] > _MAX_INFLATED:
                raise ValueError('工作簿解压后文件过大，请拆分或移除图片，整批上限 64 MiB')
            if len(book.namelist()) != len(set(book.namelist())) or any(
                    m.flag_bits & 1 or m.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    for m in entries):
                raise ValueError('工作簿已加密或包含不支持的压缩格式')
            root = ET.fromstring(_xml(book, 'xl/workbook.xml'))
            settings = root.find('{*}workbookPr')
            epoch1904 = settings is not None and settings.get('date1904') in ('true', '1')
            demo = any(el.get('name') == _DEMO_MARKER for el in root.findall('./{*}definedNames/{*}definedName'))
            relations = ET.fromstring(_xml(book, 'xl/_rels/workbook.xml.rels'))
            sheets = {r.get('Id'): r.get('Target') for r in relations
                      if r.get('Type', '').endswith('/worksheet') and r.get('TargetMode') != 'External'}
            shared = []
            if 'xl/sharedStrings.xml' in book.namelist():
                for item in _fragments(_xml(book, 'xl/sharedStrings.xml', _MAX_INFLATED), 'si'):
                    if len(shared) >= 500000:
                        raise ValueError('Excel 文本项过多，请将数据分批整理')
                    shared.append(_rich(item))
            styles = _styles(book)
            used = set()
            for sheet in root.findall('./{*}sheets/{*}sheet'):
                rid = next((v for k, v in sheet.attrib.items() if k.endswith('}id')), '')
                target = sheets.get(rid)
                if not target:
                    raise ValueError('工作表关系无效，请另存为仅含数据的 XLSX')
                path = posixpath.normpath(posixpath.join('xl', target)).lstrip('/')
                if not path.startswith('xl/worksheets/') or path in used:
                    raise ValueError('工作表路径无效或重复')
                used.add(path)
                rows = _excel_rows(book, path, shared, styles, epoch1904)
                hidden = sheet.get('state', 'visible') != 'visible'
                yield sheet.get('name', ''), rows, hidden, demo
    except _BOOK_ERRORS as exc:
        raise ValueError('XLSX 工作簿损坏或格式不受支持，请另存为标准 XLSX') from exc


def _decode(data):
    formats = ('utf-16',) if data[:2] in (b'\xff\xfe', b'\xfe\xff') else ('utf-8-sig', 'gb18030')
    for encoding in formats:
        try:
            text = data.decode(encoding)
            if '\0' not in text:
                return text
        except UnicodeDecodeError:
            pass
    raise ValueError('文本编码无法识别，请使用 UTF-8、GB18030 或带 BOM 的 UTF-16')


def _csv_rows(text, ext):
    stream = io.StringIO(text, newline='')
    # Excel 导出可能给出 sep=; 指令。否则对照前几条记录，标题行本身常常没有分隔符。
    directive = re.fullmatch(r'sep=([,;\t])', stream.readline().rstrip('\r\n'), re.I)
    if directive:
        delimiter = directive[1]
    else:
        stream.seek(0)

        def fit(separator):
            widths, known = Counter(), 0
            for i, cells in enumerate(csv.reader(io.StringIO(text[:16384], newline=''), delimiter=separator)):
                if i >= 12:
                    break
                if 2 <= len(cells) <= _MAX_COLUMNS:
                    widths[len(cells)] += 1
                    known = max(known, sum(_header(c)[0] in _HEADER_KEYS for c in cells if len(c) <= 160))
            return known, max(widths.values(), default=0)

        delimiter = '\t' if ext == 'tsv' else max((',', '\t', ';'), key=fit)
    reader = csv.reader(stream, delimiter=delimiter, strict=True)
    try:
        while True:
            number = reader.line_num + 1 + bool(directive)
            row = next(reader, None)
            if row is None:
                break
            yield number, row
    except csv.Error as exc:
        raise ValueError(f'第 {reader.line_num + bool(directive)} 行 CSV 格式无效，请检查分隔符和引号') from exc


def _object(pairs):
    result = {}
    for key, val in pairs:
        if key in result:
            raise ValueError('JSON 同一对象内存在重复键')
        result[key] = val
    return result


def _json_rows(records):
    if not isinstance(records, list) or not all(isinstance(r, dict) for r in records):
        raise ValueError('JSON 应为行对象数组，或由工作表名和行对象数组组成的对象')
    headers = list(dict.fromkeys(k for row in records for k in row))
    yield 0, headers
    for i, record in enumerate(records, 1):
        values = []
        for key in headers:
            value = record.get(key)
            if isinstance(value, (dict, list, bool)):
                value = _Invalid('JSON 字段必须是文本、数字或 null')
            values.append('' if value is None else value)
        yield i, values


def _read(name, data, budget):
    ext = name.rsplit('.', 1)[-1].lower()
    if ext == 'xlsx':
        yield from _xlsx(data, budget)
    elif ext in ('csv', 'tsv', 'txt'):
        yield name, _csv_rows(_decode(data), ext), False, False
    elif ext == 'json':
        def invalid(_):
            raise ValueError('JSON 不支持 NaN 或 Infinity')
        try:
            obj = json.loads(_decode(data), object_pairs_hook=_object, parse_float=str,
                             parse_int=str, parse_constant=invalid)
        except (json.JSONDecodeError, RecursionError) as exc:
            raise ValueError('JSON 无法解析，请检查括号、引号和层数') from exc
        for title, records in (obj.items() if isinstance(obj, dict) else [(name, obj)]):
            yield title, _json_rows(records), False, False
    else:
        raise ValueError('请选择 XLSX、CSV、TSV、TXT 或 JSON 文件')


def _text(value, limit):
    if not isinstance(value, str) or len(value) > limit or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]', value):
        raise ValueError(f'文本无效或超过 {limit} 个字符')
    return value.strip()


def _inputs(files):
    if not isinstance(files, list) or not 1 <= len(files) <= LIMITS['files']:
        raise ValueError(f'每批请选择 1 至 {LIMITS["files"]} 个文件')
    budget = dict(expanded=0, size=0, rows=0, sheets=0)
    for i, file in enumerate(files):
        if not isinstance(file, dict):
            raise ValueError('导入文件格式无效')
        name = _text(file.get('name'), 255)
        if not name or '/' in name or '\\' in name or '\n' in name or '\r' in name:
            raise ValueError('文件名无效')
        encoded = file.get('base64')
        if not isinstance(encoded, str) or not encoded:
            raise ValueError(f'{name} 为空')
        if len(encoded) > 4 * ((LIMITS['bytes'] - budget['size'] + 2) // 3):
            raise ValueError('本批文件总大小不能超过 12 MiB')
        try:
            raw = base64.b64decode(encoded, validate=True)
        except ValueError as exc:
            raise ValueError(f'{name} 不是有效的 base64 文件') from exc
        budget['size'] += len(raw)
        if budget['size'] > LIMITS['bytes']:
            raise ValueError('本批文件总大小不能超过 12 MiB')
        try:
            for j, (title, stream, hidden, demo) in enumerate(_read(name, raw, budget)):
                title = _text(title, 255)
                budget['sheets'] += 1
                if budget['sheets'] > _MAX_SHEETS:
                    raise ValueError(f'每批最多 {_MAX_SHEETS} 张表')
                rows = []
                for line, cells in stream:
                    if len(cells) > _MAX_COLUMNS:
                        raise ValueError(f'第 {line} 行超过 {_MAX_COLUMNS} 列')
                    if any(c.strip() for c in cells):
                        budget['rows'] += int(bool(rows))
                        if budget['rows'] > LIMITS['rows']:
                            raise ValueError('本批合计超过 5 万行')
                        rows.append((line, cells))
                yield f'{i}:{j}', name, title or name, rows, hidden, demo
        except ValueError as exc:
            raise ValueError(f'{name} · {exc}') from exc
        except _BOOK_ERRORS as exc:
            raise ValueError(f'{name} · 工作表格式无效，请另存为标准 XLSX') from exc


# 表头匹配限于同一类业务，不凭“金额”等模糊名称跨业务猜测。
_UNIT_WORD = r'(?:(?:金额)?单位:?|币种:?)?(?:人民币)?(千元?|万元?|亿元?|元|分|cny|rmb)(?:\s*人民币)?'
_UNIT = re.compile(_UNIT_WORD + '$', re.I)
_UNIT_TAG = re.compile(r'[\[(【]' + _UNIT_WORD + r'[\])】]', re.I)
_FORMAT_UNITS = re.compile(r'千元|万元|亿元|元|[千亿万分](?=人民币|[^\u4e00-\u9fff]|$)')
_EXTRA_UNITS = {'万': '万元', '千': '千元', '亿': '亿元', 'cny': '元', 'rmb': '元'}
_UNSUPPORTED_UNIT = re.compile(r'[十百千万亿][万亿]|[十百]元|(?:韩|美|欧|港|澳|加|日|新西兰|澳门|新加坡|台)元|'
                               r'(?:港|日|台|臺|韩|澳|澳门|新)[币幣]|美金|美刀|英镑|外币|卢布|卢比|泰铢|'
                               r'usd|eur|hkd|jpy|gbp|aud|cad|twd|ntd|sgd|krw|nzd|mop|chf|'
                               r'(?:rub|inr|thb)(?![a-z])|[$€£₩₹₽]')
_RATIO = re.compile(r'%|比例|比率|占比|达成率|完成率|执行率|增长率|毛利率|同比|环比|增幅')
_CUMULATIVE = re.compile(r'累计|累积|全年|年度|ytd')
_TAX = r'(?:不含增值税|含增值税|不含税|未含税|含税|未税|税前|税后)'
_TAX_SEP = r'[\s,、;:/·_-]*'
_MONEY_META = {'金额单位', '货币单位', '计价单位', '金额计量单位', 'amountunit', 'monetaryunit',
               '币种', '币别', '货币', '币种名称', '币种代码', '币种编码', '货币名称', '货币代码',
               '结算币种', '交易币种', '原币币种', '本位币', 'currency', 'currencycode'}


def _plain(s):
    return unicodedata.normalize('NFKC', s).strip().lower()


def _split_unit(s):
    m = _UNIT.search(s)
    if not m:
        return s, ''
    return s[:m.start()].strip(), _EXTRA_UNITS.get(m[1].lower(), m[1])


def _header(s):
    text = _plain(s)
    # “收入（万元含税）”“确认额（不含税，人民币万元）”的税务备注不能吞掉单位。
    # 保留表头原文供核对。既不据此换税，也不删去普通列名里的“税”字。
    if '税' in text:
        text = re.sub(r'(?<=[千万元亿分])' + _TAX_SEP + _TAX + r'(?=\s*(?:[\])】]|$))', '', text)
        text = re.sub(_TAX + _TAX_SEP + r'(?=' + _UNIT_WORD + r'\s*(?:[\])】]|$))', '', text)
    flat = re.sub(r'[\s_*·]', '', text)
    tags = _UNIT_TAG.findall(flat)
    key = re.sub(r'[\[\]()【】/\\-]', '', _UNIT_TAG.sub('', flat))
    name, unit = _split_unit(key)
    # 调整映射后仍要使用原表标明的单位，例如“确认口径（万元，含税）”。
    parts = re.split(r'[\s,:;*·\[\]()【】/\\-]+', text)
    units = {_EXTRA_UNITS.get(p, p) for p in tags}
    for p in parts:
        if p not in ('cny', 'rmb') and (m := _UNIT.fullmatch(p)):
            units.add(_EXTRA_UNITS.get(m[1], m[1]))
    if unit:
        units.add(unit)
    return name.replace(':', ''), '冲突' if len(units) > 1 else next(iter(units), '')


_GROUPS = {
    '订货': ('orders', 'order_target'), '订货额': ('orders', 'order_target'), '订单': ('orders', 'order_target'),
    '收入': ('revenue', 'revenue_target'), '营收': ('revenue', 'revenue_target'),
    '回款': ('cash', 'cash_target'), '回款额': ('cash', 'cash_target'),
    '费用': ('expense', 'budget'), '预算费用': ('expense', 'budget'),
}
_ACTUAL = ('实际', '实际额', '实际值', '完成额', '发生额')
_PLAN = ('目标', '目标值', '目标额', '计划', '计划值')
_MONTHLY = ('本月', '当月', '本期', '当期', '月度')


def _aliases(t):
    result = {}
    for k in COLUMNS[t]:
        label, kind, _, names = _field(t, k)
        for raw in [k, label, *names.split()]:
            normalized = _header(raw)[0]
            result[normalized] = k
            if t == 'ledger' and kind == 'money' and not raw.isascii():
                for prefix in _MONTHLY:
                    result[prefix + normalized] = k
            if kind == 'progress':
                result[normalized + '%'] = k
    if t == 'ledger':
        for group, (actual, target) in _GROUPS.items():
            for prefix in ('', *_MONTHLY):
                for child in _ACTUAL:
                    result[group + prefix + child] = actual
                for child in _PLAN:
                    result[group + prefix + child] = target
            if actual == 'expense':
                result[group + '预算'] = 'budget'
                for child in ('差旅费', '差旅', '其中差旅费'):
                    result[group + child] = 'travel'
    return result


_ALIASES = {t: _aliases(t) for t in _TABLES}
_HEADER_KEYS = set().union(*_ALIASES.values())
_NAMES = {_plain(name): t for t, (label, _, _, synonyms) in _TABLES.items()
          for name in [t, label, *synonyms.split()]}
_STAGE_MAP = {word: key for key, names in {
    '商机': '线索 售前 机会 需求调研 跟进中', '立项': '已立项 立项中 方案 投标 招标',
    '签约': '已签约 签单 已签单 已签订 已签合同', '交付': '实施 实施中 在建 交付中 部署 开发 开发中',
    '验收': '待验收 验收中 已交付', '完成': '结项 已结项 已完成 已验收 完工 已完工',
    '暂停': '已暂停 搁置 冻结 挂起 暂缓 停滞',
}.items() for word in [key, *names.split()]}


def _infer(title, headers):
    named = _NAMES.get(_plain(re.sub(r'\.(csv|tsv|xlsx|json|txt)$', '', title, flags=re.I)))
    names = [_header(h)[0] for h in headers]
    scores = Counter()
    for t, aliases in _ALIASES.items():
        found = {aliases[n] for n in names if n in aliases} - {'period', 'office', 'customer', 'amount'}
        if found:
            scores[t] = len(found) + int(KEYS[t] in found)
    if not scores:
        return named or ''
    best = [t for t in scores if scores[t] == max(scores.values())]
    return best[0] if len(best) == 1 else named if named in best else ''


def _date(s):
    s = _plain(s)
    if re.fullmatch(r'\d{8}', s):
        s = s[:4] + '-' + s[4:6] + '-' + s[6:]
    m = re.fullmatch(r'([1-9]\d{3})[-/.年](\d{1,2})[-/.月](\d{1,2})日?'
                     r'(?:[ t](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?)?', s)
    if m:
        try:
            return date(*(int(v) for v in m.groups())).isoformat()
        except ValueError:
            pass
    raise ValueError('请填写有效日期，如 2026-11-30')


def _period(s):
    s = _plain(s)
    m = re.fullmatch(r'([1-9]\d{3})(?:[-/.年](\d{1,2})月?|(\d{2}))', s)
    if m and 1 <= (month := int(m[2] or m[3])) <= 12:
        return f'{int(m[1]):04d}{month:02d}'
    try:
        return _date(s)[:7].replace('-', '')
    except ValueError as exc:
        raise ValueError('会计期无效，请按 202611、2026-11 或有效日期填写') from exc


def _money(raw, unit, default, excel=False):
    s = _plain(raw).replace('−', '-')
    negative = s.startswith('(') and s.endswith(')')
    if negative:
        s = s[1:-1].strip()
    s = re.sub(r'^([+-]?)\s*(?:(?:人民币|cny|rmb)\s*¥?|¥)\s*', r'\1', s)
    s, explicit = _split_unit(s)
    if unit and explicit and unit != explicit:
        raise ValueError(f'单元格单位{explicit}与表头{unit}不一致')
    if not re.fullmatch(r'[+-]?(?:(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?|\.[0-9]+)', s):
        raise ValueError('金额无效，请使用数字和规范的千分位，空值请留空')
    if negative and s.startswith(('+', '-')):
        raise ValueError('财务括号不能与正负号同时使用')
    value = Decimal(s.replace(',', ''))
    if len(value.as_tuple().digits) > 27:
        raise ValueError('金额有效位数过长')
    amount = value * UNITS[explicit or unit or default]
    # XLSX 工具可能把 91531205.96 写成 91531205.95999999。
    # 只校正至少 16 位有效数字且离整分不超过十万分之一分的数值格。
    if excel and len(value.as_tuple().digits) >= 16 and abs(amount - round(amount)) <= Decimal('0.00001'):
        amount = round(amount)
    if amount != int(amount) or abs(amount) > 10**16:
        raise ValueError('换算后金额必须精确到分且不超过 100 万亿元')
    return int(-amount if negative else amount)


def _progress(s):
    s = _plain(s)
    if re.fullmatch(r'(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)\s*%?', s):
        val = Decimal(s.rstrip('%').strip())
        if 0 <= val <= 100:
            return int(val) if val == int(val) else float(val)
    raise ValueError('完成度须为 0 至 100 的数字或百分数，如 68 或 68%')


def _summary_key(value):
    # 规范化仅用于排查汇总标识。保留业务主键原文，避免合并本来不同的代表处或单号。
    label = re.sub(r'[\s\u200b\ufeff]', '', _plain(value)).strip(':')
    if not label or re.fullmatch('[-—]+', label):
        return True
    # “华东小计（2家）”与“华东（小计）”都排除，不误伤“综合计划代表处”。
    prefix = re.sub(r'(?:\([^()]*\)|【[^】]*】|\[[^\]]*\])$', '', label)
    for name in (prefix.rstrip(':'), label.strip('()【】[]')):
        if (name in ('全部', '全公司') or re.search(r'(?:合计|总计|小计|汇总)(?:行|数|金额)?(?::.*)?$', name)
                or re.search(r'(?:^|[\u4e00-\u9fff])(?:grandtotal|subtotal|total)(?::.*)?$', name)):
            return True
    return False


def _convert(field, raw, unit, default):
    if isinstance(raw, _Invalid):
        raise ValueError(str(raw))
    key, kind = field['key'], field['type']
    value = _text(raw, 500 if key == 'risk' else 160)
    if not value:
        if field['required']:
            raise ValueError('必填项为空')
        return None
    if kind == 'period':
        return _period(value)
    if kind == 'date':
        return _date(value)
    if kind == 'progress':
        return _progress(value)
    if kind == 'money':
        amount = _money(value, unit, default, isinstance(raw, _ExcelNumber))
        if amount < 0 and key not in ('revenue', 'orders', 'cash', 'gross_profit'):
            raise ValueError('预算、费用、目标、项目和应收金额不能为负')
        return amount
    if kind == 'stage':
        if value not in _STAGE_MAP:
            raise ValueError('阶段无法识别，请选用' + '、'.join(STAGES))
        return _STAGE_MAP[value]
    if key in ('office', 'invoice', 'code') and _summary_key(value):
        raise ValueError('请去除汇总行并填写有效标识')
    if key in ('invoice', 'code', 'project') and (
            isinstance(raw, _ExcelNumber) and len(value.lstrip('0')) > 15
            or re.fullmatch(r'\d+(?:\.\d+)?[eE][+-]\d+', value)):
        raise ValueError('长数字编号或科学计数法可能已丢失精度，请从来源系统复制完整编号并按文本导入')
    # 已填“无风险”也是已核查的记录。保留原文和标点，由经营分析区分否定、待核实和风险描述。
    if key == 'risk' and value in ('-', '--', '—'):
        return None
    if key != 'risk' and any(c in value for c in '\r\n\t'):
        raise ValueError('标识和名称中不能换行或含制表符')
    return value


def _issues():
    return dict(errors=[], warnings=[], error_count=0, warning_count=0)


def _problem(report, sheet, message, row=0, field='', warn=False):
    key = 'warning' if warn else 'error'
    entry = dict(sheet=sheet['id'] if sheet else '', row=row, field=field, message=message)
    for target in (report, sheet):
        if target is not None:
            target[key + '_count'] += 1
            if len(target[key + 's']) < _MAX_ISSUES:
                target[key + 's'].append(entry)


def _mapping(report, sheet, options, header_line):
    table, headers = sheet['table'], sheet['headers']
    manual = options.get('fields', {})
    if not isinstance(manual, dict) or set(manual) - set(COLUMNS[table]):
        raise ValueError('手动映射中存在未知字段，请重新选择')
    candidates = {k: [] for k in COLUMNS[table]}
    for name in headers:
        k = _ALIASES[table].get(_header(name)[0])
        if k:
            candidates[k].append(name)
    selected = {}
    for field in SCHEMA[table]['fields']:
        key, label = field['key'], field['label']
        matches = candidates[key]
        original = manual.get(key, matches[0] if len(matches) == 1 else '')
        if not isinstance(original, str) or original and original not in headers:
            raise ValueError('映射的原列已改变，请重新预览')
        sheet['fields'][key] = original
        if len(matches) > 1 and key not in manual:
            _problem(report, sheet, '找到多个候选列，请手动指定其一', header_line, label)
        elif field['required'] and not original:
            _problem(report, sheet, '缺少必填列，请核对字段映射', header_line, label)
        if original:
            if original in selected:
                _problem(report, sheet, '同一列不能重复用于不同字段', header_line, original)
            if field['type'] == 'money':
                title = _plain(original)
                if _UNSUPPORTED_UNIT.search(title) or _RATIO.search(title) or _header(original)[1] == '冲突':
                    _problem(report, sheet, '请使用单一支持的人民币金额单位，勿映射外币或比率', header_line, original)
                if table == 'ledger' and _CUMULATIVE.search(title):
                    _problem(report, sheet, '此列疑似全年或累计金额，请确认已换算为当月发生额', header_line, original, True)
                if table == 'receivables' and key == 'amount' and re.search(r'余额|未收|待收|未回款', title):
                    _problem(report, sheet, '应收原值要使用单据原始金额，不能重复扣减未收余额', header_line, original)
            selected[original] = key
    if table == 'ledger' and not set(selected.values()) - {'period', 'office'}:
        _problem(report, sheet, '经营表至少要映射一项金额', header_line)
    sheet['ignored'] = [h for h in headers if h and h not in selected]


def _unit_header(name):
    return re.sub(r'[\s_·*-]', '', _plain(name)).strip(':')


def _declared_scale(raw):
    """None 表示不能确定，空字符串表示只声明人民币，不指定数量级。"""
    if isinstance(raw, _Invalid) or len(raw) > 80:
        return None
    value = re.sub(r'[\s()【】\[\]]', '', _plain(raw))
    value = re.sub(r'^(?:金额单位|单位|币种):?', '', value)
    if re.fullmatch(r'(?:人民币|cny|rmb|¥){1,3}', value):
        return ''
    m = re.fullmatch(r'(?:人民币|cny|rmb|¥){0,2}(千元?|万元?|亿元?|元|分)(?:人民币|cny|rmb|¥){0,2}', value)
    return _EXTRA_UNITS.get(m[1], m[1]) if m else None


def _money_marker(value):
    if len(value) > 80:
        return False
    if _declared_scale(value) is not None:
        return True
    text = re.sub(r'[\s()【】\[\]]', '', _plain(value))
    rest = _UNSUPPORTED_UNIT.sub('', text)
    return rest != text and not rest.strip('十百千万亿元')


def _check_money_columns(report, sheet, positions, columns, body, declared, header_line):
    """校验独立的币种和金额单位列。它们影响金额解释，不作为额外维度落库。"""
    money = [(i, unit) for field, i, unit in columns if i is not None and field['type'] == 'money']
    if not money:
        return ''
    metadata = []
    for name, pos in zip(sheet['headers'], positions):
        key = _unit_header(name)
        if key == '单位':
            # ERP 也把部门、客户、件数单位称为“单位”，只有值明确表明货币时才当财务元数据。
            if not any(_money_marker(cells[pos]) for _, cells in body if pos < len(cells) and cells[pos].strip()):
                continue
        elif key not in _MONEY_META:
            continue
        if name in sheet['fields'].values():
            _problem(report, sheet, '币种或金额单位列不能兼作业务字段，请重新核对映射', header_line, name)
            continue
        metadata.append((name, pos))
    if not metadata:
        return ''
    scale = ''
    seen = {}
    for line, cells in body:
        active = [u for i, u in money if i < len(cells) and cells[i].strip()]
        if not active:
            continue
        for name, pos in metadata:
            raw = cells[pos] if pos < len(cells) else ''
            unit = _declared_scale(raw)
            if unit is None:
                _problem(report, sheet, '币种或金额单位为空、无法识别或不支持。请先换算为人民币，'
                         '逐行明确币种和单位，或核实后在金额列名中标注统一单位并移除此列', line, name)
                continue
            if name in seen and unit != seen[name]:
                _problem(report, sheet, '同列混用了不同金额单位或币种标注，请先统一换算或按单位拆表', line, name)
                continue
            seen[name] = unit
            if unit:
                if any(u and u != unit for u in (declared, scale, *active)):
                    _problem(report, sheet, '金额单位与表中其他标注或默认单位冲突，请核对原值后统一单位', line, name)
                    continue
                scale = unit
    if seen:
        sheet['ignored'] = [h for h in sheet['ignored'] if h not in seen]
        if not sheet['error_count']:
            _problem(report, sheet, '已核对' + '、'.join(seen) + '列，币种为人民币' +
                     (f'，金额单位为{scale}' if scale else ''), warn=True)
    return scale


def _validate(table, row):
    if table == 'ledger':
        if not any(row[k] is not None for k in COLUMNS[table] if k not in ('period', 'office')):
            return '金额', '经营数据行至少要有一项金额'
        if row['travel'] is not None and row['expense'] is not None and row['travel'] > row['expense']:
            return '差旅费', '差旅费不能超过实际费用'
    elif table == 'projects':
        if row['updated'] and row['updated'] > month_end(row['period']).isoformat():
            return '最后推进日', '最后推进日晚于会计期末'
        if row['progress'] is not None and row['stage'] == '完成' and row['progress'] != 100:
            return '完成度', '标为完成的项目完成度应为 100%'
    elif row['paid'] > row['amount']:
        return '累计已收', '累计已收不能超过应收原值'
    return None


_META = re.compile(r'^(?:(?:金额|编制|填报)?单位|币种|(?:编制|统计|填报|报表|制表|截止|打印|导出)(?:日期|时间))[：:\s]')


def _title_rows(records):
    """只跳过报表标题和明确的元数据。不能为了找表头而越过疑似业务行。"""
    if not records or not records[0][0]:  # JSON 已按对象键生成表头。
        return 0, '', 0
    units, bad = set(), 0
    for pos, (line, cells) in enumerate(records[:8]):
        nonempty = [c for c in cells if c.strip()]
        if any(isinstance(c, _Invalid) or len(c) > 500 for c in nonempty):
            break
        if len(nonempty) > 1 and not all(
                _META.match(_plain(c)) or i == 0 and re.search(r'报表|月报|统计表|台账|明细表', c)
                for i, c in enumerate(nonempty)):
            # 单独的一行标题也允许接列名未知的表，交给手动或模型匹配。
            known = sum(_header(c)[0] in _HEADER_KEYS for c in nonempty)
            if pos and (known >= 2 or pos == 1 and len(nonempty) >= 3):
                return pos, next(iter(units), '') if not bad else '', bad
            break
        for c in nonempty:
            label = _plain(c)
            unit = _declared_scale(label)
            if unit == '':
                # “币种：CNY”仅说明货币，与“金额单位：万元”并不冲突。
                continue
            if unit is None:
                unit = _header(label)[1]
            if unit and (unit != '分' or '单位' in label or _UNIT_TAG.search(label) or label == '分'):
                units.add(unit)
            if len(units) > 1 or unit == '冲突' or _UNSUPPORTED_UNIT.search(label):
                bad = line
    return 0, '', 0


def _paired_header(top, lower):
    """识别独立单位行或横向合并的经营分组。如任一列有疑义，原行仍按数据核验。"""
    if any(isinstance(c, _Invalid) or len(c) > 160 for c in (*top, *lower)):
        return None
    if not any(c.strip() for c in lower):
        return None
    result = top + [''] * max(0, len(lower) - len(top))
    group, found = '', False
    for i, raw in enumerate(lower):
        label, sub = result[i].strip(), raw.strip()
        if label:
            group = label if _header(label)[0] in _GROUPS else ''
        if not sub:
            continue
        unit = _UNIT.fullmatch(_plain(sub).strip('()【】[]'))
        if label and unit:
            result[i] = f'{label}（{unit[1]}）'
            continue
        if not label and _ALIASES['ledger'].get(_header(sub)[0]) in ('period', 'office'):
            result[i], group = sub, ''
            continue
        if not group:
            return None
        combined = group + ' / ' + sub
        if _header(combined)[0] in _ALIASES['ledger']:
            found = True
        elif not _RATIO.search(_plain(sub)) or re.search(r'\d', sub):
            return None
        result[i] = combined
    if found:
        mapped = {_ALIASES['ledger'].get(_header(c)[0]) for c in result}
        return result if {'period', 'office'} <= mapped else None
    if all(not c.strip() or _UNIT.fullmatch(_plain(c).strip('()【】[]')) for c in lower):
        return result
    return None


def _sheet(report, identity, file, title, records, hidden, options, tables, index, duplicate=None):
    pos, first_unit, bad_title_line = _title_rows(records)
    line, cells = records[pos] if records else (0, [])
    body = records[pos + 1:]
    paired = _paired_header(cells, body[0][1]) if line and len(body) >= 2 else None
    if paired:
        cells, body = paired, body[1:]
    original = [_text(c, 160) for c in cells]
    while original and not original[-1]:
        original.pop()
    # Excel 常在表格前或指标组之间留白。只有整列都空白时才跳过，列位置仍对应源表。
    positions = [i for i, h in enumerate(original)
                 if h or any(i < len(row) and row[i].strip() for _, row in body)]
    headers = [original[i] for i in positions]
    table = options.get('table') or ('skip' if hidden or not body else _infer(title, headers))
    unit = options.get('unit') or first_unit or '元'
    if not isinstance(table, str) or table not in (*COLUMNS, '', 'skip') or not isinstance(unit, str) or unit not in UNITS:
        raise ValueError('请选择有效的目标表和金额单位')
    sample = [{original[i]: _text(row[i][:160], 160) for i in positions if i < len(row)}
              for _, row in body[:3]]
    sheet = dict(id=identity, file=file, name=title, table=table, unit=unit, headers=headers, fields={}, normalized={},
                 rows=len(body), valid=0, ignored=[], sample=sample, **_issues())
    report['sheets'].append(sheet)
    if table == 'skip':
        if body:
            _problem(report, sheet, '已跳过隐藏工作表' if hidden else '已按选择跳过工作表', warn=True)
        return
    if not table:
        _problem(report, sheet, '未识别业务表，请手动匹配或跳过', line)
        return
    if not body:
        _problem(report, sheet, '未找到数据行', line)
        return
    if bad_title_line:
        _problem(report, sheet, '报表标题中金额单位冲突或不受支持，请核对后再导入', bad_title_line)
    if pos or paired:
        found = f'第 {line} 至 {records[pos+1][0]} 行' if paired else f'第 {line} 行'
        _problem(report, sheet, f'已识别{found}为表头，请核对字段和单位', line, warn=True)
    if not headers or '' in headers or any(isinstance(c, _Invalid) for c in cells):
        _problem(report, sheet, '表头存在空列、公式或错误值，请先整理', line)
    if len(set(headers)) != len(headers):
        _problem(report, sheet, '表头存在重名列，请先更名', line)
    _mapping(report, sheet, options, line)
    if sheet['error_count']:
        return
    columns = []
    for field in SCHEMA[table]['fields']:
        header = sheet['fields'][field['key']]
        columns.append((field, positions[headers.index(header)] if header else None, _header(header)[1]))
    scale = _check_money_columns(report, sheet, positions, columns, body, options.get('unit') or first_unit, line)
    if sheet['error_count']:
        return
    if scale:
        sheet['unit'] = unit = scale
    if sheet['ignored']:
        _problem(report, sheet, f'有 {len(sheet["ignored"])} 个未映射列，仅使用已选字段', line, warn=True)
    source = file if file == title else f'{file} / {title}'
    for line, cells in body:
        before = sheet['error_count']
        if any(c.strip() for c in cells[len(original):]):
            _problem(report, sheet, '存在无表头的多余列，CSV 中带千分位的金额请用双引号包裹', line)
            continue
        row = dict(row=line, sheet=source, _source=identity)
        for field, position, given in columns:
            raw = cells[position] if position is not None and position < len(cells) else ''
            try:
                value = _convert(field, raw, given or scale, unit)
                row[field['key']] = value
                if line == body[0][0] and value is not None and field['type'] == 'money':
                    sheet['normalized'][field['key']] = f'{Decimal(value) / 100:,.2f} 元'
            except ValueError as exc:
                _problem(report, sheet, str(exc), line, sheet['fields'][field['key']] or field['label'])
        if sheet['error_count'] != before:
            continue
        bad = _validate(table, row)
        if bad:
            _problem(report, sheet, bad[1], line, bad[0])
            continue
        key = (row['period'], row[KEYS[table]])
        if key in index[table]:
            first = index[table][key]
            diff = [f['label'] for f in SCHEMA[table]['fields'] if first[f['key']] != row[f['key']]]
            if not diff and duplicate is not None:
                duplicate(SCHEMA[table]['label'], ' · '.join(key), first, row)
                continue
            detail = '，以下字段冲突，请先修正：' + '、'.join(diff) if diff else '，各字段相同'
            _problem(report, sheet, f'同一会计期存在重复记录，首次出现在 {first["sheet"]} 第 {first["row"]} 行' + detail,
                     line, _field(table, KEYS[table])[0])
            continue
        tables[table].append(row)
        index[table][key] = row
        sheet['valid'] += 1


def _cross_check(report, tables, index):
    sheets = {s['id']: s for s in report['sheets']}
    # 独立台账不强制相互覆盖。若明确关联同一项目，所属代表处和已填客户必须能对上。
    accepted = []
    for row in tables['receivables']:
        sheet, code = sheets.get(row['_source']), row['project']
        origin = '' if sheet else f'沿用的 {row["sheet"]} · '
        if code and index['projects']:
            project = index['projects'].get((row['period'], code))
            if not project:
                _problem(report, sheet, origin + '同月项目清单中没有关联固定码，只分析应收本身', row['row'], '关联固定码', True)
            elif (row['office'] != project['office'] or
                  row['customer'] and project['customer'] and row['customer'] != project['customer']):
                _problem(report, sheet, origin + f'与 {project["sheet"]} 第 {project["row"]} 行同月项目的代表处或客户不一致',
                         row['row'], '关联固定码')
                if sheet:
                    sheet['valid'] -= 1
                continue
        accepted.append(row)
    tables['receivables'] = accepted
    for t, rows in tables.items():
        if not rows:
            _problem(report, None, SCHEMA[t]['label'] + '未提供，相关分析将显示缺数', warn=True)
            continue
        # 分别揭示整列缺失、部分未填及各台账覆盖差异。
        absent, partial = [], []
        for field in SCHEMA[t]['fields']:
            if field['required'] or field['key'] in ('risk', 'project'):
                continue
            count = sum(r[field['key']] is None for r in rows)
            if count == len(rows):
                absent.append(field['label'])
            elif count:
                partial.append(f'{field["label"]} {count} 行')
        for prefix, fields in (('未提供', absent), ('部分为空', partial)):
            if fields:
                _problem(report, None, f'{SCHEMA[t]["label"]}{prefix} · ' + '、'.join(fields), warn=True)
        if t == 'ledger':
            continue
        previous, uncovered = {}, set()
        for row in sorted(rows, key=lambda r: r['period']):
            sheet = sheets.get(row['_source'])
            origin = '' if sheet else f'沿用的 {row["sheet"]} · '
            if index['ledger'] and (row['period'], row['office']) not in index['ledger']:
                uncovered.add((row['period'], row['office']))
            key = row[KEYS[t]]
            prior = previous.get(key)
            if prior:
                if prior['office'] != row['office']:
                    _problem(report, sheet, origin + '同一编号跨期变更代表处，请核对归属', row['row'], '代表处', True)
                if t == 'receivables' and prior['paid'] > row['paid']:
                    _problem(report, sheet, origin + '累计已收较上期减少，请核对退款或冲销记录', row['row'], '累计已收', True)
            previous[key] = row
        if uncovered:
            _problem(report, None, f'{SCHEMA[t]["label"]}有 {len(uncovered)} 组代表处与月份未在经营表中出现', warn=True)
    for rows in tables.values():
        for row in rows:
            del row['_source']


def _roll_forward(history, report, tables, index):
    """按表和会计月取完整快照。沿用行保留原行号、来源和以分计的精确金额。"""
    changes = {}
    retained = {}
    for t, rows in tables.items():
        old = Counter(r['period'] for r in history[t])
        new = Counter(r['period'] for r in rows)
        # Compare business keys too. Equal totals can hide a lost office or an unpaid invoice.
        missed = Counter()
        for r in history[t]:
            key = r['period'], r[KEYS[t]]
            if r['period'] in new:
                if key not in index[t]:
                    missed[r['period']] += 1
                continue
            keep = dict(r, _source='')
            index[t][key] = keep
            rows.append(keep)
        changes[t] = [dict(period=p, before=old[p], after=new[p], omitted=missed[p]) for p in sorted(new)]
        retained[t] = len(rows) - sum(new.values())
        if missed:
            _problem(report, None, f'{SCHEMA[t]["label"]}本次整月重报有 {sum(missed.values())} 条原记录未出现，'
                     '这些记录不会保留。请确认上传了当月全表。', warn=True)
    if sum(map(len, tables.values())) > LIMITS['rows']:
        _problem(report, None, f'更新后超过 {LIMITS["rows"]} 行，建议改为整批接入需要分析的月份。')
    report['update'] = dict(from_revision=history['revision'], from_name=history['name'],
                            kept=retained, changes=changes)


def prepare(body, external=False, *, history=None, duplicate=None):
    """只返回用户所选字段的规范行。预览可见原表前三行，未选列不进入任何版本。"""
    files = body.get('files')
    name = _text(body.get('name') or '', 80)
    mapping = body.get('mapping', {})
    if not isinstance(mapping, dict) or any(not isinstance(o, dict) for o in mapping.values()):
        raise ValueError('工作表映射格式无效')
    tables = {t: [] for t in COLUMNS}
    index = {t: {} for t in COLUMNS}
    report = dict(sheets=[], **_issues())
    demo = False
    for identity, file, title, rows, hidden, synthetic in _inputs(files):
        demo |= synthetic
        _sheet(report, identity, file, title, rows, hidden, mapping.get(identity, {}), tables, index, duplicate)
    if set(mapping) - {s['id'] for s in report['sheets']}:
        raise ValueError('工作表已变化，请重新建立映射')
    if not name:
        name = (files[0]['name'] if len(files) == 1 else f'{files[0]["name"]} 等 {len(files)} 份文件')[:80]
    if demo:
        name = ('演示 · ' + name.removeprefix('演示 · '))[:80]
        if external or len(files) != 1:
            _problem(report, None, '演示工作簿不能与外部销售或其他文件合并，请改用空模板')
        else:
            _problem(report, None, '演示工作簿含虚构数据，完整导入后将标记为演示', warn=True)
    if any(tables.values()):
        if history is not None:
            if demo:
                _problem(report, None, '不能用演示工作簿更新自有数据，请使用空白模板。')
            elif not report['error_count']:
                _roll_forward(history, report, tables, index)
        _cross_check(report, tables, index)
    elif not report['error_count']:
        _problem(report, None, '没有可导入的经营数据，请填写至少一行并检查映射')
    report.update(name=name, demo=demo, ok=not report['error_count'],
                  counts={k: len(rows) for k, rows in tables.items()},
                  periods=sorted({r['period'] for rows in tables.values() for r in rows}),
                  offices=sorted({r['office'] for rows in tables.values() for r in rows}))
    return report, tables, demo


def suggested_fields(table, headers, current, proposed):
    """模型不得覆盖已有匹配、引入不存在的列、或把显式比率和累计数当作当月金额。"""
    known = {h: _ALIASES[table].get(_header(h)[0]) for h in headers}
    used = set(current.values())
    candidates = {k: h for k, h in proposed.items()
                  if k in COLUMNS[table] and k not in current and isinstance(h, str)
                  and h in known and h not in used and known[h] in (None, k)
                  and _unit_header(h) not in _MONEY_META}
    counts = Counter(candidates.values())
    choices = {}
    for key, header in candidates.items():
        if counts[header] != 1:
            continue
        title = _plain(header)
        if _field(table, key)[1] == 'money':
            if (_UNSUPPORTED_UNIT.search(title) or _RATIO.search(title)
                    or re.search('余额|未收|待收|未回款', title) or _header(header)[1] == '冲突'):
                continue
            if table == 'ledger' and _CUMULATIVE.search(title):
                continue
            if key in ('orders', 'revenue', 'cash', 'expense', 'travel', 'gross_profit') and re.search(r'目标|计划|预算|预测|target', title):
                continue
        choices[key] = header
    return choices
