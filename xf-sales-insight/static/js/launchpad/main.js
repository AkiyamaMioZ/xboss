/* 开机偏好和临时演示链接分开。手动选景后更新偏好和地址，自动模式跟随本地时间。 */
(() => {
  "use strict";
  const {stage:S, state, scenes} = LP;
  const $ = id => document.getElementById(id);
  const order = ["road","lake","space"].filter(id => scenes[id]);
  const schedule = [[5,"road"],[10,"space"],[16,"road"],[19,"lake"]];
  function dailyCycle() {
    const hour=new Date().getHours(), next=schedule.findIndex(([h])=>h>hour);
    const i=next<0?0:next, [time,key]=schedule[i];
    return {now:schedule.at(i-1)[1], next:key, time:String(time).padStart(2,"0")+":00"};
  }
  const visible = key => order.includes(key) ? key : order[0];
  // 旧书签和本机偏好分别迁移。临时演示链接不能覆盖已保存的手动选择。
  function sceneKey(key) {
    if (key==="forest") return "road";
    if (key==="moon" || key==="lantern") return "lake";
    return key==="auto" || order.includes(key) ? key : null;
  }
  const saved=sceneKey(state.scene) || "auto";
  if (state.scene!==saved) {
    state.scene=saved;
    LP.save();
  }
  const initialURL=new URL(location.href), fromQuery=initialURL.searchParams.get("scene");
  const forced=sceneKey(fromQuery);
  if (fromQuery!==null && (fromQuery!==forced || initialURL.searchParams.getAll("scene").length>1)
      && location.protocol!=="file:") {
    if (forced) initialURL.searchParams.set("scene",forced);
    else initialURL.searchParams.delete("scene");
    history.replaceState(history.state,"",initialURL);
  }
  let selected=forced || saved, automatic=dailyCycle().now;
  const target = () => visible(selected==="auto" ? automatic : selected);
  const dial=$("hud-scene"), gallery=$("hud-pop"), grid=$("hud-scenes"), caption=$("hud-scene-hint");
  const pace=$("hud-pace"), chime=$("hud-sound"), motion=$("hud-motion");
  const caret = '<svg class="caret" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>';
  const check = '<svg class="check" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7"/></svg>';
  const clock = '<svg class="clock" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path d="M10 5v5l3 2"/></svg>';

  const dispatch=document.body.classList.contains("dispatch");
  const boot=dispatch ? XF.ops.get("current") : null;
  const navbar=XF.renderNav(dispatch ? "index.html" : "index.html?mode=sales",{overlay:true,theme:false,meta:boot});
  if (dispatch) {
    pace.setAttribute("aria-label","推送节奏");
    pace.parentElement.querySelector("h3").textContent="推送节奏";
    chime.setAttribute("aria-label","推送提示音");
    document.querySelector('[for="hud-sound"]').textContent="推送提示音";
  } else {
    document.title="销售结果驾驶舱 · 经营发现 · xBoss";
    $("topic").placeholder="问销售合同、产品或客户…";
    $("topic").setAttribute("aria-label","向销售结果驾驶舱提问");
    // 仅接入合同 CSV 时，默认首页就是销售驾驶舱。避免返回链接又跳到这里。
    XF.getMeta().then(meta=>{
      if (meta.source!=="csv") return;
      const brand=navbar.querySelector(".nav-brand"), home=navbar.querySelector('.nav-menu>a[href="index.html"]');
      const refresh=async()=>{
        if (document.hidden) return;
        try {
          const empty=(await XF.ops.get("current")).source==="empty";
          brand.href=empty?"sources.html#tables":"index.html";
          brand.title=empty?"接入经营表":"返回经营驾驶舱";
          brand.setAttribute("aria-label",brand.title);
          brand.querySelector(".sales-back").textContent=empty?"接入经营表":"驾驶舱";
          home.hidden=empty;
        } catch { /* 经营服务暂时不可用时保留原入口 */ }
      };
      refresh();
      document.addEventListener("visibilitychange",refresh);
      window.addEventListener("pageshow",e=>{ if (e.persisted) refresh(); });
    }).catch(()=>{});
  }
  if(new URLSearchParams(location.search).get("play")==="1") document.body.classList.add("zen");
  S.init($("lp-stage"));
  if (state.still) S.setMotion(false);
  if (!order.length) return;

  function hint(id=selected) {
    let text;
    if (id==="auto") {
      const {now,next,time}=dailyCycle();
      text=selected==="auto" && now!==automatic
        ? (S.zen || S.scene?.playing ? "结束本次体验" : "收起设置")+"后切换到"+scenes[visible(now)].name
        : "下一景 · "+time+"  "+scenes[visible(next)].name;
    } else {
      const sc=scenes[id];
      text=S.reduceMotion ? sc.tagline : sc.art?.hint || sc.tagline;
    }
    if (caption.textContent!==text) caption.textContent=text;
  }

  // 缩略图仅在第一次打开面板时请求。随后原地更新状态，保留焦点与滚动位置。
  function buildGallery() {
    if (grid.children.length) return;
    const attr='type="button" role="radio" tabindex="-1" aria-checked="false" aria-describedby="hud-scene-hint"';
    grid.addEventListener("error",e=>{
      if (e.target instanceof HTMLImageElement) e.target.hidden=true;
    },true);
    grid.innerHTML=order.map(id=>{
      const sc=scenes[id];
      return '<button '+attr+' data-s="'+id+'"><img alt="" decoding="async" src="'+XF.esc(sc.art?.src || "img/scenes/"+id+".webp")+'" style="object-position:'+
        (sc.art?.focus??.5)*100+'% 50%">'+check+'<b>'+XF.esc(sc.name)+'</b></button>';
    }).join("")+'<button '+attr+' data-s="auto">'+clock+'<b>随时间切换</b><span class="auto-name"></span>'+check+'</button>';
  }
  function paintClock() {
    const auto=grid.querySelector(".auto-name");
    if (!auto) return;
    const label="此刻 · "+scenes[visible(dailyCycle().now)].name;
    if (auto.textContent!==label) auto.textContent=label;
  }
  function paintScenes() {
    const sc=scenes[target()];
    paintClock();
    dial.innerHTML=sc.icon+'<span class="nm">'+XF.esc(sc.name)+'</span>'+
      (selected==="auto"?'<span class="auto">自动</span>':"")+caret;
    dial.setAttribute("aria-label","场景与设置，当前为"+sc.name+(selected==="auto"?"，自动切换":""));
    for (const option of grid.children) {
      const active=option.dataset.s===selected;
      option.setAttribute("aria-checked", String(active));
      option.tabIndex=active ? 0 : -1;
    }
    hint();
  }
  function select(key) {
    selected=key;
    if (key==="auto") automatic=dailyCycle().now;
    if(location.protocol!=="file:" && new URLSearchParams(location.search).has("scene")) {
      const url=new URL(location.href);
      url.searchParams.delete("scene");
      history.replaceState(history.state,"",url);
    }
    state.scene=key;
    LP.save();
    S.setScene(scenes[target()]);
    paintScenes();
  }
  function advance(by) {
    const index=order.indexOf(target());
    select(order[(index+by+order.length)%order.length]);
  }
  function setOpen(on, restore=false) {
    gallery.hidden=!on;
    dial.setAttribute("aria-expanded",String(on));
    if (on) {
      buildGallery(); paintScenes();
      gallery.scrollTop=0;
      grid.querySelector('[aria-checked="true"]').focus({preventScroll:true});
    } else {
      if (restore) dial.focus({preventScroll:true});
      if (selected==="auto" && automatic!==dailyCycle().now) recalc();
    }
  }
  function radioKeys(box,cols) {
    box.addEventListener("keydown",event=>{
      const items=Array.from(box.children), i=items.indexOf(document.activeElement);
      if(i<0) return;
      const steps={ArrowRight:1,ArrowLeft:-1,ArrowDown:cols,ArrowUp:-cols,Home:-i,End:items.length-1-i};
      if (!Object.hasOwn(steps,event.key)) return;
      event.preventDefault();
      const next=items[LP.u.clamp(i+steps[event.key],0,items.length-1)];
      for(const item of items) item.tabIndex=item===next?0:-1;
      next.focus();
    });
  }
  radioKeys(grid,3); radioKeys(pace,1);
  dial.onclick=()=>setOpen(gallery.hidden);
  $("previous-scene").onclick=()=>advance(-1);
  $("next-scene").onclick=()=>advance(1);
  $("close-gallery").onclick=()=>setOpen(false,true);
  grid.addEventListener("click",e=>{
    const b=e.target.closest("[data-s]");
    if(!b) return;
    select(b.dataset.s);
    if (innerWidth<=760) setOpen(false,true);
  });
  // 切出公路时车库收起，面板会移到静止的鼠标下。仅在主动移动时改写当前选景提示。
  for(const type of ["pointermove","focusin"]) grid.addEventListener(type,e=>{
    if (type==="pointermove" && (e.pointerType==="touch" || !e.movementX && !e.movementY)) return;
    const b=e.target.closest("[data-s]");
    if (b) hint(b.dataset.s);
  });
  grid.addEventListener("pointerleave",()=>hint());
  document.addEventListener("click",e=>{
    const path=e.composedPath();
    if (gallery.hidden || path.includes(gallery) || path.includes(dial)) return;
    setOpen(false);
  });
  gallery.addEventListener("focusout",e=>{
    if(e.relatedTarget && !gallery.contains(e.relatedTarget) && e.relatedTarget!==dial) setOpen(false);
  });
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape" && !gallery.hidden) {e.preventDefault();setOpen(false,true); return;}
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.isComposing || !gallery.hidden ||
        e.target.closest('input,button[role="radio"],textarea,select,[contenteditable],dialog,.chat-panel') ||
        document.querySelector("dialog[open]")) return;
    if(e.key==="[") {e.preventDefault();advance(-1);}
    if(e.key==="]") {e.preventDefault();advance(1);}
  });

  // 时段变化不能打断正在驾驶、穿环或等鱼上钩的人，也不能收起正在操作的车库。
  function recalc() {
    if (document.hidden) return;
    if (!gallery.hidden) {
      paintClock();
      if ((document.activeElement?.dataset.s || selected)==="auto") hint("auto");
      return;
    }
    if (selected==="auto" && !document.body.classList.contains("zen") && !S.scene?.playing) {
      automatic=dailyCycle().now;
      if (S.scene?.id!==target()) S.setScene(scenes[target()]);
    }
  }
  function scheduleNextMinute() {
    setTimeout(()=>{recalc();scheduleNextMinute();}, 60100-Date.now()%60000);
  }
  scheduleNextMinute();
  document.addEventListener("visibilitychange",recalc);
  window.addEventListener("pageshow",e=>{if (e.persisted) recalc();});
  S.on("zen",on=>{if (!on) recalc();});
  S.on("actionlabel",()=>{if (!S.scene?.playing && selected==="auto") queueMicrotask(recalc);});
  S.on("scene",paintScenes);
  S.on("sceneerror",()=>{
    selected=S.scene.id; state.scene=selected; LP.save(); paintScenes();
    LP.toast("场景暂时无法载入，保留当前画面");
  });

  pace.innerHTML=Object.entries(LP.PACES).map(([key,p])=>
    '<button type="button" role="radio" data-p="'+key+'">'+p.label+'</button>').join("");
  function paintPace() {
    for(const b of pace.children) {
      const on=state.pace===b.dataset.p;
      b.tabIndex=on?0:-1;
      b.classList.toggle("on",on);
      b.setAttribute("aria-checked",String(on));
    }
    $("hud-pace-hint").textContent=dispatch ? LP.dispatch.paceHint() : LP.PACES[state.pace].hint;
  }
  pace.addEventListener("click",e=>{
    if (e.target.dataset.p) {LP.ideas.setPace(e.target.dataset.p); paintPace(); if (dispatch) LP.dispatch.paceChanged();}
  });
  chime.onclick=()=>{LP.ideas.setSound(!state.sound); chime.setAttribute("aria-checked",String(state.sound));};
  motion.onclick=()=>{state.still=!S.reduceMotion; LP.save(); S.setMotion(!state.still);};
  S.on("motion",on=>{motion.setAttribute("aria-checked",String(on));hint();});
  chime.setAttribute("aria-checked",String(!!state.sound));
  motion.setAttribute("aria-checked",String(!S.reduceMotion));

  XF.chatOffsetRight=()=>document.body.classList.contains("rail-open") && innerWidth>=760 ? $("lp-rail").offsetWidth+24 : 0;
  XF.agent.register("index.html",{getState:()=>({scene:S.scene?.id,...(dispatch ? LP.dispatch.context() : {sales:true,ideas_today:LP.ideas.count})})});
  paintScenes(); paintPace();
  LP.ideas.init(dispatch);
  if (dispatch) LP.dispatch.init(boot);
  S.setScene(scenes[target()],true);
  document.dispatchEvent(new Event("xf:ready"));
})();
