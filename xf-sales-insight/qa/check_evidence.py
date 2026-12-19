"""Period-aware evidence, nested archives and responsive tables in a temporary demo."""
import csv
import os
from urllib.parse import parse_qs, urlencode, urlsplit

from harness import demo_server
from playwright.sync_api import expect, sync_playwright


RAW = '#op-dialog table.raw'
OFFICE = '北京代表处'
INVOICE = 'AR-202605-08'


def csv_rows(page, button):
    with page.expect_download() as captured:
        button.click()
    with captured.value.path().open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def open_record(page, button, source, key, period, office, touch=False, pinned=False):
    with page.expect_response('**/api/ops/entity?*') as received:
        if pinned:
            # Playwright's locator.click() scrolls a sticky cell back to its original column first.
            rect = button.bounding_box()
            page.mouse.click(rect['x'] + rect['width']/2, rect['y'] + rect['height']/2)
        elif touch:
            button.tap()
        else:
            button.click()
    r = received.value
    scope = parse_qs(urlsplit(r.url).query)
    for k, v in dict(source=source, key=key, period=period, office=office).items():
        assert scope.get(k) == [v], (scope, k, v)
    data = r.json()
    assert data['current'] and data['rows'][0]['period'] == period
    loc = page.locator
    expect(loc('#dialog-title')).to_have_text(key)
    expect(loc('.entity-summary').first.locator('dd').first).to_have_text(period)
    expect(loc('.entity-month').first).to_have_attribute('data-period', period)
    assert all(p <= period for p in loc('.entity-month').evaluate_all('rows=>rows.map(r=>r.dataset.period)'))
    url = parse_qs(urlsplit(loc('.entity-lead a').get_attribute('href')).query)
    assert url['period'] == [period] and url['office'] == [office] and url['revision'] == scope['revision']
    if data['association']:
        expect(loc('.linked-finance')).to_have_text(data['association'])
    else:
        expect(loc('.linked-finance')).to_have_count(0)
    return data


def fits(page, selector):
    page.wait_for_function("""selector=>{
        const b=document.querySelector(selector)?.getBoundingClientRect();
        return b && b.width>0 && b.left>=-1 && b.right<=innerWidth+1 &&
               document.documentElement.scrollWidth<=innerWidth+1;
    }""", arg=selector)


