"""Headless browser regression for all HR pages on an isolated loopback server.

Run from the project directory with a Python environment containing Playwright.
Optional XBOSS_BROWSER points to a local Chromium executable.
"""
import base64
import csv
from io import StringIO
import os
import re
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import demo_server, full_layout

PAGES = ('hr-cockpit', 'hr-plan', 'hr-efficiency', 'hr-people', 'hr', 'hr-module',
         'hr-review', 'hr-roster', 'hr-data')


def opened(page):
    page.wait_for_function("() => window.hrReady")
    expect(page.locator('.hr-source')).to_be_visible()
    section = 'sources' if urlsplit(page.url).path.endswith('/hr-data.html') else 'hr'
    assert page.locator('.nav').get_attribute('data-section') == section
    assert not re.search(r'\b(undefined|null|NaN|Infinity)\b|暂时取不到|加载失败', page.locator('main').inner_text()), page.url


def go(page, stem, query=''):
    page.goto('/' + stem + '.html' + query)
    opened(page)
    if stem == 'hr-people':
        page.locator('#pane .pf, #pane .empty-pane').first.wait_for()


def layout(page):
    problems = page.evaluate("""() => {
      const failed=[];
      if (document.documentElement.scrollWidth > innerWidth + 1) failed.push('page width');
      const elements = document.querySelectorAll('main :is(.card,.kpi,.mx-cell,.mx-m,.mx-ms,.mx-t,.mx-m .v,.mx-shared,.ws,.k2,.dims .dim,.nb-cell,.nb-cnt,.pf-top,.toolbar,.pl-item,.module-screen,.pf-head)');
      for (const node of elements) {
        if (!node.clientWidth || node.clientHeight < 1) continue;
        if (node.scrollWidth - node.clientWidth > 3 || node.scrollHeight - node.clientHeight > 3) {
          const style = getComputedStyle(node);
          if (!['auto','scroll'].includes(style.overflowY) && !['auto','scroll'].includes(style.overflowX))
            failed.push([node.className,node.scrollHeight-node.clientHeight,node.scrollWidth-node.clientWidth]);
        }
      }
      const cards = [...document.querySelectorAll('.mx-cell, .nb-cell')].map(x=>x.getBoundingClientRect());
      for (let i=0; i<cards.length; ++i) for(let j=i+1;j<cards.length;++j) {
        const a=cards[i], b=cards[j];
        if (Math.min(a.right,b.right)>Math.max(a.left,b.left)+1 && Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1)
          failed.push(['overlap',i,j]);
      }
      return failed.slice(0,8);
    }""")
    assert not problems, (page.url, page.viewport_size, problems)


def download(page, selector):
    with page.expect_download() as event:
        page.locator(selector).click()
    file = event.value
    assert file.suggested_filename.endswith('.csv')
    return list(csv.reader(StringIO(file.path().read_text(encoding='utf-8-sig'))))


def select(page, selector, option):
    page.locator(selector + ' .ms-btn').click()
    page.locator(selector + ' .ms-list input[value="' + option + '"]').check()
    page.locator(selector + ' [data-a=ok]').click()


def desktop_routes(page):
    for name in PAGES:
        go(page, name)
        layout(page)
        expect(page.locator('.hr-source')).to_contain_text('虚构人员')
        expect(page.locator('.nav-group[data-group=hr] a[href="insights.html?mode=hr"]')).to_have_count(1)
        page.locator('#nav-agent').click()
        expect(page.locator('.chat-input textarea')).to_be_visible()
        page.keyboard.press('Escape')
    page.locator('.nav-group[data-group=hr] > button').click()
    page.locator('.nav-group[data-group=hr] a[href="hr-efficiency.html"]').click()
    opened(page)
    expect(page.locator('#tbl [data-pos]').first).to_be_visible()
    go(page, 'hr-cockpit')
    expect(page.locator('.mx-cell')).to_have_count(9)
    expect(page.locator('#hr-questions')).to_have_attribute('href','insights.html?mode=hr')
    print('All nine HR routes, question entry and navigation passed.', flush=True)


