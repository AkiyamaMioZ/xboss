"""Browser acceptance for the daily executive workflow. Isolated local demo, no model."""
import os
import re
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright
from harness import demo_server, full_layout


def fits(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), page.url


def inquiry(page, text):
    page.locator('#op-text').fill(text)
    with page.expect_response('**/api/ops/query') as response:
        page.locator('#op-text').press('Enter')
    return response.value.json()


def cockpit(page):
    loc = page.locator
    page.goto('/?scene=road')
    expect(loc('#route-items .notice-card')).to_have_count(2)
    expect(loc('#route-connection .connection-card')).to_be_visible()
    expect(loc('#nav-updated')).to_contain_text('统计模式')
    assert not loc('#lp-rail-tab').is_visible()
    # Mark only actual measures. Project codes and escaped text must round-trip.
    title = "AI-024 与 AR-202610-09 及 O'Brien <测算> 总额-2,310.05万元，3笔"
    readable = page.evaluate("""text=>{
        const node=document.createElement('div');
        node.innerHTML=XF.ops.emphasize(text);
        return [node.textContent,Array.from(node.querySelectorAll('b'),x=>x.textContent)];
    }""", title)
    assert readable == [title, ['-2,310.05万元', '3笔']], readable
    first = loc('#route-items a').first.get_attribute('data-open')
    loc('#stream-pause').click()
    expect(loc('#stream-pause')).to_have_attribute('aria-pressed', 'true')
    loc('[data-dir="1"]').click()
    assert first != loc('#route-items a').first.get_attribute('data-open')
    loc('[data-dir="-1"]').click()
    assert first == loc('#route-items a').first.get_attribute('data-open')
    page.keyboard.press('f')
    page.wait_for_function('LP.stage.zen && document.querySelector(".welcome").inert')
    page.keyboard.press('Escape')
    page.wait_for_function('!LP.stage.zen && !document.querySelector(".welcome").inert')
    link = loc('.connection-card')
    pair = parse_qs(urlsplit(link.get_attribute('href')).query)
    link.click()
    expect(loc('.pair-panel')).to_be_visible()
    expect(loc('.compare-tiles a')).to_have_count(2)
    assert loc('#op-office').input_value() == pair['office'][0]
    loc('.compare-tiles a:not(.current)').click()
    expect(loc('.pair-panel')).to_be_visible()
    expect(loc('#main-chart svg')).to_have_count(1)
    assert parse_qs(urlsplit(page.url).query)['id'] == pair['also']
    fits(page)
    print('PASS cockpit · rotating recommendations, pause, full-screen controls and same-scope linked signals')


def evidence(page):
    loc = page.locator
    page.goto('/insights.html?id=budget_pressure')
    expect(loc('.article-head h2')).to_contain_text('2家超预算')
    expect(loc('.metric-grid dd')).to_have_count(4)
    expect(loc('#main-chart .plot-point')).to_have_count(8)
    loc('.op-why summary').click()
    expect(loc('.op-why blockquote')).to_contain_text('费用管控')
    loc('.op-why summary').click()
    loc('.chart-caption [data-do=evidence]').click()
    expect(loc('.op-table.raw .row-num')).to_have_count(8)
    loc('.record-query input').fill('北京')
    expect(loc('.op-table.raw .row-num')).to_have_count(1)
    with page.expect_download() as down:
        loc('.record-export').click()
    data = down.value.path().read_text('utf-8-sig')
    assert '北京代表处' in data and '上海代表处' not in data and '行号' in data
    loc('.op-table.raw .row-link').first.click()
    expect(loc('#dialog-title')).to_have_text('北京代表处')
    expect(loc('.entity-list .entity-month')).to_have_count(12)
    page.keyboard.press('Escape')
    expect(loc('#op-dialog.record-dialog')).to_be_visible()
    expect(loc('.record-query input')).to_have_value('北京')
    page.keyboard.press('Escape')
    loc('.plot-point').first.focus()
    page.keyboard.press('Enter')
    expect(loc('#op-office')).to_have_value('北京代表处')
    expect(loc('.article-head h2')).to_contain_text('349.21万元')
    result = inquiry(page, '上月呢')
    assert (result.get('period'), result.get('office'), result.get('id')) == ('202610', '北京代表处', 'budget_pressure'), result
    expect(loc('#op-period')).to_have_value('202610')
    expect(loc('#main-chart svg')).to_have_count(1)
    result = inquiry(page, '换成上海')
    assert result.get('office') == '上海代表处', result
    expect(loc('#op-office')).to_have_value('上海代表处')
    result = inquiry(page, '查天津代表处收入')
    assert 'error' in result
    expect(loc('#ask-help')).to_contain_text('代表处')
    expect(loc('#op-office')).to_have_value('上海代表处')
    print('PASS evidence · keyboard SVG drill, trace to raw row, CSV scope, archive back stack and follow-ups')


