"""Exercise clipboard-free table intake against a disposable local database."""
import os
from base64 import b64decode

from playwright.sync_api import expect, sync_playwright

from check_intake import fits, upload
from harness import demo_server


def start(page):
    page.set_default_timeout(8000)
    page.add_init_script("""window.clipboardLookups = 0;
        Object.defineProperty(navigator, 'clipboard', {get() {
          window.clipboardLookups++; throw new Error('Unexpected clipboard lookup');
        }});""")
    page.goto('/sources.html')
    expect(page.locator('#paste-open')).to_be_enabled()


def open_paste(page, action='#paste-open'):
    page.locator(action).click()
    expect(page.locator('#paste-dialog')).to_be_visible()
    expect(page.locator('#paste-table')).to_be_focused()


def preview(page, text):
    loc = page.locator
    loc('#paste-table').fill(text)
    with page.expect_response('**/api/ops/preview') as response:
        loc('#paste-next').click()
    expect(loc('#paste-dialog')).not_to_be_visible()
    expect(loc('#paste-table')).to_have_value('')
    expect(loc('[data-do=cancel]')).to_be_visible()
    return response.value.json(), response.value.request.post_data_json


def use(page):
    with page.expect_response('**/api/ops/commit') as event:
        page.locator('#proceed').click()
    assert event.value.ok, event.value.text()
    expect(page.locator('#data-start')).to_be_visible()
    return page.request.get('/api/ops/current').json()


def desktop(page):
    start(page)
    loc = page.locator
    writes = []
    page.on('request', lambda r: writes.append(r.url) if r.method == 'POST' and '/api/ops/' in r.url else None)
    before = page.request.get('/api/ops/current').json()
    open_paste(page)
    expect(loc('#paste-next')).to_be_disabled()
    loc('#paste-table').fill('   \t\n')
    expect(loc('#paste-next')).to_be_disabled()
    loc('#paste-table').fill('暂存内容不能落盘')
    page.keyboard.press('Escape')
    expect(loc('#paste-table')).to_have_value('')
    expect(loc('#paste-open')).to_be_focused()
    open_paste(page)
    loc('#paste-table').fill('|会计期|代表处|收入|\n|---|---|---|\n|202610|漏列|')
    loc('#paste-next').click()
    expect(loc('#paste-error')).to_contain_text('第 3 行')
    assert not writes
    # Markdown alignment, escaped pipes and CSV quoting must survive conversion.
    markdown = '|会计期|代表处|收入|备注|\n|---|:---:|---:|---|\n|202610|东\\|南|1,200.20|<b data-paste>"原文"</b>|'
    report, _ = preview(page, markdown)
    assert report['ok'] and report['sheets'][0]['normalized']['revenue'] == '1,200.20 元'
    row = report['sheets'][0]['sample'][0]
    assert row['代表处'] == '东|南' and row['备注'] == '<b data-paste>"原文"</b>'
    expect(loc('#batch [data-paste]')).to_have_count(0)
    loc('[data-do=cancel]').click()
    print('PASS explicit paste, Escape, Markdown validation and literal markup')

    open_paste(page)
    duplicate = '{"会计期":"202610","代表处":"西南","收入":10,"收入":20}'
    report, body = preview(page, duplicate)
    assert '重复键' in report['error']
    assert b64decode(body['files'][0]['base64']).decode() == '[' + duplicate + ']'
    expect(loc('[data-do=commit]')).to_have_count(0)
    open_paste(page, '[data-do=paste][data-file="0"]')
    expect(loc('#paste-table')).to_have_value(duplicate)
    row = '{"会计期":"202610","代表处":"西南","收入":10.04,"原始编号":1234567890123456789}'
    report, _ = preview(page, row)
    assert report['ok'] and report['sheets'][0]['sample'][0]['原始编号'] == '1234567890123456789'
    open_paste(page, '[data-do=paste][data-file="0"]')
    report, _ = preview(page, row + '\n\n' + row.replace('西南', '东北'))
    assert report['ok'] and report['counts']['ledger'] == 2
    open_paste(page, '[data-do=paste][data-file="0"]')
    report, _ = preview(page, '{"月报":[' + row + '],"项目":[{"会计期":202610,"代表处":"西南","固定码":"P1","阶段":"验收"}]}')
    assert report['ok'] and report['counts']['projects'] == 1
    expect(loc('.in-file')).to_have_count(1)
    expect(loc('[data-do=sheet]')).to_have_count(2)
    loc('[data-do=cancel]').click()
    print('PASS original JSON duplicate keys and integers, object, JSON Lines and grouped sheets')

    limit = page.request.get('/api/ops/sources').json()['limits']['files']
    loc('#data-files').set_input_files([upload(f'月报{i}.csv', f'会计期,代表处,收入\n202610,东部{i},10')
                                       for i in range(limit)])
    expect(loc('[data-do=commit]')).to_be_visible()
    open_paste(page, '#batch [data-do=paste]:not([data-file])')
    count = len(writes)
    loc('#paste-table').fill('会计期,代表处,收入\n202610,东部,10')
    loc('#paste-next').click()
    expect(loc('#paste-error')).to_contain_text(f'每批最多 {limit} 份')
    assert len(writes) == count
    loc('#paste-close').click()
    expect(loc('.in-file')).to_have_count(limit)
    loc('[data-do=cancel]').click()
    print('PASS shared batch limit, no upload on rejection and intact previous draft')

    open_paste(page)
    tsv = '会计期\t驻地\t收入\t附注\n202610\t东部\t100\t"暂存内容不能落盘\n第二行"\n'
    report, body = preview(page, tsv)
    assert b64decode(body['files'][0]['base64']).decode() == tsv
    assert not report['ok'] and report['sheets'][0]['sample'][0]['附注'].endswith('\n第二行')
    assert all(url.endswith('/ops/preview') for url in writes)
    expect(loc('[data-do=commit]')).to_have_count(0)
    with page.expect_request('**/api/ops/suggest') as event:
        loc('#suggest-fields').click()
    assert '暂存内容不能落盘' not in event.value.post_data
    expect(loc('#suggest-result')).to_contain_text('手动')
    loc('[data-field=office]').select_option('驻地')
    loc('#batch-name').fill('十月经营')
    open_paste(page, '#batch [data-do=paste]:not([data-file])')
    report, body = preview(page, '会计期,代表处,固定码,阶段\n202610,东部,P1,交付')
    assert report['ok'] and len(set(f['name'] for f in body['files'])) == 2
    assert body['mapping']['0:0']['fields']['office'] == '驻地'
    expect(loc('#sheet-type')).to_have_value('projects')
    open_paste(page, '[data-do=paste][data-file="1"]')
    report, body = preview(page, '会计期,代表处,固定码,阶段\n202610,东部,P1,验收')
    assert report['ok'] and body['name'] == '十月经营'
    assert body['mapping']['0:0']['fields']['office'] == '驻地'
    expect(loc('.in-file')).to_have_count(2)
    fits(page, 320, 390, 922, 1440)
    loc('[data-do=commit]').click()
    expect(loc('#in-dialog')).to_be_visible()
    assert before == page.request.get('/api/ops/current').json()
    first = use(page)
    assert first['counts'] == dict(ledger=1, projects=1, receivables=0)
    assert '暂存内容不能落盘' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    assert not page.evaluate('window.clipboardLookups')
    print('PASS TSV multiline values, opt-in headers only, custom field mapping, append, edit and confirm')


