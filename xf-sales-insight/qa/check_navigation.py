"""Exercise workspace navigation with a keyboard and touch in an isolated browser.

    XBOSS_BROWSER=/usr/bin/google-chrome python3 -B qa/check_navigation.py
"""
import os
import re
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


GROUPS = {'ops': 'insights.html?mode=forecast', 'sales': 'sales.html?view=discovery',
          'hr': 'hr-efficiency.html?view=person', 'partner': 'pt-cockpit.html?view=owners'}
BOARDS = {'overview.html': 'ops', 'sales.html': 'sales', 'hr-efficiency.html': 'hr',
          'pt-cockpit.html': 'partner', 'insights.html': 'ops'}
PAGES = ('/?scene=road', '/?mode=sales&scene=space', '/sources.html',
         *('/' + path for path in BOARDS))


def check_header(page, width, height):
    page.set_viewport_size(dict(width=width, height=height))
    # Charts and labels resize in the page's next animation frame.
    page.evaluate('() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
    page.wait_for_function('document.fonts.status === "loaded"')
    errors = page.locator('header.nav').evaluate("""nav => {
      const problems=[];
      const test = e => {
        const r=e.getBoundingClientRect();
        return r.width>0 && r.left>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight &&
               e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      };
      for (const e of nav.querySelectorAll('.nav-brand,.nav-menu .nav-item,.nav-right button')) {
        if(e.getClientRects().length && !test(e)) problems.push(e.id || e.innerText || e.className);
      }
      const menu=nav.querySelector('.nav-menu').getBoundingClientRect();
      if(menu.left<nav.querySelector('.nav-brand').getBoundingClientRect().right-1 ||
         menu.right>nav.querySelector('.nav-right').getBoundingClientRect().left+1) problems.push('overlap');
      if(document.documentElement.scrollWidth>innerWidth+1) problems.push('overflow');
      return problems;
    }""")
    assert not errors, (page.url, width, height, errors)


def visible_item(item):
    # Intersection alone misses controls behind sticky navigation or a bottom toolbar.
    expect(item).to_be_in_viewport(ratio=.98)
    assert item.evaluate("""el => {
      const box=el.closest('.nav-drop').getBoundingClientRect(), r=el.getBoundingClientRect();
      return box.top>=0 && box.bottom<=innerHeight+1 && box.left>=0 && box.right<=innerWidth+1 &&
             r.top>=box.top-1 && r.bottom<=box.bottom+1 &&
             el.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-5));
    }"""), (item.page.url, item.page.viewport_size, item.inner_text())


def group_controls(page, group):
    root = page.locator(f'.nav-group[data-group="{group}"]')
    return root.locator('button.nav-item'), root.locator('.nav-drop a[role=menuitem]')


def keyboard(page):
    for path in PAGES:
        page.goto(path)
        for size in ((1366, 768), (1280, 720), (1031, 650), (1024, 650), (768, 1024), (844, 390)):
            check_header(page, *size)
        for group, href in GROUPS.items():
            button, links = group_controls(page, group)
            # The reporting period and office can accompany a link back to the report.
            expect(links.last).to_have_attribute('href', re.compile('^' + re.escape(href) + r'(?:[?&].*)?$'))
            button.press('ArrowDown')
            expect(button).to_have_attribute('aria-expanded', 'true')
            expect(links.first).to_be_focused()
            visible_item(links.first)
            page.keyboard.press('ArrowUp')
            expect(links.last).to_be_focused()
            visible_item(links.last)
            page.keyboard.press('ArrowDown')
            expect(links.first).to_be_focused()
            page.keyboard.press('Escape')
            expect(button).to_be_focused()
            expect(button).to_have_attribute('aria-expanded', 'false')
            expect(links.last).to_be_hidden()
            button.press('ArrowUp')
            expect(links.last).to_be_focused()
            visible_item(links.last)
            page.keyboard.press('Escape')
            expect(button).to_be_focused()
            expect(button).to_have_attribute('aria-expanded', 'false')
    print('PASS navigation · all four dropdowns, arrows, wraparound, Escape and focus restoration')


def touch(page):
    for path in PAGES:
        page.goto(path)
        for size in ((320, 568), (390, 844), (568, 320)):
            check_header(page, *size)
            for group in GROUPS:
                button, links = group_controls(page, group)
                button.tap()
                expect(button).to_have_attribute('aria-expanded', 'true')
                links.last.scroll_into_view_if_needed()
                visible_item(links.last)
                button.tap()
                expect(button).to_have_attribute('aria-expanded', 'false')
                expect(links.last).to_be_hidden()
    # Each final entry must actually lead somewhere, including a short landscape screen.
    for group, href in GROUPS.items():
        page.goto('/?scene=lake')
        button, links = group_controls(page, group)
        button.tap()
        links.last.tap()
        page.wait_for_url('**/' + href + '**')
        expect(page.locator('.nav')).to_have_attribute('data-section', group)
        expect(page.locator('main')).to_be_visible()
    print('PASS navigation · phone portrait and landscape, bottom hit targets and final links')


def workspace_layout(page):
    """The module header, back button and switcher align across business pages."""
    for width in (1440, 390):
        page.set_viewport_size(dict(width=width, height=844))
        baseline = None
        for path in ('insights.html', 'overview.html', 'sales.html', 'hr-efficiency.html',
                     'insights.html?mode=hr', 'pt-cockpit.html', 'sources.html', 'hr-data.html'):
            page.goto('/' + path)
            tabs = page.locator('main.workspace > .workspace-head + .section-nav')
            expect(tabs.locator('[aria-current="page"]')).to_be_in_viewport(ratio=.98)
            expect(tabs.locator('.section-back')).to_be_in_viewport(ratio=.98)
            actual = page.evaluate("""() => {
                const rect = s => document.querySelector(s).getBoundingClientRect();
                const title = document.querySelector('.workspace-head h1');
                const bar = rect('.section-nav'), main = rect('main');
                return [main.x, main.width, parseFloat(getComputedStyle(title).fontSize),
                        bar.x, bar.height, ...(innerWidth > 1200 ? [bar.y, rect('.section-tabs').x] : [])];
            }""")
            if baseline is None:
                baseline = actual
            assert all(abs(a-b) < 2 for a, b in zip(baseline, actual)), (path, baseline, actual)
            if tabs.locator('.section-more').is_visible():
                tabs.locator('.section-more').click()
                expect(tabs.locator('.section-more')).to_have_attribute('aria-expanded', 'true')
                page.keyboard.press('Escape')
                expect(tabs.locator('.section-more')).to_have_attribute('aria-expanded', 'false')
    print('PASS shared workspace geometry, selected tabs and compact navigation')


def report_navigation(page):
    loc = page.locator
    page.goto('/insights.html?mode=library&period=202606&office=上海代表处')
    expect(loc('.nav-group[data-group=ops] a[href*="mode=sales"]')).to_have_count(0)
    loc('#op-tabs a[href^="overview.html"]').click()
    expect(loc('#kpis .kpi').first).to_be_visible()
    expect(loc('.section-tabs [aria-current]')).to_have_text('销售结果')
    assert page.evaluate('!document.fullscreenElement && document.documentElement.scrollHeight > innerHeight')
    page.evaluate('window.scrollTo(0, document.body.scrollHeight)')
    expect(loc('.section-back')).to_be_in_viewport(ratio=.98)
    loc('.section-back').click()
    expect(loc('#op-tabs [aria-current]')).to_have_attribute('href', re.compile('mode=library'))
    loc('#op-tabs a[href^="overview.html"]').click()
    loc('#f-office .ms-btn').click()
    loc('#f-office .ms-list label').filter(has_text='北京代表处').first.click()
    loc('h1').click()
    expect(loc('#scope-text')).to_contain_text('北京代表处')
    loc('#to-detail').click()
    expect(loc('#tbl tbody tr').first).to_be_visible()
    params = parse_qs(urlsplit(page.url).query)
    assert params['rep_office'] == ['北京代表处'] and params['from_office'] == ['上海代表处']
    loc('#tbl a[href^="contract.html"]').first.click()
    loc('#contract-back').click()
    expect(loc('#tbl a[href^="contract.html"]').first).to_be_visible()
    loc('.section-back').click()
    expect(loc('#op-period')).to_have_value('202606')
    expect(loc('#op-office')).to_have_value('上海代表处')
    assert parse_qs(urlsplit(page.url).query)['mode'] == ['library']
    page.goto('/contract.html')
    loc('#contract-back').click()
    expect(loc('#tbl')).to_be_visible()
    print('PASS report tabs, sticky navigation, contract drill and separate reporting scopes')


def theme(page):
    page.goto('/insights.html')
    root = page.locator('html')
    expect(root).to_have_attribute('data-theme', 'light')
    page.emulate_media(color_scheme='dark')
    expect(root).to_have_attribute('data-theme', 'dark')
    page.emulate_media(color_scheme='light')
    expect(root).to_have_attribute('data-theme', 'light')
    for name in ('dark', 'light'):
        page.locator('#theme-btn').click()
        expect(root).to_have_attribute('data-theme', name)
        assert page.evaluate('localStorage.getItem("xf-theme")') == name
        # The saved choice must also survive a change in system appearance.
        page.emulate_media(color_scheme=name)
        page.emulate_media(color_scheme='light' if name == 'dark' else 'dark')
        for path in ('sources.html', *BOARDS):
            if BOARDS.get(path):
                group_controls(page, BOARDS[path])[0].click()
            page.locator(f'.nav-menu a[href="{path}"]').click()
            page.wait_for_url(lambda url: urlsplit(url).path == '/' + path)
            expect(root).to_have_attribute('data-theme', name)
            expect(root).to_have_css('color-scheme', name)
            assert page.evaluate(r"""dark => {
              const rgb=el=>{
                let bg=getComputedStyle(el).backgroundColor;
                if(bg==='rgba(0, 0, 0, 0)') bg=getComputedStyle(el.parentElement).backgroundColor;
                return bg.match(/\d+/g).slice(0,3).map(Number);
              };
              return [document.body,document.querySelector('header.nav')].every(el=>
                (rgb(el).reduce((sum,x)=>sum+x,0)<384)===dark);
            }""", name == 'dark'), (path, name)
    print('PASS themes · system appearance and manual choice across insights, intake, sales, HR and partners')


def workspace_routes(page, mobile):
    """Only one interface is available, even with legacy preferences and bookmarks."""
    page.set_viewport_size(dict(width=390 if mobile else 1440, height=844))
    loc = page.locator
    page.goto('/overview.html')
    expect(loc('.section-tabs a')).to_have_text(['销售结果', '问题发现', '经营预测'])
    expect(loc('#board .card')).to_have_count(4)
    loc('.section-tabs a').last.click()
    expect(loc('#fc-results')).to_be_visible()
    loc('[data-fc=history]').click()
    expect(loc('.fc-pair').first).to_be_visible()
    target = loc('.fc-pair').last.get_attribute('data-drill')
    loc('.fc-pair').last.click()
    expect(loc('#fc-target')).to_have_value(target)
    expect(loc('#fc-ai')).to_be_visible()
    loc('[data-fc=future]').click()
    expect(loc('#fc-table strong')).to_have_count(3)
    loc('.section-tabs a').nth(1).click()
    expect(loc('.reading-lead')).to_be_visible()
    loc('#op-office').select_option('北京代表处')
    expect(loc('.pc-signal a')).to_have_attribute('href', re.compile('crm_office='))
    loc('.pc-signal a').click()
    expect(loc('#crm-office')).to_have_value('北京代表处')
    expect(loc('.pc-levels')).to_be_visible()
    page.goto('/insights.html')
    expect(loc('.reading-lead')).to_be_visible()
    expect(loc('#spotlight')).to_have_count(0)
    page.goto('/sales.html')
    expect(loc('.crm-metrics')).to_be_visible()
    expect(loc('#partner-summary')).to_have_count(0)
    loc('#crm-tabs [data-view=poc]').click()
    expect(loc('#pc-list tbody tr').nth(1)).to_be_visible()
    loc('[data-pc=tab][data-key=overview]').click()
    levels = loc('.pc-levels')
    expect(levels.locator('[aria-pressed=true]')).to_contain_text('全部')
    for level in ('战略','核心','商业','一般'):
        levels.locator(f'[data-key="{level}"]').click()
        expect(levels.locator('[aria-pressed=true]')).to_contain_text(level)
        expect(loc('.pc-root td[data-label="项目等级"]')).to_have_text([level]*6)
        expect(loc('.pc-root .mini-stats small').first).to_contain_text('6 个项目')
    levels.locator('[data-key="一般"]').click()
    expect(levels.locator('[aria-pressed=true]')).to_contain_text('全部')
    levels.locator('[data-key="战略"]').click()
    loc('[data-pc=ledger]').first.click()
    expect(loc('#pc-project')).to_be_visible()
    expect(loc('#pc-project')).to_have_value('战略')
    expect(loc('#pc-list tbody tr')).to_have_count(6)
    loc('[data-pc=reset]').click()
    loc('#pc-list [data-pc=detail]').first.click()
    loc('[data-part=scenes]').click()
    expect(loc('.sv-checks').first).to_be_visible()
    loc('[data-survey-edit=scenes]').first.click()
    expect(loc('[name=concurrency]').first).to_be_visible()
    expect(loc('[name=concurrency]').first).to_be_disabled()
    loc('#pc-back').click()
    loc('[data-pc=return]').click()
    loc('[data-pc=edit]').first.click()
    expect(loc('.poc-editor')).to_be_visible()
    loc('#pc-back').click()
    loc('[data-pc=tab][data-key=tasks]').click()
    loc('[data-pc=log]').first.click()
    expect(loc('.pc-log')).to_be_visible()
    loc('#crm-dialog [data-do=close]').click()
    loc('[data-pc=tab][data-key=discovery]').click()
    expect(loc('#pc-dimension')).to_be_visible()
    expect(loc('#pc-gaps tbody tr').first).to_be_visible()
    loc('#crm-tabs [data-view=discovery]').click()
    expect(loc('.deal-product').first).to_be_visible()
    expect(loc('#live-search')).to_be_visible()
    page.goto('/pt-cockpit.html')
    expect(loc('.mini-owner').first).to_be_visible()
    loc('.section-tabs a').last.click()
    loc('#mini-status').select_option('linked')
    expect(loc('.mini-flag.good').first).to_be_visible()
    expect(loc('.layout-switch')).to_have_count(0)
    page.goto('/hr-efficiency.html')
    expect(loc('.section-tabs a')).to_have_text(['人均效益', '部门平均效益', '个人效益'])
    loc('.section-tabs a').last.click()
    expect(loc('#person-search')).to_be_visible()
    loc('.section-tabs a').nth(1).click()
    loc('.mini-expand').first.click()
    expect(loc('.mini-parts:visible')).to_have_count(1)
    for tab in ('tables', 'hr', 'partner', 'poc'):
        page.goto('/sources.html#' + tab)
        expect(loc('#' + tab + ' .upload-rules')).to_be_visible()
        expect(loc('.layout-switch')).to_have_count(0)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    page.evaluate("localStorage.setItem('xboss-layout', 'full')")
    page.goto('/overview.html?layout=full')
    expect(loc('#board .card')).to_have_count(4)
    assert 'layout' not in parse_qs(urlsplit(page.url).query)
    page.reload()
    expect(loc('#board .card')).to_have_count(4)


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            for mobile in (False, True):
                page = browser.new_page(base_url=url, has_touch=mobile, is_mobile=mobile,
                                        color_scheme='light', reduced_motion='reduce', locale='zh-CN')
                page.set_default_timeout(10000)
                errors = []
                page.on('pageerror', lambda exc: errors.append(exc.stack or str(exc)))
                page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
                workspace_routes(page, mobile)
                if mobile:
                    touch(page)
                else:
                    keyboard(page)
                    workspace_layout(page)
                    page.set_viewport_size(dict(width=1366, height=768))
                    report_navigation(page)
                    theme(page)
                assert not errors, errors
                page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()
