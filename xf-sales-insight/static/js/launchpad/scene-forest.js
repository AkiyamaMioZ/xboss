/* 智慧森林。第一人称山林步道，朝雾林冠、松针、地被和动物按景深分层。 */
(function () {
  "use strict";
  const LP = window.LP, U = LP.u;

  // 视角、漫步速度与景深参数
  const EYE = 1.58;
  const SPEED = 2.2;
  const FAR = 68;
  const HAZE_WARM = "#cfb582";
  const HAZE_COOL = "#798e75";
  const FOG_TIERS = [0, 0.24, 0.48, 0.70, 0.88];
  const TIER_SCALES = [1, 0.78, 0.56, 0.40, 0.28];

  const pathX = z => 1.42 * Math.sin(z * 0.044) + 0.74 * Math.sin(z * 0.017 + 1.15);
  const pathHalfW = z => 0.98 + 0.14 * Math.sin(z * 0.19) + 0.07 * Math.cos(z * 0.43);

  // ---------------------------------------------------------------- 工具与烘焙辅助
  const IMG = {};
  const clamp = U.clamp;
  const lerp = U.lerp;

  function sprite(w, h, draw) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    draw(c.getContext("2d"), c.width, c.height);
    return c;
  }

  /** 分级分辨率烘焙大气雾化图集，兼顾近景锐利与内存控制 */
  function bakeFogTiers(src, tiers = FOG_TIERS, scales = TIER_SCALES, coolBias = 0.62) {
    return tiers.map((f, idx) => {
      const sc = scales[idx] || 1;
      const w = Math.max(8, Math.round(src.width * sc));
      const h = Math.max(8, Math.round(src.height * sc));
      if (f <= 0 && sc === 1) return src;
      return sprite(w, h, (g, cw, ch) => {
        g.drawImage(src, 0, 0, cw, ch);
        if (f > 0) {
          g.globalCompositeOperation = "source-atop";
          const mistCol = U.mix(HAZE_COOL, HAZE_WARM, coolBias);
          g.fillStyle = U.rgba(mistCol, f * 0.86);
          g.fillRect(0, 0, cw, ch);
        }
      });
    });
  }

  /** 预烘焙无硬边接地阴影精灵（替代每帧新建椭圆路径） */
  function bakeShadowSprite() {
    return sprite(128, 64, (g, w, h) => {
      const gr = g.createRadialGradient(w * 0.5, h * 0.5, 2, w * 0.5, h * 0.5, w * 0.5);
      gr.addColorStop(0, "rgba(8,14,10,0.68)");
      gr.addColorStop(0.45, "rgba(10,16,12,0.34)");
      gr.addColorStop(0.78, "rgba(10,16,12,0.09)");
      gr.addColorStop(1, "rgba(10,16,12,0)");
      g.save();
      g.translate(w * 0.5, h * 0.5);
      g.scale(1, 0.5);
      g.translate(-w * 0.5, -h * 0.5);
      g.fillStyle = gr;
      g.fillRect(0, 0, w, w);
      g.restore();
    });
  }

  /** 绘制柔边接触阴影 */
  function drawShadow(g, x, y, rX, rY, alpha) {
    if (rX <= 1 || rY <= 0.5 || alpha <= 0.01) return;
    const prev = g.globalAlpha;
    g.globalAlpha = prev * clamp(alpha, 0, 1);
    g.drawImage(IMG.shadow, x - rX, y - rY, rX * 2, rY * 2);
    g.globalAlpha = prev;
  }

  /** 直接拉伸预烘焙光晕图绘制贴地光斑（无 save/scale/restore 开销） */
  function drawGroundGlow(g, x, y, rX, rY, color, alpha) {
    if (rX <= 1 || rY <= 0.5 || alpha <= 0.004) return;
    const prev = g.globalAlpha;
    g.globalAlpha = prev * Math.min(1, alpha);
    g.drawImage(U.glowSprite(color, 0), x - rX, y - rY, rX * 2, rY * 2);
    g.globalAlpha = prev;
  }

  /** 预烘焙无硬边斑驳树影精灵（斜向软阴影与碎斑组合，用于林地与小径交错树影，256×96） */
  function bakeShadowBandSprite() {
    return sprite(256, 96, (g, w, h) => {
      for (const [cx, cy, rx, ry, rot, a] of [
        [0.32, 0.54, 0.24, 0.30, -0.22, 0.28],
        [0.54, 0.48, 0.28, 0.34, -0.18, 0.34],
        [0.72, 0.44, 0.22, 0.26, -0.24, 0.24],
        [0.44, 0.62, 0.16, 0.20, -0.12, 0.22],
      ]) {
        g.save();
        g.translate(w * cx, h * cy);
        g.rotate(rot);
        g.scale(1, ry / rx);
        const gr = g.createRadialGradient(0, 0, 1, 0, 0, w * rx);
        gr.addColorStop(0, `rgba(9,16,12,${a})`);
        gr.addColorStop(0.55, `rgba(11,18,14,${a * 0.42})`);
        gr.addColorStop(1, "rgba(11,18,14,0)");
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, w * rx, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    });
  }

  /** 预烘焙奇迹树五瓣粉白晨花精灵（64×64） */
  function bakeBlossomSprite() {
    return sprite(64, 64, (g, w, h) => {
      const cx = w * 0.5, cy = h * 0.5;
      for (let i = 0; i < 5; i++) {
        const a = i * 1.2566 - Math.PI * 0.5;
        const px = cx + Math.cos(a) * 14.5, py = cy + Math.sin(a) * 14.5;
        const pg = g.createRadialGradient(px - 2, py - 2, 1, px, py, 15);
        pg.addColorStop(0, "#ffffff");
        pg.addColorStop(0.52, "#ffe8ef");
        pg.addColorStop(1, "#e69fb6");
        g.save();
        g.translate(px, py);
        g.rotate(a);
        g.fillStyle = pg;
        g.beginPath();
        g.moveTo(-8, 0);
        g.quadraticCurveTo(0, -10.5, 13.5, -4.2);
        g.quadraticCurveTo(16.5, 0, 13.5, 4.2);
        g.quadraticCurveTo(0, 10.5, -8, 0);
        g.fill();
        g.strokeStyle = "rgba(218,136,162,0.34)";
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(-4, 0); g.lineTo(8, 0); g.stroke();
        g.restore();
      }
      const cg = g.createRadialGradient(cx, cy, 0, cx, cy, 8);
      cg.addColorStop(0, "#fff9c8");
      cg.addColorStop(0.65, "#ffc53d");
      cg.addColorStop(1, "#c87718");
      g.fillStyle = cg;
      g.beginPath(); g.arc(cx, cy, 6.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#fff6d4";
      for (let s = 0; s < 6; s++) {
        const sa = s * 1.047 + 0.3;
        g.beginPath(); g.arc(cx + Math.cos(sa) * 7.6, cy + Math.sin(sa) * 7.6, 1.35, 0, Math.PI * 2); g.fill();
      }
    });
  }

  /** 预烘焙立体发光金果精灵（72×72，果体直径占画布 ~61%） */
  function bakeFruitSprite() {
    return sprite(72, 72, (g, w, h) => {
      const cx = w * 0.5, cy = h * 0.56, r = 22;
      // 枝柄与两片嫩叶
      g.strokeStyle = "#3c2614"; g.lineWidth = 2.8; g.lineCap = "round";
      g.beginPath(); g.moveTo(cx, cy - r * 0.78); g.quadraticCurveTo(cx - 2, cy - r * 1.28, cx - 5, cy - r * 1.42); g.stroke();
      g.fillStyle = "#5f9436";
      g.beginPath(); g.ellipse(cx + 9, cy - r * 1.08, 9.5, 4.4, -0.42, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#91c24e";
      g.beginPath(); g.ellipse(cx + 10, cy - r * 1.11, 6.8, 2.3, -0.42, 0, Math.PI * 2); g.fill();

      // 立体果实廓形（饱满梨果/苹果廓形）
      g.beginPath();
      g.moveTo(cx, cy - r * 0.84);
      g.bezierCurveTo(cx + r * 1.15, cy - r * 0.90, cx + r * 1.16, cy + r * 0.36, cx + r * 0.35, cy + r * 0.95);
      g.quadraticCurveTo(cx, cy + r * 1.08, cx - r * 0.35, cy + r * 0.95);
      g.bezierCurveTo(cx - r * 1.16, cy + r * 0.36, cx - r * 1.15, cy - r * 0.90, cx, cy - r * 0.84);
      g.closePath();

      const fg = g.createRadialGradient(cx + r * 0.28, cy - r * 0.32, 2, cx, cy, r * 1.14);
      fg.addColorStop(0, "#ffffff");
      fg.addColorStop(0.24, "#fff29e");
      fg.addColorStop(0.60, "#ffc83d");
      fg.addColorStop(0.88, "#da7716");
      fg.addColorStop(1, "#7f360a");
      g.fillStyle = fg; g.fill();

      // 底部果蒂凹陷与右上弯月形高光
      g.fillStyle = "rgba(88,42,10,0.65)";
      g.beginPath(); g.ellipse(cx, cy + r * 0.91, 3.6, 1.6, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(255,255,244,0.82)"; g.lineWidth = 2.4; g.lineCap = "round";
      g.beginPath(); g.arc(cx + 2, cy - 2, r * 0.62, -Math.PI * 0.38, -Math.PI * 0.02); g.stroke();
    });
  }

  /** 绘制带板根、纵向裂纹、细碎青苔与右侧逆光金边的树干 */
  function paintTrunk(g, r, opts) {
    const {
      x0, y0: ground, x1, y1, wBase, wTop,
      darkCol = "#1d1413", midCol = "#4b3425", litCol = "#8a623f", rimCol = "#e3b774",
      mossCol = "#335728", barkLines = 20, flare = 1.68, rimAlpha = 0.85,
    } = opts;
    const y0 = ground - wBase*.18, h = y0 - y1;
    const steps = 20;
    const leftPts = [], rightPts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = lerp(y0, y1, t);
      const cx = lerp(x0, x1, t) + Math.sin(t * Math.PI * 1.3 + r() * 0.15) * (wTop * 0.22);
      const rootFlare = Math.pow(Math.max(0, 1 - t * 3.8), 2.2) * (flare - 1) + 1;
      const hw = lerp(wBase * 0.5, wTop * 0.5, Math.pow(t, 0.72)) * rootFlare;
      leftPts.push([cx - hw, y]);
      rightPts.push([cx + hw, y]);
    }

    const grad = g.createLinearGradient(x0 - wBase, 0, x0 + wBase, 0);
    grad.addColorStop(0, darkCol);
    grad.addColorStop(0.45, midCol);
    grad.addColorStop(0.84, litCol);
    grad.addColorStop(1, rimCol);

    g.save();
    g.beginPath();
    leftPts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    for (let i = rightPts.length - 1; i >= 0; i--) g.lineTo(rightPts[i][0], rightPts[i][1]);
    g.closePath();
    g.fillStyle = grad;
    g.fill();
    g.clip();

    const ao = g.createLinearGradient(0, y0 - h * 0.18, 0, y0);
    ao.addColorStop(0, "rgba(12,18,14,0)");
    ao.addColorStop(1, "rgba(8,12,8,0.74)");
    g.fillStyle = ao;
    g.fillRect(x0 - wBase * 2, y0 - h * 0.22, wBase * 4, h * 0.24);

    g.lineCap = "round";
    for (let i = 0; i < barkLines; i++) {
      const u = (i + 0.25 + r() * 0.5) / barkLines;
      const segY0 = y1 + r() * h * 0.72;
      const segLen = h * (0.12 + r() * 0.28);
      const isRight = u > 0.62;
      g.strokeStyle = isRight ? `rgba(240,204,142,${0.24 * rimAlpha})` : "rgba(12,9,9,0.52)";
      g.lineWidth = 1.0 + r() * 1.7;
      g.beginPath();
      for (let s = 0; s <= 5; s++) {
        const st = s / 5;
        const yy = Math.min(y0, segY0 + st * segLen);
        const idx = clamp(Math.round(((y0 - yy) / h) * steps), 0, steps);
        const px = lerp(leftPts[idx][0], rightPts[idx][0], u) + (r() - 0.5) * 1.8;
        s ? g.lineTo(px, yy) : g.moveTo(px, yy);
      }
      g.stroke();
    }

    for (let m = 0; m < 4; m++) {
      const mt = 0.02 + r() * 0.24;
      const idx = clamp(Math.round(mt * steps), 0, steps);
      const mx0 = lerp(leftPts[idx][0], rightPts[idx][0], 0.06 + r() * 0.26);
      const my0 = leftPts[idx][1];
      for (let k = 0; k < 12; k++) {
        const mx = mx0 + (r() - 0.45) * wBase * 0.28;
        const my = my0 + (r() - 0.5) * h * 0.05;
        const mr = 1.2 + r() * 2.2;
        g.fillStyle = U.rgba(U.mix(mossCol, "#45682a", r() * 0.35), 0.28 + r() * 0.28);
        g.beginPath();
        g.ellipse(mx, my, mr, mr * (1.1 + r() * 0.6), (r() - 0.5) * 0.4, 0, Math.PI * 2);
        g.fill();
      }
    }

    g.strokeStyle = U.rgba(rimCol, rimAlpha);
    g.lineWidth = Math.max(1.6, wTop * 0.14);
    g.beginPath();
    rightPts.forEach(([px, py], i) => (i ? g.lineTo(px - 0.6, py) : g.moveTo(px - 0.6, py)));
    g.stroke();
    g.restore();

    g.strokeStyle = "rgba(18,14,12,0.58)";
    g.lineWidth = 1.5;
    for (let k = -1; k <= 1; k += 2) {
      g.beginPath();
      g.moveTo(x0 + k * wBase * 0.26, y0 - h * 0.09);
      g.quadraticCurveTo(x0 + k * wBase * 0.54, y0 - h * 0.02, x0 + k * wBase * 0.88, y0);
      g.stroke();
    }
    // 树根沿地表向外展开。根尖与草叶错开，避免整根树干齐平地截断。
    g.save();
    g.translate(x0,y0);
    g.scale(wBase,wBase);
    const rnd=U.rng(Math.round(wBase*230));
    for(const side of [-1,1]) {
      for(let i=0;i<3;i++) {
        const x=(.12+i*.22)*side, tip=x+side*(.18+rnd()*.74), drop=.04+rnd()*.13;
        g.fillStyle=i===2 ? "#171913" : "#262014";
        g.beginPath();
        g.moveTo(x*.67,-.58);
        g.quadraticCurveTo(x,-.03,tip,drop);
        g.quadraticCurveTo(x+.03,drop*.66,x*.46,.025);
        g.fill();
        g.strokeStyle=side===1 ? "rgba(239,186,122,.36)" : "rgba(87,91,47,.48)";
        g.lineWidth=.026;
        g.beginPath();g.moveTo(x*.67,-.56);
        g.quadraticCurveTo(x,-.03,tip,drop);
        g.stroke();
      }
      for(let i=0;i<48;i++){
        const x=side*rnd()*1.32, y=rnd()*.16;
        g.strokeStyle=rnd()<.25?"#6d8133":rnd()<.6?"#2c4617":"#12240e";
        g.lineWidth=.025;
        g.beginPath();g.moveTo(x,y);
        g.lineTo(x+(rnd()-.5)*.27,y-.04-rnd()*.21);
        g.stroke();
      }
    }
    g.restore();
  }

  /** 绘制单个针叶微簇笔触（下垂柔顺针束，用于构建带毛边的自然枝层） */
  function paintNeedleTuft(g, r, cx, cy, len, spread, angle, tone, density, lwMin, lwMax) {
    g.save();
    g.translate(cx, cy);
    g.rotate(angle);
    g.lineCap = "round";
    g.strokeStyle = tone;
    for (let i = 0; i < density; i++) {
      const f = density > 1 ? i / (density - 1) : 0.5;
      const a = (f - 0.5) * spread + (r() - 0.5) * 0.14;
      const l = len * (0.66 + r() * 0.46) * (1 - Math.abs(f - 0.5) * 0.32);
      g.lineWidth = lwMin + r() * (lwMax - lwMin);
      g.beginPath();
      g.moveTo((r() - 0.5) * 2.5, (r() - 0.5) * 1.8);
      g.quadraticCurveTo(Math.cos(a) * l * 0.52, Math.sin(a) * l * 0.52 + l * 0.10, Math.cos(a) * l, Math.sin(a) * l);
      g.stroke();
    }
    g.restore();
  }

  /** 绘制单条下垂冷杉/松树枝层（bough）：下侧偏暗、内密外疏、细小针叶毛边、枝梢晨光，绝无光秃直线 */
  function paintPineBough(g, r, sx, sy, ex, ey, padR, sidePos, light, darkMode, isCenter) {
    const segs = isCenter ? 4 : Math.max(4, Math.round(Math.hypot(ex - sx, ey - sy) / 14));
    const droop = Math.abs(sidePos) * 7 + (isCenter ? 5 : 3);
    const baseDir = isCenter
      ? Math.PI * 0.52 + sidePos * 0.25
      : (sidePos < 0 ? Math.PI * 0.78 - 0.16 * (1 - Math.abs(sidePos)) : Math.PI * 0.22 + 0.16 * (1 - Math.abs(sidePos)));

    // 分 3 遍叠绘保证整层枝叶厚实有体积：1) 下侧深暗底影  2) 中层浓郁针叶体  3) 外缘毛边针叶 + 晨光枝梢
    for (let p = 0; p < segs; p++) {
      const u = p / Math.max(1, segs - 1);
      const px = lerp(sx, ex, u) + (r() - 0.5) * 3;
      const py = lerp(sy, ey, u) + Math.sin(u * Math.PI) * droop * 0.35 + (r() - 0.5) * 2.5;
      const rad = padR * (1.05 - u * 0.38) * (0.88 + r() * 0.24);
      const shadowCol = darkMode
        ? U.mix("#06110d", "#0e2219", light * 0.4)
        : U.mix("#081711", "#142e20", light * 0.45);
      paintNeedleTuft(g, r, px, py + 3.6, rad * 1.08, 1.15, baseDir + (r() - 0.5) * 0.2, shadowCol, 10, 2.0, 3.0);
    }

    for (let p = 0; p < segs; p++) {
      const u = p / Math.max(1, segs - 1);
      const px = lerp(sx, ex, u) + (r() - 0.5) * 2.5;
      const py = lerp(sy, ey, u) + Math.sin(u * Math.PI) * droop * 0.35 - 1.0;
      const rad = padR * (1.0 - u * 0.36) * (0.86 + r() * 0.24);
      const localL = clamp(light * 0.72 + u * 0.28, 0, 1);
      const midCol = darkMode
        ? U.mix("#0d2218", "#274c31", localL)
        : U.mix("#143320", "#497933", localL);
      paintNeedleTuft(g, r, px, py, rad * 0.96, 1.05, baseDir - 0.08 + (r() - 0.5) * 0.18, midCol, 12, 1.4, 2.3);
      // 细小针叶毛边笔触沿外缘与下缘散开
      const rimCol = darkMode
        ? U.mix("#122c1f", "#335a38", localL)
        : U.mix("#1f4528", "#65933b", localL);
      paintNeedleTuft(g, r, px + Math.cos(baseDir) * rad * 0.38, py + Math.sin(baseDir) * rad * 0.38, rad * 0.72, 0.95, baseDir + (r() - 0.5) * 0.22, rimCol, 10, 0.85, 1.35);

      // 枝梢被晨光照亮
      if (!darkMode && (u > 0.35 || isCenter) && localL > 0.38) {
        const tipCol = U.mix("#7aa840", "#d4e66f", clamp((localL - 0.38) * 1.45, 0, 1));
        paintNeedleTuft(g, r, px + 2, py - 2.6, rad * 0.64, 0.88, baseDir - 0.24, tipCol, 7, 0.9, 1.45);
      } else if (darkMode && u > 0.55 && sidePos > 0.25) {
        paintNeedleTuft(g, r, px + 1.5, py - 2.0, rad * 0.52, 0.8, baseDir - 0.2, "#355d3b", 5, 0.85, 1.3);
      }
    }
  }

  /** 高精冷杉/松树精灵（280×490）：层层下垂枝层、针叶毛边、树干藏于枝隙，无任何直线贯穿 */
  function pineSprite(seed, darkMode = false) {
    const r = U.rng(seed);
    const isPine = seed === 19 || seed === 37;
    return sprite(280, 490, (g, w, h) => {
      const cx = w * 0.5;
      const tiers = isPine ? 10 : 15;
      const yBottom = isPine ? 0.62 : 0.81;

      // 1. 树冠背面深影衬底（先铺在树干之后，制造林冠深邃体积同时在枝层之间留出自然缝隙）
      for (let t = 0; t < tiers; t++) {
        const u = t / (tiers - 1);
        const ty = h * lerp(yBottom, 0.08, u) + (r() - 0.5) * 4;
        const maxR = (isPine ? lerp(112, 34, Math.pow(u, 0.72)) : lerp(118, 17, Math.pow(u, 0.85))) * (0.88 + r() * 0.2);
        const backCol = darkMode ? "#06100c" : "#0a1c14";
        for (const s of [-1, 1]) {
          const ex = cx + s * maxR * (0.72 + r() * 0.2);
          const ey = ty + (1 - u * 0.55) * 18;
          paintNeedleTuft(g, r, lerp(cx, ex, 0.58), lerp(ty, ey, 0.55) + 4, lerp(22, 10, u), 1.2, Math.PI * 0.5 + s * 0.55, backCol, 12, 2.2, 3.2);
        }
      }

      // 2. 树干（仅底部裸露及枝层缝隙间若隐若现）
      paintTrunk(g, r, {
        x0: cx, y0: h, x1: cx + (r() - 0.5) * 5, y1: h * 0.11,
        wBase: 28 + r() * 5, wTop: 3.2,
        darkCol: "#151011", midCol: darkMode ? "#2a1e19" : "#442d21",
        litCol: darkMode ? "#483428" : "#7e5638", rimCol: darkMode ? "#785d3e" : "#dfa966",
        mossCol: "#294823", barkLines: 20, flare: 1.72, rimAlpha: darkMode ? 0.32 : 0.84,
      });

      // 3. 正面与两侧层层下垂枝层（遮挡大部分树干，刻意在少数层级错开中央枝露出树干缝隙）
      for (let t = 0; t < tiers; t++) {
        const u = t / (tiers - 1);
        const ty = h * lerp(yBottom, 0.085, u) + (t % 3 === 1 ? -3 : 2) + (r() - 0.5) * 5;
        const asym = (r() - 0.45) * 10;
        const maxR = (isPine ? lerp(114, 34, Math.pow(u, 0.72)) : lerp(120, 18, Math.pow(u, 0.85))) * (0.86 + r() * 0.24);
        const droop = (1 - u * 0.52) * (isPine ? 14 : 20);
        const padR = lerp(22, 10, u);
        const gapHere = (t > 1 && t < tiers - 3 && (t % 4 === 2) && r() < 0.65);

        const boughs = u < 0.72
          ? [-0.94, -0.52, ...(gapHere ? [] : [0.02]), 0.54, 0.96]
          : [-0.74, 0.0, 0.76];

        for (const bp of boughs) {
          const sidePos = clamp(bp + (r() - 0.5) * 0.12, -1, 1);
          const isCenter = Math.abs(sidePos) < 0.2;
          const sx = cx + sidePos * maxR * 0.10;
          const sy = ty + (isCenter ? 2 : -1);
          const ex = isCenter
            ? cx + (r() - 0.5) * maxR * 0.24
            : cx + sidePos * maxR * (0.76 + r() * 0.25) + asym * 0.25;
          const ey = ty + droop * (0.35 + Math.abs(sidePos) * 0.72) + (r() - 0.5) * 5;
          const light = clamp(0.32 + sidePos * 0.38 + u * 0.24 + (isCenter ? 0.06 : 0), 0, 1);
          paintPineBough(g, r, sx, sy, ex, ey, padR, sidePos, light, darkMode, isCenter);
        }
      }

      // 4. 树梢顶冠收束针叶
      paintNeedleTuft(g, r, cx, h * 0.075, 19, 0.95, -Math.PI * 0.5, darkMode ? "#1b3624" : "#2c5429", 14, 1.3, 2.0);
      paintNeedleTuft(g, r, cx + 1.5, h * 0.065, 14, 0.75, -Math.PI * 0.45, darkMode ? "#2d5234" : "#89b848", 9, 0.9, 1.4);
    });
  }

  /** 绘制单枚具叶形特征的阔叶（橡树波裂叶 / 白桦尖菱叶 / 果树卵叶） */
  function paintTypedLeaf(g, x, y, size, ang, shape) {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.beginPath();
    if (shape === "oak") {
      // 橡树波状裂叶轮廓
      const l = size * 1.25, w = size * 0.62;
      g.moveTo(-l * 0.5, 0);
      g.quadraticCurveTo(-l * 0.25, -w * 0.78, 0, -w * 0.55);
      g.quadraticCurveTo(l * 0.22, -w * 0.95, l * 0.45, -w * 0.42);
      g.quadraticCurveTo(l * 0.68, -w * 0.18, l * 0.62, 0);
      g.quadraticCurveTo(l * 0.68, w * 0.18, l * 0.45, w * 0.42);
      g.quadraticCurveTo(l * 0.22, w * 0.95, 0, w * 0.55);
      g.quadraticCurveTo(-l * 0.25, w * 0.78, -l * 0.5, 0);
    } else if (shape === "birch") {
      // 白桦三角/菱形尖叶
      const l = size * 1.15, w = size * 0.58;
      g.moveTo(-l * 0.45, 0);
      g.quadraticCurveTo(-l * 0.1, -w * 0.95, l * 0.65, 0);
      g.quadraticCurveTo(-l * 0.1, w * 0.95, -l * 0.45, 0);
    } else {
      // 果树修长卵形尖叶
      const l = size * 1.18, w = size * 0.54;
      g.moveTo(-l * 0.48, 0);
      g.bezierCurveTo(-l * 0.15, -w * 0.85, l * 0.35, -w * 0.68, l * 0.6, 0);
      g.bezierCurveTo(l * 0.35, w * 0.68, -l * 0.15, w * 0.85, -l * 0.48, 0);
    }
    g.closePath();
    g.fill();
    g.restore();
  }

  /** 绘制破除“棉花球”感的疏密有致树枝叶簇，带边缘碎叶与透光缝隙 */
  function paintOrganicFoliage(g, r, cx, cy, rad, shape, palette, lightFactor, twigAng) {
    const [colDark, colMid, colLit] = palette;
    // 先画一点外伸细枝梢
    if (rad > 14) {
      g.strokeStyle = "#261a14";
      g.lineWidth = Math.max(1.1, rad * 0.08);
      g.lineCap = "round";
      const tx = cx + Math.cos(twigAng) * rad * 1.12, ty = cy + Math.sin(twigAng) * rad * 0.95;
      g.beginPath(); g.moveTo(cx - Math.cos(twigAng) * rad * 0.35, cy); g.lineTo(tx, ty); g.stroke();
    }
    const count = Math.round(clamp(rad * 0.85, 8, 28));
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      // 非均匀极坐标偏移：边缘碎裂、内部有零星孔隙
      const radialSpread = i > count * 0.72 ? (0.85 + r() * 0.62) : Math.pow(r(), 0.65);
      const d = radialSpread * rad;
      const lx = cx + Math.cos(a) * d * 1.24;
      const ly = cy + Math.sin(a) * d * 0.86;
      const localLit = clamp(lightFactor + (lx - cx) / (rad * 2.1) * 0.36 - (ly - cy) / (rad * 2.1) * 0.32, 0, 1);
      g.fillStyle = localLit < 0.46
        ? U.mix(colDark, colMid, localLit / 0.46)
        : U.mix(colMid, colLit, (localLit - 0.46) / 0.54);
      const sz = (i > count * 0.72 ? 2.6 + r() * 2.8 : 4.2 + r() * 4.4) * clamp(rad / 24, 0.7, 1.28);
      paintTypedLeaf(g, lx, ly, sz, a + (r() - 0.5) * 1.1, shape);
    }
  }

  /** 高精橡树精灵（300×430）：分枝亚冠 + 气隙透光 + 散落碎叶（支持背光左侧暗调版） */
  function oakSprite(seed, darkMode = false) {
    const r = U.rng(seed);
    return sprite(300, 430, (g, w, h) => {
      const cx = w * 0.5;
      // 4~5 个分离的亚树冠中心，天然形成透光空隙，绝非一团大棉花球
      const subCrowns = [
        { x: cx - 58 + (r() - 0.5) * 18, y: h * 0.34 + (r() - 0.5) * 18, spread: 42 },
        { x: cx + 62 + (r() - 0.5) * 18, y: h * 0.32 + (r() - 0.5) * 18, spread: 46 },
        { x: cx - 18 + (r() - 0.5) * 16, y: h * 0.19 + (r() - 0.5) * 14, spread: 40 },
        { x: cx + 28 + (r() - 0.5) * 16, y: h * 0.21 + (r() - 0.5) * 14, spread: 38 },
        { x: cx + (r() - 0.5) * 20, y: h * 0.39 + (r() - 0.5) * 12, spread: 34 },
      ];
      const clusters = [];
      for (const sc of subCrowns) {
        const cnt = 4 + Math.floor(r() * 3);
        for (let k = 0; k < cnt; k++) {
          const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * sc.spread;
          clusters.push({
            x: sc.x + Math.cos(a) * d * 1.15,
            y: sc.y + Math.sin(a) * d * 0.78,
            rad: 11 + r() * 24,
            ang: a,
          });
        }
      }
      // 边缘游离零碎小叶簇（打破浑圆外轮廓）
      for (let e = 0; e < 9; e++) {
        const a = -Math.PI * 0.95 + (e / 8) * Math.PI * 1.2 + (r() - 0.5) * 0.3;
        const dist = 76 + r() * 38;
        clusters.push({
          x: cx + Math.cos(a) * dist * 1.12,
          y: h * 0.29 + Math.sin(a) * dist * 0.72,
          rad: 8 + r() * 11,
          ang: a,
        });
      }
      clusters.sort((a, b) => a.y - b.y);

      const backPal = darkMode ? ["#081610", "#0e2219", "#173324"] : ["#0d2018", "#163223", "#23462d"];
      for (const cl of clusters) {
        paintOrganicFoliage(g, r, cl.x - 4, cl.y + 5, cl.rad * 0.95, "oak", backPal, 0.22, cl.ang);
      }

      paintTrunk(g, r, {
        x0: cx, y0: h, x1: cx + (r() - 0.5) * 14, y1: h * 0.36,
        wBase: 36 + r() * 7, wTop: 14,
        darkCol: "#16100f", midCol: darkMode ? "#2f2119" : "#4a3324",
        litCol: darkMode ? "#4e3829" : "#8a6240", rimCol: darkMode ? "#7f6342" : "#e3b875",
        mossCol: "#2e5226", barkLines: 22, flare: 1.75, rimAlpha: darkMode ? 0.35 : 0.85,
      });

      g.lineCap = "round";
      for (const [ang, len, lw] of [[-0.84, 102, 10], [0.80, 108, 10], [-0.40, 96, 8], [0.38, 100, 8], [-0.04, 86, 6.5]]) {
        const bx = cx + Math.sin(ang) * len, by = h * 0.43 - Math.cos(ang) * len;
        const mx = cx + Math.sin(ang * 0.7) * len * 0.52 + (r() - 0.5) * 12;
        const my = h * 0.43 - Math.cos(ang * 0.7) * len * 0.52;
        g.strokeStyle = ang > 0 ? (darkMode ? "#37271d" : "#5a3c29") : "#221612";
        g.lineWidth = lw;
        g.beginPath(); g.moveTo(cx, h * 0.45); g.quadraticCurveTo(mx, my, bx, by); g.stroke();
        if (ang > 0 && !darkMode) {
          g.strokeStyle = "rgba(235,190,120,0.48)"; g.lineWidth = 1.8;
          g.beginPath(); g.moveTo(cx + 2, h * 0.45); g.quadraticCurveTo(mx + 2, my, bx + 1.5, by); g.stroke();
        }
        for (let s = -1; s <= 1; s += 2) {
          g.strokeStyle = ang > 0 ? (darkMode ? "#2b1f17" : "#473021") : "#1c120f";
          g.lineWidth = lw * 0.45;
          g.beginPath(); g.moveTo(mx, my); g.lineTo(mx + Math.sin(ang + s * 0.48) * 40, my - Math.cos(ang + s * 0.48) * 40); g.stroke();
        }
      }

      const mainPal = darkMode
        ? ["#0e2319", "#1d422a", "#35613b"]
        : ["#163621", "#386731", "#9bc44d"];
      const hiPal = ["#598a36", "#9ac44f", "#d7e876"];
      for (const cl of clusters) {
        const lf = clamp(0.42 + (cl.x - cx) / 160 * 0.45 - (cl.y - h * 0.26) / 140 * 0.34, 0, 1);
        paintOrganicFoliage(g, r, cl.x, cl.y, cl.rad, "oak", mainPal, lf, cl.ang);
        if (!darkMode && lf > 0.62 && cl.rad > 12) {
          paintOrganicFoliage(g, r, cl.x + 6, cl.y - 4, cl.rad * 0.56, "oak", hiPal, 0.82, cl.ang);
        }
      }
    });
  }

  /** 高精白桦树精灵（240×460）：自然纸状白皮剥裂疤痕 + 细垂枝 + 轻盈疏透菱叶 */
  function birchSprite(seed) {
    const r = U.rng(seed);
    return sprite(240, 460, (g, w, h) => {
      const cx = w * 0.5, lean = (r() - 0.5) * 22;
      paintTrunk(g, r, {
        x0: cx - lean * 0.2, y0: h, x1: cx + lean, y1: h * 0.16,
        wBase: 20 + r() * 4, wTop: 6.5,
        darkCol: "#566368", midCol: "#cfc9bd", litCol: "#eee8dc", rimCol: "#ffe6ba",
        mossCol: "#3a5e2d", barkLines: 6, flare: 1.5,
      });

      // 不规则纸皮菱疤与细小横向皮孔（不画生硬黑横条）
      g.save();
      for (let i = 0; i < 24; i++) {
        const t = 0.05 + r() * 0.76;
        const y = lerp(h, h * 0.16, t), x = lerp(cx - lean * 0.2, cx + lean, t);
        const hw = lerp(10, 3.2, t);
        if (i % 4 === 0) {
          // 粗糙深色菱形节疤
          g.fillStyle = "rgba(32,29,28,0.78)";
          const sx = x + (r() - 0.5) * hw * 0.7;
          g.beginPath();
          g.moveTo(sx - hw * 0.45, y);
          g.lineTo(sx, y - 3.2);
          g.lineTo(sx + hw * 0.45, y + 0.5);
          g.lineTo(sx, y + 3.5);
          g.closePath(); g.fill();
        } else {
          // 细短皮孔刻痕
          g.strokeStyle = "rgba(42,38,36,0.58)";
          g.lineWidth = 0.9 + r() * 0.9;
          const sx = x + (r() - 0.5) * hw * 0.9, lw = hw * (0.25 + r() * 0.45);
          g.beginPath(); g.moveTo(sx - lw, y); g.lineTo(sx + lw, y + (r() - 0.5) * 1.4); g.stroke();
        }
      }
      g.restore();

      const crownX = cx + lean * 0.85;
      g.lineCap = "round";
      const twigTips = [];
      for (let b = 0; b < 10; b++) {
        const t = 0.38 + (b / 9) * 0.56;
        const sy = lerp(h, h * 0.16, t), sx = lerp(cx - lean * 0.2, cx + lean, t);
        const side = b % 2 === 0 ? 1 : -1;
        const ex = sx + side * (28 + r() * 40), ey = sy - 24 - r() * 34;
        const cpx = lerp(sx, ex, 0.42), cpy = sy - 22 - r() * 8;
        g.strokeStyle = "#5c5349"; g.lineWidth = 2.0;
        g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(cpx, cpy, ex, ey); g.stroke();
        // 下垂柔细白桦枝条
        const droopX = ex + side * (8 + r() * 14), droopY = ey + 22 + r() * 24;
        g.strokeStyle = "rgba(86,74,62,0.72)"; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(ex, ey); g.quadraticCurveTo(lerp(ex, droopX, 0.55), ey + 6, droopX, droopY); g.stroke();
        twigTips.push({ x: lerp(sx, ex, 0.48), y: lerp(sy, ey, 0.55) - 6, r: 14 + r() * 10, a: side * 0.35 });
        twigTips.push({ x: ex, y: ey, r: 16 + r() * 11, a: side * 0.4 });
        twigTips.push({ x: lerp(ex, droopX, 0.7), y: lerp(ey, droopY, 0.7), r: 12 + r() * 9, a: 1.2 });
      }
      // 树冠顶部与中段补充自然菱叶簇（保留透光间隙同时消除稀疏细棍感）
      for (let k = 0; k < 7; k++) {
        twigTips.push({ x: crownX + (r() - 0.5) * 68, y: h * (0.14 + r() * 0.22), r: 17 + r() * 11, a: (r() - 0.5) * 1.2 });
      }
      for (const tp of twigTips) {
        const lf = clamp(0.45 + (tp.x - crownX) / 105 * 0.48, 0, 1);
        paintOrganicFoliage(g, r, tp.x, tp.y, tp.r, "birch", ["#224624", "#68993c", "#dfea76"], lf, tp.a);
      }
    });
  }

  /** 独立阔叶许愿树基础树身与繁盛粉白花冠覆盖层（380×480） */
  function miracleTreeSprites(seed) {
    const r = U.rng(seed);
    const subCrowns = [
      { x: 190 - 78, y: 480 * 0.34, spread: 48 },
      { x: 190 + 78, y: 480 * 0.31, spread: 50 },
      { x: 190 - 24, y: 480 * 0.18, spread: 46 },
      { x: 190 + 36, y: 480 * 0.20, spread: 46 },
      { x: 190 + 4, y: 480 * 0.36, spread: 40 },
    ];
    const clusters = [];
    for (const sc of subCrowns) {
      for (let k = 0; k < 6; k++) {
        const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * sc.spread;
        clusters.push({ x: sc.x + Math.cos(a) * d * 1.18, y: sc.y + Math.sin(a) * d * 0.78, rad: 14 + r() * 23, ang: a });
      }
    }
    clusters.sort((a, b) => a.y - b.y);

    const tree = sprite(380, 480, (g, w, h) => {
      const cx = w * 0.5;
      for (const cl of clusters) {
        paintOrganicFoliage(g, r, cl.x - 4, cl.y + 5, cl.rad * 0.96, "fruit", ["#0e221b", "#1a3c29", "#2a5632"], 0.24, cl.ang);
      }
      paintTrunk(g, r, {
        x0: cx, y0: h, x1: cx - 4, y1: h * 0.36,
        wBase: 44, wTop: 16,
        darkCol: "#1e1312", midCol: "#563826", litCol: "#9e7046", rimCol: "#f2c57c",
        mossCol: "#3a652e", barkLines: 24, flare: 1.78,
      });
      g.lineCap = "round";
      for (const [ang, len, lw] of [[-0.88, 128, 11.5], [0.84, 134, 11.5], [-0.46, 116, 9], [0.44, 120, 9], [0.04, 102, 8]]) {
        const bx = cx + Math.sin(ang) * len, by = h * 0.44 - Math.cos(ang) * len;
        g.strokeStyle = ang > 0 ? "#6a452d" : "#2d1d17";
        g.lineWidth = lw;
        g.beginPath(); g.moveTo(cx, h * 0.46); g.quadraticCurveTo(cx + Math.sin(ang * 0.65) * len * 0.55, h * 0.44 - len * 0.35, bx, by); g.stroke();
      }
      for (const cl of clusters) {
        const lf = clamp(0.46 + (cl.x - cx) / 180 * 0.44 - (cl.y - h * 0.26) / 145 * 0.3, 0, 1);
        paintOrganicFoliage(g, r, cl.x, cl.y, cl.rad, "fruit", ["#183a22", "#3e6f34", "#add554"], lf, cl.ang);
        if (lf > 0.54 && cl.rad > 13) paintOrganicFoliage(g, r, cl.x + 6, cl.y - 4, cl.rad * 0.55, "fruit", ["#609238", "#a8cf55", "#e2eb7c"], 0.85, cl.ang);
      }
    });

    // 整冠繁盛粉白花朵覆盖层（靠近时渐显，让整棵阔叶树开满粉白色花朵）
    const br = U.rng(seed + 101);
    const bloom = sprite(380, 480, (g) => {
      const drawTinyBlossom = (bx, by, sz, rot, shade) => {
        g.save();
        g.translate(bx, by);
        g.rotate(rot);
        for (let p = 0; p < 5; p++) {
          const pa = p * 1.2566;
          g.save();
          g.rotate(pa);
          g.fillStyle = shade > 0.45 ? (p % 2 === 0 ? "#ffffff" : "#ffecf2") : (p % 2 === 0 ? "#ffe3ec" : "#f7c2d2");
          g.beginPath();
          g.ellipse(sz * 0.48, 0, sz * 0.42, sz * 0.28, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
        g.fillStyle = shade > 0.5 ? "#ffd452" : "#e39a2b";
        g.beginPath(); g.arc(0, 0, sz * 0.22, 0, Math.PI * 2); g.fill();
        g.restore();
      };

      for (const cl of clusters) {
        const count = 3 + Math.floor(br() * 3);
        for (let k = 0; k < count; k++) {
          const a = br() * Math.PI * 2, d = br() * cl.rad * 0.92;
          const bx = cl.x + Math.cos(a) * d, by = cl.y + Math.sin(a) * d * 0.82;
          const sz = 7.5 + br() * 8.5;
          const shade = clamp(0.38 + (bx - 190) / 180 * 0.42 - (by - 120) / 160 * 0.26, 0, 1);
          drawTinyBlossom(bx, by, sz, br() * 6.28, shade);
        }
      }
      // 嫩粉花苞点缀枝梢
      for (let b = 0; b < 34; b++) {
        const cl = clusters[b % clusters.length];
        const a = br() * Math.PI * 2, d = cl.rad * (0.65 + br() * 0.55);
        g.fillStyle = br() < 0.5 ? "#ffb8cd" : "#ffe6ee";
        g.beginPath();
        g.arc(cl.x + Math.cos(a) * d, cl.y + Math.sin(a) * d * 0.82, 2.2 + br() * 2.2, 0, Math.PI * 2);
        g.fill();
      }
    });

    return { tree, bloom };
  }

  /** 林下精细羽状复叶蕨类（210×134） */
  function fernSprite(seed) {
    const r = U.rng(seed);
    return sprite(210, 134, (g, w, h) => {
      const cx = w * 0.5;
      const fronds = 11;
      for (let i = 0; i < fronds; i++) {
        const f = i / (fronds - 1);
        const lean = (f - 0.5) * 164;
        const archH = 48 + (1 - Math.abs(f - 0.5) * 1.6) * 70 + r() * 10;
        const tipX = cx + lean, tipY = h - archH;
        const ctrlX = cx + lean * 0.45, ctrlY = tipY - 20;
        const lit = clamp(0.18 + f * 0.45 + (1 - Math.abs(f - 0.5) * 2) * 0.22, 0, 1);
        const stemCol = U.mix("#122917", "#4e762c", lit);
        const leafCol = U.mix("#15321b", "#406a29", lit);
        const rimCol = U.mix("#2c5424", "#83aa3d", lit);

        g.strokeStyle = stemCol; g.lineWidth = 2.1; g.lineCap = "round";
        g.beginPath(); g.moveTo(cx, h); g.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY); g.stroke();

        const pairs = 19;
        for (let p = 2; p < pairs; p++) {
          const t = p / pairs, omt = 1 - t;
          const sx = omt * omt * cx + 2 * omt * t * ctrlX + t * t * tipX;
          const sy = omt * omt * h + 2 * omt * t * ctrlY + t * t * tipY;
          const tx = 2 * omt * (ctrlX - cx) + 2 * t * (tipX - ctrlX);
          const ty = 2 * omt * (ctrlY - h) + 2 * t * (tipY - ctrlY);
          const ang = Math.atan2(ty, tx);
          const pinLen = Math.sin(t * Math.PI * 0.94) * (13.8 + r() * 3.2);
          for (const dir of [-1, 1]) {
            const pa = ang + dir * 1.15;
            const px = sx + Math.cos(pa) * pinLen, py = sy + Math.sin(pa) * pinLen;
            g.fillStyle = (dir > 0 && t > 0.38) ? rimCol : leafCol;
            g.beginPath();
            g.ellipse((sx + px) * 0.5, (sy + py) * 0.5, pinLen * 0.58, 2.6 * (1 - t * 0.42), pa, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
      for (const s of [-1, 1]) {
        g.strokeStyle = "#5c8532"; g.lineWidth = 2.0;
        g.beginPath(); g.moveTo(cx, h - 2); g.quadraticCurveTo(cx + s * 8, h - 28, cx + s * 12, h - 24); g.stroke();
        g.fillStyle = "#8cb546"; g.beginPath(); g.arc(cx + s * 11, h - 23, 2.8, 0, Math.PI * 2); g.fill();
      }
    });
  }

  /** 长满绒毛青苔的圆润林间巨石（190×132） */
  function rockSprite(seed) {
    const r = U.rng(seed);
    return sprite(190, 132, (g, w, h) => {
      const cx = w * 0.5, base = h - 6;
      const pts = [
        [cx - 76, base], [cx - 71, base - 36], [cx - 44, base - 70 - r() * 10],
        [cx + 6, base - 82 - r() * 12], [cx + 54, base - 55], [cx + 74, base - 22], [cx + 78, base],
      ];
      g.save();
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1], cur = pts[i];
        g.quadraticCurveTo(prev[0], prev[1], (prev[0] + cur[0]) * 0.5, (prev[1] + cur[1]) * 0.5);
      }
      g.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      g.closePath();

      const rg = g.createRadialGradient(cx + 22, base - 62, 10, cx - 10, base - 32, 90);
      rg.addColorStop(0, "#979680"); rg.addColorStop(0.42, "#545b56"); rg.addColorStop(0.85, "#2b3230"); rg.addColorStop(1, "#181d1c");
      g.fillStyle = rg; g.fill(); g.clip();

      for (let k = 0; k < 28; k++) {
        g.fillStyle = r() < 0.5 ? "rgba(22,26,26,0.28)" : "rgba(148,150,136,0.22)";
        g.beginPath(); g.ellipse(cx + (r() - 0.5) * 130, base - 14 - r() * 64, 5 + r() * 13, 4 + r() * 8, r() * Math.PI, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = "rgba(16,20,20,0.48)"; g.lineWidth = 1.5;
      for (let c = 0; c < 3; c++) {
        const sx = cx - 42 + r() * 76, sy = base - 65 + r() * 22;
        g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + 15, sy + 18, sx + 24, sy + 44); g.stroke();
      }

      for (let m = 0; m < 24; m++) {
        const mx = cx - 60 + r() * 112, my = base - 44 - r() * 38, mr = 6 + r() * 12;
        const lit = clamp((mx - (cx - 46)) / 110, 0, 1);
        g.fillStyle = U.mix("#1f421f", "#739c3c", lit);
        g.beginPath(); g.ellipse(mx, my, mr, mr * 0.62, (r() - 0.5) * 0.6, 0, Math.PI * 2); g.fill();
      }
      g.restore();

      g.strokeStyle = "rgba(244,208,148,0.55)"; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(cx - 10, base - 78); g.quadraticCurveTo(cx + 36, base - 72, cx + 68, base - 36); g.stroke();
    });
  }

  /** 青苔倒木与木耳菌菇（260×120）：雕塑树皮纹、自然垂覆绒苔、层级木耳 */
  function logSprite(seed) {
    const r = U.rng(seed);
    return sprite(260, 120, (g, w, h) => {
      const y = h - 14;
      g.save();
      g.beginPath();
      g.moveTo(18, y - 6);
      g.bezierCurveTo(75, y - 34, 170, y - 48, 232, y - 34);
      g.lineTo(240, y - 5);
      g.bezierCurveTo(170, y + 6, 75, y + 7, 16, y + 2);
      g.closePath();
      const lg = g.createLinearGradient(0, y - 50, 0, y + 4);
      lg.addColorStop(0, "#76573d"); lg.addColorStop(0.45, "#422c1f"); lg.addColorStop(1, "#18100d");
      g.fillStyle = lg; g.fill(); g.clip();

      // 树皮纵裂肌理
      g.strokeStyle = "rgba(18,12,9,0.55)"; g.lineWidth = 1.5;
      for (let i = 0; i < 12; i++) {
        const sy = y - 36 + i * 3.4;
        g.beginPath(); g.moveTo(22 + r() * 35, sy); g.quadraticCurveTo(130, sy - 6, 226, sy - 4); g.stroke();
      }
      // 垂覆在倒木背脊的绒毛青苔簇
      for (let i = 0; i < 24; i++) {
        const u = i / 23;
        const mx = 36 + u * 184 + (r() - 0.5) * 8;
        const my = y - 24 - Math.sin(u * Math.PI) * 14 + (r() - 0.5) * 6;
        g.fillStyle = U.mix("#1f461d", "#749e3d", clamp(u * 0.65 + r() * 0.25, 0, 1));
        g.beginPath(); g.ellipse(mx, my, 8 + r() * 8, 4.5 + r() * 3.5, (r() - 0.5) * 0.4, 0, Math.PI * 2); g.fill();
      }
      g.restore();

      // 断面年轮
      g.fillStyle = "#96724c";
      g.beginPath(); g.ellipse(235, y - 19, 13, 15, 0.1, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#563b24"; g.lineWidth = 1.2;
      for (const rad of [3.8, 7.5, 10.5]) { g.beginPath(); g.ellipse(235, y - 19, rad * 0.84, rad, 0.1, 0, Math.PI * 2); g.stroke(); }

      // 自然着生木耳层叠菌盖
      for (let k = 0; k < 4; k++) {
        const kx = 88 + k * 24, ky = y - 15 - (k % 2) * 5;
        g.fillStyle = "#8a5c37"; g.beginPath(); g.ellipse(kx, ky + 1.5, 8, 3.2, -0.08, 0, Math.PI); g.fill();
        g.fillStyle = "#d99f5c"; g.beginPath(); g.ellipse(kx, ky, 8.5, 4, -0.08, Math.PI, 0); g.fill();
        g.fillStyle = "rgba(252,231,191,0.75)"; g.beginPath(); g.ellipse(kx + 1.5, ky - 2, 4.5, 1.4, -0.08, Math.PI, 0); g.fill();
      }
    });
  }

  /** 林间蘑菇簇（130×112） */
  function mushroomSprite(seed) {
    const r = U.rng(seed);
    return sprite(130, 112, (g, w, h) => {
      const cx = w * 0.5, base = h - 6;
      for (let m = 0; m < 7; m++) {
        g.fillStyle = U.mix("#224420", "#5f8a34", r());
        g.beginPath(); g.ellipse(cx + (r() - 0.5) * 54, base - 2, 15 + r() * 10, 6 + r() * 4, 0, 0, Math.PI * 2); g.fill();
      }
      const specs = [[-20, 32, 14], [6, 52, 22], [26, 36, 15], [-5, 24, 11]];
      for (const [dx, mh, capW] of specs) {
        const mx = cx + dx, my = base - mh;
        g.strokeStyle = "#dfd2bc"; g.lineWidth = capW * 0.28; g.lineCap = "round";
        g.beginPath(); g.moveTo(mx, base); g.quadraticCurveTo(mx + dx * 0.12, base - mh * 0.5, mx, my); g.stroke();
        g.fillStyle = "#5c4330"; g.beginPath(); g.ellipse(mx, my + 2, capW * 0.92, capW * 0.26, 0, 0, Math.PI * 2); g.fill();
        const cg = g.createRadialGradient(mx + capW * 0.28, my - capW * 0.35, 2, mx, my, capW);
        cg.addColorStop(0, "#ffe8bf"); cg.addColorStop(0.45, "#d88a48"); cg.addColorStop(1, "#6b3820");
        g.fillStyle = cg; g.beginPath(); g.ellipse(mx, my, capW, capW * 0.58, 0, Math.PI, 0); g.fill();
        g.fillStyle = "rgba(255,248,232,0.78)";
        for (let s = 0; s < 4; s++) {
          g.beginPath(); g.arc(mx + (r() - 0.5) * capW * 1.1, my - capW * (0.18 + r() * 0.25), 1.3 + r() * 1.5, 0, Math.PI * 2); g.fill();
        }
      }
    });
  }

  /** 林下野花丛（140×112） */
  function wildflowerSprite(seed) {
    const r = U.rng(seed);
    return sprite(140, 112, (g, w, h) => {
      const cx = w * 0.5, base = h - 4;
      const palette = seed % 2 === 0 ? ["#dbeeff", "#9ec9f8", "#ffe47c"] : ["#fff3d8", "#ffd470", "#e69a35"];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI * 0.85 + (i / 9) * Math.PI * 0.7;
        g.strokeStyle = i > 5 ? "#578234" : "#214220"; g.lineWidth = 2.8;
        g.beginPath(); g.moveTo(cx, base); g.quadraticCurveTo(cx + Math.cos(a) * 26, base + Math.sin(a) * 30, cx + Math.cos(a) * 42, base + Math.sin(a) * 44); g.stroke();
      }
      for (let f = 0; f < 6; f++) {
        const fx = cx + (f - 2.5) * 15 + (r() - 0.5) * 8, fy = base - 36 - r() * 42;
        g.strokeStyle = "#487230"; g.lineWidth = 1.7;
        g.beginPath(); g.moveTo(cx + (f - 2.5) * 4, base); g.quadraticCurveTo(fx - 4, lerp(base, fy, 0.55), fx, fy); g.stroke();
        const pet = 5 + (f % 2);
        for (let p = 0; p < pet; p++) {
          const pa = (p / pet) * Math.PI * 2 + f;
          g.fillStyle = p % 2 ? palette[0] : palette[1];
          g.beginPath(); g.ellipse(fx + Math.cos(pa) * 5.0, fy + Math.sin(pa) * 5.0, 4.4, 2.7, pa, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = palette[2]; g.beginPath(); g.arc(fx, fy, 2.6, 0, Math.PI * 2); g.fill();
      }
    });
  }

  /** 林下草丛（150×90） */
  /** 林下精细多层次草丛（160×96，含暗部基叶、晨光叶尖与隐现小花） */
  function grassSprite(seed) {
    const r = U.rng(seed);
    return sprite(160, 96, (g, w, h) => {
      const cx = w * 0.5;
      g.lineCap = "round";
      // 底层基部腐殖阴影
      const bg = g.createRadialGradient(cx, h - 6, 4, cx, h - 6, 46);
      bg.addColorStop(0, "rgba(10,18,12,0.55)");
      bg.addColorStop(1, "rgba(10,18,12,0)");
      g.fillStyle = bg;
      g.fillRect(0, h - 30, w, 30);

      for (let i = 0; i < 28; i++) {
        const f = i / 27;
        const bx = cx + (f - 0.5) * 86 + (r() - 0.5) * 8;
        const lean = (f - 0.5) * 62 + (r() - 0.5) * 18;
        const bh = 22 + r() * 52;
        const lit = clamp(f * 0.62 + r() * 0.35, 0, 1);
        g.strokeStyle = U.mix("#102714", "#7ca63d", lit);
        g.lineWidth = 1.6 + r() * 1.4;
        g.beginPath(); g.moveTo(bx, h); g.quadraticCurveTo(bx + lean * 0.42, h - bh * 0.62, bx + lean, h - bh); g.stroke();
      }
      if (seed % 2 === 0) {
        for (let f = 0; f < 4; f++) {
          const fx = cx + (r() - 0.5) * 62, fy = h - 18 - r() * 26;
          g.fillStyle = f % 2 === 0 ? "#f8f4d8" : "#ffe074";
          g.beginPath(); g.arc(fx, fy, 2.2 + r() * 1.2, 0, Math.PI * 2); g.fill();
        }
      }
    });
  }

  /** 林地苔藓、落叶松针、碎石与微花地毯贴片（220×110，丰富层次贴地平铺） */
  function mossPatchSprite(seed) {
    const r = U.rng(seed);
    return sprite(220, 110, (g, w, h) => {
      const cx = w * 0.5, cy = h * 0.52;
      for (let i = 0; i < 18; i++) {
        const a = r() * Math.PI * 2, d = Math.pow(r(), 0.68) * 60;
        const mx = cx + Math.cos(a) * d * 1.48, my = cy + Math.sin(a) * d * 0.62;
        const mr = 15 + r() * 20;
        const gr = g.createRadialGradient(mx + 3, my - 2, 1, mx, my, mr);
        const c0 = U.mix("#132b15", "#769d38", r());
        const c1 = U.mix("#0d1d10", "#3a5a24", r());
        gr.addColorStop(0, U.rgba(c0, 0.82));
        gr.addColorStop(0.62, U.rgba(c1, 0.44));
        gr.addColorStop(1, "rgba(16,34,18,0)");
        g.save();
        g.translate(mx, my);
        g.scale(1.42, 0.64);
        g.fillStyle = gr;
        g.beginPath(); g.arc(0, 0, mr, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      // 细碎苔藓与贴地小草叶簇
      g.lineCap = "round";
      for (let i = 0; i < 20; i++) {
        const gx = 32 + r() * (w - 64), gy = 24 + r() * (h - 46);
        g.strokeStyle = U.mix("#1f441d", "#89b044", r());
        g.lineWidth = 1.2 + r() * 1.1;
        g.beginPath(); g.moveTo(gx, gy); g.quadraticCurveTo(gx + (r() - 0.5) * 10, gy - 6, gx + (r() - 0.5) * 14, gy - 8 - r() * 6); g.stroke();
      }
      // 碎石
      for (let i = 0; i < 12; i++) {
        const sx = 28 + r() * (w - 56), sy = 20 + r() * (h - 40);
        g.fillStyle = r() < 0.5 ? "rgba(62,64,58,0.82)" : "rgba(138,130,114,0.74)";
        g.beginPath(); g.ellipse(sx, sy, 2.6 + r() * 4.2, 1.5 + r() * 2.3, r() * 0.8, 0, Math.PI * 2); g.fill();
      }
      // 松针与落叶
      for (let i = 0; i < 34; i++) {
        const nx = 24 + r() * (w - 48), ny = 18 + r() * (h - 36);
        const na = (r() - 0.5) * 2.8, nl = 6 + r() * 8;
        g.strokeStyle = r() < 0.55 ? "rgba(118,72,34,0.82)" : "rgba(176,124,54,0.76)";
        g.lineWidth = 1.0 + r() * 0.7;
        g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + Math.cos(na) * nl, ny + Math.sin(na) * nl * 0.52); g.stroke();
      }
      const leafCols = ["#9c5e2c", "#cf923f", "#683e22", "#dfb150"];
      for (let i = 0; i < 15; i++) {
        const lx = 26 + r() * (w - 52), ly = 20 + r() * (h - 40);
        g.fillStyle = leafCols[Math.floor(r() * leafCols.length)];
        g.beginPath(); g.ellipse(lx, ly, 4.0 + r() * 4.4, 1.8 + r() * 1.6, (r() - 0.5) * 1.2, 0, Math.PI * 2); g.fill();
      }
      // 细小苔原野花点缀
      for (let i = 0; i < 7; i++) {
        const fx = 40 + r() * (w - 80), fy = 26 + r() * (h - 52);
        g.fillStyle = i % 3 === 0 ? "#ffe375" : (i % 2 === 0 ? "#eef5ff" : "#e3d6ff");
        g.beginPath(); g.arc(fx, fy, 1.8 + r() * 1.3, 0, Math.PI * 2); g.fill();
      }
    });
  }

  /** 林地松针腐殖土与落叶贴片（220×110） */
  function needleBedSprite(seed) {
    const r = U.rng(seed);
    return sprite(220, 110, (g, w, h) => {
      const cx = w * 0.5, cy = h * 0.52;
      for (let i = 0; i < 14; i++) {
        const a = r() * Math.PI * 2, d = Math.pow(r(), 0.72) * 58;
        const mx = cx + Math.cos(a) * d * 1.48, my = cy + Math.sin(a) * d * 0.62;
        const mr = 16 + r() * 20;
        const gr = g.createRadialGradient(mx, my, 1, mx, my, mr);
        gr.addColorStop(0, r() < 0.5 ? "rgba(74,46,26,0.78)" : "rgba(44,34,20,0.72)");
        gr.addColorStop(0.65, "rgba(42,32,20,0.36)");
        gr.addColorStop(1, "rgba(42,32,20,0)");
        g.save(); g.translate(mx, my); g.scale(1.45, 0.65);
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, mr, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      g.lineCap = "round";
      for (let i = 0; i < 52; i++) {
        const nx = 22 + r() * (w - 44), ny = 18 + r() * (h - 36);
        const na = (r() - 0.5) * 3.1, nl = 7 + r() * 9;
        g.strokeStyle = U.mix("#5a351c", "#ca8e3e", r());
        g.lineWidth = 1.0 + r() * 0.85;
        g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + Math.cos(na) * nl, ny + Math.sin(na) * nl * 0.5); g.stroke();
      }
      for (let i = 0; i < 18; i++) {
        const lx = 24 + r() * (w - 48), ly = 18 + r() * (h - 36);
        g.fillStyle = U.mix("#7a4424", "#e0aa48", r());
        g.beginPath(); g.ellipse(lx, ly, 4.2 + r() * 4.4, 1.9 + r() * 1.7, (r() - 0.5) * 1.4, 0, Math.PI * 2); g.fill();
      }
      for (let i = 0; i < 11; i++) {
        const sx = 28 + r() * (w - 56), sy = 20 + r() * (h - 40);
        g.fillStyle = r() < 0.5 ? "rgba(78,72,64,0.82)" : "rgba(150,134,110,0.72)";
        g.beginPath(); g.ellipse(sx, sy, 2.8 + r() * 4.0, 1.5 + r() * 2.2, r() * 0.6, 0, Math.PI * 2); g.fill();
      }
    });
  }

  /** 地表盘曲树根与苔藓碎石丛贴片（220×100） */
  function rootClumpSprite(seed) {
    const r = U.rng(seed);
    return sprite(220, 100, (g, w, h) => {
      const cx = w * 0.5, cy = h * 0.52;
      // 衬底暗苔与泥土影
      for (let i = 0; i < 8; i++) {
        const mx = cx + (r() - 0.5) * 110, my = cy + (r() - 0.5) * 34;
        const gr = g.createRadialGradient(mx, my, 1, mx, my, 24);
        gr.addColorStop(0, "rgba(26,48,22,0.62)");
        gr.addColorStop(1, "rgba(26,48,22,0)");
        g.fillStyle = gr; g.fillRect(mx - 24, my - 24, 48, 48);
      }
      // 分叉渐细的地表树根
      for (let b = 0; b < 3; b++) {
        const dir = b === 0 ? -1 : b === 1 ? 1 : 0.3;
        const x0 = cx - dir * 18, y0 = cy - 6 + (b - 1) * 8;
        const x1 = cx + dir * (58 + r() * 30), y1 = cy + (r() - 0.5) * 26;
        const mx = lerp(x0, x1, 0.5) + (r() - 0.5) * 16, my = lerp(y0, y1, 0.5) + (r() - 0.5) * 14;
        g.fillStyle = "rgba(8,12,8,0.42)";
        g.beginPath();
        g.moveTo(x0, y0 - 4); g.quadraticCurveTo(mx, my - 1, x1, y1 + 2);
        g.quadraticCurveTo(mx, my + 8, x0, y0 + 10); g.closePath(); g.fill();

        g.fillStyle = "#4d3422";
        g.beginPath();
        g.moveTo(x0, y0 - 7); g.quadraticCurveTo(mx, my - 3, x1, y1);
        g.quadraticCurveTo(mx, my + 4, x0, y0 + 6); g.closePath(); g.fill();

        g.strokeStyle = "rgba(218,172,110,0.48)"; g.lineWidth = 1.6; g.lineCap = "round";
        g.beginPath(); g.moveTo(x0, y0 - 4); g.quadraticCurveTo(mx, my - 2, x1, y1); g.stroke();
      }
      // 附着青苔与落叶
      for (let m = 0; m < 10; m++) {
        g.fillStyle = U.mix("#22481e", "#76a03c", r());
        g.beginPath(); g.ellipse(cx + (r() - 0.5) * 90, cy + (r() - 0.5) * 24, 4 + r() * 6, 2.2 + r() * 2.4, (r() - 0.5) * 0.5, 0, Math.PI * 2); g.fill();
      }
    });
  }

  /** 远景林雾树组（280×420，自然错落的树干与雾化羽状枝冠，溶入金色晨雾） */
  function mistTrunksSprite(seed, darkMode = false) {
    const r = U.rng(seed);
    return sprite(280, 420, (g, w, h) => {
      const xs = [48 + r() * 26, 134 + (r() - 0.5) * 28, 212 + r() * 26];
      for (let i = 0; i < xs.length; i++) {
        const tx = xs[i];
        const tw = 9 + r() * 8;
        const lean = (r() - 0.5) * 10;
        const topY = h * (0.06 + r() * 0.16);
        const grad = g.createLinearGradient(tx - tw, 0, tx + tw, 0);
        grad.addColorStop(0, darkMode ? "rgba(14,26,20,0.86)" : "rgba(32,46,32,0.78)");
        grad.addColorStop(0.7, darkMode ? "rgba(26,44,34,0.68)" : "rgba(68,78,52,0.65)");
        grad.addColorStop(1, darkMode ? "rgba(48,66,50,0.52)" : "rgba(164,144,96,0.62)");
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(tx - tw * 0.72, h);
        g.lineTo(tx + lean - tw * 0.30, topY);
        g.lineTo(tx + lean + tw * 0.30, topY);
        g.lineTo(tx + tw * 0.72, h);
        g.closePath();
        g.fill();

        // 雾化树冠枝层剪影（用毛边针束替代圆盘，消除管柱感）
        const cCol = darkMode ? "rgba(13,27,20,0.66)" : "rgba(36,56,34,0.56)";
        for (let b = 0; b < 7; b++) {
          const u = b / 6;
          const by = lerp(h * 0.62, topY + 10, u);
          const span = lerp(42, 12, u);
          for (const dir of [-1, 0, 1]) {
            const bx = tx + lean * u + dir * span * 0.55;
            paintNeedleTuft(g, r, bx, by, lerp(20, 10, u), 1.05, Math.PI * 0.5 + dir * 0.55, cCol, 8, 1.6, 2.5);
          }
        }
      }
      // 柔和接地林荫底影
      const baseSh = g.createLinearGradient(0, h * 0.88, 0, h);
      baseSh.addColorStop(0, "rgba(18,30,20,0)");
      baseSh.addColorStop(1, "rgba(18,30,20,0.22)");
      g.fillStyle = baseSh;
      g.fillRect(0, h * 0.88, w, h * 0.12);
    });
  }

  /** 地面透视落叶与碎石贴片（130×64） */
  function litterSprite(seed) {
    const r = U.rng(seed);
    return sprite(130, 64, (g, w, h) => {
      for (let i = 0; i < 8; i++) {
        const px = 16 + r() * (w - 32), py = 12 + r() * (h - 24);
        g.fillStyle = r() < 0.5 ? "rgba(74,64,56,0.72)" : "rgba(138,118,92,0.68)";
        g.beginPath(); g.ellipse(px, py, 2.5 + r() * 4, 1.4 + r() * 2, r() * 0.5, 0, Math.PI * 2); g.fill();
      }
      const leafCols = ["#9c6230", "#c2863e", "#6b4125", "#d1a04a", "#7f482b"];
      for (let i = 0; i < 13; i++) {
        const lx = 14 + r() * (w - 28), ly = 10 + r() * (h - 20);
        g.fillStyle = leafCols[Math.floor(r() * leafCols.length)];
        g.beginPath(); g.ellipse(lx, ly, 3.8 + r() * 4.5, 1.7 + r() * 1.8, (r() - 0.5) * 0.8, 0, Math.PI * 2); g.fill();
      }
    });
  }

  function buildSprites() {
    if (IMG.ready) return;
    IMG.shadow = bakeShadowSprite();
    IMG.shadowBand = bakeShadowBandSprite();
    IMG.blossom = bakeBlossomSprite();
    IMG.fruit = bakeFruitSprite();
    IMG.pines = [pineSprite(5, false), pineSprite(19, false), pineSprite(41, false)].map(s => bakeFogTiers(s));
    IMG.pinesDark = [pineSprite(9, true), pineSprite(37, true)].map(s => bakeFogTiers(s, FOG_TIERS, TIER_SCALES, 0.32));
    IMG.oaks = [oakSprite(11, false), oakSprite(27, false), oakSprite(53, false)].map(s => bakeFogTiers(s));
    IMG.oaksDark = [oakSprite(15, true), oakSprite(45, true)].map(s => bakeFogTiers(s, FOG_TIERS, TIER_SCALES, 0.30));
    IMG.birches = [birchSprite(17), birchSprite(31)].map(s => bakeFogTiers(s));
    const mir = miracleTreeSprites(77);
    IMG.miracle = bakeFogTiers(mir.tree, [0, 0.24, 0.52], [1, 0.78, 0.56]);
    IMG.miracleBloom = bakeFogTiers(mir.bloom, [0, 0.24, 0.52], [1, 0.78, 0.56]);
    IMG.mistTrunks = [mistTrunksSprite(61, false), mistTrunksSprite(73, false)].map(s => bakeFogTiers(s, [0.52, 0.78], [0.64, 0.42], 0.72));
    IMG.mistTrunksDark = [mistTrunksSprite(67, true)].map(s => bakeFogTiers(s, [0.46, 0.74], [0.64, 0.42], 0.28));
    IMG.floorMoss = [mossPatchSprite(10), mossPatchSprite(22), mossPatchSprite(48)].map(s => bakeFogTiers(s, [0, 0.38, 0.72], [1, 0.74, 0.48]));
    IMG.floorNeedles = [needleBedSprite(16), needleBedSprite(34), needleBedSprite(52)].map(s => bakeFogTiers(s, [0, 0.38, 0.72], [1, 0.74, 0.48]));
    IMG.floorRoots = [rootClumpSprite(20), rootClumpSprite(46)].map(s => bakeFogTiers(s, [0, 0.38, 0.72], [1, 0.74, 0.48]));
    IMG.ferns = [fernSprite(3), fernSprite(14), fernSprite(29)].map(s => bakeFogTiers(s, [0, 0.3, 0.65], [1, 0.75, 0.5]));
    IMG.rocks = [rockSprite(7), rockSprite(23), rockSprite(39)].map(s => bakeFogTiers(s, [0, 0.3, 0.65], [1, 0.75, 0.5]));
    IMG.logs = [logSprite(9), logSprite(33)].map(s => bakeFogTiers(s, [0, 0.3, 0.65], [1, 0.75, 0.5]));
    IMG.mushrooms = [mushroomSprite(13), mushroomSprite(21), mushroomSprite(35)].map(s => bakeFogTiers(s, [0, 0.3, 0.65], [1, 0.8, 0.55]));
    IMG.flowers = [wildflowerSprite(8), wildflowerSprite(25), wildflowerSprite(42)].map(s => bakeFogTiers(s, [0, 0.3, 0.65], [1, 0.8, 0.55]));
    IMG.grass = [grassSprite(6), grassSprite(18), grassSprite(44)].map(s => bakeFogTiers(s, [0, 0.35, 0.7], [1, 0.78, 0.52]));
    IMG.litter = [litterSprite(12), litterSprite(28), litterSprite(50)];
    IMG.ready = true;
  }

  // ---------------------------------------------------------------- 高精动物、彩蛋与特效载体绘制
  /** 眨眼节奏辅助：每约3.4秒自然快眨一次 */
  function calcBlink(t, offset) {
    const cyc = (t + offset) % 3.5;
    if (cyc > 3.36) return Math.sin(((cyc - 3.36) / 0.14) * Math.PI);
    return 0;
  }

  /** 绘制梅花鹿（chance，青色点缀）—— 平滑颈肩过渡 + 回眸看你 + 转身退入林间 */
  function drawDeer(g, x, y, s, c, t, col, alpha) {
    // 朝向：进场与驻足面向道路中央(-c.side)，退场转身面向林深(c.side)
    const exitBlend = c.exiting ? clamp((c.exitAge || 0) / 0.55, 0, 1) : 0;
    const face = exitBlend > 0.5 ? c.side : -c.side;
    const moving = !c.stopped || c.exiting;
    const walkPh = t * (c.exiting ? 9.2 : 7.0);
    const lookTurn = c.exiting ? 0 : clamp((c.lookAge || 0) / 0.85, 0, 1);

    g.save();
    g.globalAlpha = alpha;

    // 1. 无硬边青金晨光光斑与柔边接地阴影
    g.save();
    g.globalCompositeOperation = "lighter";
    drawGroundGlow(g, x, y - 0.03 * s, 1.05 * s, Math.max(8, 0.22 * s), col, 0.32 * alpha);
    drawGroundGlow(g, x, y - 0.03 * s, 0.8 * s, Math.max(6, 0.17 * s), "#ffd98c", 0.18 * alpha);
    g.restore();
    drawShadow(g, x - 0.08 * s * face, y + 1, 0.68 * s, Math.max(3, 0.13 * s), 0.55);

    const drawLeg = (hipX, hipY, ph, isFar, isHind) => {
      const stride = moving ? Math.sin(ph) * 0.22 : (isHind ? (isFar ? -0.05 : 0.06) : (isFar ? 0.04 : -0.03));
      const lift = moving ? Math.max(0, -Math.cos(ph)) * 0.14 : 0;
      const hockOffset = isHind ? -0.085 : 0.045;
      const kneeX = hipX + (stride * 0.42 + hockOffset) * s * face;
      const kneeY = hipY + (isHind ? 0.31 : 0.33) * s - lift * 0.55 * s;
      const hoofX = hipX + stride * s * face;
      const hoofY = y - lift * s;

      g.fillStyle = isFar ? "#58331c" : "#985a2f";
      const topW = (isHind ? 0.092 : 0.075) * s;
      g.beginPath();
      g.moveTo(hipX - topW * 0.6, hipY); g.lineTo(hipX + topW * 0.6, hipY);
      g.lineTo(kneeX + 0.023 * s, kneeY); g.lineTo(kneeX - 0.023 * s, kneeY);
      g.closePath(); g.fill();

      g.strokeStyle = isFar ? "#462815" : "#a86738";
      g.lineWidth = Math.max(1.2, 0.038 * s); g.lineCap = "round";
      g.beginPath(); g.moveTo(kneeX, kneeY); g.lineTo(hoofX, hoofY - 0.026 * s); g.stroke();

      if (!isFar) {
        g.strokeStyle = "rgba(248,200,136,0.52)"; g.lineWidth = Math.max(0.8, 0.014 * s);
        g.beginPath(); g.moveTo(hipX + topW * 0.4, hipY + 0.03 * s); g.lineTo(kneeX + 0.014 * s * face, kneeY); g.lineTo(hoofX + 0.01 * s * face, hoofY - 0.028 * s); g.stroke();
      }
      g.fillStyle = "#17100e";
      g.beginPath(); g.ellipse(hoofX + 0.01 * s * face, hoofY, 0.03 * s, 0.02 * s, 0, 0, Math.PI * 2); g.fill();
    };

    const bodyBob = moving ? Math.sin(walkPh * 2) * 0.022 * s : Math.sin(t * 2.1) * 0.006 * s;
    drawLeg(x - 0.34 * s * face, y - 0.66 * s + bodyBob, walkPh, true, true);
    drawLeg(x + 0.28 * s * face, y - 0.68 * s + bodyBob, walkPh + Math.PI * 0.5, true, false);

    // 2. 躯干 + 颈部一体平滑轮廓（消除任何颈胸生硬折角）
    const headBob = c.stopped && !c.exiting ? Math.sin(t * 2.0) * 0.014 * s : Math.sin(walkPh * 2 + 0.8) * 0.02 * s;
    const headX = x + lerp(0.54, 0.42, lookTurn) * s * face;
    const headY = y - 1.42 * s + headBob;

    g.save();
    g.beginPath();
    g.moveTo(x - 0.47 * s * face, y - 0.88 * s + bodyBob);
    g.bezierCurveTo(x - 0.30 * s * face, y - 1.05 * s + bodyBob, x + 0.04 * s * face, y - 1.02 * s + bodyBob, x + 0.25 * s * face, y - 0.99 * s + bodyBob);
    // 平滑沿后颈上延至头枕
    g.bezierCurveTo(x + 0.36 * s * face, y - 1.03 * s + bodyBob, headX - 0.14 * s * face, y - 1.24 * s + headBob, headX - 0.05 * s * face, headY + 0.01 * s);
    g.lineTo(headX + 0.07 * s * face, headY + 0.05 * s);
    // 前喉弧线下滑与饱满胸廓融为一体
    g.bezierCurveTo(x + 0.50 * s * face, y - 1.16 * s + bodyBob, x + 0.51 * s * face, y - 0.86 * s + bodyBob, x + 0.36 * s * face, y - 0.66 * s + bodyBob);
    g.bezierCurveTo(x + 0.12 * s * face, y - 0.57 * s + bodyBob, x - 0.14 * s * face, y - 0.61 * s + bodyBob, x - 0.36 * s * face, y - 0.66 * s + bodyBob);
    g.bezierCurveTo(x - 0.52 * s * face, y - 0.72 * s + bodyBob, x - 0.54 * s * face, y - 0.84 * s + bodyBob, x - 0.47 * s * face, y - 0.88 * s + bodyBob);
    g.closePath();

    const bodyGrad = g.createLinearGradient(x, y - 1.45 * s, x + 0.2 * s * face, y - 0.58 * s);
    bodyGrad.addColorStop(0, "#d88e50");
    bodyGrad.addColorStop(0.35, "#cc8044");
    bodyGrad.addColorStop(0.65, "#9c572b");
    bodyGrad.addColorStop(0.9, "#6a3a1e");
    bodyGrad.addColorStop(1, "#ead8bf");
    g.fillStyle = bodyGrad; g.fill(); g.clip();

    // 柔和胸喉淡奶油毛领（随身体柔滑渐变，无块状突变）
    const chestGrad = g.createRadialGradient(x + 0.44 * s * face, y - 0.88 * s + bodyBob, 2, x + 0.38 * s * face, y - 0.92 * s + bodyBob, 0.34 * s);
    chestGrad.addColorStop(0, "rgba(250,234,210,0.88)");
    chestGrad.addColorStop(0.65, "rgba(225,178,132,0.35)");
    chestGrad.addColorStop(1, "rgba(180,110,60,0)");
    g.fillStyle = chestGrad;
    g.fillRect(x - 0.6 * s, y - 1.5 * s, 1.3 * s, 1.0 * s);

    // 背脊深线
    g.strokeStyle = "rgba(62,30,14,0.52)"; g.lineWidth = Math.max(1.2, 0.025 * s);
    g.beginPath(); g.moveTo(x - 0.46 * s * face, y - 0.94 * s + bodyBob); g.quadraticCurveTo(x, y - 1.02 * s + bodyBob, x + 0.28 * s * face, y - 1.0 * s + bodyBob); g.stroke();

    // 梅花斑点与雪白臀斑
    g.fillStyle = "rgba(255,244,224,0.85)";
    const spots = [
      [-0.31, -0.90, 0.022], [-0.24, -0.84, 0.019], [-0.18, -0.92, 0.024],
      [-0.12, -0.85, 0.022], [-0.04, -0.91, 0.021], [0.03, -0.83, 0.020],
      [0.09, -0.91, 0.022], [0.16, -0.86, 0.018], [0.22, -0.91, 0.017],
      [-0.27, -0.78, 0.017], [-0.15, -0.77, 0.018], [0.01, -0.76, 0.016],
    ];
    for (const [sx, sy, sr] of spots) {
      g.beginPath(); g.ellipse(x + sx * s * face, y + sy * s + bodyBob, sr * s * 1.15, sr * s * 0.85, 0.15, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = "#f4ebdc";
    g.beginPath(); g.ellipse(x - 0.46 * s * face, y - 0.82 * s + bodyBob, 0.085 * s, 0.115 * s, 0.1 * face, 0, Math.PI * 2); g.fill();
    g.restore();

    const tailWag = Math.sin(t * 4.5) * 0.14;
    g.save();
    g.translate(x - 0.47 * s * face, y - 0.89 * s + bodyBob);
    g.rotate(tailWag);
    g.fillStyle = "#f5efe4"; g.beginPath(); g.ellipse(-0.04 * s * face, 0.03 * s, 0.058 * s, 0.03 * s, 0.4 * face, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#2b1910"; g.beginPath(); g.ellipse(-0.068 * s * face, 0.01 * s, 0.03 * s, 0.019 * s, 0.4 * face, 0, Math.PI * 2); g.fill();
    g.restore();

    drawLeg(x - 0.30 * s * face, y - 0.67 * s + bodyBob, walkPh + Math.PI, false, true);
    drawLeg(x + 0.33 * s * face, y - 0.69 * s + bodyBob, walkPh + Math.PI * 1.5, false, false);

    // 3. 头部、眨眼与精致鹿角
    const headDir = lerp(face, -face * 0.36, lookTurn);
    const earTwitch = Math.sin(t * 3.8) * 0.08 + Math.sin(t * 7.1) * 0.03;

    g.save();
    g.translate(headX - 0.018 * s * face, headY - 0.068 * s);
    g.rotate((-0.42 + earTwitch * 0.4) * face);
    g.fillStyle = "#844823"; g.beginPath(); g.ellipse(0, -0.088 * s, 0.032 * s, 0.088 * s, 0, 0, Math.PI * 2); g.fill();
    g.restore();

    for (const sideA of [-1, 1]) {
      const ax = headX + sideA * 0.028 * s, ay = headY - 0.082 * s;
      g.fillStyle = "#5c412c"; g.beginPath(); g.arc(ax, ay, 0.016 * s, 0, Math.PI * 2); g.fill();
      g.strokeStyle = U.mix("#e9d8bc", col, 0.14); g.lineCap = "round";
      g.lineWidth = Math.max(1.2, 0.020 * s);
      g.beginPath();
      g.moveTo(ax, ay);
      g.bezierCurveTo(ax + sideA * 0.042 * s, ay - 0.13 * s, ax + sideA * 0.145 * s, ay - 0.22 * s, ax + sideA * 0.105 * s - 0.02 * s * headDir, ay - 0.36 * s);
      g.stroke();
      g.lineWidth = Math.max(0.9, 0.014 * s);
      g.beginPath();
      g.moveTo(ax + sideA * 0.028 * s, ay - 0.085 * s);
      g.quadraticCurveTo(ax + sideA * 0.065 * s + 0.04 * s * headDir, ay - 0.12 * s, ax + sideA * 0.055 * s + 0.085 * s * headDir, ay - 0.175 * s);
      g.moveTo(ax + sideA * 0.098 * s, ay - 0.21 * s);
      g.quadraticCurveTo(ax + sideA * 0.16 * s, ay - 0.26 * s, ax + sideA * 0.155 * s + 0.035 * s * headDir, ay - 0.31 * s);
      g.stroke();
    }

    g.beginPath();
    g.moveTo(headX - 0.078 * s * headDir, headY + 0.04 * s);
    g.quadraticCurveTo(headX - 0.078 * s * headDir, headY - 0.085 * s, headX + 0.03 * s * headDir, headY - 0.075 * s);
    g.lineTo(headX + 0.18 * s * headDir, headY + 0.01 * s);
    g.quadraticCurveTo(headX + 0.20 * s * headDir, headY + 0.048 * s, headX + 0.145 * s * headDir, headY + 0.062 * s);
    g.quadraticCurveTo(headX + 0.02 * s * headDir, headY + 0.075 * s, headX - 0.078 * s * headDir, headY + 0.04 * s);
    g.closePath();
    const hGrad = g.createLinearGradient(headX, headY - 0.085 * s, headX, headY + 0.075 * s);
    hGrad.addColorStop(0, "#d2884f"); hGrad.addColorStop(0.65, "#ad6637"); hGrad.addColorStop(1, "#e5ccb0");
    g.fillStyle = hGrad; g.fill();

    // 湿润鼻尖
    g.fillStyle = "#170e0b";
    g.beginPath(); g.ellipse(headX + 0.186 * s * headDir, headY + 0.025 * s, 0.022 * s, 0.018 * s, 0.2 * headDir, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,255,255,0.68)";
    g.beginPath(); g.arc(headX + 0.189 * s * headDir, headY + 0.018 * s, Math.max(0.7, 0.007 * s), 0, Math.PI * 2); g.fill();

    g.save();
    g.translate(headX - 0.052 * s * headDir, headY - 0.062 * s);
    g.rotate((-0.55 - earTwitch) * headDir);
    g.fillStyle = "#a86133"; g.beginPath(); g.ellipse(0, -0.095 * s, 0.038 * s, 0.098 * s, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f2cab2"; g.beginPath(); g.ellipse(0.007 * s * headDir, -0.09 * s, 0.019 * s, 0.068 * s, 0, 0, Math.PI * 2); g.fill();
    g.restore();

    const eyeX = headX + 0.052 * s * headDir, eyeY = headY - 0.018 * s;
    const blink = calcBlink(t, 0.7);
    if (blink > 0.45) {
      g.strokeStyle = "#2b160c"; g.lineWidth = Math.max(1.2, 0.015 * s);
      g.beginPath(); g.moveTo(eyeX - 0.022 * s, eyeY); g.quadraticCurveTo(eyeX, eyeY + 0.008 * s, eyeX + 0.022 * s, eyeY); g.stroke();
    } else {
      g.fillStyle = "#160d09"; g.beginPath(); g.ellipse(eyeX, eyeY, Math.max(1.5, 0.024 * s), Math.max(1.3, 0.019 * s), 0.1 * headDir, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#5c361a"; g.beginPath(); g.arc(eyeX + 0.003 * s * headDir, eyeY, Math.max(1.0, 0.013 * s), 0, Math.PI * 2); g.fill();
      g.fillStyle = "#ffffff"; g.beginPath(); g.arc(eyeX + 0.007 * s * headDir, eyeY - 0.006 * s, Math.max(0.8, 0.008 * s), 0, Math.PI * 2); g.fill();
    }

    // 晨光逆光青金轮廓线
    g.strokeStyle = U.rgba(U.mix("#ffe2a0", col, 0.36), 0.7);
    g.lineWidth = Math.max(1.2, 0.018 * s);
    g.beginPath();
    g.moveTo(x - 0.45 * s * face, y - 0.88 * s + bodyBob);
    g.quadraticCurveTo(x - 0.05 * s * face, y - 1.05 * s + bodyBob, x + 0.25 * s * face, y - 0.99 * s + bodyBob);
    g.stroke();

    g.restore();

    c.x = clamp(x + 0.08 * s * face, S_SAFE.l + 30, S_SAFE.r - 30);
    c.y = clamp(y - 0.86 * s, S_SAFE.t + 30, S_SAFE.b - 30);
    c.r = Math.max(42, 0.78 * s);
  }

  /** 绘制野猪（risk，红色点缀） */
  function drawBoar(g, x, y, s, c, t, col, alpha) {
    const f = c.dir;
    const ph = t * 14.5;
    const bob = Math.abs(Math.sin(ph)) * 0.026 * s;

    g.save();
    g.globalAlpha = alpha;

    // 1. 柔和赤金地面光晕与柔边阴影
    g.save();
    g.globalCompositeOperation = "lighter";
    drawGroundGlow(g, x, y - 0.03 * s, 1.0 * s, Math.max(8, 0.21 * s), col, 0.34 * alpha);
    drawGroundGlow(g, x, y - 0.03 * s, 0.76 * s, Math.max(6, 0.16 * s), "#ffb875", 0.18 * alpha);
    g.restore();
    drawShadow(g, x, y + 1, 0.68 * s, Math.max(3, 0.12 * s), 0.56);

    for (let k = 0; k < 3; k++) {
      const df = ((t * 3 + k * 0.33) % 1);
      g.fillStyle = `rgba(218,176,125,${(1 - df) * 0.24})`;
      g.beginPath(); g.arc(x - (0.35 + df * 0.4) * s * f, y - df * 0.14 * s, (0.026 + df * 0.042) * s, 0, Math.PI * 2); g.fill();
    }

    const drawBoarLeg = (lx, ly, phase, isFar, isFront) => {
      const sw = Math.sin(phase) * 0.16 * s;
      const lift = Math.max(0, -Math.cos(phase)) * 0.085 * s;
      const kx = lx + sw * 0.42 * f, ky = ly + 0.16 * s - lift * 0.5;
      const hx = lx + sw * f, hy = y - lift;

      g.fillStyle = isFar ? "#1f1513" : "#442f28";
      const tw = (isFront ? 0.085 : 0.095) * s;
      g.beginPath();
      g.moveTo(lx - tw * 0.6, ly); g.lineTo(lx + tw * 0.6, ly);
      g.lineTo(kx + 0.032 * s, ky); g.lineTo(kx - 0.032 * s, ky);
      g.closePath(); g.fill();

      g.strokeStyle = isFar ? "#1a110f" : "#3a2721";
      g.lineWidth = Math.max(1.4, 0.048 * s); g.lineCap = "round";
      g.beginPath(); g.moveTo(kx, ky); g.lineTo(hx, hy - 0.02 * s); g.stroke();
      g.fillStyle = "#120c0a";
      g.beginPath(); g.ellipse(hx + 0.01 * s * f, hy, 0.036 * s, 0.022 * s, 0, 0, Math.PI * 2); g.fill();
    };

    drawBoarLeg(x - 0.34 * s * f, y - 0.36 * s - bob, ph, true, false);
    drawBoarLeg(x + 0.25 * s * f, y - 0.42 * s - bob, ph + Math.PI, true, true);

    // 2. 浓密后掠式脊背厚鬃毛
    g.fillStyle = "#241814";
    g.beginPath();
    g.moveTo(x - 0.34 * s * f, y - 0.65 * s - bob);
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      const mx = lerp(-0.34, 0.35, u) * s * f + x;
      const crestH = 0.68 + Math.sin(u * Math.PI * 0.85) * 0.13 + u * 0.05;
      const tuft = (i % 2 === 0 ? 0.024 : -0.008) * Math.sin(u * Math.PI);
      g.lineTo(mx - (i % 2 === 0 ? 0.015 : 0) * s * f, y - (crestH + tuft) * s - bob);
    }
    g.lineTo(x + 0.31 * s * f, y - 0.68 * s - bob);
    g.lineTo(x - 0.28 * s * f, y - 0.60 * s - bob);
    g.closePath();
    g.fill();

    g.strokeStyle = "rgba(115,82,64,0.65)"; g.lineCap = "round"; g.lineWidth = Math.max(1.0, 0.013 * s);
    for (let i = 0; i < 16; i++) {
      const u = i / 15;
      const mx = lerp(-0.28, 0.32, u) * s * f + x;
      const my = y - (0.68 + Math.sin(u * Math.PI * 0.85) * 0.12 + u * 0.04) * s - bob;
      g.beginPath(); g.moveTo(mx, my + 0.025 * s); g.lineTo(mx - 0.05 * s * f, my - 0.006 * s); g.stroke();
    }

    // 3. 雕塑前躯与楔形头颈轮廓
    g.save();
    g.beginPath();
    g.moveTo(x - 0.50 * s * f, y - 0.44 * s - bob);
    g.bezierCurveTo(x - 0.44 * s * f, y - 0.68 * s - bob, x - 0.14 * s * f, y - 0.76 * s - bob, x + 0.18 * s * f, y - 0.78 * s - bob);
    g.quadraticCurveTo(x + 0.36 * s * f, y - 0.76 * s - bob, x + 0.72 * s * f, y - 0.48 * s - bob);
    g.lineTo(x + 0.69 * s * f, y - 0.36 * s - bob);
    g.quadraticCurveTo(x + 0.48 * s * f, y - 0.32 * s - bob, x + 0.32 * s * f, y - 0.28 * s - bob);
    g.bezierCurveTo(x + 0.10 * s * f, y - 0.24 * s - bob, x - 0.20 * s * f, y - 0.27 * s - bob, x - 0.44 * s * f, y - 0.34 * s - bob);
    g.closePath();

    const bg = g.createLinearGradient(x, y - 0.82 * s, x, y - 0.24 * s);
    bg.addColorStop(0, "#755544"); bg.addColorStop(0.42, "#422e26"); bg.addColorStop(0.85, "#1f1513"); bg.addColorStop(1, "#140d0b");
    g.fillStyle = bg; g.fill(); g.clip();

    g.strokeStyle = "rgba(182,135,102,0.28)"; g.lineWidth = Math.max(1, 0.012 * s);
    for (let i = 0; i < 30; i++) {
      const h1 = (Math.sin(i * 19.3) * 0.5 + 0.5), h2 = (Math.cos(i * 7.7) * 0.5 + 0.5);
      const bx = x + (h1 - 0.46) * 0.92 * s * f;
      const by = y - (0.31 + h2 * 0.38) * s - bob;
      g.beginPath(); g.moveTo(bx, by); g.lineTo(bx - 0.06 * s * f, by + 0.018 * s); g.stroke();
    }
    g.restore();

    g.strokeStyle = "#36251f"; g.lineWidth = Math.max(1.2, 0.02 * s);
    g.beginPath();
    g.moveTo(x - 0.48 * s * f, y - 0.45 * s - bob);
    g.quadraticCurveTo(x - 0.6 * s * f, y - 0.52 * s - bob + Math.sin(t * 9) * 0.03 * s, x - 0.56 * s * f, y - 0.38 * s - bob);
    g.stroke();

    drawBoarLeg(x - 0.28 * s * f, y - 0.38 * s - bob, ph + Math.PI, false, false);
    drawBoarLeg(x + 0.31 * s * f, y - 0.43 * s - bob, ph, false, true);

    g.fillStyle = "#8e5f52";
    g.beginPath(); g.ellipse(x + 0.71 * s * f, y - 0.42 * s - bob, 0.038 * s, 0.056 * s, 0.1 * f, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#291412";
    g.beginPath(); g.arc(x + 0.72 * s * f, y - 0.435 * s - bob, 0.009 * s, 0, Math.PI * 2); g.fill();

    g.fillStyle = "#4d342b";
    g.beginPath(); g.ellipse(x + 0.33 * s * f, y - 0.74 * s - bob, 0.052 * s, 0.095 * s, -0.36 * f, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#8d6253";
    g.beginPath(); g.ellipse(x + 0.34 * s * f, y - 0.73 * s - bob, 0.022 * s, 0.055 * s, -0.36 * f, 0, Math.PI * 2); g.fill();

    g.fillStyle = "#f4ead4";
    g.beginPath();
    g.moveTo(x + 0.56 * s * f, y - 0.37 * s - bob);
    g.quadraticCurveTo(x + 0.67 * s * f, y - 0.40 * s - bob, x + 0.63 * s * f, y - 0.51 * s - bob);
    g.quadraticCurveTo(x + 0.62 * s * f, y - 0.41 * s - bob, x + 0.54 * s * f, y - 0.40 * s - bob);
    g.closePath(); g.fill();

    const ex = x + 0.49 * s * f, ey = y - 0.56 * s - bob;
    g.fillStyle = "#160b09"; g.beginPath(); g.arc(ex, ey, Math.max(1.4, 0.023 * s), 0, Math.PI * 2); g.fill();
    g.fillStyle = U.mix("#ff9c5c", col, 0.45); g.beginPath(); g.arc(ex + 0.005 * s * f, ey - 0.005 * s, Math.max(0.8, 0.01 * s), 0, Math.PI * 2); g.fill();

    g.strokeStyle = U.rgba(U.mix("#ffd19a", col, 0.4), 0.76);
    g.lineWidth = Math.max(1.4, 0.02 * s);
    g.beginPath();
    g.moveTo(x - 0.32 * s * f, y - 0.71 * s - bob);
    g.quadraticCurveTo(x + 0.12 * s * f, y - 0.82 * s - bob, x + 0.7 * s * f, y - 0.48 * s - bob);
    g.stroke();

    g.restore();

    c.x = clamp(x + 0.1 * s * f, S_SAFE.l + 30, S_SAFE.r - 30);
    c.y = clamp(y - 0.48 * s, S_SAFE.t + 30, S_SAFE.b - 30);
    c.r = Math.max(44, 0.75 * s);
  }

  /** 绘制超萌林间小兔（people，紫色点缀）—— 一竖一折耳 + 抽动粉鼻 + 歪头眨眼看你 */
  function drawRabbit(g, x, y, s, c, t, col, alpha) {
    const exitBlend = c.exiting ? clamp((c.exitAge || 0) / 0.45, 0, 1) : 0;
    const face = exitBlend > 0.5 ? c.side : -c.side;
    const groundProj = c._groundProj;
    const gy = groundProj ? groundProj.y : y;
    const alert = c.exiting ? 0 : (c.stopped ? clamp((c.lookAge || 0) / 0.38, 0, 1) : 0);
    const R = s * 1.5;

    g.save();
    g.globalAlpha = alpha;

    // 1. 柔和紫金光斑 + 柔边接地阴影（彻底无黑椭圆硬边）
    g.save();
    g.globalCompositeOperation = "lighter";
    drawGroundGlow(g, x, gy - 0.02 * R, 0.82 * R, Math.max(6, 0.19 * R), col, 0.40 * alpha);
    drawGroundGlow(g, x, gy - 0.02 * R, 0.55 * R, Math.max(5, 0.13 * R), "#ffe3a8", 0.18 * alpha);
    g.restore();

    const shScale = clamp(1 - c.wy * 1.15, 0.42, 1);
    drawShadow(g, x, gy + 1, 0.34 * R * shScale, Math.max(3, 0.075 * R * shScale), 0.56 * shScale);

    const breathe = alert > 0.4 ? Math.sin(t * 3.4) * 0.008 * R : 0;

    // 2. 蓬松雪白圆尾
    const tailX = x - lerp(0.24, 0.21, alert) * R * face;
    const tailY = y - lerp(0.15, 0.11, alert) * R;
    const tg = g.createRadialGradient(tailX + 0.02 * R, tailY - 0.02 * R, 1, tailX, tailY, 0.09 * R);
    tg.addColorStop(0, "#ffffff"); tg.addColorStop(0.65, "#ebe1d4"); tg.addColorStop(1, "#9c8b7c");
    g.fillStyle = tg; g.beginPath(); g.arc(tailX, tailY, 0.086 * R, 0, Math.PI * 2); g.fill();

    // 3. 圆润弧背 + 蓬松胸部轮廓
    g.save();
    g.beginPath();
    if (alert > 0.45) {
      g.moveTo(x - 0.19 * R * face, y - 0.08 * R);
      g.bezierCurveTo(x - 0.23 * R * face, y - 0.24 * R, x - 0.10 * R * face, y - 0.36 * R + breathe, x + 0.04 * R * face, y - 0.40 * R + breathe);
      g.bezierCurveTo(x + 0.17 * R * face, y - 0.37 * R + breathe, x + 0.21 * R * face, y - 0.23 * R, x + 0.14 * R * face, y - 0.06 * R);
      g.quadraticCurveTo(x, y - 0.02 * R, x - 0.19 * R * face, y - 0.08 * R);
    } else {
      g.moveTo(x - 0.25 * R * face, y - 0.13 * R);
      g.bezierCurveTo(x - 0.18 * R * face, y - 0.32 * R, x + 0.08 * R * face, y - 0.34 * R, x + 0.21 * R * face, y - 0.25 * R);
      g.bezierCurveTo(x + 0.24 * R * face, y - 0.14 * R, x + 0.10 * R * face, y - 0.08 * R, x - 0.25 * R * face, y - 0.13 * R);
    }
    g.closePath();

    const bg = g.createRadialGradient(x + 0.04 * R * face, y - 0.26 * R, 0.03 * R, x, y - 0.19 * R, 0.31 * R);
    bg.addColorStop(0, "#eee0ce"); bg.addColorStop(0.45, "#b7987c"); bg.addColorStop(0.85, "#6e5543"); bg.addColorStop(1, "#453328");
    g.fillStyle = bg; g.fill(); g.clip();

    // 蓬松奶油胸毛
    g.fillStyle = "#f7efe3";
    g.beginPath(); g.ellipse(x + 0.13 * R * face, y - 0.20 * R + breathe, 0.095 * R, 0.135 * R, 0.22 * face, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(86,62,46,0.18)"; g.lineWidth = Math.max(0.9, 0.008 * R); g.lineCap = "round";
    for (let f = 0; f < 22; f++) {
      const h1 = (Math.sin(f * 13.7 + 1.1) * 0.5 + 0.5), h2 = (Math.cos(f * 8.3 + 2.4) * 0.5 + 0.5);
      const fx = x + (h1 * 0.28 - 0.15) * R * face;
      const fy = y - (0.09 + h2 * 0.22) * R;
      g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx - 0.025 * R * face, fy + 0.014 * R); g.stroke();
    }
    g.restore();

    // 4. 强壮后腿与收拢小前爪
    const thg = g.createRadialGradient(x - 0.06 * R * face, y - 0.13 * R, 1, x - 0.09 * R * face, y - 0.11 * R, 0.14 * R);
    thg.addColorStop(0, "#d1b9a2"); thg.addColorStop(0.65, "#997d65"); thg.addColorStop(1, "#5c4738");
    g.fillStyle = thg; g.beginPath(); g.ellipse(x - 0.09 * R * face, y - 0.105 * R, 0.128 * R, 0.092 * R, 0.15 * face, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#dfd0bd"; g.beginPath(); g.ellipse(x - 0.01 * R * face, y - 0.024 * R, 0.105 * R, 0.03 * R, 0, 0, Math.PI * 2); g.fill();

    const pawX = x + lerp(0.17, 0.12, alert) * R * face;
    const pawY = y - lerp(0.08, 0.19, alert) * R + breathe;
    g.fillStyle = "#d4c3b0"; g.beginPath(); g.ellipse(pawX, pawY, 0.046 * R, 0.025 * R, (alert ? 0.55 : 0.1) * face, 0, Math.PI * 2); g.fill();

    // 5. 歪头小脑袋 + 一竖一折双耳 + 抽动粉鼻 + 眨眼！
    const headX = x + lerp(0.18, 0.08, alert) * R * face;
    const headY = y - lerp(0.29, 0.43, alert) * R + breathe;
    // 俏皮歪头角度：驻足后先明显好奇仰歪（-15°），再柔缓摆头打量
    const lookT = Math.max(0, (c.lookAge || 0) - 0.12);
    const headTilt = alert > 0.15
      ? alert * (-0.25 * Math.cos(lookT * 1.8) * face)
      : 0;

    g.save();
    g.translate(headX, headY);
    g.rotate(headTilt);

    // 5a. 远侧竖耳（直立高耸 + 轻颤 + 亮粉内耳）
    const uprightTilt = (lerp(-0.42, -0.10, alert) + (alert ? Math.sin(t * 3.4) * 0.055 : 0)) * face;
    g.save();
    g.translate(-0.015 * R * face, -0.068 * R);
    g.rotate(uprightTilt);
    const eg0 = g.createLinearGradient(-0.03 * R, 0, 0.03 * R, -0.26 * R);
    eg0.addColorStop(0, "#a88f7a"); eg0.addColorStop(0.8, "#eadccf"); eg0.addColorStop(1, "#4e3c32");
    g.fillStyle = eg0; g.beginPath(); g.ellipse(0, -0.145 * R, 0.042 * R, 0.155 * R, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,178,194,0.78)";
    g.beginPath(); g.ellipse(0.005 * R * face, -0.135 * R, 0.02 * R, 0.108 * R, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = U.rgba(U.mix("#ffe8bd", col, 0.52), 0.78); g.lineWidth = Math.max(1, 0.011 * R);
    g.beginPath(); g.ellipse(0, -0.145 * R, 0.042 * R, 0.155 * R, 0, -Math.PI * 0.42, Math.PI * 0.42); g.stroke();
    g.restore();

    // 5b. 近侧折耳（下半段竖起，上半段向额前上方弯折垂下——悬于眉额上方绝不遮眼，一竖一折轮廓分明）
    const flopBob = Math.sin(t * 3.4 + 1.0) * 0.06;
    g.save();
    g.translate(0.012 * R * face, -0.065 * R);
    g.rotate((0.06 * face) + flopBob * 0.4);
    // 半折耳下部竖段
    g.fillStyle = "#cbb49d";
    g.beginPath(); g.ellipse(0, -0.052 * R, 0.036 * R, 0.064 * R, 0.1 * face, 0, Math.PI * 2); g.fill();
    // 弯折前垂的上耳瓣（悬在头顶前上方，旋转 -1.25*face 使 +Y 指向前下 ~2:30）
    g.translate(0.008 * R * face, -0.096 * R);
    g.rotate((-1.32 - flopBob) * face);
    const eg1 = g.createLinearGradient(0, -0.01 * R, 0, 0.14 * R);
    eg1.addColorStop(0, "#d8c2ad"); eg1.addColorStop(0.74, "#ebd9c9"); eg1.addColorStop(1, "#5c463a");
    g.fillStyle = eg1;
    g.beginPath(); g.ellipse(0, 0.068 * R, 0.036 * R, 0.082 * R, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,180,196,0.58)";
    g.beginPath(); g.ellipse(-0.005 * R * face, 0.068 * R, 0.015 * R, 0.054 * R, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = U.rgba(U.mix("#ffe8bd", col, 0.48), 0.72); g.lineWidth = Math.max(0.9, 0.009 * R);
    g.beginPath(); g.ellipse(0, 0.068 * R, 0.036 * R, 0.082 * R, 0, -Math.PI * 0.45, Math.PI * 0.45); g.stroke();
    g.restore();

    // 5c. 圆润小头与毛茸茸脸颊
    g.beginPath();
    g.moveTo(-0.095 * R * face, 0.035 * R);
    g.quadraticCurveTo(-0.088 * R * face, -0.10 * R, 0.038 * R * face, -0.09 * R);
    g.quadraticCurveTo(0.13 * R * face, -0.048 * R, 0.142 * R * face, 0.018 * R);
    g.quadraticCurveTo(0.105 * R * face, 0.08 * R, -0.03 * R * face, 0.082 * R);
    g.closePath();
    const hg = g.createRadialGradient(0.03 * R * face, -0.03 * R, 0.02 * R, 0, 0, 0.145 * R);
    hg.addColorStop(0, "#f2e4d3"); hg.addColorStop(0.58, "#bc9f84"); hg.addColorStop(1, "#705946");
    g.fillStyle = hg; g.fill();

    // 额鼻轮廓金边
    g.strokeStyle = U.rgba(U.mix("#ffe8c0", col, 0.55), 0.78); g.lineWidth = Math.max(1.2, 0.013 * R);
    g.beginPath(); g.moveTo(0.02 * R * face, -0.09 * R); g.quadraticCurveTo(0.128 * R * face, -0.048 * R, 0.142 * R * face, 0.018 * R); g.stroke();

    // 淡粉红腮红 + 奶油嘴筒
    g.fillStyle = "rgba(246,158,166,0.34)";
    g.beginPath(); g.ellipse(0.055 * R * face, 0.032 * R, 0.032 * R, 0.02 * R, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f4eae0";
    g.beginPath(); g.ellipse(0.084 * R * face, 0.024 * R, 0.054 * R, 0.038 * R, 0, 0, Math.PI * 2); g.fill();

    // 阵发性急速抽动粉红小鼻头（连嗅 3 下停一下，生动讨喜）
    const sniffCycle = (t * 2.1) % 3.2;
    const sniffActive = sniffCycle < 1.3 ? Math.sin(sniffCycle * 22) : 0;
    const noseY = 0.008 * R + sniffActive * 0.0065 * R;
    const noseScale = 1 + sniffActive * 0.16;
    g.fillStyle = "#eb8ea2";
    g.beginPath(); g.ellipse(0.132 * R * face, noseY, 0.017 * R * noseScale, 0.012 * R / noseScale, 0, 0, Math.PI * 2); g.fill();
    // 可爱小三瓣嘴
    g.strokeStyle = "#6e4d42"; g.lineWidth = Math.max(0.8, 0.006 * R);
    g.beginPath(); g.moveTo(0.124 * R * face, 0.024 * R); g.quadraticCurveTo(0.114 * R * face, 0.038 * R, 0.096 * R * face, 0.034 * R); g.stroke();

    // 随鼻子抽动轻颤的小胡须
    g.strokeStyle = "rgba(255,248,240,0.72)"; g.lineWidth = Math.max(0.7, 0.006 * R);
    for (const wy of [-0.012, 0.008, 0.028]) {
      g.beginPath();
      g.moveTo(0.102 * R * face, 0.016 * R);
      g.quadraticCurveTo(0.175 * R * face, wy * R + sniffActive * 0.005 * R, 0.23 * R * face, wy * 1.85 * R + sniffActive * 0.01 * R);
      g.stroke();
    }

    // 亮晶晶大眼睛 + 自然眨眼（偏开初遇前1秒保证刚揭晓时眼睛闪亮）
    const ex = 0.044 * R * face, ey = -0.024 * R;
    const blink = (c.lookAge || 0) > 0.9 ? calcBlink(t, 2.3) : 0;
    if (blink > 0.45) {
      g.strokeStyle = "#2d1a14"; g.lineWidth = Math.max(1.4, 0.012 * R);
      g.beginPath(); g.arc(ex, ey + 0.005 * R, 0.02 * R, Math.PI * 1.12, Math.PI * 1.88); g.stroke();
    } else {
      g.fillStyle = "#4d2f1e"; g.beginPath(); g.ellipse(ex, ey, Math.max(1.9, 0.026 * R), Math.max(2.1, 0.03 * R), 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#160d0a"; g.beginPath(); g.ellipse(ex + 0.002 * R * face, ey, Math.max(1.3, 0.018 * R), Math.max(1.5, 0.021 * R), 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#ffffff"; g.beginPath(); g.arc(ex + 0.008 * R * face, ey - 0.009 * R, Math.max(0.9, 0.0095 * R), 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(ex - 0.006 * R * face, ey + 0.007 * R, Math.max(0.5, 0.0045 * R), 0, Math.PI * 2); g.fill();
    }
    g.restore();

    if (!S_REDUCE) {
      g.save(); g.globalCompositeOperation = "lighter";
      for (let m = 0; m < 4; m++) {
        const ang = t * 1.25 + m * 1.57;
        U.glow(g, x + Math.cos(ang) * 0.34 * R, y - 0.22 * R + Math.sin(ang * 1.4) * 0.16 * R, 0.036 * R, col, 0.36 * alpha);
      }
      g.restore();
    }
    g.restore();

    c.x = clamp(x + 0.04 * R * face, S_SAFE.l + 30, S_SAFE.r - 30);
    c.y = clamp(y - 0.24 * R, S_SAFE.t + 30, S_SAFE.b - 30);
    c.r = Math.max(42, 0.46 * R);
  }

  /** 绘制落在喜讯花枝上啄金果的可爱林间小鸟 */
  function drawBranchBird(g, bx, by, fruitX, fruitY, sz, t, peckPulse, flyAmt, exitAmt) {
    // flyAmt: 0=远处飞来 -> 1=落枝; exitAmt: 0=停驻 -> 1=展翅飞走
    if (flyAmt <= 0.01 || exitAmt >= 0.99) return;
    const arrive = U.easeOut(flyAmt);
    const birdX = lerp(bx + sz * 4.8, bx, arrive) + exitAmt * sz * 4.5;
    const birdY = lerp(by - sz * 3.4, by, arrive) - Math.sin(flyAmt * Math.PI) * sz * 0.7 - exitAmt * exitAmt * sz * 4.2;
    const inFlight = flyAmt < 0.96 || exitAmt > 0.04;
    const dir = fruitX < bx ? -1 : 1; // 面向果子

    // 啄食前倾角：周期性快速前倾点啄金果
    const peckAngle = peckPulse > 0 ? Math.sin(peckPulse * Math.PI) * 0.72 : Math.sin(t * 2.6) * 0.06;
    const peckReach = peckPulse > 0 ? Math.sin(peckPulse * Math.PI) * sz * 0.24 : 0;
    const tailFlick = Math.sin(t * 5.2) * 0.14 + (peckPulse > 0 ? 0.24 : 0);

    g.save();
    g.translate(birdX + dir * peckReach, birdY);
    g.scale(dir, 1);

    // 细小鸟爪抓握花枝
    if (!inFlight) {
      g.strokeStyle = "#3a2518"; g.lineWidth = Math.max(1.2, sz * 0.1); g.lineCap = "round";
      g.beginPath(); g.moveTo(-sz * 0.12, -sz * 0.05); g.lineTo(-sz * 0.15, sz * 0.16); g.moveTo(sz * 0.10, -sz * 0.05); g.lineTo(sz * 0.14, sz * 0.16); g.stroke();
    }

    g.translate(0, -sz * 0.24);
    g.rotate(peckAngle);

    // 尾巴
    g.save();
    g.translate(-sz * 0.42, -sz * 0.05);
    g.rotate(-0.35 + tailFlick);
    g.fillStyle = "#2b4d6d";
    g.beginPath(); g.ellipse(-sz * 0.34, 0, sz * 0.38, sz * 0.12, 0, 0, Math.PI * 2); g.fill();
    g.restore();

    // 圆润身体（蓝灰脊背 + 暖杏奶油腹羽）
    const bodyG = g.createLinearGradient(0, -sz * 0.45, 0, sz * 0.32);
    bodyG.addColorStop(0, "#3b6b94"); bodyG.addColorStop(0.45, "#6b99bc"); bodyG.addColorStop(0.65, "#f5d7b0"); bodyG.addColorStop(1, "#fff4e2");
    g.fillStyle = bodyG;
    g.beginPath(); g.ellipse(0, 0, sz * 0.52, sz * 0.36, -0.22, 0, Math.PI * 2); g.fill();

    // 翅膀（飞行时拍打，停落时叠合）
    g.save();
    const flap = inFlight ? Math.sin(t * 28) * 0.9 : 0;
    g.translate(-sz * 0.06, -sz * 0.14);
    g.rotate(flap);
    g.fillStyle = "#294c6e";
    g.beginPath(); g.ellipse(-sz * 0.1, sz * 0.06, sz * 0.38, sz * 0.19, -0.15, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#b7d8f0"; g.lineWidth = Math.max(0.9, sz * 0.075);
    g.beginPath(); g.moveTo(-sz * 0.32, sz * 0.05); g.lineTo(sz * 0.12, sz * 0.02); g.stroke();
    g.restore();

    // 小脑袋与杏橙小胸膛
    const hx = sz * 0.36, hy = -sz * 0.28;
    g.fillStyle = "#f2a663";
    g.beginPath(); g.ellipse(sz * 0.28, -sz * 0.05, sz * 0.24, sz * 0.22, 0.2, 0, Math.PI * 2); g.fill();

    g.fillStyle = "#346087";
    g.beginPath(); g.arc(hx, hy, sz * 0.27, 0, Math.PI * 2); g.fill();
    // 白颊斑
    g.fillStyle = "#fff5e6";
    g.beginPath(); g.ellipse(hx + sz * 0.05, hy + sz * 0.07, sz * 0.13, sz * 0.09, 0.2, 0, Math.PI * 2); g.fill();
    // 小黄尖喙
    g.fillStyle = "#f6be3c";
    g.beginPath(); g.moveTo(hx + sz * 0.22, hy - sz * 0.05); g.lineTo(hx + sz * 0.48, hy + sz * 0.04); g.lineTo(hx + sz * 0.22, hy + sz * 0.09); g.closePath(); g.fill();
    // 亮眼睛
    g.fillStyle = "#140d0a"; g.beginPath(); g.arc(hx + sz * 0.1, hy - sz * 0.04, Math.max(1.2, sz * 0.07), 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(hx + sz * 0.12, hy - sz * 0.06, Math.max(0.7, sz * 0.03), 0, Math.PI * 2); g.fill();

    g.restore();
  }

  /** 绘制路边独立开满粉白花朵与发光金果的阔叶许愿树（good，金色点缀）+ 枝头小鸟啄果子 */
  function drawMiracleTree(g, p, dz, c, t, col) {
    const mobile = LP.stage.W < 760;
    const sh = (mobile ? 3.50 : 4.25) * p.s, sw = sh * (380 / 480);
    const fog = Math.pow(clamp(dz / FAR, 0, 1), 0.72);
    // 过近时提前平滑淡出，退场不贴镜头变成巨型色块
    const nearFade = dz < 4.6 ? clamp((dz - 2.4) / 2.2, 0, 1) : 1;
    if (nearFade <= 0.02) { c.x = null; return; }
    const tier = fog < 0.18 ? 0 : fog < 0.44 ? 1 : 2;
    const img = IMG.miracle[tier];
    const bloomImg = IMG.miracleBloom[tier];

    g.save();
    g.globalAlpha = nearFade;
    g.save(); g.globalCompositeOperation = "lighter";
    U.glow(g, p.x, p.y - sh * 0.04, sw * 0.48, col, 0.22 * nearFade);
    g.restore();

    drawShadow(g, p.x - sw * 0.24, p.y + 1, sw * 0.46, Math.max(3, sw * 0.085), (1 - fog) * 0.56);

    const k = c.grow, pulse = 0.76 + 0.24 * Math.sin(t * 3.8);
    const sway = Math.sin(t * 1.15 + c.wz * 0.3) * 0.013;
    g.save(); g.translate(p.x, p.y); g.transform(1, 0, sway, 1, 0, 0);
    g.drawImage(img, -sw / 2, -sh, sw, sh);
    // 靠近时整棵树冠开满粉白色的花（整冠花卉贴图随 k 渐显）
    const bloomAlpha = U.smooth(clamp(k / 0.65, 0.08, 1));
    if (bloomAlpha > 0.02) {
      g.globalAlpha = nearFade * bloomAlpha;
      g.drawImage(bloomImg, -sw / 2, -sh, sw, sh);
      g.globalAlpha = nearFade;
    }
    g.restore();

    // 前景微摇精选大朵五瓣粉白花，增强立体花冠层次
    const blossoms = [
      [-0.29, -0.66, 0.96], [-0.15, -0.79, 1.04], [0.05, -0.83, 1.02],
      [0.27, -0.69, 0.94], [-0.31, -0.52, 0.88], [0.24, -0.51, 0.88],
      [-0.02, -0.66, 0.92], [-0.21, -0.60, 0.86], [0.15, -0.60, 0.90],
    ];
    const blScale = clamp(k / 0.42, 0.25, 1);
    const brBase = Math.max(9.5, 0.21 * p.s) * blScale;
    for (let idx = 0; idx < blossoms.length; idx++) {
      const [ox, oy, sc] = blossoms[idx];
      const bx = p.x + ox * sw + sway * sh * (-oy), by = p.y + oy * sh + Math.sin(t * 1.8 + idx) * 1.2;
      const sz = brBase * sc;
      g.drawImage(IMG.blossom, bx - sz, by - sz, sz * 2, sz * 2);
    }

    // 7 颗发光金色果子（每颗直径约 16~22 CSS 像素，带暖金光晕）
    const fruits = [
      [0.10, -0.67, 1.12],  // 主果（枝头小鸟啄食目标）
      [-0.20, -0.69, 0.98],
      [-0.04, -0.78, 1.04],
      [0.24, -0.57, 0.94],
      [-0.26, -0.55, 0.90],
      [0.02, -0.57, 1.00],
      [-0.12, -0.50, 0.88],
    ];
    const rp = clamp((k - 0.24) / 0.68, 0, 1);
    let fx0 = p.x + 0.10 * sw, fy0 = p.y - sh * 0.67;

    // 计算小鸟飞来落枝与啄果周期（揭晓前即落稳并轻啄金果）
    const birdArrive = clamp((k - 0.24) / 0.36, 0, 1);
    const birdExit = dz < 5.0 ? clamp((5.0 - dz) / 1.4, 0, 1) : 0;
    let peckPulse = 0;
    if (birdArrive > 0.96 && birdExit < 0.1) {
      const cyc = (c.age + 0.45) % 1.85;
      if (cyc < 0.34) peckPulse = cyc / 0.34;
      else if (cyc > 0.44 && cyc < 0.76) peckPulse = (cyc - 0.44) / 0.32;
    }

    if (rp > 0.02) {
      const fBase = clamp(0.165 * p.s, 13.5, 17.5) * (0.38 + rp * 0.62);
      g.save();
      g.globalCompositeOperation = "lighter";
      for (let idx = 0; idx < fruits.length; idx++) {
        const [ox, oy, sc] = fruits[idx];
        const peckJiggle = idx === 0 && peckPulse > 0 ? Math.sin(peckPulse * Math.PI * 2) * 3.0 : 0;
        const fx = p.x + ox * sw + sway * sh * (-oy) + peckJiggle;
        const fy = p.y + oy * sh + Math.sin(t * 2.1 + idx) * 1.3 + Math.abs(peckJiggle) * 0.4;
        if (idx === 0) { fx0 = fx; fy0 = fy; }
        const sr = fBase * sc;
        const peckFlash = idx === 0 && peckPulse > 0.32 && peckPulse < 0.85 ? 0.38 : 0;
        U.glow(g, fx, fy, sr * 2.5, col, (0.36 + 0.22 * rp + peckFlash) * pulse * nearFade);
      }
      g.restore();

      for (let idx = 0; idx < fruits.length; idx++) {
        const [ox, oy, sc] = fruits[idx];
        const peckJiggle = idx === 0 && peckPulse > 0 ? Math.sin(peckPulse * Math.PI * 2) * 3.0 : 0;
        const fx = p.x + ox * sw + sway * sh * (-oy) + peckJiggle;
        const fy = p.y + oy * sh + Math.sin(t * 2.1 + idx) * 1.3 + Math.abs(peckJiggle) * 0.4;
        const sr = fBase * sc;
        g.drawImage(IMG.fruit, fx - sr, fy - sr, sr * 2, sr * 2);
      }
    }

    // 绘制小鸟落脚的带花细枝 + 枝头啄果小鸟
    const birdSz = clamp(0.24 * p.s, 17, 26);
    const perchX = fx0 + Math.max(15, 0.27 * p.s);
    const perchY = fy0 + Math.max(4, 0.05 * p.s);
    g.strokeStyle = "#4d3221"; g.lineWidth = Math.max(2, birdSz * 0.14); g.lineCap = "round";
    g.beginPath();
    g.moveTo(perchX + birdSz * 0.85, perchY + birdSz * 0.18);
    g.quadraticCurveTo(perchX + birdSz * 0.25, perchY + birdSz * 0.12, perchX - birdSz * 0.35, perchY + birdSz * 0.22);
    g.stroke();
    drawBranchBird(g, perchX, perchY + birdSz * 0.08, fx0, fy0, birdSz, t, peckPulse, birdArrive, birdExit);

    // 粉白色花瓣缓缓飘落
    if (!S_REDUCE) {
      for (let m = 0; m < 18; m++) {
        const pt = ((t * 0.25 + m * 0.058) % 1);
        const drift = Math.sin(m * 2.1 + pt * 5.2) * sw * 0.46;
        const px = p.x + drift + ((m % 5) - 2) * sw * 0.13;
        const py = p.y - sh * (0.82 - pt * 0.78);
        g.fillStyle = m % 2 === 0
          ? `rgba(255,248,250,${(1 - pt) * 0.90})`
          : `rgba(255,204,222,${(1 - pt) * 0.88})`;
        g.beginPath(); g.ellipse(px, py, 4.4, 2.3, pt * 5.5 + m, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();

    c.x = clamp(p.x - 0.02 * sw, S_SAFE.l + 30, S_SAFE.r - 30);
    c.y = clamp(p.y - sh * 0.66, S_SAFE.t + 30, S_SAFE.b - 30);
    c.r = Math.max(48, sw * 0.36);
  }

  /** 彩蛋 A：小红松鼠沿树干飞快爬上并在枝头停住甩尾 */
  function drawSquirrel(g, p, e, t) {
    const s = p.s;
    const age = e.age;
    // 0..1.05s 疾爬；1.05..3.15s 枝头停顿甩尾；3.15..4.2s 窜入冠层消失
    const climbT = clamp(age / 1.05, 0, 1);
    const branchT = age > 1.05 ? clamp((age - 1.05) / 0.45, 0, 1) : 0;
    const vanishT = age > 3.15 ? clamp((age - 3.15) / 0.85, 0, 1) : 0;
    const alpha = age < 0.2 ? age / 0.2 : 1 - vanishT;
    if (alpha <= 0.02) return;

    const treeYOffset = lerp(0.55, 2.15, U.easeOut(climbT)) + vanishT * 1.05;
    const branchSide = e.branchSide || 1;
    const x = p.x + branchSide * lerp(0.12, 0.58, branchT) * s + vanishT * branchSide * 0.28 * s;
    const y = p.y - treeYOffset * s;
    const sz = Math.max(16, 0.34 * s);

    // 停顿后尾巴大幅甩动（“尾巴一甩”）
    const flickWave = age > 1.35 && age < 2.95 ? Math.sin((age - 1.35) * 8.5) * Math.exp(-(age - 1.35) * 0.9) * 0.75 : Math.sin(t * 4) * 0.08;
    const climbing = climbT < 1 || vanishT > 0.05;

    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    if (climbing) g.rotate(branchSide * -0.35);
    g.scale(branchSide, 1);

    // 1. 蓬松 S 形大松鼠尾（带暖金背光亮边）
    g.save();
    g.translate(-sz * 0.32, sz * 0.08);
    g.rotate(-0.4 + flickWave);
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-sz * 0.65, -sz * 0.25, -sz * 0.78, -sz * 1.15, -sz * 0.15, -sz * 1.35);
    g.bezierCurveTo(sz * 0.22, -sz * 1.45, sz * 0.18, -sz * 0.95, -sz * 0.08, -sz * 0.72);
    g.bezierCurveTo(-sz * 0.24, -sz * 0.45, -sz * 0.12, -sz * 0.15, 0, 0);
    g.closePath();
    const tailG = g.createLinearGradient(-sz * 0.6, -sz * 1.3, 0, 0);
    tailG.addColorStop(0, "#df8c4b"); tailG.addColorStop(0.5, "#b35524"); tailG.addColorStop(1, "#6b2b12");
    g.fillStyle = tailG; g.fill();
    g.strokeStyle = "rgba(255,218,148,0.68)"; g.lineWidth = Math.max(1, sz * 0.07);
    g.beginPath(); g.moveTo(-sz * 0.55, -sz * 0.75); g.quadraticCurveTo(-sz * 0.55, -sz * 1.22, -sz * 0.12, -sz * 1.34); g.stroke();
    g.restore();

    // 2. 蹲坐躯干与奶油肚皮
    const bodyG = g.createRadialGradient(sz * 0.08, -sz * 0.16, sz * 0.05, 0, -sz * 0.1, sz * 0.45);
    bodyG.addColorStop(0, "#d97b3c"); bodyG.addColorStop(0.65, "#9c471c"); bodyG.addColorStop(1, "#54220d");
    g.fillStyle = bodyG;
    g.beginPath(); g.ellipse(0, -sz * 0.1, sz * 0.30, sz * 0.36, 0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f7e2c8";
    g.beginPath(); g.ellipse(sz * 0.14, -sz * 0.06, sz * 0.14, sz * 0.24, 0.15, 0, Math.PI * 2); g.fill();

    // 后爪与抱在胸前的小前爪
    g.fillStyle = "#823815";
    g.beginPath(); g.ellipse(-sz * 0.04, sz * 0.22, sz * 0.18, sz * 0.09, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(sz * 0.25, -sz * 0.14, sz * 0.1, sz * 0.06, -0.3, 0, Math.PI * 2); g.fill();

    // 3. 脑袋与簇毛尖耳
    const hx = sz * 0.15, hy = -sz * 0.48;
    g.fillStyle = "#b85a26";
    g.beginPath(); g.ellipse(hx - sz * 0.08, hy - sz * 0.22, sz * 0.075, sz * 0.17, -0.25, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#c96a30";
    g.beginPath(); g.ellipse(hx + sz * 0.04, hy - sz * 0.2, sz * 0.07, sz * 0.15, 0.1, 0, Math.PI * 2); g.fill();

    g.fillStyle = bodyG;
    g.beginPath(); g.ellipse(hx, hy, sz * 0.24, sz * 0.20, 0.15, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f4dcc1";
    g.beginPath(); g.ellipse(hx + sz * 0.08, hy + sz * 0.05, sz * 0.13, sz * 0.09, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#20100a"; g.beginPath(); g.arc(hx + sz * 0.23, hy + sz * 0.02, sz * 0.04, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#160c09"; g.beginPath(); g.arc(hx + sz * 0.09, hy - sz * 0.04, Math.max(1.4, sz * 0.055), 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(hx + sz * 0.11, hy - sz * 0.06, Math.max(0.7, sz * 0.025), 0, Math.PI * 2); g.fill();

    g.restore();
  }

  /** 彩蛋 B：小狐狸从蕨丛后探出头，歪头眨眼看你一眼再缩回去 */
  function drawFox(g, p, e, t) {
    const age = e.age;
    // 0..0.95s 缓缓探头；0.95..2.95s 歪头眨眼张望；2.95..3.85s 害羞缩回
    let peek = 0;
    if (age < 0.95) peek = U.easeOut(age / 0.95);
    else if (age < 2.95) peek = 1;
    else peek = 1 - U.easeInOut(clamp((age - 2.95) / 0.9, 0, 1));
    if (peek <= 0.02) return;

    const sz = Math.max(24, 0.44 * p.s);
    const baseY = p.y - 0.36 * p.s;
    const headY = baseY - peek * sz * 1.15;
    const headTilt = age > 1.0 && age < 2.9 ? Math.sin((age - 1.0) * 1.9) * 0.18 : 0;

    g.save();
    g.translate(p.x + sz * 0.12, headY);
    g.rotate(headTilt);

    // 暖橘色小肩膀与奶油胸毛（探出部分）
    g.fillStyle = "#bd521e";
    g.beginPath(); g.ellipse(0, sz * 0.65, sz * 0.56, sz * 0.44, 0, Math.PI, 0); g.fill();

    // 尖耳（外深黑尖，内奶油粉绒毛）
    for (const dir of [-1, 1]) {
      g.save();
      g.translate(dir * sz * 0.32, -sz * 0.34);
      g.rotate(dir * 0.24 + Math.sin(t * 3.2 + dir) * 0.04);
      g.fillStyle = "#cc5922";
      g.beginPath(); g.moveTo(-sz * 0.22, sz * 0.12); g.lineTo(0, -sz * 0.48); g.lineTo(sz * 0.22, sz * 0.12); g.closePath(); g.fill();
      g.fillStyle = "#2b1c17";
      g.beginPath(); g.moveTo(-sz * 0.09, -sz * 0.22); g.lineTo(0, -sz * 0.48); g.lineTo(sz * 0.09, -sz * 0.22); g.closePath(); g.fill();
      g.fillStyle = "#fae7d4";
      g.beginPath(); g.moveTo(-sz * 0.12, sz * 0.06); g.lineTo(0, -sz * 0.28); g.lineTo(sz * 0.12, sz * 0.06); g.closePath(); g.fill();
      g.restore();
    }

    // 狐狸尖脸与蓬松白脸颊
    const fg = g.createRadialGradient(0, -sz * 0.05, sz * 0.08, 0, 0, sz * 0.6);
    fg.addColorStop(0, "#eb7c34"); fg.addColorStop(0.6, "#c95820"); fg.addColorStop(1, "#7c2e12");
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(-sz * 0.54, sz * 0.08);
    g.quadraticCurveTo(-sz * 0.48, -sz * 0.44, 0, -sz * 0.44);
    g.quadraticCurveTo(sz * 0.48, -sz * 0.44, sz * 0.54, sz * 0.08);
    g.quadraticCurveTo(sz * 0.24, sz * 0.42, 0, sz * 0.46);
    g.quadraticCurveTo(-sz * 0.24, sz * 0.42, -sz * 0.54, sz * 0.08);
    g.closePath();
    g.fill();

    // 奶油白颊毛与尖吻
    g.fillStyle = "#faf0e2";
    g.beginPath();
    g.moveTo(-sz * 0.53, sz * 0.09);
    g.quadraticCurveTo(-sz * 0.22, sz * 0.02, 0, sz * 0.2);
    g.quadraticCurveTo(sz * 0.22, sz * 0.02, sz * 0.53, sz * 0.09);
    g.quadraticCurveTo(sz * 0.24, sz * 0.42, 0, sz * 0.46);
    g.quadraticCurveTo(-sz * 0.24, sz * 0.42, -sz * 0.53, sz * 0.09);
    g.closePath();
    g.fill();

    // 双眼 + 自然眨眼（探头 1.9s 后眨一次，保证初露面时眼睛亮晶晶）+ 圆亮小黑鼻
    const blink = age > 1.8 ? calcBlink(age, 1.35) : 0;
    for (const dir of [-1, 1]) {
      const ex = dir * sz * 0.2, ey = -sz * 0.05;
      if (blink > 0.45) {
        g.strokeStyle = "#2b160c"; g.lineWidth = Math.max(1.4, sz * 0.05);
        g.beginPath(); g.arc(ex, ey + sz * 0.03, sz * 0.08, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
      } else {
        g.fillStyle = "#3a210f"; g.beginPath(); g.ellipse(ex, ey, sz * 0.085, sz * 0.095, dir * -0.15, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#160d09"; g.beginPath(); g.arc(ex, ey, sz * 0.055, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#ffffff"; g.beginPath(); g.arc(ex + sz * 0.028, ey - sz * 0.032, Math.max(1, sz * 0.03), 0, Math.PI * 2); g.fill();
      }
    }
    g.fillStyle = "#1b110d";
    g.beginPath(); g.ellipse(0, sz * 0.34, sz * 0.075, sz * 0.055, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,255,255,0.65)";
    g.beginPath(); g.arc(sz * 0.02, sz * 0.325, Math.max(0.8, sz * 0.02), 0, Math.PI * 2); g.fill();

    g.restore();
  }

  let S_SAFE = { l: 0, r: 1000, t: 60, b: 800, cx: 500, cy: 430 };
  let S_REDUCE = false;

  // ---------------------------------------------------------------- 场景注册
  LP.scene({
    id: "forest",
    actionLabel: "惊起飞鸟",
    art: {src:"img/scenes/forest.webp", focus:.65, hint:"点击林间，惊起飞鸟，偶遇松鼠和小狐狸"},
    name: "智慧森林",
    tagline: "漫步林间，惊喜藏在林荫深处",
    icon: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14.5V9.5M8 11 5.8 9.2M8 10l2.3-1.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M8 1.6a4.6 4.4 0 0 1 4.3 5.9A3.3 3.1 0 0 1 9.6 10H6.4a3.3 3.1 0 0 1-2.7-2.5A4.6 4.4 0 0 1 8 1.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`,
    carriers: [],

    init(S, resized) {
      const _t0 = performance.now();
      buildSprites();
      S_SAFE = S.safe;
      S_REDUCE = S.reduceMotion;
      this.z = this.z || 0;
      if (!resized) this.birds = [];
      this.step = this.step || 0;
      if (!this.props || !resized) this.seed();

      clearTimeout(this._rebakeTimer);
      if (!resized || !this.sky) {
        this.prerender(S);
        if (!resized) this._coldInitMs = Math.round((performance.now() - _t0) * 10) / 10;
      } else {
        this.updateMetrics(S);
        this._rebakeTimer = setTimeout(() => {
          if (S.scene !== this) return;
          this.prerender(S);
          S.dirty = true;
        }, 90);
      }

      if (!this._safe) {
        this._safe = true;
        S.on("safe", () => {
          S_SAFE = S.safe;
          if (S.scene === this) this.prerender(S);
        });
      }
    },

    dispose() {
      clearTimeout(this._rebakeTimer);
      this.sky = this.raysFar = this.raysNear = this.canopy = null;
      this.props = this.groundProps = this.easter = null;
      this.birds = [];
    },

    updateMetrics(S) {
      const { W, H } = S;
      const mobile = W < 760;
      this.horizon = mobile ? H * .48 : H * .525;
      this.padX = Math.ceil(W * .20);
      this.padY = Math.ceil(H * .13);
      this.look(S);
      const safeSpan = Math.max(240, S.safe.r - S.safe.l);
      this.sunX = S.safe.cx + safeSpan * (mobile ? .16 : .235);
      this.sunY = this.horizon - H * .125;
    },

    seed() {
      const r = U.rng(13051);
      this.props = [];
      // 1. 路边成排树（近处树干从画面两侧经过，保持小路两旁始终成荫）
      for (let i = 0; i < 40; i++) {
        const z = this.z + 0.8 + (i / 40) * 58 + (r() - 0.5) * 1.2;
        this.props.push(this.prop(z, "roadside", i % 2 === 0 ? -1 : 1));
      }
      // 2. 中景林木（层层后退的树干）
      for (let i = 0; i < 50; i++) {
        this.props.push(this.prop(this.z + 1.5 + r() * 62, "mid"));
      }
      // 3. 纵深两侧与远林树墙（填充视野两侧地平线，绝无空旷草坪感）
      for (let i = 0; i < 42; i++) {
        this.props.push(this.prop(this.z + 10 + r() * (FAR - 10), "deep"));
      }
      // 4. 远景溶雾树干簇（每组含多根淡入晨雾的垂直树干）
      for (let i = 0; i < 24; i++) {
        this.props.push(this.prop(this.z + 16 + r() * (FAR - 16), "mistTrunk"));
      }
      // 5. 近中景立面林下植被（蕨类、高草、苔石、野花、蘑菇、倒木集中于 dz < 28）
      for (let i = 0; i < 64; i++) {
        this.props.push(this.prop(this.z + 0.6 + r() * 27, "understory"));
      }

      // 6. 近景高密贴地森林地表层（草丛、苔藓、松针落叶、暴露树根，仅在 dz < 22 循环保持近密远淡）
      this.groundProps = [];
      for (let i = 0; i < 96; i++) {
        this.groundProps.push(this.groundProp(this.z + 0.35 + Math.pow(r(), 1.28) * 21.6));
      }

      this.motes = Array.from({ length: 28 }, () => ({
        x: pathX(this.z + 4) + 1.2 + (r() - 0.35) * 9,
        y: 0.35 + r() * 2.9,
        z: this.z + 1.8 + r() * 22,
        ph: r() * 6.28,
        sp: 0.4 + r() * 0.8,
        sz: 1.0 + r() * 1.5,
      }));

      this.leaves = Array.from({ length: 6 }, () => ({
        x: pathX(this.z + 5) + (r() - 0.5) * 6.5,
        y: 1.6 + r() * 2.4,
        z: this.z + 3 + r() * 15,
        ph: r() * 6.28,
        sp: 0.28 + r() * 0.22,
        col: r() < 0.55 ? "#d8a44a" : "#9ec24d",
      }));

      this.flyer = { x: 0.55, y: 0.34, t: 0, speed: 0.035 };
      this.easter = null;
      this.easterSeq = 0;
      this.nextEasterAt = LP.stage.t + 8;
    },

    groundProp(z) {
      const r = Math.random;
      const side = r() < 0.5 ? -1 : 1;
      const px = pathX(z), hw = pathHalfW(z);
      const roll = r();
      const dist = hw + 0.02 + Math.pow(r(), 1.48) * 9.5;
      const kind = roll < 0.40 ? "floorMoss" : roll < 0.74 ? "floorNeedles" : roll < 0.90 ? "floorRoots" : "floorFlower";
      const vMax = kind === "floorRoots" ? 2 : 3;
      return {
        kind, v: Math.floor(r() * vMax),
        x: px + side * dist, z, scale: 0.92 + r() * 0.62,
      };
    },

    prop(z, role = "mid", fixedSide = 0) {
      const r = Math.random;
      const side = fixedSide || (r() < 0.5 ? -1 : 1);
      const px = pathX(z), hw = pathHalfW(z);

      if (role === "mistTrunk") {
        const darkSide = side < 0;
        const dist = hw + 5.0 + r() * 20.5;
        return {
          role, kind: "mistTrunk", darkSide, v: Math.floor(r() * (darkSide ? 1 : 2)),
          x: px + side * dist, z, scale: 0.92 + r() * 0.42, swayPh: 0,
        };
      }

      if (role === "roadside" || role === "mid" || role === "deep") {
        const kindRoll = r();
        // 左侧使用背光暗冷杉与暗橡树；右侧与中远景放受光树种，冷杉与松树为主体
        let kind = kindRoll < 0.56 ? "pine" : kindRoll < 0.88 ? "oak" : "birch";
        if (side < 0 && kind === "birch") kind = "oak";
        const darkSide = side < 0 && kind !== "birch";
        const dist = role === "roadside"
          ? hw + (side < 0 ? 1.15 : 1.05) + r() * 1.65
          : role === "mid"
            ? hw + 2.8 + r() * 8.4
            : hw + 8.5 + r() * 23.0;
        const vMax = darkSide ? 2 : (kind === "birch" ? 2 : 3);
        return {
          role, kind, darkSide, v: Math.floor(r() * vMax),
          x: px + side * dist, z, scale: 0.86 + r() * 0.48, swayPh: r() * 6.28,
        };
      }

      // 林下立面植被（dz < 28 内密集循环）
      const roll = r();
      if (roll < 0.36) {
        return {
          role: "understory", kind: "fern", v: Math.floor(r() * 3),
          x: px + side * (hw + 0.18 + Math.pow(r(), 1.2) * 5.2), z, scale: 0.70 + r() * 0.54, swayPh: r() * 6.28, dew: r() < 0.28,
        };
      }
      if (roll < 0.64) {
        return {
          role: "understory", kind: "grass", v: Math.floor(r() * 3),
          x: px + side * (hw - 0.05 + Math.pow(r(), 1.35) * 4.4), z, scale: 0.72 + r() * 0.52, swayPh: r() * 6.28,
        };
      }
      if (roll < 0.77) {
        return {
          role: "understory", kind: "rock", v: Math.floor(r() * 3),
          x: px + side * (hw + 0.30 + r() * 4.2), z, scale: 0.62 + r() * 0.50,
        };
      }
      if (roll < 0.91) {
        const isFlw = r() < 0.62;
        return {
          role: "understory", kind: isFlw ? "flower" : "mushroom", v: Math.floor(r() * 3),
          x: px + side * (hw + 0.10 + Math.pow(r(), 1.3) * 3.4), z, scale: 0.64 + r() * 0.42, swayPh: r() * 6.28, dew: isFlw && r() < 0.4,
        };
      }
      return {
        role: "understory", kind: "log", v: Math.floor(r() * 2),
        x: px + side * (hw + 1.2 + r() * 3.8), z, scale: 0.78 + r() * 0.38,
      };
    },

    prerender(S) {
      this.updateMetrics(S);
      const mobile = S.W < 760;
      const W = S.W + 2*this.padX, H = S.H + 2*this.padY;
      const hy = this.horizon + this.padY, sunX = this.sunX + this.padX, sunY = this.sunY + this.padY;

      // 1. 逐像素生成黎明晨空 + 柔和晨云（0.4 倍降采样保证高效烘焙与细腻渐变）
      const skyScale = 0.42;
      const sw = Math.max(64, Math.round(W * skyScale)), sh = Math.max(64, Math.round(hy * skyScale) + 4);
      const [skyHalf, shg] = U.layer(sw, sh, 1);
      const img = shg.createImageData(sw, sh);
      const d = img.data;
      const sxn = sunX / W, syn = sunY / Math.max(1, hy);

      for (let py = 0; py < sh; py++) {
        const v = py / sh;
        const r0 = v < 0.4 ? lerp(11, 36, v / 0.4) : v < 0.75 ? lerp(36, 174, (v - 0.4) / 0.35) : lerp(174, 246, (v - 0.75) / 0.25);
        const g0 = v < 0.4 ? lerp(25, 62, v / 0.4) : v < 0.75 ? lerp(62, 130, (v - 0.4) / 0.35) : lerp(130, 210, (v - 0.75) / 0.25);
        const b0 = v < 0.4 ? lerp(32, 58, v / 0.4) : v < 0.75 ? lerp(58, 86, (v - 0.4) / 0.35) : lerp(86, 144, (v - 0.75) / 0.25);

        for (let px = 0; px < sw; px++) {
          const u = px / sw;
          const dx = (u - sxn) * (W / Math.max(1, H));
          const dy = (v - syn) * 0.85;
          const dist = Math.hypot(dx, dy);
          const scatter = Math.exp(-dist * 2.5) * 0.78 + Math.exp(-dist * 7.5) * 0.45;
          // 左上角问候区域柔和压暗
          const topLeftShade = clamp(1 - Math.max(0, 0.56 - u) * Math.max(0, 0.9 - v) * 0.78, 0.42, 1);
          const cloud = U.fbm(u * 4.2 + 1.3, v * 5.8 + 0.7, 3);
          const cloudGlow = clamp((cloud - 0.46) * 2.2, 0, 1) * (0.24 + scatter * 0.52);

          const idx = (py * sw + px) * 4;
          d[idx] = clamp((r0 + scatter * 150 + cloudGlow * 55) * topLeftShade, 0, 255);
          d[idx + 1] = clamp((g0 + scatter * 115 + cloudGlow * 42) * topLeftShade, 0, 255);
          d[idx + 2] = clamp((b0 + scatter * 52 + cloudGlow * 18) * topLeftShade, 0, 255);
          d[idx + 3] = 255;
        }
      }
      shg.putImageData(img, 0, 0);

      const [bg, g] = U.layer(W, H, 1);
      g.drawImage(skyHalf, 0, 0, W, hy + 6);
      U.glow(g, sunX, sunY, H * 0.6, "#ffba6d", 0.5);
      U.glow(g, sunX, sunY, H * 0.14, "#fff6db", 0.95, 0.36);

      // 远处三层柔和浓密林冠剪影（完全消除锐利竖条天线感，树冠之下隐现深林竖影）
      const r = U.rng(11);
      const drawForestWall = (base, seed, amp, crownAmp, colTop, colBot, trunkCol, mistAlpha) => {
        const grad = U.vgrad(g, base - amp - crownAmp, base + 26, [[0, colTop], [1, colBot]]);
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, base + 28);
        for (let x = 0; x <= W + 4; x += 4) {
          const macro = U.fbm(x * 0.0040 + seed * 4.1, seed * 1.9, 3);
          const roundCrown = Math.abs(Math.sin(x * 0.024 + seed * 5.1)) * crownAmp * 0.72;
          const spire = Math.pow(U.fbm(x * 0.072 + seed * 11.2, seed * 6.1, 2), 2.1) * crownAmp * 0.78;
          g.lineTo(x, base - macro * amp - roundCrown - spire);
        }
        g.lineTo(W + 4, base + 28);
        g.closePath();
        g.fill();

        // 在林冠线下方绘制柔和竖向树干暗影（严格限制在林冠之内，绝不戳出天际线）
        g.save();
        g.clip();
        g.fillStyle = trunkCol;
        for (let x = 6; x < W; x += 13) {
          const jx = x + (r() - 0.5) * 8;
          if (Math.abs(jx - sunX) < W * 0.06 && seed === 3) continue;
          const tw = 2.0 + r() * 2.4;
          g.fillRect(jx - tw * 0.5, base - amp * 1.1, tw, amp * 1.1 + 28);
        }
        g.restore();

        if (mistAlpha > 0) {
          g.fillStyle = U.vgrad(g, base - amp * 0.85, base + H * 0.06, [
            [0, "rgba(255,216,155,0)"], [0.68, `rgba(218,192,136,${mistAlpha})`], [1, "rgba(218,192,136,0)"],
          ]);
          g.fillRect(0, base - amp * 0.85, W, amp * 0.85 + H * 0.06);
        }
      };

      drawForestWall(hy - H * 0.004, 1, H * 0.076, H * 0.022, "#839a83", "#cfc095", "rgba(116,132,108,0.18)", 0.36);
      drawForestWall(hy + H * 0.018, 2, H * 0.070, H * 0.026, "#405c47", "#8d8a64", "rgba(44,62,42,0.28)", 0.28);
      drawForestWall(hy + H * 0.036, 3, H * 0.058, H * 0.024, "#1f3425", "#354930", "rgba(18,28,18,0.38)", 0);

      // 2. 逐像素烘焙透视森林腐殖土与苔藓底纹（细腻颗粒肌理 + 斑驳冷暖色块 + 远处溶雾）
      const gScale = 0.65;
      const gW = Math.max(96, Math.round(W * gScale));
      const gH = Math.max(48, Math.round((H - hy + 8) * gScale));
      const [gHalf, ghg] = U.layer(gW, gH, 1);
      const gImg = ghg.createImageData(gW, gH);
      const gd = gImg.data;
      for (let py = 0; py < gH; py++) {
        const v = py / gH;
        const hazeBlend = Math.pow(clamp(1 - v * 2.05, 0, 1), 1.45);
        const gz = 1.6 / Math.max(0.05, v);
        for (let px = 0; px < gW; px++) {
          const u = px / gW;
          const gx = (u - 0.5) * gz * 1.45;
          const macro = U.fbm(gx * 0.58 + 3.1, gz * 0.52 + 2.4, 4);
          const micro = U.fbm(u * 26 + 9.2, v * 22 + 5.7, 2);
          const speck = ((Math.sin(px * 12.9898 + py * 78.233) * 43758.5453) % 1 + 1) % 1;
          const sunStrip = Math.exp(-Math.pow((u - sxn) * 2.1, 2)) * (1 - v * 0.45);
          const leftShade = clamp(1 - Math.max(0, 0.48 - u) * (0.28 + (1 - v) * 0.12), 0.65, 1);

          const mossMix = clamp(macro * 0.68 + micro * 0.42 - 0.12, 0, 1);
          const br = (lerp(18, 44, mossMix) + speck * 11 + sunStrip * 34) * leftShade;
          const bgc = (lerp(24, 62, mossMix) + speck * 14 + sunStrip * 30) * leftShade;
          const bb = (lerp(14, 28, mossMix) + speck * 7 + sunStrip * 9) * leftShade;

          const idx = (py * gW + px) * 4;
          const rimTint = Math.exp(-Math.pow((u - sxn) * 2.2, 2));
          const hzR = lerp(74, 130, rimTint), hzG = lerp(84, 126, rimTint), hzB = lerp(58, 86, rimTint);
          gd[idx] = clamp(lerp(br, hzR, hazeBlend), 0, 255);
          gd[idx + 1] = clamp(lerp(bgc, hzG, hazeBlend), 0, 255);
          gd[idx + 2] = clamp(lerp(bb, hzB, hazeBlend), 0, 255);
          gd[idx + 3] = 255 * U.smooth(clamp(v * 11,0,1));
        }
      }
      ghg.putImageData(gImg, 0, 0);
      g.drawImage(gHalf, 0, hy - H * .014, W, H - hy + H*.02);
      // 沿山脊的疏密树丛延伸到最左、最右的转头视野。
      for (let x=-24; x<W+24; x+=7+r()*14) {
        const h=H*(.025+r()*.086);
        const bank=r()>.34 ? IMG.pines : IMG.oaks;
        const sp=bank[Math.floor(r()*bank.length)].at(-1);
        const w=h*sp.width/sp.height;
        g.globalAlpha=.44+r()*.38;
        g.drawImage(sp,x-w*.5,hy+H*(.01+r()*.019)-h,w,h);
      }
      g.globalAlpha=1;
      g.fillStyle = U.vgrad(g, hy - H * 0.02, hy + H * 0.11, [
        [0, "rgba(218,194,142,0)"], [0.42, "rgba(205,184,132,0.22)"], [1, "rgba(205,184,132,0)"],
      ]);
      g.fillRect(0, hy - H * 0.02, W, H * 0.13);
      this.sky = bg;

      // 3. 裁剪到中右部太阳光区烘焙柔边体积光柱（减少 38% 像素填充率并避开左上文字区）
      const rayX0 = Math.round(mobile ? 0 : Math.max(0, sunX - W * .46));
      const rayW = Math.max(64, W - rayX0);
      const bakeRayLayer = (count, alphaMax, softFactor) => {
        const [cv, rg] = U.layer(rayW, H, 0.35);
        for (let k = 0; k < count; k++) {
          const x0 = (sunX - rayX0) + (r() - 0.38) * W * 0.26;
          const spread = W * (mobile ? 0.095 : 0.048 + r() * 0.062) * softFactor;
          const len = H * 1.15;
          const ang = Math.PI * (mobile ? 0.56 : 0.64) + (r() - 0.5) * 0.14;
          const y0 = sunY - H * 0.1;
          const ex = x0 + Math.cos(ang) * len, ey = y0 + Math.sin(ang) * len;
          for (const [wMul, aMul] of [[1.45, 0.25], [1.0, 0.5], [0.55, 0.7]]) {
            const gr = rg.createLinearGradient(x0, y0, ex, ey);
            gr.addColorStop(0, "rgba(255,232,175,0)");
            gr.addColorStop(0.18, `rgba(255,226,162,${alphaMax * aMul})`);
            gr.addColorStop(0.75, `rgba(255,212,140,${alphaMax * aMul * 0.42})`);
            gr.addColorStop(1, "rgba(255,212,140,0)");
            rg.fillStyle = gr;
            rg.beginPath();
            rg.moveTo(x0 - spread * 0.15 * wMul, y0);
            rg.lineTo(x0 + spread * 0.15 * wMul, y0);
            rg.lineTo(ex + spread * wMul, ey);
            rg.lineTo(ex - spread * wMul, ey);
            rg.closePath();
            rg.fill();
          }
        }
        return cv;
      };
      this.rayX0 = rayX0;
      this.rayW = rayW;
      this.raysFar = bakeRayLayer(7, mobile ? 0.12 : 0.17, 1.0);
      this.raysNear = bakeRayLayer(4, mobile ? 0.055 : 0.08, 1.35);

      // 4. 仅烘焙屏幕上方 52% 的柔焦镶边垂枝叶冠与左上角专用暗角晨雾遮罩（左上角保持暗而干净，中右上方垂枝镶边）
      const canH = Math.round(S.H * .52);
      this.canH = canH;
      const [canopy, cg] = U.layer(W, canH, 0.45);
      const gw = mobile ? W : Math.min(W * 0.56, 640);
      const vRadius = canH * 0.82;
      cg.save();
      cg.translate(gw * 0.34, canH * 0.24);
      cg.scale(mobile ? 1.05 : 1.48, 0.78);
      const vig = cg.createRadialGradient(0, 0, 12, 0, 0, vRadius);
      vig.addColorStop(0, "rgba(9,17,14,0.70)");
      vig.addColorStop(0.45, "rgba(11,20,16,0.46)");
      vig.addColorStop(0.78, "rgba(14,24,19,0.15)");
      vig.addColorStop(1, "rgba(14,24,19,0)");
      cg.fillStyle = vig;
      cg.beginPath();
      cg.arc(0, 0, vRadius, 0, Math.PI * 2);
      cg.fill();
      cg.restore();

      const cr = U.rng(88);
      const drawCanopyBough = (sx, sy, len, baseAng, leafColA, leafColB, isPine = false) => {
        cg.save();
        cg.translate(sx, sy);
        cg.rotate(baseAng);
        if (isPine) {
          // 有枝干衬底与柔焦针叶簇的松杉垂枝，由画角外自然垂落
          cg.fillStyle = leafColA;
          cg.beginPath();
          cg.moveTo(0, -18);
          cg.quadraticCurveTo(len * 0.5, -2, len * 0.94, 4);
          cg.quadraticCurveTo(len * 0.45, 16, 0, 12);
          cg.closePath();
          cg.fill();
          const clusters = 9;
          for (let c = 0; c < clusters; c++) {
            const u = 0.05 + (c / (clusters - 1)) * 0.92;
            const bx = u * len, by = Math.sin(u * 2.4) * 8 + 4;
            const tuftCount = Math.round(lerp(18, 9, u));
            const nLen = lerp(24, 13, u);
            cg.lineCap = "round";
            for (let k = 0; k < tuftCount; k++) {
              const a = Math.PI * 0.48 + (cr() - 0.5) * 0.9;
              const l = nLen * (0.65 + cr() * 0.5);
              cg.strokeStyle = cr() < 0.65 ? leafColA : leafColB;
              cg.lineWidth = 2.0 + cr() * 1.5;
              cg.beginPath(); cg.moveTo(bx + (cr() - 0.5) * 14, by - 4); cg.lineTo(bx + Math.cos(a) * l, by + Math.sin(a) * l); cg.stroke();
            }
          }
        } else {
          for (let i = 0; i < 46; i++) {
            const u = 0.04 + cr() * 0.94;
            const bx = u * len, by = Math.sin(u * 3.1) * 12 + (cr() - 0.5) * 32;
            const lw = 8 + cr() * 11, lh = 4 + cr() * 4.5;
            cg.fillStyle = cr() < 0.65 ? leafColA : leafColB;
            cg.beginPath(); cg.ellipse(bx, by, lw, lh, (cr() - 0.5) * 1.5, 0, Math.PI * 2); cg.fill();
          }
        }
        cg.restore();
      };
      // 左上角保持暗而干净，仅从右上角垂入成片柔焦松杉与阔叶枝梢给画面镶边
      drawCanopyBough(W + 22, -4, Math.min(W * 0.34, 440), Math.PI - 0.22, "rgba(11,24,18,0.88)", "rgba(56,92,40,0.66)", false);
      drawCanopyBough(W + 16, 18, Math.min(W * 0.24, 320), Math.PI - 0.34, "rgba(10,22,16,0.84)", "rgba(42,74,36,0.60)", true);
      this.canopy = canopy;
    },

    /** 动态查找避免与现存载体和左上角文字碰撞的理想出现位置 */
    spawn(idea, S) {
      const t = idea.type, mobile = S.W < 760;
      const F = this.focal;
      const safeW = Math.max(240, S.safe.r - S.safe.l);
      const active = this.carriers.filter(o => o.alive);

      // 错开侧边与前后 Z 距，防止两个载体在屏幕上叠在一起
      let side = t === "good" ? 1 : (Math.random() < 0.5 ? -1 : 1);
      if (t !== "good" && active.length > 0) {
        const last = active[active.length - 1];
        if (last.side === side) side = -side;
      }

      const c = { idea, alive: true, revealed: false, x: null, y: null, r: 46, age: 0, side, lookAge: 0, exiting: false, exitAge: 0 };

      if (t === "good") {
        c.kind = "tree";
        const revealDz = mobile ? 5.2 : 9.4;
        const roadOff = mobile ? 0.96 : 1.78;
        // 扫描找到路弯适中、在揭晓时刻稳居安全区中右部的路段坐标
        let bestWz = this.z + (mobile ? 13.5 : 18.0);
        let bestScore = -1e9;
        const zLo = this.z + (mobile ? 10.5 : 14.5), zHi = this.z + (mobile ? 17.5 : 22.5);
        for (let zTry = zLo; zTry <= zHi; zTry += 0.45) {
          const camAtRev = pathX(zTry - revealDz + 2.4) * 0.88;
          const wxTry = pathX(zTry) + roadOff;
          const dxRev = wxTry - camAtRev;
          const screenOff = dxRev * (F / revealDz);
          // 理想偏移为安全区偏右 14% ~ 26%
          const targetOff = safeW * (mobile ? 0.18 : 0.18);
          let score = -Math.abs(screenOff - targetOff);
          if (screenOff < safeW * 0.06 || screenOff > safeW * 0.34) score -= 500;
          if (active.some(o => Math.abs(o.wz - zTry) < 2.8)) score -= 200;
          if (score > bestScore) { bestScore = score; bestWz = zTry; }
        }
        const camAtRev = pathX(bestWz - revealDz + 2.4) * 0.88;
        const minWx = camAtRev + (safeW * 0.09) / (F / revealDz);
        const maxWx = camAtRev + (safeW * 0.30) / (F / revealDz);
        c.wz = bestWz;
        c.wx = clamp(pathX(bestWz) + roadOff, minWx, maxWx);
        c.wy = 0; c.grow = 0; c.revealDz = revealDz;
        // 为独立阔叶许愿树腾出前后路边空地，防止附近及正后方冷杉遮挡/戳出花冠顶部
        for (const o of this.props) {
          if ((o.kind === "pine" || o.kind === "oak" || o.kind === "birch" || o.kind === "mistTrunk")
            && o.z > c.wz - 4.2 && o.z < c.wz + 12.0 && Math.abs(o.x - c.wx) < 2.8) {
            o.x += (o.x >= c.wx ? 1 : -1) * 3.0;
          }
        }
      } else if (t === "chance") {
        c.kind = "deer";
        const targetS = mobile ? 64 : 88; // 鹿总高 ~1.82*s -> 约 140~160 CSS 像素
        const revealDz = clamp(F / targetS, 4.4, 8.0);
        c.revealDz = revealDz;
        let wz = this.z + revealDz + 5.2;
        while (active.some(o => Math.abs(o.wz - wz) < 3.2)) wz += 3.2;
        c.wz = wz;
        // 计算揭晓瞬间画面偏中或中右（规避左上角及并发载体）
        const camAtRev = pathX(wz - revealDz + 2.4) * 0.88;
        const latOff = active.length ? side * (mobile ? 0.58 : 0.92) : (mobile ? 0.25 : 0.58) * side;
        c.targetX = lerp(pathX(wz), camAtRev, 0.35) + latOff;
        c.wx = c.targetX + side * 2.8;
        c.wy = 0; c.stopped = false;
      } else if (t === "risk") {
        c.kind = "boar";
        const targetS = mobile ? 112 : 146; // 野猪高约 0.85*s (~124px)，长 ~178px
        const revealDz = clamp(F / targetS, 4.25, 7.2);
        c.revealDz = revealDz;
        let wz = this.z + revealDz + 4.4;
        while (active.some(o => Math.abs(o.wz - wz) < 3.2)) wz += 3.2;
        c.wz = wz;
        c.dir = -side;
        c.wx = pathX(wz) + side * 2.9;
        c.wy = 0;
      } else {
        c.kind = "rabbit";
        // 兔子总高约 1.20*s（含竖耳），校准至 130~145 CSS 像素高
        const targetS = mobile ? 112 : 122;
        const revealDz = clamp(F / targetS, 3.2, 6.2);
        c.revealDz = revealDz;
        let wz = this.z + revealDz + 4.2;
        while (active.some(o => Math.abs(o.wz - wz) < 3.0)) wz += 3.0;
        c.wz = wz;
        const camAtRev = pathX(wz - revealDz + 2.4) * 0.88;
        const latOff = active.length ? side * (mobile ? 0.42 : 0.72) : (mobile ? 0.28 : 0.50) * side;
        c.targetX = lerp(pathX(wz), camAtRev, 0.4) + latOff;
        c.wx = c.targetX + side * 2.1;
        c.wy = 0; c.stopped = false;
      }
      this.carriers.push(c);
      return c;
    },

    /** 手动或定期生成偶发彩蛋（松鼠爬树 / 小狐狸探头），确保处于安全视野内 */
    _spawnEaster(forceKind) {
      if (this.easter) return false;
      const kind = forceKind || (this.easterSeq++ % 2 === 0 ? "squirrel" : "fox");
      const safeL = S_SAFE.l + 40, safeR = S_SAFE.r - 70;
      if (kind === "squirrel") {
        const tree = this.props.find(o => {
          if (o.kind !== "pine" && o.kind !== "oak") return false;
          const dz = o.z - this.z;
          if (dz < 7.2 || dz > 13.5) return false;
          const pr = this.project(o.x, 0, o.z, { W: LP.stage.W, H: LP.stage.H, safe: S_SAFE });
          return pr && pr.x > S_SAFE.cx - 40 && pr.x < safeR;
        });
        if (!tree) return false;
        this.easter = { kind: "squirrel", prop: tree, age: 0, branchSide: Math.random() < 0.5 ? -1 : 1 };
        return true;
      } else {
        let fern = this.props.find(o => {
          if (o.kind !== "fern") return false;
          const dz = o.z - this.z;
          if (dz < 4.2 || dz > 12.2) return false;
          const pr = this.project(o.x, 0, o.z, { W: LP.stage.W, H: LP.stage.H, safe: S_SAFE });
          return pr && pr.x > Math.max(safeL, S_SAFE.cx - 180) && pr.x < safeR;
        });
        if (!fern) {
          fern = this.props.find(o => {
            if (o.kind !== "fern") return false;
            const dz = o.z - this.z;
            if (dz < 3.5 || dz > 14.0) return false;
            const pr = this.project(o.x, 0, o.z, { W: LP.stage.W, H: LP.stage.H, safe: S_SAFE });
            return pr && pr.x > safeL && pr.x < safeR;
          });
        }
        if (!fern) return false;
        this.easter = { kind: "fox", prop: fern, age: 0 };
        return true;
      }
    },

    // 路面、草木和动物共享以米为单位的世界坐标。只把远处地平线以外的
    // 天象与雾层烘焙成全景，各个近景物件随相机转动和脚步单独做透视投影。
    look(S) {
      const {W,H,view = {}} = S, span = S.safe.r - S.safe.l;
      this.focal = Math.min(W * .92, Math.max(W * .62, H * .45));
      const yaw = Math.atan((view.yaw || 0) * W * .19 / this.focal);
      this.cos = Math.cos(yaw);
      this.sin = Math.sin(yaw);
      this.pitch = Math.atan((view.pitch || 0) * H * .12 / this.focal);
      this.cx = S.safe.cx + (W > 760 && !S.zen && !S.dispatch ? span * .093 : 0);
      this.hy = this.horizon + this.focal * Math.tan(this.pitch);
      this.skyX = Math.round(-this.padX - this.focal * Math.tan(yaw));
      this.skyY = Math.round(-this.padY + this.hy - this.horizon);
    },

    project(x, y, z) {
      const dz = z - this.z, dx = x - this.camX;
      const depth = dz * this.cos + dx * this.sin;
      if (dz < .14 || depth < .16) return null;
      const s = this.focal / depth;
      return {x: this.cx + (dx * this.cos - dz * this.sin) * s,
              y: this.hy + (this.camY - y) * s, s, dz};
    },

    // 将点击点沿当前视线投到指定的深度平面上。
    unproject(x, y, depth) {
      const lateral = (x - this.cx) * depth / this.focal;
      return {x: this.camX + lateral * this.cos + depth * this.sin,
              y: this.camY + (this.hy - y) * depth / this.focal,
              z: this.z + depth * this.cos - lateral * this.sin};
    },

    interact(x, y, S) {
      if (S.reduceMotion) return;
      // 林间受惊的鸟从点击位置起飞，近处的鸟先动，随后树梢也传来动静。
      const center = this.unproject(x, y, 6.1);
      const dir = x > this.cx ? -1 : 1;
      for (let i=0; i<7; i++) {
        this.birds.push({
          x:center.x + U.rand(-.24,.24), y:Math.max(.16,center.y + U.rand(-.1,.18)),
          z:center.z + U.rand(0,.72), age:-i*.046, phase:U.rand(0,6.28),
          speed:U.rand(2,4), drift:dir*U.rand(.3,2.7), lift:U.rand(1.9,3), dir
        });
      }
      if (this.birds.length > 28) this.birds.splice(0,this.birds.length-28);
      if (!this.easter) {
        // 选择视线最近的一棵树或一丛蕨，彩蛋跟随它的真实位置。
        let nearest, score = Infinity;
        for (const prop of this.props) {
          if (!["oak","pine","birch","fern"].includes(prop.kind)) continue;
          const p = this.project(prop.x, prop.kind==="fern" ? .7 : 1.8, prop.z);
          if (!p || p.dz<6 || p.dz>16 || p.x<36 || p.x>S.safe.r-36) continue;
          const d = Math.hypot(p.x-x,p.y-y);
          if (d < score) { score=d; nearest=prop; }
        }
        if (nearest) {
          this.easter = {kind:nearest.kind==="fern" ? "fox" : "squirrel", prop:nearest, age:0, branchSide:dir};
          this.nextEasterAt = S.t + 28;
        }
      }
    },

    songbird(g,p,b,t) {
      // 每侧翅尖沿不同椭圆摆动，遮挡顺序随振翅交替。
      const a = b.age, phase = a*(29 - Math.min(9,a*3)) + b.phase;
      const span = Math.sin(phase), bend = Math.cos(phase), len = p.s*.19;
      g.save();
      g.globalAlpha = clamp(Math.min(a*10, (3.8-a)*1.4),0,1);
      g.translate(p.x,p.y);
      g.scale(b.dir*len,len);
      g.rotate(-.61 + .23*Math.sin(b.phase + t*3));
      const wing = (side, color) => {
        g.fillStyle = color;
        const u = .78 + side*.24*bend;
        g.beginPath(); g.moveTo(.16,0);
        g.quadraticCurveTo(.28-u*.24,span*u*.54,-.64+side*.16,span*u);
        g.quadraticCurveTo(-.48,span*.38,-.18,.09);
        g.fill();
      };
      wing(-1,"#b4b5ac");
      g.fillStyle="#282e39";
      g.beginPath(); g.moveTo(.48,-.035);
      g.bezierCurveTo(.29,-.33,.12,-.23,-.38,-.02);
      g.lineTo(-.83,-.11); g.lineTo(-.67,.065); g.lineTo(-.84,.16);
      g.lineTo(-.38,.095); g.quadraticCurveTo(.08,.26,.48,-.035); g.fill();
      g.fillStyle="#f3cda0";
      g.beginPath(); g.ellipse(.135,.074,.205,.073,-.19,0,Math.PI*2); g.fill();
      wing(1,"#354553");
      g.restore();
    },

    update(dt, t, S, raw) {
      S_SAFE = S.safe;
      S_REDUCE = S.reduceMotion;

      this.look(S);
      const distance = SPEED * dt * (S.view?.speed ?? 1);
      this.z += distance;
      this.step += distance * .85;
      const gait = this.step * Math.PI * 2;
      this.camX = pathX(this.z + 2.4) * .88 + Math.cos(gait * .5) * .032 + (S.view?.side || 0) * .66;
      this.camY = EYE + Math.sin(gait) * 0.028;
      for (const bird of this.birds) {
        bird.age += dt;
        if (bird.age <= 0) continue;
        bird.x += dt*(bird.drift + Math.sin(t*2+bird.phase)*.41);
        bird.y += dt*(bird.lift/(1+bird.age) + .19*Math.sin(t*15+bird.phase));
        bird.z += dt*(bird.speed+bird.age) + distance*.48;
      }
      this.birds = this.birds.filter(b=>b.age<3.8);

      const easterProp = this.easter ? this.easter.prop : null;
      for (const o of this.props) {
        if (o !== easterProp && o.z < this.z + 0.5) {
          const maxZ = o.role === "understory" ? 28 : FAR;
          const fixedSide = o.role === "roadside" ? (o.x >= pathX(o.z) ? 1 : -1) : 0;
          Object.assign(o, this.prop(this.z + maxZ - Math.random() * 4.5, o.role || "mid", fixedSide));
        }
      }
      for (const gProp of this.groundProps) {
        if (gProp.z < this.z + 0.35) {
          Object.assign(gProp, this.groundProp(this.z + 21.8 - Math.random() * 2.8));
        }
      }
      for (const m of this.motes) {
        m.y += Math.sin(t * m.sp + m.ph) * 0.14 * dt;
        m.x += Math.cos(t * 0.65 + m.ph) * 0.15 * dt;
        if (m.z < this.z + 0.6) {
          m.z = this.z + 8 + Math.random() * 14;
          m.x = pathX(m.z) + 1.2 + (Math.random() - 0.35) * 9;
          m.y = 0.35 + Math.random() * 2.9;
        }
      }
      for (const lf of this.leaves) {
        lf.y -= lf.sp * dt;
        lf.x += Math.sin(t * 1.4 + lf.ph) * 0.26 * dt;
        if (lf.y < 0.05 || lf.z < this.z + 0.6) {
          lf.z = this.z + 4 + Math.random() * 13;
          lf.x = pathX(lf.z) + (Math.random() - 0.5) * 6.5;
          lf.y = 2.4 + Math.random() * 1.5;
        }
      }
      this.flyer.t += dt * this.flyer.speed;
      if (this.flyer.t > 1) this.flyer.t = -0.35;

      // 偶发彩蛋调度（约每 45 秒一次）
      if (!S.reduceMotion) {
        if (!this.easter && t >= this.nextEasterAt) {
          if (this._spawnEaster()) this.nextEasterAt = t + 45;
          else this.nextEasterAt = t + 2.5;
        }
        if (this.easter) {
          this.easter.age += dt;
          const maxDur = this.easter.kind === "squirrel" ? 4.2 : 3.9;
          if (this.easter.age > maxDur || this.easter.prop.z - this.z < 1.8) this.easter = null;
        }
      }

      const cdt = S.reduceMotion ? Math.max(dt, raw * 0.65) : dt;
      for (const c of this.carriers) {
        c.age += cdt;
        // 沿路动物可以追上加速的行人，驻足时也会完成自己的动作。
        if (!c.revealed && c.x != null && c.age > (c.kind === "tree" ? 4.3 : 3.4)) S.reveal(c);
        if (c.age > 13) { c.alive = false; continue; }
        const dz = c.wz - this.z;
        if (c.kind === "tree") {
          c.grow = Math.min(1, c.grow + cdt / 3.0);
          if (dz <= (c.revealDz || 9.0) && !c.revealed) {
            c.grow = Math.max(c.grow, 0.88);
            LP.stage.reveal(c);
          }
          if (dz < 1.1) c.alive = false;
        } else if (c.kind === "deer") {
          const revealDz = c.revealDz || 7.2;
          if (!c.exiting) {
            const dx = c.targetX - c.wx;
            if (Math.abs(dx) > 0.05) {
              c.wx += Math.sign(dx) * Math.min(Math.abs(dx), 2.0 * cdt);
              c.stopped = false;
            } else {
              c.stopped = true;
              c.lookAge += cdt;
            }
            if (c.stopped && dz <= revealDz + 0.35 && !c.revealed && c.x != null) LP.stage.reveal(c);
            if (dz < revealDz) c.wz = this.z + revealDz;
            // 揭晓驻足 2.3 秒后转身步入林深
            if (c.revealed && c.lookAge > 2.3) { c.exiting = true; c.exitAge = 0; }
          } else {
            c.exitAge += cdt;
            c.wx += c.side * 2.15 * cdt;
            c.wz += distance + 1.25 * cdt; // 同步前移保持景深，绝不撞向镜头
            if (c.exitAge > 2.6) c.alive = false;
          }
        } else if (c.kind === "boar") {
          const revealDz = c.revealDz || 5.0;
          if (dz < revealDz + 1.6 || c.age > 1.35) {
            c.wx += c.dir * 2.55 * cdt;
            c.wz += distance * .96; // 横穿时保持稳定中景距离
            // 横穿时与镜头几乎同速，按到达路心的位置揭晓。
            const centerDist = Math.abs(c.wx - pathX(c.wz));
            if (!c.revealed && centerDist < .45 && c.x != null) S.reveal(c);
            if (c.revealed && centerDist > 3.5) c.alive = false;
          }
          if (dz < 1.8) c.alive = false;
        } else if (c.kind === "rabbit") {
          const revealDz = c.revealDz || 5.2;
          if (!c.exiting) {
            const dx = c.targetX - c.wx;
            if (Math.abs(dx) > 0.04) {
              c.wx += Math.sign(dx) * Math.min(Math.abs(dx), 1.85 * cdt);
              c.wy = Math.abs(Math.sin(c.age * 7.8)) * 0.32;
              c.stopped = false;
            } else {
              c.wy = 0;
              c.stopped = true;
              c.lookAge += cdt;
            }
            if (c.stopped && dz <= revealDz + 0.35 && !c.revealed && c.x != null) LP.stage.reveal(c);
            if (dz < revealDz) c.wz = this.z + revealDz;
            if (c.revealed && c.lookAge > 2.4) { c.exiting = true; c.exitAge = 0; }
          } else {
            c.exitAge += cdt;
            c.wx += c.side * 1.95 * cdt;
            c.wz += distance + 1.15 * cdt;
            c.wy = Math.abs(Math.sin(c.exitAge * 8.4)) * 0.24;
            if (c.exitAge > 2.3) c.alive = false;
          }
        }
      }
      this.carriers = this.carriers.filter(c => c.alive);
    },

    draw(g, S) {
      const { W, H } = S, t = S.t;
      g.drawImage(this.sky, this.skyX, this.skyY, W + 2*this.padX, H + 2*this.padY);

      if (this.flyer.t >= 0 && this.flyer.t <= 1) {
        const bx = this.skyX + this.padX + lerp(this.cx - W * .06, this.sunX + W * .05, this.flyer.t);
        const by = this.hy - H * 0.11 + Math.sin(this.flyer.t * 14) * 5;
        const flap = Math.sin(t * 11) * 4;
        g.strokeStyle = "rgba(42,58,48,0.65)"; g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(bx - 6, by + flap); g.quadraticCurveTo(bx - 3, by - 3, bx, by);
        g.quadraticCurveTo(bx + 3, by - 3, bx + 6, by + flap);
        g.stroke();
      }

      this.drawPath(g, S, t);

      // 先平铺绘制贴地森林地表层（苔藓、草丛、松针、落叶、小花、碎石、暴露树根），近密远淡融雾
      const groundItems = [];
      for (const gp of this.groundProps) {
        const dz = gp.z - this.z;
        if (dz <= 0.35 || dz > 22) continue;
        const p = this.project(gp.x, 0, gp.z, S);
        if (p && p.y > this.hy + 1) groundItems.push([dz, gp, p]);
      }
      groundItems.sort((a, b) => b[0] - a[0]);
      for (const [dz, gp, p] of groundItems) {
        this.drawGroundPatch(g, gp, p, dz, S);
      }

      const items = [];
      const activeAnimals = this.carriers.filter(c => c.kind !== "tree");
      const activeTrees = this.carriers.filter(c => c.kind === "tree");
      for (const o of this.props) {
        const isSmall = o.kind === "fern" || o.kind === "grass" || o.kind === "rock" || o.kind === "mushroom" || o.kind === "flower" || o.kind === "log";
        if (isSmall && o.z - this.z > 29) continue; // 远景微物剔除，省去不可见像素绘制
        if (isSmall && o !== (this.easter && this.easter.prop) && activeAnimals.some(c => Math.abs(o.z - c.wz) < 1.3 && Math.abs(o.x - c.wx) < 1.3)) continue;
        if (!isSmall && o !== (this.easter && this.easter.prop) && activeTrees.some(c => o.z > c.wz - 3.6 && o.z < c.wz + 10.5 && Math.abs(o.x - c.wx) < 2.4)) continue;
        const p = this.project(o.x, 0, o.z, S);
        if (p) items.push([p.dz, 0, o, p]);
      }
      for (const b of this.birds) {
        if (b.age <= 0) continue;
        const p = this.project(b.x,b.y,b.z);
        if (p) items.push([p.dz,3,b,p]);
      }
      for (const c of this.carriers) {
        c._groundProj = c.wy > 0 ? this.project(c.wx, 0, c.wz, S) : null;
        const p = this.project(c.wx, c.wy, c.wz, S);
        if (p) items.push([p.dz, 1, c, p]);
        else c.x = null;
      }
      if (this.easter) {
        const ep = this.project(this.easter.prop.x, 0, this.easter.prop.z, S);
        if (ep) {
          const zBias = this.easter.kind === "fox" ? 0.06 : -0.02;
          items.push([ep.dz + zBias, 2, this.easter, ep]);
        }
      }
      items.sort((a, b) => b[0] - a[0]);

      let raysFarDrawn = false;
      for (const [dz, kind, o, p] of items) {
        if (!raysFarDrawn && dz < 22) {
          raysFarDrawn = true;
          this.drawMidAtmosphere(g, S, t);
        }
        if (kind === 0) this.drawProp(g, o, p, dz, t, S);
        else if (kind === 1) this.drawCarrier(g, o, p, dz, t);
        else if (kind === 3) this.songbird(g,p,o,t);
        else if (o.kind === "squirrel") drawSquirrel(g, p, o, t);
        else drawFox(g, p, o, t);
      }
      if (!raysFarDrawn) this.drawMidAtmosphere(g, S, t);

      g.save();
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = 0.55 + 0.25 * Math.sin(t * 0.42);
      g.drawImage(this.raysNear, this.skyX + this.rayX0, this.skyY, this.rayW, H + 2*this.padY);
      g.globalAlpha = 1;
      const moteLimit = S.reduceMotion ? 12 : this.motes.length;
      for (let i = 0; i < moteLimit; i++) {
        const m = this.motes[i];
        const p = this.project(m.x, m.y, m.z, S);
        if (!p || p.dz > 22 || p.x < -20 || p.x > W + 20) continue;
        const a = clamp(1 - p.dz / 22, 0.08, 1) * (0.42 + 0.35 * Math.sin(t * 1.8 + m.ph));
        U.glow(g, p.x, p.y, Math.max(2, 0.036 * p.s * m.sz), "#ffedb8", a);
      }
      g.restore();

      if (!S.reduceMotion) {
        for (const lf of this.leaves) {
          const p = this.project(lf.x, lf.y, lf.z, S);
          if (!p || p.dz > 18 || p.dz < 1.2) continue;
          const r = clamp(0.03 * p.s, 1.8, 6.2);
          g.fillStyle = lf.col;
          g.beginPath(); g.ellipse(p.x, p.y, r, r * 0.52, t * 2.2 + lf.ph, 0, Math.PI * 2); g.fill();
        }
      }

      const pxShift = (pathX(this.z + 2.4) * 0.88 - this.camX) * 52;
      const pyShift = (this.camY - EYE) * 78;
      g.drawImage(this.canopy,clamp(this.skyX+pxShift,-2*this.padX,0),-6+pyShift+Math.min(0,this.hy-this.horizon)*.7,W+2*this.padX,this.canH+10);
    },

    drawMidAtmosphere(g, S, t) {
      const { W, H } = S;
      g.fillStyle=U.vgrad(g,this.hy-H*.04,this.hy+H*.14,[
        [0,"rgba(225,198,140,0)"],[.48,"rgba(218,192,136,.13)"],[1,"rgba(218,192,136,0)"]
      ]);
      g.fillRect(0, this.hy - H * 0.04, W, H * 0.2);

      g.save();
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = 0.62 + 0.28 * Math.sin(t * 0.38);
      g.drawImage(this.raysFar, this.skyX + this.rayX0, this.skyY, this.rayW, H + 2*this.padY);
      g.restore();
    },

    drawPath(g, S, t) {
      const stepNear = 0.6, stepMid = 1.4, stepFar = 3.0;
      const zPts = [];
      let zCur = Math.floor((this.z + 0.35) / stepNear) * stepNear;
      const zMax = this.z + FAR;
      while (zCur <= zMax) {
        zPts.push(zCur);
        const dz = zCur - this.z;
        zCur += dz < 9 ? stepNear : dz < 26 ? stepMid : stepFar;
      }

      const projRows = [];
      for (const z of zPts) {
        const dz = z - this.z;
        if (dz <= 0.25) continue;
        const px = pathX(z), hw = pathHalfW(z);
        const L = this.project(px - hw, 0, z, S);
        const R = this.project(px + hw, 0, z, S);
        if (L && R) projRows.push({ z, dz, px, hw, L, R });
      }

      if (projRows.length > 1) {
        g.beginPath();
        projRows.forEach((row, i) => (i ? g.lineTo(row.L.x, row.L.y) : g.moveTo(row.L.x, row.L.y)));
        for (let i = projRows.length - 1; i >= 0; i--) g.lineTo(projRows[i].R.x, projRows[i].R.y);
        g.closePath();
        g.fillStyle=U.vgrad(g,this.hy,this.hy+S.H*.48,[
          [0,U.mix(HAZE_COOL,HAZE_WARM,.56)],[.22,"#785d40"],[.62,"#57412b"],[1,"#37271a"]
        ]);
        g.fill();

        for (const [r0, r1] of [[0.24, 0.39], [0.61, 0.76]]) {
          g.beginPath();
          projRows.forEach((row, i) => {
            const x = lerp(row.L.x, row.R.x, r0);
            const y=lerp(row.L.y,row.R.y,r0);
            i ? g.lineTo(x,y) : g.moveTo(x,y);
          });
          for (let i = projRows.length - 1; i >= 0; i--) {
            const {L,R}=projRows[i];
            g.lineTo(lerp(L.x,R.x,r1),lerp(L.y,R.y,r1));
          }
          g.closePath();
          g.fillStyle = "rgba(28,18,10,0.14)";
          g.fill();
        }

        g.strokeStyle = "rgba(32,48,22,0.34)"; g.lineWidth = 7;
        g.beginPath(); projRows.forEach((r, i) => (i ? g.lineTo(r.L.x, r.L.y) : g.moveTo(r.L.x, r.L.y))); g.stroke();
        g.beginPath(); projRows.forEach((r, i) => (i ? g.lineTo(r.R.x, r.R.y) : g.moveTo(r.R.x, r.R.y))); g.stroke();
      }

      // 小路与路肩的落叶碎石及暴露树根
      const zStart = Math.floor((this.z + 1) / 2.0) * 2.0;
      for (let wz = zStart; wz < this.z + 20; wz += 2.0) {
        const dz = wz - this.z;
        const hash = Math.abs(Math.sin(wz * 12.9898) * 43758.5453) % 1;
        const px = pathX(wz) + (hash - 0.5) * pathHalfW(wz) * 1.45;
        const p = this.project(px, 0, wz, S);
        if (!p || p.y <= this.hy + 2 || p.x < -80 || p.x > S.W + 80) continue;

        const lt = IMG.litter[Math.floor(hash * 3) % 3];
        const lw = 0.88 * p.s, lh = lw * (lt.height / lt.width) * 0.65;
        g.globalAlpha = clamp((1 - dz / 20) * 0.90, 0, 0.90);
        g.drawImage(lt, p.x - lw / 2, p.y - lh / 2, lw, lh);
        g.globalAlpha = 1;

        if (hash > 0.86 && dz < 16) {
          const dir = hash > 0.93 ? 1 : -1;
          const hw = pathHalfW(wz);
          const xBase = pathX(wz) + dir * hw * 1.06;
          const p0 = this.project(xBase, 0.035, wz, S);
          const p1 = this.project(xBase - dir * 0.34, 0.015, wz + 0.32, S);
          const p2 = this.project(xBase - dir * 0.68, 0.004, wz + 0.14, S);
          const p3 = this.project(xBase - dir * 0.88, 0, wz + 0.44, S);
          const pb = this.project(xBase - dir * 0.60, 0, wz + 0.64, S);
          if (p0 && p1 && p2 && p3 && pb) {
            const rw = Math.max(3, 0.095 * p.s);
            g.fillStyle = "rgba(10,14,10,0.34)";
            g.beginPath();
            g.moveTo(p0.x, p0.y - rw * 0.25);
            g.bezierCurveTo(p1.x, p1.y - rw * 0.12, p2.x, p2.y, p3.x, p3.y + 1);
            g.bezierCurveTo(p2.x, p2.y + rw * 0.25, p1.x, p1.y + rw * 0.48, p0.x, p0.y + rw * 0.72);
            g.closePath(); g.fill();
            g.fillStyle = "#4d3423";
            g.beginPath();
            g.moveTo(p0.x, p0.y - rw * 0.52);
            g.bezierCurveTo(p1.x, p1.y - rw * 0.30, p2.x, p2.y - rw * 0.10, p3.x, p3.y);
            g.bezierCurveTo(p2.x, p2.y + rw * 0.12, p1.x, p1.y + rw * 0.28, p0.x, p0.y + rw * 0.45);
            g.closePath(); g.fill();
            g.beginPath();
            g.moveTo(p1.x, p1.y - rw * 0.14);
            g.quadraticCurveTo(p2.x, pb.y - rw * 0.04, pb.x, pb.y);
            g.quadraticCurveTo(p2.x, pb.y + rw * 0.06, p1.x, p1.y + rw * 0.16);
            g.closePath(); g.fill();
            g.strokeStyle = "rgba(222,175,112,0.45)"; g.lineWidth = Math.max(0.8, rw * 0.16);
            g.beginPath(); g.moveTo(p0.x, p0.y - rw * 0.34); g.bezierCurveTo(p1.x, p1.y - rw * 0.20, p2.x, p2.y - rw * 0.06, p3.x, p3.y); g.stroke();
          }
        }
      }

      // 小路与两侧林地上的斜向树影与晨光光斑交错（自然斑驳投射，无水平横条）
      const shadowBase = Math.floor(this.z / 2.1) * 2.1;
      for (let sz = shadowBase + 0.8; sz < this.z + 28; sz += 2.1) {
        const h = Math.abs(Math.sin(sz * 7.31) * 43758.5453) % 1;
        if (h > 0.72) continue;
        const lat = ((h * 1.9) % 1 - 0.45) * 11.0;
        const sp = this.project(pathX(sz) + lat, 0, sz, S);
        if (!sp || sp.y <= this.hy + 2) continue;
        const sw = Math.max(32, (2.4 + h * 2.5) * sp.s), sh = Math.max(9, 0.82 * sp.s);
        g.globalAlpha = clamp((1 - sp.dz / 28) * 0.68, 0, 0.68);
        g.drawImage(IMG.shadowBand, sp.x - sw * 0.5, sp.y - sh * 0.5, sw, sh);
      }
      g.globalAlpha = 1;

      const spotBase = Math.floor(this.z / 2.4) * 2.4;
      g.save();
      g.globalCompositeOperation = "lighter";
      for (let sz = spotBase + 1.0; sz < this.z + 28; sz += 2.4) {
        const swayX = Math.sin(t * 1.35 + sz * 0.8) * 0.14;
        const h = Math.abs(Math.sin(sz * 19.73) * 43758.5453) % 1;
        const lat = (h - 0.30) * 8.0; // 跨越小路并散落两侧林地
        const sp = this.project(pathX(sz) + lat + swayX, 0, sz, S);
        if (!sp || sp.y <= this.hy + 2) continue;
        const a = clamp(1 - sp.dz / 28, 0, 1) * (0.16 + 0.04 * Math.sin(t * 1.9 + sz));
        const rx = Math.max(14, (1.45 + h * 1.15) * sp.s), ry = Math.max(4, 0.39 * sp.s);
        drawGroundGlow(g, sp.x, sp.y, rx, ry, h > 0.55 ? "#d8ee76" : "#ffd88e", a);
      }
      g.restore();
    },

    drawGroundPatch(g, gp, p, dz, S) {
      const fog = clamp((dz - 2) / 20, 0, 1);
      const nearIn = dz < 0.9 ? clamp((dz - 0.35) / 0.55, 0, 1) : 1;
      const farOut = dz > 16 ? clamp((22 - dz) / 6, 0, 1) : 1;
      const alpha = nearIn * farOut * 0.92;
      if (alpha <= 0.02) return;

      const bankList = gp.kind === "floorMoss" ? IMG.floorMoss
        : gp.kind === "floorNeedles" ? IMG.floorNeedles
          : gp.kind === "floorRoots" ? IMG.floorRoots
            : IMG.flowers;
      const bank = bankList[gp.v % bankList.length];
      const maxTier = bank.length - 1;
      const tier = Math.min(maxTier, Math.floor(fog * (maxTier + 0.8)));
      const img = bank[tier];
      const worldW = gp.kind === "floorFlower" ? 0.58 * gp.scale : 1.72 * gp.scale;
      const lw = worldW * p.s;
      const lh = gp.kind === "floorFlower"
        ? lw * (img.height / img.width)
        : lw * (img.height / img.width) * 0.62;
      if (lw < 4 || p.x + lw * 0.6 < 0 || p.x - lw * 0.6 > S.W) return;

      g.globalAlpha = alpha;
      g.drawImage(img, p.x - lw * 0.5, p.y - lh * (gp.kind === "floorFlower" ? 0.92 : 0.5), lw, lh);
      g.globalAlpha = 1;
    },

    drawProp(g, o, p, dz, t, S) {
      const fog = Math.pow(clamp(dz / FAR, 0, 1), 0.72);
      const alpha = clamp((FAR - dz) / 10, 0, 1);
      if (alpha <= 0.02) return;

      let bank, worldH;
      if (o.kind === "mistTrunk") {
        bank = o.darkSide ? IMG.mistTrunksDark[0] : IMG.mistTrunks[o.v % 2];
        worldH = 6.4 * o.scale;
      } else if (o.kind === "pine") {
        bank = o.darkSide ? IMG.pinesDark[o.v % 2] : IMG.pines[o.v];
        worldH = 6.6 * o.scale;
      } else if (o.kind === "oak") {
        bank = o.darkSide ? IMG.oaksDark[o.v % 2] : IMG.oaks[o.v];
        worldH = 5.5 * o.scale;
      } else if (o.kind === "birch") {
        bank = IMG.birches[o.v]; worldH = 5.8 * o.scale;
      } else if (o.kind === "fern") {
        bank = IMG.ferns[o.v]; worldH = 0.78 * o.scale;
      } else if (o.kind === "rock") {
        bank = IMG.rocks[o.v]; worldH = 0.70 * o.scale;
      } else if (o.kind === "log") {
        bank = IMG.logs[o.v]; worldH = 0.75 * o.scale;
      } else if (o.kind === "mushroom") {
        bank = IMG.mushrooms[o.v]; worldH = 0.34 * o.scale;
      } else if (o.kind === "flower") {
        bank = IMG.flowers[o.v]; worldH = 0.42 * o.scale;
      } else {
        bank = IMG.grass[o.v]; worldH = 0.50 * o.scale;
      }

      const maxTier = bank.length - 1;
      const tier = Math.min(maxTier, Math.floor(fog * (maxTier + 0.85)));
      const img = bank[tier];
      const sh = worldH * p.s, sw = sh * (img.width / img.height);
      if (sw < 1.2 || p.x + sw * 0.65 < 0 || p.x - sw * 0.65 > S.W) return;

      const isTree = o.kind === "pine" || o.kind === "oak" || o.kind === "birch";
      if (fog < 0.65) {
        if (isTree) {
          drawShadow(g, p.x - sw * 0.24, p.y + 1, sw * 0.44, Math.max(2, sw * 0.085), (1 - fog) * 0.50 * alpha);
          drawShadow(g,p.x,p.y,sw*.24,Math.max(2,sw*.045),(1-fog)*.93*alpha);
        } else if (o.kind === "rock" || o.kind === "log" || o.kind === "fern") {
          drawShadow(g, p.x - sw * 0.08, p.y + 1, sw * 0.45, Math.max(2, sh * 0.15), (1 - fog) * 0.44 * alpha);
        }
      }

      const canSway = !S_REDUCE && dz < 22 && o.kind !== "mistTrunk" && o.kind !== "rock" && o.kind !== "log" && o.kind !== "mushroom";
      const sway = canSway ? Math.sin(t * (isTree ? 0.95 : 1.9) + (o.swayPh || 0)) * (isTree ? 0.013 : 0.042) : 0;

      g.globalAlpha = alpha;
      if (Math.abs(sway) > 0.001) {
        g.save();
        g.translate(p.x, p.y);
        g.transform(1, 0, sway, 1, 0, 0);
        g.drawImage(img, -sw / 2, -sh, sw, sh);
        g.restore();
      } else {
        g.drawImage(img, p.x - sw / 2, p.y - sh, sw, sh);
      }

      if (o.dew && dz < 14 && !S_REDUCE) {
        const glint = Math.pow(Math.max(0, Math.sin(t * 2.6 + o.z * 3.1)), 14);
        if (glint > 0.08) {
          g.save(); g.globalCompositeOperation = "lighter";
          U.glow(g, p.x + sw * 0.12, p.y - sh * 0.65, Math.max(3, 6 * glint), "#fff8d6", glint * 0.9, 0.45);
          g.restore();
        }
      }
      g.globalAlpha = 1;
    },

    drawCarrier(g, c, p, dz, t) {
      const col = LP.TYPES[c.idea.type].color;
      if (c.kind === "tree") {
        drawMiracleTree(g, p, dz, c, t, col);
        return;
      }

      // 摄像机前方安全距离保护：任何动物不得直冲镜头变成巨大平涂色块
      const minDz = c.kind === "rabbit" ? 2.4 : 3.2;
      if (dz < minDz) { c.x = null; return; }
      const nearFade = dz < minDz + 0.85 ? clamp((dz - minDz) / 0.85, 0, 1) : 1;
      const exitFade = c.exiting
        ? 1 - clamp(((c.exitAge || 0) - 1.2) / 1.1, 0, 1)
        : (c.kind === "boar" && c.revealed ? clamp((3.6 - Math.abs(c.wx - pathX(c.wz))) / 1.1, 0, 1) : 1);
      const alpha = nearFade * exitFade;
      if (alpha <= 0.02) { c.x = null; return; }

      if (c.kind === "deer") {
        drawDeer(g, p.x, p.y, p.s, c, t, col, alpha);
      } else if (c.kind === "boar") {
        drawBoar(g, p.x, p.y, p.s, c, t, col, alpha);
      } else {
        drawRabbit(g, p.x, p.y, p.s, c, t, col, alpha);
      }
    },
  });
})();
