/* 启动台 · 舞台：画布、主循环、画质自适应、场景注册、揭晓事件、共用绘图工具。
 *
 * 场景（scene-*.js）只负责三件事：画风景（init / update / draw）、为一个点子生成“载体”（spawn），
 * 以及在载体最好看的那一刻调用 S.reveal(carrier)。点子从哪来、什么时候冒、冒出后去哪，由 ideas.js 决定。
 *
 * 载体约定：{ idea, x, y, r, alive, revealed }，x / y 为屏幕坐标（每帧由场景更新），r 为点击命中半径。
 */
(function () {
  "use strict";
  const LP = (window.LP = window.LP || {});

  // ---------------------------------------------------------------- 工具
  const U = (LP.u = {
    rand: (a, b) => a + Math.random() * (b - a),
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    smooth: t => t * t * (3 - 2 * t),
    easeInOut: t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    easeOut: t => 1 - Math.pow(1 - t, 3),
    /** 可复现的随机数：同一个种子每次生成同样的山、同样的树 */
    rng(seed) {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    hex(h) { const x = h.replace("#", ""); return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16)); },
    rgba(h, a) { const [r, g, b] = U.hex(h); return `rgba(${r},${g},${b},${a})`; },
    mix(a, b, t) {
      const x = U.hex(a), y = U.hex(b);
      return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
    },
  });

  // 一维 / 二维值噪声（山脊线、云、星云用）
  const PERM = new Uint8Array(512);
  (() => { const r = U.rng(7), p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]; })();
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  U.noise2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const h = (i, j) => PERM[(PERM[(xi + i) & 255] + yi + j) & 255] / 255;
    const u = fade(xf), v = fade(yf);
    return U.lerp(U.lerp(h(0, 0), h(1, 0), u), U.lerp(h(0, 1), h(1, 1), u), v);
  };
  U.fbm = (x, y, oct = 5) => { let s = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * U.noise2(x * f, y * f); n += a; a *= 0.5; f *= 2.03; } return s / n; };

  /** 离屏画布：w×h 为 CSS 像素，内部按舞台 DPR 放大 */
  U.layer = (w, h, scale) => {
    const k = scale || S.dpr, c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext("2d"); g.setTransform(k, 0, 0, k, 0, 0);
    return [c, g];
  };
  /** 光晕贴图：径向渐变只画一次，之后 drawImage 缩放，比每帧新建渐变快得多 */
  const glowCache = new Map();
  U.glowSprite = (color, core = 0) => {
    const key = color + core;
    if (glowCache.has(key)) return glowCache.get(key);
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    if (core) { gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(core, U.rgba(color, 0.9)); }
    else gr.addColorStop(0, U.rgba(color, 1));
    gr.addColorStop(0.35, U.rgba(color, 0.42)); gr.addColorStop(0.7, U.rgba(color, 0.1)); gr.addColorStop(1, U.rgba(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    glowCache.set(key, c);
    return c;
  };
  U.glow = (g, x, y, r, color, a = 1, core = 0) => {
    if (r <= 0.5 || a <= 0.003) return;
    const prev = g.globalAlpha;
    g.globalAlpha = prev * Math.min(1, a);
    g.drawImage(U.glowSprite(color, core), x - r, y - r, r * 2, r * 2);
    g.globalAlpha = prev;
  };
  U.vgrad = (g, y0, y1, stops) => {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    stops.forEach(([o, c]) => gr.addColorStop(o, c));
    return gr;
  };
  /** 山脊剪影：fbm 生成起伏，roughness 越大越陡峭 */
  U.ridge = (g, { x0 = 0, x1, base, amp, freq = 0.004, seed = 1, color, rough = 0.5, step = 4, plateau = 0 }) => {
    g.fillStyle = color; g.beginPath(); g.moveTo(x0, base + 2000);
    for (let x = x0; x <= x1 + step; x += step) {
      let n = U.fbm(x * freq + seed * 13.1, seed * 7.7, 5);
      n = Math.pow(n, 1 + rough);
      if (plateau) n = Math.min(n, plateau) + Math.max(0, n - plateau) * 0.15;  // 平顶方山
      g.lineTo(x, base - n * amp);
    }
    g.lineTo(x1 + step, base + 2000); g.closePath(); g.fill();
  };
  /** 胶片颗粒：一块随机噪点平铺，低透明度叠加，让大面积渐变不发“塑料感” */
  let grainTile = null;
  U.grain = () => {
    if (grainTile) return grainTile;
    const c = document.createElement("canvas"); c.width = c.height = 160;
    const g = c.getContext("2d"), img = g.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 22; }
    g.putImageData(img, 0, 0);
    return (grainTile = c);
  };
  U.font = (px, weight = 600) => `${weight} ${px}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif`;

  /** 镜头近端的手套以握柄为原点，前臂从手腕延伸到画面下沿。 */
  U.grip=(g,x,y,angle,k,side,warm)=>{
    if (x < -86*k || x > S.W+86*k || y>S.H+95*k || y< -130*k) return;
    g.save();g.translate(x,y);g.scale(side*k,k);
    const leather=warm?"#4d3440":"#18283c", trim=warm?"#c38b61":"#7391b5", lit=warm?"#ffbe82":"#d5ebff";
    // 按肩膀与腕骨的连线确定袖口方向，拖动视角时仍保留前臂的支撑。
    const dir=Math.atan2((S.H-y)/k+86,(side>0?S.W-x:x)/k*.63+43);
    const sleeve=g.createLinearGradient(0,-42,0,43);
    sleeve.addColorStop(0,trim);sleeve.addColorStop(.06,leather);
    sleeve.addColorStop(.39,warm?"#663e3b":"#253850");sleeve.addColorStop(.9,"#0c1424");sleeve.addColorStop(1,"#050c1a");
    g.save();g.rotate(dir);
    g.fillStyle=sleeve;g.beginPath();g.moveTo(12,-25);g.lineTo(58,-39);
    const len=2*Math.hypot(S.W,S.H)/k;
    g.bezierCurveTo(67,-42,80,-32,98,-39);
    g.quadraticCurveTo(117,-51,129,-46);g.lineTo(214,-60);
    g.lineTo(len,-128);g.lineTo(len,138);
    g.lineTo(182,66);g.quadraticCurveTo(125,62,117,49);
    g.quadraticCurveTo(80,53,55,39);g.lineTo(12,24);g.closePath();g.fill();
    g.beginPath();g.moveTo(60,-24);g.quadraticCurveTo(69,9,122,32);
    g.quadraticCurveTo(95,26,71,14);g.lineTo(88,38);g.lineTo(69,28);
    g.quadraticCurveTo(73,13,60,-24);g.fillStyle="#030a174f";g.fill();
    g.beginPath();g.moveTo(99,-38);g.quadraticCurveTo(109,-9,145,-4);
    g.lineTo(118,-8);g.quadraticCurveTo(146,13,212,26);
    g.quadraticCurveTo(135,18,113,-4);g.lineTo(117,20);g.closePath();g.fill();
    g.beginPath();g.moveTo(151,-43);g.quadraticCurveTo(190,-9,267,-4);
    g.quadraticCurveTo(190,3,151,-43);g.fillStyle="#f6d8b71c";g.fill();
    g.strokeStyle="#eeaa744a";g.lineWidth=1.2;
    g.beginPath();g.moveTo(64,-27);g.lineTo(98,-24);g.lineTo(130,-35);g.lineTo(232,-38);g.stroke();
    const band=(left,right,top,bot,c)=>{
      g.fillStyle=c;g.beginPath();g.moveTo(left,top);g.lineTo(right,top-1);
      g.quadraticCurveTo(right+10,1,right,bot+3);g.lineTo(left,bot);g.quadraticCurveTo(left+7,0,left,top);g.fill();
    };
    band(36,57,-35,34,"#0d1726");band(42,50,-35,34,"#374157");
    band(46,48,-36,34,"#df9756");band(29,37,-31,30,trim);
    g.restore();
    g.rotate(angle);
    const shape=(d,c,b,l=1)=>{
      const p=new Path2D(d);
      if(c){g.fillStyle=c;g.fill(p);}
      if(b){g.strokeStyle=b;g.lineWidth=l;g.stroke(p);}
    };
    const curve=U.vgrad(g,-31,29,[[0,trim],[.17,leather],[.58,"#111c2b"],[1,"#060d1f"]]);
    shape("M-31 -10 Q-32 -24 -14 -27 L9 -29 Q18 -29 28 -20 L41 0 Q47 22 27 29 L-21 25 Q-36 16 -31 -10Z",curve,"#061427",2);
    // 收拢的四指沿握柄排列。拇指沿虎口斜落，从虎口到腕部的方向不随手指转动。
    for(let i=0;i<4;i++){
      g.save();g.translate(-27+i*14,-3+i*1.7);g.rotate((i-2)*-.036);
      shape("M-6 17 Q-10 2 -6 -8 Q-1 -14 6 -9 Q10 -5 7 12 Q5 24 -2 21 Q-6 21 -6 17Z",
        U.vgrad(g,-12,18,[[0,trim],[.28,leather],[.65,"#263047"],[1,"#0a1425"]]),"#08111d",1.55);
      shape("M-5 -6 Q0 -10 5 -6 M-6 6 Q0 3 6 5",null,"#d5edff42",.94);
      g.restore();
    }
    shape("M28 -18 Q17 -31 -2 -30 L-25 -25 Q-40 -23 -36 -11 Q-31 -4 -17 -7 L-6 -11 Q2 -11 5 0 Q13 11 30 9 L38 5Z",
      U.vgrad(g,-31,10,[[0,trim],[.18,leather],[.48,warm?"#584049":"#2e4157"],[1,"#0c1829"]]),"#111624",1.6);
    shape("M-34 -17 Q-31 -22 -24 -22 L-4 -26 Q11 -28 20 -22",null,lit,1.13);
    shape("M-12 -24 Q-10 -16 -14 -10 M-9 -24 Q-7 -16 -11 -11",null,"#0a111e",1.25);
    shape("M8 -18 Q21 -7 24 6 L35 4 L26 -13 Q17 -23 8 -18Z",leather,"#9ba7b467",.84);
    shape("M14 -15 L21 -10 L24 -10 L20 -15Z M19 -16 L24 -11 L27 -11 L23 -16Z","#dc9254");
    g.restore();
  };

  // ---------------------------------------------------------------- 舞台
  const S = (LP.stage = {
    cv: null, g: null, W: 0, H: 0, dpr: 1, t: 0, ts: 1, tsTarget: 1, motion: 1,
    safe: { l: 0, r: 0, t: 0, b: 0, cx: 0, cy: 0 },
    scene: null, fade: 0, fadeDir: 0, paused: false,
    fx: [], listeners: {},
  });
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduceMotion=motionQuery.matches;
  S.motion=reduceMotion?0:1;
  S.reduceMotion=reduceMotion;
  S.view={yaw:0,pitch:0,side:0,steer:0,throttle:0,speed:reduceMotion?0:1,parked:false};
  S.setMotion = enabled => {
    S.reduceMotion = reduceMotion = !enabled;
    S.motion = enabled ? 1 : 0;
    S.fx.length=0;
    S.controls?.reset();
    S.dirty=true;
    S.emit("motion",enabled);
  };

  S.on = (name, fn) => { (S.listeners[name] = S.listeners[name] || []).push(fn); };
  S.emit = (name, ...args) => (S.listeners[name] || []).forEach(fn => { try { fn(...args); } catch (e) { console.error(e); } });

  const SCENES = (LP.scenes = {});
  LP.scene = def => { SCENES[def.id] = def; return def; };

  // 景深按镜头视口计算。手机启动台上半屏是一个完整的横向视野，进入沉浸后按竖屏重新投影。
  let safeRight=0;
  S.setSafeRight=px=>{
    if(safeRight===px) return;
    safeRight=px; S.updateSafe(); S.dirty=true; S.emit("safe");
  };
  S.updateSafe=()=>{
    const top=Math.min(62,S.H*.16), bottom=Math.min(70,S.H*.14);
    S.safe={l:0, r:Math.max(.52*S.W,S.W-safeRight), t:top, b:S.H-bottom};
    S.safe.cx=(S.safe.l+S.safe.r)/2;
    S.safe.cy=(S.safe.t+S.safe.b)/2;
  };

  let maxDpr=Math.min(1.75,window.devicePixelRatio||1);
  function resize() {
    const W=innerWidth, vh=innerHeight;
    S.zen=document.body.classList.contains("zen");
    S.dispatch=document.body.classList.contains("dispatch");
    S.compact=!S.zen && W<=760 && W<vh;
    const H=S.compact ? Math.round(vh*(vh<690?.451:.505)) : vh;
    const dpr=Math.min(maxDpr,window.devicePixelRatio||1,Math.sqrt(3280000/(W*H)));
    S.viewportHeight=vh;
    if (W===S.W && H===S.H && S.dpr===dpr) {S.dirty=true;return;}
    S.W=W; S.H=H; S.dpr=dpr;
    S.cv.width=Math.round(W*dpr); S.cv.height=Math.round(H*dpr);
    S.cv.style.width=W+"px"; S.cv.style.height=H+"px";
    S.g.setTransform(dpr,0,0,dpr,0,0);
    S.updateSafe();
    if(S.scene) S.scene.init(S,true);
    S.dirty=true;
    S.emit("resize");
  }
  S.reframe=resize;

  // 画廊缩略图不参与场景绘制。只有当前景持有渲染资源，连续选择以最后一次为准。
  S.setScene=(def, instant=false)=>{
    if(!def)return;
    if(S.fadeDir===1) {S._pendingSwap=null;S.fadeDir=-1;}
    if(def===S.scene)return;
    const swap=()=>{
      const old=S.scene;
      if(old) {
        old.dispose?.(S);
        old.carriers=[];
      }
      S.fx.length=0;
      slowUntil=0;
      S.ts=1;
      S.controls?.reset();
      S.scene=def; def.carriers=[];
      document.body.dataset.scene=def.id;
      S.g.setTransform(S.dpr,0,0,S.dpr,0,0);
      S.g.globalAlpha=1;
      S.g.globalCompositeOperation="source-over";
      def.init(S,false);
      S.fadeDir=reduceMotion?0:-1;
      S.fade=reduceMotion?0:1;
      S.dirty=true;
      S.emit("scene",def);
    };
    if(instant || !S.scene || reduceMotion) {swap();return;}
    S.fadeDir=1; S._pendingSwap=swap;
  };

  /** 场景在载体最好看的时刻调用：慢放一下，交给 ideas.js 收进点子栏 */
  S.reveal = carrier => {
    if (!carrier || carrier.revealed) return;
    carrier.revealed = true;
    S.slowmo(1.6);
    S.burst(carrier.x, carrier.y, carrier.color || "#ffffff");
    S.emit("reveal", carrier);
  };
  let slowUntil = 0;
  S.slowmo = sec => { if (!reduceMotion) { slowUntil = performance.now() + sec * 1000; } };

  /** 粒子迸发（屏幕坐标，所有场景共用） */
  S.burst = (x, y, color, n = 26) => {
    if (reduceMotion) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = U.rand(40, 220);
      S.fx.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 1, decay: U.rand(0.7, 1.3), r: U.rand(4, 11), color });
    }
    S.fx.push({ ring: true, x, y, life: 1, decay: 1.1, r: 6, color });
  };
  function drawFx(g, dt) {
    if (!S.fx.length) return;
    g.save(); g.globalCompositeOperation = "lighter";
    for (let i = S.fx.length - 1; i >= 0; i--) {
      const p = S.fx[i];
      p.life -= dt * p.decay;
      if (p.life <= 0) { S.fx.splice(i, 1); continue; }
      if (p.ring) {
        const k = 1 - p.life;
        g.strokeStyle = U.rgba(p.color, p.life * 0.8); g.lineWidth = 2 * p.life + 0.5;
        g.beginPath(); g.arc(p.x, p.y, p.r + k * 70, 0, Math.PI * 2); g.stroke();
        continue;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.95; p.vy = p.vy * 0.95 + 26 * dt;
      U.glow(g, p.x, p.y, p.r * p.life + 2, p.color, p.life);
    }
    g.restore();
  }

  // 点击 / 悬停载体
  function carrierAt(x, y) {
    const list = (S.scene && S.scene.carriers) || [];
    let best = null, bd = 1e9;
    for (const c of list) {
      if (!c.alive || c.x == null) continue;
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < Math.max(28, c.r || 0) && d < bd) { best = c; bd = d; }
    }
    return best;
  }

  // 画质自适应：连续掉帧就降低分辨率（高 DPI 屏先降到 1.5，再到 1）
  S.carrierAt=carrierAt;
  const frames = [];
  function adapt(ms) {
    frames.push(ms);
    if (frames.length < 120) return;
    const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
    frames.length = 0;
    window.__lpFps = Math.round(1000 / avg);
    if (avg > 43 && !reduceMotion && maxDpr > .9) {
      maxDpr=maxDpr>1.4 ? 1.25 : maxDpr>1 ? 1 : .9;
      resize();
    }
  }

  let last = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (S.paused || document.documentElement.classList.contains("drill-lock")) { last = now; return; }
    if(reduceMotion && !S.dirty && !S.fadeDir && !S.controls?.active()) { last=now;return; }
    if(!S.fadeDir && now-last<(S.zen || S.controls?.active()?14.7:29.4)) return;
    S.dirty=false;
    const raw = last ? Math.min(reduceMotion ? .16 : .08, (now - last) / 1000) : 0.016;
    if (last && !S.fadeDir) adapt(now - last);
    last = now;
    // 揭晓时世界放慢：先快速降到 0.22，再缓缓回到正常
    S.tsTarget = now < slowUntil ? 0.22 : 1;
    S.ts += (S.tsTarget - S.ts) * Math.min(1, raw * (S.tsTarget < S.ts ? 6 : 1.4));
    S.controls?.tick(raw);
    const dt = raw*S.ts*S.motion;
    S.t += dt;
    const g = S.g;
    if (S.scene) {
      S.scene.update(dt, S.t, S, raw*S.motion);
      S.scene.draw(g, S, raw);
    }
    drawFx(g, raw);
    // 场景切换的淡入淡出
    if (S.fadeDir) {
      S.fade = U.clamp(S.fade + S.fadeDir * raw * (S.fadeDir > 0 ? 4.2 : 2.6), 0, 1);
      if (S.fade >= 1 && S.fadeDir > 0) { S.fadeDir = 0; S._pendingSwap && S._pendingSwap(); S._pendingSwap = null; }
      else if (S.fade <= 0 && S.fadeDir < 0) S.fadeDir = 0;
    }
    if (S.fade > 0) { g.fillStyle = `rgba(0,0,0,${S.fade})`; g.fillRect(0, 0, S.W, S.H); }
  }

  S.init = canvas => {
    S.cv = canvas; S.g = canvas.getContext("2d");
    resize();
    window.addEventListener("resize", resize);
    LP.bindView?.(S);
    motionQuery.addEventListener("change", e => {
      S.setMotion(!e.matches && !LP.state.still);
    });
    document.addEventListener("visibilitychange", () => { S.paused = document.hidden; S.emit("visibility", !document.hidden); });
    requestAnimationFrame(loop);
  };
})();
