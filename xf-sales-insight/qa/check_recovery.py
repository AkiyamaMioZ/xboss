"""Exercise launchpad recovery without WebGL, using the isolated demo database.

    XBOSS_BROWSER=/usr/bin/google-chrome python qa/check_recovery.py
"""
import os
from playwright.sync_api import expect, sync_playwright

from check_scenes import SCENES, move, wait_scene
from harness import demo_server


def retry_data(page, trigger, failures):
    """Fail initial reads only. Any retry control must refresh both sections."""
    for endpoint in failures:
        page.route(f'**/api/{endpoint}?*', lambda route: route.abort(), times=1)
    page.goto('/?mode=sales')
    loc = page.locator
    if 'questions' in failures:
        expect(loc('#retry-home')).to_be_visible()
    if 'ideas' in failures:
        expect(loc('#retry-ideas')).to_be_visible()
    if trigger.startswith('.rail-foot'):
        loc('#lp-rail-tab').tap()
        expect(loc(trigger)).to_have_text('重试')
    with page.expect_response('**/api/ideas?*'), page.expect_response('**/api/questions?*'):
        loc(trigger).tap()
    expect(loc('#figures [data-period]')).to_have_count(2)
    expect(loc('.suggestion')).to_have_count(3)
    expect(loc('#retry-home, #retry-ideas')).to_have_count(0)
    if trigger.startswith('.rail-foot'):
        expect(loc(trigger)).to_have_text('来一个')
        loc(trigger).tap()
        expect(loc('.rail-list .idea').first).to_be_visible()
    print('PASS recovery via', trigger)


def unavailable_thumbnails(page):
    """The canvas worlds remain playable when the whole gallery is unavailable."""
    pattern = '**/img/scenes/*.webp'
    attempts = []

    def block(route):
        attempts.append(route.request.url)
        route.abort()

    page.route(pattern, block)
    page.goto('/?scene=road&play=1')
    wait_scene(page,'road')
    assert page.evaluate("!document.createElement('canvas').getContext('webgl2')")
    assert not attempts, attempts  # The scene itself must never request its thumbnail.
    page.locator('#hud-scene').click()
    page.wait_for_function("""n => {
      const images=[...document.querySelectorAll('#hud-scenes img')];
      return images.length===n && images.every(i=>i.complete && !i.naturalWidth);
    }""",arg=len(SCENES))
    assert len(set(attempts))==len(SCENES), attempts
    for key in SCENES:
        if page.locator('#hud-pop').is_hidden():
            page.locator('#hud-scene').click()
        page.locator(f'[data-s={key}]').click()
        page.locator('#close-gallery').click()
        wait_scene(page,key)
        page.locator('#lp-stage').focus()
        move(page,key)
        print('PASS missing thumbnails and no WebGL ·',key)
    # Failed loads must not cause a retry storm or persist in a fresh document.
    page.keyboard.press('Escape')
    page.set_viewport_size(dict(width=1280,height=800))
    wait_scene(page,SCENES[-1])
    expect(page.locator('#route-items .notice-card')).to_have_count(2)
    assert len(attempts)==len(SCENES), attempts
    page.unroute(pattern, block)
    page.reload()
    wait_scene(page,SCENES[-1])
    page.locator('#hud-scene').click()
    page.wait_for_function("""n => {
      const images=[...document.querySelectorAll('#hud-scenes img')];
      return images.length===n && images.every(i=>i.naturalWidth>0);
    }""",arg=len(SCENES))
    print('PASS thumbnail recovery on reload')


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None,
                                     args=['--disable-webgl'])
        try:
            errors = []
            page = browser.new_page(base_url=url)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_default_timeout(8000)
            unavailable_thumbnails(page)
            page.close()
            for control, failures in [
                ('#retry-home', ('ideas', 'questions')),
                ('#retry-ideas', ('ideas',)),
                ('.rail-foot .now', ('ideas', 'questions')),
            ]:
                page = browser.new_page(base_url=url, viewport=dict(width=390, height=844),
                                        is_mobile=True, has_touch=True, reduced_motion='reduce')
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.set_default_timeout(8000)
                retry_data(page, control, failures)
                page.close()
            assert not errors, errors
        finally:
            browser.close()


if __name__ == '__main__':
    main()