def overview(page):
    go(page, 'hr-cockpit')
    expect(page.locator('#kpis [data-kpi=headcount] .k-num')).to_contain_text('443')
    first = page.locator('.loop-col').first.locator('[data-iss]').first
    issue_id = first.get_attribute('data-iss')
    first.click()
    expect(page.locator('.loop-col').nth(1).locator('[data-iss]')).to_have_count(1)
    page.reload()
    opened(page)
    assert page.locator('.loop-col').nth(1).locator('[data-iss]').first.get_attribute('data-iss') == issue_id
    select(page, '#f-bg', '渠道与生态BG')
    expect(page.locator('#kpis [data-kpi=headcount] .k-num')).to_contain_text('68')
    page.locator('#to-plan').click()
    opened(page)
    expect(page.locator('tr[data-line]')).to_have_count(1)
    expect(page.locator('#detail')).to_contain_text('渠道业务部')
    assert parse_qs(urlsplit(page.url).query)['bg'] == ['渠道与生态BG']
    page.locator('#detail a[href^="hr-efficiency"]').click()
    opened(page)
    assert parse_qs(urlsplit(page.url).query)['line'] == ['渠道业务部']
    page.locator('#breakdown a[href^="hr-efficiency"]').first.click()
    opened(page)
    expect(page.locator('#breakdown table tr a')).to_have_count(1)
    assert parse_qs(urlsplit(page.url).query)['line'] == ['渠道业务部']
    print('Issue progression, reload and business-unit drill passed.', flush=True)


def plan_and_productivity(page):
    go(page, 'hr-plan')
    expect(page.locator('#tbl .ev')).to_have_count(0)
    page.locator('#follow .who').first.click()
    expect(page.locator('.pd .pf')).to_be_visible()
    page.keyboard.press('Escape')
    go(page,'hr-efficiency')
    rows = download(page,'#export')
    assert len(rows) == 9 and '投入产出比' in rows[0]
    page.locator('#tbl tr[data-pos="客户经理"] td').first.click()
    expect(page.locator('#breakdown table tr a')).to_have_count(5)
    expect(page.locator('main .ev, main a[href^="hr-data"]')).to_have_count(0)
    expect(page.locator('.eff-tabs a[href*="mode=hr"]')).to_be_visible()
    page.locator('.nav-menu a[href="sources.html"]').click()
    page.locator('.in-tabs a[href="#hr"]').click()
    expect(page.locator('#hr .domain-total')).to_be_visible()
    expect(page.locator('#hr a[href*="mode=hr"], #hr a[href^="hr-efficiency"]')).to_have_count(0)
    page.locator('.in-tabs a[href="hr-data.html"]').click()
    opened(page)
    expect(page.locator('main a[href^="hr-efficiency"]')).to_have_count(0)
    page.locator('[data-tab="output"]').click()
    page.locator('#aggregate-mode').click()
    cell = page.locator('#grid .ev[data-position="客户经理"]')
    cell.click()
    expect(page.locator('.ev-hint')).to_contain_text('5 条')
    page.locator('#ev-v').fill('12,3')
    page.locator('.ev-pop [data-a=save]').click()
    expect(page.locator('.ev-err')).to_contain_text('请输入')
    page.locator('#ev-v').fill('8000.112233')
    page.locator('.ev-pop [data-a=save]').click()
    expect(cell).to_have_attribute('data-value','8000.112233')
    page.reload()
    opened(page)
    page.locator('#aggregate-mode').click()
    expect(cell).to_have_attribute('data-src','manual')
    select(page, '#aggregate-lines', '网络业务部')
    expect(page.locator('#grid .ev[data-lines="网络业务部"]').first).to_be_visible()
    print('Read-only analysis, intake navigation and cross-team allocation passed.', flush=True)