def projects(page):
    loc = page.locator
    page.goto('/insights.html?id=ar_projects')
    expect(loc('.article-head h2')).to_contain_text('AI-024')
    expect(loc('.evidence-chips button')).to_have_count(2)
    expect(loc('.plot-point .category').first).to_have_text('AI-024')
    loc('.plot-point').first.click()
    expect(loc('#dialog-title')).to_have_text('AI-024')
    expect(loc('.entity-links')).to_contain_text('单据')
    invoice = loc('.entity-links button').first.get_attribute('data-value')
    loc('.entity-links button').first.click()
    expect(loc('#dialog-title')).to_have_text(invoice)
    expect(loc('.entity-summary').first).to_contain_text('应收原值')
    loc('#dialog-back').click()
    expect(loc('#dialog-title')).to_have_text('AI-024')
    loc('#dialog-close').click()
    page.goto('/?scene=space')
    expect(loc('.connection-card')).to_be_visible()
    loc('#topic').fill('AI-017进度')
    loc('#topic').press('Enter')
    expect(loc('#dialog-title')).to_have_text('AI-017')
    expect(loc('.entity-summary').first).to_contain_text('完成度')
    loc('#dialog-close').click()
    expect(page).not_to_have_url(re.compile('key='))
    data = inquiry(page, '2026年10月北京代表处回款多少')
    assert data.get('mode') == 'data', data
    expect(loc('.ledger-answer strong')).to_have_text(data['direct'].split(' ')[-1])
    expect(loc('.ledger-answer')).to_contain_text('去年同期')
    recent = inquiry(page, '上月呢')
    assert recent.get('period') == '202609' and recent.get('metric') == 'cash', recent
    expect(loc('.ledger-answer strong')).to_have_text(recent['direct'].split(' ')[-1])
    actual = inquiry(page, '2026年11月差旅费多少')
    assert (actual.get('office'), actual.get('metric')) == ('北京代表处', 'travel'), actual
    expect(loc('.ledger-answer strong')).to_have_text('5,408,931.12元')
    expect(loc('.op-table.raw .row-num')).to_have_count(1)
    print('PASS projects · fixed code, linked invoice, explicit AI-017, exact amount and ledger row')


