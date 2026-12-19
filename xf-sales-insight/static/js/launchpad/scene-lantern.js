/* 场景二 · 灯笼夜路：初夜蓝调时刻，提红纸灯笼漫步江南乡间石板路。
 * 视觉架构：
 *   - 天空与天象：逐像素蓝调夜空（深靛蓝→钴蓝→地平线余暖，左上角问候区柔暗过渡），倾斜银河带含暗尘埃裂隙与星团，
 *     带真实地照（Earthshine）及月海肌理的纤细弯月，受月光照亮边缘的薄卷云，闪烁亮星与偶发流星；
 *   - 远景层次：三层逐像素法线着色远山（月光山脊亮边 + 山谷雾化）、高低错落江南粉墙黛瓦村落与跳动暖窗灯；
 *   - 中景水田与林木：仅左侧水田区域倒映天光、月影、村火、青秧与萤光，接岸石拱小桥，2× 细叶层次翠竹与老柳；
 *   - 近景青石小径：12 变体不规则错缝青石板（圆角多边形、倾斜角度、立体前缘、裂纹与斑块青苔）+ 石面动态积水洼倒影
 *     + 石缝青苔小草 + 两侧渐融泥草过渡边缘，近大远密符合透视；
 *   - 植被与冷暖光照：自然弯垂草叶与羽状芦苇（2× 冷暖精灵），随灯笼摆动动态切换受光面与背向投影；
 *   - 主角灯笼：物理摆锤竹挑杆 + 麻绳握把，逐像素 3D 透光红纸与竹骨纹理、跳动烛芯与滞后红穗；
 *   - 萤火虫与点子载体：三档景深环境萤火虫 + 水面倒影；
 *     「喜讯/机会/人才」为大尺寸高精脉纹发光萤火虫（人才为双萤共舞）；
 *     「留意（risk）」为可爱圆滚滚半透明中式小幽灵（豆豆眼、红晕、飘带、手提留意红迷你灯笼，探头吓一跳→举灯眨眼揭晓→害羞飘走），
 *     平时约每 45 秒还有小幽灵从老树或石桥后探出半个脑袋偷看的彩蛋。
 */
