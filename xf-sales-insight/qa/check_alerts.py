"""Personal conditions in two isolated Chromium profiles and a disposable demo DB."""
import csv
import os
from base64 import b64encode
from calendar import monthrange
from datetime import date
from decimal import Decimal
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import demo_server, full_layout


CARD = '#route-items [data-personal-alert]'
ROWS = '.alert-body tbody tr'
SAVE = '.alert-body [data-save]'
AR = '哪些应收逾期超过30天'
REVENUE = '哪些代表处收入完成率不足85%'
AR_HEADERS = ['单据号', '代表处', '客户', '到期日', '逾期天数', '应收原值', '累计已收', '逾期余额']
REVENUE_HEADERS = ['代表处', '当月收入', '收入目标', '达成率']


def money(fen):
    return f'{Decimal(fen)/100:,.2f}元'


def overdue(data, period, days=30, inclusive=False, office=''):
    """Recompute from source amounts and dates, independently of the alert service."""
    year, month = int(period[:4]), int(period[4:])
    end = date(year, month, monthrange(year, month)[1])
    result = {}
    for row in data['receivables']:
        if row['period'] != period or office and row['office'] != office:
            continue
        age = (end - date.fromisoformat(row['due'])).days
        balance = row['amount'] - row['paid']
        if balance > 0 and (age > days or inclusive and age == days):
            result[row['invoice']] = [row['office'], row['customer'], row['due'], f'{age}天',
                                      money(row['amount']), money(row['paid']), money(balance)]
    return result


def home(page):
    page.goto('/?scene=road')
    expect(page.locator('#route-items .notice-card').first).to_be_visible()


def ask(page, question, field='#topic'):
    box = page.locator(field)
    box.fill(question)
    with page.expect_response('**/api/ops/query') as response:
        box.press('Enter')
    assert response.value.ok, question


def saved(page, count):
    expect(page.locator('.alert-stash h3 small')).to_have_text(str(count))
    expect(page.locator('.alert-saved')).to_have_count(count)
    found = page.evaluate("async () => (await XF.ops.get('feed')).alerts")
    assert len(found) == count, found
    return found


def activate(button, touch):
    if touch:
        button.tap()
    else:
        button.click()


def result(page, period, rule, op, value, count, office='', active=False):
    loc = page.locator
    expect(loc('.alert-body h2')).to_be_visible()
    expect(loc('#op-period')).to_have_value(period)
    expect(loc('#op-office')).to_have_value(office)
    expect(loc('.alert-editor .sub-heading > span')).to_have_text(office or '全部代表处')
    for key, val in [('rule', rule), ('op', op), ('value', value)]:
        expect(loc(f'.condition-line [name={key}]')).to_have_value(val)
    expect(loc(ROWS)).to_have_count(count)
    expect(loc('.alert-body .sub-heading > span')).to_have_text('已保存' if active else '预览中')
    expect(loc(SAVE)).to_be_enabled(enabled=not active)
    args = parse_qs(urlsplit(page.url).query)
    assert args.get('revision')
    for key, val in dict(period=period, office=office, mode='alerts', rule=rule, op=op, value=value).items():
        assert args.get(key, ['']) == [val], (key, val, args)
    cells = loc(ROWS).evaluate_all('rows=>rows.map(r=>Array.from(r.cells).slice(1).map(c=>c.textContent))')
    fields = {'ar_days': AR_HEADERS, 'revenue_rate': REVENUE_HEADERS}.get(rule)
    if cells and fields:
        header = loc('.alert-body thead th').all_text_contents()[1:]
        cells = [[row[header.index(field)] for field in fields] for row in cells]
    return {key: fields for key, *fields in cells}


def save(page, count, touch=False):
    button = page.locator(SAVE)
    with page.expect_response('**/api/ops/alerts/save') as response:
        activate(button, touch)
    assert response.value.json()['changed']
    expect(page.locator('.alert-saved.active')).to_have_count(1)
    expect(button).to_have_text('已保存提醒')
    expect(button).to_be_disabled()
    return saved(page, count)


def remove(page, count, cancel_first=False, touch=False):
    loc = page.locator
    trigger = loc('.alert-saved.active [data-remove]')
    if cancel_first:
        trigger.click()
        expect(loc('#dialog-title')).to_contain_text('删除')
        loc('#op-dialog button').filter(has_text='保留').click()
        expect(loc('#op-dialog')).to_be_hidden()
        saved(page, count + 1)
    activate(trigger, touch)
    with page.expect_response('**/api/ops/alerts/remove') as response:
        activate(loc('#op-dialog .danger'), touch)
    assert response.value.json()['changed']
    expect(loc(SAVE)).to_be_enabled()
    saved(page, count)


