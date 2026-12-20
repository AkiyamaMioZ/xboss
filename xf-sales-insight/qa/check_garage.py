"""Road vehicle rendering, continuity and settings regression in isolated browser profiles."""
import os

from playwright.sync_api import expect, sync_playwright

from check_scenes import wait_scene
from harness import demo_server


def sample(page):
    """Read the real world canvas, excluding the UI. Paused renders differ only in vehicle geometry."""
    page.wait_for_function("LP.stage.scene.id==='road' && !LP.stage.dirty")
    return page.evaluate("""() => {
        const c = document.createElement("canvas"), g = c.getContext("2d");
        c.width=96; c.height=64;
        g.drawImage(LP.stage.cv,0,0,c.width,c.height);
        const section=(x,y,w,h)=>Array.from(g.getImageData(x,y,w,h).data);
        return {frame:section(0,0,96,16), sky:section(34,27,28,8),
                hood:section(8,46,80,7), wheel:section(35,50,26,14)};
    }""")


def delta(a, b):
    return sum(abs(x-y) for x, y in zip(a, b)) / len(a)


def models(page):
    loc = page.locator
    page.goto("/?scene=road")
    wait_scene(page, "road")
    assert page.evaluate("LP.stage.scene.vpBaseX===innerWidth/2")
    page.evaluate("window.roadBefore=LP.stage.scene.segs")
    loc("#hud-scene").click()
    group = loc("#road-garage")
    expect(group).to_be_visible()
    expect(group.locator("[data-car]")).to_have_count(3)
    expect(group.locator("[data-paint]")).to_have_count(6)
    expect(group.locator("[data-car=open]")).to_have_attribute("aria-checked", "true")
    expect(group.locator("[data-paint=cherry]")).to_have_attribute("aria-checked", "true")
    renders = [sample(page)]
    for car, color in (("trail", "jade"), ("gt", "ivory")):
        loc(f"[data-car={car}]").click()
        expect(loc(f"[data-paint={color}]")).to_have_attribute("aria-checked", "true")
        before = sample(page)
        loc("[data-paint=cherry]").click()
        same_color = sample(page)
        # Repainting changes the body but leaves the road and sky untouched.
        assert before["sky"] == same_color["sky"]
        assert delta(before["hood"], same_color["hood"]) > 5
        for prior in renders:
            assert prior["sky"] == same_color["sky"]
            for part in ("frame", "wheel", "hood"):
                assert delta(prior[part], same_color[part]) > 2, (part, car)
        renders.append(same_color)
    assert page.evaluate("LP.stage.scene.segs===window.roadBefore && !LP.stage.scene.totalPos")
    for color in ("slate", "amber", "ivory", "cobalt"):
        loc(f"[data-paint={color}]").click()
        expect(loc(f"[data-paint={color}]")).to_have_attribute("aria-checked", "true")
    page.keyboard.press("ArrowLeft")
    expect(loc("[data-paint=jade]")).to_have_attribute("aria-checked", "true")
    loc("[data-car=trail]").click()
    expect(loc("[data-paint=cherry]")).to_have_attribute("aria-checked", "true")
    loc("[data-car=trail]").press("ArrowRight")
    expect(loc("[data-car=gt]")).to_have_attribute("aria-checked", "true")
    expect(loc("[data-paint=jade]")).to_have_attribute("aria-checked", "true")
    loc("#hud-scenes [data-s=lake]").click()
    wait_scene(page, "lake")
    expect(group).to_be_hidden()
    expect(loc("#garage-open")).to_be_hidden()
    assert page.evaluate("!LP.scenes.road.hood && !LP.scenes.road.fascia && !LP.scenes.road.wheel")
    loc("#hud-scenes [data-s=road]").click()
    wait_scene(page, "road")
    expect(group).to_be_visible()
    expect(loc("#garage-open")).to_be_visible()
    assert page.evaluate("LP.stage.scene.model==='gt' && LP.stage.scene.paint===LP.stage.scene.finishes.jade")
    page.reload()
    wait_scene(page, "road")
    assert page.evaluate("LP.stage.scene.model==='gt' && LP.stage.scene.paint===LP.stage.scene.finishes.jade")
    print("PASS distinct painted hoods, windshields and instruments, per-car colors and scene recovery")


