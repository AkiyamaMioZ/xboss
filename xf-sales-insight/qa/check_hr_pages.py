"""Headless regression for the HR ledger and independent editing page."""
import csv
from io import StringIO
import os

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


def download(page, selector):
    with page.expect_download() as event:
        page.locator(selector).click()
    file = event.value
    assert file.suggested_filename.endswith('.csv')
    return list(csv.reader(StringIO(file.path().read_text(encoding='utf-8-sig'))))


def maintenance(page):
    page.goto('/hr-data.html')
    page.locator('#grid-filter [data-view=absent]').click()
    expect(page.locator('#grid .empty')).to_be_visible()
    page.locator('#grid-filter [data-view=all]').click()
    for scope in ('line','expect','output','person'):
        page.locator('#tabs [data-tab=' + scope + ']').click()
        expect(page.locator('#grid tbody tr input').first).to_be_visible()
        assert len(download(page,'#tpl')) > 1
    page.locator('#grid-q').fill('H0001')
    cell = page.locator('#grid input[data-key=H0001][data-field=target]')
    initial = cell.input_value()
    cell.fill('545.25')
    page.locator('#save').click()
    expect(page.locator('#grid input[data-key=H0001][data-field=target].src-manual')).to_be_visible()
    text = page.locator('#imp-text')
    text.fill('工号,年度目标（万元）\n这个人不存在,1234')
    page.locator('#preview').click()
    expect(page.locator('#imp-result .st-err')).to_have_count(1)
    expect(page.locator('#commit')).to_have_count(0)
    text.fill('工号,年度目标（万元）\nH0001,765')
    page.locator('#preview').click()
    expect(page.locator('#commit')).to_be_visible()
    text.fill('工号,年度目标（万元）\nH0001,999.123456')
    expect(page.locator('#commit')).to_have_count(0)
    page.locator('#preview').click()
    page.locator('#commit').click()
    expect(cell).to_have_value('999.123456')
    page.locator('#undo-batch').click()
    expect(cell).to_have_value('545.25')
    cell.fill('')
    page.locator('#save').click()
    expect(cell).to_have_value(initial)
    page.locator('#tabs [data-tab=history]').click()
    expect(page.locator('#grid')).to_contain_text('撤销')
    page.locator('#grid-q').fill('H0001')
    expect(page.locator('#grid')).to_contain_text('表格导入')
    page.locator('#grid [data-undo]').first.click()
    expect(page.locator('#grid')).to_contain_text('撤销第')
    print('Maintenance tabs, preview validation, save, reset, batch and single undo passed.', flush=True)


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            page = browser.new_page(base_url=url)
            errors = []
            page.on('pageerror', lambda exc: errors.append(str(exc)))
            for width in (1440, 390):
                page.set_viewport_size(dict(width=width, height=844))
                page.goto('/hr-efficiency.html')
                expect(page.locator('.mini-table td').first).to_be_visible()
                assert len(download(page, '#export')) > 1
                page.locator('.section-tabs a[href*="view=dept"]').click()
                page.locator('.mini-expand').first.click()
                expect(page.locator('.mini-parts:visible')).to_have_count(1)
                page.locator('.section-tabs a[href*="view=person"]').click()
                page.locator('#person-search').fill('H0001')
                expect(page.locator('.mini-table tbody')).to_contain_text('H0001')
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
            page.on('dialog', lambda d: d.accept() if d.type == 'confirm' else d.dismiss())
            maintenance(page)
            assert not errors, errors
        finally:
            browser.close()


if __name__ == '__main__':
    main()
