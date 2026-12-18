"""Exercise launchpad recovery without WebGL, using the isolated demo database.

    XBOSS_BROWSER=/usr/bin/google-chrome python qa/check_recovery.py
"""
import os
from playwright.sync_api import expect, sync_playwright

from check_scenes import wait_scene
from harness import demo_server


def retry_data(page, trigger, failures):
    """Fail initial reads only. Any retry control must refresh both sections."""
    for endpoint in failures:
        page.route(f'**/api/{endpoint}?*', lambda route: route.abort(), times=1)
    page.goto('/')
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


def retry_art(page):
    pattern = '**/img/scenes/moon.webp'
    sky = page.locator('#skyline')
    # A transient failure heals automatically, without a scene change.
    page.route(pattern, lambda route: route.abort(), times=1)
    page.goto('/?scene=moon')
    wait_scene(page, 'moon')
    assert page.evaluate("!document.getElementById('depth').getContext('webgl2')")
    expect(sky).to_have_css('background-image', 'none')

    # A permanent failure gets a bounded retry. Resizing and entering zen
    # reframe the same scene and must not create more network requests.
    attempts = []

    def block(route):
        attempts.append(route.request.url)
        route.abort()

    page.route(pattern, block)
    page.reload()
    expect(page.locator('#lp-toast')).to_contain_text('重试')
    expect(sky).not_to_have_css('background-image', 'none')
    page.set_viewport_size(dict(width=1280, height=800))
    page.locator('#zen').click()
    page.locator('#zen').click()
    page.wait_for_timeout(1500)  # beyond the single 1200 ms auto-retry window
    assert len(attempts) == 2, attempts
    page.unroute(pattern, block)
    page.locator('#hud-scene').click()
    page.locator('[data-s=moon]').click()
    page.locator('#close-gallery').click()
    wait_scene(page, 'moon')
    expect(sky).to_have_css('background-image', 'none')

    # A new scene supersedes the failed one, including any scheduled retry.
    attempts.clear()
    page.route(pattern, block)
    page.reload()
    expect(sky).not_to_have_css('background-image', 'none')
    page.locator('#next-scene').click()
    wait_scene(page, 'road')
    page.wait_for_timeout(1500)
    assert len(attempts) == 1, attempts
    expect(sky).to_have_attribute('src', 'img/scenes/road.webp')
    expect(sky).to_have_css('background-image', 'none')
    print('PASS WebGL disabled · automatic retry, fallback, manual retry and cancellation')


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None,
                                     args=['--disable-webgl'])
        try:
            errors = []
            page = browser.new_page(base_url=url)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_default_timeout(8000)
            retry_art(page)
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
