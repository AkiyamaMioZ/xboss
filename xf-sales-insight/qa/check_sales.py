"""Optional browser checks against the bundled sales fixture, without a model.

From xf-sales-insight, in an environment with Playwright and Chromium:
    python qa/check_sales.py
    XBOSS_BROWSER=/usr/bin/google-chrome XBOSS_QA_PORT=8772 python qa/check_sales.py

The default port is assigned by the OS. No existing server or profile is used.
"""
import os
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


def query(url):
    return parse_qs(urlsplit(url).query)


def check_width(page, selector='html'):
    overflow = page.locator(selector).evaluate('el => el.scrollWidth - el.clientWidth')
    assert overflow <= 1, f'{page.url} {selector} overflows by {overflow}px'


def analysis(page, group):
    expect(page.locator('dialog.drill[open]')).to_be_visible()
    expect(page.locator('.drill select[name=group]')).to_have_value(group)
    expect(page.locator('.drill-kpis b')).to_have_count(4)
    expect(page.locator('.ai-ans')).to_have_count(2)
    expect(page.locator('.ai-follow input')).to_be_visible()
    check_width(page, '.drill-body')
    return query(page.locator('.drill-open').get_attribute('href'))


def counts(page, *, total, valid, pairs, pending=0, neither=0):
    stats = page.request.get('/api/analysis/stats').json()
    expected = dict(total=total, valid=valid, pairs=pairs, pending=pending, neither=neither)
    assert all(stats[k] == v for k, v in expected.items()), (stats, expected)


def desktop(page):
    """Operate the recommendation and chart with the keyboard, then inspect both links."""
    loc = page.locator
    key = page.keyboard.press
    question = loc('.suggestion').filter(has_text='哪个产品拖累了本月收入')
    question.press('Enter')
    scope = analysis(page, 'product_name')
    assert scope == {'period_from': ['202611'], 'period_to': ['202611']}, scope
    expect(loc('#drill-title')).to_have_text(question.inner_text())
    key('Shift+Tab')
    expect(loc('.ai-follow [type=submit]')).to_be_focused()
    key('Tab')
    expect(loc('.drill-sources')).to_be_focused()

    cite = loc('.ai-ans .cite').first
    fact = cite.get_attribute('data-id')
    cite.press('Enter')
    expect(loc('#fact-' + fact)).to_be_visible()
    expect(loc('#fact-F1 b')).to_have_text(loc('.drill-kpis b').first.inner_text())
    loc('.drill-sources').press('Enter')

    points = loc('.dc-point')
    points.first.press('End')
    expect(points.last).to_be_focused()
    key('ArrowLeft')
    expect(points.nth(-2)).to_be_focused()
    key('Enter')
    assert analysis(page, 'product_name') == {'period_from': ['202610'], 'period_to': ['202610']}
    loc('.drill [data-key=yoy]').click()
    expect(loc('.drill [data-key=yoy]')).to_have_attribute('aria-pressed', 'true')
    expect(loc('.drill-kpis')).to_contain_text('同比')
    back = loc('.drill [data-a=back]')
    back.click()
    expect(loc('.drill [data-key=mom]')).to_have_attribute('aria-pressed', 'true')
    back.click()
    expect(points.nth(-2)).to_be_focused()
    assert analysis(page, 'product_name') == scope

    rows = loc('.dc-row')
    rows.first.press('ArrowDown')
    expect(rows.nth(1)).to_be_focused()
    key('Home')
    expect(rows.first).to_be_focused()
    for parent, child in [('product_name', 'customer_name'), ('customer_name', 'project_name'),
                          ('project_name', 'contract_no')]:
        # The chart virtualizes paint with content-visibility: auto. innerText
        # can be blank between mounting the row and its first rendered frame.
        name = rows.first.locator('span').first.text_content().strip()
        assert name, parent
        scope[parent] = [name]
        rows.first.press('Enter')
        assert analysis(page, child) == scope, scope

    with page.expect_popup() as opened:
        loc('.drill-open').click()
    detail = opened.value
    expect(detail.locator('#tbl tbody tr td a').first).to_be_visible()
    assert query(detail.url) == scope, detail.url
    for field in ('product_name', 'customer_name', 'project_name'):
        expect(detail.locator('#chips')).to_contain_text(scope[field][0])
    number = detail.locator('#tbl tbody tr td a').first.inner_text()
    amount = detail.locator('#tbl tbody tr td.r').first.inner_text()
    detail.locator('#chips [data-k=customer_name]').click()
    assert query(detail.url) == {k: v for k, v in scope.items() if k != 'customer_name'}
    detail.close()
    with page.expect_popup() as opened:
        rows.filter(has_text=number).click()
    contract = opened.value
    expect(contract.locator('#title')).to_have_text('合同 ' + number)
    expect(contract.locator('#body .hero-amount')).to_contain_text(amount)
    expect(contract.locator('#body .kv')).to_contain_text(scope['project_name'][0])
    contract.close()
    key('Escape')
    expect(question).to_be_focused()
    counts(page, total=0, valid=0, pairs=0)

    # A and B are independent votes on different questions. A repeated question
    # with the same data and browser identity contributes no additional pair.
    for trigger, pick, n in [(question, 'a', 1), (question, 'b', 2),
                             (loc('.suggestion').filter(has_text='收入占比'), 'b', 3)]:
        trigger.click()
        loc(f'.ai-pick[data-k={pick}]').click()
        expect(loc('.ai-done')).to_contain_text('已选择 ' + pick.upper())
        key('Escape')
        counts(page, total=n, valid=1 if n < 3 else 2, pairs=1 if n < 3 else 2)
    print('PASS desktop · keyboard, periods, scopes, contract, A/B deduplication')