def invoices(page, data, writes):
    loc = page.locator
    home(page)
    expect(loc(CARD)).to_have_count(0)
    ask(page, AR)
    nov, oct_ = overdue(data, '202611'), overdue(data, '202610')
    assert len(nov) == 6 and len(oct_) == 8
    assert result(page, '202611', 'ar_days', 'gt', '30', len(nov)) == nov
    expect(loc('.alert-body h2')).to_contain_text('3,569,580.00元')
    invoice = loc('.alert-body thead th').all_text_contents().index('单据号')
    key = loc(ROWS).first.locator('td').nth(invoice).inner_text()
    row = next(r for r in data['receivables'] if r['period'] == '202611' and r['invoice'] == key)
    loc('.alert-body .row-link').first.click()
    expect(loc('#dialog-title')).to_have_text(key)
    expect(loc('.entity-month').first).to_contain_text(f"第 {row['row']} 行")
    expect(loc('.entity-month').first).to_contain_text(money(row['amount'])[:-1])
    page.keyboard.press('Escape')
    search = loc('.alert-body .record-query input')
    download = loc('.alert-body .record-export')
    search.fill('没有这个编号')
    expect(loc('.record-content .op-empty')).to_be_visible()
    expect(download).to_be_hidden()
    search.fill(key.lower())
    expect(loc(ROWS)).to_have_count(1)
    with page.expect_download() as export:
        download.click()
    with export.value.path().open(encoding='utf-8-sig', newline='') as file:
        header, line = csv.reader(file)
    assert header[:2] == ['会计期', '筛查条件']
    assert line[:2] == ['202611', loc('.alert-body h3').inner_text()]
    assert [line[header.index(name)] for name in AR_HEADERS] == [key, *nov[key]], line
    loc('#op-period').select_option('202610')
    assert result(page, '202610', 'ar_days', 'gt', '30', len(oct_)) == oct_
    expect(search).to_have_value('')
    page.reload()
    assert result(page, '202610', 'ar_days', 'gt', '30', len(oct_)) == oct_
    saved(page, 0)
    assert not writes, writes
    print('PASS spoken invoice query, original row, scoped CSV, month switch and no implicit saves')

    rule, = save(page, 1)
    expect(loc('.alert-saved p')).to_contain_text('8笔应收')
    home(page)
    expect(loc(CARD)).to_contain_text('我的提醒')
    expect(loc(CARD)).to_contain_text('6笔应收')
    expect(loc(CARD)).to_contain_text(rule['title'])
    loc(CARD).click()
    assert result(page, '202611', 'ar_days', 'gt', '30', len(nov), active=True) == nov
    expect(loc('#op-tabs [href*="mode=alerts"] small')).to_have_text('1')
    print('PASS saving an October rule yields a November cockpit alert with the latest balance')


def revise(page, data):
    loc = page.locator
    value = loc('.condition-line [name=value]')
    submit = loc('.condition-line button')
    value.fill('90')
    expect(loc('.alert-body')).to_be_hidden()
    submit.click()
    strict = overdue(data, '202611', 90)
    assert result(page, '202611', 'ar_days', 'gt', '90', len(strict)) == strict
    loc('.condition-line [name=op]').select_option('gte')
    value.fill('90.0')
    submit.click()
    inclusive = overdue(data, '202611', 90, True)
    assert len(inclusive) > len(strict)
    assert result(page, '202611', 'ar_days', 'gte', '90', len(inclusive)) == inclusive
    office = '深圳代表处'
    loc('#op-office').select_option(office)
    restricted = overdue(data, '202611', 90, True, office)
    assert result(page, '202611', 'ar_days', 'gte', '90', len(restricted), office) == restricted
    assert saved(page, 1)[0]['value'] == '30'
    saved_rules = save(page, 2)
    assert {(r['office'], r['op'], r['value']) for r in saved_rules} == {('', 'gt', '30'), (office, 'gte', '90')}
    remove(page, 1, cancel_first=True)
    home(page)
    loc('#route-alerts').click()
    expect(loc('.condition-examples a')).to_have_count(8)
    assert saved(page, 1)[0]['value'] == '30'
    loc('.alert-saved a').click()
    result(page, '202611', 'ar_days', 'gt', '30', 6, active=True)
    print('PASS strict vs inclusive thresholds, scope, independent edits, delete cancellation and desktop shortcut')