def mobile(page):
    start(page)
    loc = page.locator
    loc('#paste-open').tap()
    expect(loc('#paste-table')).to_be_focused()
    for width, height in ((320, 568), (568, 320), (390, 844)):
        page.set_viewport_size(dict(width=width, height=height))
        # Rotation updates the viewport before the dialog recomputes its dynamic height.
        page.wait_for_function("""() => {
            const d = document.querySelector('#paste-dialog'), box = d.getBoundingClientRect();
            return !d.getAnimations().length && d.scrollWidth <= d.clientWidth &&
                   box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
        }""")
        expect(loc('#paste-next')).to_be_in_viewport(ratio=1)
    csv = '会计期,代表处,收入\n202611,东部,125.25'
    report, _ = preview(page, csv)
    assert report['ok'] and report['counts']['ledger'] == 1
    with page.expect_response('**/api/ops/preview'):
        loc('#batch-mode').select_option('months')
    expect(loc('#batch .in-roll-forward')).to_contain_text('新增 1 行')
    open_paste(page, '[data-do=paste][data-file="0"]')
    report, body = preview(page, csv.replace('125.25', '126'))
    assert report['ok'] and body['mode'] == 'months' and report['update']['kept']['projects'] == 1
    with page.expect_response('**/api/ops/preview') as event:
        loc('#data-files').set_input_files(upload('项目.csv', '会计期,代表处,固定码,阶段\n202611,东部,P1,验收'))
    assert event.value.json()['ok']
    expect(loc('#batch-mode')).to_have_value('months')
    expect(loc('#batch .in-roll-forward li')).to_have_count(2)
    loc('[data-do=commit]').tap()
    expect(loc('#in-dialog')).to_contain_text('新增 1 行')
    final = use(page)
    assert final['counts'] == dict(ledger=2, projects=2, receivables=0)
    answer = page.request.post('/api/ops/query', data={'text': '本月收入环比变化多少？'}).json()['direct']
    assert '126.00元' in answer and '26.00%' in answer, answer
    assert not page.evaluate('window.clipboardLookups')
    print('PASS phone portrait and landscape, CSV plus file, edit with monthly carry and verified +26%')


if __name__ == '__main__':
    with demo_server() as base, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            errors = []
            for test in (desktop, mobile):
                touch = test is mobile
                page = browser.new_page(base_url=base, locale='zh-CN', reduced_motion='reduce',
                                        is_mobile=touch, has_touch=touch,
                                        viewport=dict(width=390, height=844) if touch else dict(width=1366, height=768))
                page.on('pageerror', lambda exc: errors.append(str(exc)))
                test(page)
                page.close()
            assert not errors, errors
        finally:
            browser.close()