def people(page):
    go(page, 'hr-people', '?emp=H0001')
    expect(page.locator('#pf-title')).to_have_text('杜娜')
    expect(page.locator('.dims .dim')).to_have_count(6)
    page.locator('[data-dim=customer].dim').click()
    expect(page.locator('.dims .on .f')).to_be_visible()
    for tab in ('career','culture','source','partner','trend','goal'):
        page.locator('.pf-tabs [data-tab=' + tab + ']').click()
        expect(page.locator('.pf-panel')).to_be_visible()
        if tab == 'source':
            expect(page.locator('.pf-panel')).to_contain_text('虚构人员')
        if tab == 'partner':
            expect(page.locator('.pf-panel a[href^="pt-"]').first).to_be_visible()
        if tab == 'trend':
            expect(page.locator('.pf-panel canvas').first).to_be_visible()
    page.locator('#q').fill('H0001')
    expect(page.locator('#count')).to_have_text('1 人')
    assert page.evaluate("!JSON.stringify(XF.agent.context()).includes('H0001')")
    exported = download(page,'#export')
    assert len(exported) == 2 and exported[1][0] == 'H0001'
    go(page,'hr-people','?emp=H0013&tab=team')
    page.locator('.pf-tabs [data-tab=team]').click()
    page.locator('.pf-panel .succ [data-emp=H0001]').first.click()
    expect(page.locator('.pd #pd-title')).to_have_text('杜娜')
    page.keyboard.press('Escape')
    expect(page.locator('.pd')).to_be_hidden()
    print('Profile, partner links, named backup, search and export passed.', flush=True)


def modules(page, sparse=False):
    go(page,'hr')
    keys = page.evaluate('HR.modules.order')
    assert len(keys) == 12
    expect(page.locator('#board article .chart')).to_have_count(11)
    page.locator('#board .card-head .expand').first.click()
    opened(page)
    for key in keys:
        go(page, 'hr-module', '?id=' + key)
        assert parse_qs(urlsplit(page.url).query)['id'] == [key]
        expect(page.locator('#tbl th').first).to_be_visible()
        expect(page.locator('#c-main canvas').first).to_be_attached()
        if not sparse:
            page.locator('#tbl th').first.click()
            rows = download(page,'#export')
            assert len(rows) > 1, (key,rows)
    if not sparse:
        go(page,'hr-module','?id=dept_headcount')
        # Click an actual stacked bar rather than testing the route helper in isolation.
        page.wait_for_function('''() => {
            const chart=echarts.getInstanceByDom(document.querySelector("#c-main"));
            return chart && chart.getZr().animation.isFinished() && chart.getModel().getSeriesByIndex(0)?.getData().getItemLayout(0)?.width > 0;
        }''')
        point = page.locator('#c-main').evaluate('''el => {
            const rect = echarts.getInstanceByDom(el).getModel().getSeriesByIndex(0).getData().getItemLayout(0);
            return {x:rect.x + rect.width/2,y:rect.y + rect.height/2};
        }''')
        page.locator('#c-main').click(position=point)
        page.wait_for_url('**/hr-review.html?*')
        opened(page)
        assert {'dept','emp_type'} <= set(parse_qs(urlsplit(page.url).query))
        go(page,'hr-module','?id=dept_headcount')
        select(page,'[data-f=dept]','生态合作部')
        expect(page.locator('#scope-text')).to_contain_text('生态合作部')
        expect(page.locator('#chart-title')).to_have_text('各岗位在岗人数')
        assert page.locator('#tbl tbody tr').count() > 1
        page.locator('#to-review').click()
        opened(page)
        assert parse_qs(urlsplit(page.url).query)['dept'] == ['生态合作部']
    print('Twelve structure detail pages passed, sparse=' + str(sparse), flush=True)


