"""Check dashboard units, space instruments and mixed-sign chart labels in an isolated database."""
import json
import os
from base64 import b64encode

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


SIZES = ((1366, 768), (1024, 650), (390, 844), (568, 320), (320, 568))
LONG_NAME = '华东区域数字化服务及智能云计算工程解决方案中心科创示范区代表处' + 'ABCDEFG12345678' * 3


def provide(page, data):
    file = dict(name='核对金额.json', base64=b64encode(json.dumps(data, ensure_ascii=False).encode()).decode())
    report = page.request.post('/api/ops/preview', data={'files': [file]}).json()
    assert report.get('ok'), report.get('errors', report)
    checks = [g['check'] for g in report['review']['groups'] if g['check']]
    response = page.request.post('/api/ops/commit', data=dict(token=report['token'], checks=checks, reason='核对测试指标'))
    assert response.ok, response.text()


def resize(page, width, height):
    page.set_viewport_size(dict(width=width, height=height))
    page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')


def metrics(page, values):
    page.goto('/?scene=space')
    cards = page.locator('#month-values a')
    expect(cards).to_have_count(len(values))
    for i, (number, unit) in enumerate(values):
        expect(cards.nth(i).locator('strong')).to_have_text(number)
        expect(cards.nth(i).locator('i')).to_have_text(unit)
    for w, h in SIZES:
        resize(page, w, h)
        clipped = cards.evaluate_all("""cards => cards.flatMap(a =>
            [...a.querySelectorAll('small,strong,span')].filter(el => el.clientWidth &&
              (el.scrollWidth > el.clientWidth+1 || el.getBoundingClientRect().right > innerWidth+1))
            .map(el => el.textContent))""")
        assert not clipped, (w, clipped)


def check(page):
    page.add_init_script("""window.instrumentText = new Set();
        const draw = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function(value, ...args) {
          instrumentText.add(value);
          return draw.call(this, value, ...args);
        };""")
    rows = [dict(会计期=202611, 代表处=name, 收入=revenue, 订货额=orders, 回款=cash,
                 订货目标=17000000, 收入目标=10000000, 回款目标=18000000)
            for name, revenue, orders, cash in [
                (LONG_NAME, '-0.01', '5.01', '-0.01'), ('沿海', '0.01', '-0.01', 0), ('西北', 0, -1, 0),
                ('内陆', '5.51', '10000000.02', 0), ('南部', '53126666.66', '73122222.27', '89633355.67')]]
    provide(page, {'经营表': rows})
    metrics(page, [('8,312.22', '万元'), ('5,312.67', '万元'), ('8,963.34', '万元')])
    resize(page, 1366, 768)
    page.wait_for_function("instrumentText.has('本期经营') && instrumentText.has('106.25%')")
    assert not page.evaluate("instrumentText.has('月度报告金额 · 近 12 个月')")
    print('PASS three simultaneous four-digit values, five viewports and imported space metrics')

    page.locator('#month-values a').first.click()
    points = page.locator('#main-chart .plot-point')
    expect(points).to_have_count(5)
    expect(page.locator('#op-reading .op-chart-block')).to_contain_text('万元')
    for w, h in SIZES:
        resize(page, w, h)
        data = points.evaluate_all("""pts => {
            const zero = parseFloat(pts[0].ownerSVGElement.querySelector('.axis').getAttribute('d').slice(1));
            return pts.map(p => {
              const bar = p.querySelector('.plot-fill'), x = +bar.getAttribute('x');
              return [p.getAttribute('aria-label'),p.querySelector('.point-value').textContent,
                      x-zero,x+(+bar.getAttribute('width'))-zero];
            });
        }""")
        for name, exact, scaled in [('西北', '1元', '0.0001'), ('沿海', '0.02元', '0.000002'),
                                    (LONG_NAME, '-5.02元', '-0.000502')]:
            matches = [(label, left, right) for title, label, left, right in data if title == name+' '+exact]
            assert len(matches) == 1 and matches[0][0] == scaled, (w, data)
            _, left, right = matches[0]
            if scaled.startswith('-'):
                assert left < 0 and abs(right) < 1e-5, (w, left, right)
            else:
                assert abs(left) < 1e-5 and right > 0, (w, left, right)
    print('PASS mixed-sign yuan labels, six-decimal chart values and minimum-width bars on the correct side')

    rows[-1].update(收入='98765432187654.37', 订货额='-99999999999999.98', 回款=0)
    for row in rows:
        row['订货目标'] = '0.01'
    provide(page, {'经营表': rows})
    metrics(page, [('-999,999.9', '亿元'), ('987,654.32', '亿元'), ('-0.01', '元')])
    first = page.locator('#month-values a').first
    assert '-199,999,979,999,991,920.00%' in first.get_attribute('aria-label')
    assert '-199,999,979,999,991,920.00%' in first.locator('span').get_attribute('title')
    print('PASS huge negative amounts, original rate preserved and mixed currency scales')

    provide(page, {'重点项目': [dict(会计期=202611, 代表处=LONG_NAME, 固定码='AI-007', 阶段='交付')]})
    resize(page, 1366, 768)
    page.goto('/?scene=space')
    expect(page.locator('#month-values .stock-total')).to_be_visible()
    page.wait_for_function("instrumentText.has('经营表覆盖') && instrumentText.has('项目表')")
    assert not page.evaluate("""['本期经营','月度报告金额 · 近 12 个月','今年累计 / 去年全年','年度累计进度']
        .some(t => instrumentText.has(t))""")
    print('PASS project-only space instruments show coverage instead of old sales or missing ledger rates')


if __name__ == '__main__':
    with demo_server() as base, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            page = browser.new_page(base_url=base, viewport=dict(width=1366, height=768),
                                    locale='zh-CN', reduced_motion='reduce')
            page.set_default_timeout(8000)
            errors = []
            page.on('pageerror', lambda exc: errors.append(str(exc)))
            check(page)
            assert not errors, errors
        finally:
            browser.close()
