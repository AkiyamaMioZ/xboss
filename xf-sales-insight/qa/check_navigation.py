"""Exercise workspace navigation with a keyboard and touch in an isolated browser.

    XBOSS_BROWSER=/usr/bin/google-chrome python3 -B qa/check_navigation.py
"""
import os
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


GROUPS = {'ops': 'review.html', 'sales': 'sales.html?view=customers', 'hr': 'sources.html#hr', 'partner': 'sources.html#partner'}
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
            expect(links.last).to_have_attribute('href', href)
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
        page.wait_for_url('**/' + href)
        expect(page.locator('main h1' if group in ('ops','sales') else f'main #{group}')).to_be_visible()
    print('PASS navigation · phone portrait and landscape, bottom hit targets and final links')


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
              // The partner board paints its background on html under a transparent body.
              const rgb=el=>{
                let bg=getComputedStyle(el).backgroundColor;
                if(bg==='rgba(0, 0, 0, 0)') bg=getComputedStyle(el.parentElement).backgroundColor;
                return bg.match(/\d+/g).slice(0,3).map(Number);
              };
              return [document.body,document.querySelector('header.nav')].every(el=>
                (rgb(el).reduce((sum,x)=>sum+x,0)<384)===dark);
            }""", name == 'dark'), (path, name)
    print('PASS themes · system appearance and manual choice across insights, intake, sales, HR and partners')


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
                if mobile:
                    touch(page)
                else:
                    keyboard(page)
                    page.set_viewport_size(dict(width=1366, height=768))
                    theme(page)
                assert not errors, errors
                page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()