(function () {
  "use strict";
  const LP = window.LP, U = LP.u;
  const EYE = 1.56;
  const SPEED = 1.05;
  const FAR = 68;
  const LOOP = 72;
  const NIGHT = "#0a1426";

  // 周期平滑乡间小路中心线（无缝循环，避免远处跳跃）
  const pathX = z => {
    const a = (z / LOOP) * Math.PI * 2;
    return 0.72 * Math.cos(a + 0.35) + 0.32 * Math.sin(a * 2 + 0.9);
  };

  // 路两侧有机起伏边缘偏移（避免一刀切直边）
  const roadEdgeL = z => -1.04 - 0.14 * Math.sin(z * 0.43 + 0.7) - 0.07 * Math.cos(z * 1.17);
  const roadEdgeR = z => 1.04 + 0.14 * Math.sin(z * 0.39 + 2.1) + 0.07 * Math.cos(z * 1.09);

  /** 绘制一条带体积明暗、自然弯垂与叶缘高光的草叶 */
  function drawBlade(g, x0, y0, cx, cy, x1, y1, wBase, cBase, cMid, cHighlight, rimSide) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const bx0 = x0 - nx * wBase * 0.5, by0 = y0 - ny * wBase * 0.5;
    const bx1 = x0 + nx * wBase * 0.5, by1 = y0 + ny * wBase * 0.5;
    const mx0 = cx - nx * wBase * 0.28, my0 = cy - ny * wBase * 0.28;
    const mx1 = cx + nx * wBase * 0.28, my1 = cy + ny * wBase * 0.28;

    const grad = g.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, cBase);
    grad.addColorStop(0.58, cMid);
    grad.addColorStop(1, cHighlight);
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(bx0, by0);
    g.quadraticCurveTo(mx0, my0, x1, y1);
    g.quadraticCurveTo(mx1, my1, bx1, by1);
    g.closePath();
    g.fill();

    g.strokeStyle = cHighlight;
    g.lineWidth = Math.max(0.65, wBase * 0.22);
    g.lineCap = "round";
    g.beginPath();
    if (rimSide >= 0) {
      g.moveTo(bx1, by1);
      g.quadraticCurveTo(mx1, my1, x1, y1);
    } else {
      g.moveTo(bx0, by0);
      g.quadraticCurveTo(mx0, my0, x1, y1);
    }
    g.stroke();
  }

  const SLAB_CFGS = [
    { seed: 101, rx: 0.41, ry: 0.34, tilt: -0.07, p: 3.2, h: [0.07, 0.4, 0.08, 1.2, 0.03, 0.5], puddle: null },
    { seed: 202, rx: 0.39, ry: 0.35, tilt: 0.09, p: 2.9, h: [-0.08, 0.8, 0.09, 2.5, 0.04, 1.1], puddle: { x: 0.06, y: -0.04, rx: 0.42, ry: 0.34 } },
    { seed: 303, rx: 0.42, ry: 0.32, tilt: -0.11, p: 2.6, h: [0.06, -0.5, -0.07, 0.7, 0.03, 2.0], puddle: null },
    { seed: 404, rx: 0.37, ry: 0.36, tilt: 0.06, p: 3.5, h: [-0.05, 1.3, 0.08, -0.9, 0.04, 0.2], puddle: null },
    { seed: 505, rx: 0.43, ry: 0.31, tilt: 0.12, p: 2.8, h: [0.09, 0.2, 0.06, 3.1, 0.03, 1.7], puddle: { x: -0.08, y: 0.02, rx: 0.44, ry: 0.36 } },
    { seed: 606, rx: 0.38, ry: 0.35, tilt: -0.05, p: 3.1, h: [-0.06, 2.1, -0.09, 1.8, 0.04, 0.9], puddle: null },
    { seed: 707, rx: 0.40, ry: 0.33, tilt: 0.04, p: 2.5, h: [0.05, -1.1, 0.07, 0.4, 0.03, 2.4], puddle: null },
    { seed: 808, rx: 0.36, ry: 0.37, tilt: -0.10, p: 3.4, h: [-0.07, 0.6, 0.08, 2.9, 0.04, 1.3], puddle: { x: 0.04, y: 0.04, rx: 0.40, ry: 0.34 } },
    { seed: 909, rx: 0.42, ry: 0.34, tilt: 0.08, p: 3.0, h: [0.08, 1.7, -0.06, 2.2, 0.03, 0.6], puddle: null },
    { seed: 1010, rx: 0.37, ry: 0.33, tilt: -0.08, p: 2.7, h: [-0.09, -0.3, 0.07, 1.4, 0.04, 2.8], puddle: null },
    { seed: 1111, rx: 0.41, ry: 0.35, tilt: 0.10, p: 3.3, h: [0.06, 2.6, 0.08, -1.6, 0.03, 1.0], puddle: null },
    { seed: 1212, rx: 0.38, ry: 0.31, tilt: -0.04, p: 2.4, h: [-0.05, 0.9, -0.07, 0.5, 0.04, 1.9], puddle: null },
  ];

  /** 烘焙不规则圆角青石板精灵（多边形有机轮廓、自然歪斜、立体前缘厚度、裂纹、青苔与凹陷积水湿边，冷月/暖灯双Pass） */
  function bakeSlabPair(cfg, w = 176, h = 112) {
    const r = U.rng(cfg.seed);
    const [cCool, gCool] = U.layer(w, h, 1);
    const [cWarm, gWarm] = U.layer(w, h, 1);
    const imgC = gCool.createImageData(w, h);
    const imgW = gWarm.createImageData(w, h);

    const cx = w * 0.5, cy = h * 0.41;
    const rx = w * cfg.rx * 0.88, ry = h * cfg.ry * 0.82;
    const ct = Math.cos(-cfg.tilt), st = Math.sin(-cfg.tilt);
    const [h2, p2, h3, p3, h5, p5] = cfg.h;
    const crackAng = (r() - 0.5) * 1.4;
    const crackOff = (r() - 0.5) * 0.38;
    const seedX = r() * 45, seedY = r() * 45;
    const riserPx = 7.2;

    const evalStone = (px, py) => {
      const dx = px - cx, dy = py - cy;
      const lx = dx * ct - dy * st;
      const ly = dx * st + dy * ct;
      const ux = lx / rx, uy = ly / ry;
      const ang = Math.atan2(uy, ux);
      const superR = Math.pow(Math.pow(Math.abs(ux), cfg.p) + Math.pow(Math.abs(uy), cfg.p), 1 / cfg.p);
      const shapeMod = 1 + h2 * Math.cos(2 * ang + p2) + h3 * Math.cos(3 * ang + p3) + h5 * Math.cos(5 * ang + p5);
      const edgeN = (U.noise2(px * 0.075 + seedX, py * 0.075 + seedY) - 0.5) * 0.10;
      const dNorm = superR / (shapeMod + edgeN);
      return { dNorm, ux, uy };
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const top = evalStone(x, y);
        const inTop = top.dNorm <= 1.0;
        let inRiser = false, inShadow = false, riserFrac = 0;
        let ux = top.ux, uy = top.uy, dEdge = 1.0 - top.dNorm;

        if (!inTop) {
          const rCheck = evalStone(x, y - riserPx);
          if (rCheck.dNorm <= 1.0) {
            inRiser = true;
            riserFrac = U.clamp((1 - rCheck.dNorm) * 6, 0, 1);
            ux = rCheck.ux; uy = rCheck.uy;
          } else {
            const sCheck = evalStone(x, y - riserPx - 5.5);
            if (sCheck.dNorm <= 1.02) inShadow = true;
          }
        }

        const idx = (y * w + x) * 4;
        if (inShadow) {
          const sa = U.clamp((1.02 - evalStone(x, y - riserPx - 5.5).dNorm) * 4.2, 0, 1) * 0.6;
          imgC.data[idx] = 3; imgC.data[idx + 1] = 6; imgC.data[idx + 2] = 10; imgC.data[idx + 3] = Math.round(sa * 175);
          imgW.data[idx] = 6; imgW.data[idx + 1] = 3; imgW.data[idx + 2] = 2; imgW.data[idx + 3] = Math.round(sa * 175);
          continue;
        }
        if (!inTop && !inRiser) continue;

        const grain = U.fbm(x * 0.09 + seedX, y * 0.09 + seedY, 4);
        const micro = U.noise2(x * 0.36 + seedX, y * 0.36 + seedY);
        const edgeBevel = inTop ? U.clamp(dEdge * 4.5, 0, 1) : 1;

        // 表面自然裂隙
        const cLine = (ux - crackOff) * Math.cos(crackAng) + uy * Math.sin(crackAng);
        const crackN = U.noise2(x * 0.14 + 9, y * 0.14 + 3) - 0.5;
        const crack = Math.exp(-Math.pow((cLine + crackN * 0.18) * 18, 2)) * (0.45 + 0.55 * grain);

        // 不规则边角成簇斑块青苔
        const mossPatch = U.fbm(x * 0.044 + seedX + 31, y * 0.044 + seedY + 13, 3);
        const mossN = U.fbm(x * 0.14 + seedX + 21, y * 0.14 + seedY + 7, 3);
        const edgeBias = inTop ? (1 - U.clamp(dEdge * 2.2, 0, 1)) : 0.7;
        const moss = mossPatch > 0.45
          ? U.clamp((mossN * 0.62 + edgeBias * 0.58 - 0.66) * 4.0, 0, 1) * U.clamp((mossPatch - 0.45) * 4.2, 0, 1)
          : 0;

        // 凹陷水洼潮湿加深圈
        let wetBasin = 0;
        if (inTop && cfg.puddle) {
          const pd = Math.hypot((ux - cfg.puddle.x) / cfg.puddle.rx, (uy - cfg.puddle.y) / cfg.puddle.ry) + (grain - 0.5) * 0.25;
          wetBasin = U.clamp((1.22 - pd) * 2.2, 0, 1);
        }

        const damp = U.clamp((grain - 0.44) * 2.4, 0, 1);
        let lightCool = 0.52 + (ux * 0.16 - uy * 0.22) + (grain - 0.5) * 0.42;
        let lightWarm = 0.56 + (ux * 0.26 + uy * 0.24) + (grain - 0.5) * 0.46;
        if (inRiser) {
          lightCool *= 0.22;
          lightWarm *= 0.20;
        } else {
          if (dEdge < 0.13 && (uy < -0.2 || ux > 0.25)) lightCool += 0.34;
          if (dEdge < 0.14 && (uy > 0.2 || ux > 0.2)) lightWarm += 0.44;
          if (dEdge < 0.06) { lightCool += 0.12; lightWarm += 0.16; }
        }
        lightCool *= (0.72 + 0.28 * edgeBevel) * (1 - crack * 0.78) * (1 - wetBasin * 0.34);
        lightWarm *= (0.72 + 0.28 * edgeBevel) * (1 - crack * 0.78) * (1 - wetBasin * 0.30);

        let cr = 24 + lightCool * 42 + micro * 11 + damp * 12;
        let cg = 34 + lightCool * 54 + micro * 13 + damp * 15;
        let cb = 50 + lightCool * 70 + micro * 15 + damp * 20;
        if (moss > 0.02) {
          cr = U.lerp(cr, 11 + lightCool * 12, moss);
          cg = U.lerp(cg, 30 + lightCool * 24, moss);
          cb = U.lerp(cb, 22 + lightCool * 14, moss);
        }

        let wr = 46 + lightWarm * 110 + micro * 16 + damp * 24;
        let wg = 32 + lightWarm * 74 + micro * 11 + damp * 16;
        let wb = 19 + lightWarm * 38 + micro * 7 + damp * 8;
        if (moss > 0.02) {
          wr = U.lerp(wr, 28 + lightWarm * 36, moss);
          wg = U.lerp(wg, 40 + lightWarm * 48, moss);
          wb = U.lerp(wb, 15 + lightWarm * 16, moss);
        }

        const edgeAA = inTop ? U.clamp(dEdge * 16, 0, 1) : riserFrac;
        const alpha = Math.round((inRiser ? 242 : 252) * edgeAA);
        imgC.data[idx] = U.clamp(cr, 0, 255);
        imgC.data[idx + 1] = U.clamp(cg, 0, 255);
        imgC.data[idx + 2] = U.clamp(cb, 0, 255);
        imgC.data[idx + 3] = alpha;

        imgW.data[idx] = U.clamp(wr, 0, 255);
        imgW.data[idx + 1] = U.clamp(wg, 0, 255);
        imgW.data[idx + 2] = U.clamp(wb, 0, 255);
        imgW.data[idx + 3] = alpha;
      }
    }
    gCool.putImageData(imgC, 0, 0);
    gWarm.putImageData(imgW, 0, 0);
    return {
      cool: cCool, warm: cWarm, w, h,
      puddle: cfg.puddle ? {
        nx: (cx + cfg.puddle.x * rx) / w,
        ny: (cy + cfg.puddle.y * ry) / h,
        nrx: (cfg.puddle.rx * rx) / w,
        nry: (cfg.puddle.ry * ry) / h,
        tilt: cfg.tilt,
      } : null,
    };
  }

  /** 烘焙石缝青苔与嫩小草簇精灵（填补石板缝隙与路侧泥草过渡） */
  function bakeCrevicePair(seed) {
    const w = 84, h = 56, sc = 1.5;
    const [cCool, gCool] = U.layer(w, h, sc);
    const [cWarm, gWarm] = U.layer(w, h, sc);
    const r = U.rng(seed);
    const cx = w * 0.5, baseY = h - 8;

    const mounds = Array.from({ length: 6 }, () => ({
      x: cx + (r() - 0.5) * 34,
      y: baseY - r() * 6,
      rx: 6 + r() * 7,
      ry: 3 + r() * 2.8,
    }));
    const blades = Array.from({ length: 8 }, (_, i) => {
      const t = i / 7 - 0.5;
      const x0 = cx + t * 24 + (r() - 0.5) * 6;
      const bh = 12 + r() * 19;
      const lean = t * 18 + (r() - 0.5) * 14;
      return { x0, y0: baseY - 2, cx: x0 + lean * 0.4, cy: baseY - bh * 0.58, x1: x0 + lean, y1: baseY - bh, wb: 1.8 + r() * 1.2 };
    });

    const paint = (g, warm) => {
      for (const m of mounds) {
        const mg = g.createRadialGradient(m.x, m.y - 1, 0.5, m.x, m.y, m.rx);
        mg.addColorStop(0, warm ? "rgba(52,66,28,0.9)" : "rgba(18,40,34,0.92)");
        mg.addColorStop(0.65, warm ? "rgba(32,40,18,0.75)" : "rgba(10,24,22,0.78)");
        mg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = mg;
        g.beginPath(); g.ellipse(m.x, m.y, m.rx, m.ry, 0, 0, Math.PI * 2); g.fill();
      }
      for (const b of blades) {
        if (warm) {
          drawBlade(g, b.x0, b.y0, b.cx, b.cy, b.x1, b.y1, b.wb, "#1c180c", "#685622", "#e4b25c", 1);
        } else {
          drawBlade(g, b.x0, b.y0, b.cx, b.cy, b.x1, b.y1, b.wb, "#071116", "#163338", "#3c687c", 1);
        }
      }
    };
    paint(gCool, false);
    paint(gWarm, true);
    return { cool: cCool, warm: cWarm, w, h };
  }

  /** 烘焙自然弯垂的草丛/芦苇/夜花精灵（柔和蓬松芦苇穗 + 深沉青蓝夜草，去除了呆板射线感） */
  function bakeTuftPair(variantSeed, kind) {
    const w = 160, h = 196, sc = 1.5;
    const [cCool, gCool] = U.layer(w, h, sc);
    const [cWarm, gWarm] = U.layer(w, h, sc);
    const cx = w * 0.5, baseY = h - 10;
    const r = U.rng(variantSeed);
    const windBias = (r() - 0.5) * 18;
    const blades = [];
    const count = kind === "reed" ? 13 : 16;

    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1) - 0.5;
      const spread = t * w * 0.48 + windBias + (r() - 0.5) * 16;
      const bh = (kind === "reed" ? 0.56 : 0.38) * h + r() * h * 0.34 - Math.abs(t) * h * 0.14;
      const x0 = cx + t * 18 + (r() - 0.5) * 6;
      const x1 = cx + spread * 1.15;
      const y1 = baseY - bh;
      // 控制点让叶片自然向一侧弯曲垂落
      const ctrlX = U.lerp(x0, x1, 0.42) - spread * 0.14;
      const ctrlY = U.lerp(baseY, y1, 0.58) - bh * 0.08;
      const wb = 2.6 + r() * 2.2;
      const depth = r();
      blades.push({
        t, x0, y0: baseY, ctrlX, ctrlY, x1, y1, wb, depth,
        hasPlume: kind === "reed" && i % 4 === 1 && bh > h * 0.52,
        hasFlower: kind === "flower" && i % 4 === 2,
      });
    }
    // 底部点缀几片矮贴地草叶增强接地感
    for (let k = 0; k < 5; k++) {
      const t = (k / 4) - 0.5;
      blades.push({
        t, x0: cx + t * 20, y0: baseY,
        ctrlX: cx + t * 28, ctrlY: baseY - 22,
        x1: cx + t * 38 + (r() - 0.5) * 8, y1: baseY - (20 + r() * 22),
        wb: 3.2, depth: 0.9, hasPlume: false, hasFlower: false,
      });
    }
    blades.sort((a, b) => a.depth - b.depth);

    const paintSet = (g, warm) => {
      const rg = g.createRadialGradient(cx, baseY - 2, 2, cx, baseY, 28);
      rg.addColorStop(0, warm ? "rgba(24,13,7,0.8)" : "rgba(4,9,15,0.82)");
      rg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = rg;
      g.beginPath(); g.ellipse(cx, baseY - 2, 28, 9, 0, 0, Math.PI * 2); g.fill();

      for (const b of blades) {
        const faceRight = U.clamp((b.t + 0.5) * 0.8 + b.depth * 0.35, 0, 1);
        let cBase, cMid, cHi;
        if (warm) {
          cBase = U.mix("#18110b", "#452813", faceRight * 0.68);
          cMid = U.mix("#262115", "#b26a2a", faceRight * 0.92);
          cHi = U.mix("#454030", "#ffd17f", Math.pow(faceRight, 0.78));
        } else {
          // 深沉的夜间冷绿-靛青色调，避免偏灰白过曝
          cBase = "#071017";
          cMid = U.mix("#0d1d24", "#1b3640", b.depth * 0.8);
          cHi = U.mix("#1a323e", "#49718e", 0.25 + b.depth * 0.58);
        }
        drawBlade(g, b.x0, b.y0, b.ctrlX, b.ctrlY, b.x1, b.y1, b.wb, cBase, cMid, cHi, warm ? 1 : 0.7);

        // 蓬松柔和的芦苇絮穗（重叠渐变绒毛团 + 细微飞絮，无条纹感）
        if (b.hasPlume) {
          const dirX = b.x1 - b.ctrlX, dirY = b.y1 - b.ctrlY;
          const dLen = Math.hypot(dirX, dirY) || 1;
          const ux = dirX / dLen, uy = dirY / dLen;
          for (let k = 0; k < 12; k++) {
            const f = k / 11;
            const px = b.x1 - ux * (f * 26) + (r() - 0.5) * 4.5;
            const py = b.y1 - uy * (f * 26) + (r() - 0.5) * 3.5;
            const pr = 3.2 + Math.sin(f * Math.PI) * 5.2;
            const pg = g.createRadialGradient(px, py, 0.5, px, py, pr);
            if (warm) {
              const alpha = faceRight > 0.35 ? 0.42 : 0.22;
              pg.addColorStop(0, `rgba(255,214,142,${alpha})`);
              pg.addColorStop(1, "rgba(210,130,58,0)");
            } else {
              pg.addColorStop(0, "rgba(135,172,216,0.3)");
              pg.addColorStop(1, "rgba(70,104,148,0)");
            }
            g.fillStyle = pg;
            g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill();
          }
        }

        // 夜花（精致小五瓣花）
        if (b.hasFlower) {
          const fx = b.x1, fy = b.y1 - 1;
          const petalCol = warm ? (faceRight > 0.35 ? "#ffe3b0" : "#ccb696") : "#b8cff0";
          const coreCol = warm ? "#ffad44" : "#7896c8";
          g.fillStyle = petalCol;
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2 + variantSeed;
            g.beginPath();
            g.ellipse(fx + Math.cos(a) * 3.4, fy + Math.sin(a) * 2.9, 2.9, 1.7, a, 0, Math.PI * 2);
            g.fill();
          }
          g.fillStyle = coreCol;
          g.beginPath(); g.arc(fx, fy, 1.6, 0, Math.PI * 2); g.fill();
        }
      }
    };
    paintSet(gCool, false);
    paintSet(gWarm, true);
    return { cool: cCool, warm: cWarm, w, h };
  }

  /** 烘焙翠竹丛精灵（修长下垂竹叶层叠 + 清晰竹节，去除了呆板浅棕片感） */
  function bakeBambooPair(seed) {
    const w = 190, h = 290, sc = 1.5;
    const [cCool, gCool] = U.layer(w, h, sc);
    const [cWarm, gWarm] = U.layer(w, h, sc);
    const r = U.rng(seed);
    const culms = [];
    for (let i = 0; i < 6; i++) {
      const x0 = w * 0.5 + (i - 2.5) * 10 + (r() - 0.5) * 5;
      const lean = (i - 2.5) * 14 + (r() - 0.5) * 16;
      const ch = h * (0.64 + r() * 0.28);
      culms.push({ x0, lean, ch, thickness: 3.2 + r() * 2.0, depth: r() });
    }
    culms.sort((a, b) => a.depth - b.depth);

    const leafClusters = [];
    for (const c of culms) {
      for (let seg = 3; seg <= 8; seg++) {
        const f = seg / 9;
        const bx = c.x0 + c.lean * f * f;
        const by = h - 10 - c.ch * f;
        const twigs = 2 + (r() * 2 | 0);
        for (let tw = 0; tw < twigs; tw++) {
          const side = tw % 2 === 0 ? 1 : -1;
          const tx = bx + side * (14 + r() * 20);
          const ty = by - (5 + r() * 12);
          const leaves = [];
          const ln = 6 + (r() * 4 | 0);
          for (let li = 0; li < ln; li++) {
            // 竹叶自然下垂弧度
            const ang = (side > 0 ? 0.45 : Math.PI - 0.45) + (r() - 0.35) * 0.9;
            const len = 13 + r() * 11;
            leaves.push({ ang, len });
          }
          leafClusters.push({ bx, by, tx, ty, depth: c.depth, leaves, face: tx > w * 0.5 ? 1 : 0 });
        }
      }
    }

    const paint = (g, warm) => {
      for (const c of culms) {
        const segs = 9;
        let px = c.x0, py = h - 10;
        for (let s = 1; s <= segs; s++) {
          const f = s / segs;
          const nx = c.x0 + c.lean * f * f;
          const ny = h - 10 - c.ch * f;
          const thick = c.thickness * (1 - f * 0.42);
          const grad = g.createLinearGradient(px - thick, py, px + thick, py);
          if (warm) {
            grad.addColorStop(0, "#121514");
            grad.addColorStop(0.55, "#3a3822");
            grad.addColorStop(1, "#a8743c");
          } else {
            grad.addColorStop(0, "#08121a");
            grad.addColorStop(0.55, "#162c36");
            grad.addColorStop(1, "#3f627e");
          }
          g.strokeStyle = grad;
          g.lineWidth = thick;
          g.lineCap = "butt";
          g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
          g.strokeStyle = warm ? "rgba(236,184,114,0.38)" : "rgba(116,154,198,0.42)";
          g.lineWidth = 1.1;
          g.beginPath(); g.moveTo(nx - thick * 0.65, ny); g.lineTo(nx + thick * 0.65, ny); g.stroke();
          px = nx; py = ny;
        }
      }

      for (const cl of leafClusters) {
        g.strokeStyle = warm ? "rgba(92,62,32,0.62)" : "rgba(18,38,50,0.75)";
        g.lineWidth = 0.85;
        g.beginPath(); g.moveTo(cl.bx, cl.by); g.quadraticCurveTo((cl.bx + cl.tx) * 0.5, cl.by - 4, cl.tx, cl.ty); g.stroke();

        for (const lf of cl.leaves) {
          const lx = cl.tx + Math.cos(lf.ang) * lf.len;
          const ly = cl.ty + Math.sin(lf.ang) * lf.len + 2.5;
          const col = warm
            ? (cl.face ? U.mix("#2c2d18", "#ba7738", 0.3 + cl.depth * 0.62) : "#1b1d14")
            : U.mix("#091620", cl.depth > 0.62 ? "#355873" : "#16303c", 0.25 + cl.depth * 0.65);
          g.fillStyle = col;
          g.beginPath();
          g.moveTo(cl.tx, cl.ty);
          const mx = (cl.tx + lx) * 0.5, my = (cl.ty + ly) * 0.5 - 1.2;
          const nx = -Math.sin(lf.ang) * 1.7, ny = Math.cos(lf.ang) * 1.7;
          g.quadraticCurveTo(mx + nx, my + ny, lx, ly);
          g.quadraticCurveTo(mx - nx, my - ny, cl.tx, cl.ty);
          g.fill();
        }
      }
      const grass=U.rng(seed+902);
      g.fillStyle=warm ? "rgba(34,23,14,.7)" : "rgba(5,11,20,.72)";
      g.beginPath();g.ellipse(w*.5,h-9,45,5.6,0,0,Math.PI*2);g.fill();
      for(let i=0;i<108;i++) {
        const x=w*.5+(grass()-.5)*81,y=h-6-grass()*5;
        const stem=5+grass()*22, lean=(grass()-.5)*15;
        g.strokeStyle=warm ? (grass()<.75 ? "#312a1d":"#986138") : (grass()<.75?"#0a1a22":"#244155");
        g.lineWidth=.7+grass()*1.1;
        g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(x+lean*.4,y-stem*.77,x+lean,y-stem);
        g.stroke();
      }
    };
    paint(gCool, false);
    paint(gWarm, true);
    return { cool: cCool, warm: cWarm, w, h };
  }

  /** 烘焙压暗、虚化、低对比度版精灵（经过左上方问候区时融进夜空，不抢文字焦点；纯 Canvas 2D 兼容 Safari） */
  function bakeSoftVariant(srcCanvas, w, h) {
    const w1 = Math.max(24, Math.round(w * 0.28)), h1 = Math.max(24, Math.round(h * 0.28));
    const [c1, g1] = U.layer(w1, h1, 1);
    g1.imageSmoothingEnabled = true;
    g1.imageSmoothingQuality = "high";
    g1.drawImage(srcCanvas, 0, 0, w1, h1);

    const w2 = Math.max(16, Math.round(w * 0.16)), h2 = Math.max(16, Math.round(h * 0.16));
    const [c2, g2] = U.layer(w2, h2, 1);
    g2.imageSmoothingEnabled = true;
    g2.imageSmoothingQuality = "high";
    g2.drawImage(c1, 0, 0, w2, h2);

    const sw = Math.max(48, Math.round(w * 0.5)), sh = Math.max(48, Math.round(h * 0.5));
    const [soft, sg] = U.layer(sw, sh, 1);
    sg.imageSmoothingEnabled = true;
    sg.imageSmoothingQuality = "high";
    sg.drawImage(c2, 0, 0, sw, sh);

    const img = sg.getImageData(0, 0, sw, sh);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a === 0) continue;
      // 压暗并向深夜空靛蓝色（#081022）收拢，降低与白字问候语的对比度
      d[i] = Math.round(U.lerp(d[i], 8, 0.72));
      d[i + 1] = Math.round(U.lerp(d[i + 1], 16, 0.72));
      d[i + 2] = Math.round(U.lerp(d[i + 2], 34, 0.72));
      d[i + 3] = Math.round(a * 0.85);
    }
    sg.putImageData(img, 0, 0);
    return soft;
  }

  /** 烘焙中景老树精灵（精细碎叶层次与透气林冠轮廓，柔和月光冷蓝高光，无色块斑点感） */
  function bakeTreeSprite(seed, willow) {
    const w = 270, h = 310, sc = 1.5;
    const [c, g] = U.layer(w, h, sc);
    const r = U.rng(seed);
    const cx = w * 0.5, baseY = h - 14;

    const rg = g.createRadialGradient(cx, baseY, 4, cx, baseY, 46);
    rg.addColorStop(0, "rgba(4,9,16,0.86)");
    rg.addColorStop(1, "rgba(4,9,16,0)");
    g.fillStyle = rg;
    g.beginPath(); g.ellipse(cx, baseY, 46, 13, 0, 0, Math.PI * 2); g.fill();

    const tips = [];
    function branch(x0, y0, ang, len, thick, depth) {
      const x1 = x0 + Math.cos(ang) * len;
      const y1 = y0 + Math.sin(ang) * len;
      const mx = (x0 + x1) * 0.5 + (r() - 0.5) * len * 0.22;
      const my = (y0 + y1) * 0.5 + (r() - 0.5) * len * 0.14;

      g.strokeStyle = "#08101c";
      g.lineWidth = thick;
      g.lineCap = "round";
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1); g.stroke();

      g.strokeStyle = "#152336";
      g.lineWidth = thick * 0.56;
      g.beginPath(); g.moveTo(x0 + thick * 0.12, y0); g.quadraticCurveTo(mx + thick * 0.12, my, x1 + thick * 0.08, y1); g.stroke();

      if (thick > 2.2) {
        g.strokeStyle = "rgba(86,118,162,0.36)";
        g.lineWidth = Math.max(0.9, thick * 0.16);
        g.beginPath(); g.moveTo(x0 + thick * 0.36, y0); g.quadraticCurveTo(mx + thick * 0.36, my, x1 + thick * 0.28, y1); g.stroke();
      }
      if (thick > 6) {
        g.strokeStyle = "rgba(4,8,14,0.6)";
        g.lineWidth = 1.05;
        for (let k = 0; k < 4; k++) {
          const t0 = 0.15 + k * 0.2, ox = (r() - 0.5) * thick * 0.44;
          g.beginPath();
          g.moveTo(U.lerp(x0, x1, t0) + ox, U.lerp(y0, y1, t0));
          g.lineTo(U.lerp(x0, x1, t0 + 0.16) + ox * 0.8, U.lerp(y0, y1, t0 + 0.16));
          g.stroke();
        }
      }

      if (depth > 0) {
        const sub = depth === 3 ? 3 : 2;
        for (let i = 0; i < sub; i++) {
          const sp = (i - (sub - 1) * 0.5) * (0.44 + r() * 0.2) + (r() - 0.5) * 0.16;
          branch(x1, y1, ang + sp, len * (0.64 + r() * 0.14), thick * 0.62, depth - 1);
        }
      } else {
        tips.push({ x: x1, y: y1 });
      }
    }
    branch(cx - 2, baseY, -Math.PI * 0.5 + (r() - 0.5) * 0.1, h * 0.25, 14.5, 3);

    // 树根周围添几簇扎根草丛
    for (let i = 0; i < 8; i++) {
      const gx = cx + (i - 3.5) * 8 + (r() - 0.5) * 5;
      drawBlade(g, gx, baseY, gx + (i - 3.5) * 2, baseY - 11, gx + (i - 3.5) * 4.5, baseY - 16 - r() * 10, 2.2, "#060e16", "#11242d", "#2c4c64", 1);
    }

    // 细密透气树冠叶片层（以精细小叶笔触堆叠，保留天空缝隙）
    const clusters = [];
    for (const tp of tips) {
      for (let i = 0; i < 5; i++) {
        const clx = tp.x + (r() - 0.5) * 38;
        const cly = tp.y + (r() - 0.5) * 26;
        const light = U.clamp((w * 0.45 + clx * 0.38 - cly * 0.48) / (w * 0.9), 0, 1);
        clusters.push({ x: clx, y: cly, rad: 14 + r() * 14, light });
      }
    }

    // 深层暗色内叶
    for (const cl of clusters) {
      for (let k = 0; k < 14; k++) {
        const lx = cl.x + (r() - 0.5) * cl.rad * 1.65;
        const ly = cl.y + (r() - 0.5) * cl.rad * 1.25;
        g.fillStyle = "rgba(8,18,28,0.82)";
        g.beginPath();
        g.ellipse(lx, ly, 4.4 + r() * 2.8, 2.4 + r() * 1.6, r() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }

    if (willow) {
      for (const cl of clusters) {
        const strands = 5 + (r() * 4 | 0);
        for (let s = 0; s < strands; s++) {
          const sx = cl.x + (r() - 0.5) * cl.rad * 1.45;
          const sy = cl.y - cl.rad * 0.25;
          const slen = 36 + r() * 48;
          const sway = 5 + r() * 9;
          g.strokeStyle = cl.light > 0.48 ? "rgba(56,88,120,0.62)" : "rgba(16,34,46,0.78)";
          g.lineWidth = 1.05;
          g.beginPath();
          g.moveTo(sx, sy);
          g.quadraticCurveTo(sx + sway * 0.5, sy + slen * 0.55, sx + sway, sy + slen);
          g.stroke();
        }
      }
    }

    // 外层中调与精致月光亮边碎叶
    for (const cl of clusters) {
      for (let k = 0; k < 20; k++) {
        const lx = cl.x + (r() - 0.5) * cl.rad * 1.85;
        const ly = cl.y + (r() - 0.5) * cl.rad * 1.4;
        const edge = (lx - cl.x) * 0.38 - (ly - cl.y) * 0.62;
        const hi = U.clamp(cl.light * 0.8 + edge * 0.024, 0, 1);
        g.fillStyle = hi > 0.66
          ? "rgba(74,108,146,0.78)"
          : hi > 0.36
            ? "rgba(28,50,70,0.88)"
            : "rgba(13,28,42,0.9)";
        g.beginPath();
        g.ellipse(lx, ly, 3.2 + r() * 2.2, 1.6 + r() * 1.1, r() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
    return { canvas: c, soft: bakeSoftVariant(c, w, h), w, h };
  }

  /** 烘焙石拱小桥精灵（带两侧泥草引坡岸墩、暗蓝青石材质、券石、望柱及水面倒影） */
  function bakeBridgeSprite() {
    const w = 400, h = 215, sc = 1.5;
    const [c, g] = U.layer(w, h, sc);
    const r = U.rng(91);
    const waterY = 132;
    const cx = w * 0.5, archR = 45, deckY = 74;

    // 两侧接岸土坡引道，避免桥身悬空泡在水里
    const drawBanks = (ctx) => {
      const bgL = ctx.createLinearGradient(0, waterY - 18, 0, waterY + 6);
      bgL.addColorStop(0, "#18283b");
      bgL.addColorStop(1, "#0a1320");
      ctx.fillStyle = bgL;
      ctx.beginPath();
      ctx.moveTo(4, waterY + 2);
      ctx.quadraticCurveTo(36, waterY - 12, 74, waterY - 4);
      ctx.lineTo(74, waterY + 4);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(w - 4, waterY + 2);
      ctx.quadraticCurveTo(w - 36, waterY - 12, w - 74, waterY - 4);
      ctx.lineTo(w - 74, waterY + 4);
      ctx.closePath();
      ctx.fill();
    };
    drawBanks(g);

    const drawBridgeBody = (ctx, isRefl) => {
      ctx.save();
      if (isRefl) {
        ctx.translate(0, waterY * 2);
        ctx.scale(1, -0.58);
        ctx.globalAlpha = 0.44;
      }

      ctx.fillStyle = "#050a14";
      ctx.beginPath();
      ctx.arc(cx, waterY, archR, Math.PI, 0, false);
      ctx.closePath();
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(42, waterY);
      ctx.quadraticCurveTo(106, deckY + 14, cx, deckY);
      ctx.quadraticCurveTo(w - 106, deckY + 14, w - 42, waterY);
      ctx.lineTo(cx + archR, waterY);
      ctx.arc(cx, waterY, archR, 0, Math.PI, true);
      ctx.lineTo(42, waterY);
      ctx.closePath();
      ctx.clip();

      const bg = ctx.createLinearGradient(0, deckY, 0, waterY);
      bg.addColorStop(0, "#2b3f5e");
      bg.addColorStop(0.45, "#192a42");
      bg.addColorStop(1, "#0c1626");
      ctx.fillStyle = bg;
      ctx.fillRect(0, deckY - 6, w, waterY - deckY + 10);

      for (let row = 0; row < 5; row++) {
        const y = deckY + 8 + row * 12;
        ctx.strokeStyle = "rgba(6,11,20,0.58)";
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(30, y); ctx.lineTo(w - 30, y); ctx.stroke();
        for (let bx = 42 + (row % 2) * 14; bx < w - 42; bx += 26) {
          ctx.beginPath(); ctx.moveTo(bx, y); ctx.lineTo(bx, y + 12); ctx.stroke();
          if (r() < 0.45) {
            ctx.fillStyle = row >= 3 ? "rgba(18,44,38,0.48)" : "rgba(56,82,118,0.22)";
            ctx.fillRect(bx + 2, y + 1, 20, 9);
          }
        }
      }
      ctx.restore();

      for (let i = 0; i < 13; i++) {
        const a0 = Math.PI + (i / 13) * Math.PI;
        const a1 = Math.PI + ((i + 1) / 13) * Math.PI;
        const x0i = cx + Math.cos(a0) * archR, y0i = waterY + Math.sin(a0) * archR;
        const x1i = cx + Math.cos(a1) * archR, y1i = waterY + Math.sin(a1) * archR;
        const x0o = cx + Math.cos(a0) * (archR + 10), y0o = waterY + Math.sin(a0) * (archR + 10);
        const x1o = cx + Math.cos(a1) * (archR + 10), y1o = waterY + Math.sin(a1) * (archR + 10);
        ctx.fillStyle = i % 2 === 0 ? "#22344f" : "#2d4363";
        ctx.strokeStyle = "#08101c";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0i, y0i); ctx.lineTo(x0o, y0o); ctx.lineTo(x1o, y1o); ctx.lineTo(x1i, y1i);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }

      ctx.strokeStyle = "#486794";
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(42, waterY - 4);
      ctx.quadraticCurveTo(106, deckY + 8, cx, deckY - 5);
      ctx.quadraticCurveTo(w - 106, deckY + 8, w - 42, waterY - 4);
      ctx.stroke();

      for (const px of [78, 122, 162, 238, 278, 322]) {
        const d = (px - cx) / (w * 0.4);
        const py = deckY - 5 + d * d * 46;
        ctx.fillStyle = "#22334d";
        ctx.fillRect(px - 2.6, py - 9, 5.2, 11);
        ctx.fillStyle = "#5476a6";
        ctx.beginPath(); ctx.arc(px, py - 10, 2.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };

    drawBridgeBody(g, false);
    drawBridgeBody(g, true);
    g.globalCompositeOperation = "destination-out";
    for (let y = waterY + 2; y < h; y += 4) {
      g.fillStyle = `rgba(0,0,0,${0.28 + ((y - waterY) / (h - waterY)) * 0.55})`;
      g.fillRect(0, y, w, 1.8);
    }
    g.globalCompositeOperation = "source-over";
    return { canvas: c, w, h, waterY };
  }

  /** 烘焙红纸灯笼主体精灵（共用逻辑支持主角暖橙灯与小幽灵的「留意红」迷你灯笼） */
  function bakeLanternSprite(rad, isRiskMini = false) {
    const pad = Math.round(rad * 0.9);
    const w = Math.round(rad * 2 + pad * 2);
    const h = Math.round(rad * 2.9 + pad * 2);
    const cx = w * 0.5, cy = h * 0.5;
    const rx = rad, ry = rad * (isRiskMini ? 1.12 : 1.16);
    const sc = 2;
    const [c, g] = U.layer(w, h, sc);
    const img = g.createImageData(w * sc, h * sc);
    const iw = w * sc, ih = h * sc;
    const icx = cx * sc, icy = cy * sc;
    const irx = rx * sc, iry = ry * sc;

    for (let y = 0; y < ih; y++) {
      for (let x = 0; x < iw; x++) {
        const nx = (x - icx) / irx;
        const ny = (y - icy) / iry;
        const profile = Math.sqrt(Math.max(0, 1 - ny * ny * 0.92));
        if (Math.abs(ny) > 0.98 || Math.abs(nx) > profile) continue;

        const ux = nx / Math.max(0.08, profile);
        const nz = Math.sqrt(Math.max(0, 1 - ux * ux));
        const lon = Math.asin(U.clamp(ux, -1, 1));

        const dCandle = Math.hypot(nx * 0.95, ny - 0.08);
        const coreGlow = Math.exp(-dCandle * dCandle * 5.0);
        const midGlow = Math.exp(-dCandle * dCandle * 1.65);

        const fiber = U.fbm(x * 0.08, y * 0.08, 3);
        const edgeDark = Math.pow(nz, 0.52);

        const latRib = Math.pow(Math.abs(Math.cos((ny * 3.5 + 0.5) * Math.PI)), 26);
        const lonRib = Math.pow(Math.abs(Math.cos(lon * 4)), 22);
        const rib = Math.min(1, latRib * 0.85 + lonRib * 0.72);

        let rCol, gCol, bCol;
        if (isRiskMini) {
          // 留意红（#ff5d52）高透红纸质感
          rCol = 152 + midGlow * 103 + coreGlow * 28;
          gCol = 20 + midGlow * 66 + coreGlow * 135;
          bCol = 22 + midGlow * 54 + coreGlow * 112;
        } else {
          rCol = 108 + midGlow * 145 + coreGlow * 35;
          gCol = 10 + midGlow * 96 + coreGlow * 145;
          bCol = 8 + midGlow * 28 + coreGlow * 102;
        }

        rCol *= 0.65 + 0.35 * edgeDark + (fiber - 0.5) * 0.12;
        gCol *= 0.58 + 0.42 * edgeDark + (fiber - 0.5) * 0.1;
        bCol *= 0.65 + 0.35 * edgeDark;

        rCol = rCol * (1 - rib * 0.54) + (isRiskMini ? 68 : 52) * rib;
        gCol = gCol * (1 - rib * 0.68) + 8 * rib;
        bCol = bCol * (1 - rib * 0.72) + 6 * rib;

        if (Math.abs(ny) > 0.82) {
          const band = U.clamp((Math.abs(ny) - 0.82) / 0.14, 0, 1);
          rCol = U.lerp(rCol, isRiskMini ? 148 : 118, band * 0.72);
          gCol = U.lerp(gCol, 18, band * 0.72);
          bCol = U.lerp(bCol, 16, band * 0.72);
        }

        const idx = (y * iw + x) * 4;
        img.data[idx] = U.clamp(rCol, 0, 255);
        img.data[idx + 1] = U.clamp(gCol, 0, 255);
        img.data[idx + 2] = U.clamp(bCol, 0, 255);
        img.data[idx + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);

    const drawCap = (yTop, capH, isTop) => {
      const capW = rad * 1.04;
      const xL = cx - capW * 0.5;
      const cg = g.createLinearGradient(xL, 0, xL + capW, 0);
      cg.addColorStop(0, "#1c0d09");
      cg.addColorStop(0.28, "#4f2618");
      cg.addColorStop(0.55, "#6b3622");
      cg.addColorStop(0.85, "#361810");
      cg.addColorStop(1, "#160a07");
      g.fillStyle = cg;
      g.beginPath();
      g.roundRect(xL, yTop, capW, capH, 4);
      g.fill();

      const brY = isTop ? yTop + capH - Math.min(3.5, capH * 0.35) : yTop;
      const bg = g.createLinearGradient(xL, 0, xL + capW, 0);
      bg.addColorStop(0, "#5c3f14");
      bg.addColorStop(0.35, "#f2c66d");
      bg.addColorStop(0.65, "#d49a3a");
      bg.addColorStop(1, "#4e3410");
      g.fillStyle = bg;
      g.fillRect(xL - 1, brY, capW + 2, Math.min(3.8, capH * 0.38));

      g.strokeStyle = isRiskMini ? "rgba(255,130,120,0.65)" : "rgba(255,186,98,0.65)";
      g.lineWidth = Math.max(0.9, rad * 0.03);
      g.beginPath();
      const warmY = isTop ? yTop + capH + 0.5 : yTop - 0.5;
      g.moveTo(xL + 3, warmY); g.lineTo(xL + capW - 3, warmY);
      g.stroke();

      if (isTop && !isRiskMini) {
        g.strokeStyle = "rgba(146,184,242,0.55)";
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(xL + capW * 0.35, yTop + 0.8);
        g.lineTo(xL + capW - 3, yTop + 0.8);
        g.stroke();
      }
    };

    const capH = Math.max(5, rad * 0.24);
    drawCap(cy - ry - capH * 0.72, capH, true);
    drawCap(cy + ry - capH * 0.28, capH, false);

    g.strokeStyle = "#dfb058";
    g.lineWidth = Math.max(1.4, rad * 0.06);
    g.beginPath();
    g.arc(cx, cy - ry - capH * 0.72 - Math.max(2, rad * 0.08), rad * 0.14, Math.PI, 0);
    g.stroke();

    return { canvas: c, w, h, cx, cy, rx, ry, capH };
  }

  /** 烘焙柔和奶油感散景圆盘（无生硬外框边缘） */
  function bakeBokehSprite() {
    const s = 128, [c, g] = U.layer(s, s, 1);
    const rg = g.createRadialGradient(64, 64, 0, 64, 64, 60);
    rg.addColorStop(0, "rgba(225,255,140,0.42)");
    rg.addColorStop(0.45, "rgba(215,255,125,0.28)");
    rg.addColorStop(0.75, "rgba(200,255,120,0.14)");
    rg.addColorStop(1, "rgba(180,255,130,0)");
    g.fillStyle = rg;
    g.fillRect(0, 0, s, s);
    return c;
  }

  // ---------------------------------------------------------------- 主场景注册
  LP.scene({
    id: "lantern",
    actionLabel: "放天灯",
    art: {src:"img/scenes/lantern.webp", focus:.65, hint:"点击放飞天灯，点石桥找小幽灵，点手里的灯照亮小路"},
    name: "灯笼夜路",
    tagline: "提灯慢行，萤火虫捎来了消息",
    icon: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><ellipse cx="8" cy="8.6" rx="4" ry="4.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6 3.8h4M6 13.4h4M8 13.4v1.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    carriers: [],

    init(S, resized) {
      this.z = this.z || 0;
      this.step = this.step || 0;
      this.lanAng = this.lanAng || 0;
      this.lanVel = this.lanVel || 0;
      this.tasAng = this.tasAng || 0;
      this.tasVel = this.tasVel || 0;
      this.lastTipX = null;
      this.meteor = this.meteor || { active: false, cd: 4.5 };
      if (!resized) {
        this.peek = {active:false, cd:12};
        this.wishes = [];
        this.lift = this.liftTarget = 0;
      }

      if (!this.slabs) this.bakeSharedAssets();
      if (!this.objs || !resized) this.seed();

      clearTimeout(this._resizeTimer);
      if (resized && this.sky) {
        this.updateLayoutMetrics(S);
        this._resizeTimer = setTimeout(() => {
          if (S.scene !== this) return;
          this.prerender(S);
          S.dirty = true;
        }, 120);
      } else {
        this.prerender(S);
      }

      if (!this._safe) {
        this._safe = true;
        S.on("safe", () => {
          if (S.scene === this) this.prerender(S);
        });
      }
    },

    bakeSharedAssets() {
      this.slabs = SLAB_CFGS.map(cfg => bakeSlabPair(cfg));
      this.creviceSprites = [111, 222, 333, 444].map(s => bakeCrevicePair(s));
      this.miniLanternSprite = bakeLanternSprite(15, true);
      this.tuftSprites = [
        bakeTuftPair(11, "grass"),
        bakeTuftPair(22, "grass"),
        bakeTuftPair(33, "reed"),
        bakeTuftPair(44, "reed"),
        bakeTuftPair(55, "flower"),
        bakeTuftPair(66, "grass"),
      ];
      this.bambooSprites = [bakeBambooPair(71), bakeBambooPair(83), bakeBambooPair(97)];
      this.treeSprites = [
        bakeTreeSprite(31, true),
        bakeTreeSprite(47, false),
        bakeTreeSprite(61, true),
      ];
      this.bridgeSprite = bakeBridgeSprite();
      this.bokehSprite = bakeBokehSprite();

      const makeMist = (seed, col) => {
        const mw = 360, mh = 54;
        const [mc, mg] = U.layer(mw, mh, 1);
        const mimg = mg.createImageData(mw, mh);
        const [cr, cg, cb] = U.hex(col);
        for (let y = 0; y < mh; y++) {
          const vy = y / mh, env = Math.sin(vy * Math.PI);
          for (let x = 0; x < mw; x++) {
            const ang = (x / mw) * Math.PI * 2;
            const n = U.fbm(Math.cos(ang) * 1.7 + seed * 5, Math.sin(ang) * 1.7 + y * 0.085, 4);
            const a = Math.max(0, n - 0.36) * 2.15 * env * env;
            const i = (y * mw + x) * 4;
            mimg.data[i] = cr; mimg.data[i + 1] = cg; mimg.data[i + 2] = cb;
            mimg.data[i + 3] = Math.min(255, a * 128);
          }
        }
        mg.putImageData(mimg, 0, 0);
        return mc;
      };
      this.mistFar = makeMist(1.3, "#84a4db");
      this.mistNear = makeMist(4.7, "#6c8ec4");
    },

    buildStoneLayout(r) {
      const stones = [];
      const crevices = [];
      let zL = 0.25, zR = 0.42;

      const pushCrevice = (lz, u, sc = 0.7) => {
        if (lz > 0.15 && lz < LOOP - 0.15) {
          crevices.push({ lz, u, var: (r() * 4) | 0, sc, ph: r() * 6.28 });
        }
      };

      while (Math.min(zL, zR) < LOOP - 0.55) {
        if (Math.abs(zL - zR) < 0.22 && r() < 0.24) {
          const z0 = Math.max(zL, zR);
          const len = 0.48 + r() * 0.26;
          const z1 = z0 + len;
          if (z1 < LOOP - 0.2) {
            const uCenter = (r() - 0.5) * 0.16;
            const halfW = 0.72 + r() * 0.20;
            const vIdx = (r() * this.slabs.length) | 0;
            stones.push({ z0, z1, uCenter, halfW, vIdx, seed: r() * 6.28 });
            if (r() < 0.55) pushCrevice(z1 + 0.03, uCenter + (r() - 0.5) * 0.65, 0.58 + r() * 0.4);
          }
          zL = z1 + 0.07 + r() * 0.13;
          zR = z1 + 0.11 + r() * 0.16;
          continue;
        }

        const isLeft = zL <= zR;
        const side = isLeft ? -1 : 1;
        const z0 = isLeft ? zL : zR;
        const splitTwo = r() < 0.34;
        const len = 0.38 + r() * 0.28;
        const z1 = z0 + len;

        if (z1 < LOOP - 0.18) {
          if (splitTwo) {
            const lenA = len * (0.85 + r() * 0.3);
            const lenB = len * (0.82 + r() * 0.32);
            const uIn = side * (0.24 + r() * 0.08);
            const wIn = 0.22 + r() * 0.07;
            const uOut = side * (0.76 + r() * 0.14);
            const wOut = 0.22 + r() * 0.09;
            stones.push({ z0, z1: Math.min(LOOP - 0.15, z0 + lenA), uCenter: uIn, halfW: wIn, vIdx: (r() * this.slabs.length) | 0, seed: r() * 6.28 });
            stones.push({ z0: z0 + (r() - 0.3) * 0.1, z1: Math.min(LOOP - 0.15, z0 + lenB), uCenter: uOut, halfW: wOut, vIdx: (r() * this.slabs.length) | 0, seed: r() * 6.28 });
            pushCrevice(z0 + lenA * 0.5, side * 0.48 + (r() - 0.5) * 0.12, 0.55 + r() * 0.35);
          } else {
            const uCenter = side * (0.48 + (r() - 0.5) * 0.15);
            const halfW = 0.39 + r() * 0.14;
            stones.push({ z0, z1, uCenter, halfW, vIdx: (r() * this.slabs.length) | 0, seed: r() * 6.28 });
            if (r() < 0.65) pushCrevice(z1 + 0.025, uCenter + (r() - 0.5) * 0.35, 0.55 + r() * 0.42);
          }

          // 路侧偶发散落小缘石与草苔（打破任何整齐路边线）
          if (r() < 0.32) {
            const edgeZ = z0 + r() * 0.25;
            const edgeLen = 0.24 + r() * 0.20;
            if (edgeZ + edgeLen < LOOP - 0.15) {
              stones.push({
                z0: edgeZ,
                z1: edgeZ + edgeLen,
                uCenter: side * (0.94 + r() * 0.18),
                halfW: 0.16 + r() * 0.10,
                vIdx: (r() * this.slabs.length) | 0,
                seed: r() * 6.28,
              });
            }
          }
          if (r() < 0.78) {
            const edgeFn = side < 0 ? roadEdgeL : roadEdgeR;
            pushCrevice(z0 + len * r(), edgeFn(z0) + (r() - 0.5) * 0.18, 0.72 + r() * 0.5);
          }
        }

        const stepAdvance = len + 0.055 + r() * 0.11;
        if (isLeft) zL += stepAdvance;
        else zR += stepAdvance;
      }

      // 从远到近排好，方便切片绘制
      stones.sort((a, b) => (b.z0 + b.z1) - (a.z0 + a.z1));
      crevices.sort((a, b) => b.lz - a.lz);
      this.stones = stones;
      this.crevices = crevices;
    },

    seed() {
      const r = U.rng(2026);
      this.buildStoneLayout(r);

      this.objs = [];
      for (let i = 0; i < 134; i++) {
        this.objs.push(this.makeFoliage(this.z + 0.9 + (i / 134) * (FAR - 4), r));
      }

      this.landmarks = [
        { kind: "tree", z: 7.8, side: -1, off: 5.3, scale: 1.2, var: 0 },
        { kind: "bamboo", z: 7.1, side: 1, off: 4, scale: 1.24, var: 2 },
        { kind: "bamboo", z: 11, side: 1, off: 2.35, scale: 1.05, var: 0 },
        { kind: "tree", z: 17, side: 1, off: 5.75, scale: 1.32, var: 1 },
        { kind: "bridge", z: 22, side: -1, off: 4.9, scale: 1.25 },
        { kind: "bamboo", z: 28, side: 1, off: 2.55, scale: 0.98, var: 1 },
        { kind: "tree", z: 36, side: 1, off: 5.4, scale: 1.4, var: 0 },
        { kind: "bamboo", z: 44, side: 1, off: 2.5, scale: 1.1, var: 2 },
        { kind: "tree", z: 50, side: -1, off: 6.8, scale: 1.18, var: 2 },
        { kind: "bridge", z: 58, side: -1, off: 5.1, scale: 1.25 },
        { kind: "bamboo", z: 65, side: 1, off: 2.4, scale: 1.0, var: 0 },
      ];
      // 右岸连续的竹篱与石灯错落交替。每个灯笼都在独立的世界坐标上。
      for (let i=0; i<10; i++) {
        this.landmarks.push({kind:"lamp", z:5.8+i*7.2, side:i%2 ? -1 : 1, off:1.44, scale:1});
        this.landmarks.push({kind:"bamboo", z:3.4+i*7.2, side:1, off:4.7+r()*2.5,
                             scale:1.35+r()*.46, var:i%3});
      }

      // 环形路段保留固定的老树和石桥，回到场景也无需逐圈追赶。
      for (const lm of this.landmarks) lm.z += Math.ceil((this.z + .8 - lm.z) / LOOP) * LOOP;

      // 左侧水田里整齐冒出尖尖的水稻青秧簇（增加江南水乡肌理与水面倒影丰富度）
      this.paddyShoots = [];
      for (let i = 0; i < 48; i++) {
        const pz = this.z + 2.2 + (i / 48) * 36;
        const lane = 2.0 + (i % 4) * 1.15 + r() * 0.45;
        this.paddyShoots.push({ z: pz, off: lane, ph: r() * 6.28, h: 0.24 + r() * 0.16 });
      }

      this.flies = [];
      for (let i = 0; i < 72; i++) this.flies.push(this.makeFly(this.z + 1.2 + r() * 44, r));

      this.motes = Array.from({ length: 24 }, () => ({
        ox: (r() - 0.5) * 2.6,
        oy: (r() - 0.5) * 1.6,
        ph: r() * 6.28,
        sp: 0.45 + r() * 0.95,
        sz: 0.9 + r() * 1.5,
      }));
    },

    makeFoliage(z, r = Math.random) {
      const side = r() < 0.5 ? -1 : 1;
      const edge = r() < 0.68;
      const baseEdge = side < 0 ? Math.abs(roadEdgeL(z)) : roadEdgeR(z);
      const dist = edge
        ? baseEdge - 0.12 + r() * 0.52
        : side < 0
          ? baseEdge + 0.35 + r() * 1.05
          : baseEdge + 0.35 + r() * 7.2;
      return {
        x: pathX(z) + side * dist,
        z,
        side,
        var: (r() * this.tuftSprites.length) | 0,
        h: edge ? 0.26 + r() * 0.34 : 0.38 + r() * 0.58,
        ph: r() * 6.28,
        lean: (r() - 0.5) * 0.12,
      };
    },

    makeFly(z, r = Math.random) {
      const leftField = r() < 0.68;
      const x = leftField
        ? pathX(z) - 1.2 - r() * 8.5
        : pathX(z) + 1.0 + r() * 7.0;
      return {
        x,
        y: 0.18 + r() * 2.1,
        z,
        vx: 0,
        vy: 0,
        ph: r() * 6.28,
        sp: 0.55 + r() * 1.2,
        hue: r() < 0.7 ? "#d9ff70" : r() < 0.9 ? "#9effb2" : "#ffea82",
      };
    },

    updateLayoutMetrics(S) {
      const { W, H } = S;
      const mob = W < 760;
      this.horizon = H * (mob ? .50 : .53);
      this.padX = Math.ceil(W * .20);
      this.padY = Math.ceil(H * .13);
      this.look(S);
      const safeW = Math.max(240, S.safe.r - S.safe.l);
      this.moon = {
        x: this.padX + S.safe.l + safeW * (mob ? .77 : .77),
        y: this.padY + H * (mob ? .235 : .19),
        r: Math.min(W, H) * (mob ? 0.054 : 0.042),
      };
      this.lanRad = mob
        ? Math.max(24, Math.min(W * 0.082, H * 0.043))
        : Math.max(40, Math.min(H * 0.061, safeW * 0.056));
    },

    prerender(S) {
      this.updateLayoutMetrics(S);
      const W = S.W + 2*this.padX, H = S.H + 2*this.padY;
      const hy = this.horizon + this.padY;
      // 柔和的远景天空与远山按 1× CSS 分辨率烘焙，大幅减少每帧全屏像素填充开销
      const [sky, g] = U.layer(W, H, 1);

      // 1. 蓝调夜空（深靛蓝→钴蓝→地平线暖余晖，含倾斜银河、暗尘埃带与月照薄卷云）
      const sw = Math.max(160, Math.round(W * 0.45));
      const sh = Math.max(90, Math.round(hy * 0.45));
      const [scv, sg] = U.layer(sw, sh, 1);
      const simg = sg.createImageData(sw, sh);
      const ang = -0.46, ca = Math.cos(ang), sa = Math.sin(ang);
      const moonU = this.moon.x / W, moonV = this.moon.y / hy;

      for (let y = 0; y < sh; y++) {
        const v = y / sh;
        let baseR, baseG, baseB;
        if (v < 0.45) {
          const k = v / 0.45;
          baseR = U.lerp(6, 15, k);
          baseG = U.lerp(13, 33, k);
          baseB = U.lerp(35, 66, k);
        } else if (v < 0.84) {
          const k = (v - 0.45) / 0.39;
          baseR = U.lerp(15, 30, k);
          baseG = U.lerp(33, 56, k);
          baseB = U.lerp(66, 92, k);
        } else {
          const k = (v - 0.84) / 0.16;
          baseR = U.lerp(30, 88, k);
          baseG = U.lerp(56, 72, k);
          baseB = U.lerp(92, 95, k);
        }

        for (let x = 0; x < sw; x++) {
          const u = x / sw;
          const horWarm = Math.exp(-Math.pow((v - 0.98) * 6.2, 2)) * (0.42 + 0.58 * Math.exp(-Math.pow((u - 0.56) * 1.9, 2)));
          let cr = baseR + horWarm * 48;
          let cg = baseG + horWarm * 18;
          let cb = baseB - horWarm * 4;

          const greetW = W < 760 ? 0.85 : 0.40;
          const greetH = W < 760 ? 0.68 : 0.72;
          const greetClear = Math.exp(-Math.pow(u / greetW, 2.2) - Math.pow(v / greetH, 2.2));

          const mu = u - 0.56, mv = v - 0.34;
          const d = mu * sa + mv * ca;
          const along = mu * ca - mv * sa;
          const band = Math.exp(-d * d * 18) * (1 - greetClear * 0.82);
          const n = U.fbm(x * 0.032, y * 0.038, 4);
          const riftN = U.fbm(x * 0.048 + 14, y * 0.05 + 6, 3);
          const rift = Math.exp(-Math.pow((d + (riftN - 0.5) * 0.09) * 15, 2)) * 0.68;
          const core = Math.exp(-(along * along * 5.2 + d * d * 24));
          const mwA = Math.max(0, band * Math.max(0, n - 0.25) * 1.45 * (1 - rift));

          cr += mwA * (64 + n * 52 + core * 58);
          cg += mwA * (68 + n * 48 + core * 44);
          cb += mwA * (112 + n * 58 + core * 20);

          const cEnv = Math.exp(-Math.pow((v - 0.34) * 3.8, 2)) * (1 - greetClear * 0.86);
          if (cEnv > 0.06) {
            const c0 = U.fbm(u * 4.2 + 2.1, v * 12.0 + 1.3, 4);
            const cDx = U.fbm((u + 0.01) * 4.2 + 2.1, v * 12.0 + 1.3, 3) - c0;
            const cDy = U.fbm(u * 4.2 + 2.1, (v + 0.01) * 12.0 + 1.3, 3) - c0;
            const cloudDensity = U.clamp((c0 - 0.46) * 3.2 * cEnv, 0, 1);
            if (cloudDensity > 0.01) {
              const mdx = moonU - u, mdy = moonV - v;
              const mLen = Math.hypot(mdx, mdy) || 1;
              const rim = U.clamp(((cDx * mdx + cDy * mdy) / mLen) * 22 + 0.35, 0, 1);
              const moonProx = Math.exp(-(mdx * mdx * 4 + mdy * mdy * 7));
              const litCloud = rim * (0.35 + 0.85 * moonProx);
              const cloudR = U.lerp(20, 165, litCloud);
              const cloudG = U.lerp(34, 194, litCloud);
              const cloudB = U.lerp(62, 238, litCloud);
              const ca2 = cloudDensity * 0.46;
              cr = U.lerp(cr, cloudR, ca2);
              cg = U.lerp(cg, cloudG, ca2);
              cb = U.lerp(cb, cloudB, ca2);
            }
          }

          // 左上角问候语护眼暗角（低对比柔雾靛蓝，白字更清晰）
          if (greetClear > 0.02) {
            cr = U.lerp(cr, 7, greetClear * 0.42);
            cg = U.lerp(cg, 14, greetClear * 0.42);
            cb = U.lerp(cb, 30, greetClear * 0.38);
          }

          const idx = (y * sw + x) * 4;
          simg.data[idx] = U.clamp(cr, 0, 255);
          simg.data[idx + 1] = U.clamp(cg, 0, 255);
          simg.data[idx + 2] = U.clamp(cb, 0, 255);
          simg.data[idx + 3] = 255;
        }
      }
      sg.putImageData(simg, 0, 0);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.drawImage(scv, 0, 0, W, hy + 4);

      // 2. 星空（平滑淡出左上角 580×330 问候区强星闪烁）
      const r = U.rng(17);
      this.heroStars = [];
      for (let i = 0; i < 1150; i++) {
        const x = r() * W, y = r() * hy * 0.94;
        const mu = x / W - 0.56, mv = y / hy - 0.34;
        const d = mu * sa + mv * ca;
        const mwBoost = Math.exp(-d * d * 18);
        if (r() > 0.28 + mwBoost * 0.72) continue;
        const gx = x / (W < 760 ? W * 0.88 : 580);
        const gy = y / 330;
        const greetMask = Math.exp(-Math.pow(gx, 2.6) - Math.pow(gy, 2.6));
        const greetFade = 1 - greetMask * 0.76;
        const b = r(), temp = r();
        const col = temp < 0.22 ? "#ffe1b4" : temp < 0.48 ? "#eef2ff" : "#b8d4ff";
        if (b > 0.962 && greetMask < 0.28) {
          this.heroStars.push({ x, y, r: 1.35 + r() * 0.95, col, ph: r() * 6.28, sp: 1.1 + r() * 1.9 });
        } else {
          g.fillStyle = U.rgba(col, (0.2 + b * 0.72) * greetFade);
          const s = b > 0.76 ? 1.35 : 0.85;
          g.fillRect(x, y, s, s);
        }
      }

      // 3. 纤细月牙（真实半透明幽微地照暗面 + 月海肌理，杜绝半圆或灰片贴纸感）
      const { x: mx, y: my, r: mr } = this.moon;
      U.glow(g, mx, my, mr * 10.5, "#82a6f5", 0.16);
      U.glow(g, mx, my, mr * 3.8, "#c8ddff", 0.22);
      U.glow(g, mx, my, mr * 1.75, "#fff6de", 0.25);

      const mSize = Math.ceil(mr * 2 + 8);
      const [mc, mg2] = U.layer(mSize * 2, mSize * 2, 1);
      const mimg = mg2.createImageData(mSize * 2, mSize * 2);
      const mcx = mSize, mcy = mSize, mrad = mr * 2;
      // 侧后方太阳光照出真正纤雅弯月牙，正面暗区呈现幽微地照月海
      const lx = -0.88, ly = 0.25, lz = -0.4;
      for (let py = 0; py < mSize * 2; py++) {
        for (let px = 0; px < mSize * 2; px++) {
          const nx = (px - mcx) / mrad, ny = (py - mcy) / mrad;
          const r2 = nx * nx + ny * ny;
          if (r2 > 1) continue;
          const nz = Math.sqrt(1 - r2);
          const edgeSoft = U.clamp((1 - Math.sqrt(r2)) * mrad * 0.72, 0, 1);
          const ndotl = nx * lx + ny * ly + nz * lz;
          const maria = U.fbm(nx * 3.4 + 8.4, ny * 3.4 + 2.1, 4);
          const albedo = 0.78 + maria * 0.34;
          const sunlit = U.smooth(U.clamp((ndotl - 0.18) / 0.13, 0, 1));
          const earthR = 30 * albedo, earthG = 48 * albedo, earthB = 86 * albedo;
          const litR = 254 * albedo, litG = 246 * albedo, litB = 224 * albedo;
          const idx = (py * mSize * 2 + px) * 4;
          mimg.data[idx] = U.clamp(U.lerp(earthR, litR, sunlit), 0, 255);
          mimg.data[idx + 1] = U.clamp(U.lerp(earthG, litG, sunlit), 0, 255);
          mimg.data[idx + 2] = U.clamp(U.lerp(earthB, litB, sunlit), 0, 255);
          mimg.data[idx + 3] = Math.round((0.15 + 0.85 * sunlit) * 255 * edgeSoft);
        }
      }
      mg2.putImageData(mimg, 0, 0);
      g.drawImage(mc, mx - mSize * 0.5, my - mSize * 0.5, mSize, mSize);

      // 4. 三层逐像素着色远山
      const drawShadedMountains = (seed, baseY, amp, freq, rough, colBody, colRim, mistCol, mistAmt, treesOnCrest) => {
        const mw = Math.ceil(W * 0.65);
        const topBound = Math.max(0, Math.floor(baseY - amp * 1.25 - 16));
        const botBound = Math.min(Math.ceil(hy + H * 0.05), Math.ceil(baseY + 26));
        const mh = Math.max(12, botBound - topBound);
        const [rc, rg] = U.layer(mw, mh, 1);
        const rimg = rg.createImageData(mw, mh);
        const [br, bg, bb] = U.hex(colBody);
        const [rr, rgn, rb] = U.hex(colRim);
        const [mr2, mg3, mb2] = U.hex(mistCol);

        const heights = new Float32Array(mw + 2);
        for (let x = 0; x <= mw + 1; x++) {
          const wx = (x / mw) * W;
          const ampMod = 0.72 + 0.42 * Math.sin(wx * 0.0024 + seed * 1.7);
          let n = U.fbm(wx * freq + seed * 13.7, seed * 6.3, 5);
          n = Math.pow(n, 1 + rough) * ampMod;
          if (treesOnCrest) n += U.noise2(wx * 0.09 + seed * 4, 2.2) * 0.045;
          heights[x] = baseY - n * amp - topBound;
        }

        for (let x = 0; x < mw; x++) {
          const hY = heights[x];
          const slope = (heights[Math.min(mw, x + 2)] - heights[Math.max(0, x - 2)]) * 0.5;
          const slopeLight = U.clamp(0.42 + slope * 0.26, 0.12, 1);
          for (let y = Math.max(0, Math.floor(hY)); y < mh; y++) {
            const depth = y - hY;
            const rim = Math.exp(-depth * 0.52);
            const tex = U.fbm(x * 0.04 + seed * 3, y * 0.055, 3);
            const mistT = U.clamp((y / mh) * mistAmt, 0, 0.88);
            const shade = 0.62 + 0.38 * slopeLight + (tex - 0.5) * 0.24;
            let pr = U.lerp(br * shade, rr, rim * 0.72);
            let pg = U.lerp(bg * shade, rgn, rim * 0.72);
            let pb = U.lerp(bb * shade, rb, rim * 0.72);
            pr = U.lerp(pr, mr2, mistT);
            pg = U.lerp(pg, mg3, mistT);
            pb = U.lerp(pb, mb2, mistT);
            const idx = (y * mw + x) * 4;
            rimg.data[idx] = U.clamp(pr, 0, 255);
            rimg.data[idx + 1] = U.clamp(pg, 0, 255);
            rimg.data[idx + 2] = U.clamp(pb, 0, 255);
            rimg.data[idx + 3] = Math.round(U.clamp((depth + 0.8) * 180, 0, 255));
          }
        }
        rg.putImageData(rimg, 0, 0);
        g.drawImage(rc, 0, topBound, W, mh);
      };

      drawShadedMountains(4, hy - H * 0.015, H * 0.145, 0.0022, 0.38, "#1b2c4e", "#5b7eb5", "#2b426b", 0.78, false);
      drawShadedMountains(9, hy + H * 0.004, H * 0.088, 0.0036, 0.35, "#13213c", "#446596", "#23375a", 0.58, false);

      // 5. 江南远方小村落（粉墙黛瓦、高低错落马头墙、屋脊月光与村边树影）
      const safeW = Math.max(240, S.safe.r - S.safe.l);
      const vx = this.padX + S.safe.l + safeW * (S.W < 760 ? .26 : .39);
      const vy = hy - H * 0.004;
      const vr = U.rng(58);
      this.windows = [];
      const houseCount = S.W < 760 ? 7 : 12;
      for (let i = 0; i < houseCount; i++) {
        const hx = vx + (i - (houseCount - 1) * 0.5) * (W < 760 ? 18 : 26) + (vr() - 0.5) * 12;
        const hw = 13 + vr() * 15, hh = (i % 3 === 1 ? 13 : 8) + vr() * 7;
        const hby = vy + (vr() - 0.5) * 6;
        // 村边间或缀一棵小剪影树
        if (i % 2 === 1) {
          g.fillStyle = "#101b30";
          g.beginPath();
          g.arc(hx - hw * 0.72, hby - hh * 0.68, 5 + vr() * 3.5, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = i % 2 === 0 ? "#243554" : "#1d2c46";
        g.fillRect(hx - hw * 0.5, hby - hh, hw, hh);
        g.fillStyle = "#111b2e";
        g.fillRect(hx - hw * 0.5, hby - hh, hw * 0.35, hh);
        g.fillStyle = "#0b1424";
        g.beginPath();
        g.moveTo(hx - hw * 0.66, hby - hh + 1);
        g.quadraticCurveTo(hx, hby - hh - (6 + vr() * 4), hx + hw * 0.66, hby - hh + 1);
        g.closePath();
        g.fill();
        g.strokeStyle = "rgba(110,144,196,0.52)";
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(hx, hby - hh - 6);
        g.lineTo(hx + hw * 0.64, hby - hh + 0.5);
        g.stroke();

        if (vr() < 0.85) {
          const wx = hx + (vr() - 0.35) * hw * 0.36;
          const wy = hby - hh * 0.58;
          this.windows.push({ x: wx, y: wy, w: 2.2 + vr() * 1.5, h: 2.6 + vr() * 1.4, ph: vr() * 6.28 });
        }
      }

      drawShadedMountains(13, hy + H * 0.022, H * 0.044, 0.0058, 0.3, "#0d1729", "#304970", "#182842", 0.35, true);

      // 6. 田野与水面逐像素微纹理底色（丰富苔土噪点透出地面光层，零每帧开销）
      const gw = Math.max(120, Math.round(W * 0.45)), gh = Math.max(80, Math.round((H - hy) * 0.45));
      const [gcv, gg] = U.layer(gw, gh, 1);
      const gimg = gg.createImageData(gw, gh);
      for (let y = 0; y < gh; y++) {
        const v = y / gh;
        for (let x = 0; x < gw; x++) {
          const n = U.fbm(x * 0.06, y * 0.09, 4);
          const fine = U.noise2(x * 0.28, y * 0.38);
          const tex = (n - 0.5) * 24 + (fine - 0.5) * 14;
          const pr = U.lerp(20, 10, v) + tex;
          const pg = U.lerp(35, 19, v) + tex * 1.1;
          const pb = U.lerp(60, 32, v) + tex * 1.3;
          const idx = (y * gw + x) * 4;
          gimg.data[idx] = U.clamp(pr, 0, 255);
          gimg.data[idx + 1] = U.clamp(pg, 0, 255);
          gimg.data[idx + 2] = U.clamp(pb, 0, 255);
          gimg.data[idx + 3] = 255;
        }
      }
      gg.putImageData(gimg, 0, 0);
      g.drawImage(gcv, 0, hy, W, H - hy + 2);
      this.sky = sky;

      this.lanternSprite = bakeLanternSprite(this.lanRad);
      this.bakeForegroundReeds(S);
    },

    bakeForegroundReeds(S) {
      const { W, H } = S;
      const fh = Math.round(H * 0.24);
      const lw = Math.round(W * 0.32), rw = Math.round(W * 0.32);
      const sc = 0.55;
      const [fgL, gL] = U.layer(lw, fh, sc);
      const [fgR, gR] = U.layer(rw, fh, sc);
      const r = U.rng(88);

      const paintCorner = (g, cw, isRight) => {
        for (let i = 0; i < 30; i++) {
          const edgeRatio = r();
          const x = isRight ? cw * (0.34 + edgeRatio * 0.66) : cw * (1 - (0.34 + edgeRatio * 0.66));
          const bh = fh * (0.32 + edgeRatio * 0.6);
          const lean = (isRight ? -1 : 1) * (14 + r() * 34) + (r() - 0.5) * 16;
          const wb = 3.2 + r() * 3.4;
          const cBase = "#04080f";
          const cMid = isRight ? "#141010" : "#08121e";
          const cHi = isRight
            ? (edgeRatio < 0.62 ? "#c27230" : "#623a1e")
            : "#253e62";
          drawBlade(g, x, fh + 6, x + lean * 0.45, fh - bh * 0.55, x + lean, fh - bh, wb, cBase, cMid, cHi, isRight ? -1 : 1);
        }
      };
      paintCorner(gL, lw, false);
      paintCorner(gR, rw, true);
      this.fgL = fgL; this.fgR = fgR; this.fgW = lw; this.fgH = fh;
    },

    spawn(idea, S) {
      const r = Math.random;
      // 若已有已揭晓的旧载体还在场，立即轻柔引导它退场，防止前后重叠
      for (const prev of this.carriers) {
        if (prev.alive && prev.revealed && !prev.leaving) {
          prev.leaving = true;
          prev.exitSide = prev.wx >= this.camX ? 1 : -1;
        }
      }

      if (idea.type === "risk") {
        // 留意（risk）载体：中式可爱小幽灵，从最近的竹林或石桥后面“噗”地探出来
        let lm = null, bestDz = 999;
        for (const item of this.landmarks) {
          if (item.kind !== "bamboo" && item.kind !== "bridge") continue;
          const dz = item.z - this.z;
          if (dz >= 6.5 && dz <= 24 && dz < bestDz) {
            bestDz = dz;
            lm = item;
          }
        }
        const side = lm ? (lm.kind === "bridge" ? 1 : lm.side) : (r() < 0.5 ? -1 : 1);
        const lz = lm ? lm.z + 0.34 : this.z + 11.5;
        const lmX = lm ? pathX(lm.z) + lm.side * lm.off : pathX(lz) + side * 2.1;
        const originSide = lm ? (lmX > pathX(lz) ? -1 : 1) : -side;

        const c = {
          idea,
          alive: true,
          revealed: false,
          isGhost: true,
          x: null,
          y: null,
          r: 72,
          wx: lmX,
          wy: lm && lm.kind === "bridge" ? 0.92 : 0.96,
          wz: lz,
          originX: lmX,
          originZ: lz,
          originSide,
          exitSide: r() < 0.5 ? -1 : 1,
          ox: (r() - 0.5) * 0.16,
          trail: [],
          poofs: Array.from({ length: 6 }, (_, i) => ({
            ang: (i / 6) * Math.PI * 2 + r() * 0.5,
            sp: 0.4 + r() * 0.5,
            sz: 7 + r() * 8,
          })),
          life: 0,
          mood: "curious",
          lanternLift: 0.15,
          lanternAng: 0,
          lanternVel: 0,
          wink: 0,
          blush: 0.48,
          tilt: 0,
          pair: false,
        };
        this.carriers.push(c);
        return c;
      }

      const side = r() < 0.5 ? -1 : 1;
      const c = {
        idea,
        alive: true,
        revealed: false,
        isGhost: false,
        x: null,
        y: null,
        r: 68,
        wx: pathX(this.z + 18) + side * (2.2 + r() * 1.6),
        wy: 1.85 + r() * 0.55,
        wz: this.z + 18,
        exitSide: side,
        ox: (r() - 0.5) * 0.2,
        trail: [],
        life: 0,
        pair: idea.type === "people",
      };
      this.carriers.push(c);
      return c;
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

    interact(x, y, S, command = false) {
      if (S.reduceMotion) return;
      this.lanVel += U.clamp((x - this.cx) / S.W, -.3, .3) * 2;
      if (!command && this.hand && Math.hypot(x-this.hand.x,y-this.hand.y) < this.lanRad * 1.55) {
        this.liftTarget = 1;
        this.lanVel -= .95;
        return;
      }
      if (!command) for (const lm of this.landmarks) {
        if (lm.kind !== "bridge" && lm.kind !== "tree") continue;
        const p = this.project(pathX(lm.z) + lm.side * lm.off, 0, lm.z);
        if (!p || p.dz > 34 || p.dz < 3) continue;
        const bridge = lm.kind === "bridge";
        if (Math.abs(p.x - x) < (bridge ? 2.3 : .66)*p.s &&
            y < p.y + 7 && y > p.y - (bridge ? 1.5 : 2.7)*p.s) {
          this.peek = {active:true, lm, side:lm.side>0 ? -1 : 1, life:0, dur:3.7, cd:36};
          this.liftTarget = Math.max(.5,this.liftTarget);
          return;
        }
      }
      // 起飞点在手边的视线方向，热气推动纸灯先升高再随风飞向山谷。
      const source = this.unproject(x,y,6.8);
      this.wishes.push({...source, y:Math.max(.25,source.y), age:0, ph:U.rand(0,6.28)});
      if (this.wishes.length > 10) this.wishes.shift();
      this.liftTarget = Math.max(.68,this.liftTarget);
    },

    update(dt, t, S, raw) {
      this.look(S);
      const walkDt = dt * (S.view?.speed ?? 1);
      this.z += SPEED * walkDt;
      this.step = (this.step || 0) + walkDt * SPEED * 1.36;
      const gaitPhase = this.step * Math.PI * 2;
      const roadBias = S.W < 760 ? 0.14 : 0.25;
      this.camX = pathX(this.z + 1.4) - roadBias + Math.cos(gaitPhase * .5) * .026 + (S.view?.side || 0)*.68;
      this.camY = EYE + Math.sin(gaitPhase) * 0.026 + Math.sin(gaitPhase * 2) * 0.005;
      this.lift += (this.liftTarget-this.lift)*(1-Math.exp(-dt*13));
      this.liftTarget = Math.max(0,this.liftTarget-dt*.43);
      for (const w of this.wishes) {
        w.age += dt;
        w.x += dt*(.55 + .44*Math.sin(t+w.ph));
        w.y += dt*(1.35 + .18*Math.cos(t*2+w.ph));
        w.z += dt*(1.1 + Math.min(3.5,w.age*1.1));
      }
      this.wishes = this.wishes.filter(w=>w.age<10);

      const tipGoal = Math.sin(gaitPhase * 0.5) * 0.075 + Math.sin(t * 0.85) * 0.025;
      const tipAcc = (tipGoal - (this.lastTipX ?? tipGoal)) / Math.max(0.004, dt);
      this.lastTipX = tipGoal;
      const wind = Math.sin(t * 1.05) * 0.055 + Math.sin(t * 2.2) * 0.022;
      const subStep = Math.min(0.032, dt);
      this.lanVel += (-18 * (this.lanAng - wind) - 2.7 * this.lanVel - tipAcc * 0.4) * subStep;
      this.lanAng = U.clamp(this.lanAng + this.lanVel * subStep, -0.32, 0.32);
      this.tasVel += (-24 * (this.tasAng - this.lanAng * 1.34) - 3.0 * this.tasVel - this.lanVel * 0.38) * subStep;
      this.tasAng = U.clamp(this.tasAng + this.tasVel * subStep, -0.52, 0.52);

      for (const o of this.objs) {
        if (o.z < this.z + 0.55) Object.assign(o, this.makeFoliage(this.z + FAR - Math.random() * 5));
      }
      for (const lm of this.landmarks) {
        if (lm.z < this.z + .8) lm.z += LOOP;
      }
      for (const ps of this.paddyShoots) {
        if (ps.z < this.z + 1.2) ps.z += 38;
      }
      for (const f of this.flies) {
        f.vx += (Math.random() - 0.5) * 2.1 * dt;
        f.vy += (Math.random() - 0.5) * 1.1 * dt;
        f.vx *= 0.985; f.vy *= 0.985;
        f.x += f.vx * dt;
        f.y = U.clamp(f.y + f.vy * dt, 0.16, 2.5);
        f.ph += dt;
        if (f.z < this.z + 0.8) Object.assign(f, this.makeFly(this.z + 30 + Math.random() * 14));
      }

      if (!S.reduceMotion) {
        if (!this.meteor.active) {
          this.meteor.cd -= dt;
          if (this.meteor.cd <= 0) {
            this.meteor = {
              active: true,
              x: U.rand(0.28, 0.76),
              y: U.rand(0.06, 0.22),
              vx: U.rand(0.24, 0.36),
              vy: U.rand(0.08, 0.14),
              life: 0,
              max: 0.72,
              cd: U.rand(6, 13),
            };
          }
        } else {
          this.meteor.life += dt;
          this.meteor.x += this.meteor.vx * dt;
          this.meteor.y += this.meteor.vy * dt;
          if (this.meteor.life >= this.meteor.max) this.meteor.active = false;
        }
      }

      // 平时约每 45 秒的彩蛋：小幽灵从老树或石桥后面探出半个脑袋偷看一眼又缩回去
      const hasGhostCarrier = this.carriers.some(c => c.alive && c.isGhost);
      if (!this.peek.active) {
        if (!hasGhostCarrier) {
          this.peek.cd -= dt;
          if (this.peek.cd <= 0) {
            const cands = this.landmarks.filter(lm => (lm.kind === "tree" || lm.kind === "bridge") && lm.z - this.z >= 9 && lm.z - this.z <= 22);
            if (cands.length) {
              const lm = cands[(Math.random() * cands.length) | 0];
              this.peek = {
                active: true,
                lm,
                side: lm.kind === "bridge" ? (Math.random() < 0.5 ? -1 : 1) : (lm.side > 0 ? -1 : 1),
                life: 0,
                dur: 3.8,
                cd: U.rand(41, 49),
              };
            } else {
              this.peek.cd = 2.0;
            }
          }
        }
      } else {
        this.peek.life += dt;
        const lmDz = this.peek.lm ? this.peek.lm.z - this.z : 0;
        if (this.peek.life >= this.peek.dur || lmDz < 2.2) {
          this.peek.active = false;
        }
      }

      // 点子载体：多载体同场自动分槽防重叠；小幽灵演绎五段式剧情，萤火虫居中揭晓后飞向树梢夜空
      const cdt = S.reduceMotion ? Math.max(dt, raw * 0.72) : dt;
      const mob = S.W < 760;
      const activeList = this.carriers.filter(c => c.alive && !c.leaving);

      for (const c of this.carriers) {
        c.life += cdt;
        if (c.leaving) {
          const dir = c.exitSide || 1;
          if (c.isGhost) {
            c.mood = "shy";
            c.blush = 0.95;
            c.wink = 0;
            c.tilt = -dir * 0.14;
            c.wx += dir * cdt * 1.15;
            c.wy -= cdt * 0.12;
            c.wz += cdt * 2.2;
            c.fade = (c.fade ?? 1) - cdt * 0.56;
          } else {
            c.wx += dir * cdt * 1.15;
            c.wy += cdt * 0.78 + Math.sin(t * 4.2 + c.ox * 6) * cdt * 0.18;
            c.wz += cdt * 3.0;
            c.fade = (c.fade ?? 1) - cdt * 0.52;
          }
          if (c.fade <= 0) c.alive = false;
          continue;
        }

        const idx = activeList.indexOf(c);
        const slot = activeList.length > 1 ? idx - (activeList.length - 1) * 0.5 : 0;
        const slotSpace = mob ? 0.50 : 0.78;
        const tz = this.z + (mob ? 2.48 : 2.32) + Math.abs(slot) * 0.18;
        const tx = this.camX + (mob ? (c.isGhost ? -0.11 : -0.03) : 0.04) + slot * slotSpace + c.ox * 0.06;
        const ty = EYE + (mob ? -0.25 : -0.07) + (activeList.length > 1 ? (idx % 2 === 0 ? 0.08 : -0.1) : 0);

        if (c.isGhost) {
          // 1) 0~0.85s 噗地探出  2) 0.85~1.55s 吓一跳抖一下  3) 1.55~2.95s 飘到镜头前
          // 4) 2.95~3.65s 举起留意红小灯笼  5) 3.65~4.3s 冲你眨眼揭晓  6) 之后害羞飘走
          const lanTargetAng = Math.sin(t * 2.8) * 0.14 - (c.tilt || 0) * 0.65;
          if (c.life < 0.85) {
            const p = U.easeOut(U.clamp(c.life / 0.85, 0, 1));
            c.wx = c.originX + c.originSide * p * 0.96;
            c.wz = c.originZ - p * 0.6;
            c.wy = 0.96 + Math.sin(p * Math.PI) * 0.18;
            c.mood = "curious";
            c.tilt = c.originSide * 0.12 * p;
            c.lanternLift = 0.15;
            c.blush = 0.45;
          } else if (c.life < 1.58) {
            const st = c.life - 0.85;
            const hop = Math.sin(Math.min(1, st / 0.45) * Math.PI) * 0.18;
            const shud = Math.sin(st * 44) * Math.exp(-st * 4.2) * 0.14;
            c.wx = c.originX + c.originSide * 0.96 + shud;
            c.wy = 0.96 + hop;
            c.wz = c.originZ - 0.6;
            c.mood = "startled";
            c.tilt = shud * 1.4;
            c.lanternLift = 0.48;
            c.blush = 0.55;
            c.lanternVel += shud * 3.5;
          } else {
            const kx = 1 - Math.exp(-cdt * 3.1);
            const kz = 1 - Math.exp(-cdt * 2.1);
            c.wx += (tx - c.wx) * kx + Math.sin(t * 1.7 + c.ox * 5) * cdt * 0.08;
            c.wy += (ty - c.wy) * kx + Math.sin(t * 2.6) * cdt * 0.06;
            c.wz += (tz - c.wz) * kz;

            if (c.life < 2.95) {
              c.mood = "curious";
              c.lanternLift = U.lerp(c.lanternLift, 0.35, Math.min(1, cdt * 4));
              c.tilt = Math.sin(t * 1.8) * 0.06;
              c.wink = 0;
            } else if (c.life < 3.65 && !c.revealed) {
              c.mood = "happy";
              c.lanternLift = U.lerp(c.lanternLift, 0.95, Math.min(1, cdt * 6));
              c.tilt = U.lerp(c.tilt, -0.06, Math.min(1, cdt * 5));
              c.wink = 0;
            } else {
              c.mood = c.revealed && c.life > 7.8 ? "shy" : "wink";
              c.lanternLift = U.lerp(c.lanternLift, 0.92, Math.min(1, cdt * 6));
              const winkPeak = c.life < 4.55 || c.revealed ? 1 : 0;
              c.wink = U.lerp(c.wink, winkPeak && c.life < 5.6 ? 1 : 0, Math.min(1, cdt * 12));
              c.tilt = U.lerp(c.tilt, c.life < 5.2 ? 0.16 : Math.sin(t * 1.6) * 0.07, Math.min(1, cdt * 6));
              c.blush = c.revealed ? 0.78 : 0.62;
            }
          }
          c.lanternVel += (-20 * (c.lanternAng - lanTargetAng) - 3.6 * c.lanternVel) * Math.min(0.032, cdt);
          c.lanternAng = U.clamp(c.lanternAng + c.lanternVel * Math.min(0.032, cdt), -0.45, 0.45);

          if (!c.revealed && c.life >= 3.85 && c.x != null) {
            LP.stage.reveal(c);
          }
          if (c.revealed && c.life > 12.0) c.leaving = true;
        } else {
          const kx = 1 - Math.exp(-cdt * (c.revealed ? 3.5 : 2.35));
          const kz = 1 - Math.exp(-cdt * (c.revealed ? 3.2 : 1.28));
          c.wx += (tx - c.wx) * kx + Math.sin(t * 1.9 + c.ox * 5) * cdt * 0.12;
          c.wy += (ty - c.wy) * kx + Math.cos(t * 2.3 + c.ox * 3) * cdt * 0.08;
          c.wz += (tz - c.wz) * kz;

          const ready = Math.abs(c.wz - tz) < 0.55 && Math.abs(c.wx - tx) < 0.16 && c.life > 2.2;
          if (!c.revealed && (ready || c.life > 5.5) && c.x != null) {
            LP.stage.reveal(c);
          }
          if (c.revealed && c.life > 12.0) c.leaving = true;
        }
      }
      this.carriers = this.carriers.filter(c => c.alive);
    },

    draw(g, S) {
      const { W, H } = S, t = S.t, hy = this.hy;
      g.imageSmoothingEnabled = true;
      g.drawImage(this.sky, this.skyX, this.skyY, W + 2*this.padX, H + 2*this.padY);

      g.save();
      g.translate(this.skyX, this.skyY);
      for (const st of this.heroStars) {
        const tw = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(t * st.sp + st.ph));
        g.fillStyle = U.rgba(st.col, tw * 0.95);
        g.beginPath(); g.arc(st.x, st.y, st.r * (0.8 + tw * 0.35), 0, Math.PI * 2); g.fill();
        if (tw > 0.72) {
          U.glow(g, st.x, st.y, st.r * 5.6, st.col, (tw - 0.72) * 1.6);
          if (tw > 0.88) {
            g.strokeStyle = U.rgba(st.col, (tw - 0.88) * 3.5);
            g.lineWidth = 0.75;
            const arm = st.r * 4.5;
            g.beginPath();
            g.moveTo(st.x - arm, st.y); g.lineTo(st.x + arm, st.y);
            g.moveTo(st.x, st.y - arm); g.lineTo(st.x, st.y + arm);
            g.stroke();
          }
        }
      }
      g.restore();

      if (this.meteor && this.meteor.active) {
        const m = this.meteor, p = m.life / m.max, a = Math.sin(p * Math.PI);
        const mx = m.x * W, my = m.y * H, tx = mx - m.vx * W * 0.19, ty = my - m.vy * H * 0.19;
        const lg = g.createLinearGradient(mx, my, tx, ty);
        lg.addColorStop(0, `rgba(240,248,255,${a})`);
        lg.addColorStop(0.25, `rgba(170,210,255,${a * 0.55})`);
        lg.addColorStop(1, "rgba(130,170,240,0)");
        g.strokeStyle = lg; g.lineWidth = 1.9; g.lineCap = "round";
        g.beginPath(); g.moveTo(mx, my); g.lineTo(tx, ty); g.stroke();
        U.glow(g, mx, my, 7, "#eef6ff", a * 0.7);
      }

      const mOff1 = (t * 5.5) % W;
      g.globalAlpha = 0.56;
      g.drawImage(this.mistFar, -mOff1, hy - H * 0.036, W, H * 0.088);
      g.drawImage(this.mistFar, W - mOff1, hy - H * 0.036, W, H * 0.088);
      g.globalAlpha = 1;

      g.save();
      g.translate(this.skyX, this.skyY);
      for (const w of this.windows) {
        const a = 0.62 + 0.34 * Math.sin(t * 1.1 + w.ph) * Math.cos(t * 0.47 + w.ph);
        g.fillStyle = `rgba(255,194,104,${a})`;
        g.fillRect(w.x, w.y, w.w, w.h);
        U.glow(g, w.x + w.w * 0.5, w.y + w.h * 0.5, w.w * 5.2, "#ffb054", a * 0.36);
        g.fillStyle = `rgba(255,180,88,${a * 0.28})`;
        g.fillRect(w.x - 1, hy - this.skyY + 5 + Math.sin(t * 2 + w.ph) * 1.5, w.w + 2, 2.2);
      }
      g.restore();

      const gaitPhase = this.step * Math.PI * 2;
      const mob = W < 760;
      const safeW = Math.max(240, S.safe.r - S.safe.l);
      const lift = U.smooth(this.lift);
      const tipX = S.safe.l + safeW*(.817 - lift*.068 - this.sin*.13) + Math.sin(gaitPhase * .5)*W*.008;
      const tipY = H*((mob ? .493 : .46) - lift*.128 + this.pitch*.37) + Math.sin(gaitPhase)*H*.008;
      const cordLen = H * (mob ? 0.052 : 0.068);
      const bx = tipX + Math.sin(this.lanAng) * cordLen;
      const by = tipY + Math.cos(this.lanAng) * cordLen;
      this.hand = {x:bx, y:by};
      const rad = this.lanRad;
      const flick = .93 + lift*.72 + Math.sin(t * 13.7) * .035 + Math.sin(t * 7.1) * .035;
      const lanWorld = {
        x: this.camX + (mob ? .48 : .64) + Math.sin(this.lanAng)*.24 + this.sin*1.4 - lift*.26,
        y: 1.18 + .3*lift,
        z: this.z + 1.45,
      };

      const activeCarrier = this.carriers.find(c => c.alive && c.wx != null);
      const carrierLight = activeCarrier
        ? { x: activeCarrier.wx, y: activeCarrier.wy, z: activeCarrier.wz, col: LP.TYPES[activeCarrier.idea.type].color, str: (activeCarrier.fade ?? 1) * (activeCarrier.isGhost ? 0.55 + 0.55 * (activeCarrier.lanternLift || 0) : 1) }
        : null;

      this.drawDistantPaddyWater(g, S, t);
      this.drawTerrainAndRoad(g, S, t, lanWorld, flick, carrierLight);

      const mOff2 = (t * 10.5) % W;
      g.globalAlpha = 0.44;
      g.drawImage(this.mistNear, -mOff2, hy + H * 0.012, W, H * 0.095);
      g.drawImage(this.mistNear, W - mOff2, hy + H * 0.012, W, H * 0.095);
      g.globalAlpha = 1;

      // 按 3D 远近深度排序并绘制水稻青秧、水田石桥/竹树地标、偷看小幽灵彩蛋、路边草花、环境萤火虫、点子载体
      const items = [];
      for (const light of this.wishes) {
        const p = this.project(light.x, light.y, light.z);
        if (p && p.y > -p.s) items.push([p.dz,6,light,p]);
      }
      // 远处的天灯沿与手放天灯相同的视线方向漂浮，错开高度与飞行周期。
      for (let i=0; i<11; i++) {
        const phase = (t*.019 + i*.38197)%1;
        const z = 62 + i*3;
        const altitude = phase*(.45 + .17*Math.sin(i*8)) * H / this.focal;
        const x = (Math.sin(i*2.7)*.32 + .13 + phase*.105) * W/this.focal;
        const p = this.project(this.camX+x*z, this.camY+altitude*z, this.z+z);
        if (p) items.push([z,6,{ph:i,age:phase*10},p]);
      }
      for (const ps of this.paddyShoots) {
        const px = pathX(ps.z) - ps.off;
        const p = this.project(px, 0, ps.z, S);
        if (p && p.y > hy + 2) items.push([p.dz, 4, ps, p, px]);
      }
      for (const lm of this.landmarks) {
        const lx = pathX(lm.z) + lm.side * lm.off;
        const p = this.project(lx, 0, lm.z, S);
        if (p && p.dz > 1.2 && p.dz < FAR) items.push([p.dz, 3, lm, p, lx]);
      }
      if (this.peek && this.peek.active && this.peek.lm) {
        const lm = this.peek.lm;
        const lx = pathX(lm.z) + lm.side * lm.off;
        const pz = lm.z + 0.12;
        const p = this.project(lx, 0, pz, S);
        if (p && p.dz > 1.2 && p.dz < FAR) items.push([p.dz, 5, this.peek, p, lx]);
      }
      for (const o of this.objs) {
        const p = this.project(o.x, 0, o.z, S);
        if (p && p.y > hy - 2) items.push([p.dz, 0, o, p]);
      }
      for (const f of this.flies) {
        const p = this.project(f.x, f.y, f.z, S);
        if (p) items.push([p.dz, 1, f, p]);
      }
      for (const c of this.carriers) {
        const p = this.project(c.wx, c.wy, c.wz, S);
        if (p) items.push([p.dz, 2, c, p]);
        else c.x = null;
      }
      items.sort((a, b) => b[0] - a[0]);

      const folLights = [];
      let inLighter = false;
      for (const item of items) {
        const [dz, kind, o, p] = item;
        if (kind === 1) {
          if (!inLighter) { g.save(); g.globalCompositeOperation = "lighter"; inLighter = true; }
          this.drawFly(g, o, p, dz, t, S);
          continue;
        }
        if (inLighter) { g.restore(); inLighter = false; }
        if (kind === 6) this.paperLight(g,p,o,t);
        else if (kind === 4) this.drawPaddyShoot(g, o, p, dz, t);
        else if (kind === 3) this.drawLandmark(g, o, p, dz, item[4], lanWorld, flick, S);
        else if (kind === 5) this.drawPeekGhost(g, o, p, dz, item[4], t);
        else if (kind === 0) this.drawFoliage(g, o, p, dz, t, S, lanWorld, flick, carrierLight, folLights);
        else this.drawCarrier(g, o, p, t, S);
      }
      if (inLighter) g.restore();

      if (folLights.length) {
        g.save();
        g.globalCompositeOperation = "lighter";
        for (const fl of folLights) U.glow(g, fl[0], fl[1], fl[2], fl[3], fl[4]);
        g.restore();
      }

      this.drawLanternGlowAndMotes(g, S, t, bx, by, rad, lanWorld, flick);

      const fgSwayX = S.reduceMotion ? 0 : Math.sin(t * 0.92) * 4.5;
      const fgBobY = S.reduceMotion ? 0 : Math.sin(gaitPhase) * 2.5;
      g.save();
      g.globalAlpha = 0.92;
      g.drawImage(this.fgL, fgSwayX - 8, H - this.fgH + 6 + fgBobY, this.fgW, this.fgH);
      g.drawImage(this.fgR, W - this.fgW + fgSwayX * 0.85 + 8, H - this.fgH + 6 + fgBobY, this.fgW, this.fgH);
      g.restore();

      this.drawHeroLantern(g, S, t, tipX, tipY, bx, by, rad, flick);
    },

    drawDistantPaddyWater(g, S, t) {
      const { W, H } = S, hy = this.hy;
      const bandH = H * 0.088;
      const farRoad = this.project(pathX(this.z + FAR), 0, this.z + FAR, S);
      const waterMaxX = farRoad ? Math.min(W * 0.62, farRoad.x + 28) : W * 0.52;
      const wg = g.createLinearGradient(0, hy, 0, hy + bandH);
      wg.addColorStop(0, "rgba(38,62,102,0.72)");
      wg.addColorStop(0.5, "rgba(24,44,76,0.48)");
      wg.addColorStop(1, "rgba(12,24,42,0)");
      g.save();
      g.beginPath();
      g.moveTo(0, hy); g.lineTo(waterMaxX, hy); g.lineTo(waterMaxX * 0.72, hy + bandH); g.lineTo(0, hy + bandH);
      g.closePath();
      g.fillStyle = wg;
      g.fill();

      // 左侧远水田上的微弱月色天光波纹
      const glintCenter = Math.min(waterMaxX - 24, S.safe.l + (S.safe.r - S.safe.l) * 0.25);
      for (let i = 0; i < 10; i++) {
        const y = hy + 3 + i * (bandH / 12);
        const w = (18 - i * 0.9) + Math.sin(t * 2.1 + i * 1.3) * 4;
        const ox = Math.sin(t * 1.6 + i * 0.9) * 6;
        g.fillStyle = `rgba(170,204,252,${0.22 - i * 0.016})`;
        g.fillRect(glintCenter - w * 0.5 + ox, y, w, 1.5);
      }
      g.restore();
    },

    drawPaddyShoot(g, ps, p, dz, t) {
      const fog = U.clamp(dz / 42, 0, 1);
      const sh = ps.h * p.s;
      if (sh < 2.2) return;
      const sway = Math.sin(t * 1.6 + ps.ph) * 0.16 * sh;
      const alpha = (1 - fog * 0.75) * 0.85;
      g.strokeStyle = `rgba(26,56,64,${alpha})`;
      g.lineWidth = Math.max(0.8, 0.018 * p.s);
      g.lineCap = "round";
      for (let k = -1; k <= 1; k++) {
        g.beginPath();
        g.moveTo(p.x + k * 0.025 * p.s, p.y);
        g.quadraticCurveTo(p.x + k * 0.06 * p.s + sway * 0.4, p.y - sh * 0.6, p.x + k * 0.1 * p.s + sway, p.y - sh * (0.85 + (k === 0 ? 0.15 : 0)));
        g.stroke();
      }
      // 倒映在水面的微弱反向青影
      g.strokeStyle = `rgba(14,32,46,${alpha * 0.42})`;
      g.beginPath();
      g.moveTo(p.x, p.y + 1);
      g.lineTo(p.x + sway * 0.5, p.y + sh * 0.48);
      g.stroke();
    },

    drawTerrainAndRoad(g, S, t, lanWorld, flick, carrierLight) {
      const { W } = S;
      const strips = [];
      for (let d = FAR; d > 0.5; d -= d > 22 ? 4.4 : d > 8 ? 1.45 : 0.72) strips.push(d);

      let prev = null;
      for (const d of strips) {
        const z = this.z + d, cx = pathX(z);
        const eL = roadEdgeL(z), eR = roadEdgeR(z);
        const L = this.project(cx + eL, 0, z, S);
        const R = this.project(cx + eR, 0, z, S);
        const Lb = this.project(cx + eL - 0.85, 0, z, S);
        const Rb = this.project(cx + eR + 0.95, 0, z, S);
        if (!L || !R || !Lb || !Rb) continue;

        if (prev) {
          const fog = U.clamp(d / FAR, 0, 1);
          const fogPow = Math.pow(fog, 0.56) * 0.9;
          const dxL = cx - 0.5 - lanWorld.x, dxR = cx + 0.5 - lanWorld.x, dzL = z - lanWorld.z;
          const attL = (1 / (1 + (dxL * dxL + dzL * dzL * 0.36) * 0.24)) * flick;
          const attR = (1 / (1 + (dxR * dxR + dzL * dzL * 0.36) * 0.24)) * flick;
          const turfMod = Math.sin(z * 3.7) * 0.04;

          // 左侧水田
          const waterCol = U.mix(U.mix("#182c4b", "#3a2b27", U.clamp(attL * 0.45, 0, 0.5)), NIGHT, fogPow * 0.85);
          g.globalAlpha = 0.76;
          g.fillStyle = waterCol;
          g.beginPath();
          g.moveTo(0, prev.Lb.y); g.lineTo(prev.Lb.x, prev.Lb.y);
          g.lineTo(Lb.x, Lb.y + 1); g.lineTo(0, Lb.y + 1);
          g.fill();

          if (d > 2.5 && d < 36) {
            const glintX = Math.min(Lb.x - 16, (this.moon.x + this.skyX) * .54 + Math.sin(z * 1.9 + t * 1.5) * 42);
            if (glintX > 6) {
              g.globalAlpha = 1;
              g.fillStyle = `rgba(155,192,244,${(1-fog)*(.11+.09*Math.cos(z*1.7+t))})`;
              g.fillRect(glintX, L.y, Math.max(8, 38 * (1 - fog)), 1.4);
            }
          }

          // 右侧草坡基底
          const bankR = U.mix(U.mix("#101b26", "#6b3d1e", U.clamp(attR * 1.05 + turfMod, 0, 1)), NIGHT, fogPow);
          g.globalAlpha = 0.66;
          g.fillStyle = bankR;
          g.beginPath(); g.moveTo(prev.Rb.x, prev.Rb.y); g.lineTo(W, prev.Rb.y); g.lineTo(W, Rb.y + 1); g.lineTo(Rb.x, Rb.y + 1); g.fill();

          // 路基泥土与苔草渐变过渡带（首尾透明度与左右水田、草坡无缝衔接，杜绝硬边线）
          const bedL = U.mix(U.mix("#101a24", "#2e1e14", U.clamp(attL, 0, 1)), NIGHT, fogPow);
          const bedR = U.mix(U.mix("#111b26", "#442818", U.clamp(attR, 0, 1)), NIGHT, fogPow);
          const midBed = U.mix(bedL, bedR, 0.55);
          const bankL = U.mix(U.mix("#121f2b", "#382619", U.clamp(attL * 0.8 + turfMod, 0, 1)), NIGHT, fogPow);

          g.globalAlpha = 1;
          const xMin = Math.min(prev.Lb.x, Lb.x), xMax = Math.max(prev.Rb.x, Rb.x);
          const rg = g.createLinearGradient(xMin, 0, xMax, 0);
          rg.addColorStop(0, U.rgba(waterCol, 0.76));
          rg.addColorStop(0.22, U.rgba(bankL, 0.72));
          rg.addColorStop(0.38, U.rgba(midBed, 0.78));
          rg.addColorStop(0.62, U.rgba(midBed, 0.78));
          rg.addColorStop(0.78, U.rgba(bankR, 0.68));
          rg.addColorStop(1, U.rgba(bankR, 0.66));
          g.fillStyle = rg;
          g.beginPath();
          g.moveTo(prev.Lb.x, prev.Lb.y); g.lineTo(prev.Rb.x, prev.Rb.y);
          g.lineTo(Rb.x, Rb.y + 1); g.lineTo(Lb.x, Lb.y + 1);
          g.fill();

          // 极远处（dz >= 23m）石板渐融入远景月色小路纹理
          if (d >= 23 && Math.floor(z * 1.5) % 2 === 0) {
            g.fillStyle = `rgba(68,92,130,${(1 - fog) * 0.24})`;
            g.beginPath();
            g.moveTo(prev.L.x + (prev.R.x - prev.L.x) * 0.15, prev.L.y);
            g.lineTo(prev.R.x - (prev.R.x - prev.L.x) * 0.15, prev.R.y);
            g.lineTo(R.x - (R.x - L.x) * 0.15, R.y);
            g.lineTo(L.x + (R.x - L.x) * 0.15, L.y);
            g.fill();
          }
        }
        prev = { L, R, Lb, Rb };
      }

      // 田埂扎根在水田里，转头时顺着视角远去。碎光与岸边的倒影有不同相位。
      g.save();
      for (let z=Math.ceil((this.z+.8)/11.5)*11.5; z<this.z+42;z+=11.5) {
        const px=pathX(z);
        const tip=this.project(px+roadEdgeL(z)-.85,0,z);
        if(!tip || tip.x<0)continue;
        g.beginPath();
        for(let i=0;i<17;i++){
          const p=this.project(px+roadEdgeL(z)-.85-i,0,z+Math.sin(z+i*.7)*.09);
          if(!p)break;
          if(i===0)g.moveTo(p.x,p.y);
          else g.lineTo(p.x,p.y);
          if(p.x<0)break;
        }
        g.lineJoin="round";
        g.strokeStyle="rgba(8,15,27,.49)";
        g.lineWidth=Math.max(1.4,tip.s*.06);
        g.stroke();
        g.strokeStyle="rgba(99,139,182,.28)";
        g.lineWidth=1;
        g.stroke();
      }
      const firstRipple=Math.floor(this.z*3.5);
      for (let i=firstRipple; i<firstRipple+114;i++) {
        const z=(i+.3*Math.sin(i*5.8))/3.5;
        if(z<this.z+1)continue;
        const x=pathX(z)-2.02-((i*6.35)%11);
        const p=this.project(x,0,z);
        if(!p || p.x<0 || p.x>W || p.y>S.H)continue;
        g.globalAlpha=(.10+.08*Math.cos(t*1.3+i*41.8))*U.clamp(Math.min(z-this.z-1,32-z+this.z)/4,0,1);
        g.fillStyle=i%3 ? "#8daed6" : "#dec99c";
        g.fillRect(p.x,p.y,Math.min(p.s*.42,26),1.2);
      }
      g.restore();
      // 铺设不规则错缝青石板（近大远密、圆角歪斜、石面水洼倒影、缝间青苔小草）
      const minZ = this.z + 0.35;
      const maxZ = this.z + 25.5;
      const startTile = Math.floor(minZ / LOOP);
      const endTile = Math.floor(maxZ / LOOP);
      const puddleDraws = [];
      const lightGlows = [];

      for (let tile = endTile; tile >= startTile; tile--) {
        const baseZ = tile * LOOP;
        for (let i = 0; i < this.stones.length; i++) {
          const st = this.stones[i];
          const zNear = baseZ + st.z0;
          const zFar = baseZ + st.z1;
          if (zFar <= minZ || zNear >= maxZ) continue;

          const zMid = (zNear + zFar) * 0.5;
          const dz = zMid - this.z;
          const cxNear = pathX(zNear), cxFar = pathX(zFar);
          const uL = st.uCenter - st.halfW * 1.24;
          const uR = st.uCenter + st.halfW * 1.24;

          const pFarL = this.project(cxFar + uL, 0, zFar, S);
          const pFarR = this.project(cxFar + uR, 0, zFar, S);
          const pNearL = this.project(cxNear + uL, 0, zNear, S);
          const pNearR = this.project(cxNear + uR, 0, zNear, S);
          if (!pFarL || !pFarR || !pNearL || !pNearR) continue;
          const totalH = ((pNearL.y + pNearR.y) - (pFarL.y + pFarR.y)) * .5;
          if (totalH < 1.1) continue;
          const x0 = (pFarL.x + pNearL.x) * 0.5;
          const x1 = (pFarR.x + pNearR.x) * 0.5;
          if (x1 < -20 || x0 > W + 20 || x1 - x0 < 1) continue;

          const sp = this.slabs[st.vIdx];
          const fog = U.clamp(dz / FAR, 0, 1);
          const midX = (cxNear + cxFar) * 0.5 + st.uCenter;
          const dLan = Math.hypot(midX - lanWorld.x, (zMid - lanWorld.z) * 0.68);
          const lit = U.clamp((1.18 / (1 + dLan * dLan * 0.32)) * flick, 0, 1);

          // 整块石板单次绘制（无横切接缝错位，边缘自然圆角留白）
          const yTop = (pFarL.y + pFarR.y)*.5 - totalH * .16;
          const yBot = (pNearL.y + pNearR.y)*.5 + totalH * .28;
          const drawH = yBot - yTop;
          const drawW = x1 - x0;

          if (yTop > S.H + 25) continue;
          const coolA = 1 - fog * 0.72;
          const warmA = lit * (1 - fog * 0.62);
          // 用四个角的平均切向量确定石板的朝向和倾斜程度。
          const slope=(pNearR.y+pFarR.y-pNearL.y-pFarL.y)*.5/drawW;
          const shear=(pNearL.x+pNearR.x-pFarL.x-pFarR.x)*.5/totalH;
          const mx=x0+drawW*.5, my=yTop+drawH*.5;
          g.save();
          g.transform(1,slope,shear,1,mx,my);
          if (warmA < 0.92 && coolA > 0.02) {
            g.globalAlpha = coolA;
            g.drawImage(sp.cool, -drawW*.5,-drawH*.5,drawW,drawH);
          }
          if (warmA > 0.05) {
            g.globalAlpha = warmA;
            g.drawImage(sp.warm, -drawW*.5,-drawH*.5,drawW,drawH);
          }
          g.restore();

          // 记录石面水洼用于批量渲染月光/灯光波纹倒影
          if (sp.puddle && dz < 14) {
            const ux=drawW*(sp.puddle.nx-.5), uy=drawH*(sp.puddle.ny-.5);
            const px=mx+ux+shear*uy, py=my+uy+slope*ux;
            const prx = drawW * sp.puddle.nrx;
            const pry = drawH * sp.puddle.nry;
            if (prx > 4 && pry > 1.5) {
              puddleDraws.push({ px, py, prx, pry, tilt: sp.puddle.tilt+Math.atan(slope), lit, seed: st.seed, midX, zMid });
            }
          }

          if (dz < 7.5 && lit > 0.35) {
            const sx = (pFarL.x + pFarR.x + pNearL.x + pNearR.x) * 0.25;
            const sy = (pFarL.y + pFarR.y + pNearL.y + pNearR.y) * 0.25;
            lightGlows.push([sx, sy, (pNearR.x - pNearL.x) * 0.38, "#ffd290", lit * 0.14]);
          }
          if (carrierLight && dz < 8.5) {
            const dc = Math.hypot(midX - carrierLight.x, zMid - carrierLight.z);
            if (dc < 2.5) {
              const ca = (1 - dc / 2.5) * 0.26 * carrierLight.str;
              lightGlows.push([(pNearL.x + pNearR.x) * 0.5, (pFarL.y + pNearL.y) * 0.5, (pNearR.x - pNearL.x) * 0.56, carrierLight.col, ca]);
            }
          }
        }

        // 石缝小草与青苔（11 米内清楚可见）
        for (let i = 0; i < this.crevices.length; i++) {
          const cv = this.crevices[i];
          const cz = baseZ + cv.lz;
          const dz = cz - this.z;
          if (dz <= 0.45 || dz >= 11.5) continue;
          const wx = pathX(cz) + cv.u;
          const p = this.project(wx, 0, cz, S);
          if (!p || p.x < -30 || p.x > W + 30) continue;
          const csp = this.creviceSprites[cv.var];
          const sc = (cv.sc * 0.26 * p.s) / csp.h;
          const dw = csp.w * sc, dh = csp.h * sc;
          if (dh < 2.5) continue;
          const dLan = Math.hypot(wx - lanWorld.x, (cz - lanWorld.z) * 0.68);
          const lit = U.clamp((1.18 / (1 + dLan * dLan * 0.32)) * flick, 0, 1);
          const alpha = U.clamp(1 - (dz / 11.5) * 0.72, 0.2, 1);
          const sway = Math.sin(t * 1.6 + cv.ph) * 0.08;

          g.save();
          g.translate(p.x, p.y + dh * 0.08);
          g.transform(1, 0, sway, 1, 0, 0);
          g.globalAlpha = alpha;
          if (lit < 0.92) g.drawImage(csp.cool, -dw * 0.5, -dh, dw, dh);
          if (lit > 0.05) {
            g.globalAlpha = alpha * lit;
            g.drawImage(csp.warm, -dw * 0.5, -dh, dw, dh);
          }
          g.restore();
        }
      }

      // 批量绘制石板水洼倒影（月色天光 + 暖灯笼橙金 + 载体光影波纹）
      for (const pd of puddleDraws) {
        this.drawSlabPuddle(g, pd, t, carrierLight);
      }

      if (lightGlows.length) {
        g.save();
        g.globalCompositeOperation = "lighter";
        for (const lg of lightGlows) U.glow(g, lg[0], lg[1], lg[2], lg[3], lg[4]);
        g.restore();
      }
    },

    drawSlabPuddle(g, pd, t, carrierLight) {
      const { px, py, prx, pry, tilt, lit, seed, midX, zMid } = pd;
      g.save();
      g.translate(px, py);
      g.rotate(tilt * 0.35);

      const puddlePath = () => {
        g.beginPath();
        g.moveTo(-prx * 0.88, -pry * 0.12);
        g.bezierCurveTo(-prx * 0.55, -pry * 0.92, prx * 0.45, -pry * 0.98, prx * 0.92, -pry * 0.18);
        g.bezierCurveTo(prx * 1.02, pry * 0.62, prx * 0.32, pry * 0.96, -prx * 0.35, pry * 0.82);
        g.bezierCurveTo(-prx * 0.95, pry * 0.64, -prx * 1.04, pry * 0.15, -prx * 0.88, -pry * 0.12);
        g.closePath();
      };

      // 深色湿润水窝底 + 柔和天光/灯火光泽渐变（贴近真实薄积水质感）
      const cDeep = U.mix("#112138", "#301d14", lit * 0.72);
      const cSky = U.mix("#5280bd", "#e8984c", lit * 0.82);
      const pg = g.createLinearGradient(0, -pry, 0, pry);
      pg.addColorStop(0, U.rgba(cSky, 0.42));
      pg.addColorStop(0.55, U.rgba(cDeep, 0.38));
      pg.addColorStop(1, U.rgba(cSky, 0.18));
      g.fillStyle = pg;
      puddlePath();
      g.fill();

      // 柔和散射水波反影（不画硬线段）
      g.globalCompositeOperation = "lighter";
      const glintCol = lit > 0.35 ? "#ffd89e" : "#c6e0ff";
      const shift = Math.sin(t * 2.1 + seed) * prx * 0.12;
      U.glow(g, -prx * 0.14 + shift, -pry * 0.18, prx * 0.54, glintCol, 0.16 + lit * 0.14);
      U.glow(g, prx * 0.22 - shift * 0.6, pry * 0.12, prx * 0.34, glintCol, 0.12 + lit * 0.1);

      if (carrierLight) {
        const dc = Math.hypot(midX - carrierLight.x, zMid - carrierLight.z);
        if (dc < 3.0) {
          const ca = (1 - dc / 3.0) * 0.42 * carrierLight.str;
          U.glow(g, 0, 0, prx * 0.85, carrierLight.col, ca);
        }
      }
      g.restore();
    },

    paperLight(g, p, lamp, t) {
      const sz = Math.max(2.1, p.s*.37);
      const a = U.clamp(Math.min(lamp.age*6, (10-lamp.age)*.86),0,1);
      g.save();
      g.globalAlpha = a;
      g.translate(p.x, p.y);
      g.rotate(Math.sin(t*2 + lamp.ph)*.082);
      U.glow(g,0,0,sz*2.3,"#ff953f",.34+.08*Math.sin(t*6+lamp.ph));
      g.scale(sz,sz);
      const paper=U.vgrad(g,-.55,.54,[[0,"#ff7042"],[.35,"#ffac5d"],[.84,"#fff5b3"],[1,"#ff8440"]]);
      g.fillStyle=paper;
      g.beginPath(); g.moveTo(-.31,-.52);
      g.quadraticCurveTo(0,-.71,.31,-.52);
      g.bezierCurveTo(.47,-.36,.37,.31,.2,.49);
      g.lineTo(-.2,.49); g.bezierCurveTo(-.37,.31,-.47,-.36,-.31,-.52);
      g.fill();
      if (sz>7) {
        g.strokeStyle="rgba(144,54,21,.43)"; g.lineWidth=.018;
        for (const dir of [-1,1]) {
          g.beginPath(); g.moveTo(.14*dir,-.58);
          g.quadraticCurveTo(.23*dir,-.2,.1*dir,.48); g.stroke();
        }
        g.fillStyle="#a74123";
        g.beginPath(); g.ellipse(0,.49,.2,.05,0,0,Math.PI*2); g.fill();
        U.glow(g,0,.38,.55,"#ffda7e",.92,.13);
      }
      g.restore();
    },

    drawLandmark(g, lm, p, dz, wx, lanWorld, flick, S) {
      const fog = U.clamp(dz / FAR, 0, 1);
      if (lm.kind === "lamp") {
        if (p.x < -p.s || p.x > S.W+p.s) return;
        g.save();
        g.translate(p.x,p.y); g.scale(p.s,p.s);
        g.globalAlpha = (1-fog*.77) * U.clamp((dz-1.2)/.8,0,1);
        g.save(); g.scale(1,.26);
        U.glow(g,0,0,1.34,"#ff923b",.32);
        g.restore();
        g.fillStyle="#111625";
        g.beginPath();g.ellipse(0,0,.28,.06,0,0,Math.PI*2);g.fill();
        g.fillStyle="#30354b";g.fillRect(-.132,-.08,.264,.081);
        g.fillStyle="#666274";g.fillRect(-.154,-.08,.308,.02);
        g.fillStyle="#162036"; g.fillRect(-.085,-.66,.17,.59);
        g.fillStyle="#687487"; g.fillRect(-.092,-.66,.021,.59);
        g.fillStyle="#29304a"; g.fillRect(-.18,-.62,.36,.056);
        g.fillStyle="#291c24"; g.fillRect(-.14,-.91,.28,.29);
        g.fillStyle="#ffe5a1"; g.fillRect(-.112,-.90,.224,.26);
        g.fillStyle="#793821";
        for (const x of [-.056,.042]) g.fillRect(x,-.91,.014,.28);
        g.fillStyle="#10192b"; g.beginPath(); g.moveTo(-.236,-.895);
        g.quadraticCurveTo(-.1,-.948,0,-1.107);
        g.quadraticCurveTo(.1,-.948,.236,-.895); g.fill();
        g.strokeStyle="#7284a3"; g.lineWidth=.012; g.stroke();
        U.glow(g,0,-.77,.7,"#ff7d30",.48+.05*Math.sin(S.t*7+lm.z));
        g.scale(.25,.25);
        U.glow(g,0,-3.08,.88,"#ffde92",.76,.075);
        g.restore();
        return;
      }
      if (lm.kind === "bridge") {
        const sp = this.bridgeSprite;
        const bw = sp.w * 0.0155 * p.s * lm.scale;
        const bh = sp.h * 0.0155 * p.s * lm.scale;
        if (bw < 6) return;
        g.save();
        g.globalAlpha = U.clamp(1 - Math.pow(fog, 1.35) * 0.72, 0.2, 1);
        g.drawImage(sp.canvas, p.x - bw * 0.5, p.y - bh * (sp.waterY / sp.h), bw, bh);
        g.restore();
        return;
      }

      if (lm.kind === "bamboo") {
        const sp = this.bambooSprites[lm.var % this.bambooSprites.length];
        const bw = sp.w * 0.0115 * p.s * lm.scale;
        const bh = sp.h * 0.0115 * p.s * lm.scale;
        if (bh < 6) return;
        const sway = Math.sin(LP.stage.t * 1.1 + lm.z) * 0.032;
        const dLan = Math.hypot(wx - lanWorld.x, (lm.z - lanWorld.z) * 0.65);
        const lit = U.clamp((1.05 / (1 + dLan * dLan * 0.16)) * flick, 0, 1);
        const flip = wx > lanWorld.x ? -1 : 1;

        g.save();
        g.translate(p.x, p.y + bh * 0.03);
        g.transform(flip, 0, sway, 1, 0, 0);
        g.globalAlpha = U.clamp(1 - Math.pow(fog, 1.4) * 0.78, 0.15, 1);
        g.drawImage(sp.cool, -bw * 0.5, -bh, bw, bh);
        if (lit > 0.05) {
          g.globalAlpha *= lit;
          g.drawImage(sp.warm, -bw * 0.5, -bh, bw, bh);
        }
        g.restore();
        return;
      }

      if (lm.kind === "tree") {
        const sp = this.treeSprites[lm.var % this.treeSprites.length];
        const tw = sp.w * 0.0145 * p.s * lm.scale;
        const th = sp.h * 0.0145 * p.s * lm.scale;
        if (th < 10) return;
        const x0 = p.x - tw * 0.5;
        const y0 = p.y - th * 0.96;
        let baseA = U.clamp(1 - Math.pow(fog, 1.35) * 0.75, 0.2, 1);
        let greetOcc = 0;
        if (lm.side < 0 && !S.zen) {
          // 左侧树冠靠近并经过左上角问候与“猜你想问”区时，平滑切换为压暗虚化剪影
          const mob = S.W < 760;
          const inX = mob
            ? U.smooth(U.clamp((S.W * 0.72 - x0) / (S.W * 0.25), 0, 1))
            : U.smooth(U.clamp((455 - p.x) / 145, 0, 1));
          const inY = U.smooth(U.clamp((395 - y0) / 125, 0, 1));
          greetOcc = inX * inY;
        }
        g.save();
        if (greetOcc > 0.02 && sp.soft) {
          baseA *= U.lerp(1, 0.65, greetOcc);
          if (greetOcc < 0.98) {
            g.globalAlpha = baseA * (1 - greetOcc);
            g.drawImage(sp.canvas, x0, y0, tw, th);
          }
          g.globalAlpha = baseA * greetOcc;
          g.drawImage(sp.soft, x0, y0, tw, th);
        } else {
          g.globalAlpha = baseA;
          g.drawImage(sp.canvas, x0, y0, tw, th);
        }
        g.restore();
      }
    },

    drawFoliage(g, o, p, dz, t, S, lanWorld, flick, carrierLight, folLights) {
      const sp = this.tuftSprites[o.var];
      const fog = U.clamp(dz / FAR, 0, 1);
      const scale = (o.h * p.s) / (sp.h * 0.78);
      const dw = sp.w * scale, dh = sp.h * scale;
      if (dh < 4 || p.x + dw < -30 || p.x - dw > S.W + 30 || p.y - dh > S.H + 30) return;

      const dx = o.x - lanWorld.x, dzL = o.z - lanWorld.z;
      const dist2 = dx * dx + dzL * dzL * 0.5;
      const lit = U.clamp((1.22 / (1 + dist2 * 0.28)) * flick, 0, 1);
      const towardLan = Math.sign(lanWorld.x - o.x) || 1;
      const sway = Math.sin(t * 1.4 + o.ph) * 0.09 + o.lean;

      if (lit > 0.14 && p.s > 18) {
        g.fillStyle = `rgba(3,6,12,${lit * 0.42})`;
        g.beginPath();
        g.ellipse(p.x - towardLan * 0.24 * p.s, p.y + 1.5, 0.3 * p.s, Math.max(1.8, 0.05 * p.s), 0, 0, Math.PI * 2);
        g.fill();
      }

      g.save();
      g.translate(p.x, p.y + dh * 0.04);
      const flip = towardLan < 0 ? -1 : 1;
      g.transform(flip, 0, sway * flip, 1, 0, 0);
      const baseAlpha = U.clamp(1 - Math.pow(fog, 1.2) * 0.82, 0.14, 1);
      if (lit < 0.94) {
        g.globalAlpha = baseAlpha;
        g.drawImage(sp.cool, -dw * 0.5, -dh, dw, dh);
      }
      if (lit > 0.05) {
        g.globalAlpha = baseAlpha * lit;
        g.drawImage(sp.warm, -dw * 0.5, -dh, dw, dh);
      }
      g.restore();

      if (carrierLight && dz < 8) {
        const dc = Math.hypot(o.x - carrierLight.x, o.z - carrierLight.z);
        if (dc < 2.2) {
          const ca = (1 - dc / 2.2) * 0.32 * carrierLight.str;
          folLights.push([p.x, p.y - dh * 0.45, Math.max(10, dw * 0.55), carrierLight.col, ca]);
        }
      }
    },

    drawFly(g, f, p, dz, t, S) {
      const wave = Math.sin(t * f.sp * 2.0 + f.ph);
      const b = Math.pow(Math.max(0, wave * 0.85 + 0.15), 3.4);
      if (b < 0.03) return;

      if (dz < 3.6) {
        const dof = U.clamp((3.6 - dz) / 2.4, 0.25, 1);
        const br = Math.max(12, (0.3 + dof * 0.32) * p.s);
        g.globalAlpha = b * (0.48 - dof * 0.14);
        g.drawImage(this.bokehSprite, p.x - br, p.y - br, br * 2, br * 2);
        g.globalAlpha = 1;
      } else {
        const near = U.clamp(1 - dz / 46, 0.18, 1);
        const haloR = Math.max(3, (dz > 14 ? 0.095 : 0.16) * p.s);
        U.glow(g, p.x, p.y, haloR, f.hue, b * near * 0.78);
        g.fillStyle = `rgba(250,255,216,${b * near})`;
        g.beginPath(); g.arc(p.x, p.y, Math.max(0.85, 0.015 * p.s), 0, Math.PI * 2); g.fill();
      }

      if (dz > 3.5 && dz < 34 && f.x < pathX(f.z) - 1.45 && f.y < 1.9) {
        const refl = this.project(f.x, -f.y * 0.85, f.z, S);
        if (refl && refl.y > this.hy + 2 && refl.y < S.H - 12) {
          const rw = Math.max(2, 0.035 * p.s);
          const ra = b * 0.34 * U.clamp(1 - dz / 34, 0.1, 1);
          U.glow(g, refl.x, refl.y, rw * 3.5, f.hue, ra * 0.7);
          for (let k = -1; k <= 1; k++) {
            g.fillStyle = U.rgba(f.hue, ra * (k === 0 ? 0.85 : 0.45));
            g.fillRect(refl.x - rw + Math.sin(t * 4 + k + f.ph) * 2, refl.y + k * 3, rw * 2, 1.4);
          }
        }
      }
    },

    drawLanternGlowAndMotes(g, S, t, bx, by, rad, lanWorld, flick) {
      const { H } = S;
      g.save();
      g.globalCompositeOperation = "lighter";

      const groundProj = this.project(lanWorld.x, 0, lanWorld.z, S);
      const gx = groundProj ? groundProj.x - S.W * 0.03 : bx - S.W * 0.04;
      const gy = groundProj ? Math.min(H * 0.94, groundProj.y) : H * 0.90;

      g.save();
      g.translate(gx, gy);
      g.scale(2.5, 0.5);
      U.glow(g, 0, 0, H * 0.42, "#ff7828", 0.22 * flick);
      U.glow(g, 0, 0, H * 0.22, "#ffb458", 0.24 * flick);
      g.restore();

      U.glow(g, bx, by + rad * 0.18, H * 0.46, "#ff6824", 0.16 * flick);
      U.glow(g, bx, by, rad * 4.4, "#ffaa52", 0.34 * flick);

      for (const m of this.motes) {
        const mxp = bx + (m.ox + Math.sin(t * m.sp + m.ph) * 0.48) * rad * 3.4;
        const myp = by + (m.oy + Math.cos(t * m.sp * 0.85 + m.ph) * 0.42) * rad * 3.1;
        const ma = (0.32 + 0.48 * Math.sin(t * 2.1 + m.ph)) * flick;
        if (ma > 0.06) U.glow(g, mxp, myp, m.sz * 2.9, "#ffd998", ma * 0.58);
      }
      g.restore();
    },

    drawHeroLantern(g, S, t, tipX, tipY, bx, by, rad, flick) {
      const { W, H } = S;
      const poleEndX = Math.min(W + 18, S.safe.r + 36);
      const poleEndY = H + 26;
      const ctrlX = (tipX + poleEndX) * 0.52 + Math.sin(this.lanAng) * 14;
      const ctrlY = (tipY + poleEndY) * 0.46;

      g.save();
      g.lineCap = "round";
      g.strokeStyle = "#18100a";
      g.lineWidth = Math.max(6, rad * 0.18);
      g.beginPath(); g.moveTo(poleEndX, poleEndY); g.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY); g.stroke();

      g.strokeStyle = `rgba(232,148,74,${0.48 * flick})`;
      g.lineWidth = Math.max(2, rad * 0.055);
      g.beginPath(); g.moveTo(poleEndX - 2, poleEndY); g.quadraticCurveTo(ctrlX - 2, ctrlY - 1.5, tipX - 1, tipY - 1); g.stroke();

      for (const f of [0.22, 0.44, 0.66, 0.86]) {
        const u = 1 - f;
        const nx = u * u * poleEndX + 2 * u * f * ctrlX + f * f * tipX;
        const ny = u * u * poleEndY + 2 * u * f * ctrlY + f * f * tipY;
        g.fillStyle = "#3a2414";
        g.beginPath(); g.arc(nx, ny, Math.max(3.6, rad * 0.1), 0, Math.PI * 2); g.fill();
        g.strokeStyle = `rgba(255,188,108,${0.38 * flick})`;
        g.lineWidth = 1.1;
        g.beginPath(); g.arc(nx - 1, ny - 1, Math.max(3, rad * 0.08), Math.PI * 0.8, Math.PI * 1.6); g.stroke();
      }

      const sp = this.lanternSprite;
      const ringTop = sp.ry + sp.capH * 0.72 + 4;
      const rot = this.lanAng * 0.88;
      g.strokeStyle = "#2b1d12";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(tipX, tipY);
      g.lineTo(bx + Math.sin(rot) * ringTop, by - Math.cos(rot) * ringTop);
      g.stroke();

      // 竹竿末尾缠绕麻绳握把细节（不画多余截断角块，流畅伸出右下画面外）
      const gx0 = U.lerp(poleEndX, tipX, 0.08), gy0 = U.lerp(poleEndY, tipY, 0.08);
      const gx1 = U.lerp(poleEndX, tipX, 0.2), gy1 = U.lerp(poleEndY, tipY, 0.2);
      g.strokeStyle = "#2b1c12";
      g.lineWidth = Math.max(8, rad * 0.23);
      g.beginPath(); g.moveTo(gx0, gy0); g.lineTo(gx1, gy1); g.stroke();
      g.strokeStyle = `rgba(196,128,68,${0.32 * flick})`;
      g.lineWidth = 1.2;
      for (let k = 0; k < 7; k++) {
        const t2 = k / 6;
        const wx = U.lerp(gx0, gx1, t2), wy = U.lerp(gy0, gy1, t2);
        g.beginPath(); g.moveTo(wx - 4, wy - 2); g.lineTo(wx + 4, wy + 2); g.stroke();
      }
      g.restore();

      g.save();
      g.translate(bx, by);
      g.rotate(rot);
      g.drawImage(sp.canvas, -sp.cx, -sp.cy, sp.w, sp.h);

      g.save();
      g.globalCompositeOperation = "lighter";
      const flameX = -this.lanVel * 6 + Math.sin(t * 11) * 1.5;
      const flameY = rad * 0.14 + Math.cos(t * 9) * 1.2;
      U.glow(g, flameX, flameY, rad * 0.78, "#ffe79b", 0.34 * flick, 0.15);
      g.fillStyle = `rgba(255,248,214,${0.55 * flick})`;
      g.beginPath();
      g.moveTo(flameX, flameY - rad * 0.24);
      g.quadraticCurveTo(flameX + rad * 0.11, flameY + rad * 0.04, flameX, flameY + rad * 0.14);
      g.quadraticCurveTo(flameX - rad * 0.11, flameY + rad * 0.04, flameX, flameY - rad * 0.24);
      g.fill();
      g.restore();

      const relTas = this.tasAng - rot;
      const knotY = sp.ry + sp.capH * 0.68;
      const tasLen = rad * 1.48;
      const tx = Math.sin(relTas) * tasLen;
      const ty = knotY + Math.cos(relTas) * tasLen;
      const cxT = tx * 0.42, cyT = knotY + Math.cos(relTas) * tasLen * 0.52;

      g.fillStyle = "#c8241b";
      g.beginPath(); g.ellipse(0, knotY + 4, rad * 0.11, rad * 0.08, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#e6b450";
      g.beginPath(); g.arc(cxT * 0.25, knotY + 9, Math.max(2.5, rad * 0.07), 0, Math.PI * 2); g.fill();

      g.lineCap = "round";
      for (let s = -2; s <= 2; s++) {
        const spread = s * (rad * 0.065) * (0.9 + Math.abs(relTas) * 1.2);
        g.strokeStyle = s === 0 ? "#e23626" : Math.abs(s) === 1 ? "#c62118" : "#8c130e";
        g.lineWidth = s === 0 ? 2.2 : 1.5;
        g.beginPath();
        g.moveTo(s * 1.1, knotY + 10);
        g.quadraticCurveTo(cxT + spread * 0.4, cyT, tx + spread, ty);
        g.stroke();
      }
      g.restore();
    },

    /** 绘制精致半透明中式小幽灵（柔和薄纱体积、内柔光、丝绸飘带、金铃丝带、豆豆眼与留意红灯笼） */
    drawGhost(g, opts) {
      const {
        x, y, h, t, tilt = 0, lookX = 0, lookY = 0,
        mood = "curious", blink = 0, wink = 0, blush = 0.5,
        lanternLift = 0.2, lanternAng = 0, hasLantern = true,
        isPeek = false, alpha = 1, groundP = null, waterRefl = false,
      } = opts;
      if (alpha <= 0.02 || h < 6) return;
      const s = h;
      const riskCol = LP.TYPES.risk.color;

      // 1) 地面或水面的淡淡幽光与倒影
      if (groundP) {
        g.save();
        g.globalCompositeOperation = "lighter";
        U.glow(g, groundP.x, groundP.y, s * 0.54, "#b8dcff", 0.24 * alpha);
        if (hasLantern) {
          U.glow(g, groundP.x + s * 0.26, groundP.y, s * (0.38 + lanternLift * 0.3), riskCol, (0.2 + lanternLift * 0.26) * alpha);
        }
        g.restore();

        if (waterRefl) {
          g.save();
          g.translate(groundP.x, groundP.y + 4);
          g.scale(1, -0.42);
          g.globalAlpha = 0.24 * alpha;
          const rg = g.createRadialGradient(0, -s * 0.2, 2, 0, -s * 0.2, s * 0.42);
          rg.addColorStop(0, "rgba(215,238,255,0.85)");
          rg.addColorStop(1, "rgba(140,190,240,0)");
          g.fillStyle = rg;
          g.beginPath(); g.ellipse(0, -s * 0.22, s * 0.28, s * 0.36, 0, 0, Math.PI * 2); g.fill();
          if (hasLantern) U.glow(g, s * 0.3, -s * 0.16, s * 0.28, riskCol, 0.55);
          g.restore();
        }
      }

      // 2) 外层柔雾灵气光晕
      g.save();
      g.globalCompositeOperation = "lighter";
      U.glow(g, x, y - s * 0.04, s * 0.92, "#cce6ff", 0.32 * alpha);
      g.restore();

      g.save();
      g.translate(x, y);
      g.rotate(tilt);
      g.globalAlpha = alpha;

      // 3) 底部丝绸飘带（非偷看模式下展现柔软起伏 S 形半透尾纱）
      if (!isPeek) {
        const ribbons = [
          { rx: -0.22, len: 0.36, w: 0.068, ph: 0.2 },
          { rx: -0.07, len: 0.44, w: 0.075, ph: 1.5 },
          { rx: 0.09, len: 0.41, w: 0.072, ph: 2.8 },
          { rx: 0.23, len: 0.32, w: 0.062, ph: 4.1 },
        ];
        for (let i = 0; i < ribbons.length; i++) {
          const rb = ribbons[i];
          const rx0 = rb.rx * s, ry0 = s * 0.15, rLen = rb.len * s;
          const sw1 = Math.sin(t * 2.7 + rb.ph) * s * 0.075;
          const sw2 = Math.sin(t * 2.7 + rb.ph - 1.5) * s * 0.13;
          const rGrad = g.createLinearGradient(rx0, ry0, rx0 + sw2, ry0 + rLen);
          rGrad.addColorStop(0, "rgba(218,236,255,0.62)");
          rGrad.addColorStop(0.55, "rgba(182,214,250,0.28)");
          rGrad.addColorStop(1, "rgba(148,192,245,0)");
          g.fillStyle = rGrad;
          g.beginPath();
          g.moveTo(rx0 - rb.w * s, ry0);
          g.bezierCurveTo(rx0 + sw1 - rb.w * 0.7 * s, ry0 + rLen * 0.35, rx0 + sw2 - rb.w * 0.25 * s, ry0 + rLen * 0.75, rx0 + sw2, ry0 + rLen);
          g.bezierCurveTo(rx0 + sw2 + rb.w * 0.28 * s, ry0 + rLen * 0.72, rx0 + sw1 + rb.w * 0.7 * s, ry0 + rLen * 0.35, rx0 + rb.w * s, ry0);
          g.closePath();
          g.fill();
        }
      }

      // 4) 圆滚滚半透明白团身躯（多层柔光渐变，无生硬粗描边）
      const waveA = Math.sin(t * 3.0) * s * 0.018;
      const bodyPath = () => {
        g.beginPath();
        g.moveTo(0, -s * 0.44);
        g.bezierCurveTo(s * 0.29, -s * 0.44, s * 0.37, -s * 0.17, s * 0.35, s * 0.07);
        g.quadraticCurveTo(s * 0.36, s * 0.22, s * 0.25, s * 0.24 + waveA);
        g.quadraticCurveTo(s * 0.14, s * 0.31 - waveA, s * 0.04, s * 0.22 + waveA);
        g.quadraticCurveTo(-s * 0.07, s * 0.31 + waveA, -s * 0.18, s * 0.23 - waveA);
        g.quadraticCurveTo(-s * 0.30, s * 0.29, -s * 0.35, s * 0.07);
        g.bezierCurveTo(-s * 0.37, -s * 0.17, -s * 0.29, -s * 0.44, 0, -s * 0.44);
        g.closePath();
      };

      const bg = g.createRadialGradient(-s * 0.09, -s * 0.17, s * 0.03, 0, -s * 0.04, s * 0.47);
      bg.addColorStop(0, "rgba(250,253,255,0.92)");
      bg.addColorStop(0.52, "rgba(220,238,255,0.74)");
      bg.addColorStop(0.84, "rgba(170,204,244,0.48)");
      bg.addColorStop(1, "rgba(136,178,232,0.22)");
      g.fillStyle = bg;
      bodyPath();
      g.fill();

      // 内部柔光灵核与薄纱内衣折影
      const coreG = g.createRadialGradient(0, -s * 0.03, 1, 0, -s * 0.03, s * 0.25);
      coreG.addColorStop(0, "rgba(255,252,240,0.78)");
      coreG.addColorStop(0.6, "rgba(218,242,255,0.22)");
      coreG.addColorStop(1, "rgba(200,232,255,0)");
      g.fillStyle = coreG;
      g.beginPath(); g.ellipse(0, -s * 0.02, s * 0.25, s * 0.28, 0, 0, Math.PI * 2); g.fill();

      // 右侧迷你红灯笼映在脸颊与裙摆的暖红回光
      if (hasLantern) {
        const lanGlowG = g.createRadialGradient(s * 0.28, -s * 0.02, 1, s * 0.2, -s * 0.02, s * 0.34);
        lanGlowG.addColorStop(0, U.rgba(riskCol, 0.28 + lanternLift * 0.28));
        lanGlowG.addColorStop(1, "rgba(255,93,82,0)");
        g.fillStyle = lanGlowG;
        bodyPath();
        g.fill();
      }

      // 仅在顶部左上方勾勒一抹柔和月光银缘，避免整圈硬边
      g.strokeStyle = "rgba(238,249,255,0.42)";
      g.lineWidth = Math.max(1, s * 0.011);
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(-s * 0.28, -s * 0.14);
      g.bezierCurveTo(-s * 0.26, -s * 0.37, -s * 0.09, -s * 0.43, s * 0.08, -s * 0.42);
      g.stroke();

      // 俏皮中式红丝颈带与迷你金铃铛（偷看半身时不画）
      if (!isPeek) {
        g.strokeStyle = "rgba(226,82,78,0.68)";
        g.lineWidth = Math.max(1.8, s * 0.022);
        g.beginPath();
        g.moveTo(-s * 0.26, s * 0.02);
        g.quadraticCurveTo(0, s * 0.095, s * 0.26, s * 0.02);
        g.stroke();

        const bellY = s * 0.075;
        const bGrad = g.createRadialGradient(-s * 0.01, bellY - s * 0.01, 0.5, 0, bellY, s * 0.042);
        bGrad.addColorStop(0, "#fff5bc");
        bGrad.addColorStop(0.55, "#f2bf4e");
        bGrad.addColorStop(1, "#a66d18");
        g.fillStyle = bGrad;
        g.beginPath(); g.arc(0, bellY, s * 0.036, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#5c3408";
        g.beginPath(); g.arc(0, bellY + s * 0.014, s * 0.009, 0, Math.PI * 2); g.fill();
      }

      // 5) 表情（豆豆眼、红晕、小嘴、惊吓小星芒）
      const fx = lookX * s * 0.06, fy = -s * 0.14 + lookY * s * 0.04;
      const eyeSp = s * 0.105;

      for (const side of [-1, 1]) {
        const cxB = fx + side * s * 0.165, cyB = fy + s * 0.062;
        const cg = g.createRadialGradient(cxB, cyB, 1, cxB, cyB, s * 0.072);
        cg.addColorStop(0, `rgba(255,126,142,${0.66 * blush})`);
        cg.addColorStop(1, "rgba(255,126,142,0)");
        g.fillStyle = cg;
        g.beginPath(); g.ellipse(cxB, cyB, s * 0.075, s * 0.048, 0, 0, Math.PI * 2); g.fill();
      }

      const drawBeanEye = (ex, ey, isWinkSide) => {
        if (mood === "shy" || blink > 0.65) {
          g.strokeStyle = "#1a243d";
          g.lineWidth = Math.max(1.6, s * 0.02);
          g.lineCap = "round";
          g.beginPath();
          g.arc(ex, ey + s * 0.015, s * 0.036, Math.PI * 1.15, Math.PI * 1.85);
          g.stroke();
          return;
        }
        if (isWinkSide && wink > 0.35) {
          g.strokeStyle = "#16203a";
          g.lineWidth = Math.max(1.8, s * 0.022);
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(ex - s * 0.038, ey + s * 0.01);
          g.quadraticCurveTo(ex, ey - s * 0.036, ex + s * 0.04, ey + s * 0.012);
          g.stroke();
          return;
        }
        if (mood === "startled") {
          g.fillStyle = "#16203a";
          g.beginPath(); g.arc(ex, ey, s * 0.048, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#ffffff";
          g.beginPath(); g.arc(ex - s * 0.014, ey - s * 0.016, s * 0.018, 0, Math.PI * 2); g.fill();
          return;
        }
        g.fillStyle = "#16203a";
        g.beginPath(); g.ellipse(ex, ey, s * 0.033, s * 0.045, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#ffffff";
        g.beginPath(); g.arc(ex - s * 0.011, ey - s * 0.016, s * 0.013, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(ex + s * 0.012, ey + s * 0.016, s * 0.006, 0, Math.PI * 2); g.fill();
      };
      drawBeanEye(fx - eyeSp, fy, false);
      drawBeanEye(fx + eyeSp, fy, true);

      g.strokeStyle = "#5b4c68";
      g.lineWidth = Math.max(1.2, s * 0.013);
      g.lineCap = "round";
      if (mood === "startled") {
        g.beginPath(); g.ellipse(fx, fy + s * 0.068, s * 0.022, s * 0.026, 0, 0, Math.PI * 2); g.stroke();
      } else {
        g.beginPath();
        g.moveTo(fx - s * 0.024, fy + s * 0.056);
        g.quadraticCurveTo(fx - s * 0.012, fy + s * 0.072, fx, fy + s * 0.06);
        g.quadraticCurveTo(fx + s * 0.012, fy + s * 0.072, fx + s * 0.024, fy + s * 0.056);
        g.stroke();
      }

      if (mood === "startled") {
        g.strokeStyle = "rgba(255,246,196,0.9)";
        g.lineWidth = Math.max(1.2, s * 0.012);
        for (const side of [-1, 1]) {
          const sxp = side * s * 0.24, syp = -s * 0.45;
          g.beginPath();
          g.moveTo(sxp, syp); g.lineTo(sxp + side * s * 0.05, syp - s * 0.08);
          g.moveTo(sxp + side * s * 0.06, syp + s * 0.02); g.lineTo(sxp + side * s * 0.12, syp - s * 0.03);
          g.stroke();
        }
      }

      // 6) 小短手（偷看时只画两只小爪搭在障碍物边；平时左手挥手/捂脸，右手提迷你灯笼）
      if (isPeek) {
        g.fillStyle = "rgba(235,246,255,0.88)";
        for (const side of [-1, 1]) {
          g.beginPath();
          g.ellipse(fx + side * s * 0.14, fy + s * 0.12, s * 0.048, s * 0.032, side * 0.2, 0, Math.PI * 2);
          g.fill();
        }
      } else {
        g.fillStyle = "rgba(226,242,255,0.84)";
        g.save();
        if (mood === "shy") {
          g.translate(-s * 0.22, -s * 0.05);
          g.rotate(-0.62);
        } else if (mood === "startled") {
          g.translate(-s * 0.34, -s * 0.06);
          g.rotate(-0.9);
        } else {
          g.translate(-s * 0.31, s * 0.03);
          g.rotate(0.45 + Math.sin(t * 3.5) * 0.16);
        }
        g.beginPath(); g.ellipse(0, 0, s * 0.078, s * 0.046, 0, 0, Math.PI * 2); g.fill();
        g.restore();
      }

      if (hasLantern && !isPeek) {
        const handX = s * 0.28;
        const handY = s * (0.04 - lanternLift * 0.22);
        g.save();
        g.translate(handX, handY);
        g.rotate(-0.35 - lanternLift * 0.45);
        g.fillStyle = "rgba(235,245,255,0.86)";
        g.beginPath(); g.ellipse(0, 0, s * 0.078, s * 0.046, 0, 0, Math.PI * 2); g.fill();
        g.restore();

        // 迷你竹挑杆与「留意红」小灯笼
        const tipLx = handX + s * (0.14 + lanternLift * 0.03);
        const tipLy = handY - s * (0.08 + lanternLift * 0.11);
        g.strokeStyle = "#4d3222";
        g.lineWidth = Math.max(1.5, s * 0.016);
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(handX - s * 0.02, handY + s * 0.02);
        g.quadraticCurveTo(handX + s * 0.08, handY - s * 0.08, tipLx, tipLy);
        g.stroke();

        const msp = this.miniLanternSprite;
        const mScale = (s * 0.25) / (msp.ry * 2);
        const cordL = s * 0.05;
        const mlx = tipLx + Math.sin(lanternAng) * cordL;
        const mly = tipLy + Math.cos(lanternAng) * cordL + msp.ry * mScale;

        g.strokeStyle = "#3a2216";
        g.lineWidth = Math.max(1, s * 0.01);
        g.beginPath(); g.moveTo(tipLx, tipLy); g.lineTo(mlx, mly - msp.ry * mScale); g.stroke();

        g.save();
        g.globalCompositeOperation = "lighter";
        const lanStr = 0.52 + lanternLift * 0.48;
        U.glow(g, mlx, mly, s * (0.34 + lanternLift * 0.22), riskCol, 0.72 * lanStr);
        g.restore();

        g.save();
        g.translate(mlx, mly);
        g.rotate(lanternAng * 0.85);
        g.scale(mScale, mScale);
        g.drawImage(msp.canvas, -msp.cx, -msp.cy, msp.w, msp.h);
        g.save();
        g.globalCompositeOperation = "lighter";
        U.glow(g, 0, msp.ry * 0.1, msp.ry * 0.65, "#ffd0c4", 0.6 * lanStr, 0.18);
        g.restore();
        const tSwing = Math.sin(t * 4.2 + lanternAng) * 3;
        g.strokeStyle = "#ff4e42";
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(0, msp.ry + msp.capH * 0.6);
        g.quadraticCurveTo(tSwing * 0.5, msp.ry + msp.capH * 0.6 + 10, tSwing, msp.ry + msp.capH * 0.6 + 20);
        g.stroke();
        g.restore();
      }
      g.restore();
    },

    /** 彩蛋：每约 45 秒从老树或石桥后面探出半个脑袋偷看的小幽灵 */
    drawPeekGhost(g, pk, p, dz, lx, t) {
      const lm = pk.lm;
      const u = pk.life / pk.dur;
      const peekAmt = u < 0.28
        ? U.easeOut(u / 0.28)
        : u < 0.72
          ? 1
          : 1 - U.easeInOut((u - 0.72) / 0.28);
      if (peekAmt <= 0.02) return;

      const s = U.clamp(0.76 * p.s * lm.scale, 30, 64);
      const isBridge = lm.kind === "bridge";
      // 树干位于精灵中下部：对齐树干边缘探出半个头；石桥位于栏杆上方探出半个头
      const offX = isBridge
        ? pk.side * 0.72 * p.s * lm.scale
        : pk.side * (0.04 + 0.18 * peekAmt) * p.s * lm.scale;
      const gx = p.x + offX;
      const gy = isBridge
        ? p.y - (0.42 + 0.46 * peekAmt) * p.s * lm.scale
        : p.y - 0.54 * p.s * lm.scale;
      const blink = u > 0.44 && u < 0.56 ? 1 : 0;
      const tilt = isBridge ? pk.side * 0.08 * peekAmt : pk.side * 0.26 * peekAmt;
      const fog = U.clamp(dz / FAR, 0, 1);

      this.drawGhost(g, {
        x: gx,
        y: gy,
        h: s,
        t,
        tilt,
        lookX: -pk.side * 0.35,
        lookY: 0.1,
        mood: "curious",
        blink,
        wink: 0,
        blush: 0.6,
        hasLantern: false,
        isPeek: true,
        alpha: (1 - fog * 0.65) * 0.92,
      });
    },

    drawCarrier(g, c, p, t, S) {
      const col = LP.TYPES[c.idea.type].color;
      const fade = c.fade ?? 1;
      const mob = S.W < 760;

      const margin = Math.min(mob ? 64 : 105, S.H * .165);
      const minY = Math.max(margin, S.safe.t + margin * .48);
      // 退场时不再死框在屏幕内，允许自然飞向树梢或竹林
      const sx = c.leaving ? p.x : U.clamp(p.x, S.safe.l + margin, S.safe.r - margin);
      const sy = c.leaving ? p.y : U.clamp(p.y, minY, Math.max(minY, S.safe.b - margin * .7));

      if (c.isGhost) {
        const ghostH = mob
          ? U.clamp(.74 * p.s, 56, 124)
          : U.clamp(.41 * p.s, 64, 164);
        c.x = sx; c.y = sy;
        c.r = Math.max(66, ghostH * 0.48);

        // 噗地探出时的白色小云团粒子
        if (c.life < 0.85) {
          const ep = c.life / 0.85;
          g.save();
          g.globalCompositeOperation = "lighter";
          for (const pf of c.poofs) {
            const dist = ep * ghostH * 0.55 * pf.sp;
            const px = sx + Math.cos(pf.ang) * dist;
            const py = sy + Math.sin(pf.ang) * dist * 0.7;
            U.glow(g, px, py, pf.sz * (1 - ep * 0.4), "#dceeff", (1 - ep) * 0.55);
          }
          g.restore();
        }

        const gp = this.project(c.wx, 0, c.wz, S);
        const onWater = c.wx < pathX(c.wz) - 1.15;
        this.drawGhost(g, {
          x: sx,
          y: sy,
          h: ghostH,
          t,
          tilt: c.tilt,
          lookX: c.leaving ? (c.exitSide || 1) * 0.4 : 0,
          lookY: c.mood === "shy" ? 0.25 : 0,
          mood: c.mood,
          blink: 0,
          wink: c.wink,
          blush: c.blush,
          lanternLift: c.lanternLift,
          lanternAng: c.lanternAng,
          hasLantern: true,
          isPeek: false,
          alpha: fade,
          groundP: gp && gp.y > this.hy && gp.y < S.H ? gp : null,
          waterRefl: onWater,
        });

        if (c.revealed && !c.leaving) {
          const pulse = (t * 1.4) % 1;
          g.save();
          g.globalCompositeOperation = "lighter";
          g.strokeStyle = U.rgba(col, (1 - pulse) * 0.44 * fade);
          g.lineWidth = 1.5;
          g.beginPath(); g.arc(sx + ghostH * 0.34, sy - ghostH * 0.08, ghostH * (0.28 + pulse * 0.42), 0, Math.PI * 2); g.stroke();
          g.restore();
        }
        return;
      }

      const unit = mob
        ? U.clamp(.45 * p.s, 26, 74)
        : U.clamp(.285 * p.s, 32, 114);

      c.x = sx; c.y = sy;
      c.r = Math.max(66, unit * 1.15);
      c.trail.push([sx, sy + unit * 0.35]);
      if (c.trail.length > 28) c.trail.shift();

      const flick = 0.86 + 0.14 * Math.sin(t * 3.1);

      g.save();

      // 1. 流动光带尾迹
      g.save();
      g.globalCompositeOperation = "lighter";
      for (let i = 1; i < c.trail.length; i++) {
        const a = i / c.trail.length;
        const [x0, y0] = c.trail[i - 1], [x1, y1] = c.trail[i];
        g.strokeStyle = U.rgba(col, a * 0.42 * fade);
        g.lineWidth = a * 4.8;
        g.lineCap = "round";
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        if (i % 3 === 0) {
          const driftY = (1 - a) * 14 + Math.sin(t * 3 + i) * 3;
          U.glow(g, x1, y1 + driftY, a * 6.5 + 2, col, a * 0.44 * fade);
        }
      }
      g.restore();

      const bugs = c.pair
        ? [
            { x: sx + Math.cos(t * 2.3) * unit * 0.68, y: sy + Math.sin(t * 2.3) * unit * 0.34, sc: 0.85, tilt: Math.cos(t * 2.3) * 0.18, ph: 0 },
            { x: sx - Math.cos(t * 2.3) * unit * 0.68, y: sy - Math.sin(t * 2.3) * unit * 0.34, sc: 0.85, tilt: -Math.cos(t * 2.3) * 0.18, ph: 2.1 },
          ]
        : [{ x: sx, y: sy, sc: 1.0, tilt: Math.sin(t * 2.1) * 0.08, ph: 0 }];

      for (const b of bugs) {
        const u = unit * b.sc;
        const fx = b.x, fy = b.y;
        const wingBeat = Math.sin(t * 34 + b.ph);

        // 底层大范围光晕（适度控制核心亮度，保证翅脉和身躯轮廓清晰不过曝）
        g.save();
        g.globalCompositeOperation = "lighter";
        U.glow(g, fx, fy + u * 0.25, u * 1.95, col, 0.44 * flick * fade);
        g.restore();

        g.save();
        g.translate(fx, fy);
        g.rotate(b.tilt);
        g.globalAlpha = fade;

        for (const side of [-1, 1]) {
          g.save();
          g.translate(side * u * 0.08, -u * 0.14);
          g.rotate(side * (0.48 + wingBeat * 0.42));
          const wg = g.createLinearGradient(0, 0, side * u * 1.08, -u * 0.35);
          wg.addColorStop(0, U.rgba(col, 0.48));
          wg.addColorStop(0.55, "rgba(218,242,255,0.28)");
          wg.addColorStop(1, "rgba(255,255,255,0.08)");
          g.fillStyle = wg;
          g.strokeStyle = "rgba(235,248,255,0.66)";
          g.lineWidth = 1.05;
          g.beginPath();
          g.moveTo(0, 0);
          g.bezierCurveTo(side * u * 0.45, -u * 0.48, side * u * 1.06, -u * 0.38, side * u * 1.1, -u * 0.06);
          g.bezierCurveTo(side * u * 0.92, u * 0.18, side * u * 0.36, u * 0.14, 0, u * 0.04);
          g.closePath();
          g.fill(); g.stroke();

          g.strokeStyle = "rgba(255,255,255,0.48)";
          g.lineWidth = 0.85;
          g.beginPath();
          g.moveTo(0, 0); g.quadraticCurveTo(side * u * 0.5, -u * 0.24, side * u * 0.98, -u * 0.1);
          g.moveTo(side * u * 0.35, -u * 0.11); g.lineTo(side * u * 0.72, -u * 0.28);
          g.moveTo(side * u * 0.42, -u * 0.02); g.lineTo(side * u * 0.78, u * 0.06);
          g.stroke();
          g.restore();

          // 外前鞘翅（纤窄优雅斜张，透出下方的双脉膜翅与发光腹节）
          g.save();
          g.translate(side * u * 0.06, -u * 0.2);
          g.rotate(side * (0.48 + wingBeat * 0.08));
          const eg = g.createLinearGradient(0, 0, side * u * 0.48, u * 0.18);
          eg.addColorStop(0, "#182434");
          eg.addColorStop(0.55, "#2f4860");
          eg.addColorStop(1, col);
          g.fillStyle = eg;
          g.strokeStyle = "rgba(180,214,250,0.62)";
          g.lineWidth = 0.95;
          g.beginPath();
          g.moveTo(0, 0);
          g.bezierCurveTo(side * u * 0.28, -u * 0.14, side * u * 0.56, -u * 0.04, side * u * 0.52, u * 0.16);
          g.bezierCurveTo(side * u * 0.34, u * 0.14, side * u * 0.12, u * 0.08, 0, 0);
          g.fill(); g.stroke();
          g.restore();
        }

        // 收拢在腹侧的三对纤细萤火虫足
        g.strokeStyle = "rgba(128,162,204,0.68)";
        g.lineWidth = Math.max(0.9, u * 0.015);
        g.lineCap = "round";
        for (const side of [-1, 1]) {
          for (let li = 0; li < 3; li++) {
            const ly0 = -u * (0.14 - li * 0.11);
            const lx1 = side * u * (0.21 + li * 0.03);
            const ly1 = ly0 + u * (0.14 + li * 0.04);
            g.beginPath();
            g.moveTo(side * u * 0.08, ly0);
            g.quadraticCurveTo(side * u * 0.24, ly0 + u * 0.02, lx1, ly1);
            g.stroke();
          }
        }

        // 修长五节发光腹囊（高饱和类型主色外溢 + 精致炽热内芯）
        for (let seg = 0; seg < 5; seg++) {
          const sy2 = u * (0.02 + seg * 0.13);
          const srX = u * (0.145 - seg * 0.015);
          const srY = u * 0.095;
          if (seg < 2) {
            g.fillStyle = seg === 0 ? "#182230" : U.mix("#263448", col, 0.45);
            g.beginPath(); g.ellipse(0, sy2, srX, srY, 0, 0, Math.PI * 2); g.fill();
            g.strokeStyle = U.rgba(col, 0.46); g.lineWidth = 0.95; g.stroke();
          } else {
            const ag = g.createRadialGradient(0, sy2, 0.5, 0, sy2, srX * 1.35);
            ag.addColorStop(0, "#fffdf6");
            ag.addColorStop(0.35, col);
            ag.addColorStop(1, U.rgba(col, 0.65));
            g.fillStyle = ag;
            g.beginPath(); g.ellipse(0, sy2, srX * 1.08, srY * 1.22, 0, 0, Math.PI * 2); g.fill();
          }
        }

        const tg = g.createRadialGradient(-u * 0.06, -u * 0.26, 1, 0, -u * 0.22, u * 0.24);
        tg.addColorStop(0, "#527090");
        tg.addColorStop(0.65, "#1d2a3a");
        tg.addColorStop(1, "#0d141e");
        g.fillStyle = tg;
        g.beginPath(); g.ellipse(0, -u * 0.21, u * 0.19, u * 0.15, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = U.rgba(col, 0.52); g.lineWidth = 1.05; g.stroke();

        g.fillStyle = "#101824";
        g.beginPath(); g.arc(0, -u * 0.36, u * 0.11, 0, Math.PI * 2); g.fill();
        for (const side of [-1, 1]) {
          g.fillStyle = "#2b425c";
          g.beginPath(); g.arc(side * u * 0.08, -u * 0.38, u * 0.045, 0, Math.PI * 2); g.fill();
          g.fillStyle = "rgba(255,255,255,0.8)";
          g.beginPath(); g.arc(side * u * 0.09, -u * 0.395, u * 0.016, 0, Math.PI * 2); g.fill();

          g.strokeStyle = "rgba(180,212,248,0.78)";
          g.lineWidth = 1.25;
          g.beginPath();
          g.moveTo(side * u * 0.04, -u * 0.44);
          g.quadraticCurveTo(side * u * 0.18, -u * 0.66, side * u * 0.32, -u * 0.72);
          g.stroke();
          g.fillStyle = col;
          g.beginPath(); g.arc(side * u * 0.32, -u * 0.72, 2.2, 0, Math.PI * 2); g.fill();
        }
        g.restore();

        g.save();
        g.globalCompositeOperation = "lighter";
        U.glow(g, fx, fy + u * 0.42, u * 0.62, "#fff8e8", 0.52 * flick * fade, 0.18);
        g.restore();
      }

      g.save();
      g.globalCompositeOperation = "lighter";
      if (c.idea.type === "good") {
        for (let i = 0; i < 6; i++) {
          const a = t * 1.8 + (i / 6) * Math.PI * 2;
          const rOrb = unit * (1.02 + 0.12 * Math.sin(t * 3 + i));
          U.glow(g, sx + Math.cos(a) * rOrb, sy + Math.sin(a) * rOrb * 0.72, 6.5, "#ffe99e", 0.72 * fade);
        }
      } else if (c.idea.type === "chance") {
        for (let i = 0; i < 4; i++) {
          const a = -t * 2.2 + i * Math.PI * 0.5;
          const rx2 = sx + Math.cos(a) * unit * 0.96;
          const ry2 = sy + Math.sin(a) * unit * 0.54;
          U.glow(g, rx2, ry2, 5.5, "#8ff0ff", 0.7 * fade);
        }
      }
      g.restore();
      g.restore();
    },

    dispose() {
      clearTimeout(this._resizeTimer);
      this.sky = this.fgL = this.fgR = null;
      this.objs = this.landmarks = this.peek = this.hand = null;
      this.wishes = [];
    },
  });
})();
