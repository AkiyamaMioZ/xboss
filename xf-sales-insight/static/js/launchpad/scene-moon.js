/* 月映雪峰。背景始终是原画。星光、月影和流星用画布独立绘制，飞鸟在独立的 Three.js 透视场景中飞行。 */
(() => {
  const {stage:S,u:U} = LP;
  const sky = document.getElementById("skyline");
  const depth = document.getElementById("depth");
  let frame, gl, loading = false;
  const rand = U.rng(19);
  const stars = Array.from({length:168}, () => [rand(),rand()*.32,rand(),rand()*9]);
  const wavelets = Array.from({length:240},() => [rand()+rand()+rand()-1.5,rand(),rand()*7,rand()]);
  const rings = [];
  function fit() {
    const portrait = S.W / S.H < .98;
    const width = Math.max(S.W, S.H * (portrait ? 1.02 : 1672/941));
    const h = width*941/1672;
    const x = Math.min(0,S.W*(portrait ? .78 : .68) - width*.682);
    const y = Math.min(0,S.H*(portrait ? .206 : .305) - h*.305);
    frame = {x,y,w:width,h};
    sky.style.cssText = "width:"+width+"px;height:"+h+"px;left:"+x+"px;top:"+y+"px;";
    gl?.resize(S.W,S.H);
  }
  const scene = LP.scene({
    id:"moon", name:"月映雪峰",tagline:"月光落在雪山与帆影之间",
    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 19 10 6l5 8 3-5 5 10H2Z M7 11l3 1 2-2M13 19l3-6"/><circle cx="17" cy="5" r="2.5"/></svg>',
    init() {
      document.body.classList.add("moonlight");
      fit();
      if (S.reduceMotion || loading) return;
      loading = true;
      // 低功耗浏览器、禁用 WebGL 以及离线预览保留画布场景。
      if (location.protocol !== "file:" && depth.getContext("webgl2",{alpha:true,antialias:true})) {
        import("./gulls.js").then(({flock}) => { gl=flock(depth); gl.resize(S.W,S.H); }).catch(() => {});
      }
    },
    dispose() {
      document.body.classList.remove("moonlight"); rings.length=0;
    },
    spawn(idea) {
      const carrier = {idea,age:0,r:24,alive:true,x:S.W*.72,y:S.H*.24};
      this.carriers.push(carrier); return carrier;
    },
    update(dt,t,s,raw) {
      for (const c of this.carriers) {
        c.age += raw;
        const p = Math.min(1,c.age/2.25);
        c.x = s.W*(.95-.19*p); c.y=s.H*(.095+.15*p);
        if (p>=1 || s.reduceMotion) { c.alive=false; s.reveal(c); }
      }
      this.carriers = this.carriers.filter(c=>c.alive);
      while (rings.length && t-rings[0].ts>2.2) rings.shift();
    },
    draw(g,s) {
      g.clearRect(0,0,s.W,s.H);
      const t=s.t, {x,y,w,h}=frame;
      if (s.reduceMotion) return;
      gl?.render(t,frame);
      g.save(); g.globalCompositeOperation="lighter";
      for (const [u,v,a,p] of stars) {
        const alpha = (.46 + .31*Math.sin(t*(.57+a)+p))*(1-v*2);
        g.fillStyle="rgba(231,244,255,"+alpha+")";
        g.beginPath(); g.arc(x+u*w,y+v*h,.32+a*.79,0,Math.PI*2); g.fill();
        if (a>.9) U.glow(g,x+u*w,y+v*h,6,"#b8dfff",alpha*.63);
      }
      // 月光投影宽度随视距变化。船体所在区域不画浮光。
      for (const [dx,z,p,v] of wavelets) {
        const k=z*z, offset=dx*(.053+.109*k);
        if (Math.abs(offset)<.04 && k<.25) continue;
        const a=.51*Math.pow(Math.max(0,Math.cos(t*(.85+v)+p)),4)*(1-Math.abs(dx)*.59);
        if (a<.03) continue;
        const px=x+w*(.683+offset+.003*Math.sin(p+t*.75)), py=y+h*(.681+k*.32);
        g.fillStyle="rgba(250,192,112,"+a+")";
        g.beginPath(); g.ellipse(px,py,1+v*(4+12*k),.32+.56*k,0,0,Math.PI*2); g.fill();
      }
      U.glow(g,x+w*.7,y+h*.714,14,"#ffc67f",.55+.16*Math.sin(t*3.1),.07);
      for (const r of rings) {
        for (let n=0;n<3;n++) {
          const p=(t-r.ts-.23*n)/1.7;
          if (p<=0 || p>=1) continue;
          const radius=3+84*Math.sqrt(p);
          g.strokeStyle="rgba(255,226,191,"+((1-p)**2*.55)+")";
          g.beginPath();g.ellipse(r.x,r.y,radius,radius*.13,0,0,2*Math.PI);g.stroke();
        }
      }
      for (const c of this.carriers) {
        const dx=.105*s.W,dy=dx*(.15*s.H)/(.19*s.W);
        const tail=g.createLinearGradient(c.x,c.y,c.x+dx,c.y-dy);
        tail.addColorStop(0,"#fff5d2");tail.addColorStop(1,"#ffcb7a00");
        g.strokeStyle=tail;g.lineWidth=1.25;g.beginPath();g.moveTo(c.x,c.y);g.lineTo(c.x+dx,c.y-dy);g.stroke();
        U.glow(g,c.x,c.y,18,"#ffe4b8",1,.17);
      }
      g.restore();
    }
  });
  document.addEventListener("pointerdown",e=>{
    if (S.scene!==scene || e.target!==S.cv || e.clientY < frame.y+frame.h*.68) return;
    rings.push({x:e.clientX,y:e.clientY,ts:S.t});
    if (rings.length>8) rings.shift();
  });
})();
