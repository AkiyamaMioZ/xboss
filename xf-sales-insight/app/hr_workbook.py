"""七张表共用与接入校验相同的列定义。生成纯数据工作簿，无宏、公式或外部引用。"""
from functools import lru_cache
from io import BytesIO
from xml.sax.saxutils import escape, quoteattr
from zipfile import ZIP_DEFLATED, ZipFile

from . import hr_demo, hr_io, ops_io


def _letters(index):
    result = ''
    while index:
        index, remainder = divmod(index - 1, 26)
        result = chr(65 + remainder) + result
    return result


def _example_rows(key):
    data = hr_demo.example()
    if key == 'people':
        for p in data[key]:
            yield dict(p, as_of=hr_demo.AS_OF, demo=hr_io.DEMO)
    elif key == 'lines':
        for line, values in data[key].items():
            row = dict(values, bp_line=line)
            for month, amount in values['by_month'].items():
                row[hr_io.MONTH_REVENUE[int(month[-2:]) - 1]] = amount
            yield row
    elif key == 'jobs':
        for identity, values in data[key].items():
            position, line = identity.split('@')
            yield dict(values, position=position, bp_line=line)
    else:
        for emp_id, rows in data[key].items():
            for r in rows:
                yield dict(r, emp_id=emp_id)


def _cell(address, value, style):
    if value is None:
        return ''
    if type(value) in (int, float):
        return f'<c r="{address}" s="{style}"><v>{value}</v></c>'
    text = escape(str(value))
    return f'<c r="{address}" s="{style}" t="inlineStr"><is><t>{text}</t></is></c>'


def _sheet(key, demo):
    _, keys, required, hint = hr_io._DEFS[key]
    if key == 'people' and demo:
        keys = [*keys, 'demo']
    fields = {item['key']: item['note'] for item in hr_io.fields()}
    choices = dict(perf='A,B+,B,C,D', perf_old='A,B+,B,C,D', perf_prev='A,B+,B,C,D',
                   role='员工,干部,合作', emp_type='正式,合作', passed='是,否', status='未开始,进行中,已完成,延期')
    fields.update(attendance='填写百分数，例如 98%。', month='填写 YYYYMM，例如 202611。',
                  potential='填已确认的 0–100 分，无评价请留空。', demo='示例用于试导入。自有记录请使用空白模板。')
    headers, cols, styles, rules, content = [], [], {}, [], []
    for i, field in enumerate(keys, 1):
        letter = _letters(i)
        title = hr_io.label(field)
        headers.append(_cell(letter + '1', title, 2 if field in required else 1))
        style = 3 if field in hr_io.MONEY else 0 if field in hr_io.NUMBERS else 4
        styles[field] = style
        width = max(16, len(title) * 2 + 3, 38 if field in ('action', 'detail') else 0)
        cols.append(f'<col min="{i}" max="{i}" width="{width}" style="{style}" customWidth="1"/>')
        attr = ('必填 · ' if field in required else '可选 · ') + title
        message = fields.get(field, hint)
        rule = (f'allowBlank="1" showInputMessage="1" promptTitle={quoteattr(attr)} prompt={quoteattr(message)} '
                f'sqref="{letter}2:{letter}{ops_io.LIMITS["rows"]+1}"')
        if field in choices:
            rules.append(f'<dataValidation type="list" {rule}><formula1>"{choices[field]}"</formula1></dataValidation>')
        else:
            rules.append(f'<dataValidation type="none" {rule}/>')
    if demo:
        for rownum, row in enumerate(_example_rows(key), 2):
            cells = []
            for i, field in enumerate(keys, 1):
                value = row.get(field)
                if value is None:
                    continue
                if field == 'passed':
                    value = '是' if value else '否'
                if field == 'attendance':
                    value = f'{value*100:g}%'
                cells.append(_cell(_letters(i) + str(rownum), value, styles[field]))
            content.append(f'<row r="{rownum}">{"".join(cells)}</row>')
    return (f'<worksheet xmlns="{ops_io._NS}"><sheetPr><tabColor rgb="FF245B4F"/></sheetPr>'
            '<sheetViews><sheetView workbookViewId="0">'
            '<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>'
            '</sheetView></sheetViews>'
            f'<cols>{"".join(cols)}</cols><sheetData><row r="1" ht="28" customHeight="1">'
            f'{"".join(headers)}</row>{"".join(content)}</sheetData>'
            f'<autoFilter ref="A1:{_letters(len(keys))}{len(content)+1}"/>'
            f'<dataValidations count="{len(rules)}">{"".join(rules)}</dataValidations></worksheet>')


@lru_cache(maxsize=2)
def workbook(demo=False):
    output = BytesIO()
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
    rels = 'http://schemas.openxmlformats.org/package/2006/relationships'
    with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
        def put(path, content):
            archive.writestr(path, (ops_io._XML + content).encode('utf-8'))

        sheets, links, types = [], [], []
        for i, (key, (title, *_)) in enumerate(hr_io._DEFS.items(), 1):
            path = f'worksheets/sheet{i}.xml'
            sheets.append(f'<sheet name={quoteattr(title)} sheetId="{i}" r:id="rId{i}"/>')
            links.append(f'<Relationship Id="rId{i}" Type="{ops_io._RELS}/worksheet" Target="{path}"/>')
            types.append(f'<Override PartName="/xl/{path}" ContentType="{mime}.worksheet+xml"/>')
            put('xl/' + path, _sheet(key, demo))
        demo_attr = (f'<definedNames><definedName name="{ops_io._DEMO_MARKER}" hidden="1">1</definedName>'
                     '</definedNames>') if demo else ''
        put('xl/workbook.xml', f'<workbook xmlns="{ops_io._NS}" xmlns:r="{ops_io._RELS}">'
            f'<sheets>{"".join(sheets)}</sheets>{demo_attr}</workbook>')
        put('xl/styles.xml', ops_io._STYLES.replace('FF102B42', 'FF215348').replace('FFE7F2F5', 'FFFFFEFA'))
        put('xl/_rels/workbook.xml.rels', f'<Relationships xmlns="{rels}">{"".join(links)}'
            f'<Relationship Id="styles" Type="{ops_io._RELS}/styles" Target="styles.xml"/></Relationships>')
        put('_rels/.rels', f'<Relationships xmlns="{rels}"><Relationship Id="rId1" '
            f'Type="{ops_io._RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        put('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            f'<Override PartName="/xl/workbook.xml" ContentType="{mime}.sheet.main+xml"/>'
            f'<Override PartName="/xl/styles.xml" ContentType="{mime}.styles+xml"/>{"".join(types)}</Types>')
    return output.getvalue()