def share_and_filters(page):
    loc = page.locator
    topic = loc('#topic')
    topic.fill('本月智算服务器占比')
    topic.press('Enter')
    analysis(page, 'product_name')
    expect(loc('.dc-groups h3')).to_have_text('本期占比')
    first = loc('.dc-row').first
    expect(first).to_contain_text('智算服务器')
    expect(first).to_contain_text('28.51%')
    expect(first).to_contain_text('+10.75')
    loc('.drill [data-key=yoy]').click()
    analysis(page, 'product_name')
    expect(first).to_contain_text('液冷集群')
    expect(first).to_contain_text('30.66%')
    expect(loc('.dc-target')).to_have_count(0)
    page.keyboard.press('Escape')

    topic.fill('10-11月北京设备收入环比')
    topic.press('Enter')
    scope = analysis(page, 'product_name')
    assert scope == dict(period_from=['202610'], period_to=['202611'],
                         rep_office=['北京代表处'], report_item_l2=['设备收入']), scope
    page.keyboard.press('Escape')

    # Use the chart axes only to locate the bar. The real mouse click must
    # navigate to exactly the same cell as the pivot table, including its month.
    page.goto('/analysis.html?dim=rep_office&split=period&period_from=202610&period_to=202611')
    cell = loc('#pivot tbody tr').first.locator('td')
    office, amount = cell.first.inner_text(), cell.nth(1).inner_text()
    period = loc('#pivot thead th').nth(1).inner_text()
    page.wait_for_function("""() =>
        echarts.getInstanceByDom(document.getElementById('c-main')).getZr().animation.isFinished()""")
    chart = loc('#c-main')
    x, y = chart.evaluate("""el => {
        const c = echarts.getInstanceByDom(el);
        return c.convertToPixel({seriesIndex: 0}, [0, c.getOption().series[0].data[0] / 2]);
    }""")
    chart.click(position=dict(x=x, y=y))
    expect(loc('#summary')).to_contain_text(amount)
    assert query(page.url) == dict(rep_office=[office], period_from=[period], period_to=[period])

    page.goto('/detail.html?amount_min=1200.01&amount_max=499999.99')
    expect(loc('#summary b').first).to_be_visible()
    expect(loc('#chips')).to_contain_text('499,999.99')
    loc('#search').click()
    assert query(page.url) == dict(amount_min=['1200.01'], amount_max=['499999.99'])
    print('PASS desktop · share, named object, month range, pivot and cent precision')


def check_limits(page):
    page.goto('/detail.html?contract_no=XF2026110011')
    loc = page.locator
    expect(loc('#summary')).to_contain_text('1 条合同')
    expect(loc('#chips')).to_contain_text('XF2026110011')
    expect(loc('#tbl tbody tr td a').first).to_have_text('XF2026110011')
    loc('#reset').click()
    loc('#p-from').select_option('202611')
    loc('#p-to').select_option('202610')
    loc('#search').click()
    expect(loc('#filter-error')).to_contain_text('结束会计期')
    loc('#p-to').select_option('202611')
    loc('#a-min').fill('200')
    loc('#a-max').fill('50')
    loc('#search').click()
    expect(loc('#filter-error')).to_contain_text('金额上限')
    loc('#reset').click()
    expect(loc('#filter-error')).to_be_empty()
    page.goto('/overview.html')
    expect(loc('.board canvas').first).to_be_visible()
    for width in [1440, 1366, 1280, 1024, 390]:
        page.set_viewport_size(dict(width=width, height=850))
        # Give chart resize observers a frame to scale their canvases.
        page.wait_for_function('document.documentElement.scrollWidth <= innerWidth + 1')
        check_width(page)
        assert loc('#theme-btn').evaluate('b => b.getBoundingClientRect().right <= innerWidth'), width
    print('PASS sales · contract URL, invalid ranges, overview width')


