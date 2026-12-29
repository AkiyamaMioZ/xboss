"""Cross-module browser acceptance, including replacing HR and partner data, in a disposable DB."""
from io import BytesIO
import os
import re
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright
from harness import demo_server, full_layout


def get(page, path, **params):
    result = page.request.get('/api/ops/' + path, params={'uid':page.evaluate('XF.uid()'), **params})
    assert result.ok, result.text()[:256]
    return result.json()


def fields(page):
    return {key:val[0] for key,val in parse_qs(urlsplit(page.url).query).items()}


def fits(page, widths):
    for w in widths:
        page.set_viewport_size(dict(width=w,height=844 if w < 768 else 906))
        page.evaluate('() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        issues = page.evaluate("""() => {
          const bad = [...document.querySelectorAll('.article-head h2,.metric-grid dd, .sub-heading h3, .section-inner,.nav, .ask-input, #op-scope, .domain-intake:not([hidden]) .in-panel')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2);
          const tabs = document.querySelector('.section-tabs');
          if(tabs?.clientWidth && tabs.scrollWidth > tabs.clientWidth+2 && !document.querySelector('.section-more')?.offsetWidth) bad.push(tabs);
          if(document.documentElement.scrollWidth>innerWidth+1)bad.push(document.body);
          return bad.map(e=>[e.tagName,e.className,e.scrollWidth,e.clientWidth,e.innerText.slice(0,30)]);
        }""")
        assert not issues, (page.url,w,issues)


def questions(page):
    L=page.locator
    page.goto('/?scene=lake')
    expect(L('#route-items .notice-card')).to_have_count(2)
    L('#stream-pause').click()
    L('[data-dir="1"]').click()
    expect(L('#route-items a[data-domain=hr]')).to_have_count(0)
    choice=L('#route-items a[data-domain=partner]')
    expect(choice).to_be_visible()
    answer=choice.get_attribute('data-open')
    choice.click()
    expect(L('#op-reading h2')).to_be_visible()
    assert answer==fields(page)['id']
    assert fields(page)['mode']=='partner'
    for name, n in [('hr',5),('partner',8)]:
        group=get(page,'domains',domain=name)
        assert len(group['items'])==n
        for q in group['items']:
            page.goto('/'+q['url'])
            expect(L('a.queue-entry')).to_have_count(1 if name=='hr' else n)
            expect(L('.queue-entry.chosen')).to_have_attribute('data-topic',q['id'])
            expect(L('#generated-question')).to_have_text(q['title'])
            expect(L('.article-head h2')).to_have_text(q['summary'].rstrip('。'))
            expect(L('#op-interpret')).to_have_attribute('data-status','offline')
            expect(L('#main-chart .plot-point')).to_have_count(len(q['chart']['points']))
            assert not {'period','office'} & fields(page).keys()
            assert L('.report-print img').evaluate('el=>el.complete && el.naturalWidth>0')
            fits(page,(320,390,768,938,1280))
            point=q['chart']['points'][0]
            L('.plot-point').first.focus()
            with page.expect_navigation():
                page.keyboard.press('Enter')
            actual=urlsplit(page.url)
            expected=urlsplit(point['href'])
            assert actual.path.endswith(expected.path),(page.url,point)
            assert all(parse_qs(actual.query).get(k)==v for k,v in parse_qs(expected.query).items()),(page.url,point)
            expect(L('.nav')).to_be_visible()
    print('PASS 首页推荐、13 题目录、选题、统计口径和键盘下钻，五种宽度',flush=True)
    page.goto('/insights.html?mode=hr&id=hr_efficiency')
    L('#domain-focus').click()
    expect(L('#domain-focus')).to_have_attribute('aria-pressed','true')
    page.goto('/')
    expect(L('#route-items .notice-card').first).to_be_visible()
    expect(L('#route-items a[data-domain=hr]')).to_have_count(0)
    L('.nav-group[data-group=hr] button.nav-item').click()
    L('.nav-group[data-group=hr] a[href*="mode=hr"]').click()
    expect(L('#domain-focus')).to_have_attribute('aria-pressed','true')
    L('#domain-mute').click()
    expect(L('#domain-mute')).to_have_text('恢复推荐')
    assert 'hr_efficiency' not in [x['id'] for x in get(page,'feed',include='domains')['domains']['hr']['items']]
    L('#domain-mute').click()
    expect(L('#domain-mute')).to_have_text('减少推荐')
    L('#op-text').fill('哪些伙伴的在途业务需要先核对名单？')
    L('#op-text').press('Enter')
    expect(L('.queue-entry.chosen')).to_have_attribute('data-topic','partner_watch')
    L('#op-text').fill('上月呢')
    L('#op-text').press('Enter')
    expect(L('#ask-help')).to_contain_text('基准日')
    L('#op-text').fill('本月哪些代表处超预算')
    L('#op-text').press('Enter')
    expect(L('#op-period')).to_have_value('202611')
    expect(L('.article-head h2')).to_contain_text('超预算')
    print('PASS 人效关注和恢复、首页入口隔离、换专题与月度查询范围隔离',flush=True)


def reading_events(page):
    # Chromium sends the pagehide beacon as a Blob. Inspect what actually arrives
    # at this disposable server, not the browser network inspector's empty body.
    from app import learning
    from unittest.mock import patch
    page.goto('/insights.html?mode=hr&id=hr_headcount')
    expect(page.locator('#domain-focus')).to_be_visible()
    with patch.object(learning, 'events', wraps=learning.events) as events:
        page.wait_for_timeout(1740)
        page.locator('#op-tabs a[href*="view=dept"]').click()
        expect(page.locator('#eff-title')).to_have_text('部门人效')
        received = [event for call in events.call_args_list for event in call.args[0].get('items', [])]
        dwell = [x for x in received if x.get('kind')=='dwell' and x.get('item')=='hr_headcount']
        assert len(dwell)==1 and 1500 < dwell[0]['dwell_ms'] <= 120000, dwell
        assert set(dwell[0])=={'item', 'dim', 'kind', 'dwell_ms'}
    print('PASS 阅读时长随跨页动作合并写入，无台账明细',flush=True)


def round_trip(page):
    L=page.locator
    page.goto('/insights.html?period=202606&office=上海代表处')
    expect(L('#op-period')).to_have_value('202606')
    expect(L('#op-office')).to_have_value('上海代表处')
    expect(L('#op-tabs a[href*="mode=hr"]')).to_have_count(0)
    L('.nav-group[data-group=hr] button.nav-item').click()
    L('.nav-group[data-group=hr] a[href*="mode=hr"]').click()
    expect(L('a.queue-entry')).to_have_count(1)
    assert not {'period','office'} & fields(page).keys()
    assert fields(page)['from_period']=='202606' and fields(page)['from_office']=='上海代表处'
    expect(L('.queue-entry.chosen')).to_have_attribute('data-topic','hr_efficiency')
    L('.nav-group[data-group=partner] button.nav-item').click()
    L('.nav-group[data-group=partner] a[href*="mode=partner"]').click()
    expect(L('#domain-focus')).to_be_visible()
    assert fields(page)['mode']=='partner' and fields(page)['from_period']=='202606'
    L('.nav-group[data-group=ops] > button').click()
    L('.nav-group[data-group=ops] a[href^="insights.html"]').click()
    expect(L('#op-period')).to_have_value('202606')
    expect(L('#op-office')).to_have_value('上海代表处')
    L('.nav-group[data-group=hr] button.nav-item').click()
    L('.nav-group[data-group=hr] a[href*="mode=hr"]').click()
    expect(L('a.queue-entry')).to_have_count(1)
    L('.nav-group[data-group=ops] > button').click()
    L('.nav-group[data-group=ops] a[href^="insights.html"]').click()
    expect(L('#op-period')).to_have_value('202606')
    expect(L('#op-office')).to_have_value('上海代表处')
    L('#op-text').fill('正式员工和合作人员各有多少？')
    L('#op-text').press('Enter')
    expect(L('.queue-entry.chosen')).to_have_attribute('data-topic','hr_headcount')
    L('#op-text').fill('按认证级别的合同金额')
    L('#op-text').press('Enter')
    expect(L('.queue-entry.chosen')).to_have_attribute('data-topic','partner_sales')
    L('#main-chart .plot-point').nth(2).click()
    page.wait_for_url('**/pt-business.html?*')
    expect(L('.wr-eyebrow a').first).to_have_attribute('href',re.compile('id=partner_sales'))
    L('.wr-eyebrow a').first.click()
    expect(L('.queue-entry.chosen')).to_have_attribute('data-topic','partner_sales')
    assert fields(page)['from_office']=='上海代表处'
    L('#main-chart .plot-point').first.click()
    page.wait_for_url('**/pt-business.html?*')
    L('.nav-group[data-group=ops] > button').click()
    L('.nav-group[data-group=ops] a[href^="insights.html"]').click()
    expect(L('#op-period')).to_have_value('202606')
    expect(L('#op-office')).to_have_value('上海代表处')
    L('#op-text').fill('在岗人数')
    L('#op-text').press('Enter')
    expect(L('.queue-entry.chosen')).to_have_attribute('data-topic','hr_headcount')
    L('#main-chart .plot-point').first.click()
    page.wait_for_url('**/hr-module.html?*')
    page.reload()
    L('.nav-group[data-group=hr] button.nav-item').click()
    L('.nav-group[data-group=hr] a[href*="mode=hr"]').click()
    expect(L('.queue-entry.chosen')).to_have_attribute('data-topic','hr_headcount')
    L('#op-text').fill('预算超支')
    L('#op-text').press('Enter')
    expect(L('#op-period')).to_have_value('202606')
    expect(L('#op-office')).to_have_value('上海代表处')
    print('PASS 顶栏、专题页签、接着看与提问都保留经营筛选，不影响专题口径',flush=True)


def sales(page):
    # Neither a business-line name nor this certification query needs an HR/partner keyword.
    for text, target in [('网络业务部有多少人', 'hr-efficiency.html'),
                         ('按认证级别的合同金额', 'insights.html')]:
        page.goto('/?mode=sales&scene=road')
        box = page.locator('#topic')
        box.fill(text)
        with page.expect_response('**/api/analysis/follow') as response:
            box.press('Enter')
        # Successful answers navigate immediately. Chromium may have released
        # the response body by the time the controlling thread resumes.
        assert response.value.ok
        sent = response.value.request.post_data_json
        assert sent['include']=='domains' and sent['text']==text
        page.wait_for_url('**/'+target+'?*')
        if target=='insights.html':
            expect(page.locator('.queue-entry.chosen')).to_have_attribute('data-topic','partner_sales')
        else:
            assert fields(page).get('line')=='网络业务部'
            heads = page.locator('#kpis [data-kpi="heads"]')
            expect(heads.locator('.k-num')).to_have_text(re.compile(r'^96\s*人$'))
            expect(heads.locator('.k-sub')).to_have_text('正式 84 · 合作 12')
    print('PASS 销售首页沿用原提问接口，按业务线人数和合同归属定位专题',flush=True)


def chat(page):
    page.goto('/insights.html?mode=partner&id=partner_watch')
    L=page.locator
    expect(L('#domain-focus')).to_be_visible()
    L('#nav-agent').click()
    chatbox=L('.chat-input textarea')
    expect(chatbox).to_be_visible()
    next_analysis = L('.chat-analysis').nth(L('.chat-analysis').count())
    for text in ('下一步怎么查？','正式员工和合作人员各有多少？','打开明细'):
        chatbox.fill(text)
        with page.expect_response('**/api/chat') as result:
            chatbox.press('Enter')
        assert result.value.ok
        if text=='打开明细':
            continue  # The destination and focused dialog are asserted below.
        response=result.value.json()
        if '怎么查' in text:
            assert response['analysis'] and response['ops_context']['id']=='partner_watch'
            expect(next_analysis).to_contain_text('离线')
        if '员工' in text:
            assert response['ops_context']['id']=='hr_headcount'
            assert '394' in response['reply'] and '49' in response['reply']
    page.wait_for_url('**/hr-module.html?id=dept_headcount')
    expect(L('.chat-panel')).to_be_visible()
    L('.chat-head [data-a=close]').click()
    print('PASS 助手追问、切换口径和打开明细',flush=True)


def intake(page):
    L=page.locator
    page.goto('/sources.html#hr')
    expect(L('#hr .domain-total')).to_contain_text('443')
    initial=get(page,'current')
    original={}
    saved_question=get(page,'domain/detail',domain='partner',id='partner_owners')['question']['url']
    for domain in ('hr','partner'):
        L(f'.in-tabs [href="#{domain}"]').click()
        sel=lambda part:L(f'#{domain} [data-part="{part}"]')
        expect(sel('drop')).to_be_enabled()
        original[domain]=get(page,'sources',domain=domain)['current']
        for suffix in ('', '&demo=1'):
            link=L(f'#{domain} a[href="/api/ops/template.xlsx?domain={domain}{suffix}"]')
            with page.expect_download() as dl:
                link.click()
            data=dl.value.path().read_bytes()
            with ZipFile(BytesIO(data)) as z:
                assert z.testzip() is None and 'xl/workbook.xml' in z.namelist()
        sel('file').set_input_files(dict(name='演示.xlsx',mimeType='application/octet-stream',buffer=data))
        sel('check').click()
        expect(sel('publish')).to_be_visible(timeout=25000)
        expect(sel('preview')).to_contain_text('演示数据')
        expect(sel('preview')).to_contain_text(str(original[domain]['count']))
        assert get(page,'sources',domain=domain)['current']==original[domain]
        L(f'#{domain} [data-remove]').click()
        expect(sel('publish')).to_have_count(0)
        sel('paste-box').locator('summary').click()
        paste=sel('paste')
        paste.fill('无效列,无效字段\n1,2')
        sel('check').click()
        expect(L(f'#{domain} .errors,#{domain} .in-error').first).to_be_visible()
        expect(sel('publish')).to_have_count(0)
        paste.fill('|工号|姓名|部门|岗位|\n|---|---|---|---|\n|0001|经办甲|北方|伙伴经理|\n|0002|经办乙|南方|专家|'
                   if domain=='hr' else '伙伴名称\t伙伴编码\t负责人工号\n松柏测试有限公司\tP01\t0001\n云杉测试有限公司\tP02\t0003')
        sel('date').fill('2026-12-19')
        sel('name').fill('复核 <本机> '+domain)
        sel('check').click()
        expect(sel('publish')).to_be_visible()
        expect(sel('preview')).to_contain_text('0001')
        fits(page,(320,390,820,1280))
        sel('publish').click()
        L('#in-dialog [value="cancel"]').click()
        assert get(page,'sources',domain=domain)['current']==original[domain]
        sel('publish').click()
        L('#proceed').click()
        expect(sel('current')).to_contain_text('复核 <本机> '+domain)
        expect(sel('current')).to_contain_text('2026-12-19')
        assert get(page,'sources',domain=domain)['current']['count']==2
        assert get(page,'current')==initial
    print('PASS 模板下载、演示回读、错误阻断、Markdown 与 TSV 预览、取消和正式采用',flush=True)
    page.goto('/'+saved_question)
    expect(L('.op-empty.problem')).to_contain_text('版本已变更')
    page.goto('/insights.html?mode=partner&id=partner_owners')
    expect(L('.metric-grid dd')).to_have_text(['2 家','1 家','1 家'])
    expect(L('#op-source')).to_contain_text('本地导入')
    expect(L('#op-scope')).to_contain_text('2026-12-19')
    page.goto('/insights.html?mode=hr')
    expect(L('a.queue-entry')).to_have_count(1)
    expect(L('.queue-entry.chosen')).to_have_attribute('data-topic','hr_efficiency')
    expect(L('.queue-entry.chosen')).to_contain_text('资料不足')
    expect(L('.metric-grid')).to_have_count(0)
    expect(L('#op-interpret')).to_be_hidden()
    for domain in original:
        page.goto('/sources.html#'+domain)
        L(f'#{domain} button[data-restore]').last.click()
        L('#proceed').click()
        expect(L(f'#{domain} .domain-total')).to_contain_text(str(original[domain]['count']))
        assert get(page,'sources',domain=domain)['current']==original[domain]
    assert get(page,'current')==initial
    print('PASS 旧链接失效、工号 0001 关联、缺字段题降级、恢复两份快照且经营数据不变',flush=True)


def main():
    with demo_server() as url,sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            errors=[]
            page=browser.new_page(base_url=url,viewport=dict(width=1440,height=920),color_scheme='light',reduced_motion='reduce')
            page.set_default_timeout(9000)
            full_layout(page)
            page.on('pageerror',lambda e:errors.append(str(e)))
            questions(page)
            reading_events(page)
            round_trip(page)
            sales(page)
            chat(page)
            page.emulate_media(color_scheme='dark')
            intake(page)
            page.set_viewport_size(dict(width=320,height=710))
            page.goto('/insights.html?mode=hr')
            page.locator('#nav-agent').click()
            expect(page.locator('.chat-input textarea')).to_be_visible()
            assert not errors,errors
            print('PASS 手机窄屏顶栏提问，页面无脚本异常')
        finally:
            browser.close()


if __name__=='__main__':
    main()