def monthly(page):
    loc = page.locator
    page.goto('/insights.html?id=budget_ytd')
    loc('.chart-caption [data-do=evidence]').click()
    dialog = loc('#op-dialog')
    expect(loc(RAW + ' tbody tr')).to_have_count(25)
    expect(dialog.locator('.record-status')).to_contain_text('88 行')
    query = dialog.locator('.record-query input')
    query.fill(OFFICE)
    expect(loc(RAW + ' tbody tr')).to_have_count(11)
    rows = csv_rows(page, dialog.locator('.record-export'))
    assert len(rows) == 11 and all(row['代表处'] == OFFICE for row in rows)
    assert [row['会计期'] for row in rows] == [f'2026{m:02d}' for m in range(11, 0, -1)]
    assert {'来源', '行号', '费用预算（元）', '实际费用（元）', '回款目标（元）', '毛利（元）'} <= rows[0].keys()
    area = dialog.locator('xb-evidence .op-scroll')
    controls = dialog.locator('.ev-nav')
    expect(controls).to_be_visible()
    expect(controls.locator('button').first).to_be_disabled()
    controls.locator('button').last.press('Enter')
    page.wait_for_function("document.querySelector('#op-dialog .op-scroll').scrollLeft>80")
    area.evaluate('el=>el.scrollTop=85')
    row = loc(RAW + ' tr[data-period="202608"]')
    expect(row.locator('td[data-label="费用预算（元）"]')).to_have_text(rows[3]['费用预算（元）'])
    expect(row.locator('.row-num')).to_contain_text(f"第 {rows[3]['行号']} 行")
    key = row.locator('[data-jump=ledger]')
    assert abs(row.locator('.ev-key').bounding_box()['x'] - area.bounding_box()['x']) < 3
    position = area.evaluate('el=>[el.scrollLeft,el.scrollTop]')
    assert min(position) > 0, position
    record = open_record(page, key, 'ledger', OFFICE, '202608', OFFICE, pinned=True)
    assert record['count'] > 12
    loc('.entity-month').nth(1).locator('summary').click()
    july = loc('.entity-period[data-period="202607"]')
    open_record(page, july, 'ledger', OFFICE, '202607', OFFICE)
    loc('#dialog-back').click()
    expect(july).to_be_focused()
    expect(loc('.entity-month[open]')).to_have_attribute('data-period', '202607')
    loc('#op-dialog .turn [aria-label="下一页"]').click()
    older = loc('.entity-period').first
    expect(older).to_have_attribute('data-period', '202508')
    open_record(page, older, 'ledger', OFFICE, '202508', OFFICE)
    page.keyboard.press('Escape')
    expect(older).to_be_focused()
    expect(loc('.entity-month').first).to_have_attribute('data-period', '202508')
    page.keyboard.press('Escape')
    expect(key).to_be_focused()
    expect(query).to_have_value(OFFICE)
    assert area.evaluate('el=>[el.scrollLeft,el.scrollTop]') == position, position
    controls.locator('button').first.click()
    expect(controls.locator('button').first).to_be_disabled()
    loc('#dialog-close').click()
    expect(loc('#op-period')).to_have_value('202611')
    print('PASS 88 rows, filtered full-year export, pinned key and return to prior period, page, focus and scroll')


def linked_history(page):
    loc = page.locator
    page.goto('/insights.html?id=ar_new')
    loc('.chart-caption [data-do=evidence]').tap()
    guide = loc('#op-dialog .ev-guide')
    guide.locator('summary').tap()
    expect(guide.locator('small')).to_be_visible()
    guide.locator('summary').tap()
    loc('#op-dialog .record-query input').fill(INVOICE)
    expect(loc(RAW + ' tbody tr')).to_have_count(2)
    row = loc(RAW + ' tr[data-period="202610"]')
    toggle = row.locator('.ev-fold')
    expect(row.locator('.ev-extra').first).to_be_hidden()
    toggle.tap()
    expect(toggle).to_have_attribute('aria-expanded', 'true')
    assert row.locator('td').count() == row.locator('td:visible').count()
    expect(row).to_contain_text('第 960 行')
    office = '深圳代表处'
    bill = open_record(page, row.locator('[data-jump=receivables]'), 'receivables', INVOICE,
                       '202610', office, True)
    assert bill['linked'][0]['key'] == 'AI-048'
    project = open_record(page, loc('.entity-links button').first, 'projects', 'AI-048',
                          '202610', office, True)
    assert INVOICE in [entry['key'] for entry in project['linked']]
    assert '按固定码关联' in project['association']
    loc('#dialog-back').tap()
    expect(loc('#dialog-title')).to_have_text(INVOICE)
    loc('#dialog-back').tap()
    expect(toggle).to_have_attribute('aria-expanded', 'true')
    expect(loc('#op-dialog .record-query input')).to_have_value(INVOICE)
    expect(row.locator('[data-label=关联固定码]')).to_be_visible()
    fits(page, RAW)
    loc('#dialog-close').tap()
    print('PASS historical invoice to linked project in the same month and office, expanded fields preserved')


