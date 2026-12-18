/* 各场景独立合成环境声。第一次点击后才创建音频上下文，切景交叉淡化，
 * 切到后台停止声源与计时器，场景之间只共享一份立体声噪声。 */
(() => {
  "use strict";
  const S=LP.stage, $=id=>document.getElementById(id);
  const button=$("ambience"), level=$("ambient-level"), output=$("level-value");
  let ac, master, noise, mix, active=false, suspendTimer, token=0;
  const profiles={
    moon:   {name:"月下湖浪", bands:[[360,.092,.78,.102],[1110,.018,.4,.16]]},
    road:   {name:"峡谷风声", bands:[[188,.102,.28,.085],[480,.026,.24,.14]], tones:[53,79.5]},
    lantern:{name:"水巷风铃", bands:[[320,.044,.55,.105],[1260,.024,.38,.14]], bell:[523.25,659.26,783.99,987.77]},
    space:  {name:"星舰低鸣", bands:[[180,.052,.55,.064],[720,.006,.48,.072]], tones:[55,82.4,110.28,164.8]},
    forest: {name:"林间鸟鸣", bands:[[314,.073,.4,.135],[2150,.021,.55,.17]]},
    lake:   {name:"夜泊轻浪", bands:[[274,.078,.68,.093],[765,.026,.53,.16]], bell:[293.66,440,587.33]}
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
  function retire() {
    if(!mix) return;
    const {bus,voices,timer}=mix;
    mix=null;
    clearTimeout(timer);
    bus.gain.setTargetAtTime(0,ac.currentTime,.13);
    for (const v of voices) v.stop(ac.currentTime+.78);
    setTimeout(()=>bus.disconnect(),830);
  }
  function start(id) {
    if (mix?.id===id) return;
    retire();
    const spec=profiles[id], bus=ac.createGain();
    const group=mix={id,bus,voices:new Set()};
    bus.connect(master);
    bus.gain.value=0;
    bus.gain.setTargetAtTime(1,ac.currentTime,.43);
    function hold(node) {
      group.voices.add(node);
      node.onended=()=>group.voices.delete(node);
      return node;
    }
    function modulate(param,hz,depth,phase) {
      const vib=hold(ac.createOscillator()), gain=ac.createGain();
      vib.frequency.value=hz;
      gain.gain.value=depth;
      vib.connect(gain).connect(param);
      vib.start(ac.currentTime+phase);
    }
    // 每层都有独立的滚降频率和起伏周期，避免始终以同一个节拍呼吸。
    for(const [freq,volume,depth,hz] of spec.bands) {
      const player=hold(ac.createBufferSource()), filter=ac.createBiquadFilter(), gain=ac.createGain();
      player.buffer=noise; player.loop=true;
      filter.type="lowpass"; filter.frequency.value=freq; filter.Q.value=-2;
      gain.gain.value=volume;
      player.connect(filter).connect(gain).connect(bus);
      modulate(filter.frequency,hz,freq*depth*.64,.31);
      modulate(gain.gain,hz*.91,volume*depth,0);
      player.start(0,Math.random()*7);
    }
    for(const [index,freq] of (spec.tones||[]).entries()) {
      const osc=hold(ac.createOscillator()), volume=ac.createGain();
      osc.frequency.value=freq;
      volume.gain.value=.016/(index+1);
      osc.connect(volume).connect(bus);
      modulate(volume.gain,.072+index*.04,volume.gain.value*.62,.2);
      osc.start();
    }
    function note(pitch,end,delay,duration,peak,pan) {
      const o=hold(ac.createOscillator()), env=ac.createGain(), at=ac.currentTime+delay;
      o.frequency.setValueAtTime(pitch,at);
      o.frequency.exponentialRampToValueAtTime(end,at+duration);
      env.gain.setValueAtTime(.000001,at);
      env.gain.exponentialRampToValueAtTime(peak,at+Math.min(.027,duration/5));
      env.gain.exponentialRampToValueAtTime(.000001,at+duration);
      o.connect(env);
      if (ac.createStereoPanner) {
        const stereo=ac.createStereoPanner(); stereo.pan.value=pan; env.connect(stereo).connect(bus);
      } else env.connect(bus);
      o.start(at); o.stop(at+duration+.1);
    }
    const uniform=LP.u.rand;
    const play=()=>{
      if (mix!==group) return;
      const pan=uniform(-.73,.73);
      if(id==="forest") {
        const pitch=uniform(1650,2320);
        note(pitch,pitch*1.35,0,.21,.013,pan);
        note(pitch*1.37,pitch*.84,.2,.34,.011,pan);
        if(Math.random()>.48) note(pitch*.92,pitch*1.23,.64,.175,.009,pan);
      } else if (spec.bell) {
        const pitch=spec.bell[Math.floor(Math.random()*spec.bell.length)];
        note(pitch,pitch,0,3.86,.018,pan);
        note(pitch*2.004,pitch*2,.012,1.72,.005,pan);
        if(id==="lantern") note(pitch*1.5,pitch*1.5,uniform(.16,.54),2.4,.009,pan*.6);
      }
      group.timer=setTimeout(play,uniform(7400,16100));
    };
    if(spec.bell || id==="forest") group.timer=setTimeout(play,1700);
  }
  async function set(on) {
    active=on;
    const request=++token;
    paint();
    clearTimeout(suspendTimer);
    try {
      if(active && !document.hidden) {
        if (!ac) create();
        if (ac.state!=="running") await ac.resume();
        if (request!==token) return;
        start(S.scene.id);
        master.gain.setTargetAtTime(Number(level.value)/100,ac.currentTime,.13);
      } else if(ac) {
        master.gain.setTargetAtTime(0,ac.currentTime,.055);
        retire();
        suspendTimer=setTimeout(()=>{ if(!active || document.hidden) ac.suspend().catch(()=>{}); },530);
      }
    } catch {
      active=false;
      retire(); paint();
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
  S.on("visibility",()=>{if(active) set(true);});
  paint();
})();