def driving(page):
    page.goto("/?scene=road&play=1")
    wait_scene(page, "road")
    page.emulate_media(reduced_motion="no-preference")
    page.wait_for_function("LP.stage.t>.18 && LP.stage.scene.totalPos>0")
    pos = page.evaluate("LP.stage.scene.totalPos")
    for car in ("gt", "trail", "open"):
        page.locator("#garage-open").click()
        expect(page.locator("#hud-scenes")).to_be_hidden()
        page.locator(f"[data-car={car}]").click()
        page.keyboard.press("Escape")
        expect(page.locator("#garage-open")).to_be_focused()
        assert page.evaluate("LP.stage.zen")
        page.locator("#lp-stage").focus()
        page.keyboard.down("w")
        page.keyboard.down("d")
        page.keyboard.down("q")
        page.wait_for_function("""p=>{const r=LP.stage.scene;return r.totalPos>p && r.velocity>1.25 &&
                                  r.turn>.26 && r.headX<-.16}""", arg=pos)
        for key in ("w", "d", "q"):
            page.keyboard.up(key)
        page.keyboard.press("r")
        pos = page.evaluate("LP.stage.scene.totalPos")
        assert page.evaluate("LP.stage.scene.model") == car
    page.keyboard.press("p")
    page.wait_for_function("LP.stage.view.parked && LP.stage.scene.velocity===0")
    pos = page.evaluate("LP.stage.scene.totalPos")
    page.locator("#hud-scene").click()
    page.locator("[data-car=trail]").click()
    page.locator("[data-paint=cobalt]").click()
    page.keyboard.press("Escape")
    assert page.evaluate("LP.stage.view.parked && LP.stage.scene.totalPos") == pos
    page.goto("/?mode=sales&scene=road")
    wait_scene(page, "road")
    expect(page.locator("#garage-open")).to_be_hidden()
    assert page.evaluate("!LP.stage.scene.dispatch && LP.stage.scene.vpBaseX>LP.stage.safe.cx")
    print("PASS first-person steering, looking around, speed, parking and sales framing")


def touch(page):
    page.add_init_script("localStorage.setItem('xf-launchpad:garage:v1', 'bad data')")
    page.goto("/?scene=road")
    wait_scene(page, "road")
    assert page.evaluate("LP.stage.scene.model==='open' && LP.stage.compact")
    loc = page.locator
    # The mobile canvas doubles in height. Both hood and sky must resize before
    # the first full-screen frame, including when motion is disabled.
    assert page.evaluate("""() => {
        const s=LP.stage, road=s.scene, oldHeight=s.H, oldHood=road.hoodH;
        document.querySelector("#zen").click();
        return s.zen && s.H>oldHeight*1.8 && road.hoodH>oldHood*1.8 && road.sky.height>s.H*.8;
    }""")
    loc("#garage-open").tap()
    expect(loc("#hud-scenes")).to_be_hidden()
    expect(loc("#hud-scenes img")).to_have_count(0)
    loc("[data-car=gt]").tap()
    loc("#close-gallery").tap()
    expect(loc("#lp-stage")).to_be_focused()
    loc("#zen").tap()
    for w, h in ((320, 568), (375, 667), (390, 844), (844, 390), (568, 320)):
        page.set_viewport_size({"width": w, "height": h})
        loc("#garage-open").tap()
        expect(loc("#garage-open")).to_have_attribute("aria-expanded", "true")
        expect(loc("#hud-scene")).to_have_attribute("aria-expanded", "false")
        expect(loc("#hud-scenes")).to_be_hidden()
        assert page.evaluate("""() => {
            const popup=document.querySelector("#hud-pop");
            const hit=[...document.querySelectorAll("#close-gallery,#road-garage button")].every(item=>{
                const r=item.getBoundingClientRect();
                return item.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            });
            const bounds=popup.getBoundingClientRect();
            return hit && (innerWidth>innerHeight ? bounds.bottom<innerHeight*.7 :
                           bounds.top>document.querySelector("#lp-stage").getBoundingClientRect().bottom);
        }"""), (w, h)
        loc("[data-car=open]").tap()
        loc("[data-paint=cobalt]").tap()
        assert page.evaluate("LP.garage.current.color==='cobalt' && LP.stage.scene.model==='open'")
        loc("#garage-open").tap()
        expect(loc("#hud-pop")).to_be_hidden()
        loc("#garage-open").tap()
        loc("#hud-scene").tap()
        expect(loc("#hud-scenes")).to_be_visible()
        loc("#close-gallery").tap()
        expect(loc("#hud-pop")).to_be_hidden()
    loc("#hud-scene").tap()
    for w, h, car, paint in ((320, 568, "trail", "amber"), (390, 844, "gt", "jade"), (880, 730, "open", "slate")):
        page.set_viewport_size({"width": w, "height": h})
        page.locator(f"[data-car={car}]").tap()
        page.locator(f"[data-paint={paint}]").tap()
        page.wait_for_function("""([car,color])=>{
            const s=LP.stage, popup=document.querySelector('#hud-pop');
            return s.W===innerWidth && s.scene.vpBaseX===s.W/2 && s.scene.model===car &&
              s.scene.paint===s.scene.finishes[color] && popup.scrollWidth<=popup.clientWidth+1;
        }""", arg=[car, paint])
    print("PASS immediate sky coverage, vehicle shortcut, mobile taps, rotation and tablet resize")


if __name__ == "__main__":
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("XBOSS_BROWSER") or None)
        try:
            errors = []
            for test in (models, driving, touch):
                mobile = test is touch
                page = browser.new_page(base_url=url, reduced_motion="reduce",
                                        viewport={"width": 390, "height": 844} if mobile else {"width": 1440, "height": 900},
                                        has_touch=mobile, is_mobile=mobile)
                page.set_default_timeout(12000)
                page.on("pageerror", lambda err: errors.append(str(err)))
                page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status>=400 else None)
                test(page)
                page.close()
                assert not errors, errors
        finally:
            browser.close()
