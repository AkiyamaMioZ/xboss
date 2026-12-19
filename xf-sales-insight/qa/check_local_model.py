"""Opt in explicitly to a real loopback model. The database, input and browser profile are disposable."""
import os
import re
from time import monotonic
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


def get(web, path, **args):
    response = web.get('/api/ops/' + path, params={'uid': 'local-model', **args}, timeout=65000)
    assert response.ok, response.text()
    return response.json()


def post(web, path, **args):
    response = web.post('/api/ops/' + path, data={'uid': 'local-model', **args}, timeout=65000)
    assert response.ok, response.text()
    return response.json()


def inputs(web, model):
    metadata = get(web, 'current')
    titles = ['财务归属年月', '责任战区', '软件项目唯一编号', '交付任务简称', '终端甲方', '执行里程碑',
              '合同总价（万元）', '工期完成百分比', '拟完工时间', '最近推进时间', '当前障碍', '票据总数']
    suggestion = post(web, 'suggest', name='软件分项跟踪', table='projects', headers=titles)
    assert model == suggestion['provider'], suggestion
    mapping = suggestion['fields']
    assert mapping.get('code') == titles[2] and mapping.get('office') == titles[1], mapping
    assert set(mapping.values()).issubset(titles) and titles[-1] not in mapping.values()
    assert get(web, 'current') == metadata
    print('PASS 本机列名识别 · 建议', len(mapping), '项 · 未写入业务表')
    initial = get(web, 'meetings')['meetings']
    text = ('经营复盘，2026年12月1日。\n'
            '请核对代表处预算执行和费用超支，差旅费占比有变化吗？\n'
            '本月关注固定码项目进展和项目延期，排查逾期应收款。\n'
            '继续跟进订货、收入和回款的 KPI 达成情况。\n'
            '会务安排：周五发送片头动画并联系会场。')
    note = post(web, 'meeting/preview', text=text, title='隔离验收会议')
    assert model in note['provider'] and len(note['items']) >= 2, note['message']
    assert all('会务' not in item['quote'] and '片头' not in item['quote'] for item in note['items'])
    assert get(web, 'meetings')['meetings'] == initial
    item = note['items'][0]
    record = post(web, 'meeting/save', token=note['token'], selected=[item['id']])['meeting']
    assert len(record['items']) == 1
    feed = get(web, 'feed')
    question = next(q for q in feed['questions'] if q['id'] == item['question_id'])
    assert question['note']['id'] == record['id'] and feed['current']['revision'] == metadata['revision']
    post(web, 'meeting/remove', id=record['id'])
    assert get(web, 'meetings')['meetings'] == initial
    print('PASS 纪要 ·', note['message'], '仅勾选的一条进入本机推荐，移除后还原')
    oral = post(web, 'query', text='我们把钱投进去收益怎么样')
    assert model in oral.get('provider', '') and oral['id'] in ('roi_revenue', 'roi_margin'), oral
    assert oral['headline'] and oral['revision'] == metadata['revision']
    print('PASS 口语提问 · 模型在问题库匹配', oral['id'], '· 台账返回事实')


def home(page, model):
    page.goto('/?scene=road')
    loc = page.locator
    expect(loc('#route-items .notice-card')).to_have_count(2, timeout=12000)
    # A live timer, with neither virtual time nor manual card clicks.
    page.mouse.move(682, 345)
    page.evaluate("LP.ideas.setPace('demo'); LP.dispatch.paceChanged()")
    snapshot = '() => [document.querySelector("#route-items a").dataset.open, document.querySelector(".connection-card").href]'
    before = page.evaluate(snapshot)
    t = monotonic()
    page.wait_for_function('(first) => (' + snapshot + ')().every((v, i) => first[i] !== v)', arg=before, timeout=22000)
    elapsed = monotonic() - t
    loc('#stream-pause').click()
    expect(loc('#nav-updated')).to_have_attribute('data-status', 'ready', timeout=65000)
    expect(loc('#nav-updated')).to_contain_text(model.split('-')[0])
    uid = page.evaluate('XF.uid()')
    brief = get(page.request, 'brief', uid=uid)
    assert brief['state'] == 'ready' and brief['provider'] == model
    assert brief['questions'] or brief.get('pair') or brief.get('discovery')
    assert all(t.endswith(('?', '？')) for t in brief['questions'].values())
    if brief.get('discovery'):
        picked = brief['discovery']
        page.mouse.move(661, 400)
        for _ in range(6):
            if '延伸提问' in loc('.connection-heading').inner_text():
                break
            loc('#connection-next').click()
        expect(loc('.connection-heading')).to_contain_text('延伸提问')
        link = loc('.connection-card').get_attribute('href')
        reader = page.context.new_page()
        reader.goto(link)
        expect(reader.locator('.pair-panel')).to_contain_text('延伸提问')
        for fact in picked['facts']:
            expect(reader.locator('.pair-panel')).to_contain_text(fact['headline'])
        reader.locator('.compare-tiles a:not(.current)').click()
        expect(reader.locator('.pair-panel')).to_contain_text('延伸提问')
        reader.close()
        print('PASS 延伸提问 · 模型选择', picked['key'], '同一代表处互查两张图，金额逐项一致')
    print(f"PASS 首页 · 两栏真实定时轮换 {elapsed:.1f}s · {len(brief['questions'])} 条本机拟题 · 联看选题 {bool(brief.get('pair'))}")