def mobile(page):
    """Touch interactions in a fresh profile, with the same local review queue."""
    loc = page.locator
    loc('#shuffle').tap()
    loc('.suggestion').filter(has_text='北京代表处哪些客户的设备收入').tap()
    scope = analysis(page, 'customer_name')
    assert scope == dict(period_from=['202611'], period_to=['202611'],
                         rep_office=['北京代表处'], report_item_l2=['设备收入']), scope
    follow = loc('.ai-follow input')
    send = loc('.ai-follow [type=submit]')
    follow.fill('以后先看风险')
    send.tap()
    expect(loc('.df-status')).to_contain_text('下次解读会先看风险')
    follow.fill('再看看哪些产品贡献了最多增量？')
    with page.expect_response('**/api/drill/explain') as response:
        send.tap()
    assert analysis(page, 'product_name') == scope
    expect(loc('.ai-pref')).to_contain_text('优先看风险')
    answers = response.value.json()['answers']
    assert answers[0]['angle'] == 'risk'
    expect(loc('.ai-ans[data-k=a] b').first).to_have_text(answers[0]['title'])
    counts(page, total=3, valid=2, pairs=2)
    loc('.ai-actions [data-k=none]').tap()
    expect(loc('.ai-done')).to_contain_text('不参与偏好训练')
    counts(page, total=4, valid=2, pairs=2, neither=1)
    loc('.drill [data-a=back]').tap()
    assert analysis(page, 'customer_name') == scope
    amount = loc('.drill-kpis b').first.inner_text()
    custom = f'本期报告金额为{amount}，建议核对重点客户的项目交付进展。'
    loc('.drill [data-a=custom]').tap()
    loc('.ai-custom textarea').fill(custom)
    loc('.ai-custom [type=submit]').tap()
    expect(loc('.ai-done')).to_contain_text('已提交核验')
    counts(page, total=5, valid=2, pairs=2, pending=1, neither=1)
    loc('.drill [data-a=close]').tap()
    page.reload()
    loc('#prefs-toggle').tap()
    expect(loc('#prefs [data-angle=risk]')).to_have_attribute('aria-pressed', 'true')
    loc('#prefs a[href="review.html"]').tap()
    expect(loc('.rv-text')).to_have_text(custom)
    expect(loc('.rv-facts')).to_contain_text(amount)
    assert query(loc('.rv-act a').get_attribute('href')) == scope
    check_width(page)
    loc('.rv-item summary').tap()
    expect(loc('.rv-choice')).to_have_count(2)
    loc('.rv-item [data-v=verified]').tap()
    expect(loc('#list .empty-state')).to_be_visible()
    loc('#tabs [data-s=verified]').tap()
    expect(loc('.rv-item')).to_contain_text('已计入两对偏好')
    counts(page, total=5, valid=3, pairs=4, neither=1)

    # Even a reviewer approving a fabricated figure cannot put it into training.
    page.goto('/?mode=sales')
    loc('#figures [data-period=ytd]').tap()
    assert analysis(page, 'product_name') == dict(period_from=['202601'], period_to=['202611'])
    loc('.drill [data-a=custom]').tap()
    loc('.ai-custom textarea').fill('本期报告金额为987654321亿元，还需核对具体项目。')
    loc('.ai-custom [type=submit]').tap()
    expect(loc('.ai-done')).to_contain_text('找不到')
    loc('.drill [data-a=close]').tap()
    loc('#prefs-toggle').tap()
    loc('#prefs a[href="review.html"]').tap()
    expect(loc('.rv-item')).to_contain_text('找不到')
    loc('.rv-item [data-v=verified]').tap()
    expect(loc('#list .empty-state')).to_be_visible()
    loc('#tabs [data-s=verified]').tap()
    expect(loc('.rv-item').filter(has_text='987654321')).to_contain_text('不计入训练')
    counts(page, total=6, valid=3, pairs=4, neither=1)
    print('PASS mobile · filters, follow-up, preference, neither, C review and number guard')


def main():
    with demo_server() as url, sync_playwright() as pw:
        print('Testing', url, flush=True)
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            for test, width, height in ((desktop, 1440, 900), (mobile, 390, 844)):
                touch = test is mobile
                context = browser.new_context(base_url=url, viewport=dict(width=width, height=height),
                                              is_mobile=touch, has_touch=touch, reduced_motion='reduce')
                errors = []
                context.on('weberror', lambda error: errors.append(str(error.error)))
                context.on('response', lambda r: errors.append(f'{r.status} {r.url}')
                           if r.status >= 400 and '/api/' in r.url else None)
                context.set_default_timeout(8000)
                page = context.new_page()
                page.goto('/?mode=sales')
                expect(page.locator('.suggestion')).to_have_count(3)
                check_width(page)
                test(page)
                if not touch:
                    share_and_filters(page)
                    check_limits(page)
                context.close()
                assert not errors, errors
        finally:
            browser.close()


if __name__ == '__main__':
    main()