def phone(page, data, writes):
    loc = page.locator
    home(page)
    expect(loc(CARD)).to_have_count(0)
    ask(page, REVENUE)
    below = {r['office']: r for r in data['ledger'] if r['period'] == '202611' and r['revenue_target'] > 0
             and 100 * r['revenue'] < 85 * r['revenue_target']}
    rows = result(page, '202611', 'revenue_rate', 'lt', '85', 3)
    assert rows.keys() == below.keys()
    for office, row in below.items():
        assert rows[office][:2] == [money(row['revenue']), money(row['revenue_target'])]
    expect(loc('.alert-body h2')).to_contain_text('49.36%')
    saved(page, 0)
    ask(page, '上月呢', '#op-text')
    result(page, '202610', 'revenue_rate', 'lt', '85', 1)
    home(page)
    ask(page, '我的提醒')
    expect(loc('.condition-examples a')).to_have_count(8)
    saved(page, 0)
    for width, height in [(320,568), (375,667), (844,390), (768,1024), (390,844)]:
        page.set_viewport_size(dict(width=width, height=height))
        page.wait_for_function("""() => document.documentElement.scrollWidth<=innerWidth+1 &&
           [...document.querySelectorAll('.condition-line :is(select,input,button)')].every(node=>{
               const r=node.getBoundingClientRect();
               return r.left>=0 && r.right<=innerWidth+1 && r.height>=36 && r.width>=90;
           })""")
    loc('.condition-line [name=rule]').select_option('revenue_rate')
    expect(loc('.condition-number > span')).to_have_text('%')
    loc('.condition-line [name=value]').fill('85')
    loc('.condition-line button').tap()
    result(page, '202611', 'revenue_rate', 'lt', '85', 3)
    loc('#op-office').select_option('北京代表处')
    result(page, '202611', 'revenue_rate', 'lt', '85', 1, '北京代表处')
    loc('.alert-body .row-link').tap()
    expect(loc('#dialog-title')).to_have_text('北京代表处')
    expect(loc('.entity-month').first).to_contain_text(money(below['北京代表处']['revenue'])[:-1])
    loc('#dialog-close').tap()
    assert not writes, writes
    save(page, 1, touch=True)
    home(page)
    expect(loc(CARD)).to_contain_text('北京代表处')
    loc(CARD).tap()
    result(page, '202611', 'revenue_rate', 'lt', '85', 1, '北京代表处', active=True)
    print('PASS touch form, spoken revenue ratio, relative month, personal list and single-office alert')


def channels(page, store):
    """Same browser, period, office and threshold, with changing data sources."""
    loc = page.locator

    def install(body):
        source = ('会计期,代表处,收入（元）,收入目标（元）\n' + body).encode()
        preview = store.preview({'files': [{'name': '月度经营.csv', 'base64': b64encode(source).decode()}]})
        assert preview['ok'], preview
        checks = [g['check'] for g in preview['review']['groups'] if g['check']]
        return store.commit(dict(token=preview['token'], checks=checks, reason='复核测试提醒'))['current']['revision']

    demo = store.current()['revision']
    first = install('202611,北京代表处,849999.99,1000000\n202611,上海代表处,850000,1000000\n'
                    '202611,杭州代表处,800000,\n')
    page.goto('/insights.html?mode=alerts')
    saved(page, 0)
    ask(page, REVENUE, '#op-text')
    rows = result(page, '202611', 'revenue_rate', 'lt', '85', 1)
    assert rows == {'北京代表处': ['849,999.99元', '1,000,000.00元', '<85%']}, rows
    expect(loc('.alert-body > small')).to_contain_text('2 / 3 行可判断')
    loc('#op-office').select_option('北京代表处')
    result(page, '202611', 'revenue_rate', 'lt', '85', 1, '北京代表处')
    save(page, 1, touch=True)
    second = install('202611,上海代表处,770000,1000000\n')
    page.goto('/insights.html?mode=alerts')
    expect(loc('.alert-saved')).to_contain_text('不含该代表处')
    assert not saved(page, 1)[0]['matches']
    store.restore({'revision': first, 'base': second})
    home(page)
    expect(loc(CARD)).to_contain_text('<85%')
    loc(CARD).tap()
    result(page, '202611', 'revenue_rate', 'lt', '85', 1, '北京代表处', active=True)
    remove(page, 0, touch=True)
    store.restore({'revision': demo, 'base': first})
    home(page)
    expect(loc(CARD)).to_contain_text('49.36%')
    loc(CARD).tap()
    result(page, '202611', 'revenue_rate', 'lt', '85', 1, '北京代表处', active=True)
    print('PASS demo/import isolation, missing office, revision recovery and exact comparisons before rounding')