def chat(page):
    loc = page.locator
    loc('#nav-agent').click()

    def send(text):
        box = loc('.chat-input textarea')
        box.fill(text)
        with page.expect_response('**/api/chat') as response:
            box.press('Enter')
        data = response.value.json()
        assert response.value.ok and data.get('ops_context'), data
        return data

    answer = send('AI-024这个项目怎么样')
    assert answer['ops_context']['period'] == '202611' and '逾期余额' in answer['reply']
    prior = send('上月呢')
    assert prior['ops_context']['key'] == 'AI-024' and prior['ops_context']['period'] == '202610', prior
    expect(loc('.chat-msg.assistant').last).to_contain_text('82%')
    link = loc('.chat-sources .src-link').last
    assert parse_qs(urlsplit(link.get_attribute('href')).query)['period'] == ['202610']
    link.click()
    expect(loc('#dialog-title')).to_have_text('AI-024')
    expect(loc('#op-period')).to_have_value('202610')
    expect(loc('.entity-month').first).to_contain_text('82%')
    print('PASS 助手 · 项目档案、上月追问和同一编号历史链接')


def explanation(page, model):
    loc = page.locator
    page.goto('/insights.html?id=ar_projects')
    expect(loc('.article-head h2')).to_contain_text('AI-024')
    expect(loc('#main-chart svg')).to_be_visible()
    first = loc('.analysis-path').first
    expect(first).to_be_visible(timeout=75000)
    hypothesis = first.locator('h4').inner_text()
    assert hypothesis.startswith('是否') and hypothesis.endswith(('？', '?'))
    expect(loc('#op-interpret .provider')).to_contain_text(model.split('-')[0])
    loc('#op-quick').click()
    expect(first).to_be_in_viewport()
    loc('#op-report').click()
    with page.expect_download() as download:
        loc('[data-format=html]').click()
    html = download.value.path().read_text(encoding='utf-8-sig')
    public = re.sub(r'\bAI-\d+(?:-\d+)*', '该项目', hypothesis, flags=re.I)
    public = re.sub(r'\bAR-\d+(?:-\d+)*', '该单据', public, flags=re.I)
    assert 'AI-024' not in html and '42.91' in html and public in html
    assert '隔离验收会议' not in html and '<script' not in html.lower()
    print('PASS 本机解读 ·', loc('.analysis-path').count(), '个待验证方向、核查步骤、HTML 会议简报')
    loc('#nav-agent').click()
    box = loc('.chat-input textarea')
    box.fill('为什么？下一步怎么查')
    with page.expect_response('**/api/chat') as reply:
        box.press('Enter')
    assert reply.value.json()['analysis']
    expect(loc('.chat-analysis')).to_contain_text(hypothesis, timeout=12000)
    expect(loc('.chat-analysis')).to_contain_text('待验证')
    expect(loc('.chat-msg.assistant .src-link').last).to_have_attribute('href', re.compile('view=analysis'))
    page.keyboard.press('Escape')
    draft = first.locator('p').inner_text()
    first.locator('[data-do=investigate]').click()
    note = loc('.task-dialog textarea')
    assert draft in note.input_value() and hypothesis in note.input_value()
    uid = page.evaluate('XF.uid()')
    assert get(page.request, 'feed', uid=uid)['tasks'] == []
    loc('.task-dialog button[type=submit]').click()
    expect(loc('.task-dialog')).not_to_be_visible()
    tasks = get(page.request, 'feed', uid=uid)['tasks']
    assert len(tasks) == 1 and draft in tasks[0]['note'] and tasks[0]['id'] == 'ar_projects'
    print('PASS 追问原因 · 助手读取同一条核查假设，转为跟进，确认前不保存')


def main():
    with demo_server(live_model=True) as url, sync_playwright() as playwright:
        web = playwright.request.new_context(base_url=url)
        status = get(web, 'model')
        assert status['online'], '请先启动本机兼容服务，或检查 XBOSS_MODEL 和 XBOSS_MODEL_PORT'
        print('本机推理', status['id'])
        inputs(web, status['id'])
        browser = playwright.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            context = browser.new_context(viewport={'width': 1366, 'height': 820}, base_url=url, locale='zh-CN')
            page = context.new_page()
            page.set_default_timeout(20000)
            errors = []
            page.on('pageerror', lambda exc: errors.append(str(exc)))
            home(page, status['id'])
            chat(page)
            page.evaluate("sessionStorage.removeItem('xf-chat')")
            explanation(page, status['id'])
            assert not errors, errors
        finally:
            browser.close()
            web.dispose()


if __name__ == '__main__':
    main()