def department_detail(page):
    query = '?id=dept_headcount&dept=运营商业务部'
    go(page, 'hr-module', query)
    expect(page.locator('#chart-title')).to_have_text('各岗位在岗人数')
    expect(page.locator('#stats .s-value')).to_have_text(['96 人', '84 人', '12 人'])
    chart_layout(page,'#c-main')
    graph = page.locator('#c-main')
    values = graph.evaluate("""el => {
      const option=echarts.getInstanceByDom(el).getOption();
      return option.yAxis[0].data.map((label,i)=>[label, ...option.series.map(s=>s.data[i])]);
    }""")
    exported = download(page,'#export')
    assert exported[0] == ['部门', '岗位', '正式', '合作', '合计', '占比']
    assert len(values) == len(exported)-1 == 7
    assert [sum(r[i] for r in values) for i in (1,2)] == [84,12]
    for (name,formal,partner), row in zip(values,exported[1:]):
        assert row[:5] == ['运营商业务部', name, str(formal),str(partner),str(formal+partner)]
        assert abs(float(row[5]) - (formal+partner)/96) < 1e-8
    point = graph.evaluate("""el=>{
      const data=echarts.getInstanceByDom(el).getModel().getSeriesByIndex(1).getData();
      const index=data.indexOfName('交付经理'), rect=data.getItemLayout(index);
      return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
    }""")
    graph.click(position=point)
    page.wait_for_url('**/hr-roster.html?*')
    opened(page)
    params = parse_qs(urlsplit(page.url).query)
    assert [params[k] for k in ('dept','position','emp_type')] == [['运营商业务部'],['交付经理'],['合作']]
    expect(page.locator('#tbl-count')).to_have_text('4 人')
    go(page, 'hr-module', query)
    page.locator('#tbl tr a').filter(has_text='客户经理').first.click()
    opened(page)
    expect(page.locator('#tbl-count')).to_have_text('24 人')
    page.locator('#tbl .who').first.click()
    expect(page.locator('.pd #pd-title')).to_be_visible()
    page.keyboard.press('Escape')
    go(page, 'hr-module', query + '&position=客户经理')
    expect(page.locator('#chart-title')).to_contain_text('各团队人数')
    teams = download(page, '#export')
    assert teams[0][:3] == ['部门','岗位','团队'] and sum(int(r[5]) for r in teams[1:]) == 24
    go(page, 'hr-module', query + '&position=客户经理&min_dept=运营商业务部一组')
    expect(page.locator('#scope-text')).to_contain_text('在岗 12 人')
    expect(page.locator('#chart-title')).to_have_text('客户经理 · 人员构成')
    assert graph.evaluate('el=>echarts.getInstanceByDom(el).getOption().series[0].type') == 'pie'
    go(page, 'hr-module', query + '&emp_type=合作')
    expect(page.locator('#scope-text')).to_contain_text('在岗 12 人')
    assert sum(int(r[2]) for r in download(page, '#export')[1:]) == 12
    go(page, 'hr-module', query + '&dept=金融业务部')
    expect(page.locator('#chart-title')).to_have_text('部门人数')
    expect(page.locator('#tbl-count')).to_have_text('2 行')
    print('Department staffing, employee-type drill, one role, one team and CSV totals passed.', flush=True)


def review(page):
    go(page,'hr-review')
    expect(page.locator('.nb-cell')).to_have_count(9)
    page.locator('#note-btn').click()
    expect(page.locator('#note')).to_contain_text('潜力')
    page.locator('#note-btn').click()
    page.locator('.nb-cell[data-box="22"]').click()
    expected = page.locator('.nb-cell[data-box="22"] .nb-people').get_attribute('data-total')
    expect(page.locator('#list-count')).to_contain_text(expected+' 人')
    page.locator('#list .who').first.click()
    expect(page.locator('.pd .pf')).to_be_visible()
    page.keyboard.press('Escape')
    page.locator('#list-more').click()
    opened(page)
    assert page.locator('#box-sel').input_value() == 'box:22'
    rows = download(page,'#export')
    assert len(rows) == int(expected)+1
    page.locator('#box-sel').select_option('tier:none')
    expect(page.locator('#tbl-count')).to_have_text('12 人')
    page.locator('#box-sel').select_option('tier:rated')
    expect(page.locator('#tbl-count')).to_have_text('382 人')
    page.locator('#box-sel').select_option('')
    page.locator('#q').fill('H0001')
    expect(page.locator('#tbl-count')).to_have_text('1 人')
    assert page.evaluate("!JSON.stringify(XF.agent.context()).includes('H0001')")
    page.locator('#tbl .who').first.click()
    expect(page.locator('.pd #pd-title')).to_have_text('杜娜')
    page.keyboard.press('Escape')
    print('Nine-box, roster links, drawer and filtered exports passed.', flush=True)