def boundaries(page, data):
    loc = page.locator
    loc('#route-alerts').click()
    loc('.condition-line [name=rule]').select_option('project_idle')
    value = loc('.condition-line [name=value]')
    submit = loc('.condition-line button')
    value.fill('0')
    submit.click()
    codes = {r['code'] for r in data['projects'] if r['period'] == '202611' and r['stage'] != '完成'}
    assert 25 < len(codes) <= 50
    first = result(page, '202611', 'project_idle', 'gte', '0', 25)
    loc('.turn [aria-label="下一页"]').click()
    rest = result(page, '202611', 'project_idle', 'gte', '0', len(codes) - 25)
    assert first.keys() | rest.keys() == codes
    with page.expect_download() as export:
        loc('.alert-body .record-export').click()
    with export.value.path().open(encoding='utf-8-sig', newline='') as file:
        rows = list(csv.reader(file))[1:]
    assert len(rows) == len(codes) and {r[2] for r in rows} == codes
    value.fill('1.5')
    with page.expect_response('**/api/ops/matches?*') as rejected:
        submit.click()
    assert rejected.value.status == 400
    expect(loc('.condition-err')).to_contain_text('整数')
    expect(loc(SAVE)).to_be_hidden()
    saved(page, 0)
    value.fill('9999')
    submit.click()
    result(page, '202611', 'project_idle', 'gte', '9999', 0)
    expect(loc('.alert-body .record-export')).to_be_hidden()
    expect(loc('.record-content .op-empty')).to_contain_text('没有命中')
    assert not save(page, 1)[0]['matches']
    home(page)
    expect(loc(CARD)).to_have_count(0)
    loc('#route-alerts').click()
    expect(loc('.alert-saved')).to_have_count(1)
    expect(loc('#op-tabs [href*="mode=alerts"] small')).to_have_count(0)
    loc('.alert-saved a').click()
    result(page, '202611', 'project_idle', 'gte', '9999', 0, active=True)
    remove(page, 0)
    print('PASS zero threshold, full export from second page, invalid day count and dormant rules')
    return rejected.value.status, rejected.value.url


def main():
    with demo_server() as url, sync_playwright() as pw:
        from app import ops_store
        data = ops_store.snapshot()
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            errors, desktop_writes, mobile_writes = [], [], []

            def profile(writes, touch=False):
                size = dict(width=390, height=844) if touch else dict(width=1440, height=900)
                p = browser.new_page(base_url=url, viewport=size, reduced_motion='reduce',
                                     has_touch=touch, is_mobile=touch)
                p.set_default_timeout(8000)
                full_layout(p)
                p.on('pageerror', lambda e: errors.append(str(e)))
                p.on('response', lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)

                def track(r):
                    if r.method == 'POST' and '/api/ops/alerts/' in r.url:
                        writes.append(r.url.rsplit('/', 1)[-1])

                p.on('request', track)
                return p

            desktop, mobile = profile(desktop_writes), profile(mobile_writes, True)
            invoices(desktop, data, desktop_writes)
            revise(desktop, data)
            phone(mobile, data, mobile_writes)
            assert desktop.evaluate('XF.uid()') != mobile.evaluate('XF.uid()')
            channels(mobile, ops_store)
            home(desktop)
            ask(desktop, '个人提醒')
            expect(desktop.locator('.condition-examples a')).to_have_count(8)
            assert saved(desktop, 1)[0]['rule'] == 'ar_days'
            desktop.locator('.alert-saved a').click()
            remove(desktop, 0)
            home(desktop)
            expect(desktop.locator(CARD)).to_have_count(0)
            mobile.reload()
            assert saved(mobile, 1)[0]['rule'] == 'revenue_rate'
            remove(mobile, 0, touch=True)
            print('PASS two browser profiles keep separate rules, confirmed deletions and cockpit reset')
            expected_failure = boundaries(desktop, data)
            assert desktop_writes == ['save', 'save', 'remove', 'remove', 'save', 'remove'], desktop_writes
            assert mobile_writes == ['save', 'save', 'remove', 'remove'], mobile_writes
            assert errors == [expected_failure], errors
        finally:
            browser.close()


if __name__ == '__main__':
    main()
