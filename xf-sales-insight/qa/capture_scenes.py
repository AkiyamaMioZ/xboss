"""Capture live, unlabelled scene frames for the picker, using an isolated demo server.

Pass an output directory to generate WebP thumbnails. Nothing from the business UI,
the user's active tab, session or database is included.
"""
import argparse
import base64
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from check_scenes import SCENES, wait_scene
from harness import demo_server


def frame(page, scene):
    page.goto('/?scene=' + scene + '&play=1')
    wait_scene(page, scene)
    page.wait_for_function('LP.stage.t>.88 && LP.stage.zen')
    if scene == 'lantern':
        for _ in range(2):
            page.keyboard.press('Space')
            page.wait_for_timeout(420)
    elif scene == 'moon':
        page.wait_for_function('LP.stage.scene.phase>.205 && LP.stage.scene.phase<.35')
    elif scene == 'forest':
        page.keyboard.press('Space')
        page.wait_for_timeout(440)
    elif scene == 'lake':
        page.keyboard.press('Space')
        page.wait_for_function('LP.stage.scene.angler?.phase==="bite"')
        page.keyboard.press('Space')
        page.wait_for_function('LP.stage.scene.angler?.phase==="hold"')
    return page.evaluate("""() => {
      const c=document.createElement('canvas');
      c.width=640;c.height=360;
      const g=c.getContext('2d');
      g.imageSmoothingQuality="high";
      g.drawImage(LP.stage.cv,0,0,c.width,c.height);
      return c.toDataURL('image/webp',.9);
    }""")


def capture(destination):
    errors = []
    data = {}
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None,
                                     args=['--disable-dev-shm-usage'])
        try:
            page = browser.new_page(base_url=url, viewport=dict(width=1440, height=810),
                                    reduced_motion='no-preference')
            page.set_default_timeout(12000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.add_init_script("""localStorage.setItem("xf-launchpad",JSON.stringify({pace:"quiet"}))""")
            for key in SCENES:
                result = frame(page, key)
                if not result.startswith('data:image/webp;base64,') or errors:
                    raise RuntimeError(f'{key} 渲染失败 {errors}')
                data[key] = base64.b64decode(result.split(',')[1], validate=True)
                if len(data[key]) < 3000:
                    raise ValueError(f'{key} 画面可能为空')
                print(key, len(data[key]))
        finally:
            browser.close()
    destination.mkdir(parents=True, exist_ok=True)
    for key, image in data.items():
        (destination / (key + '.webp')).write_bytes(image)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='从第一人称场景导出选择器缩略图')
    parser.add_argument('destination', type=Path)
    capture(parser.parse_args().destination)