def maintenance(page):
    go(page,'hr-data')
    page.locator('#grid-filter [data-view=absent]').click()
    expect(page.locator('#grid .empty')).to_be_visible()
    page.locator('#grid-filter [data-view=all]').click()
    for scope in ('line','expect','output','person'):
        page.locator('#tabs [data-tab=' + scope + ']').click()
        expect(page.locator('#grid tbody tr input').first).to_be_visible()
        assert len(download(page,'#tpl')) > 1
    page.locator('#grid-q').fill('H0001')
    cell = page.locator('#grid input[data-key=H0001][data-field=target]')
    initial = cell.input_value()
    cell.fill('545.25')
    page.locator('#save').click()
    expect(page.locator('#grid input[data-key=H0001][data-field=target].src-manual')).to_be_visible()
    text = page.locator('#imp-text')
    text.fill('工号,年度目标（万元）\n这个人不存在,1234')
    page.locator('#preview').click()
    expect(page.locator('#imp-result .st-err')).to_have_count(1)
    expect(page.locator('#commit')).to_have_count(0)
    text.fill('工号,年度目标（万元）\nH0001,765')
    page.locator('#preview').click()
    expect(page.locator('#commit')).to_be_visible()
    text.fill('工号,年度目标（万元）\nH0001,999.123456')
    expect(page.locator('#commit')).to_have_count(0)
    page.locator('#preview').click()
    page.locator('#commit').click()
    expect(cell).to_have_value('999.123456')
    page.locator('#undo-batch').click()
    expect(cell).to_have_value('545.25')
    cell.fill('')
    page.locator('#save').click()
    expect(cell).to_have_value(initial)
    page.locator('#tabs [data-tab=history]').click()
    expect(page.locator('#grid')).to_contain_text('撤销')
    page.locator('#grid-q').fill('H0001')
    expect(page.locator('#grid')).to_contain_text('表格导入')
    page.locator('#grid [data-undo]').first.click()
    expect(page.locator('#grid')).to_contain_text('撤销第')
    print('Maintenance tabs, preview validation, save, reset, batch and single undo passed.', flush=True)


