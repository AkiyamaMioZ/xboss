"""跨页验收自有数据、缺数、旧链接和恢复。只写 harness 创建的临时数据库。"""
import csv
from io import BytesIO, StringIO
import os
from urllib.parse import parse_qs, urlencode, urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile

from playwright.sync_api import expect, sync_playwright

from harness import demo_server, full_layout

# 故意使用相同月份和代表处。切换版本时仅凭期间或地名无法发现串表。
MONTH, PREVIOUS = '202703', '202702'
NORTH, SOUTH = '潮北 & "一组"代表处', '溪谷办事处'
A = '区域月报 <b data-import-probe>甲</b> & 复核'
B = '应收专报 <i data-import-probe>乙</i>'
C = '仅收入 · 未提供目标和上期'
PROJECT = '工单 <em data-import-probe>核查</em> & "测试"'
CLIENT = '@样例客户 & "南区"'
BOOK = '月报 & 项目.xlsx'
BILL = '票据 & 复核.csv'


def workbook(page):
    """从页面提供的空模板构造两张自有表。保留物理空行，原表行号不能重新计数。"""
    data = {
        1: {
            1: ['会计期', '代表处', '预算（万元）', '费用（万元）', '差旅费（万元）', '收入（万元）', '回款（万元）'],
            3: [PREVIOUS, NORTH, '1.1', '1', '0.08', '1.87', '0.9'],
            4: [PREVIOUS, SOUTH, '0.5', '0.43', '0.06', '0.98', '0.62'],
            7: [MONTH, NORTH, '1.25', '1.550123', '0.012345', '2.000001', '0.8'],
            8: [MONTH, SOUTH, '0.5', '0.625', '0', '1.195678', '0'],
        },
        2: {
            1: ['会计期', '代表处', '固定码', '项目名称', '客户', '阶段', '完成度', '计划完成日', '最后推进日'],
            4: [PREVIOUS, NORTH, 'PX-107', PROJECT, CLIENT, '交付', '65%', '2027-03-19', '2027-02-26'],
            9: [MONTH, NORTH, 'PX-107', PROJECT, CLIENT, '验收', '82%', '2027-03-19', '2027-03-05'],
        },
    }
    template = page.request.get('/api/ops/template.xlsx')
    assert template.ok
    out = BytesIO()
    ns = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    with ZipFile(BytesIO(template.body())) as src, ZipFile(out, 'w', ZIP_DEFLATED) as dst:
        for path in src.namelist():
            blob = src.read(path)
            for index, rows in data.items():
                if path != f'xl/worksheets/sheet{index}.xml':
                    continue
                root = ET.fromstring(blob)
                body = root.find(ns + 'sheetData')
                body.clear()
                for line, values in rows.items():
                    row = ET.SubElement(body, ns + 'row', r=str(line))
                    for i, value in enumerate(values):
                        c = ET.SubElement(row, ns + 'c', r=f'{chr(65+i)}{line}', t='inlineStr')
                        ET.SubElement(ET.SubElement(c, ns + 'is'), ns + 't').text = value
                for name in ('dimension', 'autoFilter'):
                    root.find(ns + name).set('ref', f'A1:{chr(64+len(rows[1]))}{max(rows)}')
                blob = ET.tostring(root, encoding='utf-8', xml_declaration=True)
            dst.writestr(path, blob)
    return out.getvalue()


def csv_file(*rows):
    buf = StringIO(newline='')
    csv.writer(buf).writerows(rows)
    return buf.getvalue().encode('utf-8-sig')


def literal(page):
    # 业务字符串中包含无害的标签样式文本。它们只能出现在文本或属性值中。
    expect(page.locator('[data-import-probe]')).to_have_count(0)


def fits(page, width, selector):
    page.set_viewport_size({'width': width, 'height': 820})
    target = page.locator(selector).first
    expect(target).to_be_visible()
    # Chromium 的动态视口单位可能在下一帧才重新计算。
    page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
    gap = page.evaluate('document.documentElement.scrollWidth - innerWidth')
    assert gap <= 1, (page.url, width, gap)
    rect = target.bounding_box()
    assert rect and rect['x'] >= -1 and rect['x'] + rect['width'] <= width + 1, (selector, width, rect)
    literal(page)


