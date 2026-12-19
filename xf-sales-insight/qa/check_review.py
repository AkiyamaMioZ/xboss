"""Round-trip the real review workbook in an isolated local server and Chromium profiles."""
import os
from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile

from playwright.sync_api import expect, sync_playwright

from check_intake import upload
from harness import demo_server


PRIVATE = '仅供内部传阅的负责人和备注'
LINK = 'budget_pressure.kpi_gap'
SECOND = 'project_delay.ar_projects'


def filled(template, questions, links=None):
    """Edit the downloaded Excel package without any spreadsheet library."""
    out = BytesIO()
    votes = {'xl/worksheets/sheet2.xml': questions, 'xl/worksheets/sheet3.xml': links}
    with ZipFile(BytesIO(template)) as book, ZipFile(out, 'w', ZIP_DEFLATED) as result:
        for name in book.namelist():
            data = book.read(name)
            if votes.get(name):
                root = ET.fromstring(data)
                ns = root.tag.split('}')[0] + '}'
                for address, value in votes[name].items():
                    cell = root.find(f".//{{*}}c[@r='{address}']")
                    assert cell is not None, address
                    cell[:] = []
                    cell.set('t', 'inlineStr')
                    ET.SubElement(ET.SubElement(cell, ns+'is'), ns+'t').text = value
                data = ET.tostring(root, encoding='utf-8', xml_declaration=True)
            result.writestr(name, data)
    return out.getvalue()


def current(page):
    items = page.evaluate("async () => (await XF.ops.get('review')).current")
    return {row['code']: row['from'] for row in items}


def show(page, count):
    page.locator('#op-review').click()
    expect(page.locator('#review-count')).to_have_text(str(count))


def apply(page, count, restore=False):
    with page.expect_request('**/api/ops/review/apply') as sent:
        page.locator('#review-apply').click()
    payload = sent.value.post_data_json
    assert PRIVATE not in str(payload)
    changes = payload['changes']
    assert len(changes) == count and all(set(r) == {'id', 'from', 'state'} for r in changes)
    expect(page.locator('#op-dialog')).to_be_hidden()
    expect(page.locator('#op-toast')).to_have_text(
        f'已将 {count} 项恢复为常规推荐' if restore else f'已更新 {count} 项个人推荐偏好')
    expect(page.locator('#op-review')).to_be_focused()