def sparse_import(page):
    api = page.request
    before = api.get('/api/ops/sources?domain=hr').json()
    blank = api.get('/api/ops/template.xlsx?domain=hr')
    assert blank.ok and blank.body()[:2] == b'PK'
    raw = ('工号,员工姓名,组织,岗位,基准日\nH0001,同工号测试,华北,顾问,2026-06-30\n'
           'N02,第二位,华北,经理,2026-06-30\n')
    f = dict(name='组织.csv',base64=base64.b64encode(raw.encode()).decode())
    preview = api.post('/api/ops/preview?domain=hr',data=dict(files=[f],name='仅人员快照')).json()
    assert preview['ok'] and preview['count'] == 2, preview
    response = api.post('/api/ops/commit?domain=hr',data={k:preview[k] for k in ('token','base')})
    assert response.ok, response.text()
    for stem in PAGES:
        go(page,stem)
        expect(page.locator('.hr-source')).to_contain_text('在岗快照')
        if stem == 'hr-people':
            expect(page.locator('.pf-tabs [data-tab=partner]')).to_have_count(0)
            expect(page.locator('.dims .na')).to_have_count(6)
            page.locator('.pf-tabs [data-tab=trend]').click()
            expect(page.locator('.pf-panel')).to_contain_text('暂无月度记录')
            expect(page.locator('.radar-box .me, .radar-box polygon.peer')).to_have_count(0)
        if stem == 'hr-review':
            expect(page.locator('.nb-empty')).to_contain_text('没有已确认的潜力分')
        if stem in ('hr-plan','hr-efficiency'):
            expect(page.locator('.hr-incomplete').first).to_be_visible()
        if stem == 'hr-roster':
            expect(page.locator('#tbl-count')).to_have_text('2 人')
    modules(page, sparse=True)
    summary = api.get('/api/hr/summary').json()
    assert [q['id'] for q in summary['items'] if q['available']] == ['hr_headcount']
    response = api.post('/api/ops/restore?domain=hr', data=dict(base=response.json()['base'],
                        revision=before['current']['revision']))
    assert response.ok, response.text()
    go(page,'hr-cockpit')
    expect(page.locator('#kpis [data-kpi=headcount] .k-num')).to_contain_text('443')
    print('Unified import, sparse state, source separation and restore passed.', flush=True)


def questions(page):
    go(page,'hr-cockpit')
    page.locator('#hr-questions').click()
    page.wait_for_url('**/insights.html?mode=hr**')
    expect(page.locator('main')).to_contain_text('哪个岗位的人效达成率最低')
    go(page,'hr-people','?emp=H0001')
    page.locator('#nav-agent').click()
    field = page.locator('.chat-input textarea')
    field.fill('正式员工和合作人员各有多少？')
    with page.expect_response(lambda r: '/api/chat' in r.url) as got:
        field.press('Enter')
    response = got.value
    assert response.ok and 'H0001' not in response.request.post_data
    assert response.json()['ops_context']['id'] == 'hr_headcount'
    expect(page.locator('.chat-msg.assistant .bubble').last).to_contain_text('正式 394 人，合作 49 人')
    expect(page.locator('.chat-list a[href*="id=hr_headcount"]').first).to_be_visible()
    print('HR questions, counts, sources and omission of the selected employee ID passed.', flush=True)


def small_drill(page):
    info = page.request.get('/api/hr/summary').json()
    assert len(info['items']) == 5
    for item in info['items']:
        key = item['id']
        point = item['chart']['points'][-1]
        page.goto('/insights.html?mode=hr&id=' + key)
        target = page.locator('#main-chart .plot-point').last
        expect(target).to_have_attribute('aria-label', point['label'] + ' ' + point['display'])
        target.tap()
        page.wait_for_url('**/hr*.html?*')
        opened(page)
        scope = page.locator('#scope-text')
        expect(scope).to_contain_text(point['label'])
        expect(scope).to_be_in_viewport(ratio=1)
        value = (f"{point['value']:.1f}%" if item['chart']['unit'] == '%' else point['display'])
        expect(scope).to_contain_text(value)
        layout(page)
        if key in ('hr_plan','hr_efficiency'):
            row = page.locator('#tbl tr.on')
            expect(row).to_contain_text(point['label'])
            scope.locator('button').tap()
            expect(row.locator('td').first).to_be_in_viewport()
        for table in page.locator('.table-wrap > table').all():
            assert table.evaluate("""t => {
              const cells = [...t.querySelectorAll('tbody td')];
              if (cells.some(c => c.offsetHeight > 64)) return false;
              const holder = t.parentElement;
              if (holder.scrollWidth <= holder.clientWidth || !cells.length) return true;
              holder.scrollLeft = holder.scrollWidth;
              return Math.abs(cells[0].getBoundingClientRect().left - holder.getBoundingClientRect().left) < 3;
            }"""), (key,table.get_attribute('id'))
    go(page,'hr-efficiency','?pos=回款专员')
    expect(page.locator('#scope-text')).to_contain_text('回款专员 · 在岗 59 人')
    expect(page.locator('#scope-text')).to_be_in_viewport(ratio=1)


