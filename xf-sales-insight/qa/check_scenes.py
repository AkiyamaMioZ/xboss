"""v4.0 launchpad smoke test. Uses an isolated server and fresh browser profiles.

    XBOSS_BROWSER=/usr/bin/google-chrome python qa/check_scenes.py

Optional XBOSS_SHOTS=/tmp/xboss-shots writes screenshots of the demo data only.
"""
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from harness import demo_server


SCENES = ('moon', 'road', 'lantern', 'space', 'forest', 'lake')
SHOTS = os.getenv('XBOSS_SHOTS')


def shot(page, filename):
    if SHOTS:
        page.mouse.move(1, 1)
        page.screenshot(path=Path(SHOTS) / f'{filename}.png', animations='disabled')


def wait_scene(page, key):
    page.wait_for_function("""k => {
      const s=window.LP?.stage, art=document.querySelector('#skyline');
      return s?.scene?.id===k && !s.fadeDir && art.naturalWidth>0 &&
             art.getAttribute('src')===s.scene.art.src && document.body.dataset.scene===k;
    }""", arg=key)
    assert page.evaluate('''() => {
        const f=LP.stage.frame, a=document.querySelector('#skyline').getBoundingClientRect();
        return Math.abs(f.w-a.width)<1 && Math.abs(f.h-a.height)<1 &&
            Math.abs(f.x-a.left)<1 && Math.abs(f.y-a.top)<1 && a.left<1 && a.right>=innerWidth-1;
    }'''), key


def check_layout(page, w, h):
    page.set_viewport_size(dict(width=w, height=h))
    page.wait_for_function('width => LP.stage.W === width && LP.stage.H === innerHeight', arg=w)
    # The browser may resize before the main document has reflected its new media queries.
    page.wait_for_function('document.fonts.status === "loaded"')
    dimensions = page.evaluate('''() => {
        const r=s=>document.querySelector(s).getBoundingClientRect();
        const ask=r('.askbar'), hud=r('.lp-hud'), rail=r('#lp-rail-tab');
        return {
          overflow:document.documentElement.scrollWidth-innerWidth,
          bottomGap:hud.top-Math.min(r('.welcome').bottom,ask.bottom),
          bottomRow:rail.left-hud.right, nav:r('.nav-right').left-r('.nav-menu').right,
          queryWidth:r('#topic').width
        };
    }''')
    assert dimensions['overflow'] <= 1 and dimensions['bottomGap'] >= 0, (w,h,dimensions)
    assert dimensions['bottomRow'] >= 0 and dimensions['nav'] >= 0, (w,h,dimensions)
    assert dimensions['queryWidth'] >= 140, (w,h,dimensions)


