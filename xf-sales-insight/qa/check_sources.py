"""Check period gaps, bookmark migration and source changes in a browser."""
import csv
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


def publish(path, label, amount, *, gap=False):
    """Replace a same-size export with preserved modification time."""
    rows = [('202501', '100'), ('202502', '100'), ('202602', amount)]
    if not gap:
        rows.insert(2, ('202601', '100'))
    tmp = path.with_suffix('.new')
    with tmp.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f)
        writer.writerow('会计期 合同号 代表处 经营单元LV1 经营单元LV2 产品段 产品名称 子行业 细分子行业 最终客户编码 最终客户名称 销售项目名称 报表项名称二级 报告金额CNY'.split())
        for i, (period, value) in enumerate(rows):
            writer.writerow([period, f'CN-{i}', label+'代表处', '一部', '二部', '计算', label+'产品',
                             '金融', '银行', '0001', label+'客户', label+'项目', '设备收入', value])
    if path.exists():
        stamp = path.stat().st_mtime_ns
        os.utime(tmp, ns=(stamp, stamp))
    tmp.replace(path)


def run(page, path):
    loc = page.locator
    page.add_init_script("""if(!localStorage.getItem('xf-launchpad'))
        localStorage.setItem('xf-launchpad',JSON.stringify({pace:'quiet',scene:'road'}));""")
    page.goto('/')
    ytd = loc('[data-period=ytd]')
    month = loc('[data-period=month]')
    expect(ytd).to_be_disabled()
    expect(ytd).to_contain_text('数据缺期')
    expect(ytd).to_contain_text('缺少 1 月')
    expect(month).to_contain_text('100.00')
    expect(month).to_be_enabled()
    page.evaluate('LP.ideas.now()')
    page.wait_for_function('LP.ideas.count===1')
    page.evaluate('LP.ideas.showTab("today")')
    loc('.idea-head').click()
    loc('.idea [data-a=keep]').click()
    expect(loc('.idea [data-a=keep]')).to_have_attribute('aria-pressed', 'true')
    first = page.evaluate('LP.summary.revision')
    # Simulate pre-v4.0 browser storage with an embedded financial snapshot.
    page.evaluate("""()=>{
        localStorage.setItem('xf-launchpad', JSON.stringify(LP.state));
        localStorage.removeItem('xf-launchpad:ideas:'+LP.summary.revision);
    }""")
    page.reload()
    page.wait_for_function('LP.ideas.count===1 && LP.state.kept.length===1')
    page.evaluate('LP.ideas.showTab("kept")')
    expect(loc('.idea-head')).to_contain_text('甲')
    stored = page.evaluate("""()=>Object.entries(localStorage).filter(([k])=>k.startsWith('xf-launchpad'))""")
    assert all('甲' not in v and '100.00' not in v and '"idea":' not in v for _, v in stored)
    print('PASS missing month and legacy bookmark migration without persisted business snapshots')

    publish(path,'乙','480',gap=True)
    page.reload()
    expect(month).to_contain_text('480.00')
    assert first != page.evaluate('LP.summary.revision')
    page.evaluate('LP.ideas.showTab("kept")')
    expect(loc('.rail-list')).to_contain_text('还没有收藏')
    assert page.evaluate('LP.ideas.count===0 && !Object.keys(LP.state.shown).length')
    loc('.rail-foot .now').click()
    expect(loc('.idea-head')).to_contain_text('乙')
    loc('.idea-head').click()
    loc('.idea [data-a=keep]').click()
    expect(loc('.idea [data-a=keep]')).to_have_attribute('aria-pressed', 'true')
    publish(path,'丙','900')
    page.evaluate('LP.ideas.reload()')
    expect(month).to_contain_text('900.00')
    expect(ytd).to_be_enabled()
    expect(ytd).to_contain_text('1000.00')
    assert page.evaluate('!LP.ideas.count && !LP.state.kept.length')
    expect(loc('.rail-list')).not_to_contain_text('乙')
    loc('.rail-close').click()
    with page.expect_response('**/api/drill') as response:
        ytd.click()
    body = response.value.json()
    assert body['revision']==page.evaluate('LP.summary.revision')
    assert response.value.request.post_data_json['subject']['revision']==body['revision']
    assert body['kpis'][0]['value']==1000
    print('PASS same-mtime replacement, live refresh, isolated favorites and full-year drill')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp:
        path = Path(tmp)/'fixture.csv'
        publish(path,'甲','100',gap=True)
        with demo_server(fixture=path) as url, sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
            try:
                page=browser.new_page(base_url=url,viewport=dict(width=1440,height=900),reduced_motion='reduce')
                page.set_default_timeout(7000)
                errors=[]
                page.on('pageerror',lambda err:errors.append(str(err)))
                run(page,path)
                assert not errors,errors
            finally:
                browser.close()
