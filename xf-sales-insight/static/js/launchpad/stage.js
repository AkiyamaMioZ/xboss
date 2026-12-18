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

  // ---------------------------------------------------------------- 舞台
  const S = (LP.stage = {
    cv: null, g: null, W: 0, H: 0, dpr: 1, t: 0, ts: 1, tsTarget: 1, motion: 1,
    safe: { l: 0, r: 0, t: 0, b: 0, cx: 0, cy: 0 },
    scene: null, fade: 0, fadeDir: 0, paused: false,
    fx: [], listeners: {},
  });
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionQuery.matches;
  S.motion = reduceMotion ? 0.25 : 1;
  S.reduceMotion = reduceMotion;
  S.setMotion = enabled => {
    S.reduceMotion = reduceMotion = !enabled;
    S.motion = enabled ? 1 : .25;
    S.fx.length = 0;
    S.reframe();
    S.emit("motion", enabled);
  };

  S.on = (name, fn) => { (S.listeners[name] = S.listeners[name] || []).push(fn); };
  S.emit = (name, ...args) => (S.listeners[name] || []).forEach(fn => { try { fn(...args); } catch (e) { console.error(e); } });

  const SCENES = (LP.scenes = {});
  LP.scene = def => { SCENES[def.id] = def; return def; };

  // 布局、原画与动态细节使用同一坐标系。手机的主景在上半屏，沉浸时重新取景并铺满。
  const sky = () => document.getElementById("skyline");
  let retryTimer;
  function loadArt(src, firstAttempt = true) {
    clearTimeout(retryTimer);
    const el = sky();
    el.dataset.src = src;
    el.onload = () => el.style.removeProperty("background-image");
    el.onerror = () => {
      if (S.scene?.art?.src !== src || !el.complete || el.naturalWidth) return;
      // 首屏没有可退回的旧图。保留画布互动，用暗色渐变代替破图。
      el.removeAttribute("src");
      el.style.backgroundImage = "radial-gradient(ellipse at 70% 37%, #476987, rgb(var(--panel)) 66%)";
      if (firstAttempt) retryTimer = setTimeout(retryArt, 1200);
      else LP.toast("原画暂时无法载入，重新选择当前场景可重试");
    };
    el.src = src;
  }
  function retryArt() {
    // 只重试仍在显示的场景。缩放、重新取景和失败的重试均不再触发自动请求。
    const el = sky(), src = S.scene?.art?.src;
    if (src && el.dataset.src === src && !el.hasAttribute("src")) loadArt(src, false);
  }
  function fitArt() {
    const { W, H, scene } = S, art = scene.art;
    document.body.dataset.scene = scene.id;
    if (!art) { S.frame = {x:0, y:0, w:W, h:H}; sky().removeAttribute("style"); return; }
    const portrait = W <= 760 && W < H;
    const zen = document.body.classList.contains("zen");
    const ratio = art.ratio || 1672 / 941;
    const h = Math.max(W / ratio, portrait && !zen ? H * (art.mobileH || .574) : H);
    const w = h * ratio;
    const anchor = portrait ? (zen ? (art.zenX ?? .54) : (art.mobileX ?? .72)) : (art.desktopX ?? .685);
    const x = U.clamp(W * anchor - w * art.focus, W - w, 0);
    const y = portrait && !zen ? -h * (art.mobileY || 0) : (H - h) * (art.cropY ?? .47);
    S.frame = {x,y,w,h};
    const el = sky();
    if (el.dataset.src !== art.src) loadArt(art.src);
    Object.assign(el.style, {display:"block", width:w+"px", height:h+"px", left:x+"px", top:y+"px"});
  }
  S.reframe = () => {
    if (!S.scene) return;
    fitArt();
    S.scene.init(S, true);
    S.emit("resize");
  };

  let maxDpr = Math.min(2, window.devicePixelRatio || 1);
  function resize() {
    const W = innerWidth, H = innerHeight, dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
    if (W === S.W && H === S.H && dpr === S.dpr) return;
    S.W = W; S.H = H; S.dpr = dpr;
    S.cv.width = Math.round(W * dpr); S.cv.height = Math.round(H * dpr);
    S.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    S.updateSafe();
    S.reframe();
  }
  /** 安全区：右侧点子栏展开时，场景把主体和载体放在剩余区域的中间 */
  let safeRight = 0;
  S.setSafeRight = px => { safeRight = px; S.updateSafe(); S.emit("safe"); };
  S.updateSafe = () => {
    const top = 60, bottom = S.W < 760 ? 150 : 84;
    S.safe = { l: 0, r: S.W - safeRight, t: top, b: S.H - bottom };
    S.safe.cx = (S.safe.l + S.safe.r) / 2;
    S.safe.cy = (S.safe.t + S.safe.b) / 2;
  };

  // 先在后台解码下一幅原画。连续切换时仅提交最后一次请求，失败则继续展示当前场景。
  let request = 0;
  S.setScene = async (def, instant) => {
    if (!def) return;
    const token = ++request;
    if (S.fadeDir === 1) { S._pendingSwap = null; S.fadeDir = -1; }
    if (def === S.scene) { retryArt(); return; }
    if (def.art && S.scene) {
      const preview = new Image();
      preview.src = def.art.src;
      try { await preview.decode(); }
      catch {
        if (token === request) S.emit("sceneerror", def);
        return;
      }
      if (token !== request) return;
    }
    const swap = () => {
      if (S.scene) {
        S.scene.dispose?.(S);
        S.scene.carriers = [];
      }
      S.fx.length = 0;
      slowUntil = 0;
      S.ts = 1;
      S.scene = def; def.carriers = [];
      fitArt();
      def.init(S, false);
      S.fadeDir = reduceMotion ? 0 : -1;
      S.fade = reduceMotion ? 0 : 1;
      S.emit("scene", def);
    };
    if (instant || !S.scene || reduceMotion) { swap(); return; }
    S.fadeDir = 1; S._pendingSwap = swap;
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
  const frames = [];
  function adapt(ms) {
    frames.push(ms);
    if (frames.length < 120) return;
    const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
    frames.length = 0;
    window.__lpFps = Math.round(1000 / avg);
    if (avg > 48 && !reduceMotion && maxDpr > 1) { maxDpr = maxDpr > 1.5 ? 1.5 : 1; resize(); }
  }

  let last = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (S.paused || document.documentElement.classList.contains("drill-lock")) { last = now; return; }
    // 经营摘要和设置是 HTML。背景独立限帧，减少驻留时的功耗。
    if (!S.fadeDir && now-last < (reduceMotion ? 120 : 1000/36)) return;
    const raw = last ? Math.min(reduceMotion ? .16 : .08, (now - last) / 1000) : 0.016;
    if (last && !S.fadeDir) adapt(now - last);
    last = now;
    // 揭晓时世界放慢：先快速降到 0.22，再缓缓回到正常
    S.tsTarget = now < slowUntil ? 0.22 : 1;
    S.ts += (S.tsTarget - S.ts) * Math.min(1, raw * (S.tsTarget < S.ts ? 6 : 1.4));
    const dt = raw * S.ts * S.motion;
    S.t += dt;
    const g = S.g;
    if (S.scene) {
      S.scene.update(dt, S.t, S, raw);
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
    window.addEventListener("online", retryArt);
    motionQuery.addEventListener("change", e => {
      S.setMotion(!e.matches && !LP.state.still);
    });
    document.addEventListener("visibilitychange", () => { S.paused = document.hidden; S.emit("visibility", !document.hidden); });
    canvas.addEventListener("click", e => { const c = carrierAt(e.clientX, e.clientY); if (c) S.emit("carrierclick", c); });
    canvas.addEventListener("pointermove", e => { canvas.style.cursor = carrierAt(e.clientX, e.clientY) ? "pointer" : ""; });
    requestAnimationFrame(loop);
  };
})();