def controls(page):
    loc = page.locator
    page.goto('/?scene=lantern')
    expect(loc('.suggestion')).to_have_count(3)
    wait_scene(page,'lantern')
    loc('#hud-scene').click()
    loc('[data-p=quiet]').click()
    expect(loc('#hud-scenes img')).to_have_count(6)
    page.wait_for_function('''[...document.querySelectorAll('#hud-scenes img')].every(i=>i.naturalWidth>0)''')
    shot(page,'picker')
    loc('[data-s=lantern]').focus()
    page.keyboard.press('End')
    expect(loc('[data-s=auto]')).to_be_focused()
    page.keyboard.press('Home')
    page.keyboard.press('Enter')
    wait_scene(page,'moon')
    assert 'scene=' not in page.url
    page.keyboard.press('Escape')
    expect(loc('#hud-scene')).to_be_focused()
    page.keyboard.press(']')
    wait_scene(page,'road')
    page.reload()
    wait_scene(page,'road')
    loc('#previous-scene').click()
    wait_scene(page,'moon')
    loc('#ambience').click()
    expect(loc('#ambience')).to_have_attribute('aria-pressed','true')
    # Deliver to the current tab even if the user just read the questions tab.
    loc('#lp-rail-tab').click()
    loc('[data-tab=ask]').click()
    loc('.rail-foot button.now').click()
    expect(loc('[data-tab=today]')).to_have_attribute('aria-selected','true')
    loc('#hud-scene').click()
    page.keyboard.press('Escape')
    expect(loc('#lp-rail-tab')).to_have_attribute('aria-expanded','true')
    page.keyboard.press('Escape')
    loc('#zen').click()
    page.keyboard.press('/')
    assert page.evaluate('''!document.activeElement.matches('textarea,input') &&
                            !LP.stage.scene.carriers.length && document.querySelector('.welcome').inert''')
    page.keyboard.press('ArrowRight')
    wait_scene(page,'road')
    # Last request wins, including a switch back to the still-visible scene.
    page.evaluate("""() => {for(const key of ['lake','space','forest','moon','road']) {
        if (LP.scenes[key]) LP.stage.setScene(LP.scenes[key]);
    }}""")
    page.wait_for_timeout(750)
    wait_scene(page,'road')
    assert page.evaluate('LP.ideas.count===0')
    loc('#hud-scene').click()
    page.keyboard.press('Escape')
    expect(loc('#zen')).to_have_attribute('aria-pressed','true')
    page.keyboard.press('Escape')
    expect(loc('#zen')).to_have_attribute('aria-pressed','false')
    loc('#ambience').click()
    expect(loc('#ambience')).to_have_attribute('aria-pressed','false')
    loc('#hud-scene').click()
    loc('#hud-motion').click()
    loc('[data-s=forest]').click()
    wait_scene(page,'forest')
    assert page.evaluate('LP.stage.reduceMotion')
    loc('#close-gallery').click()
    page.reload()
    wait_scene(page,'forest')
    assert page.evaluate('LP.stage.reduceMotion')
    loc('#hud-scene').click()
    loc('#hud-motion').click()
    loc('#close-gallery').click()
    print('PASS controls · keyboard, sound, reload, cancellation, rapid switching and focus')


def scenes(page, touch):
    loc=page.locator
    tap = (lambda s:loc(s).tap()) if touch else (lambda s:loc(s).click())
    for key in SCENES:
        if touch and key == 'moon':
            page.goto('/')
            expect(loc('.suggestion')).to_have_count(3)
            tap('#hud-scene')
            tap('[data-p=quiet]')
            tap('#close-gallery')
        tap('#hud-scene')
        tap('[data-s='+key+']')
        if not touch:
            tap('#close-gallery')
        wait_scene(page,key)
        page.wait_for_timeout(230)
        shot(page,key+('-mobile' if touch else ''))
        # Confirm unoccupied parts of the welcome layout reach the scene's canvas.
        x,y = page.evaluate("""() => {
          const s=LP.stage, f=s.frame;
          const points={moon:[.70,.715], forest:[.725,.47], road:[.7,.8],
                        lake:[.742,.728], lantern:[.69,.52], space:[.707,.31]};
          const [u,v]=points[s.scene.id];
          return [f.x+u*f.w,f.y+v*f.h];
        }""")
        assert page.evaluate('p=>document.elementFromPoint(...p)?.id',arg=[x,y])=='lp-stage', (key,x,y)
        if touch:
            page.touchscreen.tap(x,y)
            tap('#zen')
            assert page.evaluate('LP.stage.frame.h>=innerHeight-.01')
            tap('#zen')
        else:
            page.mouse.click(x,y)
            if key=='lake':
                assert page.evaluate('LP.stage.scene.pet>0')
        before=page.evaluate('LP.ideas.count')
        page.evaluate('LP.ideas.now()')
        page.wait_for_function('n=>LP.ideas.count===n+1',arg=before,timeout=8000)
        assert page.evaluate('LP.stage.fx.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))')
        if not touch and key=='forest':
            # A previously saved item must open from its carrier, even if the rail is on Ask.
            page.wait_for_function('document.querySelector("#lp-peek.show")')
            loc('#lp-peek').click()
            loc('.idea.open [data-a=keep]').click()
            loc('[data-tab=ask]').click()
            loc('.rail-close').click()
            page.wait_for_timeout(460)
            pt=page.evaluate('''() => {
              const c=LP.stage.scene.carriers.find(c=>c.revealed);return c && [c.x,c.y];
            }''')
            assert pt
            page.mouse.click(*pt)
            expect(loc('.idea.open')).to_have_count(1)
            loc('.rail-close').click()
        print('PASS', key, 'mobile / reduced' if touch else 'desktop / animated')