def adopt(page, name, filename, payload, counts):
    page.goto('/sources.html')
    loc = page.locator
    expect(loc('#data-drop')).to_be_enabled()
    loc('#data-files').set_input_files(dict(name=filename, mimeType='application/octet-stream', buffer=payload))
    expect(loc('[data-do=commit]')).to_be_visible()
    loc('#batch-name').fill(name)
    loc('[data-do=recheck]').click()
    loc('[data-do=commit]').click()
    expect(loc('#dialog-title')).to_contain_text(name)
    literal(page)
    loc('#proceed').click()
    expect(loc('#current .in-name')).to_have_text(name)
    version = page.request.get('/api/ops/current').json()
    assert version['name'] == name and version['source'] == 'import' and not version['demo']
    assert version['counts'] == dict(zip(('ledger', 'projects', 'receivables'), counts))
    assert version['latest'] == MONTH
    return version['revision']


def home(page, name, revision):
    page.goto('/')
    loc = page.locator
    expect(loc('#month-stamp')).to_have_attribute('title', name)
    expect(loc('#month-stamp')).to_contain_text('2027 年 3 月')
    expect(loc('#month-stamp')).to_contain_text('已导入')
    expect(loc('#month-values')).not_to_contain_text('演示')
    expect(loc('#route-items')).not_to_contain_text('66个固定码')
    links = loc('#route-items a[data-open], #route-connection a[data-open], #month-values a')
    for href in links.evaluate_all('cards => cards.map(c => c.href)'):
        params = parse_qs(urlsplit(href).query)
        assert params['revision'] == [revision] and params['period'] == [MONTH]
    literal(page)


def current(page, version):
    expect(page.locator('#op-source')).to_have_text(version)
    expect(page.locator('#op-period')).to_have_value(MONTH)
    expect(page.locator('#op-period option[value="202611"]')).to_have_count(0)
    expect(page.locator('#op-office option[value="北京代表处"]')).to_have_count(0)
    literal(page)


def raw(container, n):
    table = container.locator('table.raw')
    expect(table.locator('tbody tr')).to_have_count(n)
    labels = table.locator('thead th').all_text_contents()
    return [dict(zip(labels, row.locator('td').all_text_contents(), strict=True))
            for row in table.locator('tbody tr').all()]


def missing(page, revision, question, reason):
    page.goto('/insights.html?' + urlencode(dict(revision=revision, period=MONTH, id=question)))
    expect(page.locator('#op-reading .no-result')).to_contain_text(reason)
    expect(page.locator('#main-chart')).to_have_count(0)
    expect(page.locator('#op-reading .metric-grid')).to_have_count(0)


def stale(page, url):
    for open_page in (lambda: page.goto(url), page.reload):
        open_page()
        expect(page.locator('#op-section .problem')).to_contain_text('数据已更新')
        expect(page.locator('#op-reading, .ledger-results, table.raw')).to_have_count(0)
    page.locator('#op-section .problem a[href="insights.html"]').click()


