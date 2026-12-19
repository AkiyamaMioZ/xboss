"""Regression tests for the launchpad, floating assistant, and small landscape layouts.

Speech, transcriptions and chat submissions are simulated in the isolated test page.
No real microphone or model is used.
"""
import os

from playwright.sync_api import expect, sync_playwright

from check_scenes import wait_scene
from harness import demo_server


FAKE_VOICE = """(()=>{
const state=window.calls={requests:[],tracks:0,rec:0,aborted:0,stops:0,uploads:0,cancelled:0,transcripts:[]};
localStorage.setItem("xf-voice-autosend","1");
const fetchOriginal=window.fetch;
window.fetch=async (url,opts)=>{
 if(url==='/api/chat/catalog')return Response.json({voice:{server_stt:window.backend}});
 if(url==='/api/chat'){
 state.requests.push(JSON.parse(opts.body).messages.filter(x=>x.role==='user').at(-1).content);
 return Response.json({provider:'rule',reply:'已记录',actions:[],sources:[]});}
 if(url==='/api/voice/transcribe'){
 state.uploads++;
 return new Promise(r=>{opts.signal.addEventListener('abort',()=>state.cancelled++);state.transcripts.push(value=>r(Response.json({text:value})));});}
 return fetchOriginal(url,opts)
};
window.SpeechRecognition=class {
 constructor(){state.rec++;window.speech=this}
 start(){}
 stop(){this.onend()}
 result(text,complete){let row=[{transcript:text}];row.isFinal=complete;this.onresult({results:[row],resultIndex:0})}
 abort(){state.aborted++;this.onend()}
};
window.MediaRecorder=class {
 static isTypeSupported(){return true;}
 constructor(stream){this.state='inactive';window.recorder=this;}
 start(){this.state='recording';state.rec++;}
 stop(){this.state='inactive';state.stops++;this.ondataavailable({data:new Blob(["test"])});this.onstop()}
};
const media={getUserMedia:()=>new Promise(resolve=>{
 const track={stop:()=>state.tracks++};window.allow=()=>resolve({getTracks:()=>[track]});if(!window.defer)window.allow();
})};
Object.defineProperty(navigator,'mediaDevices',{value:media});
})();"""


def within_screen(page, selector):
    page.wait_for_function("""selector => {
      const node=document.querySelector(selector);
      if (!node) return false;
      const b=node.getBoundingClientRect();
      const el=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
      return b.width>0 && b.height>0 && b.left>=-1 && b.right<=innerWidth+1 &&
             b.top>=-1 && b.bottom<=innerHeight+1 && node.contains(el);
    }""", arg=selector)


def small_screens(page):
    page.emulate_media(reduced_motion='reduce')
    page.goto('/?mode=sales&scene=space')
    wait_scene(page, 'space')
    loc = page.locator
    expect(loc('.suggestion')).to_have_count(3)
    loc('#lp-rail-tab').click()
    loc('.rail-foot button.now').click()
    expect(loc('.rail-list .idea').first).to_be_visible()
    loc('.rail-close').click()
    expect(loc('#lp-rail-tab .n')).not_to_be_empty()
    for w, h in [(320, 568), (371, 667), (375, 667), (390, 844),
                 (568, 320), (812, 375), (844, 390), (1024, 576), (1093, 614)]:
        page.set_viewport_size(dict(width=w, height=h))
        wait_scene(page, 'space')
        gap = page.evaluate("""() => {
          const rect=s=>document.querySelector(s).getBoundingClientRect();
          return rect('#lp-rail-tab').left-rect('#zen').right;
        }""")
        assert gap >= 3, (w, h, gap)
        loc('#lp-rail-tab').click()
        within_screen(page, '.rail-close')
        loc('.rail-close').click()
        loc('#nav-agent').click()
        within_screen(page, '.chat-head [data-a="close"]')
        within_screen(page, '.chat-input textarea')
        within_screen(page, '.chat-input button[type="submit"]')
        loc('.chat-head [data-a="close"]').click()
    print('PASS controls with unread ideas, short windows, and landscape layouts')


def cancel_voice(page, backend):
    page.add_init_script('window.backend=' + ('true' if backend else 'false') + ';' + FAKE_VOICE)
    page.goto('/?scene=space')
    wait_scene(page, 'space')
    loc = page.locator
    mic = loc('.chat-mic')
    close = loc('.chat-head [data-a="close"]')

    def open_chat():
        loc('#nav-agent').click()
        loc('.chat-input textarea').fill('保留的草稿')
        expect(mic).to_be_enabled()

    def cancelled():
        expect(mic).to_have_attribute('aria-pressed', 'false')
        assert page.evaluate('calls.requests.length===0')

    open_chat()
    if backend:
        page.evaluate('window.defer=true')
        mic.click()
        close.click()
        page.evaluate('allow()')
        page.wait_for_function('calls.tracks===1 && !calls.uploads && !calls.rec')
        cancelled()
        open_chat()
        page.evaluate('window.defer=false')
        mic.click()
        page.wait_for_function('calls.rec===1')
    else:
        mic.click()
        page.evaluate("speech.result('临时语音',false)")

    loc('#zen').click()
    expect(loc('.chat-panel')).to_be_hidden()
    expect(loc('#lp-stage')).to_be_focused()
    if backend:
        page.wait_for_function('calls.tracks===2 && !calls.uploads && calls.stops===1')
    else:
        page.evaluate("speech.result('迟到的内容',true);speech.onend()")
        assert page.evaluate('calls.aborted===1')
        expect(loc('.chat-input textarea')).to_have_value('保留的草稿')
    cancelled()
    page.keyboard.press('Space')
    page.wait_for_function('LP.stage.scene.flight.pulse')
    page.keyboard.press('Escape')
    if backend:
        open_chat()
        mic.click()
        page.wait_for_function('calls.rec===2')
        mic.click()
        page.wait_for_function('calls.uploads===1')
        close.click()
        page.wait_for_function('calls.cancelled===1')
        page.evaluate("calls.transcripts[0]('回复已取消')")
        cancelled()
    open_chat()
    page.goto('/?scene=road&play=1')
    wait_scene(page, 'road')
    expect(loc('.chat-panel')).to_be_hidden()
    expect(loc('#lp-stage')).to_be_focused()
    page.keyboard.down('d')
    page.wait_for_function('LP.stage.view.side>.1')
    page.keyboard.up('d')
    assert page.evaluate('calls.requests.length===0')
    print('PASS immersion focus and cancelled', 'recorder' if backend else 'speech recognition')


def main():
    with demo_server() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('XBOSS_BROWSER') or None)
        try:
            errors = []
            for test in (small_screens, lambda page: cancel_voice(page, False),
                         lambda page: cancel_voice(page, True)):
                page = browser.new_page(base_url=url, viewport=dict(width=1280, height=720),
                                        reduced_motion='no-preference')
                page.set_default_timeout(6500)
                page.on('pageerror', lambda error: errors.append(str(error)))
                test(page)
                page.close()
                assert not errors, errors
        finally:
            browser.close()


if __name__ == '__main__':
    main()
