"""Check navigation, provenance, hand-off to sales and history with two local sales sources."""
import os
import subprocess
import sys
from base64 import b64encode
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from check_sources import publish
from harness import demo_server, full_layout


def import_months(api):
    text = ('会计期,代表处,订货,收入,回款,收入目标,费用预算,费用\n'
            '203102,自有经营代表处,12345.67,57893.41,25916,62952,200,180\n'
            '203103,自有经营代表处,53893.17,68057.65,68736,63813,200,96')
    file = dict(name='自有月报.csv', base64=b64encode(text.encode()).decode())
    report = api.post('/api/ops/preview', data=dict(files=[file], name='三月经营')).json()
    assert report.get('ok'), report.get('errors', report)
    response = api.post('/api/ops/commit', data=dict(token=report['token']))
    assert response.ok, response.text()


def layout(page, width, height):
    page.set_viewport_size(dict(width=width, height=height))
    page.evaluate('() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
    problems = page.evaluate("""() => {
      const bad=[];
      if(document.documentElement.scrollWidth>innerWidth+1) bad.push('overflow');
      const visible = el => el.clientWidth && el.getBoundingClientRect().height;
      const links = [...document.querySelectorAll('.nav-brand, .nav-menu>.nav-item, .nav-group>button, .nav-right button')];
      for (const el of links.filter(visible)) {
        const r=el.getBoundingClientRect();
        if(!el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))) bad.push(el.innerText || el.id);
      }
      const source=[...document.querySelectorAll('#nav-source,.sales-source,.measure-source')].filter(visible);
      if(!source.length || source.some(n => n.scrollWidth>n.clientWidth+1 ||
          n.getBoundingClientRect().right>innerWidth+1)) bad.push('source');
      return bad;
    }""")
    assert not problems, (page.url, width, height, problems)


def customer_activity(page, external):
    loc = page.locator
    page.goto('/sales.html')
    if external:
        expect(loc('#crm-source')).to_contain_text('外部客户名录')
        expect(loc('.crm-metrics .visits strong')).to_have_text('0')
        expect(loc('[data-do=switch]')).to_have_count(0)
        loc('#crm-tabs [data-view=customers]').click()
        expect(loc('.customer-row')).to_have_count(1)
        expect(loc('.customer-row')).to_contain_text('外部合同客户')
        return
    expect(loc('.partner-grid strong')).to_have_count(4)
    loc('[data-do=switch]').click()
    expect(loc('#crm-body .crm-empty [data-do=customer]')).to_be_visible()
    loc('#crm-actions [data-do=customer]').click()
    loc('#crm-form [name=name]').fill('本机测试客户')
    submit = loc('#crm-form [type=submit]')
    submit.click()
    loc('.crm-profile [data-do=plan]').click()
    loc('[name=contact]').fill('杨工')
    due = loc('[name=due]')
    due.fill(due.get_attribute('min'))
    loc('[name=purpose]').fill('确认试用')
    submit.click()
    expect(loc('.crm-metrics .calendar strong')).to_have_text('1')
    loc('[data-do=finish]').click()
    loc('[name=channel]').select_option('电话沟通')
    expect(loc('[name=complete]')).not_to_be_checked()
    loc('[name=notes]').fill('电话确认')
    submit.click()
    expect(loc('.visit-row')).to_have_count(1)
    expect(loc('.crm-metrics .visits strong')).to_have_text('0')
    loc('[data-do=finish]').click()
    loc('[name=notes]').fill('已完成现场试用')
    submit.click()
    expect(loc('.crm-metrics .calendar strong')).to_have_text('0')
    page.reload()
    expect(loc('.crm-metrics .visits strong')).to_have_text('1')
    expect(loc('.visit-row')).to_have_count(2)
    loc('[data-do=switch]').click()
    expect(loc('.partner-grid')).to_be_visible()
    loc('#crm-tabs [data-view=customers]').click()
    loc('#crm-search').fill('本机测试客户')
    expect(loc('.customer-row')).to_have_count(0)


def walk(page, external, touch):
    loc = page.locator
    label = '销售合同 · 外部 CSV' if external else '销售合同 · 演示数据'
    period = '2026.02' if external else '2026.11'
    desktop = (1366, 768)
    sizes = [(390, 844), (320, 568), (568, 320), (390, 844)] if touch else [
        desktop, (1440, 900), (1280, 720), (1201, 730), (1024, 650), (940, 590), (768, 1024), desktop]

    def press(selector):
        el = loc(selector)
        el.tap() if touch else el.click()

    def enter(href):
        press('.nav-group[data-group=ops] > button')
        press(f'.nav-drop a[href^="{href}"]')

    def home():
        expect(loc('#month-stamp')).to_contain_text('2031 年 3 月')
        expect(loc('#month-stamp')).to_have_attribute('title', '三月经营')
        expect(loc('#month-stamp')).to_contain_text('已导入')
        expect(loc('.nav-menu > a[href="index.html"]')).to_have_attribute('aria-current', 'page')
        expect(loc('#figures')).not_to_be_visible()

    def sales():
        expect(page).to_have_title('销售结果驾驶舱 · xBoss')
        expect(loc('.sales-nav')).to_have_attribute('data-section', 'home')
        expect(loc('#topic')).to_have_attribute('placeholder', '问销售合同、产品或客户…')
        expect(loc('.measure-source')).to_have_text(label+' · '+period)
        expect(loc('#month-values')).not_to_be_visible()
        if touch:
            expect(loc('.sales-back')).to_be_visible()

    page.goto('/?scene=road')
    home()
    expect(loc('.nav-group[data-group=ops] a[href*="mode=sales"]')).to_have_count(0)
    page.goto('/index.html?mode=sales')
    sales()
    for size in sizes:
        layout(page, *size)
    press('#hud-scene')
    press('#hud-scenes [data-s="space"]')
    page.wait_for_function("LP.stage.scene.id === 'space' && !LP.stage.fadeDir")
    page.keyboard.press('Escape')
    sales()
    page.go_back()
    home()
    page.go_forward()
    sales()
    press('#figures [data-period=month]')
    expect(loc('.drill[open] .drill-sub')).to_contain_text(label)
    with page.expect_popup() as opened:
        press('.drill-open')
    detail = opened.value
    expect(detail.locator('#tbl tbody tr td a').first).to_be_visible()
    expect(detail.locator('.sales-source:visible,#nav-source:visible')).to_have_text(label)
    detail.close()
    press('.drill [data-a=close]')
    enter('overview.html')
    expect(loc('h1')).to_have_text('销售结果')
    expect(loc('.section-back')).to_have_attribute('href', 'insights.html')
    expect(loc('.section-tabs [aria-current]')).to_have_text('销售结果')
    expect(loc('#kpis')).not_to_be_empty()
    expect(loc('.sales-source:visible,#nav-source:visible')).to_have_text(label)
    for size in sizes:
        layout(page, *size)
        expect(loc('.section-back')).to_be_in_viewport(ratio=.98)
        expect(loc('.section-tabs [aria-current]')).to_be_in_viewport(ratio=.98)
    if touch:
        press('.section-more')
        expect(loc('.section-more')).to_have_attribute('aria-expanded', 'true')
        press('.section-tabs [data-sales="analysis.html"]')
        expect(loc('.section-tabs [aria-current]')).to_have_text('多维分析')
    enter('detail.html')
    expect(loc('#tbl tbody tr td a').first).to_be_visible()
    expect(loc('.sales-source:visible,#nav-source:visible')).to_have_text(label)
    press('.nav-brand')
    home()
    page.go_back()
    expect(loc('#tbl tbody tr td a').first).to_be_visible()
    page.go_forward()
    home()
    print('PASS', label, 'touch' if touch else 'desktop', 'scene, navigation, popup and history')


def test(external):
    with TemporaryDirectory() as tmp:
        fixture = Path(tmp)/'sales.csv' if external else None
        if fixture:
            publish(fixture, '外部合同', '9999.56')
        with demo_server(fixture=fixture) as url, sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
            try:
                api = pw.request.new_context(base_url=url)
                assert api.get('/api/ops/current').json()['source'] == ('empty' if external else 'demo')
                if external:
                    start = browser.new_page(base_url=url, is_mobile=True, has_touch=True, reduced_motion='reduce',
                                             viewport=dict(width=320, height=568))
                    start.goto('/')
                    expect(start.locator('.sales-back')).to_have_text('接入经营表')
                    expect(start.locator('.measure-source')).to_contain_text('销售合同 · 外部 CSV')
                    layout(start, 320, 568)
                    start.locator('.nav-brand').tap()
                    expect(start.locator('#data-drop')).to_be_enabled()
                    start.close()
                for title in ('经营总览', '销售总览'):
                    reply = api.post('/api/chat', data={'context': {'page': 'index.html'},
                                     'messages': [{'role': 'user', 'content': '打开'+title}]}).json()
                    assert reply.get('actions', [{}])[0].get('page') == 'overview.html', reply
                import_months(api)
                api.dispose()
                errors = []
                for touch in (False, True):
                    context = browser.new_context(base_url=url, is_mobile=touch, has_touch=touch, locale='zh-CN',
                              viewport=dict(width=390, height=844) if touch else dict(width=1366, height=768),
                              reduced_motion='reduce')
                    context.set_default_timeout(9000)
                    context.on('weberror', lambda event: errors.append(str(event.error)))
                    page = context.new_page()
                    full_layout(page)
                    if not touch:
                        customer_activity(page, external)
                    walk(page, external, touch)
                    context.close()
                assert not errors, errors
            finally:
                browser.close()


if __name__ == '__main__':
    # Keep the in-process data cache and QA database isolated for each sales configuration.
    if '--external' in sys.argv:
        test(True)
    else:
        test(False)
        subprocess.run([sys.executable, '-Bu', str(Path(__file__).resolve()), '--external'], check=True)