def ledger_and_projects(page, revision):
    loc = page.locator
    home(page, A, revision)
    summaries = loc('#month-values a').evaluate_all('links => links.map(a => a.title)')
    assert len(summaries) == 3 and summaries[:2] == ['收入 31,956.79元', '回款 8,000.00元'], summaries
    assert summaries[2].startswith('费用 21,751.23元'), summaries
    fits(page, 390, '#route-items .notice-card')
    loc('#route-items .notice-card').first.click()
    current(page, A)
    expect(loc('#op-reading .chart-caption')).to_be_visible()
    expect(loc('#op-reading')).not_to_contain_text('初次讨论')
    fits(page, 390, '#op-reading')
    loc('#op-tabs a[href*="mode=data"]').click()
    ledger = loc('.ledger-body')
    records = {r['代表处']: r for r in raw(ledger, 2)}
    assert set(records) == {NORTH, SOUTH}
    a = records[NORTH]
    assert BOOK in a['来源行'] and '第 7 行' in a['来源行'], a
    assert a['收入（元）'] == '20,000.01' and a['差旅费（元）'] == '123.45'
    assert a['订货额（元）'] == '—' and records[SOUTH]['回款（元）'] == '0.00'
    fits(page, 320, '.ledger-body')
    loc('#op-office').select_option(NORTH)
    expect(ledger.locator('table.raw tbody tr')).to_have_count(1)
    loc('#op-period').select_option(PREVIOUS)
    expect(ledger.locator('table.raw')).to_contain_text('18,700.00')
    assert '第 3 行' in raw(ledger, 1)[0]['来源行']
    loc('#op-period').select_option(MONTH)
    expect(ledger.locator('table.raw')).to_contain_text('20,000.01')
    loc('.ledger-results [data-route="budget_pressure"]').click()
    expect(loc('#op-reading .article-head h2')).to_contain_text('3,001.23元')
    bookmark = page.url
    params = parse_qs(urlsplit(bookmark).query)
    assert params['office'] == [NORTH] and params['revision'] == [revision]
    loc('.evidence-chips [data-source=ledger]').click()
    dialog = loc('#op-dialog')
    assert raw(dialog, 1)[0] == a
    fits(page, 320, '#op-dialog')
    dialog.locator('[data-jump=ledger]').click()
    expect(loc('#dialog-title')).to_have_text(NORTH)
    expect(dialog.locator('.entity-month')).to_have_count(2)
    loc('#dialog-back').click()
    assert raw(dialog, 1)[0]['来源行'] == a['来源行']
    loc('#dialog-close').click()
    print('PASS imported home cards, scope, amounts in fen, zero vs missing, physical source rows and history')

    fits(page, 1440, '#op-reading')
    loc('#op-tabs a[href*="mode=data"]').click()
    ledger.locator('[data-source=projects]').click()
    expect(ledger.locator('.record-status')).to_contain_text('重点项目')
    project, = raw(ledger, 1)
    assert project['固定码'] == 'PX-107' and project['项目名称'] == PROJECT
    assert '第 9 行' in project['来源行'] and project['完成度'] == '82%'
    literal(page)
    with page.expect_download() as capture:
        ledger.locator('.record-export').click()
    export_url = capture.value.url
    with capture.value.path().open(encoding='utf-8-sig', newline='') as stream:
        exported, = csv.DictReader(stream)
    assert exported['客户'] == "'" + CLIENT and exported['项目名称'] == PROJECT
    assert exported['行号'] == '9' and BOOK in exported['来源']
    ledger.locator('button[data-jump=projects]').click()
    expect(dialog.locator('.entity-lead h3')).to_have_text(PROJECT)
    expect(dialog.locator('.entity-month')).to_have_count(2)
    expect(dialog.locator('.entity-month').first).to_contain_text('82%')
    expect(dialog.locator('.entity-month').last).to_contain_text('65%')
    fits(page, 390, '#op-dialog')
    loc('#dialog-close').click()
    ledger.locator('[data-source=receivables]').click()
    expect(ledger.locator('.op-empty')).to_contain_text('没有记录')
    expect(ledger.locator('.record-export')).to_be_hidden()
    missing(page, revision, 'ar_overdue', '应收')
    missing(page, revision, 'kpi_gap', '目标')
    print('PASS literal markup, quoted customer export, project progression, no sample receivables or KPI targets')
    return bookmark, export_url


def bills_only(page, revision, prior):
    loc = page.locator
    home(page, B, revision)
    expect(loc('#month-values .stock-total')).to_be_visible()
    expect(loc('#month-values')).not_to_contain_text('收入')
    fits(page, 390, '#route-items .notice-card')
    expect(loc('#route-items')).to_contain_text('2,100.2元')
    expect(loc('#route-items')).not_to_contain_text('PX-107')
    stale(page, prior)
    current(page, B)
    loc('#op-tabs a[href*="mode=data"]').click()
    ledger = loc('.ledger-body')
    expect(ledger.locator('.op-empty')).to_contain_text('没有记录')
    expect(loc('.ledger-results')).to_have_count(0)
    ledger.locator('[data-source=projects]').click()
    expect(ledger.locator('.record-status')).to_contain_text('重点项目')
    expect(ledger.locator('.op-empty')).to_contain_text('没有记录')
    ledger.locator('[data-source=receivables]').click()
    rows = {r['单据号']: r for r in raw(ledger, 2)}
    assert rows['FP-411A']['应收原值（元）'] == '3,100.21'
    assert rows['FP-411A']['累计已收（元）'] == '1,000.01'
    assert rows['FP-411A']['客户'] == '<b data-import-probe>客户乙</b>'
    assert BILL in rows['FP-411A']['来源行'] and '第 4 行' in rows['FP-411A']['来源行']
    fits(page, 320, '.record-content')
    ledger.locator('[data-value="FP-411A"]').click()
    expect(loc('#dialog-title')).to_have_text('FP-411A')
    expect(loc('.entity-lead h3')).to_have_text(rows['FP-411A']['客户'])
    literal(page)
    loc('#dialog-close').click()
    bookmark = page.url
    assert parse_qs(urlsplit(bookmark).query)['revision'] == [revision]
    missing(page, revision, 'budget_pressure', '经营')
    page.goto('/insights.html?' + urlencode(dict(revision=revision, period=MONTH, id='ar_overdue')))
    expect(loc('#op-reading .article-head h2')).to_contain_text('2,100.2元')
    loc('#op-text').fill('查单据号 FP-411')
    loc('#op-text').press('Enter')
    expect(loc('#dialog-title')).to_have_text('FP-411')
    expect(loc('.entity-lead h3')).to_have_text('另一个客户')
    expect(loc('.entity-lead')).to_contain_text(NORTH)
    expect(loc('#op-dialog')).not_to_contain_text('FP-411A')
    loc('#dialog-close').click()
    print('PASS same-month replacement, stale bookmark + reload, CSV rows, partial payments and narrow layout')
    return bookmark