def inline(page):
    loc = page.locator
    page.goto('/insights.html?mode=data&source=ledger&metric=revenue&window=ytd')
    search = loc('.ledger-body .record-query input')
    search.fill('202605')
    expect(loc('table.raw tbody tr')).to_have_count(8)
    expect(loc('table.raw thead th').nth(2)).to_have_text('收入（元）')
    expect(loc('table.raw thead th').nth(3)).to_have_text('收入目标（元）')
    button = loc('table.raw [data-value="北京代表处"]')
    open_record(page, button, 'ledger', OFFICE, '202605', OFFICE, True)
    loc('#dialog-close').tap()
    expect(search).to_have_value('202605')
    expect(loc('#op-period')).to_have_value('202611')
    expect(loc('table.raw tbody tr')).to_have_count(8)
    print('PASS in-page ledger opens the row month and preserves the parent accounting period')


def alerts(page):
    loc = page.locator
    catalog = page.request.get('/api/ops/alerts').json()['catalog']
    metrics = {'ar_days':'逾期天数', 'ar_balance':'逾期余额', 'project_delay':'延期天数',
               'project_idle':'未推进天数', 'expense_overrun':'超支额'}
    for c in catalog:
        query = dict(mode='alerts', rule=c['id'], op=c['defaultOp'], value=c['defaultValue'])
        page.goto('/insights.html?' + urlencode(query))
        panel = loc('.alert-body xb-evidence')
        row = panel.locator('tbody tr').first
        expect(row).to_be_visible()
        name = metrics.get(c['id'], '达成率')
        expect(panel.locator('th').nth(2)).to_have_text(name)
        expect(row.locator('.ev-metric')).to_be_visible()
        expect(row.locator('.ev-metric')).to_have_attribute('data-label', name)
        fits(page, '.alert-body xb-evidence')
        if c['id'] != 'ar_days':
            continue
        for width, height in ((320,568), (390,844), (768,1024), (844,390), (1024,768), (1280,720)):
            page.set_viewport_size(dict(width=width, height=height))
            fits(page, '.alert-body xb-evidence')
            if width <= 390:
                expect(row.locator('[data-label=逾期余额]')).to_be_visible()
                expect(row.locator('[data-label=应收原值]')).to_be_hidden()
                row.locator('.ev-fold').tap()
                expect(row.locator('[data-label=应收原值]')).to_be_visible()
                assert panel.locator('.op-scroll').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
                row.locator('.ev-fold').tap()
            else:
                expect(row.locator('[data-label=应收原值]')).to_be_visible()
        page.set_viewport_size(dict(width=390, height=844))
    print('PASS all eight alert metrics lead, mobile row expansion and six viewport sizes')


def association(page):
    # Hand the UI a different presentation sentence. No parsing of the old record string.
    value = '关联摘要 · 核实 <b>原始字段</b> & 金额'
    def intercept(route):
        response = route.fetch()
        route.fulfill(response=response, json={**response.json(), 'association': value, 'record':'未收余额错误'})

    page.route('**/api/ops/entity?*', intercept)
    page.goto('/insights.html?mode=data&source=receivables&key=' + INVOICE)
    expect(page.locator('.linked-finance')).to_have_text(value)
    expect(page.locator('.linked-finance b')).to_have_count(0)
    expect(page.locator('#op-dialog')).not_to_contain_text('未收余额错误')
    value = ''
    page.locator('.entity-links button').first.click()
    expect(page.locator('#dialog-title')).to_have_text('AI-048')
    expect(page.locator('.entity-summary').first).to_be_visible()
    expect(page.locator('.linked-finance')).to_have_count(0)
    print('PASS structured association, literal delimiters and markup, empty association')


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        errors = []
        try:
            for mobile in (False, True):
                size = dict(width=390, height=844) if mobile else dict(width=1024, height=768)
                page = browser.new_page(base_url=url, viewport=size, has_touch=mobile,
                                        is_mobile=mobile, reduced_motion='reduce')
                page.set_default_timeout(8000)
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('response', lambda r: errors.append((r.status, r.url)) if r.status>=400 else None)
                if mobile:
                    linked_history(page)
                    inline(page)
                    alerts(page)
                else:
                    monthly(page)
                    association(page)
                page.close()
                assert not errors, errors
        finally:
            browser.close()


if __name__ == '__main__':
    main()
