"""Partner browser regression. Runs an isolated, local-only server with a temporary DB."""
from collections import Counter
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright, expect

from harness import demo_server, full_layout

PAGES = {
    'cockpit': '#radar svg .node',
    'relation': '#tbl button[data-pid]',
    'people': '#tbl button[data-pid]',
    'business': '#pt-body tr[data-pid]',
    'watch': '#pt-body .hit',
    'map': '#wrap td.nm',
}


def run(p):
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text[:200]) if m.type == 'error' else None)
    p.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
    p.set_default_timeout(7500)
    p.add_init_script("""document.addEventListener('xf:ready', () => {window.partnerReady = 1;})""")
    def visit(path):
        p.goto('/' + path)
        p.wait_for_function('() => window.partnerReady === 1')
        expect(p.locator('.wr-eyebrow a[href="sources.html#partner"]')).to_be_visible()
        assert not p.locator('main .err-box').count(), path
        assert not errors, errors

    def assert_width():
        dims = p.evaluate("""() => {
          const root = document.documentElement;
          const bad = [...document.querySelectorAll('.qi:not(.hidden) .qi-dlg, .ptd:not(.hidden) .pd-panel')].filter(el => el.scrollWidth > el.clientWidth + 3);
          return [root.scrollWidth, root.clientWidth, ...bad.map(el=>el.className)];
        }""")
        assert dims[0] <= dims[1] + 1 and len(dims) == 2, (p.url, dims)
        content = p.locator('main').inner_text()
        for bad in ('NaN','undefined','null'):
            assert bad not in content, (p.url,bad)

    def api(name):
        r = p.request.get('/api/partner/' + name)
        assert r.ok, r.text()
        return r.json()

    def assert_chart():
        canvas = p.locator('.ptstack .chart canvas').first
        expect(canvas).to_be_visible()
        rect = canvas.evaluate("""el => {
          const b = el.getBoundingClientRect(), card = el.closest("article");
          const r = card.getBoundingClientRect(), c = el.closest(".chart").getBoundingClientRect();
          const next = card.nextElementSibling?.getBoundingClientRect();
          return [b.height, r.bottom - b.bottom, r.bottom - c.bottom,
                  next ? next.top - b.bottom : 0, c.width - b.width];
        }""")
        assert rect[0] > 115 and min(rect[1:]) >= -1, (p.url,rect)

    def assert_active_control(selector):
        limits = p.locator(selector).evaluate("""el => {
          const active = el.querySelector('[aria-selected=true],[aria-checked=true]');
          const b = active.getBoundingClientRect(), r = el.getBoundingClientRect();
          return [b.left-r.left,r.right-b.right,innerWidth-b.right,b.left];
        }""")
        assert min(limits) >= -1, (p.url,limits)

    for width, height, theme in [(1440,900,'light'), (1280,720,'dark'),(390,844,'light'),(320,780,'dark')]:
        p.set_viewport_size({'width':width,'height':height})
        for route, selector in PAGES.items():
            visit(f'pt-{route}.html?theme={theme}')
            expect(p.locator(selector).first).to_be_visible()
            assert_width()
            if width < 400:
                expect(p.locator('.chat-fab')).to_be_hidden()
                expect(p.locator('#nav-agent')).to_be_visible()
            if route == 'cockpit':
                if width < 400:
                    menu = p.locator('.nav-group[data-group=partner]')
                    menu.locator('button.nav-item').click()
                    expect(menu.locator('[href="pt-map.html"]')).to_be_visible()
                    expect(menu.locator('[href="sources.html#partner"]')).to_have_count(0)
                    bounds = menu.locator('.nav-drop').bounding_box()
                    assert 0 <= bounds['x'] and bounds['width'] + bounds['x'] <= width, bounds
                    p.keyboard.press('Escape')
                    p.locator('#nav-agent').click()
                    expect(p.locator('.chat-panel')).to_be_visible()
                    bounds = p.locator('.chat-panel').bounding_box()
                    assert 0 <= bounds['x'] and bounds['width'] + bounds['x'] <= width, bounds
                    p.locator('.chat-panel [data-a=close]').click()
                    expect(p.locator('.chat-panel')).to_be_hidden()
                expect(p.locator('#kpis [data-kpi="partners"] .numv')).to_have_text('265')
                expect(p.locator('#kpis [data-kpi="business"] .numv')).to_have_text('45.61')
                assert p.locator('#radar svg .node').count() == 265
                expect(p.locator('.fx-h .go')).to_have_count(8)
                assert p.locator('#kpis a').count() == 6
                p.locator('#radar .node[tabindex="0"]').press('ArrowRight')
                p.locator('#radar .node[tabindex="0"]').press('Enter')
                expect(p.locator('#pp-title')).to_be_visible()
                assert_width()
                p.keyboard.press('Escape')
                expect(p.locator('.ptd')).to_be_hidden()
            if route == 'map':
                if width <= 390:
                    p.locator('#quick').click()
                    p.locator('.qi [data-eg="1"]').click()
                    expect(p.locator('#qi-kind')).to_have_value('joint_visit')
                    assert_width()
                    p.keyboard.press('Escape')
                    p.locator('#wrap .nm button').first.click()
                    expect(p.locator('#pp-title')).to_be_visible()
                    assert_width()
                    p.locator('.pp-sum [data-tab="resources"]').click()
                    assert_width()
                    p.keyboard.press('Escape')
                else:
                    p.locator('#tabs button[data-sheet]').nth(1).click()
                    expect(p.locator('#tabs [data-sheet][aria-selected="true"]')).to_have_text('全量')
                    p.locator('#q').fill('没有匹配项目')
                    expect(p.locator('#wrap')).to_contain_text('没有符合条件')
                    p.locator('#tabs [data-v="tpl"]').first.click()
                    expect(p.locator('#wrap')).to_contain_text('模板')
                    p.locator('#tabs [data-v="opps"]').click()
                    expect(p.locator('#wrap tbody tr')).to_have_count(6)
                    p.locator('#tabs [data-v="design"]').click()
                    expect(p.locator('#wrap .design .ttl')).to_be_visible()
        print(f'Passed six pages {width} x {height} {theme}', flush=True)

    for width,height in [(1280,720),(1366,768),(1280,600),(1024,768)]:
        p.set_viewport_size(dict(width=width,height=height))
        visit('pt-business.html?tab=business&tier=金牌')
        expect(p.locator('#kpis [data-kpi="金牌"]')).to_have_attribute('aria-pressed','true')
        assert_chart()
        if width >= 1280:
            assert p.locator('#kpis').evaluate('el => new Set([...el.children].map(c => c.offsetTop)).size') == 1
            assert p.locator('#kpis .k-label span').evaluate_all('els => els.every(e=>e.scrollWidth <= e.clientWidth + 1)')
        visit('pt-business.html?tab=resources&quad=待转化')
        assert_chart()
        visit('pt-relation.html?pool=战核&gap=1')
        assert_chart()
    for width,height in [(375,812),(320,780),(390,844)]:
        p.set_viewport_size(dict(width=width,height=height))
        visit('pt-map.html?tab=opps&matched=0')
        assert_active_control('#tabs')
        expect(p.locator('#tabs [aria-selected=true]')).to_have_text('项目机会点')
        assert p.locator('#wrap tbody td:nth-child(3)').evaluate_all("""els => els.length > 0 &&
            els.every(e => e.clientWidth >= 240 && e.scrollWidth <= e.clientWidth + 1)""")
        assert p.locator('#wrap').evaluate('el=>el.scrollWidth <= el.clientWidth + 1')
        assert_width()
        p.locator('#tabs button[data-v=design]').click()
        assert_active_control('#tabs')
        p.locator('#tabs button[data-v=opps]').click()
        assert_active_control('#tabs')
        expect(p.locator('#wrap tbody tr')).to_have_count(6)
        visit('pt-relation.html?pool=产业')
        assert_active_control('#pool')
        visit('pt-business.html?tab=business&tier=金牌')
        assert_chart()
        assert_width()
    print('Passed chart containment, deep-linked controls and mobile project detail', flush=True)

    p.set_viewport_size({'width':1400, 'height':920})
    visit('pt-relation.html')
    # HR drawer must win over the partner row's click and Escape handler, including on subsequent openings.
    p.locator('#tbl tr [data-emp]').first.click()
    expect(p.locator('#pd-title')).to_be_visible()
    assert p.locator('.ptd:not(.hidden)').count() == 0
    p.keyboard.press('Escape')
    p.locator('#tbl tr:has([data-emp]) button[data-pid]').first.click()
    expect(p.locator('#pp-title')).to_be_visible()
    p.locator('.ptd .pp-head [data-emp]').first.click()
    expect(p.locator('#pd-title')).to_be_visible()
    p.locator('.pd:not(.ptd) [data-tab="partner"]').click()
    expect(p.locator('.pd:not(.ptd) [data-tab="partner"]')).to_have_attribute('aria-selected', 'true')
    p.keyboard.press('Escape')
    expect(p.locator('#pd-title')).to_be_hidden()
    expect(p.locator('#pp-title')).to_be_visible()
    for tab in ('relation','actions','people','resources','business','watch'):
        p.locator('.pp-sum button[data-tab="'+tab+'"]').click()
        expect(p.locator('.pp-sum button[data-tab="'+tab+'"]')).to_have_attribute('aria-selected','true')
        assert not any(v in p.locator('.pp-panel').inner_text() for v in ('NaN','undefined','null'))
        assert_width()
    p.locator('.pp-panel [data-tab="table"]').click()
    expect(p.locator('.pp-panel')).to_contain_text('原表信息')
    source_link = p.locator('.pp-panel a.pt-source').last.get_attribute('href')
    p.locator('.ptd [data-a="input"]').click()
    expect(p.locator('.qi .qi-eg')).to_be_hidden()
    p.keyboard.press('Escape')
    expect(p.locator('#pp-title')).to_be_visible()
    p.keyboard.press('Escape')
    p.locator('#pool [data-v="战核"]').click()
    expect(p.locator('#tbl tbody tr[data-pid]')).to_have_count(44)
    p.locator('#q').fill('没有这家公司')
    expect(p.locator('#tbl')).to_contain_text('没有符合条件的伙伴')
    visit(source_link)
    expect(p.locator('#wrap tr.is-source')).to_have_count(1)
    source = parse_qs(urlsplit(source_link).query)
    expect(p.locator('#wrap tr.is-source')).to_have_attribute('data-line',source['line'][0])
    expect(p.locator('#tabs [aria-selected=true]')).to_have_text(source['sheet'][0])
    print('Passed partner, HR, six tabs, pool and name filters, source row trace', flush=True)

    visit('pt-people.html?level=高层&stale=1')
    p.locator('#level [data-v="中层"]').click()
    expect(p.locator('.pt-filter-note')).to_contain_text('中层')
    expect(p.locator('#tbl tbody tr[data-pid]')).to_have_count(34)
    p.locator('.pt-filter-note a').click()
    expect(p.locator('#tbl tbody tr[data-pid]')).to_have_count(63)
    p.locator('#level [data-v=""]').click()
    p.locator('#tbl [aria-label="按接触次数排序"]').click()
    expect(p.locator('#tbl [aria-sort=descending]')).to_have_text('接触次数')
    assert p.locator('#tbl tr[data-pid]').first.locator('td').nth(2).text_content() == str(max(r['meets'] for r in api('people')['rows']))
    p.locator('#quick').click()
    p.locator('.qi [data-eg="0"]').click()
    expect(p.locator('#qi-kind')).to_have_value('exec_visit')
    expect(p.locator('#qi-date')).to_have_value('2026-10-28')
    p.locator('#qi-text').fill('11月28日，和伙伴拜访客户')
    expect(p.locator('.qi [data-q="save"]')).to_be_disabled()
    p.locator('.qi [data-q="parse"]').click()
    p.locator('#qi-add-owner').select_option(index=1)
    expect(p.locator('.qi .who-chip')).to_have_count(1)
    p.locator('.qi [data-add]').click()
    p.locator('.qi [data-f="name"]').last.fill('赵枫')
    p.locator('#qi-pid').select_option(index=1)
    p.locator('.qi [data-q="save"]').click()
    expect(p.locator('.qi')).to_be_hidden()
    expect(p.locator('#recent')).to_contain_text('11月28日')
    expect(p.locator('#tbl')).to_contain_text('赵枫')
    p.locator('.toast button').click()
    expect(p.locator('#recent')).not_to_contain_text('11月28日')
    expect(p.locator('#tbl')).not_to_contain_text('赵枫')
    p.locator('#quick').click()
    p.locator('.qi [data-eg="2"]').click()
    expect(p.locator('.qi [data-mode="contact"]')).to_have_attribute('aria-checked','true')
    p.locator('.qi [data-q="save"]').click()
    expect(p.locator('#recent')).to_contain_text('魏峰')
    p.reload()
    expect(p.locator('#recent')).to_contain_text('魏峰')
    p.locator('#recent [data-revoke]').first.click()
    expect(p.locator('#recent')).not_to_contain_text('魏峰')
    print('Passed correction, save, immediate undo and later revoke', flush=True)

    visit('pt-business.html')
    p.locator('#kpis [data-kpi="conv"]').click()
    expect(p.locator('#pt-body tr[data-pid]')).to_have_count(28)
    p.locator('#tabs [data-v="business"]').click()
    expect(p.locator('#trend canvas').first).to_be_visible()
    p.locator('#kpis [data-kpi="金牌"]').click()
    expect(p.locator('#pt-body tr[data-pid]')).to_have_count(24)
    p.locator('#pt-body tr[data-pid] button[data-pid]').first.click()
    expect(p.locator('.pp-panel [data-chart="monthly"] canvas').first).to_be_visible()
    contract = p.locator('.pp-panel a[href^="contract.html?no="]').first
    expect(contract).to_be_visible()
    assert p.request.get('/' + contract.get_attribute('href')).ok
    p.keyboard.press('Escape')
    visit('pt-watch.html')
    p.locator('[data-v="events"]').click()
    p.locator('#kind').select_option(index=1)
    assert p.locator('.evl .e').count()
    p.locator('[data-v="digest"]').click()
    p.locator('#emp').select_option(index=1)
    expect(p.locator('#download')).to_be_enabled()
    with p.expect_download() as chosen:
        p.locator('#download').click()
    assert json.loads(Path(chosen.value.path()).read_text())['msg_type']=='interactive'
    print('Passed investment quadrant, contract link, watch filters and JSON card download', flush=True)

    item_count = 0
    for item in api('summary')['items']:
        assert item['available']
        for point in item['chart']['points']:
            path = urlsplit(point['href'])
            params = parse_qs(path.query)
            visit(point['href'])
            count = point['value']
            if path.path == 'pt-relation.html':
                selector = '#tbl tbody tr[data-pid]'
            elif path.path == 'pt-people.html':
                selector = '#tbl tbody tr:has([data-pid])'
            elif path.path == 'pt-business.html':
                selector = '#pt-body tr[data-pid]'
                if 'tier' in params:
                    count = Counter((r['tier'] or '未标注') for r in api('business')['rows'])[params['tier'][0]]
            elif path.path == 'pt-map.html':
                selector = '#wrap tbody tr'
            elif path.path == 'pt-watch.html':
                selector = '#pt-body .hit'
            else:
                raise AssertionError(path)
            assert p.locator(selector).count() == count, (point,p.locator(selector).count())
            item_count += 1
    print('Passed every question chart link', item_count, flush=True)

    visit('pt-map.html')
    with p.expect_download() as chosen:
        p.locator('#export').click()
    with ZipFile(BytesIO(Path(chosen.value.path()).read_bytes())) as z:
        assert z.testzip() is None
        assert '伙伴名称' in z.read('xl/worksheets/sheet1.xml').decode()
    # Use the common intake UI, verify preview isolation and a real version switch.
    p.locator('.wr-eyebrow a[href="sources.html#partner"]').click()
    input_file = p.locator('#partner [data-part=file]')
    expect(input_file).to_be_enabled()
    input_file.set_input_files(dict(name='自有台账.csv',mimeType='text/csv',buffer='伙伴名称,伙伴编码,负责人工号\n青檀工作室,A1,H0001\n白桦公司,A2,H0002'.encode()))
    p.locator('#partner [data-part=name]').fill('自有资料')
    p.locator('#partner [data-part=date]').fill('2026-10-31')
    p.locator('#partner [data-part=check]').click()
    expect(p.locator('#partner [data-part=publish]')).to_be_visible()
    assert api('meta')['source'] == 'demo'
    p.locator('#partner [data-part=publish]').click()
    p.get_by_role('button', name='确认切换', exact=True).click()
    expect(p.locator('#partner [data-part=current]')).to_contain_text('自有资料')
    assert not api('meta')['owners']
    assert not any(item['available'] for item in api('summary')['items'])
    for route in PAGES:
        visit('pt-' + route + '.html')
        assert_width()
        assert not any(v in p.locator('main').inner_text() for v in ('澜华系统集成','王辉涵','H0007','演示数据'))
        if route == 'people':
            p.locator('#quick').click()
            expect(p.locator('.qi .qi-eg')).to_be_hidden()
            p.keyboard.press('Escape')
        if route == 'cockpit':
            expect(p.locator('#radar .node')).to_have_count(2)
            expect(p.locator('#kpis [data-kpi=business] .numv')).to_have_text('—')
    p.goto('/sources.html#partner')
    p.locator('#partner [data-restore]').first.click()
    p.get_by_role('button',name='确认恢复',exact=True).click()
    expect(p.locator('#partner [data-part=current]')).to_contain_text('演示')
    assert api('meta')['count'] == 265
    assert not errors, errors
    print('Passed Excel, shared intake, own data isolation, restore; no page errors or failed requests')


if __name__ == '__main__':
    with demo_server() as url, sync_playwright() as pw:
        chrome = os.environ.get('XBOSS_CHROME') or shutil.which('google-chrome') or shutil.which('chromium')
        browser = pw.chromium.launch(headless=True, executable_path=chrome, args=['--disable-gpu'])
        p = browser.new_page(base_url=url, accept_downloads=True)
        full_layout(p)
        try:
            run(p)
        except Exception:
            print('Failed at', p.url, flush=True)
            raise
        finally:
            browser.close()
