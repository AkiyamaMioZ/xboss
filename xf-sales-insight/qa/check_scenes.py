"""First-person launchpad regression checks. Uses an isolated server and fresh browser profiles.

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
        page.screenshot(path=Path(SHOTS) / f'{filename}.png', animations='disabled')


def wait_scene(page, key):
    """The rendered viewport, including its backing store, must match the stage."""
    page.wait_for_function("""k => {
      const s=window.LP?.stage;
      if(s?.scene?.id!==k || s.fadeDir || document.body.dataset.scene!==k) return false;
      const c=s.cv, rect=c.getBoundingClientRect();
      const compact=!s.zen && innerWidth<=760 && innerWidth<innerHeight;
      return c.id==='lp-stage' && typeof s.scene.interact==='function' &&
        rect.left===0 && rect.top===0 && s.W===innerWidth &&
        (compact ? s.H<innerHeight*.6 && s.H>innerHeight*.4 : s.H===innerHeight) &&
        Math.abs(rect.width-s.W)<1 && Math.abs(rect.height-s.H)<1 &&
        c.width===Math.round(s.W*s.dpr) && c.height===Math.round(s.H*s.dpr);
    }""", arg=key)


# Use the actual camera or world position, not the shared clock or speed alone.
# The seated angler only approaches the water when the user presses forward.
POSITION = {
    'moon':'distance', 'road':'totalPos', 'lantern':'z', 'forest':'z',
    'space':'flight.distance', 'lake':'steps',
}
ACTION = {
    'moon':'s.strokeCount', 'road':'s.eggs.length', 'lantern':'s.wishes.length',
    'forest':'s.birds.length', 'space':'s.flight.pulse?.age',
}


def pixels(page):
    """Sample a small raster so a running simulation behind a frozen scene fails."""
    return page.evaluate("""() => {
      const c=document.createElement('canvas'); c.width=32; c.height=20;
      const g=c.getContext('2d');
      g.drawImage(LP.stage.cv,0,0,c.width,c.height);
      const data=g.getImageData(0,0,c.width,c.height).data;
      return Array.from(data).filter((_,i)=>i%4!==3);
    }""")


def hold(page, keys, condition):
    try:
        for key in keys:
            page.keyboard.down(key)
        page.wait_for_function(condition)
    finally:
        for key in reversed(keys):
            page.keyboard.up(key)


def move(page, key):
    """Also used when all the picker thumbnails and WebGL are unavailable."""
    position='LP.stage.scene.'+POSITION[key]
    initial=page.evaluate(position)
    assert isinstance(initial, (float,int)), (key, initial)
    image=pixels(page)
    hold(page, ['w','d','e','i'], f'''() => {{
      const v=LP.stage.view;
      return v.speed>1.35 && v.side>.11 && v.steer>.45 &&
             v.yaw>.32 && v.pitch>.28 && {position}>{initial};
    }}''')
    changed=sum(abs(a-b)>4 for a,b in zip(image,pixels(page)))
    assert changed>len(image)*.04, (key,changed)
    page.keyboard.press('r')
    page.wait_for_function("""() => {const v=LP.stage.view;
       return Math.max(Math.abs(v.side),Math.abs(v.yaw),Math.abs(v.pitch))<.045;
    }""")


def free_point(page):
    """Pick an unobstructed point on the rendered world, outside business controls."""
    p=page.evaluate("""() => {
      const s=LP.stage;
      for(const [u,v] of [[.7,.53],[.72,.36],[.83,.7],[.65,.62],[.8,.26]]) {
        const x=Math.round(s.W*u), y=Math.round(s.H*v);
        if(document.elementFromPoint(x,y)===s.cv && !s.carrierAt(x,y)) return [x,y];
      }
    }""")
    assert p, page.url
    return p


def action(page, key):
    # Verify a real pointer action, plus a world-specific consequence of Space.
    page.mouse.click(*free_point(page))
    page.wait_for_function('k=>window.actions.at(-1)===k',arg=key)
    if key=='road':
        page.wait_for_function('LP.stage.scene.burst<.75')
    if key=='space':
        page.wait_for_function('LP.stage.scene.flight.pulse?.age>.45')
    if key=='lake':
        # A second cast while the first line is out is intentionally ignored.
        page.wait_for_function('LP.stage.scene.angler?.alive')
        return
    count=page.evaluate('window.actions.length')
    get=f'() => {{const s=LP.stage.scene;return {ACTION[key]};}}'
    old=page.evaluate(get)
    page.keyboard.press('Space')
    page.wait_for_function('n=>window.actions.length===n+1',arg=count)
    if key=='space':
        page.wait_for_function('LP.stage.scene.flight.pulse?.age<.4')
    else:
        assert page.evaluate(get)>old, (key,old,page.evaluate(get))


def enter_world(page,key, *, sales=False):
    page.goto(f'/?scene={key}&play=1' + ('&mode=sales' if sales else ''))
    wait_scene(page,key)
    ready='LP.summary?.revision' if sales else 'LP.dispatch.context()?.revision'
    page.wait_for_function('LP.stage.zen && LP.stage.H===innerHeight && '+ready)
    page.evaluate("""() => {window.actions=[];
        LP.stage.on('action',id=>actions.push(id));
    }""")
    expect(page.locator('#lp-stage')).to_be_focused()


def play(page, keys=SCENES):
    for key in keys:
        enter_world(page,key)
        before=page.evaluate('LP.ideas.count')
        move(page,key)
        shot(page,key+'-play')
        if key=='lake':
            # Exercise both input methods with independent casts.
            page.keyboard.press('Space')
            page.wait_for_function('LP.stage.scene.angler?.alive')
            enter_world(page,key)
        action(page,key)
        assert page.evaluate('n=>LP.ideas.count===n && !LP.stage.scene.carriers.length',arg=before)
        page.keyboard.press('Escape')
        expect(page.locator('#zen')).to_have_attribute('aria-pressed','false')
        assert not page.evaluate('document.querySelector(".welcome").inert')
        print('PASS play',key,'· move, look, recenter, pointer, Space and exit')


def navigation(page):
    """Steer through a real ring and check the two sides of its inner rim."""
    enter_world(page, 'space')
    before = page.evaluate('LP.ideas.count')
    page.keyboard.press('Space')
    page.wait_for_function('LP.stage.scene.flight.gateSignal?.through === true')
    assert page.evaluate('LP.stage.scene.flight.gateIndex===1')
    shot(page, 'space-gate')
    # Isolated flight states on either side of the tilted gate plane. Head
    # rotation must never change the outcome for a fixed lane position.
    page.evaluate("""() => {
      const stage=LP.stage, base=stage.scene;
      for(const yaw of [-1,1]) for(const gap of [-57,-51,-50.999,-38,0,38,50.999,51,57]){
        const scene=Object.create(base), x=gap-Math.sign(gap)*38;
        scene.stars=[]; scene.carriers=[];
        scene.flight={...base.flight, rocks:[], gateIndex:0, gateSignal:null,
                      gateZ:.48-6-.088*gap, gateX:x-gap, cameraX:x};
        scene.advanceFlight(.01,0,{...stage,view:{speed:1,side:x/19,yaw,pitch:-yaw}},.01);
        const sig=scene.flight.gateSignal;
        if(!sig || sig.through!==(Math.abs(gap)<51) || Math.abs(sig.offset-gap)>.001)
          throw new Error(JSON.stringify({yaw,gap,sig}));
      }
    }""")
    page.keyboard.press('Escape')
    page.wait_for_function('!LP.stage.zen && !LP.stage.scene.flight.gateSignal')
    assert page.evaluate('n=>LP.ideas.count===n', arg=before)
    print('PASS navigation · warp, gate boundaries, independent head movement and exit')


def touch_paddle(page):
    """Make sure the stroke is actually in the portrait viewport on both sides."""
    enter_world(page, 'moon')
    page.evaluate("""() => {
      window.grips = [];
      const grip=LP.u.grip;
      LP.u.grip=(g,x,y,angle,k,side,warm)=>{
        const phase=LP.stage.scene.phase;
        if(phase>.24 && phase<.47 && LP.stage.scene.strokeActive)
          grips.push([side,x/innerWidth,y/innerHeight]);
        grip(g,x,y,angle,k,side,warm);
      };
    }""")
    w, h = page.evaluate('[innerWidth,innerHeight]')
    for side in (-1, 1):
        page.touchscreen.tap(w*(.5+.26*side), h*.51)
        page.wait_for_function("""side=>grips.some(([s,x,y])=>
          s===side && (x-.5)*s>.06 && x>.04 && x<.96 && y>.53 && y<.91)""", arg=side)
    print('PASS touch · both paddle grips enter the portrait viewport')


def paddle(page):
    # P cancels the previous impulse. A new stroke propels the boat once,
    # then it coasts to a stop without resuming the automatic cruise.
    enter_world(page,'moon')
    page.keyboard.press('p')
    page.wait_for_function('LP.stage.view.parked && LP.stage.scene.speed===0')
    distance,t=page.evaluate('[LP.stage.scene.distance,LP.stage.t]')
    page.wait_for_function('t=>LP.stage.t>t+.22',arg=t)
    assert page.evaluate('LP.stage.scene.distance')==distance
    x,y=page.evaluate('[LP.stage.W*.3, LP.stage.H*.66]')
    page.mouse.click(x,y)
    page.wait_for_function('p=>LP.stage.scene.distance>p+.04',arg=distance)
    assert page.evaluate('''() => {
        const s=LP.stage.scene;
        return s.strokeCount===1 && s.paddleSide===-1 && s.rings.length>0;
    }''')
    page.wait_for_function('LP.stage.scene.speed<.15')
    assert page.evaluate('LP.stage.view.parked && !LP.stage.view.speed && LP.stage.scene.strokeCount===1')
    page.keyboard.press('Space')
    page.wait_for_function('LP.stage.scene.strokeCount===2 && LP.stage.scene.speed>1')
    assert page.evaluate('LP.stage.scene.paddleSide===1')
    print('PASS canoe · stopped drift, left stroke, deceleration and alternate side')


def fishing(page):
    """Use ordinary inputs and the actual game clock, including the strike window."""
    enter_world(page,'lake',sales=True)
    loc=page.locator
    press=page.keyboard.press
    def phase(name):
        page.wait_for_function('name=>LP.stage.scene.angler?.phase===name',arg=name)

    # Track recommendations and feedback separately from the game animation.
    before=page.evaluate('''() => {
      LP.ideas.setPace("quiet");
      window.reveals=[];
      LP.stage.on("reveal", c=>reveals.push(c.idea?.id));
      return LP.state.basket.map(item=>item.id);
    }''')
    feedback=[]
    def record(request):
        if request.method=='POST' and '/api/ideas/feedback' in request.url:
            feedback.append(request.post_data)
    page.on('request',record)
    page.mouse.click(*free_point(page))
    phase('casting')
    phase('nibble')
    phase('bite')
    page.wait_for_function('LP.stage.scene.bobY>LP.stage.scene.floatAt.y+12')
    expect(loc('#view-action')).to_have_text('提竿')
    press('Space')
    phase('fight')
    expect(loc('#view-action')).to_have_text('收线')
    loc('#scene-action').click()
    assert page.evaluate('LP.stage.scene.angler.pull>0')
    phase('hoist')
    phase('hold')
    expect(loc('#view-action')).to_have_text('放生')
    assert page.evaluate('LP.stage.scene.angler.revealed && Number(LP.stage.scene.angler.weight)>0')
    shot(page,'lake-catch')
    press('Space')
    phase('release')
    page.wait_for_function('LP.stage.scene.angler?.unhooked')
    page.wait_for_function('!LP.stage.scene.playing')
    expect(loc('#view-action')).to_have_text('抛竿')

    # Early retrieval. Start the demo cadence so its next tick falls during
    # the following cast on the home screen.
    started=page.evaluate("() => {LP.ideas.setPace('demo');return performance.now()}")
    press('Space')
    phase('nibble')
    press('Space')
    page.wait_for_function("!LP.stage.scene.playing && LP.stage.scene.afterText?.includes('收早')")
    press('Escape')
    wait_scene(page,'lake')
    page.wait_for_function('t=>performance.now()>t+3500',arg=started)
    page.mouse.click(*free_point(page))
    phase('nibble')
    # The automatic 6-second demo tick is deferred while the line is out.
    page.wait_for_function('t=>performance.now()>t+6700',arg=started)
    assert page.evaluate('LP.stage.scene.playing && !LP.stage.scene.carriers.length')
    phase('bite')
    page.wait_for_function("!LP.stage.scene.playing && LP.stage.scene.afterText?.includes('溜走')")
    page.evaluate("LP.ideas.setPace('quiet')")
    assert page.evaluate('LP.state.basket.map(item=>item.id)')==before
    assert page.evaluate('!window.reveals.length') and not feedback
    print('PASS fishing · cast, strike, reel, catch, release, early pull and missed bite')

    # An explicit business request while fishing must deliver exactly once
    # without replacing the current line. Leaving midway must cancel the cast.
    loc('#lp-rail-tab').click()
    loc('#lp-stage').focus()
    press('Space')
    phase('nibble')
    page.evaluate('window.currentCast=LP.stage.scene.angler')
    loc('.rail-foot .now').click()
    page.wait_for_function('n=>LP.ideas.count===n+1',arg=len(before))
    assert page.evaluate('''LP.stage.scene.angler===window.currentCast && LP.stage.scene.playing &&
        !LP.stage.scene.carriers.length && !window.reveals.length''')
    ids=page.evaluate('LP.state.basket.map(item=>item.id)')
    assert ids[1:]==before
    loc('.rail-close').click()
    press(']')
    wait_scene(page,'moon')
    assert page.evaluate('!LP.scenes.lake.angler')
    press('[')
    wait_scene(page,'lake')
    assert page.evaluate('!LP.stage.scene.playing && !LP.stage.scene.carriers.length')
    assert page.evaluate('LP.state.basket.map(item=>item.id)')==ids
    assert not feedback
    page.remove_listener('request',record)
    print('PASS fishing · automatic deferral, independent manual idea and clean scene exit')


def drive(page):
    page.goto('/?scene=road')
    wait_scene(page,'road')
    topic=page.locator('#topic')
    topic.focus()
    text='wasd eikq pfr []'
    page.keyboard.type(text)
    page.keyboard.down('w')
    page.wait_for_timeout(170)
    page.keyboard.up('w')
    for key in ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']:
        page.keyboard.press(key)
    expect(topic).to_have_value(text+'w')
    assert page.evaluate("""() => {
      const s=LP.stage;
      return !s.zen && s.scene.id==='road' && !s.view.parked &&
             !s.scene.eggs.length && !s.view.side && !s.view.yaw && !s.view.throttle;
    }""")
    topic.fill('')
    page.locator('#lp-stage').focus()
    page.keyboard.press('f')
    expect(page.locator('#zen')).to_have_attribute('aria-pressed','true')
    hold(page,['ArrowRight','ArrowUp'],'LP.stage.view.side>.2 && LP.stage.view.speed>1.4 && LP.stage.scene.turn>.4')
    assert page.evaluate("LP.stage.scene.id==='road' && LP.stage.scene.playerX>.29")
    hold(page,['ArrowLeft','ArrowDown'],'LP.stage.view.side<-.14 && LP.stage.view.speed<.35 && LP.stage.scene.turn<-.3')
    hold(page,['a','s','q','k'],'LP.stage.view.yaw<-.25 && LP.stage.view.pitch<-.25 && LP.stage.view.speed<.12')
    page.keyboard.press('p')
    page.wait_for_function('LP.stage.view.parked && LP.stage.view.speed===0')
    old=page.evaluate('[LP.stage.scene.totalPos,LP.stage.t]')
    page.wait_for_function('t=>LP.stage.t>t+.16',arg=old[1])
    assert page.evaluate('LP.stage.scene.totalPos')==old[0]
    page.keyboard.press('p')
    page.wait_for_function('p=>!LP.stage.view.parked && LP.stage.scene.totalPos>p',arg=old[0])
    page.keyboard.press(']')
    wait_scene(page,'lantern')
    page.keyboard.press('[')
    wait_scene(page,'road')
    page.keyboard.press('f')
    expect(page.locator('#zen')).to_have_attribute('aria-pressed','false')
    print('PASS keyboard · business input, arrows, WASD, Q/K, P, F and bracket cycling')


def touch_controls(page):
    enter_world(page,'road')
    stick=page.locator('#move-stick')
    expect(stick).to_be_visible()
    rect=stick.bounding_box()
    x=rect['x']+rect['width']/2
    y=rect['y']+rect['height']/2
    # Real Chromium multi-touch: the left thumb drives while the right thumb looks.
    cdp=page.context.new_cdp_session(page)
    def send(event,*points):
        cdp.send('Input.dispatchTouchEvent', {
            'type':event, 'touchPoints':[dict(x=x,y=y,id=i) for i,x,y in points],
        })
    try:
        send('touchStart',(1,x,y))
        send('touchMove',(1,x+24,y-28))
        page.wait_for_function('LP.stage.view.steer>.35 && LP.stage.view.speed>1.35')
        send('touchStart',(1,x+24,y-28),(2,196,415))
        send('touchMove',(1,x+24,y-28),(2,304,300))
        page.wait_for_function("""() => {
          const v=LP.stage.view, r=LP.stage.scene;
          return v.yaw>.4 && v.pitch>.18 && r.headX>.23 && r.playerX>.32 && v.steer>.35;
        }""")
        shot(page,'road-touch')
        send('touchEnd')
        page.wait_for_function('Math.max(Math.abs(LP.stage.view.steer), Math.abs(LP.stage.view.throttle))<.03')
    finally:
        cdp.detach()
    assert page.evaluate('!window.actions.length && !LP.stage.scene.eggs.length')
    page.locator('#recenter').tap()
    page.wait_for_function('Math.abs(LP.stage.view.yaw)<.06')
    page.locator('#scene-action').tap()
    page.wait_for_function('LP.stage.scene.eggs.length===1')
    page.locator('#zen').tap()
    wait_scene(page,'road')
    page.wait_for_function('!LP.stage.zen && LP.stage.H<innerHeight*.6')
    print('PASS touch · simultaneous steering and camera drag, release, recenter and action')


def check_layout(page, w, h):
    page.set_viewport_size(dict(width=w, height=h))
    page.wait_for_function('width=>LP.stage.W===width',arg=w)
    wait_scene(page,page.evaluate('LP.stage.scene.id'))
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
    page.goto('/?mode=sales&scene=lantern')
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
    page.keyboard.press(']')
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


def scenes(page, touch, keys=SCENES):
    loc=page.locator
    tap = (lambda s:loc(s).tap()) if touch else (lambda s:loc(s).click())
    page.goto('/?mode=sales&scene=road')
    expect(loc('.suggestion')).to_have_count(3)
    tap('#hud-scene')
    tap('[data-p=quiet]')
    tap('#close-gallery')
    for key in keys:
        tap('#hud-scene')
        tap('[data-s='+key+']')
        if not touch:
            tap('#close-gallery')
        wait_scene(page,key)
        page.wait_for_timeout(230)
        shot(page,key+('-mobile' if touch else ''))
        # Confirm unoccupied parts of the welcome layout reach the scene's canvas.
        x,y=free_point(page)
        if touch:
            assert page.evaluate('LP.stage.reduceMotion')
            frozen=page.evaluate('LP.stage.t')
            page.touchscreen.tap(x,y)
            tap('#zen')
            wait_scene(page,key)
            assert page.evaluate('LP.stage.H===innerHeight')
            tap('#zen')
            wait_scene(page,key)
            assert page.evaluate('LP.stage.t')==frozen
        else:
            if key=='lake':
                x,y=page.evaluate('''() => {
                  const s=LP.stage.scene, c=s.propPos.cat, p=s.project(c.x,c.y);
                  return [p.x,p.y-29*p.k*c.sc];
                }''')
            page.mouse.click(x,y)
            if key=='lake':
                assert page.evaluate('LP.stage.scene.cat.pet>0')
        before=page.evaluate('LP.ideas.count')
        page.evaluate('LP.ideas.now()')
        if touch:
            assert page.evaluate('LP.ideas.count')==before+1
            assert page.evaluate('!LP.stage.scene.carriers.length && !LP.stage.fx.length')
        else:
            page.wait_for_function('n=>LP.ideas.count===n+1',arg=before,timeout=13000)
        assert page.evaluate('LP.stage.fx.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))')
        if not touch and key=='forest':
            # A previously saved item must open from its carrier, even if the rail is on Ask.
            page.wait_for_function('document.querySelector("#lp-peek.show")?.dataset.id===LP.state.basket[0].id')
            idea_id=page.evaluate('LP.state.basket[0].id')
            loc('#lp-peek').press('Enter')
            loc('.idea.open [data-a=keep]').press('Enter')
            loc('[data-tab=ask]').press('Enter')
            loc('.rail-close').press('Enter')
            expect(loc('#lp-rail-tab')).to_have_attribute('aria-expanded','false')
            pt=page.evaluate('''() => {
              const c=LP.stage.scene.carriers.find(c=>c.revealed);return c && [c.x,c.y];
            }''')
            assert pt
            page.mouse.click(*pt)
            expect(loc('.idea.open')).to_have_attribute('data-id',idea_id)
            assert page.evaluate('id=>LP.state.kept.some(k=>k.id===id)',arg=idea_id)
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
                                  args=['--disable-dev-shm-usage'])
        try:
            auto_scene(browser,url)
            for mobile in (False,True):
                errors=[]
                w,h=(390,844) if mobile else (1440,900)
                ctx=browser.new_context(base_url=url,viewport=dict(width=w,height=h),has_touch=mobile,
                                        is_mobile=mobile,reduced_motion='reduce' if mobile else 'no-preference')
                ctx.on('weberror',lambda err:errors.append(err.error.stack or str(err.error)))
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
                page.close()
                page=ctx.new_page()
                if mobile:
                    page.emulate_media(reduced_motion='no-preference')
                    touch_controls(page)
                    touch_paddle(page)
                else:
                    drive(page)
                    play(page)
                    navigation(page)
                    paddle(page)
                    fishing(page)
                ctx.close()
                assert not errors, errors
        finally:
            browser.close()


if __name__=='__main__':
    main()
