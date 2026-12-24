"""Import one month, extend, correct a complete month, inspect and restore. Isolated loopback DB."""
import os
from playwright.sync_api import sync_playwright, expect
from harness import demo_server
from check_intake import upload, fits


def update(page):
    loc = page.locator

    def current():
        return page.request.get('/api/ops/current').json()

    def provide(files, months=True):
        loc('#data-files').set_input_files(files)
        expect(loc('[data-do=commit]')).to_be_visible()
        if months:
            expect(loc('#batch-mode')).to_have_value('replace')
            with page.expect_response('**/api/ops/preview') as result:
                loc('#batch-mode').select_option('months')
            expect(loc('#batch-mode')).to_have_value('months')
            return result.value.json()

    def use():
        with page.expect_response('**/api/ops/commit') as reply:
            loc('#proceed').click()
        assert reply.value.ok, reply.value.text()
        expect(loc('#data-start')).to_be_visible()
        return current()

    page.goto('/sources.html')
    expect(loc('#data-drop')).to_be_enabled()
    headings = '会计期,代表处,收入（元）,收入目标,订货额,回款额\n'
    provide([upload('月报.csv', headings + '202610,东部,100,123,140,80\n202610,南部,50,40,50,50'),
             upload('项目.csv', '会计期,代表处,固定码,阶段\n202610,东部,A-001,交付')], False)
    expect(loc('#batch-mode')).to_have_count(0)
    loc('[data-do=commit]').click()
    base = use()
    assert base['counts'] == dict(ledger=2, projects=1, receivables=0)
    task = dict(id='kpi_gap', state='open', period='202610', revision=base['revision'],
                office='东部', note='核对收入差额及订单履约', due='2020-01-01')
    page.evaluate("t => XF.post('ops/task', t)", task)
    report = provide(upload('本月.csv', headings + '202611,东部,108,120,132,95\n202611,南部,48,42,60,46'))
    assert report['ok'] and report['update']['kept'] == base['counts']
    expect(loc('#batch .in-roll-forward')).to_contain_text('新增 2 行')
    expect(loc('#batch-finish')).to_contain_text('共 5 行')
    fits(page, 320, 390, 900, 1280)
    loc('[data-do=commit]').click()
    expect(loc('#in-dialog')).to_contain_text('新增 2 行')
    assert report['carry_count'] == 1
    expect(loc('#carry-tasks')).not_to_be_checked()
    loc('#carry-tasks').check()
    assert current() == base
    page.keyboard.press('Escape')
    expect(loc('#in-dialog')).not_to_be_visible()
    loc('[data-do=commit]').click()
    expect(loc('#carry-tasks')).not_to_be_checked()
    loc('#carry-tasks').check()
    full = use()
    assert full['counts'] == dict(ledger=4, projects=1, receivables=0)
    query = page.request.post('/api/ops/query', data={'text': '本月收入环比变化多少？'})
    answer = query.json()
    assert '156.00元' in answer['direct'] and '增加6.00元' in answer['direct'] and '4.00%' in answer['direct'], answer
    print('PASS 仅传十一月，十月和项目清单原样保留，收入环比 4%')
    page.goto('/')
    expect(loc('[data-due]')).to_contain_text('跟进已到期')
    expect(loc('[data-due]')).not_to_contain_text(task['note'])
    loc('[data-due]').click()
    expect(loc('.task-section')).to_contain_text('往期待复查')
    expect(loc('.task-entry')).to_contain_text(task['note'])
    loc('[data-do="recheck-task"]').click()
    expect(loc('.recheck-copy')).to_contain_text('本期仍有预警')
    links = loc('.recheck-copy a')
    expect(links).to_have_count(2)
    for i, period in enumerate(['202610', '202611']):
        href = links.nth(i).get_attribute('href')
        assert 'period=' + period in href and 'id=kpi_gap' in href and full['revision'] in href
    for i, amount in enumerate(['23元', '12元']):
        expect(links.nth(i)).to_contain_text(amount)
    for width in (320, 390, 1280):
        page.set_viewport_size({'width': width, 'height': 820})
        page.wait_for_function("""() => document.documentElement.scrollWidth <= innerWidth &&
            document.getElementById('dialog-body').scrollWidth <= document.getElementById('dialog-body').clientWidth""")
    page.keyboard.press('Escape')
    print('PASS 主动提示到期跟进，确认后跨版本保留，原月份及所选月份逐条可核验')
    page.goto('/sources.html')
    expect(loc('#data-drop')).to_be_enabled()
    report = provide(upload('重报.csv', headings + '202611,东部,101,123,130,70'))
    assert report['ok']
    expect(loc('#batch .in-roll-forward')).to_contain_text('1 条原记录未出现')
    expect(loc('[data-do=commit]')).to_be_disabled()
    for check in loc('.rev-gate input[type=checkbox]').all():
        check.check()
    expect(loc('[data-do=commit]')).to_be_disabled()
    loc('.rev-reason input').fill('十一月重报，已核对收入和未保留记录')
    fits(page, 320, 390)
    loc('[data-do=commit]').click()
    expect(loc('#in-dialog')).to_contain_text('重报 2 → 1 行')
    expect(loc('#in-dialog')).to_contain_text('1 条原记录未出现')
    fits(page, 320, 390)
    smaller = use()
    assert smaller['counts'] == dict(ledger=3, projects=1, receivables=0)
    assert not page.evaluate("async () => (await XF.ops.get('feed')).tasks.length")
    loc('.in-tabs a[href="#history"]').click()
    expect(loc('.in-version')).to_have_count(4)
    expect(loc('.in-version').first).to_contain_text('1 条原记录未出现')
    fits(page, 320, 390, 960)
    loc('.in-version').nth(1).locator('[data-do=restore]').click()
    loc('#proceed').click()
    expect(loc('.in-version').nth(1).locator('.in-status')).to_be_visible()
    assert full == current()
    assert page.evaluate("async () => (await XF.ops.get('feed')).tasks[0].note") == task['note']
    print('PASS 同月全表重报，覆盖范围提示、取消和整版回退')


if __name__ == '__main__':
    with demo_server() as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            page = browser.new_page(base_url=base, locale='zh-CN', reduced_motion='reduce')
            page.set_default_timeout(8000)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            update(page)
            assert not errors, errors
        finally:
            browser.close()