def feedback(page):
    loc = page.locator
    page.goto('/insights.html?mode=library')
    expect(loc('.question-box')).to_have_count(60)
    loc('[data-subject="固定码项目"]').click()
    expect(loc('.question-box')).to_have_count(10)
    loc('#library-search').fill('project_delay')
    expect(loc('.question-box')).to_have_count(1)
    loc('[data-do=watch]').click()
    expect(loc('[data-do=watch]')).to_have_attribute('aria-pressed', 'true')
    loc('a.lib-link').click()
    expect(loc('.focus-button')).to_have_attribute('aria-pressed', 'true')
    loc('.op-why summary').click()
    expect(loc('.op-why')).to_contain_text('我关注的')
    loc('.op-why summary').click()
    loc('.op-action button').click()
    loc('#op-dialog textarea').fill('核实延期项目交付节点 <依据>')
    loc('#op-dialog input[type=date]').fill('2026-12-20')
    loc('#op-dialog button[type=submit]').click()
    expect(loc('.op-action')).to_contain_text('核实延期项目交付节点 <依据>')
    expect(loc('#op-tabs [href*="mode=tasks"] small')).to_have_text('1')
    for fmt in ('md', 'html'):
        loc('#op-report').click()
        expect(loc('.report-options')).to_contain_text('个人跟进备注')
        with page.expect_download() as doc:
            loc('[data-format="'+fmt+'"]').click()
        content = doc.value.path().read_text()
        assert ('核实延期项目交付节点' in content) == (fmt == 'md')
    loc('#op-tabs [href*="mode=tasks"]').click()
    expect(loc('.task-entry')).to_have_count(1)
    loc('.task-check').click()
    expect(loc('.task-entry.done')).to_have_count(1)
    page.reload()
    expect(loc('.task-entry.done')).to_have_count(1)
    loc('[data-do=task]').click()
    loc('[data-do=remove]').click()
    loc('[data-do=confirm]').click()
    expect(loc('.task-entry')).to_have_count(0)
    page.goto('/insights.html?id=project_delay')
    loc('.op-why summary').click()
    loc('[data-do=mute]').click()
    expect(loc('.op-toast')).to_contain_text('已减少推荐')
    page.goto('/insights.html?mode=library&source=mute')
    expect(loc('.question-box')).to_have_count(1)
    loc('[data-do=mute]').click()
    expect(loc('.question-box')).to_have_count(0)
    print('PASS library · search, watch, reason, task editing, local persistence, completion, removal and unmute')


def links_and_changes(page):
    loc = page.locator
    page.goto('/insights.html?mode=links')
    expect(loc('.joint-card')).to_have_count(9)
    expect(loc('.joint-matches a')).to_have_count(14)
    res = inquiry(page,'有哪些代表处超预算还收入不达标')
    assert res.get('mode') == 'links', res
    expect(loc('.joint-card')).to_have_count(1)
    expect(loc('.joint-matches a')).to_have_count(2)
    expect(loc('.joint-matches a').first).to_contain_text('北京代表处')
    loc('.joint-matches a').first.click()
    expect(loc('.compare-tiles')).to_contain_text('349.21万元')
    expect(loc('.compare-tiles')).to_contain_text('7,017.96万元')
    expect(loc('.change-lead')).to_contain_text('北京代表处')
    page.goto('/insights.html?id=ar_overdue')
    expect(loc('.change-figures .count-new b')).to_have_text('8')
    expect(loc('.change-figures .count-ongoing b')).to_have_text('6')
    expect(loc('.change-figures .count-clear b')).to_have_text('3')
    loc('.change-figures .count-new').click()
    expect(loc('.change-dialog tbody tr')).to_have_count(8)
    key = loc('.change-dialog .row-link').first.inner_text().strip()
    loc('.change-dialog input').fill(key)
    expect(loc('.change-dialog tbody tr')).to_have_count(1)
    with page.expect_download() as csv:
        loc('.change-dialog .record-export').click()
    rows = csv.value.path().read_text('utf-8-sig').splitlines()
    assert len(rows) == 2 and key in rows[1] and '202610' in rows[0]
    loc('.change-dialog .row-link').click()
    expect(loc('#dialog-title')).to_have_text(key)
    page.keyboard.press('Escape')
    expect(loc('.change-dialog input')).to_have_value(key)
    loc('.change-dialog input').fill('')
    loc('.change-dialog [data-state="clear"]').click()
    expect(loc('.change-dialog tbody tr')).to_have_count(3)
    page.keyboard.press('Escape')
    page.goto('/insights.html?id=ar_new&period=202402')
    expect(loc('.change-strip')).to_contain_text('两期均未触发')
    page.goto('/insights.html?id=kpi_turn&period=202402')
    expect(loc('.change-figures .count-ongoing b')).to_have_text('5')
    page.goto('/insights.html?id=budget_pressure')
    loc('.new-alerts').click()
    expect(loc('#library-filter')).to_have_value('new')
    expect(loc('.question-box')).to_have_count(7)
    expect(loc('.question-box .prior').first).to_contain_text('上月')
    loc('#library-filter').select_option('clear')
    expect(loc('.question-box')).to_have_count(1)
    print('PASS joint office signals, month-on-month entity changes, linked history, CSV, filtered alerts')