def review(page):
    loc = page.locator
    page.goto('/insights.html?mode=library')
    show(page, 0)
    origin = page.evaluate("XF.ops.get('current')")
    with page.expect_download() as result:
        loc('#review-download').click()
    template = Path(result.value.path()).read_bytes()
    file = loc('#review-file')
    file.set_input_files(upload('空白.xlsx', template))
    expect(loc('#review-summary')).to_contain_text('69 项不调整')
    expect(loc('#review-footer')).to_be_hidden()
    for name, data, hint in [
        ('旧表.xls', template, '一次选择'),
        ('空文件.xlsx', b'', '非空'),
        ('太大.xlsx', b'x' * (3*1024*1024 + 1), '3 MB'),
        ('修改过.xlsx', filled(template, {'D6': '其他经营问题'}), '题号与问题不匹配'),
        ('错误意见.xlsx', filled(template, {'G6': '未知'}), '评审意见无效')
    ]:
        file.set_input_files(upload(name, data))
        expect(loc('#review-error')).to_contain_text(hint)
        expect(loc('#review-footer')).to_be_hidden()
    data = filled(template, {'G6': '暂缓', 'G7': '保留', 'G8': '待补充', 'G9': '优先', 'G10': '优先',
                             'H6': PRIVATE, 'I6': PRIVATE},
                  {'I6': '优先', 'I7': '暂缓', 'J7': PRIVATE, 'K7': PRIVATE})
    file_name = '复核<img src=x>.xlsx'
    item = upload(file_name, data)
    with page.expect_response('**/api/ops/review/preview') as preview:
        file.set_input_files(item)
    assert PRIVATE not in preview.value.text()
    expect(loc('#review-name')).to_have_text(file_name)
    expect(loc('#review-name img')).to_have_count(0)
    expect(loc('#review-summary')).to_contain_text('64 项不调整')
    expect(loc('.rv-choice')).to_have_count(5)
    expect(loc('.rv-choice[data-code="L01"]')).to_contain_text('联看')
    expect(loc('#review-linked')).to_be_visible()
    expect(loc('#review-apply')).to_be_disabled()
    loc('.rv-choice').first.click()
    assert loc('#review-all').evaluate('el=>el.indeterminate')
    loc('#review-current').click()
    expect(loc('#review-summary')).to_contain_text('暂无')
    loc('#review-import').click()
    expect(loc('#review-total')).to_have_text('1 / 5')
    page.keyboard.press('Escape')
    expect(loc('#op-review')).to_be_focused()
    assert current(page) == {}
    show(page, 0)
    file.set_input_files(item)
    expect(loc('#review-replace')).to_be_focused()
    page.keyboard.press('Tab')
    expect(loc('#review-skip')).to_be_focused()
    page.keyboard.press('Enter')
    expect(loc('#review-all')).to_be_focused()
    page.keyboard.press('Space')
    loc('.rv-choice[data-code="Q05"] input').uncheck()
    apply(page, 4)
    assert current(page) == {'Q01': 'mute', 'Q04': 'watch', 'L01': 'watch', 'L02': 'mute'}
    expect(loc('[data-do="watch"][data-id="budget_acceleration"]')).to_have_attribute('aria-pressed', 'true')
    expect(loc('[data-do="mute"][data-id="budget_pressure"]')).to_be_visible()
    feed = page.evaluate("XF.ops.get('feed')")
    assert 'budget_pressure' not in feed['ordered']
    assert {LINK, SECOND}.isdisjoint(r['key'] for r in feed['connections'])
    show(page, 4)
    file.set_input_files(item)
    expect(loc('#review-summary')).to_contain_text('4 项已一致')
    expect(loc('.rv-choice')).to_have_count(1)
    loc('#review-current').click()
    expect(loc('.rv-choice')).to_have_count(4)
    expect(loc('#review-apply')).to_be_disabled()
    # A different tab changes Q04. The whole stale batch must fail, including Q01 before it.
    loc('#review-all').check()
    page.evaluate("XF.ops.post('focus',{id:'budget_acceleration',state:'mute'})")
    loc('#review-apply').click()
    expect(loc('#review-error')).to_contain_text('个人推荐已变更')
    assert current(page) == {'Q01': 'mute', 'Q04': 'mute', 'L01': 'watch', 'L02': 'mute'}
    loc('#review-refresh').click()
    loc('.rv-choice[data-code="Q01"] input').check()
    apply(page, 1, restore=True)
    feed = page.evaluate("XF.ops.get('feed')")
    assert feed['connections'][0]['key'] == LINK and feed['connections'][0]['preferred']
    assert all(r['key'] != SECOND for r in feed['connections'])
    assert origin == page.evaluate("XF.ops.get('current')")
    assert PRIVATE not in page.evaluate('JSON.stringify([localStorage,sessionStorage,document.body.innerText])')
    print('PASS · blank / invalid / edited XLSX, selective changes, linked recommendations, stale rollback')
    return template


def touch(page, template):
    page.goto('/insights.html?mode=library')
    loc = page.locator
    loc('#op-review').tap()
    expect(loc('#review-count')).to_have_text('0')
    data = filled(template, {f'G{i}': '优先' for i in range(6, 66)}, {f'I{i}': '暂缓' for i in range(6, 15)})
    with page.expect_file_chooser() as picker:
        loc('#review-pick').tap()
    picker.value.set_files(upload('经营评审' * 15 + '.xlsx', data))
    expect(loc('.rv-choice')).to_have_count(69)
    loc('#review-all').tap()
    expect(loc('#review-total')).to_have_text('69 / 69')
    for w, h in [(320, 568), (568, 320), (768, 1024), (390, 844)]:
        page.set_viewport_size(dict(width=w, height=h))
        page.wait_for_timeout(85)
        assert page.evaluate("""() => {
            const els=[document.documentElement,...document.querySelectorAll('#dialog-body,.rv-choice,.rv-foot')];
            const b=document.querySelector('#review-apply'), r=b.getBoundingClientRect();
            return els.every(e=>e.scrollWidth<=e.clientWidth+1)
                && b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }"""), (w, h)
    loc('.rv-choice').last.tap()
    expect(loc('#review-total')).to_have_text('68 / 69')
    apply(page, 68)
    show(page, 68)
    loc('#review-current').tap()
    loc('#review-all').tap()
    apply(page, 68, restore=True)
    assert current(page) == {}
    print('PASS · 69-item touch review, 320/390/568/768, bulk restore, separate profile')


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        errors = []
        try:
            desktop = browser.new_page(base_url=url, viewport=dict(width=1366, height=768))
            phone = browser.new_page(base_url=url, viewport=dict(width=390, height=844), has_touch=True, is_mobile=True)
            for page in (desktop, phone):
                page.on('pageerror', lambda exc: errors.append(str(exc)))
            touch(phone, review(desktop))
            assert current(desktop) == {'Q04': 'mute', 'L01': 'watch', 'L02': 'mute'}
            assert not errors, errors
        finally:
            browser.close()


if __name__ == '__main__':
    main()