def keyboard(page):
    loc=page.locator
    page.set_viewport_size(dict(width=390,height=844))
    loc('#lp-rail-tab').press('Enter')
    expect(loc('.rail-close')).to_be_focused()
    page.keyboard.press('Shift+Tab')
    expect(loc('.rail-foot .now')).to_be_focused()
    page.keyboard.press('Tab')
    expect(loc('.rail-close')).to_be_focused()
    page.keyboard.press('Escape')
    expect(loc('#lp-rail-tab')).to_be_focused()
    loc('#prefs-toggle').press('Enter')
    expect(loc('#prefs button[aria-pressed=true]')).to_be_focused()
    page.keyboard.press('Escape')
    expect(loc('#prefs-toggle')).to_be_focused()
    for w,h in [(390,410),(390,360),(320,450),(768,424),(844,255)]:
        page.set_viewport_size(dict(width=390,height=844))
        loc('#topic').tap()
        page.set_viewport_size(dict(width=w,height=h))
        page.wait_for_function("""([w,h])=>{
            const box=s=>document.querySelector(s).getBoundingClientRect(), ask=box('.askbar');
            return innerWidth===w && innerHeight===h && document.activeElement.id==='topic' &&
                ask.bottom < box('.lp-hud').top && ask.top>box('.nav').bottom;
        }""",arg=[w,h])
        loc('#topic').blur()
    print('PASS keyboard · mobile focus order and five reduced viewports')


def auto_scene(browser, url):
    page=browser.new_page(base_url=url,timezone_id='Asia/Shanghai',reduced_motion='reduce')
    try:
        page.clock.set_fixed_time('2026-12-18T04:59:00+08:00')
        page.goto('/?scene=forest')
        page.locator('#hud-scene').click()
        auto=page.locator('[data-s=auto]')
        expect(auto).to_contain_text('湖边夜钓')
        auto.click()
        wait_scene(page,'lake')
        expect(page.locator('#hud-scene-hint')).to_contain_text('05:00')
        page.locator('#close-gallery').click()
        for hour,name in [(5,'forest'),(10,'space'),(16,'road'),(19,'moon'),(21,'lantern'),(23,'lake')]:
            page.clock.set_fixed_time(f'2026-12-18T{hour:02d}:00:00+08:00')
            page.evaluate('document.dispatchEvent(new Event("visibilitychange"))')
            wait_scene(page,name)
            assert page.evaluate('LP.state.scene==="auto"')
        page.goto('/?scene=space')
        wait_scene(page,'space')
        page.goto('/')
        wait_scene(page,'lake')
        print('PASS schedule · six time boundaries, wake from background and temporary links')
    finally:
        page.close()


def main():
    with demo_server() as url, sync_playwright() as pw:
        if SHOTS:
            Path(SHOTS).mkdir(parents=True,exist_ok=True)
        browser=pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None,
                                  args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            auto_scene(browser,url)
            for mobile in (False,True):
                errors=[]
                w,h=(390,844) if mobile else (1440,900)
                ctx=browser.new_context(base_url=url,viewport=dict(width=w,height=h),has_touch=mobile,
                                        is_mobile=mobile,reduced_motion='reduce' if mobile else 'no-preference')
                ctx.on('weberror',lambda err:errors.append(str(err.error)))
                ctx.on('response',lambda r:errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
                ctx.set_default_timeout(9000)
                page=ctx.new_page()
                if not mobile:
                    controls(page)
                scenes(page,mobile)
                if mobile:
                    keyboard(page)
                for size in [(320,568),(360,640),(390,844),(768,1024),(844,390),(1024,640),(1366,768),(1920,800)]:
                    check_layout(page,*size)
                ctx.close()
                assert not errors, errors
        finally:
            browser.close()


if __name__=='__main__':
    main()
