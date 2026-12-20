/* 视角与移动输入。场景按各自的投影模型读取 S.view，不对渲染结果做平移或缩放。 */
(() => {
  "use strict";
  const {clamp}=LP.u, $=id=>document.getElementById(id);
  const commands={
    road:    ["驾驶","加速","减速","鸣笛"],
    space:   ["飞行","加速","减速","跃迁"],
    lake:    ["夜钓","靠近","后退","抛竿"]
  };
  const path=d=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
  const aim=path("M8 4H5a1 1 0 0 0-1 1v3m12-4h3a1 1 0 0 1 1 1v3M8 20H5a1 1 0 0 1-1-1v-3m12 4h3a1 1 0 0 0 1-1v-3M12 9v6m-3-3h6");
  const start=path("m8 5 11 7-11 7Z"), stop=path("M8 6v12m8-12v12");
  const drag=path("M4 8V6a2 2 0 0 1 2-2h2m8 0h2a2 2 0 0 1 2 2v2M4 16v2a2 2 0 0 0 2 2h2m8 0h2a2 2 0 0 0 2-2v-2M7 12h10m-7-3-3 3 3 3m4-6 3 3-3 3");
  const moveKeys={KeyW:"w",KeyA:"a",KeyS:"s",KeyD:"d",ArrowUp:"w",ArrowDown:"s",ArrowLeft:"a",ArrowRight:"d",
    KeyQ:"q",KeyE:"e",KeyI:"i",KeyK:"k"};
  LP.bindView=S=>{
    const V=S.view, canvas=S.cv;
    const keys=new Set(), fingers=new Map();
    let aiming=null, activity=0, jogX=0,jogY=0,joyId=null;
    let yaw=0,pitch=0,side=0, hoverX=0,hoverY=0;
    const hud=$("view-hud");
    const stick=$("move-stick");
    const held=c=>keys.has(c)||Array.from(fingers.values()).includes(c);
    const action=$("scene-action"), park=$("park"), reset=$("recenter");
    const zen=()=>document.body.classList.contains("zen");
    function free(){
      return !$("hud-pop").hidden || !$("prefs").hidden || document.querySelector("dialog[open]") ||
        (!zen() && document.querySelector(".chat-panel:not(.hidden)"));
    }
    function engage(sec=1.15) {
      S.dirty=true; activity=performance.now()+sec*1000;
    }
    function stopAiming(){
      aiming=null; canvas.classList.remove("dragging");
    }
    function liftStick() {
      joyId=null; jogX=jogY=0; stick.style.removeProperty("--jx");stick.style.removeProperty("--jy");
      stick.classList.remove("active");
    }
    function release() {
      keys.clear(); fingers.clear();stopAiming();liftStick();
      hoverX=hoverY=0;
      for(const btn of hud.querySelectorAll(".held"))btn.classList.remove("held");
      engage();
    }
    function center(instant) {
      yaw=pitch=side=hoverX=hoverY=0;
      if(instant) Object.assign(V,{yaw:0,pitch:0,side:0,throttle:0,steer:0,speed:S.reduceMotion||V.parked?0:1});
      S.emit("recenter",instant);
      engage();
    }
    function paintAction() {
      const act=S.scene?.actionLabel || (commands[S.scene?.id]||commands.road)[3];
      $("view-action").textContent=act;
      action.setAttribute("aria-label",act+"（空格）");
      action.classList.toggle("ready",!!S.scene?.ready);
    }
    function paint() {
      const spec=commands[S.scene?.id]||commands.road;
      $("view-accelerate").textContent=spec[1];
      $("view-brake").textContent=spec[2];
      paintAction();
      $("drive-title").textContent="沉浸"+spec[0];
      const touch=matchMedia("(pointer:coarse),(max-width:600px)").matches;
      const note=$("driving-note");
      if (S.reduceMotion) note.textContent="动画已关闭 · 点右上角继续";
      else if (S.scene?.id==="lake") note.textContent=touch?"轻点水面抛竿 · 浮漂下沉后点「提竿」":"点水面抛竿 · 浮漂下沉后按空格提竿";
      else if (S.scene?.id==="space") note.textContent=touch?"用摇杆对准导航环 · 轻点跃迁":"用 A 和 D 对准导航环 · 空格跃迁";
      else note.textContent=touch?"摇杆驾驶 · 拖动环视 · 轻点鸣笛":"WASD 驾驶 · 拖动环视 · 空格鸣笛";
      if(!zen()) {
        $("zen").title="沉浸"+spec[0]+"（F）";
        $("zen").setAttribute("aria-label",$("zen").title);
      }
      const paused=V.parked || S.reduceMotion;
      const fishing=S.scene?.id==="lake";
      park.innerHTML=(paused?start:stop)+'<span>'+(paused?"继续":fishing?"暂停":"停下")+'</span>';
      park.title=paused?"继续（P）":fishing?"暂停垂钓（P）":"停止前进（P）";
      park.setAttribute("aria-label",park.title);
      park.setAttribute("aria-pressed",String(paused));
      reset.innerHTML=aim+'<span>回正</span>';
      hud.hidden=!zen();
      hud.classList.toggle("stopped",paused);
    }
    function focusWorld(){
      if(!free()) canvas.focus({preventScroll:true});
    }
    function parking(){
      if(S.reduceMotion) {
        LP.state.still=false; LP.save();V.parked=false;S.setMotion(true);
      } else {
        V.parked=!V.parked; V.speed=V.parked?0:V.speed;
        if(V.parked)S.emit("park");
      }
      paint(); engage();focusWorld();
    }
    function interact(x=S.W*.58,y=S.H*.52,pressed=null) {
      const command=arguments.length===0;
      if (!S.scene || S.fadeDir>0 || free()) return;
      // 动画会在按下和松开之间继续。轻点时沿用按下的目标，已退场的载体不可重开。
      const carrier=!command && (pressed?.alive && S.scene.carriers.includes(pressed) ? pressed : S.carrierAt(x,y));
      if(carrier&&!zen()) {S.emit("carrierclick",carrier); return;}
      if(S.reduceMotion) { LP.toast("场景动画已关闭，开启后可互动");return; }
      S.scene.interact?.(x,y,S,command);
      S.emit("action",S.scene.id,x,y);
      engage();
    }
    const step=(prev,target,k,dt)=>prev+(target-prev)*(1-Math.exp(-k*dt));
    S.controls={
      active:()=>!!(keys.size||aiming||fingers.size||joyId!=null||performance.now()<activity),
      reset(){ release();center(true); },
      resume(){ if(V.parked && !S.reduceMotion) parking(); },
      tick(dt) {
        const steer=clamp(Number(held("d"))-Number(held("a"))+jogX,-1,1);
        const throttle=clamp(Number(held("w"))-Number(held("s"))+jogY,-1,1);
        const lookX=Number(held("e"))-Number(held("q"));
        const lookY=Number(held("i"))-Number(held("k"));
        if(lookX||lookY){ yaw=clamp(yaw+lookX*dt*1.8,-1,1);pitch=clamp(pitch+lookY*dt*1.8,-1,1); }
        side=clamp(side+steer*dt*1.05,-1,1);
        V.steer=step(V.steer,steer,10,dt);
        V.throttle=step(V.throttle,throttle,9,dt);
        V.yaw=step(V.yaw,clamp(yaw+hoverX,-1,1),aiming?24:9,dt);
        V.pitch=step(V.pitch,clamp(pitch+hoverY,-1,1),aiming?24:9,dt);
        V.side=step(V.side,side,8,dt);
        const base=V.parked?0:1;
        const speed=S.reduceMotion?0:throttle>0?base+(2.4-base)*throttle:base*(1+throttle);
        V.speed=step(V.speed,speed,throttle<0?6:3.9,dt);
        if(Math.abs(V.speed-speed)<.003) V.speed=speed;
      }
    };
    canvas.addEventListener("pointerdown",ev=>{
      if(ev.button!==0 || aiming || free()) return;
      focusWorld();engage();hoverX=hoverY=0;
      aiming={id:ev.pointerId,x:ev.clientX,y:ev.clientY,yaw:V.yaw,pitch:V.pitch,moved:false,
        carrier:zen()?null:S.carrierAt(ev.clientX,ev.clientY)};
      canvas.setPointerCapture(ev.pointerId);
    });
    canvas.addEventListener("pointermove",ev=>{
      if(!aiming) {
        canvas.style.cursor=S.carrierAt(ev.clientX,ev.clientY)?"pointer":"";
        if(ev.pointerType==="mouse" && !S.reduceMotion && !free()) {
          hoverX=(ev.clientX/S.W-.5)*.105;hoverY=(.5-ev.clientY/S.H)*.08;
        }
        return;
      }
      if(aiming.id!==ev.pointerId)return;
      const dx=ev.clientX-aiming.x,dy=ev.clientY-aiming.y;
      if(!aiming.moved && Math.hypot(dx,dy)<5) return;
      aiming.moved=true; canvas.classList.add("dragging");
      yaw=clamp(aiming.yaw+dx/Math.min(500,S.W*.39),-1,1);
      pitch=clamp(aiming.pitch-dy/Math.min(350,S.H*.38),-1,1);
      engage();
    });
    canvas.addEventListener("pointerleave",()=>{hoverX=hoverY=0;});
    canvas.addEventListener("pointerup",ev=>{
      if(!aiming||aiming.id!==ev.pointerId)return;
      const tap=!aiming.moved && Math.hypot(ev.clientX-aiming.x,ev.clientY-aiming.y)<6;
      const pressed=aiming.carrier;
      stopAiming();engage();
      if(tap)interact(ev.clientX,ev.clientY,pressed);
    });
    for(const type of ["lostpointercapture","pointercancel"])canvas.addEventListener(type,ev=>{
      if(aiming?.id===ev.pointerId)stopAiming();
    });
    function light(k,on){hud.querySelector('[data-move="'+k+'"]')?.classList.toggle("held",on);}
    document.addEventListener("keydown",e=>{
      if(e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey||e.isComposing||free()||
         e.target.closest("input,textarea,select,dialog,[contenteditable],.lp-rail,.chat-panel,.nav-drop"))return;
      const k=moveKeys[e.code];
      if(k) {
        if(e.target.closest('button,a') && e.code.startsWith('Arrow') && !zen())return;
        e.preventDefault();keys.add(k);light(k,true);engage();return;
      }
      if(e.repeat)return;
      switch(e.code) {
        case "KeyF":e.preventDefault();$("zen").click();break;
        case "Space":
          if(e.target.closest("a,button"))return;
          e.preventDefault();interact();break;
        case "KeyR":e.preventDefault();center(false);break;
        case "KeyP":e.preventDefault();parking();break;
      }
    });
    document.addEventListener("keyup",e=>{
      const key=moveKeys[e.code]; if(!key)return;
      keys.delete(key);light(key,held(key));engage();
    });
    window.addEventListener("blur",release);
    document.addEventListener("focusin",e=>{
      if(e.target.closest('input,textarea,select,[contenteditable],dialog,.hud-pop,.lp-rail,.settings-card'))release();
    });
    S.on("visibility",on=>{if(!on)release();});
    S.on("actionlabel",paintAction);
    S.on("scene",()=>{
      paint();
      if (zen()) {
        const tip=$("driving-note").parentElement;
        for(const a of tip.getAnimations()) { a.cancel();a.play(); }
        if (document.activeElement.closest(".turn-scene")) focusWorld();
      }
    });
    S.on("resize",paint);
    S.on("motion",paint);
    S.on("zen",on=>{release(); paint(); if(on)focusWorld();else $("zen").focus({preventScroll:true});});
    for (const id of ["ambience","previous-scene","next-scene","close-gallery"]) {
      $(id).addEventListener("click",event=>{
        if (zen() && event.detail) requestAnimationFrame(focusWorld);
      });
    }
    reset.onclick=()=>{center(false);focusWorld();};
    park.onclick=parking;
    action.onclick=()=>{focusWorld();interact();};
    for(const btn of hud.querySelectorAll("[data-move]")){
      const k=btn.dataset.move;
      btn.addEventListener("pointerdown",e=>{
        if(e.button!==0)return;
        btn.setPointerCapture(e.pointerId); fingers.set(e.pointerId,k);
        btn.classList.add("held");engage();
      });
      const up=e=>{fingers.delete(e.pointerId);light(k,held(k));engage();};
      for(const type of ["pointerup","pointercancel","lostpointercapture"])btn.addEventListener(type,up);
      btn.addEventListener("click",e=>{if(e.detail===0){
        fingers.set(-1,k); light(k,true); engage();
        setTimeout(()=>{fingers.delete(-1);light(k,false);},370);
      }focusWorld();});
    }
    function moveStick(e) {
      if(joyId!==e.pointerId)return;
      const box=stick.getBoundingClientRect(), lim=box.width*.33;
      const dx=e.clientX-box.left-box.width/2, dy=e.clientY-box.top-box.height/2;
      const norm=Math.max(lim,Math.hypot(dx,dy));
      jogX=dx/norm;jogY=-dy/norm;
      stick.style.setProperty("--jx",jogX*lim+"px"); stick.style.setProperty("--jy",-jogY*lim+"px");
      engage();
    }
    stick.addEventListener("pointerdown",e=>{
      if(joyId!=null)return;
      joyId=e.pointerId; stick.setPointerCapture(e.pointerId);
      stick.classList.add("active");moveStick(e);
    });
    stick.addEventListener("pointermove",moveStick);
    for(const type of ["pointerup","pointercancel","lostpointercapture"])stick.addEventListener(type,e=>{
      if(joyId===e.pointerId)liftStick();
    });
    $("steer-icon").innerHTML=drag;
  };
})();