def run(page):
    assert not page.request.get('/api/ops/model').json()['online']
    a = adopt(page, A, BOOK, workbook(page), (4, 2, 0))
    link_a, export_a = ledger_and_projects(page, a)
    data = csv_file(['月份', '代表处', '单据号', '客户', '应收原值（元）', '累计已收（元）', '到期日'],
                    [MONTH, NORTH, 'FP-411', '另一个客户', '400', '0', '2027-04-02'], [],
                    [MONTH, NORTH, 'FP-411A', '<b data-import-probe>客户乙</b>', '3,100.21', '1,000.01', '2027-03-01'])
    b = adopt(page, B, BILL, data, (0, 0, 2))
    rejected = page.request.get(export_a)
    assert rejected.status == 400 and '数据已更新' in rejected.json()['error']
    link_b = bills_only(page, b, link_a)
    c = adopt(page, C, '仅收入.csv', csv_file(['会计期', '代表处', '收入'], [MONTH, NORTH, '732.56']), (1, 0, 0))
    assert len({a, b, c}) == 3
    home(page, C, c)
    expect(page.locator('#route-items .route-empty')).to_contain_text('暂时没有可计算的发现')
    expect(page.locator('.notice-card, .connection-card')).to_have_count(0)
    expect(page.locator('#month-values a')).to_have_count(1)
    expect(page.locator('#month-values a')).to_have_attribute('title', '收入 732.56元')
    page.locator('#month-values a').click()
    current(page, C)
    only, = raw(page.locator('.ledger-body'), 1)
    assert only['收入（元）'] == '732.56' and only['回款（元）'] == '—'
    expect(page.locator('.record-content')).not_to_contain_text('FP-411')
    page.locator('#op-text').fill('查单据号 FP-411A')
    page.locator('#op-text').press('Enter')
    expect(page.locator('#ask-help')).to_contain_text('找不到')
    expect(page.locator('#op-dialog')).to_be_hidden()
    page.goto('/sources.html#history')
    page.locator('.in-version').filter(has_text=A).locator('[data-do=restore]').click()
    page.locator('#proceed').click()
    expect(page.locator('#in-notice')).to_contain_text('已使用')
    assert page.request.get('/api/ops/current').json()['revision'] == a
    revived = page.request.get(export_a)
    assert revived.ok and 'PX-107' in revived.text() and 'FP-411A' not in revived.text()
    stale(page, link_b)
    current(page, A)
    page.goto(link_a)
    page.reload()
    current(page, A)
    expect(page.locator('#op-office')).to_have_value(NORTH)
    expect(page.locator('#op-reading .article-head h2')).to_contain_text('3,001.23元')
    literal(page)
    print('PASS single-field ledger, exact version restore and revived bookmark with original office')


if __name__ == '__main__':
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            page = browser.new_page(base_url=url, reduced_motion='reduce', viewport={'width': 1440, 'height': 900})
            full_layout(page)
            page.set_default_timeout(12000)
            errors = []
            page.on('pageerror', lambda e: errors.append((page.url, str(e), e.stack)))
            run(page)
            assert not errors, errors
        finally:
            browser.close()
