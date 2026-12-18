/* 各场景独立合成环境声。第一次点击后才创建音频上下文，切景交叉淡化，
 * 切到后台停止声源与计时器，场景之间只共享一份立体声噪声。 */
(() => {
  "use strict";
  const S=LP.stage, $=id=>document.getElementById(id);
  const button=$("ambience"), level=$("ambient-level"), output=$("level-value");
  let ac, master, noise, mix, active=false, suspendTimer, token=0;
  const profiles={
    moon:   {name:"月下湖浪", air:952, bands:[[360,.092,.78,.102],[1110,.018,.4,.16]]},
    road:   {name:"峡谷风声", air:625, bands:[[188,.102,.28,.085],[480,.026,.24,.14]], tones:[53,79.5]},
    lantern:{name:"水巷风铃", air:610, bands:[[320,.044,.55,.105],[1260,.024,.38,.14]], bell:[523.25,659.26,783.99,987.77]},
    space:  {name:"星舰低鸣", air:1385, bands:[[180,.052,.55,.064],[720,.006,.48,.072]], tones:[55,82.4,110.28,164.8]},
    forest: {name:"林间鸟鸣", air:1475, bands:[[314,.073,.4,.135],[2150,.021,.55,.17]]},
    lake:   {name:"夜泊轻浪", air:480, bands:[[274,.078,.68,.093],[765,.026,.53,.16]], bell:[293.66,440,587.33]}
  };
  level.value=String(Number.isFinite(LP.state.volume) ? LP.state.volume : 55);
  function paint() {
    output.value=level.value+"%";
    button.setAttribute("aria-pressed", String(active));
    const label=(active?"关闭":"开启")+profiles[S.scene.id].name;
    button.title=label;
    button.setAttribute("aria-label",label);
  }
  function create() {
    ac=new (window.AudioContext||window.webkitAudioContext)();
    master=ac.createGain();
    master.gain.value=0;
    master.connect(ac.destination);
    noise=ac.createBuffer(2,ac.sampleRate*8,ac.sampleRate);
    for(let i=0;i<2;i++) {
      const a=noise.getChannelData(i);
      // 低频为主的平稳噪声，首尾有短交叉过渡，消除循环接缝。
      let low=0;
      for(let j=0;j<a.length;j++) {
        const white=Math.random()*2-1;
        low=low*.969+white*.031;
        a[j]=2.86*low+white*.13;
      }
      const seam=700;
      for(let j=0;j<seam;j++) a[j]=LP.u.lerp(a[a.length-1],a[j],j/seam);
    }
  }
  // 最多保留一个正在淡出的场景。切后台时即刻释放，不等待被冻结的定时器。
  let fading;
  function dispose(group) {
    if (!group) return;
    clearTimeout(group.tail);
    group.bus.disconnect();
    for(const voice of group.voices) {
      voice.onended=null;
      voice.stop();
      voice.disconnect();
    }
    group.voices.clear();
    if(fading===group) fading=null;
  }
  function retire(immediate=false) {
    dispose(fading);
    if(!mix) return;
    const group=mix;
    mix=null;
    clearTimeout(group.timer);
    clearInterval(group.drive);
    if(immediate) { dispose(group);return; }
    fading=group;
    group.bus.gain.setTargetAtTime(0,ac.currentTime,.069);
    group.tail=setTimeout(()=>dispose(group),390);
  }

  function start(id) {
    if (mix?.id===id) return;
    retire();
    const spec=profiles[id], bus=ac.createGain();
    const group=mix={id,bus,voices:new Set()};
    bus.connect(master);
    bus.gain.value=0;
    bus.gain.setTargetAtTime(1,ac.currentTime,.21);
    function hold(node) {
      group.voices.add(node);
      node.onended=()=>{node.disconnect();group.voices.delete(node);};
      return node;
    }
    function modulate(param,hz,depth,phase) {
      const vib=hold(ac.createOscillator()), gain=ac.createGain();
      vib.frequency.value=hz;
      gain.gain.value=depth;
      vib.connect(gain).connect(param);
      vib.start(ac.currentTime+phase);
    }
    const {rand,clamp}=LP.u;

    // 仅在短音效后加一次暗一点的空间反射，环境底噪保持干净。没有反馈回路。
    const reflection=ac.createDelay(.3), damp=ac.createBiquadFilter(), wet=ac.createGain();
    reflection.delayTime.value=({road:.172,moon:.132,space:.094})[id]||.067;
    damp.frequency.value=1640; wet.gain.value=id==="road"?.19:.12;
    reflection.connect(damp).connect(wet).connect(bus);
    function sound(source,delay,duration,peak,pan,attack,holdRatio=0) {
      const env=ac.createGain(), at=ac.currentTime+delay;
      const rise=Math.min(attack,duration*.45);
      env.gain.setValueAtTime(0,at);
      env.gain.linearRampToValueAtTime(peak,at+rise);
      if(holdRatio) env.gain.setValueAtTime(peak,at+Math.max(rise,duration*holdRatio));
      env.gain.exponentialRampToValueAtTime(peak*.004,at+duration);
      env.gain.linearRampToValueAtTime(0,at+duration+.008);
      source.connect(env);
      let out=env;
      if (ac.createStereoPanner) {
        out=ac.createStereoPanner();
        out.pan.value=clamp(pan,-.95,.95);
        env.connect(out);
      }
      out.connect(bus); out.connect(reflection);
      return at;
    }
    function note(pitch,end,delay,duration,peak,pan,attack=.016,sustain=0) {
      const osc=hold(ac.createOscillator());
      const at=sound(osc,delay,duration,peak,pan,attack,sustain);
      osc.frequency.setValueAtTime(pitch,at);
      osc.frequency.exponentialRampToValueAtTime(end,at+duration*.8);
      osc.start(at);osc.stop(at+duration+.012);
    }
    function rustle(hz,end,delay,duration,level,pan,attack=.03) {
      const src=hold(ac.createBufferSource()), filter=ac.createBiquadFilter();
      src.buffer=noise; filter.type="bandpass"; filter.Q.value=.72;
      src.connect(filter);
      const at=sound(filter,delay,duration,level,pan,attack);
      filter.frequency.setValueAtTime(hz,at);
      filter.frequency.exponentialRampToValueAtTime(end,at+duration*.75);
      src.start(at,rand(0,6),duration+.012);
    }
    const bell=(f,delay,level,pan)=>{
      note(f,f,delay,2.46,level,pan);
      note(f*2.004,f*2,delay+.008,1.19,level*.22,pan);
    };
    const water=(pan,force)=>{
      rustle(870,224,0,.7,force*.43,pan,.052);
      rustle(2360,870,.045,.59,force*.32,pan*.7,.035);
      for(let i=0;i<5;i++){
        const hz=rand(330,930);
        note(hz,hz*1.9,.082+i*.046+rand(0,.038),.105,force*.015,pan+rand(-.27,.27),.008);
      }
    };

    // 每层有独立的滚降频率与起伏周期。速度额外控制行进产生的风声和引擎，停下后只剩驻留声。
    const moving=ac.createGain();
    moving.gain.value=0; moving.connect(bus);
    function band(target,freq,volume,depth,hz) {
      const player=hold(ac.createBufferSource()), filter=ac.createBiquadFilter(), gain=ac.createGain();
      player.buffer=noise; player.loop=true;
      filter.type="lowpass"; filter.frequency.value=freq; filter.Q.value=-2;
      gain.gain.value=volume;
      player.connect(filter).connect(gain).connect(target);
      modulate(filter.frequency,hz,freq*depth*.64,.31);
      modulate(gain.gain,hz*.91,volume*depth,0);
      player.start(0,rand(0,7));
      return filter.frequency;
    }
    for(const layer of spec.bands) band(bus,...layer);
    const movingFreq=band(moving,spec.air,.059,.28,.35);
    const tones=(spec.tones||[]).map((freq,index)=>{
      const osc=hold(ac.createOscillator()), volume=ac.createGain();
      osc.frequency.value=freq;
      volume.gain.value=.016/(index+1);
      osc.connect(volume).connect(bus);
      modulate(volume.gain,.072+index*.04,volume.gain.value*.62,.2);
      osc.start();
      return osc.frequency;
    });

    let lastSpeed=-1, lastStep, lastAction=-1, cast, wetPaddle=false;
    const drive=()=>{
      if (mix!==group) return;
      const speed=S.reduceMotion||S.paused||document.documentElement.classList.contains("drill-lock")
        ? 0 : clamp(S.view.speed,0,2.4);
      if(Math.abs(speed-lastSpeed)>.025 || (speed===0 && lastSpeed!==0)) {
        lastSpeed=speed;
        const now=ac.currentTime;
        moving.gain.setTargetAtTime(speed*.54,now,.116);
        movingFreq.setTargetAtTime(spec.air*(.6+.44*speed),now,.15);
        tones.forEach((param,i)=>param.setTargetAtTime(
          spec.tones[i]*(1+speed*(id==="road"?.35:.085)),now,.17));
      }
      if(id==="moon") {
        // 自动划行的桨尖碰水时轻响。手动划桨已有单独的入水声。
        const down=S.scene.phase>.30 && S.scene.phase<.665;
        if(down && !wetPaddle && speed>.1 && ac.currentTime-lastAction>.48) {
          const side=S.scene.paddleSide*.55;
          rustle(985,317,0,.48,.11,side,.095);
          rustle(433,1040,.10,.66,.064,side*.62,.137);
        }
        wetPaddle=down;
        return;
      }
      if (id!=="forest" && id!=="lantern") return;
      // 用实际步态落脚，减速或揭晓点子时与场景保持同相位。
      const step=Math.floor(S.scene.step+.2);
      if(speed>.10 && lastStep!=null && step!==lastStep) {
        const side=step%2 ? -.24:.24;
        const level=rand(.78,1.06)*Math.min(1.12,.58+speed*.28);
        if(id==="forest") {
          rustle(530,122,0,.23,level*.18,side,.017);
          rustle(2600,790,.034,.31,level*.087,side,.037);
        } else {
          note(169,76,0,.108,level*.018,side,.006);
          rustle(780,242,.016,.20,level*.13,side,.016);
        }
      }
      lastStep=step;
    };
    drive();
    group.drive=setInterval(drive,74);

    const play=()=>{
      if (mix!==group) return;
      const pan=rand(-.73,.73);
      if(id==="forest") {
        const pitch=rand(1650,2320);
        note(pitch,pitch*1.35,0,.21,.012,pan);
        note(pitch*1.37,pitch*.84,.2,.34,.010,pan);
        if(Math.random()>.48) note(pitch*.92,pitch*1.23,.64,.175,.009,pan);
      } else if (spec.bell) {
        const pitch=spec.bell[Math.floor(Math.random()*spec.bell.length)];
        bell(pitch,0,.018,pan);
        if(id==="lantern") note(pitch*1.5,pitch*1.5,rand(.16,.54),2.4,.009,pan*.6);
      }
      group.timer=setTimeout(play,rand(7400,16100));
    };
    if(spec.bell || id==="forest") group.timer=setTimeout(play,1700);

    group.action=(x=S.W*.5)=>{
      const now=ac.currentTime;
      if(id==="lake" && (S.scene.angler?.phase!=="casting" || cast===S.scene.angler))return;
      if(now-lastAction<(id==="space"?.63:.245))return;
      lastAction=now;
      const pan=id==="moon" ? S.scene.paddleSide*.58 : clamp((x/S.W-.5)*1.42,-.74,.74);
      switch(id) {
        case "road":
          // 双音喇叭的轻微下滑音和谷壁反射。
          for(const f of [350,440]) {
            note(f*1.012,f,0,.42,.043,pan*.4,.022,.46);
            note(f*2.007,f*2,0,.36,.012,pan*.4,.019,.46);
          }
          break;
        case "forest": {
          const pitch=rand(1450,1880);
          for(let i=0;i<5;i++) {
            rustle(1300,440,.103*i,.176,.16-i*.016,pan*(1-i*.49),.035);
          }
          note(pitch,pitch*1.54,.055,.24,.022,pan,.028,.40);
          note(pitch*1.46,pitch*.84,.215,.31,.017,pan*.56,.021,.32);
          note(pitch*.9,pitch*1.24,.53,.22,.014,-pan,.017,.28);
          break;
        }
        case "lantern":
          rustle(340,1840,0,.68,.178,pan,.18);
          bell(523.25,0,.026,pan);
          bell(783.99,.177,.021,pan*.63);
          break;
        case "space":
          rustle(210,2900,0,.87,.227,pan,.321);
          note(78,590,0,.79,.055,pan*.4,.27);
          note(156,880,.02,.89,.023,pan,.26);
          rustle(1840,94,.284,1.12,.243,-pan,.07);
          note(135,51,.33,1.18,.061,0,.049);
          break;
        case "moon":
          note(187,106,0,.19,.024,pan,.009);
          water(pan,.78);
          rustle(420,1320,.16,.91,.138,-pan*.5,.16);
          break;
        case "lake":
          cast=S.scene.angler;
          rustle(660,3670,0,.46,.24,pan*.35,.12);
          rustle(2100,540,.127,.51,.153,pan,.088);
          note(270,960,.02,.28,.017,pan,.048);
          break;
      }
    };
    const fishAt={};
    if(id==="lake")group.fish=kind=>{
      if(ac.currentTime-(fishAt[kind]??-1)<(kind==="reel"?.115:.245))return;
      fishAt[kind]=ac.currentTime;
      const x=S.scene.floatAt?.x??S.W*.5;
      const pan=clamp((x/S.W-.5)*1.42,-.72,.72);
      switch(kind) {
        case "pet":
          note(357,558,0,.24,.033,-.38,.053,.63);
          note(558,322,.174,.48,.029,-.38,.025,.39);
          note(1116,644,.174,.398,.008,-.38,.035,.32);
          break;
        case "reel":
          rustle(1650,725,0,.25,.136,.24,.026);
          for(let i=0;i<5;i++)note(815-i*34,351,i*.029,.047,.018,.23,.003);
          break;
        case "splash":water(pan,.75); break;
        case "bite":
          bell(880,0,.042,pan); bell(1174.66,.145,.034,pan); break;
        case "win":
          [440,659.26,880,1108.73].forEach((f,i)=>bell(f,i*.116,.035-i*.003,pan*(1-i*.25)));
          break;
      }
    };
  }
  async function set(on,visible=!document.hidden) {
    active=on;
    const request=++token;
    paint();
    clearTimeout(suspendTimer);
    try {
      if(active && visible) {
        if (!ac) create();
        if (ac.state!=="running") await ac.resume();
        if (request!==token) return;
        start(S.scene.id);
        master.gain.setTargetAtTime(Number(level.value)/100,ac.currentTime,.13);
      } else if(ac) {
        master.gain.setTargetAtTime(0,ac.currentTime,.055);
        retire(!visible);
        if(!visible) await ac.suspend();
        else suspendTimer=setTimeout(()=>{
          if(!active) ac.suspend().catch(()=>{});
        },430);
      }
    } catch {
      if(request!==token)return;
      active=false;
      retire(true); paint();
      LP.toast("当前设备不支持环境声");
    }
  }
  button.onclick=()=>{
    if (!active && !Number(level.value)) {level.value="55"; LP.state.volume=55; LP.save();}
    set(!active);
  };
  level.addEventListener("input",()=>{
    LP.state.volume=Number(level.value); LP.save();
    set(LP.state.volume>0);
  });
  S.on("scene",()=>{paint(); if(active) set(true);});
  S.on("action",(id,x)=>{
    if(active && !document.hidden && mix?.id===id)mix.action(x);
  });
  S.on("lakeSound",kind=>{
    if(active && !document.hidden && mix?.id==="lake")mix.fish(kind);
  });
  S.on("visibility",visible=>{if(active || !visible)set(active,visible);});
  window.addEventListener("pagehide",()=>set(active,false));
  window.addEventListener("pageshow",()=>{if(active)set(true);});
  paint();
})();