def chart_layout(page, selector):
    page.wait_for_function("""id => {
      const c=echarts.getInstanceByDom(document.querySelector(id));
      return c && c.getZr().animation.isFinished();
    }""", arg=selector)
    overlap = page.locator(selector).evaluate("""el => {
      const list=echarts.getInstanceByDom(el).getZr().storage.getDisplayList();
      const labels=list.filter(t=>t.type==='tspan' && t.style.text?.trim() && t.style.opacity!==0 &&
                  !t.invisible && !t.ignore && !t.__clipPaths?.length).map(t=>{
        const r=t.getBoundingRect().clone();
        r.applyTransform(t.getComputedTransform());
        return {text:t.style.text, x:r.x,y:r.y,w:r.width,h:r.height};
      });
      for(const [i,a] of labels.entries()) for (const b of labels.slice(i+1)) {
        const x=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x);
        const y=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);
        if (x>3 && y>3) return [a.text,b.text,Math.round(x),Math.round(y)];
      }
      return null;
    }""")
    assert not overlap, (page.url, selector, overlap)


def run():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('XBOSS_BROWSER') or None)
        for size, theme in [((1440,915),'light'), ((1366,768),'dark'), ((1280,720),'light'), ((1024,768),'light'),
                            ((390,844),'light'), ((375,812),'light'), ((320,740),'dark')]:
            w,h = size
            page = browser.new_page(base_url=url,viewport=dict(width=w,height=h),
                                    color_scheme=theme,is_mobile=w<500,has_touch=w<500)
            page.set_default_timeout(6000)
            faults = []
            full_layout(page)
            page.on('pageerror',lambda e: faults.append(str(e)))
            page.on('response',lambda r: faults.append(f'{r.status} {r.url}') if r.status >= 400 else None)
            page.on('console', lambda m: faults.append(m.text) if m.type=='error' else None)
            page.on('dialog', lambda d: d.accept())
            page.add_init_script("document.addEventListener('xf:ready', () => { window.hrReady = true; });")
            if w == 1440:
                for action in (desktop_routes,overview,plan_and_productivity,people,modules,department_detail,review,maintenance,sparse_import,questions):
                    action(page)
                    assert not faults, (action.__name__, faults)
            else:
                for stem in PAGES:
                    go(page, stem)
                    layout(page)
                    expect(page.locator('#nav-agent')).to_be_visible()
                    if w in (1280,1366):
                        if stem in ('hr-efficiency','hr-plan'):
                            assert page.locator('#tbl').evaluate('t=>t.offsetWidth<=t.parentElement.clientWidth+1')
                            chart_layout(page,'#c-quad' if stem=='hr-plan' else '#c-scatter')
                        if stem == 'hr-cockpit':
                            expect(page.locator('#loop .go').first).to_be_in_viewport(ratio=1)
                    assert not faults, (stem,faults)
                if w in (1280,1366,375,320):
                    go(page,'hr-module','?id=kpi_overview')
                    chart_layout(page,'#c-main')
                    assert page.locator('#stats').evaluate('el=>el.scrollHeight<=el.clientHeight+2')
                if w in (1280,1366,375,320):
                    go(page,'hr-module','?id=dept_headcount&dept=运营商业务部')
                    layout(page)
                    chart_layout(page,'#c-main')
                    expect(page.locator('#tbl-count')).to_have_text('7 行')
                    if w > 1000:
                        expect(page.locator('#tbl tbody tr').last).to_be_in_viewport(ratio=1)
                if w in (320,375):
                    small_drill(page)
                assert not faults, (w,faults)
                print(f'{w}x{h} {theme} passed.', flush=True)
            page.close()
        browser.close()


if __name__ == '__main__':
    run()