def mobile(page):
    loc = page.locator
    page.goto('/?scene=lake')
    expect(loc('#route-items .notice-card').first).to_be_visible()
    for w,h in [(320,568),(360,640),(390,844),(412,915),(540,720),(844,390),(1024,768),(1280,720)]:
        page.set_viewport_size(dict(width=w, height=h))
        page.wait_for_timeout(220)
        fits(page)
        overlap = page.evaluate("""() => {
          const rect=s=>document.querySelector(s).getBoundingClientRect();
          const cards=[...document.querySelectorAll('#route-items a')].map(a=>a.getBoundingClientRect()).filter(r=>r.width);
          return {gap:rect('#askbar').top-cards.at(-1).bottom, hud:rect('.lp-hud').top-rect('#askbar').bottom};
        }""")
        assert min(overlap.values()) >= -1,(w,h,overlap)
    page.set_viewport_size(dict(width=390, height=844))
    loc('#route-items .notice-card').first.tap()
    expect(loc('.op-reading h2').first).to_be_visible()
    fits(page)
    loc('.chart-caption [data-do=evidence]').tap()
    expect(loc('#op-dialog .op-table')).to_be_visible()
    fits(page)
    loc('#dialog-close').tap()
    for suffix in ('?mode=links','?mode=tasks','?mode=data','?mode=library','?id=budget_pressure','?id=project_stage'):
        page.goto('/insights.html'+suffix)
        expect(loc('#op-ask')).to_be_visible()
        for w in (320,390,768,931,1023,1440):
            page.set_viewport_size(dict(width=w,height=780))
            page.wait_for_timeout(75)
            fits(page)
    print('PASS touch and layout · eight cockpit sizes and six views at six widths')


def model_queue(page):
    """Simulate saturation; the separate check_local_model uses the actual model."""
    route = '**/api/ops/explain?*'
    calls = []
    msg = '是否有跨月确认的费用？'
    def reply(request):
        office = parse_qs(urlsplit(request.request.url).query).get('office', [''])[0]
        calls.append(office)
        n = calls.count(office)
        result = dict(state='busy', provider='queue-demo')
        if office:
            if n == 2:
                result.update(state='pending')
            elif n >= 3:
                result.update(state='ready', generated='QA', paths=[dict(
                    hypothesis=msg, verify='请按入账日期检查费用分摊清单。')])
        request.fulfill(json=result)
    page.route(route, reply)
    try:
        page.goto('/insights.html?id=budget_pressure')
        loc = page.locator
        expect(loc('#op-interpret')).to_contain_text('稍后自动继续')
        expect(loc('#main-chart .plot-point')).to_have_count(8)
        loc('#op-office').select_option('北京代表处')
        expect(loc('.article-head h2')).to_contain_text('349.21万元')
        old = calls.count('')
        expect(loc('#op-interpret')).to_contain_text('稍后自动继续')
        expect(loc('.analysis-path')).to_contain_text(msg, timeout=6000)
        assert old > 0 and calls.count('') == old and calls.count('北京代表处') == 3, calls
        expect(loc('#op-interpret .fallback')).to_have_count(0)
        print('PASS model queue · statistics first, old wait canceled, current request resumed')
    finally:
        page.unroute(route, reply)


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        errors=[]
        try:
            page=browser.new_page(base_url=url,viewport={'width':1440,'height':900})
            full_layout(page)
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_default_timeout(5500)
            for test in (cockpit,evidence,projects,links_and_changes,feedback,model_queue):
                test(page)
            page.close()
            page=browser.new_page(base_url=url,viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
            full_layout(page)
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_default_timeout(5500)
            mobile(page)
            assert not errors, errors
        finally:
            browser.close()


if __name__=='__main__':
    main()
