/* 湖边夜钓 · 栈道透视、手动垂钓与独立的点子投递。
 * 视觉架构（纯 Canvas 2D 烘焙 + 逐像素光照）：
 *   1. 天空与星野：ImageData 逐像素大气散射 + 淡淡银河辉带 + 离月亮越近越稀的星群 + 左上角柔和暗角雾气 + 银边薄云；
 *   2. 满月：Lommel-Seeliger 平面感满月光度曲线 + 月海斑纹与微环形山高光 + 多层冷银月晕；
 *   3. 对岸层叠远山：两重 ImageData 逐像素法线着色雪山（受月光侧逆光亮边 + 高海拔残雪）+ 山谷薄雾；
 *   4. 对岸与中景：松林剪影 + 小木屋（暖窗与水柱倒影）+ 远岸芦苇荡 + 停泊小木船（带摇曳倒影）+ 几盏渔火；
 *   5. 透视湖面：天空渐变倒影 + 柔化水波倒影条带 + 更宽更亮的碎银月光路 + 全湖面月光波峰高光 + 流动薄雾 + 压扁涟漪；
 *   6. 近景木栈道与道具：高低错落风化木板 + 强化木纹/裂纹 + 锈迹铁钉 + 马灯暖光潮湿反光 + 钓具组 + 摇曳前景芦苇香蒲；
 *   7. 俏皮彩蛋角色（栈道上的猫）：毛色分层、月光轮廓光、马灯暖侧光与眼眸反光、卷尾巴，随钓鱼流程演绎
 *      「平时盯漂/打哈欠/舔爪 → 咬钩坐直扭屁股准备扑 → 提鱼两眼放光伸前爪“给我” → 放鱼失望趴下」的反差喜剧；
 *   8. 物理碳素鱼竿与大鱼载体（桌面 ~152px）：软木握把、纺车渔轮、导环弯折竿身，平滑水下退场且多载体互不重叠。
 */
(function () {
  "use strict";
  const LP = window.LP, U = LP.u;

  const TILE = 256;
  const clamp255 = v => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
  const lerp = U.lerp, clamp = U.clamp, smooth = U.smooth;

  // 预生成可平铺 2D 周期 fbm 噪声表
  function makePeriodicNoise(seed, baseFreq) {
    const r = U.rng(seed);
    const sz = TILE, grid = new Float32Array(sz * sz);
    const octs = [
      { freq: baseFreq, amp: 0.50 },
      { freq: baseFreq * 2, amp: 0.27 },
      { freq: baseFreq * 4, amp: 0.14 },
      { freq: baseFreq * 8, amp: 0.09 },
    ];
    const tables = octs.map(o => {
      const n = o.freq, arr = new Float32Array(n * n);
      for (let i = 0; i < arr.length; i++) arr[i] = r();
      return { n, amp: o.amp, arr };
    });
    for (let y = 0; y < sz; y++) {
      const ny = y / sz;
      for (let x = 0; x < sz; x++) {
        const nx = x / sz;
        let val = 0;
        for (let k = 0; k < tables.length; k++) {
          const { n, amp, arr } = tables[k];
          const fx = nx * n, fy = ny * n;
          const x0 = Math.floor(fx) % n, y0 = Math.floor(fy) % n;
          const x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
          const tx = smooth(fx - Math.floor(fx)), ty = smooth(fy - Math.floor(fy));
          const v00 = arr[y0 * n + x0], v10 = arr[y0 * n + x1];
          const v01 = arr[y1 * n + x0], v11 = arr[y1 * n + x1];
          val += lerp(lerp(v00, v10, tx), lerp(v01, v11, tx), ty) * amp;
        }
        grid[y * sz + x] = val;
      }
    }
    return grid;
  }

  let NOISE_A = null, WOOD_CANVAS = null, WOOD_CANVAS_B = null, SCALE_PAT = null, WISP_SPRITE = null;
  let GLINT_SILVER = null, GLINT_WARM = null, GLINT_SPARK = null, WAVE_CREST = null, FUR_PAT = null;
  function ensureSharedAssets() {
    if (!NOISE_A) NOISE_A = makePeriodicNoise(107, 4);

    if (!WOOD_CANVAS) {
      // 逐像素生成两套 256×128 风化木板纹理贴图（强对比木纹、裂纹、木节疤与水渍深浅）
      const makeWoodTile = (seed, toneR, toneG, toneB, kx0, ky0) => {
        const w = 256, h = 128;
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const g = c.getContext("2d");
        const img = g.createImageData(w, h), d = img.data;
        const base = makePeriodicNoise(seed, 5);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const n0 = base[((y * 2) & 255) * TILE + (x & 255)];
            const n1 = base[((y * 6) & 255) * TILE + (x & 255)];
            const n2 = base[((y * 11) & 255) * TILE + ((x * 2) & 255)];
            const warp = n0 * 18;
            const ring = Math.sin((y + warp) * 0.38) * 0.5 + 0.5;
            const fiber = Math.sin((y * 2.8 + n1 * 10) * 0.72) * 0.5 + 0.5;
            const split = Math.pow(clamp(1 - Math.abs(Math.sin((y * 0.42 + n2 * 2.5) * 0.55)) * 8.5, 0, 1), 2) * 0.34;
            const kdx = (x - kx0) / 19, kdy = (y - ky0) / 9;
            const knot = Math.exp(-(kdx * kdx + kdy * kdy));
            const knotRing = Math.sin(Math.hypot(kdx * 2.2, kdy * 2.2) * 5) * 0.5 + 0.5;
            const shade = clamp(0.48 + ring * 0.32 + fiber * 0.20 + knotRing * knot * 0.12 - knot * 0.36 - split, 0.20, 1.18);
            const idx = (y * w + x) * 4;
            d[idx] = clamp255(toneR * shade);
            d[idx + 1] = clamp255(toneG * shade);
            d[idx + 2] = clamp255(toneB * shade);
            d[idx + 3] = 255;
          }
        }
        g.putImageData(img, 0, 0);
        return c;
      };
      WOOD_CANVAS = makeWoodTile(521, 44, 52, 74, 168, 62);
      WOOD_CANVAS_B = makeWoodTile(739, 39, 48, 68, 78, 44);
    }

    if (!SCALE_PAT) {
      const c = document.createElement("canvas");
      c.width = c.height = 44;
      const sg = c.getContext("2d");
      sg.clearRect(0, 0, 44, 44);
      for (let row = -1; row <= 4; row++) {
        const y = row * 9, off = (row & 1) * 6.5;
        for (let col = -1; col <= 4; col++) {
          const x = col * 13 + off;
          sg.strokeStyle = "rgba(242, 250, 255, 0.28)";
          sg.lineWidth = 1.05;
          sg.beginPath(); sg.arc(x, y, 6.6, -0.88, 0.88); sg.stroke();
          sg.strokeStyle = "rgba(10, 20, 42, 0.34)";
          sg.lineWidth = 0.9;
          sg.beginPath(); sg.arc(x - 1.1, y, 6.4, -0.82, 0.82); sg.stroke();
        }
      }
      SCALE_PAT = c;
    }

    if (!FUR_PAT) {
      // 猫咪毛发质感平铺纹理：细密层叠的短毛笔触，打破矢量色块的平滑感
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const fg = c.getContext("2d");
      const r = U.rng(331);
      fg.lineCap = "round";
      for (let i = 0; i < 190; i++) {
        const x = r() * 64, y = r() * 64;
        const len = 3.5 + r() * 5.5;
        const ang = -Math.PI * 0.5 + (r() - 0.5) * 0.55;
        const light = r() > 0.45;
        fg.strokeStyle = light ? `rgba(255, 245, 228, ${0.06 + r() * 0.11})` : `rgba(38, 24, 18, ${0.06 + r() * 0.12})`;
        fg.lineWidth = 0.8 + r() * 0.7;
        fg.beginPath();
        fg.moveTo(x, y);
        fg.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        fg.stroke();
      }
      FUR_PAT = c;
    }

    if (!WISP_SPRITE) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const wg = c.getContext("2d");
      const gr = wg.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "rgba(255,255,255,0.85)");
      gr.addColorStop(0.32, "rgba(255,255,255,0.42)");
      gr.addColorStop(0.7, "rgba(255,255,255,0.10)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      wg.fillStyle = gr;
      wg.fillRect(0, 0, 64, 64);
      WISP_SPRITE = c;
    }

    // 预烘焙月光碎银烁点、星芒高光与全湖面波峰反光贴图
    if (!GLINT_SILVER) {
      const makeGlint = (rgbCore, rgbEdge) => {
        const c = document.createElement("canvas");
        c.width = 48; c.height = 16;
        const gg = c.getContext("2d");
        gg.save();
        gg.translate(24, 8);
        gg.scale(1, 0.33);
        const gr = gg.createRadialGradient(0, 0, 0, 0, 0, 24);
        gr.addColorStop(0, `rgba(${rgbCore}, 1)`);
        gr.addColorStop(0.35, `rgba(${rgbEdge}, 0.76)`);
        gr.addColorStop(0.72, `rgba(${rgbEdge}, 0.18)`);
        gr.addColorStop(1, `rgba(${rgbEdge}, 0)`);
        gg.fillStyle = gr;
        gg.beginPath(); gg.arc(0, 0, 24, 0, Math.PI * 2); gg.fill();
        gg.restore();
        return c;
      };
      GLINT_SILVER = makeGlint("246,251,255", "195,222,255");
      GLINT_WARM = makeGlint("255,252,238", "235,232,216");

      // 碎银尖峰星芒贴图
      const sc = document.createElement("canvas");
      sc.width = 48; sc.height = 24;
      const sg = sc.getContext("2d");
      sg.save();
      sg.translate(24, 12);
      sg.scale(1, 0.26);
      const sgr = sg.createRadialGradient(0, 0, 0, 0, 0, 24);
      sgr.addColorStop(0, "rgba(255,255,255,1)");
      sgr.addColorStop(0.3, "rgba(225,240,255,0.85)");
      sgr.addColorStop(0.75, "rgba(180,210,255,0.16)");
      sgr.addColorStop(1, "rgba(180,210,255,0)");
      sg.fillStyle = sgr;
      sg.beginPath(); sg.arc(0, 0, 24, 0, Math.PI * 2); sg.fill();
      sg.restore();
      sg.save();
      sg.translate(24, 12);
      sg.scale(0.18, 1);
      const vgr = sg.createRadialGradient(0, 0, 0, 0, 0, 12);
      vgr.addColorStop(0, "rgba(255,255,255,0.92)");
      vgr.addColorStop(0.45, "rgba(220,238,255,0.35)");
      vgr.addColorStop(1, "rgba(220,238,255,0)");
      sg.fillStyle = vgr;
      sg.beginPath(); sg.arc(0, 0, 12, 0, Math.PI * 2); sg.fill();
      sg.restore();
      GLINT_SPARK = sc;

      // 全湖面月光波峰高光（清晰柔和的冷银波脊）
      const wc = document.createElement("canvas");
      wc.width = 96; wc.height = 14;
      const wcg = wc.getContext("2d");
      wcg.save();
      wcg.translate(48, 7);
      wcg.scale(1, 0.16);
      const wgr = wcg.createRadialGradient(0, 0, 0, 0, 0, 48);
      wgr.addColorStop(0, "rgba(220,236,255,0.92)");
      wgr.addColorStop(0.45, "rgba(155,190,248,0.48)");
      wgr.addColorStop(0.82, "rgba(95,135,205,0.12)");
      wgr.addColorStop(1, "rgba(95,135,205,0)");
      wcg.fillStyle = wgr;
      wcg.beginPath(); wcg.arc(0, 0, 48, 0, Math.PI * 2); wcg.fill();
      wcg.restore();
      WAVE_CREST = wc;
    }
  }

  function sampleTile(arr, x, y) {
    const tx = ((x % TILE) + TILE) % TILE;
    const ty = ((y % TILE) + TILE) % TILE;
    const x0 = tx | 0, y0 = ty | 0;
    const x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
    const fx = tx - x0, fy = ty - y0;
    const a = arr[y0 * TILE + x0], b = arr[y0 * TILE + x1];
    const c = arr[y1 * TILE + x0], d = arr[y1 * TILE + x1];
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
  }

  // 生成发光满月精灵
  function bakeMoonSprite(mr, dpr) {
    const pad = Math.ceil(mr * 0.45), size = Math.ceil((mr + pad) * 2);
    const [cv, g] = U.layer(size, size, dpr);
    const pw = cv.width, ph = cv.height;
    const img = g.createImageData(pw, ph), data = img.data;
    const cx = pw * 0.5, cy = ph * 0.5, rad = mr * dpr;

    for (let py = 0; py < ph; py++) {
      const dy = (py - cy) / rad;
      for (let px = 0; px < pw; px++) {
        const dx = (px - cx) / rad;
        const r2 = dx * dx + dy * dy;
        const idx = (py * pw + px) * 4;
        if (r2 > 1.35) { data[idx + 3] = 0; continue; }
        const dist = Math.sqrt(r2);
        if (dist > 1.0) {
          const halo = Math.exp(-(dist - 1.0) * 10.5) * 0.55;
          data[idx] = 240; data[idx + 1] = 244; data[idx + 2] = 255;
          data[idx + 3] = clamp255(halo * 255);
          continue;
        }
        const edgeAA = clamp((1.0 - dist) * rad * 1.1, 0, 1);
        const u = (dx * 0.5 + 0.5) * 145 + 32;
        const v = (dy * 0.5 + 0.5) * 145 + 78;
        const nMare = sampleTile(NOISE_A, u, v);
        const nDetail = sampleTile(NOISE_A, u * 3.2 + 40, v * 3.2 + 19);
        const nCrater = sampleTile(NOISE_A, u * 7.2 + 95, v * 7.2 + 52);

        const mareMask = clamp(
          smooth(clamp((nMare - 0.44) * 3.2, 0, 1)) * 0.55 +
          Math.exp(-((dx + 0.28) ** 2 + (dy + 0.14) ** 2) * 5.8) * 0.34 +
          Math.exp(-((dx - 0.24) ** 2 + (dy + 0.22) ** 2) * 7.5) * 0.36 +
          Math.exp(-((dx - 0.32) ** 2 + (dy - 0.06) ** 2) * 9.0) * 0.25 +
          Math.exp(-((dx + 0.05) ** 2 + (dy - 0.32) ** 2) * 10.0) * 0.22,
          0, 0.92
        );
        const limb = 1.0 - Math.pow(dist, 6) * 0.05;
        const rayGlow = Math.exp(-((dx - 0.08) ** 2 + (dy - 0.52) ** 2) * 16) * 0.08;
        const bright = clamp((1.0 - mareMask * 0.21 + (nDetail - 0.5) * 0.06 + (nCrater - 0.5) * 0.04 + rayGlow) * limb, 0.76, 1.03);

        data[idx] = clamp255(bright * 255);
        data[idx + 1] = clamp255(bright * 250);
        data[idx + 2] = clamp255(lerp(228, 240, bright - 0.76) * bright);
        data[idx + 3] = clamp255(edgeAA * 255);
      }
    }
    g.putImageData(img, 0, 0);
    return { canvas: cv, size, offset: size * 0.5 };
  }

  // 生成 6 种分层松树精灵
  function bakePineSprites(dpr) {
    const sprites = [];
    for (let v = 0; v < 6; v++) {
      const r = U.rng(900 + v * 73);
      const w = 64, h = 112;
      const [cv, g] = U.layer(w, h, dpr);
      const cx = w * 0.5;
      g.strokeStyle = "#070d1d";
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(cx + (r() - 0.5) * 2, h); g.lineTo(cx, h * 0.12); g.stroke();

      const tiers = 9 + Math.floor(r() * 4);
      for (let i = 0; i < tiers; i++) {
        const u = i / (tiers - 1);
        const ty = lerp(h * 0.08, h * 0.94, Math.pow(u, 0.92));
        const span = (4 + u * 23) * (0.85 + r() * 0.35);
        const droop = 4 + u * 8;
        g.fillStyle = i < 3 ? "#0c1830" : "#070f21";
        g.beginPath();
        g.moveTo(cx, ty - 5);
        const segs = 5;
        for (let s = 1; s <= segs; s++) {
          const st = s / segs;
          g.lineTo(cx + span * st + (r() - 0.5) * 3, ty + droop * st + (r() - 0.5) * 2);
        }
        g.lineTo(cx + span * 0.3, ty + droop + 3);
        g.lineTo(cx, ty + droop * 0.65);
        g.lineTo(cx - span * 0.3, ty + droop + 3);
        for (let s = segs; s >= 1; s--) {
          const st = s / segs;
          g.lineTo(cx - span * st + (r() - 0.5) * 3, ty + droop * st + (r() - 0.5) * 2);
        }
        g.closePath();
        g.fill();

        if (r() < 0.7) {
          g.strokeStyle = "rgba(122, 160, 222, 0.22)";
          g.lineWidth = 1.0;
          g.beginPath(); g.moveTo(cx + 1, ty - 4); g.lineTo(cx + span * 0.82, ty + droop * 0.78); g.stroke();
        }
      }
      sprites.push(cv);
    }
    return sprites;
  }

  // 生成码头前端四件道具高精精灵
  function bakePropsSprites(dpr) {
    // 1. 煤油马灯本体（增强顶部烟囱帽内暖反光与月光顶边）
    const [lan, lg] = U.layer(96, 128, dpr);
    const lx = 48, ly = 112;
    const lsh = lg.createRadialGradient(lx, ly + 2, 2, lx, ly + 2, 28);
    lsh.addColorStop(0, "rgba(4, 6, 12, 0.78)");
    lsh.addColorStop(1, "rgba(4, 6, 12, 0)");
    lg.fillStyle = lsh;
    lg.beginPath(); lg.ellipse(lx, ly + 2, 28, 7, 0, 0, Math.PI * 2); lg.fill();

    lg.strokeStyle = "#624d3e";
    lg.lineWidth = 2.2;
    lg.beginPath(); lg.arc(lx, ly - 58, 25, Math.PI * 1.06, Math.PI * 1.94); lg.stroke();
    lg.strokeStyle = "rgba(220, 232, 255, 0.38)";
    lg.lineWidth = 0.9;
    lg.beginPath(); lg.arc(lx, ly - 58, 25, Math.PI * 1.18, Math.PI * 1.55); lg.stroke();

    [-1, 1].forEach(dir => {
      lg.strokeStyle = dir > 0 ? "#4e3624" : "#251f26";
      lg.lineWidth = 3.2;
      lg.beginPath();
      lg.moveTo(lx + dir * 16, ly - 15);
      lg.bezierCurveTo(lx + dir * 24, ly - 24, lx + dir * 23, ly - 58, lx + dir * 11, ly - 64);
      lg.stroke();
      lg.strokeStyle = dir > 0 ? "rgba(255, 198, 125, 0.45)" : "rgba(170, 200, 255, 0.25)";
      lg.lineWidth = 1;
      lg.stroke();
    });

    const baseGrad = lg.createLinearGradient(lx - 20, ly - 20, lx + 20, ly);
    baseGrad.addColorStop(0, "#241d26");
    baseGrad.addColorStop(0.38, "#6f4a2d");
    baseGrad.addColorStop(0.75, "#a47144");
    baseGrad.addColorStop(1, "#3d281a");
    lg.fillStyle = baseGrad;
    lg.beginPath(); lg.ellipse(lx, ly - 8, 19, 10, 0, 0, Math.PI * 2); lg.fill();
    lg.fillRect(lx - 18, ly - 16, 36, 8);
    lg.beginPath(); lg.ellipse(lx, ly - 16, 16.5, 6.2, 0, 0, Math.PI * 2); lg.fill();
    lg.strokeStyle = "rgba(255, 210, 145, 0.45)";
    lg.lineWidth = 1.1;
    lg.beginPath(); lg.ellipse(lx, ly - 16, 16.5, 6.2, 0, Math.PI * 0.9, Math.PI * 1.9); lg.stroke();
    lg.fillStyle = "#8d643d";
    lg.beginPath(); lg.ellipse(lx + 11, ly - 17, 3.2, 2, 0, 0, Math.PI * 2); lg.fill();

    const glassGrad = lg.createRadialGradient(lx, ly - 38, 2, lx, ly - 38, 22);
    glassGrad.addColorStop(0, "rgba(255, 194, 104, 0.36)");
    glassGrad.addColorStop(0.7, "rgba(255, 150, 70, 0.18)");
    glassGrad.addColorStop(1, "rgba(180, 210, 255, 0.14)");
    lg.fillStyle = glassGrad;
    lg.beginPath();
    lg.moveTo(lx - 11, ly - 18);
    lg.bezierCurveTo(lx - 17, ly - 28, lx - 16, ly - 48, lx - 10, ly - 58);
    lg.lineTo(lx + 10, ly - 58);
    lg.bezierCurveTo(lx + 16, ly - 48, lx + 17, ly - 28, lx + 11, ly - 18);
    lg.closePath();
    lg.fill();
    lg.strokeStyle = "rgba(220, 234, 255, 0.34)";
    lg.lineWidth = 1.1;
    lg.stroke();
    lg.strokeStyle = "rgba(56, 42, 34, 0.72)";
    lg.lineWidth = 1.1;
    lg.beginPath(); lg.ellipse(lx, ly - 38, 15.5, 3.6, 0, 0, Math.PI); lg.stroke();
    lg.strokeStyle = "rgba(220, 236, 255, 0.48)";
    lg.lineWidth = 1.5;
    lg.beginPath(); lg.moveTo(lx - 11, ly - 24); lg.quadraticCurveTo(lx - 14, ly - 38, lx - 9, ly - 52); lg.stroke();
    lg.fillStyle = "#3a2b20";
    lg.fillRect(lx - 5, ly - 22, 10, 5);

    const capGrad = lg.createLinearGradient(lx - 15, ly - 76, lx + 15, ly - 58);
    capGrad.addColorStop(0, "#323446");
    capGrad.addColorStop(0.5, "#875936");
    capGrad.addColorStop(1, "#4c3528");
    lg.fillStyle = capGrad;
    lg.beginPath();
    lg.moveTo(lx - 14, ly - 58); lg.lineTo(lx + 14, ly - 58);
    lg.lineTo(lx + 10, ly - 68); lg.lineTo(lx - 10, ly - 68);
    lg.closePath(); lg.fill();
    // 烟囱帽底缘受火焰烘暖的高光
    lg.strokeStyle = "rgba(255, 198, 118, 0.68)";
    lg.lineWidth = 1.3;
    lg.beginPath(); lg.moveTo(lx - 13, ly - 58); lg.lineTo(lx + 13, ly - 58); lg.stroke();
    lg.fillStyle = capGrad;
    lg.beginPath(); lg.ellipse(lx, ly - 72, 9, 4.5, 0, 0, Math.PI * 2); lg.fill();
    lg.strokeStyle = "rgba(218, 232, 255, 0.52)";
    lg.lineWidth = 1.1;
    lg.beginPath(); lg.ellipse(lx, ly - 72, 9, 4.5, 0, Math.PI, Math.PI * 1.9); lg.stroke();

    // 2. 钓箱
    const [box, bg] = U.layer(144, 104, dpr);
    const bx = 26, by = 36, bw = 92, bh = 50;
    const bsh = bg.createLinearGradient(bx - 18, by + bh, bx + bw + 6, by + bh);
    bsh.addColorStop(0, "rgba(3, 6, 14, 0)");
    bsh.addColorStop(0.32, "rgba(3, 6, 14, 0.78)");
    bsh.addColorStop(1, "rgba(3, 6, 14, 0.45)");
    bg.fillStyle = bsh;
    bg.beginPath(); bg.ellipse(bx + bw * 0.42, by + bh + 3, bw * 0.62, 8.5, 0, 0, Math.PI * 2); bg.fill();

    bg.strokeStyle = "#192133";
    bg.lineWidth = 4; bg.lineCap = "round";
    bg.beginPath();
    bg.moveTo(bx + 28, by - 2); bg.lineTo(bx + 28, by - 12);
    bg.lineTo(bx + 64, by - 12); bg.lineTo(bx + 64, by - 2);
    bg.stroke();
    bg.strokeStyle = "rgba(186, 208, 248, 0.35)";
    bg.lineWidth = 1.2;
    bg.beginPath(); bg.moveTo(bx + 29, by - 12); bg.lineTo(bx + 63, by - 12); bg.stroke();

    const topG = bg.createLinearGradient(bx, by - 12, bx + bw, by + 6);
    topG.addColorStop(0, "#1d293e");
    topG.addColorStop(0.62, "#293a54");
    topG.addColorStop(1, "#5c4a3d");
    bg.fillStyle = topG;
    bg.beginPath();
    bg.moveTo(bx + 8, by - 10); bg.lineTo(bx + bw - 4, by - 10);
    bg.lineTo(bx + bw, by + 4); bg.lineTo(bx, by + 4);
    bg.closePath(); bg.fill();
    bg.strokeStyle = "rgba(8, 12, 22, 0.45)";
    bg.lineWidth = 1.3;
    [0.25, 0.5, 0.75].forEach(u => {
      bg.beginPath(); bg.moveTo(bx + bw * u, by - 8); bg.lineTo(bx + bw * u, by + 1); bg.stroke();
    });

    const frontG = bg.createLinearGradient(bx, by, bx + bw, by + bh);
    frontG.addColorStop(0, "#101725");
    frontG.addColorStop(0.55, "#1e2a3e");
    frontG.addColorStop(0.86, "#443a35");
    frontG.addColorStop(1, "#664b38");
    bg.fillStyle = frontG;
    bg.beginPath();
    bg.roundRect ? bg.roundRect(bx, by + 2, bw, bh, 5) : bg.rect(bx, by + 2, bw, bh);
    bg.fill();
    bg.strokeStyle = "rgba(6, 9, 18, 0.48)";
    bg.lineWidth = 1.4;
    [bx + 12, bx + 46, bx + 80].forEach(rx => {
      bg.beginPath(); bg.moveTo(rx, by + 18); bg.lineTo(rx, by + bh - 4); bg.stroke();
    });
    bg.strokeStyle = "#080c16";
    bg.lineWidth = 1.8;
    bg.beginPath(); bg.moveTo(bx + 1, by + 13); bg.lineTo(bx + bw - 1, by + 13); bg.stroke();
    bg.strokeStyle = "rgba(195, 214, 246, 0.22)";
    bg.lineWidth = 0.9;
    bg.beginPath(); bg.moveTo(bx + 1, by + 14.5); bg.lineTo(bx + bw - 1, by + 14.5); bg.stroke();
    [bx + 20, bx + 64].forEach((cx, idx) => {
      bg.fillStyle = idx === 1 ? "#ce9860" : "#647287";
      bg.fillRect(cx, by + 8, 9, 11);
      bg.fillStyle = idx === 1 ? "#ffe0ac" : "#b8c9e4";
      bg.fillRect(cx + 1, by + 9, 7, 2.5);
    });
    bg.strokeStyle = "rgba(210, 228, 255, 0.36)";
    bg.lineWidth = 1.1;
    bg.beginPath(); bg.moveTo(bx + 8, by - 10); bg.lineTo(bx + bw - 4, by - 10); bg.stroke();
    bg.strokeStyle = "rgba(255, 196, 124, 0.48)";
    bg.lineWidth = 1.4;
    bg.beginPath(); bg.moveTo(bx + bw - 0.5, by + 4); bg.lineTo(bx + bw - 0.5, by + bh - 2); bg.stroke();

    // 3. 保温杯
    const [th, tg] = U.layer(56, 86, dpr);
    const tx = 28, ty = 74;
    const tsh = tg.createRadialGradient(tx + 3, ty + 2, 1, tx + 3, ty + 2, 16);
    tsh.addColorStop(0, "rgba(4, 6, 12, 0.72)");
    tsh.addColorStop(1, "rgba(4, 6, 12, 0)");
    tg.fillStyle = tsh;
    tg.beginPath(); tg.ellipse(tx + 3, ty + 2, 16, 4.5, 0, 0, Math.PI * 2); tg.fill();

    const thG = tg.createLinearGradient(tx - 10, ty - 42, tx + 10, ty - 42);
    thG.addColorStop(0, "#a6754c");
    thG.addColorStop(0.24, "#eab882");
    thG.addColorStop(0.55, "#28394e");
    thG.addColorStop(0.86, "#162132");
    thG.addColorStop(1, "#7490bf");
    tg.fillStyle = thG;
    tg.beginPath();
    tg.roundRect ? tg.roundRect(tx - 10, ty - 38, 20, 38, [3, 3, 4, 4]) : tg.rect(tx - 10, ty - 38, 20, 38);
    tg.fill();
    const capG = tg.createLinearGradient(tx - 9, ty - 48, tx + 9, ty - 48);
    capG.addColorStop(0, "#cf9f70");
    capG.addColorStop(0.3, "#ffe4be");
    capG.addColorStop(0.65, "#46556b");
    capG.addColorStop(1, "#afc6e8");
    tg.fillStyle = capG;
    tg.beginPath();
    tg.roundRect ? tg.roundRect(tx - 9.2, ty - 48, 18.4, 10, [4, 4, 1, 1]) : tg.rect(tx - 9.2, ty - 48, 18.4, 10);
    tg.fill();
    tg.strokeStyle = "#0b111e";
    tg.lineWidth = 1;
    tg.beginPath(); tg.moveTo(tx - 9.5, ty - 38); tg.lineTo(tx + 9.5, ty - 38); tg.stroke();

    // 4. 铁皮水桶
    const [bk, bkg] = U.layer(88, 92, dpr);
    const kx = 44, ky = 78;
    const ksh = bkg.createRadialGradient(kx + 4, ky + 2, 2, kx + 4, ky + 2, 26);
    ksh.addColorStop(0, "rgba(4, 6, 12, 0.72)");
    ksh.addColorStop(1, "rgba(4, 6, 12, 0)");
    bkg.fillStyle = ksh;
    bkg.beginPath(); bkg.ellipse(kx + 4, ky + 2, 26, 6.5, 0, 0, Math.PI * 2); bkg.fill();
    const bkG = bkg.createLinearGradient(kx - 22, ky - 44, kx + 22, ky);
    bkG.addColorStop(0, "#7b5c47");
    bkG.addColorStop(0.28, "#3e4656");
    bkG.addColorStop(0.76, "#171f30");
    bkG.addColorStop(1, "#526a96");
    bkg.fillStyle = bkG;
    bkg.beginPath();
    bkg.moveTo(kx - 21, ky - 42); bkg.lineTo(kx + 21, ky - 42);
    bkg.lineTo(kx + 16, ky); bkg.quadraticCurveTo(kx, ky + 5, kx - 16, ky);
    bkg.closePath(); bkg.fill();
    bkg.strokeStyle = "rgba(8, 12, 22, 0.42)";
    bkg.lineWidth = 1.2;
    bkg.beginPath(); bkg.ellipse(kx, ky - 24, 18.5, 4.8, 0, 0.1, Math.PI - 0.1); bkg.stroke();
    bkg.fillStyle = "#101a2e";
    bkg.beginPath(); bkg.ellipse(kx, ky - 40, 19.5, 6.2, 0, 0, Math.PI * 2); bkg.fill();
    const wG = bkg.createLinearGradient(kx - 14, ky - 42, kx + 14, ky - 38);
    wG.addColorStop(0, "rgba(255, 194, 120, 0.28)");
    wG.addColorStop(0.5, "rgba(18, 32, 60, 0.2)");
    wG.addColorStop(1, "rgba(195, 220, 255, 0.38)");
    bkg.fillStyle = wG;
    bkg.beginPath(); bkg.ellipse(kx, ky - 39, 17, 4.4, 0, 0, Math.PI * 2); bkg.fill();
    bkg.strokeStyle = "#8a9ab5";
    bkg.lineWidth = 2;
    bkg.beginPath(); bkg.ellipse(kx, ky - 42, 21, 6.8, 0, 0, Math.PI * 2); bkg.stroke();
    bkg.strokeStyle = "rgba(255, 214, 165, 0.45)";
    bkg.lineWidth = 1.2;
    bkg.beginPath(); bkg.ellipse(kx, ky - 42, 21, 6.8, 0, Math.PI * 0.72, Math.PI * 1.22); bkg.stroke();
    bkg.strokeStyle = "#48566d";
    bkg.lineWidth = 1.6;
    bkg.beginPath(); bkg.arc(kx, ky - 38, 22, 0.05, Math.PI * 0.92); bkg.stroke();

    return { lantern: lan, box, thermos: th, bucket: bk };
  }

  // 生成单簇独立芦苇/香蒲精灵
  function bakeReedCluster(seed, w, h, count, leanDir, warmSide, dpr) {
    const [cv, g] = U.layer(w, h, dpr);
    const r = U.rng(seed);
    const cx = w * 0.5;
    for (let i = 0; i < count; i++) {
      const x = cx + (r() - 0.5) * w * 0.62;
      const bladeH = h * (0.42 + r() * 0.52);
      const lean = leanDir * (14 + r() * 36) + (r() - 0.5) * 28;
      const cpX = x + lean * 0.32, cpY = h - bladeH * 0.56;
      const tipX = x + lean, tipY = h - bladeH;
      const baseW = 1.5 + r() * 1.7;

      g.fillStyle = r() < 0.5 ? "#060c18" : "#0b1424";
      g.beginPath();
      g.moveTo(x - baseW, h + 4);
      g.quadraticCurveTo(cpX - baseW * 0.5, cpY, tipX, tipY);
      g.quadraticCurveTo(cpX + baseW * 0.5, cpY, x + baseW, h + 4);
      g.closePath();
      g.fill();

      if (r() < 0.58) {
        g.strokeStyle = warmSide && r() < 0.5
          ? "rgba(255, 178, 96, 0.36)"
          : "rgba(150, 186, 240, 0.30)";
        g.lineWidth = 0.9;
        g.beginPath();
        g.moveTo(x + baseW * 0.5, h - bladeH * 0.15);
        g.quadraticCurveTo(cpX + baseW * 0.3, cpY, tipX, tipY);
        g.stroke();
      }

      if (r() < 0.25 && bladeH > h * 0.56) {
        const ang = Math.atan2(tipX - cpX, h - tipY);
        const sx = lerp(x, tipX, 0.78), sy = lerp(h, tipY, 0.78);
        g.save();
        g.translate(sx, sy);
        g.rotate(ang * 0.65);
        g.strokeStyle = "#221a14";
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(0, -14); g.lineTo(0, -24); g.stroke();
        const cg = g.createLinearGradient(-4, -14, 4, 12);
        cg.addColorStop(0, warmSide ? "#5b3b24" : "#3a3235");
        cg.addColorStop(0.45, "#2b1c15");
        cg.addColorStop(1, "#120d0c");
        g.fillStyle = cg;
        g.beginPath();
        g.roundRect ? g.roundRect(-3.6, -13, 7.2, 24, 3.6) : g.ellipse(0, 0, 3.8, 12.5, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = warmSide ? "rgba(255, 198, 130, 0.32)" : "rgba(180, 205, 245, 0.26)";
        g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(2.4, -10); g.lineTo(2.4, 8); g.stroke();
        g.restore();
      }
    }
    return cv;
  }

  // 生成中景停泊小木船（船体与水下倒影双精灵，精致搭接木板、船肋、双桨、系缆与微弱船头灯）
  function bakeBoatSprite(dpr) {
    const w = 152, h = 76;
    const [cv, g] = U.layer(w, h, dpr);
    const cx = w * 0.5, wl = h * 0.72; // wl = 水线位置

    // 船底吃水暗影接触带
    const sh = g.createRadialGradient(cx, wl + 3, 6, cx, wl + 3, 62);
    sh.addColorStop(0, "rgba(4, 7, 15, 0.78)");
    sh.addColorStop(0.65, "rgba(4, 8, 18, 0.38)");
    sh.addColorStop(1, "rgba(4, 8, 18, 0)");
    g.fillStyle = sh;
    g.beginPath(); g.ellipse(cx, wl + 3, 60, 7.5, 0, 0, Math.PI * 2); g.fill();

    // 船体内腔深色木底与肋骨
    g.fillStyle = "#0b111e";
    g.beginPath();
    g.moveTo(cx - 52, wl - 17);
    g.bezierCurveTo(cx - 20, wl - 13, cx + 22, wl - 13, cx + 56, wl - 20);
    g.quadraticCurveTo(cx + 38, wl - 6, cx, wl - 6);
    g.quadraticCurveTo(cx - 38, wl - 6, cx - 52, wl - 17);
    g.closePath();
    g.fill();

    // 船壳外侧弧线（左艉平直略低，右艏上翘受月光侧照）
    const hullG = g.createLinearGradient(cx - 52, wl - 20, cx + 52, wl + 2);
    hullG.addColorStop(0, "#101726");
    hullG.addColorStop(0.38, "#1b273d");
    hullG.addColorStop(0.75, "#283956");
    hullG.addColorStop(1, "#3d5278");
    g.fillStyle = hullG;
    g.beginPath();
    g.moveTo(cx - 52, wl - 17);
    g.lineTo(cx - 48, wl + 1);
    g.bezierCurveTo(cx - 20, wl + 5, cx + 22, wl + 4, cx + 44, wl - 1);
    g.quadraticCurveTo(cx + 55, wl - 10, cx + 58, wl - 21);
    g.bezierCurveTo(cx + 22, wl - 13, cx - 18, wl - 13, cx - 52, wl - 17);
    g.closePath();
    g.fill();

    // 鱼鳞状船板搭接缝线（Clinker planks）
    g.strokeStyle = "rgba(6, 10, 20, 0.72)";
    g.lineWidth = 1.0;
    for (let k = 0; k < 3; k++) {
      const dy = 4 + k * 4.2;
      g.beginPath();
      g.moveTo(cx - 49 + k * 1.5, wl - 15 + dy);
      g.bezierCurveTo(cx - 16, wl - 11 + dy, cx + 20, wl - 11 + dy, cx + 52 - k * 3.5, wl - 17 + dy * 0.85);
      g.stroke();
    }
    // 船板受月光的微弱水平高光
    g.strokeStyle = "rgba(155, 192, 245, 0.24)";
    g.lineWidth = 0.85;
    g.beginPath();
    g.moveTo(cx - 10, wl - 9);
    g.bezierCurveTo(cx + 12, wl - 9, cx + 32, wl - 10, cx + 51, wl - 14);
    g.stroke();

    // 两条横木座板（Thwarts）
    [-18, 14].forEach(ox => {
      g.fillStyle = "#2c3448";
      g.fillRect(cx + ox - 5, wl - 17, 11, 3.2);
      g.strokeStyle = "rgba(176, 206, 248, 0.36)";
      g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(cx + ox - 5, wl - 17); g.lineTo(cx + ox + 6, wl - 17); g.stroke();
    });

    // 船舷内斜木桨两支
    g.strokeStyle = "#3f3834";
    g.lineWidth = 2.0; g.lineCap = "round";
    g.beginPath(); g.moveTo(cx - 32, wl - 15); g.lineTo(cx + 16, wl - 18); g.stroke();
    g.fillStyle = "#4d453d";
    g.beginPath(); g.ellipse(cx - 35, wl - 14.5, 7.5, 2.2, -0.1, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(182, 206, 244, 0.32)";
    g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(cx - 28, wl - 15.5); g.lineTo(cx + 14, wl - 18.5); g.stroke();

    // 船舷月光亮沿（Gunwale rim）
    g.strokeStyle = "rgba(186, 214, 255, 0.56)";
    g.lineWidth = 1.35;
    g.beginPath();
    g.moveTo(cx - 52, wl - 17);
    g.bezierCurveTo(cx - 18, wl - 13, cx + 22, wl - 13, cx + 58, wl - 21);
    g.stroke();

    // 船头系缆柱 + 垂入湖岸的缆绳
    const sx = cx + 66, sy = wl - 4;
    g.strokeStyle = "#182032";
    g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(sx, sy + 7); g.lineTo(sx + 1.2, sy - 9); g.stroke();
    g.strokeStyle = "rgba(164, 194, 236, 0.42)";
    g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(sx + 1.8, sy + 4); g.lineTo(sx + 2.2, sy - 8.5); g.stroke();
    g.strokeStyle = "#5a4938";
    g.lineWidth = 1.25;
    g.beginPath();
    g.moveTo(cx + 55, wl - 18);
    g.quadraticCurveTo(cx + 62, wl - 7, sx + 1, sy - 6);
    g.stroke();

    // 船尾挂一盏微小暗暖船灯（幽微余烬感）
    g.fillStyle = "#222938";
    g.fillRect(cx - 50, wl - 23, 3.2, 5.5);
    U.glow(g, cx - 48.5, wl - 20.5, 9, "#ffb45a", 0.55, 0.25);

    // 预先生成垂直翻转、柔化暗化的船影，用于湖水波动倒影
    const [refCv, refG] = U.layer(w, h, 0.5);
    refG.save();
    refG.translate(0, wl * 2);
    refG.scale(1, -1);
    refG.globalAlpha = 0.52;
    refG.drawImage(cv, 0, 0, w, h);
    refG.globalCompositeOperation = "source-atop";
    refG.fillStyle = "rgba(6, 12, 28, 0.55)";
    refG.fillRect(0, 0, w, h);
    refG.restore();

    return { canvas: cv, refl: refCv, w, h, wl };
  }

  // 生成对岸中景芦苇荡（带羽状芦花、香蒲与水中浅影）
  function bakeMidReeds(w, h, seed, dpr) {
    const [cv, g] = U.layer(w, h, dpr);
    const r = U.rng(seed);
    const baseY = h * 0.72;
    const count = Math.round(w * 0.45);
    for (let i = 0; i < count; i++) {
      const u = i / Math.max(1, count - 1);
      const env = Math.sin(u * Math.PI);
      const x = w * 0.06 + u * w * 0.88 + (r() - 0.5) * 6;
      const bh = (12 + r() * 24) * (0.45 + env * 0.65);
      const lean = (r() - 0.42) * 14;
      const tipX = x + lean, tipY = baseY - bh;
      const cpX = x + lean * 0.35, cpY = baseY - bh * 0.55;
      g.strokeStyle = r() < 0.55 ? "#081020" : "#101b32";
      g.lineWidth = 1.0 + r() * 0.9;
      g.beginPath();
      g.moveTo(x, baseY + 2);
      g.quadraticCurveTo(cpX, cpY, tipX, tipY);
      g.stroke();
      if (r() < 0.32) {
        g.strokeStyle = "rgba(155, 188, 236, 0.28)";
        g.lineWidth = 0.65;
        g.beginPath();
        g.moveTo(x + 0.6, baseY - bh * 0.25);
        g.quadraticCurveTo(cpX + 0.5, cpY, tipX, tipY);
        g.stroke();
      }
      if (r() < 0.14 && bh > 18) {
        g.fillStyle = "rgba(164, 186, 218, 0.32)";
        g.beginPath();
        g.ellipse(tipX, tipY + 1.5, 2.2, 4.2, lean * 0.03, 0, Math.PI * 2);
        g.fill();
      }
    }
    // 浅水倒影
    g.save();
    g.translate(0, baseY * 2 + 1);
    g.scale(1, -0.58);
    g.globalAlpha = 0.32;
    g.drawImage(cv, 0, 0, w, h);
    g.restore();
    return cv;
  }

  LP.scene({
    id: "lake",
    art:{src:"img/scenes/lake.webp",focus:.62,hint:"点水面抛竿，等浮漂下沉再提竿。试试摸摸猫。"},
    name: "湖边夜钓",
    tagline: "栈道尽头，橘猫在等你上鱼",
    icon: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 1.8 13 13.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M13 13.2c-.6-2.2-1.2-4.6-1.5-6.9" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="1.4 1.2"/><path d="M1.5 14.4c1.2-.7 2.4-.7 3.6 0s2.4.7 3.6 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    carriers: [],

    // 岸线以外留出水平和俯仰的视野。相机位置与世界坐标分开，转头不改变落钩点。
    survey(S) {
      const left = Math.ceil(S.W * 0.205), top = Math.ceil(S.H * 0.128);
      const safe = { l:left, r:left+S.W };
      this.world = { W:S.W+2*left, H:S.H+2*top, dpr:S.dpr, safe, left, top };
      return this.world;
    },

    camera(S, dt) {
      const v=S.view, {W,H}=S;
      this.steps = clamp(this.steps + v.throttle * dt * 1.08, -1, 1);
      const stroll=Math.hypot(v.throttle,v.steer);
      this.walkTime += dt*stroll*7;
      const yaw = -v.yaw * W * .177, rise = v.pitch*H*.112;
      this.eye = {
        cx: W*.5+yaw, horizon: H*.47 + rise + Math.sin(2*this.walkTime)*2*stroll,
        depth: .165*this.steps, side: v.side*W*.134 + Math.sin(this.walkTime)*3*stroll,
        pivot: W*.5+this.world.left, z0: H*.335
      };
      const boat=this.boatPos;
      this.boatCamera=this.project(boat.x,boat.y);
      const point=this.site;
      this.floatAt=this.project(this.world.left+point.u*W, this.hy+point.v*H);
      // 身体向前探时，持竿手也略向前伸。竿尖随视角小幅滞后。
      // 点子栏开合时让手和竿一起移位，避免上一帧可点的鱼瞬间跳出鼠标下方。
      this.rodRight=S.reduceMotion?S.safe.r:lerp(this.rodRight,S.safe.r,1-Math.exp(-4*dt));
      const width=this.rodRight-S.safe.l;
      this.butt.x=this.rodRight-Math.max(width*.135,22)-v.steer*W*.025;
      this.tip.x=S.safe.l+width*(W<760?.641:.547);
      this.butt.y=H+15+Math.sin(S.t*1.62)*2;
      this.rodAim += (clamp((this.floatAt.x-W*.5)*.43,-W*.22,W*.22)-this.rodAim)*Math.min(1,dt*5);
    },

    // 由水平面上参考位置反算深度；近处的木板、芦苇和栈道钓具比远处小船移动得快。
    project(x,y) {
      const e=this.eye, invZ=(y-this.hy)/e.z0;
      const k=1/Math.max(.34,1-invZ*e.depth);
      return { x:e.cx + (x-e.pivot-e.side*invZ)*k, y:e.horizon+(y-this.hy)*k, k };
    },

    pickWater(x,y,S) {
      const e=this.eye, dy=clamp(y-e.horizon, S.H*.072, S.H*.233);
      const dz = dy / (1+e.depth*dy/e.z0);
      const localX=(x-e.cx)*(1-e.depth*dz/e.z0)+e.side*dz/e.z0;
      return {u:clamp(.5+localX/S.W,-.12,1.12),v:dz/S.H};
    },

    label(action, ready=false) {
      if (this.actionLabel===action && this.ready===ready) return;
      this.actionLabel=action;
      this.ready=ready;
      LP.stage.emit("actionlabel");
    },

    interact(x,y,S,command) {
      const cp=this.propPos.cat, pos=this.project(cp.x,cp.y), scale=pos.k*cp.sc;
      if (!command && Math.hypot((x-pos.x)*1.26,y-pos.y+29*scale)<40*scale && this.angler?.phase!=="bite") {
        this.cat.pet=1.8;
        S.emit("lakeSound","pet");
        return;
      }
      if(S.view.parked) S.controls.resume();
      const a=this.angler;
      if (a?.alive) {
        if (a.phase==="bite") {
          // 只在漂沉时提竿才会中鱼，抓住时机越好，鱼越重。
          a.weight=(.55 + 1.8*(1-Math.min(1,Math.abs(a.t-.65)/1.8)) + a.size*1.2).toFixed(2);
          a.phase="fight"; a.t=0; a.fx=this.floatAt.x; a.fy=this.floatAt.y;
          this.splash(a.fx,a.fy,a.color,20);
          this.ripple(a.fx,a.fy,95,a.color,true);
          this.label("收线",true);
          S.emit("lakeSound","reel");
        } else if (a.phase==="fight") {
          a.pull=.48;
          this.rodLiftVel+=1.1;
          S.emit("lakeSound","reel");
        } else if (a.phase==="hold") {
          a.t=2.6;
        } else if (a.phase==="nibble") {
          a.alive=false;
          this.rodLiftVel=2.6;
          this.afterText="收早了，再试一次";
          this.afterTimer=2;
          this.label("抛竿");
          S.emit("lakeSound","reel");
        }
        return;
      }
      // 业务点子有独立的揭晓流程，手动垂钓绝不写入推荐或偏好记录。
      if (this.carriers.length) {
        const last=this.carriers.at(-1);
        if (!last.revealed) S.reveal(last);
        else if (last.phase==="hold") last.t=2.6;
        return;
      }
      const target=command?S.W*(.48+Math.random()*.20):x;
      this.site=this.pickWater(target, command?this.eye.horizon+S.H*.174:y,S);
      this.afterTimer=0;
      this.angler={
        alive:true, phase:"casting", t:0, color:"#9bf7d3", size:Math.random(),
        startU:this.bobX/S.W, startV:this.bobY/S.H, delay:1.25+Math.random()*1.05, pull:0,
        swing:0, alpha:1
      };
      this.label("抛出");
    },

    get playing() { return !!this.angler?.alive; },

    displayFishHint(g,S,a) {
      let message="", gauge=0, color="#dcfff2";
      if (a?.alive) {
        if (a.phase==="nibble") message="等浮漂下沉…";
        else if (a.phase==="bite") {message="咬钩了，提竿！";gauge=1-a.t/2.35;color="#ffdc99";}
        else if (a.phase==="fight") {message="收线";gauge=a.t/1.85;}
        else if (a.phase==="hold" || (a.phase==="hoist" && a.revealed)) message="钓到了  "+a.weight+" kg";
      } else if (this.afterTimer>0) message=this.afterText;
      if(S.view.parked && a?.alive)message="已暂停";
      if (!message) return;
      const pad=13, r=14;
      g.save();
      g.font=U.font(S.W<760?12:13,550);
      const w=g.measureText(message).width+pad*2, h=30;
      const x=clamp(this.bobX-w*.5,12,S.W-w-12);
      const y=clamp(this.bobY-(a?.phase==="bite"?102:81),S.compact?70:90,S.H-78);
      g.fillStyle="rgba(3,14,31,.84)";g.strokeStyle=U.rgba(color,.43);g.lineWidth=1;
      g.beginPath();g.roundRect(x,y,w,h,r);g.fill();g.stroke();
      g.textAlign="center";g.textBaseline="middle";g.fillStyle=color;
      g.fillText(message,x+w*.5,y+14.8);
      if(gauge>0) {
        g.fillStyle="#112d42";g.fillRect(x+10,y+h+4,w-20,2);
        g.fillStyle=color;g.fillRect(x+10,y+h+4,(w-20)*gauge,2);
      }
      g.restore();
    },

    drawPier(g,S) {
      const {W}=this.world, img=this.dock, ratio=img.height/this.dockH;
      const front=this.project(0,this.dockY);
      // 前两块木桩竖直投影；下方每块湿木板按所在水平面的深度采样。
      const strip=(start,end,x,y,w,h)=>{
        const sy=(start-this.dockTop)*ratio, sh=(end-start)*ratio;
        if (h<.1 || sh<.1) return;
        g.drawImage(img,0,sy,img.width,sh,x,y,w,h);
        if (x>0) {
          const src=Math.min(img.width*.32, x*img.width/w);
          g.drawImage(img,0,sy,src,sh,-1,y,x+1,h);
        }
      };
      const ph=(this.dockY-this.dockTop)*front.k;
      strip(this.dockTop,this.dockY,front.x,front.y-ph,W*front.k,ph+.45);
      const base=this.dockTop+this.dockH;
      let prev=front;
      for(let u=this.dockY; u<base && prev.y<S.H; u+=5) {
        const v=Math.min(u+5,base), next=this.project(0,v);
        const x=(prev.x+next.x)*.5;
        strip(u,v,x,prev.y,W*(next.k+prev.k)*.5,next.y-prev.y+.55);
        prev=next;
      }
      for(const [name,w,h] of [["box",144,104],["thermos",56,86],["bucket",88,92],["lantern",96,128]]) {
        const at=this.propPos[name], p=this.project(at.x,at.y), k=at.sc*p.k;
        g.drawImage(this._props[name],p.x-w*k*.5,p.y-h*k*.84,w*k,h*k);
      }
    },

    init(S, resized) {
      if (!resized) {
        this.site={u:S.W<760?.42:.46,v:.176};
        this.steps=this.walkTime=this.rodAim=this.afterTimer=0;
        this.ripples=[];this.splashes=[];this.drips=[];this.smoke=[];this.steam=[];
        this.rodBend=this.rodBendVel=this.rodLift=this.rodLiftVel=0;
        this.angler=null;
        this.actionLabel="抛竿";this.ready=false;
      }
      ensureSharedAssets();
      this.ripples = this.ripples || [];
      this.splashes = this.splashes || [];
      this.drips = this.drips || [];
      this.smoke = this.smoke || [];
      this.steam = this.steam || [];
      this.rodBend = this.rodBend || 0;
      this.rodBendVel = this.rodBendVel || 0;
      this.rodLift = this.rodLift || 0;
      this.rodLiftVel = this.rodLiftVel || 0;
      this.lineSlack = this.lineSlack ?? 1;
      this.reelAngle = this.reelAngle || 0;
      this.nextRing = this.nextRing || 2.5;
      if (!this.cat) {
        this.cat = {
          crouch: 0, reach: 0, flop: 0, yawn: 0, lick: 0,
          earAlert: 0, tailPhase: 0, wigglePhase: 0, blink: 0,
          blinkTimer: 2.8, idleCycle: 3.5, sulkT: 0, lookX: 0, lookY: 0,
        };
      }

      if (!this.flies) {
        const r = U.rng(771);
        this.flies = Array.from({ length: 18 }, () => ({
          x: r(), y: 0.45 + r() * 0.36, ph: r() * 6.28, sp: 0.65 + r() * 0.95, amp: 8 + r() * 14,
        }));
      }

      if (!this._wired) {
        this._wired = true;
        // 打开点子栏只调整持竿位置，栈道和远山始终留在原来的世界坐标。
        S.on("recenter", () => {if (S.scene===this) this.steps=0;});
        S.on("motion", enabled => {
          if (S.scene!==this || enabled) return;
          this.angler=null; this.rodLift=this.rodBend=this.rodLiftVel=this.rodBendVel=0; this.label("抛竿");
        });
      }
      const now = performance.now();
      if (resized && this._lastBake && now - this._lastBake < 90) {
        clearTimeout(this._resizeTimer);
        this._resizeTimer = setTimeout(() => {
          if (LP.stage.scene === this) { this.prerender(LP.stage); LP.stage.dirty=true; }
        }, 120);
        this.layoutCoords(this.survey(S));
        return;
      }
      this.prerender(S);
    },

    dispose() {
      clearTimeout(this._resizeTimer);
      this.angler=null;
      for(const name of ["sky","mountains","shore","mistStrips","clouds","dock","water","reflBuffer","_reflWork","_reflWorkG","reedClusters"]) this[name]=null;
    },

    layoutCoords(S) {
      const { W, H } = LP.stage;
      const mobile = W < 760;
      const L = S.safe.l, R = S.safe.r, SW = Math.max(240, R - L);
      this.hy = S.top + Math.round(H * 0.47);
      this.mx = Math.round(L + SW * (mobile ? 0.80 : 0.77));
      this.my = S.top + Math.round(H * (mobile ? .19 : .172));
      this.mr = Math.round(Math.min(SW, H) * (mobile ? 0.062 : 0.056));
      this.cabinX = Math.round(L + SW * (mobile ? 0.15 : 0.435));
      this.cabinY = this.hy - (mobile ? 11 : 13);

      this.dockY = S.top + Math.round(H * (mobile ? 0.785 : 0.786));
      this.dockRight = Math.round(L + SW * (mobile ? 0.80 : 0.63));

      this.propPos = mobile ? {
        box: { x: L + SW * 0.10, y: this.dockY + 12, sc: 0.52 },
        lantern: { x: L + SW * 0.24, y: this.dockY + 2, sc: 0.68 },
        thermos: { x: L + SW * 0.335, y: this.dockY + 4, sc: 0.66 },
        bucket: { x: L + SW * 0.43, y: this.dockY + 10, sc: 0.58 },
        cat: { x: L + SW * 0.585, y: this.dockY + 32, sc: 1.46 },
      } : {
        box: { x: L + SW * 0.095, y: this.dockY + 22, sc: 0.94 },
        lantern: { x: L + SW * 0.285, y: this.dockY + 12, sc: 1.0 },
        thermos: { x: L + SW * 0.355, y: this.dockY + 8, sc: 0.96 },
        bucket: { x: L + SW * 0.415, y: this.dockY + 11, sc: 0.90 },
        cat: { x: L + SW * 0.515, y: this.dockY + 38, sc: 1.62 },
      };

      this.boatPos = {
        x: Math.round(L + SW * (mobile ? 0.43 : 0.265)),
        y: this.hy + (mobile ? 34 : 30),
        sc: mobile ? 0.66 : 0.94,
      };
      this.midReedPos = {
        x: Math.round(L + SW * (mobile ? 0.23 : 0.10)),
        y: this.hy - (mobile ? 24 : 34),
      };
      this.fishingLights = mobile
        ? [
            { x: L + SW * 0.10, y: this.hy + 5, ph: 0.7, boat: false },
            { x: L + SW * 0.38, y: this.hy + 7, ph: 2.3, boat: true },
            { x: L + SW * 0.63, y: this.hy + 4, ph: 4.1, boat: true },
          ]
        : [
            { x: L + SW * 0.115, y: this.hy + 5, ph: 0.7, boat: false },
            { x: L + SW * 0.345, y: this.hy + 8, ph: 2.3, boat: true },
            { x: L + SW * 0.645, y: this.hy + 6, ph: 4.1, boat: true },
            { x: L + SW * 0.885, y: this.hy + 5, ph: 5.5, boat: false },
          ];

      this.rodRight=LP.stage.safe.r;
      this.tip = {x:LP.stage.safe.l+SW*(mobile?.68:.57), y:H*(mobile?.37:.295)};
      this.butt = {x: LP.stage.safe.r+10, y:H+10};
      this.camera(LP.stage,0);
      this.bobX = this.floatAt.x;
      this.bobY = this.floatAt.y;
    },

    prerender(real) {
      const S=this.survey(real);
      this._lastBake = performance.now();
      this.layoutCoords(S);

      const { W, H, dpr } = S;
      const hy = this.hy, mx = this.mx, my = this.my, mr = this.mr;
      const L = S.safe.l, R = S.safe.r, SW = Math.max(240, R - L);
      const crispDpr = Math.min(1.6,dpr);
      const mobile = real.W < 760;

      if (!this._pineSprites || this._spriteDpr !== crispDpr) {
        this._pineSprites = bakePineSprites(crispDpr);
        this._props = bakePropsSprites(crispDpr);
        this._boat = bakeBoatSprite(crispDpr);
        this._spriteDpr = crispDpr;
      }
      this._midReedsW = mobile ? 140 : 320;
      this._midReedsH = mobile ? 42 : 56;
      this._midReeds = bakeMidReeds(this._midReedsW, this._midReedsH, 419, crispDpr);

      if (!this._moonSprite || Math.abs(this._moonMr - mr) > 1.5 || this._moonDpr !== crispDpr) {
        this._moonSprite = bakeMoonSprite(mr, crispDpr);
        this._moonMr = mr;
        this._moonDpr = crispDpr;
      }

      // 1. 天空逐像素大气散射（地平线略微提亮以供远水面倒映天空渐变）
      const skyScale = 0.65;
      const [skyCv, skyG] = U.layer(W, hy + 2, skyScale);
      {
        const sw = skyCv.width, sh = skyCv.height;
        const img = skyG.createImageData(sw, sh), d = img.data;
        const mxS = mx * skyScale, myS = my * skyScale, mrS = mr * skyScale;
        const rDither = U.rng(19);
        for (let py = 0; py < sh; py++) {
          const v = py / Math.max(1, sh - 1);
          const v2 = v * v;
          const baseR = lerp(4, 29, v2);
          const baseG = lerp(9, 51, Math.pow(v, 1.50));
          const baseB = lerp(24, 98, Math.pow(v, 1.24));
          for (let px = 0; px < sw; px++) {
            const u = px / Math.max(1, sw - 1);
            const band = Math.exp(-Math.pow((u * 0.85 - (1 - v) * 0.55 - 0.12), 2) * 7.5);
            const neb = sampleTile(NOISE_A, px * 0.55, py * 0.55);
            const airglow = band * neb * (1 - v * 0.5) * smooth(clamp((u - 0.18) * 2.2, 0, 1));
            const distM = Math.hypot(px - mxS, py - myS) / Math.max(1, mrS);
            const scatter = Math.exp(-distM * 0.24) * 0.44 + Math.exp(-distM * 0.68) * 0.62;
            const dither = (rDither() - 0.5) * 1.4;
            const idx = (py * sw + px) * 4;
            d[idx] = clamp255(baseR + airglow * 14 + scatter * 54 + dither);
            d[idx + 1] = clamp255(baseG + airglow * 24 + scatter * 80 + dither);
            d[idx + 2] = clamp255(baseB + airglow * 46 + scatter * 136 + dither);
            d[idx + 3] = 255;
          }
        }
        skyG.putImageData(img, 0, 0);
      }
      this.sky = skyCv;

      // 左上角问候区柔和暗雾（确保白字与“猜你想问”清楚可读）
      {
        const vw = Math.min(W, mobile ? 390 : 580), vh = Math.min(H, mobile ? 385 : 410);
        const [vigCv, vigG] = U.layer(vw, vh, 0.5);
        vigG.save();
        vigG.translate(vw * 0.34, vh * 0.40);
        vigG.scale(1.0, vh / Math.max(1, vw));
        const vr = vigG.createRadialGradient(0, 0, vw * 0.08, 0, 0, vw * 0.68);
        vr.addColorStop(0, "rgba(4, 8, 20, 0.44)");
        vr.addColorStop(0.55, "rgba(6, 11, 26, 0.24)");
        vr.addColorStop(1, "rgba(6, 11, 26, 0)");
        vigG.fillStyle = vr;
        vigG.beginPath(); vigG.arc(0, 0, vw * 0.72, 0, Math.PI * 2); vigG.fill();
        vigG.restore();
        this.greetVignette = { canvas: vigCv, w: vw, h: vh };
      }

      // 星星
      const sr = U.rng(31);
      this.stars = [];
      this.twinkleStars = [];
      for (let i = 0; i < 420; i++) {
        const sx = sr() * W, sy = sr() * hy * 0.90;
        const dist = Math.hypot(sx - mx, sy - my);
        const moonClear = smooth(clamp((dist - mr * 2.4) / (mr * 9.5), 0, 1));
        if (sr() > moonClear * 0.95) continue;
        const greetDim = (sx < 440 && sy < 360) ? 0.62 : 1.0;
        const b = (0.18 + sr() * 0.72) * moonClear * greetDim;
        const tint = sr();
        const col = tint < 0.65 ? "#dce7ff" : tint < 0.88 ? "#fff3dc" : "#b8d0ff";
        const sz = sr() > 0.93 ? 1.85 : sr() > 0.7 ? 1.25 : 0.85;
        const star = { x: sx, y: sy, sz, a: b, col, ph: sr() * 6.28, sp: 1.0 + sr() * 2.1 };
        this.stars.push(star);
        if (sz > 1.2 && b > 0.38) this.twinkleStars.push(star);
      }
      skyG.save();
      skyG.setTransform(skyScale, 0, 0, skyScale, 0, 0);
      for (const st of this.stars) {
        skyG.fillStyle = U.rgba(st.col, st.a * 0.85);
        skyG.fillRect(st.x, st.y, st.sz, st.sz);
      }
      skyG.restore();

      // 2. 银边薄云精灵
      this.clouds = [0, 1, 2].map(ci => {
        const cw = Math.round(W * (ci === 2 ? 0.42 : 0.56)), ch = Math.round(hy * 0.34);
        const [cc, cg] = U.layer(cw, ch, 0.5);
        const pw = cc.width, ph = cc.height;
        const img = cg.createImageData(pw, ph), d = img.data;
        const ox = ci * 97 + 14, oy = ci * 53 + 21;
        for (let py = 0; py < ph; py++) {
          const vy = py / Math.max(1, ph - 1);
          const envY = Math.sin(vy * Math.PI);
          for (let px = 0; px < pw; px++) {
            const vx = px / Math.max(1, pw - 1);
            const envX = Math.sin(vx * Math.PI);
            const n = sampleTile(NOISE_A, px * 1.45 + ox, py * 2.7 + oy);
            const n2 = sampleTile(NOISE_A, px * 3.2 + ox + 31, py * 5.4 + oy);
            const dens = clamp((n * 0.7 + n2 * 0.3) * envX * envY * 1.65 - 0.34, 0, 1);
            if (dens <= 0.01) continue;
            const rim = smooth(clamp((0.54 - dens) * 2.4, 0, 1)) * smooth(clamp(1.1 - vy * 1.35, 0, 1));
            const idx = (py * pw + px) * 4;
            d[idx] = clamp255(lerp(18, 218, rim));
            d[idx + 1] = clamp255(lerp(29, 229, rim));
            d[idx + 2] = clamp255(lerp(58, 250, rim));
            d[idx + 3] = clamp255(Math.pow(dens, 0.85) * (ci === 2 ? 95 : 136));
          }
        }
        cg.putImageData(img, 0, 0);
        return {
          canvas: cc, w: cw, h: ch,
          baseX: ci === 0 ? mx - cw * 0.55 : ci === 1 ? mx - cw * 0.15 : L + SW * 0.36,
          y: ci === 0 ? my - mr * 0.95 : ci === 1 ? my + mr * 0.35 : hy * 0.18,
          speed: ci === 0 ? 3.2 : ci === 1 ? 1.9 : 2.5,
        };
      });

      // 3. 对岸两重雪山
      const mtH = Math.round(H * 0.24);
      const [mtCv, mtG] = U.layer(W, mtH, 1.0);
      const [mtRefCv, mtRefG] = U.layer(W, mtH, 0.5);
      {
        const mw = mtCv.width, mh = mtCv.height;
        const img = mtG.createImageData(mw, mh), d = img.data;
        const ridgeFar = new Float32Array(mw);
        const ridgeNear = new Float32Array(mw);
        for (let x = 0; x < mw; x++) {
          const nx = x / mw;
          const macroFar = 0.50 + 0.22 * Math.sin(nx * 5.2 + 0.6) + 0.14 * Math.cos(nx * 11.4);
          const nF = sampleTile(NOISE_A, x * 0.22 + 12, 41);
          const nF2 = sampleTile(NOISE_A, x * 0.72 + 88, 13);
          ridgeFar[x] = clamp((macroFar * 0.45 + Math.pow(clamp(nF * 0.68 + nF2 * 0.32, 0, 1), 1.35) * 0.62) * mh * 0.86, mh * 0.16, mh * 0.92);

          const macroNear = 0.42 + 0.20 * Math.cos(nx * 4.1 - 0.5);
          const nN = sampleTile(NOISE_A, x * 0.34 + 140, 118);
          const nN2 = sampleTile(NOISE_A, x * 0.95 + 22, 195);
          ridgeNear[x] = clamp((macroNear * 0.4 + Math.pow(nN * 0.7 + nN2 * 0.3, 1.25) * 0.48) * mh * 0.62, mh * 0.12, mh * 0.65);
        }

        const lightX = (mx / Math.max(1, W)) - 0.5;
        const lx = lightX > 0 ? 0.72 : -0.72, ly = -0.68;

        for (let x = 0; x < mw; x++) {
          const hFar = ridgeFar[x], hNear = ridgeNear[x];
          const slopeFar = (ridgeFar[Math.min(mw - 1, x + 2)] - ridgeFar[Math.max(0, x - 2)]) * 0.35;
          const slopeNear = (ridgeNear[Math.min(mw - 1, x + 2)] - ridgeNear[Math.max(0, x - 2)]) * 0.38;
          // 问候区下方（左上偏左山脊）轻微暗化雾化，避免山脊亮边抢走文字对比度
          const greetFade = smooth(clamp(((mobile ? 340 : 540) - x) / (mobile ? 180 : 240), 0, 1));

          for (let py = 0; py < mh; py++) {
            const elev = mh - py;
            if (elev > hFar && elev > hNear) continue;
            const idx = (py * mw + x) * 4;
            const inNear = elev <= hNear;
            const hTop = inNear ? hNear : hFar;
            const slope = inNear ? slopeNear : slopeFar;
            const distFromCrest = hTop - elev;

            const rock = sampleTile(NOISE_A, x * 0.9 + (inNear ? 55 : 0), py * 1.15);
            const fine = sampleTile(NOISE_A, x * 2.4, py * 2.8);
            const nxN = clamp(-slope + (rock - 0.5) * 0.95, -1, 1);
            const nyN = -0.65 + (fine - 0.5) * 0.35;
            const nLen = Math.hypot(nxN, nyN, 0.4) || 1;
            const ndotl = clamp((nxN / nLen) * lx + (nyN / nLen) * ly + 0.28, 0, 1);

            const rim = (distFromCrest < 0 ? 0 : Math.exp(-distFromCrest / (inNear ? 1.7 : 2.1)) * (inNear ? 0.4 : 0.68)) * (1 - greetFade * 0.62);
            const snowLine = mh * 0.44;
            const snowMask = !inNear
              ? smooth(clamp((elev - snowLine) / (mh * 0.25), 0, 1)) *
                smooth(clamp(ndotl * 1.15 + (rock - 0.48) * 0.85 - 0.32, 0, 1)) * (1 - greetFade * 0.58)
              : 0;
            const mistAmt = (inNear ? 0.18 : 0.46) * (1 - clamp(elev / mh, 0, 1) * 0.45);
            let rC = inNear ? lerp(10, 26, ndotl * 0.7) : lerp(14, 38, ndotl);
            let gC = inNear ? lerp(18, 42, ndotl * 0.7) : lerp(24, 58, ndotl);
            let bC = inNear ? lerp(38, 76, ndotl * 0.7) : lerp(52, 102, ndotl);
            if (snowMask > 0.01) {
              const sLit = lerp(0.55, 1.0, ndotl);
              rC = lerp(rC, 152 * sLit, snowMask * 0.88);
              gC = lerp(gC, 178 * sLit, snowMask * 0.88);
              bC = lerp(bC, 218 * sLit, snowMask * 0.88);
            }
            rC += rim * 105; gC += rim * 135; bC += rim * 185;
            rC = lerp(rC, 29, mistAmt); gC = lerp(gC, 51, mistAmt); bC = lerp(bC, 92, mistAmt);
            if (greetFade > 0.01) {
              rC = lerp(rC, 14, greetFade * 0.36);
              gC = lerp(gC, 25, greetFade * 0.36);
              bC = lerp(bC, 52, greetFade * 0.36);
            }
            d[idx] = clamp255(rC); d[idx + 1] = clamp255(gC); d[idx + 2] = clamp255(bC); d[idx + 3] = 255;
          }
        }
        mtG.putImageData(img, 0, 0);
        mtRefG.save();
        mtRefG.globalAlpha = 0.52;
        mtRefG.drawImage(mtCv, 0, 0, W, mtH);
        mtRefG.globalCompositeOperation = "source-atop";
        mtRefG.fillStyle = "rgba(8, 16, 38, 0.48)";
        mtRefG.fillRect(0, 0, W, mtH);
        mtRefG.restore();
      }
      this.mountains = mtCv;
      this.mountainsH = mtH;

      // 4. 对岸松林线 + 小木屋
      const shH = Math.round(H * 0.14);
      const [shCv, shG] = U.layer(W, shH, crispDpr);
      const bankGrad = U.vgrad(shG, shH * 0.45, shH, [[0, "#101b36"], [0.5, "#0b1429"], [1, "#060b18"]]);
      shG.fillStyle = bankGrad;
      shG.beginPath();
      shG.moveTo(0, shH);
      for (let x = 0; x <= W + 8; x += 8) {
        const bump = sampleTile(NOISE_A, x * 0.45 + 33, 180) * shH * 0.24;
        shG.lineTo(x, shH - shH * 0.16 - bump);
      }
      shG.lineTo(W + 8, shH);
      shG.closePath();
      shG.fill();

      const tr = U.rng(203);
      const pines = this._pineSprites;
      const cabinX = this.cabinX;
      for (let x = -12; x < W + 12; x += 7 + tr() * 8) {
        if (Math.abs(x - cabinX) < 18) continue;
        const density = sampleTile(NOISE_A, x * 0.5, 22);
        if (density < 0.24 && tr() < 0.5) continue;
        const sp = pines[Math.floor(tr() * pines.length)];
        const sc = (mobile ? 0.34 : 0.44) + tr() * (mobile ? 0.34 : 0.48);
        const tw = 64 * sc, th = 112 * sc;
        const baseOff = sampleTile(NOISE_A, x * 0.45 + 33, 180) * shH * 0.16;
        shG.drawImage(sp, x - tw * 0.5, shH - th + 6 - baseOff * 0.45, tw, th);
      }

      {
        const cx = cabinX, cy = shH - 3;
        const cw = mobile ? 24 : 30, ch = mobile ? 14 : 18;
        U.glow(shG, cx, cy - ch * 0.45, mobile ? 28 : 38, "#ff9f48", 0.40);
        shG.fillStyle = "#141826";
        shG.beginPath(); shG.ellipse(cx, cy + 1, cw * 0.85, 4.5, 0, Math.PI, Math.PI * 2); shG.fill();
        shG.fillStyle = "#171112";
        shG.fillRect(cx - cw * 0.44, cy - ch, cw * 0.88, ch);
        shG.fillStyle = "#251a19";
        shG.fillRect(cx + cw * 0.1, cy - ch, cw * 0.34, ch);
        shG.fillStyle = "#1d2233";
        shG.fillRect(cx - cw * 0.28, cy - ch - 10, 4.5, 11);
        shG.fillStyle = "#0e1320";
        shG.beginPath();
        shG.moveTo(cx - cw * 0.56, cy - ch + 2);
        shG.lineTo(cx, cy - ch - 11);
        shG.lineTo(cx + cw * 0.56, cy - ch + 2);
        shG.closePath();
        shG.fill();
        shG.strokeStyle = "rgba(175, 204, 248, 0.46)";
        shG.lineWidth = 1.1;
        shG.beginPath();
        shG.moveTo(cx, cy - ch - 11);
        shG.lineTo(cx + cw * 0.56, cy - ch + 2);
        shG.stroke();
        const wx = cx - 5.5, wy = cy - ch + 5.5, ww = 9, wh = 7.5;
        shG.fillStyle = "#ffd68a";
        shG.fillRect(wx, wy, ww, wh);
        shG.fillStyle = "#fff4cf";
        shG.fillRect(wx + 1.5, wy + 1.5, ww - 3, wh - 3);
        shG.strokeStyle = "#352014";
        shG.lineWidth = 1;
        shG.beginPath();
        shG.moveTo(wx + ww * 0.5, wy); shG.lineTo(wx + ww * 0.5, wy + wh);
        shG.moveTo(wx, wy + wh * 0.5); shG.lineTo(wx + ww, wy + wh * 0.5);
        shG.stroke();
        shG.fillStyle = "rgba(255, 178, 92, 0.72)";
        shG.fillRect(cx + 6.5, cy - ch + 7, 3.5, ch - 7);
      }
      this.shore = shCv;
      this.shoreH = shH;

      // 5. 湖面薄雾贴片（3 层缓缓飘动的月色薄雾，贴岸与中远湖面更清晰）
      this.mistStrips = [0, 1, 2].map(mi => {
        const mw = Math.round(W * (mi === 2 ? 0.94 : 0.86)), mh = mi === 1 ? 112 : 84;
        const [mc, mg] = U.layer(mw, mh, 0.5);
        const pw = mc.width, ph = mc.height;
        const img = mg.createImageData(pw, ph), d = img.data;
        for (let py = 0; py < ph; py++) {
          const vy = py / Math.max(1, ph - 1);
          const envY = Math.sin(vy * Math.PI);
          for (let px = 0; px < pw; px++) {
            const u = px / pw;
            const envX = Math.sin(u * Math.PI);
            const n = sampleTile(NOISE_A, px * 0.92 + mi * 84, py * 2.3 + mi * 43);
            const n2 = sampleTile(NOISE_A, px * 2.4 + mi * 31, py * 4.8 + mi * 17);
            const dens = Math.pow(clamp((n * 0.70 + n2 * 0.30 - 0.26) * envY * envY * envX * 2.65, 0, 1), 1.08);
            if (dens <= 0.01) continue;
            const idx = (py * pw + px) * 4;
            d[idx] = 172; d[idx + 1] = 198; d[idx + 2] = 240;
            d[idx + 3] = clamp255(dens * (mi === 0 ? 128 : mi === 1 ? 105 : 80));
          }
        }
        mg.putImageData(img, 0, 0);
        return {
          canvas: mc, w: mw, h: mh,
          yOff: mi === 0 ? -mh * 0.36 : mi === 1 ? mh * 0.02 : mh * 0.46,
          speed: mi === 0 ? 10.5 : mi === 1 ? -7.2 : 5.4,
        };
      });

      // 6. 湖水透视底图 + 柔化天空倒影 + 宽广碎银月光路 + 全湖面波峰高光
      const waterH = H - hy;
      const wScale = 0.5;
      const [waterCv, waterG] = U.layer(W, waterH, wScale);
      {
        const ww = waterCv.width, wh = waterCv.height;
        const img = waterG.createImageData(ww, wh), d = img.data;
        const mxW = mx * wScale;
        const rD = U.rng(99);
        for (let py = 0; py < wh; py++) {
          const v = py / Math.max(1, wh - 1);
          const p = Math.pow(v, 0.58);
          // 远处水面倒映天空渐变，近处逐渐转入深邃午夜蓝
          const bR = lerp(33, 6, p);
          const bG = lerp(55, 13, p);
          const bB = lerp(102, 30, p);
          const perspY = Math.pow(v + 0.11, -0.36) * 13;
          const swellAtten = smooth(clamp(v / 0.12, 0, 1));
          for (let px = 0; px < ww; px++) {
            const dx = Math.abs(px - mxW) / (ww * (0.20 + v * 0.24));
            const moonWash = Math.exp(-dx * dx * 1.25) * (1 - v * 0.36) * 0.44;
            const skyBounce = (1 - p) * 0.16;
            const wTex = sampleTile(NOISE_A, px * 0.72, py * 1.05 + perspY * 0.65);
            const swell = Math.sin(perspY * 0.85 + px * 0.035 + wTex * 1.6) * 0.05 * swellAtten;
            const shade = 0.88 + wTex * 0.22 + swell;
            const dith = (rD() - 0.5) * 1.2;
            const idx = (py * ww + px) * 4;
            d[idx] = clamp255((bR + moonWash * 56 + skyBounce * 18) * shade + dith);
            d[idx + 1] = clamp255((bG + moonWash * 82 + skyBounce * 28) * shade + dith);
            d[idx + 2] = clamp255((bB + moonWash * 134 + skyBounce * 54) * shade + dith);
            d[idx + 3] = 255;
          }
        }
        waterG.putImageData(img, 0, 0);
      }
      this.water = waterCv;

      // 倒影源缓冲区：对岸天空/雪山/松林与满月水平散射倒映 + 随深度递进纵向模糊（纯 ImageData 盒式滤波，不用 ctx.filter）
      const refH = Math.min(waterH, Math.round(hy * 0.94));
      const refScale = 0.5;
      const rw = Math.max(1, Math.round(W * refScale));
      const rh = Math.max(1, Math.round(refH * refScale));
      const padPx = 16;
      const refCv = document.createElement("canvas");
      refCv.width = rw + padPx * 2;
      refCv.height = rh;
      const refG = refCv.getContext("2d");
      const sxScale = rw / W, syScale = rh / refH;
      refG.setTransform(sxScale, 0, 0, syScale, padPx, 0);
      refG.save();
      refG.translate(0, refH);
      refG.scale(1, -1);
      const skyOffY = refH - hy;
      const padCss = padPx / sxScale + 2;
      refG.drawImage(this.sky, 0, skyOffY, W, hy);
      refG.drawImage(this.sky, 0, 0, 2, this.sky.height, -padCss, skyOffY, padCss + 1, hy);
      refG.drawImage(this.sky, this.sky.width - 2, 0, 2, this.sky.height, W - 1, skyOffY, padCss + 1, hy);
      const msp = this._moonSprite;
      U.glow(refG, mx, skyOffY + my, mr * 8.6, "#8db2ff", 0.42);
      U.glow(refG, mx, skyOffY + my, mr * 3.1, "#e8f0ff", 0.56);
      [-18, -9, 0, 9, 18].forEach((ox, idx) => {
        refG.save();
        refG.globalAlpha = idx === 2 ? 0.34 : 0.19;
        refG.drawImage(msp.canvas, mx + ox - msp.offset * 1.25, skyOffY + my - msp.offset * 1.28, msp.size * 1.25, msp.size * 1.28);
        refG.restore();
      });
      refG.drawImage(mtRefCv, 0, refH - mtH, W, mtH);
      refG.drawImage(mtRefCv, 0, 0, 2, mtRefCv.height, -padCss, refH - mtH, padCss + 1, mtH);
      refG.drawImage(mtRefCv, mtRefCv.width - 2, 0, 2, mtRefCv.height, W - 1, refH - mtH, padCss + 1, mtH);
      refG.drawImage(this.shore, 0, refH - shH, W, shH);
      refG.drawImage(this.shore, 0, 0, 2, this.shore.height, -padCss, refH - shH, padCss + 1, shH);
      refG.drawImage(this.shore, this.shore.width - 2, 0, 2, this.shore.height, W - 1, refH - shH, padCss + 1, shH);
      refG.restore();

      // 切换回 1:1 物理像素坐标执行纵向水波散焦模糊与渐变遮罩
      refG.setTransform(1, 0, 0, 1, 0, 0);
      {
        const tw = refCv.width, th = refCv.height;
        const img = refG.getImageData(0, 0, tw, th), d = img.data;
        const n = tw * th * 3;
        const hBuf = new Float32Array(n);
        for (let py = 0; py < th; py++) {
          const row = py * tw;
          for (let px = 0; px < tw; px++) {
            const p0 = (row + Math.max(0, px - 1)) * 4;
            const p1 = (row + px) * 4;
            const p2 = (row + Math.min(tw - 1, px + 1)) * 4;
            const o = (row + px) * 3;
            hBuf[o] = d[p0] * 0.22 + d[p1] * 0.56 + d[p2] * 0.22;
            hBuf[o + 1] = d[p0 + 1] * 0.22 + d[p1 + 1] * 0.56 + d[p2 + 1] * 0.22;
            hBuf[o + 2] = d[p0 + 2] * 0.22 + d[p1 + 2] * 0.56 + d[p2 + 2] * 0.22;
          }
        }
        const boxV = (src, dst, rad) => {
          const inv = 1 / (rad * 2 + 1);
          for (let px = 0; px < tw; px++) {
            let sr = 0, sg = 0, sb = 0;
            for (let k = -rad; k <= rad; k++) {
              const idx = (Math.max(0, Math.min(th - 1, k)) * tw + px) * 3;
              sr += src[idx]; sg += src[idx + 1]; sb += src[idx + 2];
            }
            for (let py = 0; py < th; py++) {
              const o = (py * tw + px) * 3;
              dst[o] = sr * inv; dst[o + 1] = sg * inv; dst[o + 2] = sb * inv;
              const yOut = Math.max(0, py - rad);
              const yIn = Math.min(th - 1, py + rad + 1);
              const iOut = (yOut * tw + px) * 3, iIn = (yIn * tw + px) * 3;
              sr += src[iIn] - src[iOut];
              sg += src[iIn + 1] - src[iOut + 1];
              sb += src[iIn + 2] - src[iOut + 2];
            }
          }
        };
        const vSmall = new Float32Array(n);
        const vTmp = new Float32Array(n);
        const vLarge = new Float32Array(n);
        boxV(hBuf, vSmall, 1);
        boxV(hBuf, vTmp, 2);
        boxV(vTmp, vLarge, 2);
        for (let py = 0; py < th; py++) {
          const mix = smooth(clamp((py / Math.max(1, th - 1)) * 1.45, 0, 1));
          const row = py * tw;
          for (let px = 0; px < tw; px++) {
            const o = (row + px) * 3, idx = (row + px) * 4;
            d[idx] = clamp255(lerp(vSmall[o], vLarge[o], mix) + 0.5);
            d[idx + 1] = clamp255(lerp(vSmall[o + 1], vLarge[o + 1], mix) + 0.5);
            d[idx + 2] = clamp255(lerp(vSmall[o + 2], vLarge[o + 2], mix) + 0.5);
          }
        }
        refG.putImageData(img, 0, 0);
      }

      refG.globalCompositeOperation = "destination-in";
      const fadeG = refG.createLinearGradient(0, 0, 0, rh);
      fadeG.addColorStop(0, "rgba(255,255,255,0.78)");
      fadeG.addColorStop(0.24, "rgba(255,255,255,0.58)");
      fadeG.addColorStop(0.62, "rgba(255,255,255,0.28)");
      fadeG.addColorStop(1, "rgba(255,255,255,0.03)");
      refG.fillStyle = fadeG;
      refG.fillRect(0, 0, refCv.width, rh);
      refG.globalCompositeOperation = "source-over";
      this.reflBuffer = refCv;
      this.reflH = refH;
      this._reflPad = padPx;
      if (!this._reflWork || this._reflWork.width !== rw || this._reflWork.height !== rh) {
        const wCv = document.createElement("canvas");
        wCv.width = rw; wCv.height = rh;
        this._reflWork = wCv;
        this._reflWorkG = wCv.getContext("2d");
      }

      // 500 颗更宽更亮的月光碎银烁点：从月亮正下方岸边一路铺到近处，近处更大更散
      const gr = U.rng(509);
      this.glints = Array.from({ length: 500 }, (_, gi) => {
        const nearShore = gi < 110;
        const d = nearShore ? Math.pow(gr(), 1.45) * 0.24 : Math.pow(gr(), 1.15);
        const cone = (0.72 + d * 5.65) * mr * (mobile ? 1.4 : 1.65);
        const bias = (gr() + gr() - 1); // 中央最密，两翼散开
        const spark = gr() > 0.78;
        return {
          d,
          dx: bias * cone,
          w: (nearShore ? 10 + gr() * 24 : 14 + gr() * 50) * (0.38 + d * 1.55),
          h: (spark ? 3.4 : 2.5) + d * (spark ? 4.8 : 3.6),
          ph: gr() * 6.28,
          sp: 1.4 + gr() * 3.2,
          warm: gr() > 0.64,
          spark,
        };
      });

      // 260 道覆盖全湖面的月光波峰高光，让暗处水面也呈现出清晰的波纹起伏
      const wr = U.rng(917);
      this.waveCrests = Array.from({ length: 260 }, () => {
        const d = Math.pow(wr(), 1.10);
        const x = wr() * W;
        return {
          d,
          x,
          w: (26 + wr() * 76) * (0.36 + d * 1.32),
          h: 2.2 + d * 4.0,
          ph: wr() * 6.28,
          sp: 0.9 + wr() * 1.25,
          bright: 0.45 + wr() * 0.55,
        };
      });

      // 7. 近景木栈道（高低错落、强化木纹裂纹、锈迹铁钉、马灯潮湿反光）
      const dockTop = this.dockY - 84;
      const dockH = Math.ceil(H - dockTop + real.H*.312);
      const [dockCv, dg] = U.layer(W, dockH, crispDpr);
      const localY = y => y - dockTop;
      const dr = U.rng(811);
      const dTop = localY(this.dockY);
      const rightEdgeTop = this.dockRight;
      const rightEdgeBot = rightEdgeTop + (dockH-dTop)*.46;
      const woodPatA = dg.createPattern(WOOD_CANVAS, "repeat");
      const woodPatB = dg.createPattern(WOOD_CANVAS_B, "repeat");

      // 木栈道右外侧在湖水中的柔和阴影与端头木桩倒影
      const underG = dg.createLinearGradient(rightEdgeTop - 10, dTop, rightEdgeBot + 42, dockH);
      underG.addColorStop(0, "rgba(2, 4, 10, 0.72)");
      underG.addColorStop(0.55, "rgba(3, 6, 14, 0.35)");
      underG.addColorStop(1, "rgba(3, 6, 14, 0)");
      dg.fillStyle = underG;
      dg.beginPath();
      dg.moveTo(rightEdgeTop, dTop + 10);
      dg.lineTo(rightEdgeTop + 44, dTop + 26);
      dg.lineTo(rightEdgeBot + 52, dockH);
      dg.lineTo(rightEdgeBot, dockH);
      dg.closePath();
      dg.fill();

      // 右侧厚木梁端面 + 细微木纹亮沿
      dg.fillStyle = "#0b0e18";
      dg.beginPath();
      dg.moveTo(rightEdgeTop, dTop);
      dg.lineTo(rightEdgeBot, dockH);
      dg.lineTo(rightEdgeBot, dockH + 14);
      dg.lineTo(rightEdgeTop, dTop + 18);
      dg.closePath();
      dg.fill();
      dg.strokeStyle = "rgba(145, 178, 228, 0.25)";
      dg.lineWidth = 1.1;
      dg.beginPath();
      dg.moveTo(rightEdgeTop, dTop + 1);
      dg.lineTo(rightEdgeBot, dockH);
      dg.stroke();

      const plankBounds = [];
      let curY = dTop, stepY = mobile ? 14 : 17, pSeq = 0;
      while (curY < dockH + 8) {
        const zElev = (dr() - 0.5) * 3.6; // 每块木板的高低错落
        const endJitter = (dr() - 0.5) * (mobile ? 5.5 : 8.5);
        const gap = (mobile ? 2.0 : 2.5) + dr() * 1.8;
        const pH = stepY * (0.93 + dr() * 0.14);
        plankBounds.push({ py0: curY, py1: curY + pH, zElev, endJitter, tilt: (dr() - 0.5) * 1.4, seq: pSeq++ });
        curY += pH + gap;
        stepY *= 1.17;
      }

      const lanPos = this.propPos.lantern;
      const lanLocalY = localY(lanPos.y);

      plankBounds.forEach((pl, pIdx) => {
        const { py0, py1, zElev, endJitter, tilt } = pl;
        const ph = py1 - py0;
        const tMid = (py0 + ph * 0.5 - dTop) / Math.max(1, dockH - dTop);
        const rx = lerp(rightEdgeTop, rightEdgeBot, clamp(tMid, 0, 1)) + endJitter;
        const rxBot = rx + (ph / Math.max(1, dockH - dTop)) * (rightEdgeBot - rightEdgeTop);

        // 突出木板向下投出的错落暗影（相邻木板高低差立体感）
        if (zElev > 0.3) {
          dg.fillStyle = `rgba(3, 5, 11, ${0.32 + zElev * 0.14})`;
          dg.fillRect(-4, py1, rxBot + 4, 2.5 + zElev * 1.1);
        }

        dg.save();
        dg.beginPath();
        dg.moveTo(-4, py0 - zElev * 0.45);
        dg.lineTo(rx, py0 + tilt - zElev * 0.45);
        dg.lineTo(rxBot, py1 + tilt - zElev * 0.45);
        dg.lineTo(-4, py1 - zElev * 0.45);
        dg.closePath();
        dg.clip();

        dg.save();
        dg.translate((pIdx * 83) % 256, py0 - ((pIdx * 29) % 128));
        dg.fillStyle = (pIdx & 1) ? woodPatA : woodPatB;
        dg.fillRect(-300, -140, rx + 440, ph + 280);
        dg.restore();

        // 板面立体明暗 + 板间色温差异
        const pGrad = dg.createLinearGradient(0, py0, 0, py1);
        const tint = (dr() - 0.5) * 0.12;
        const topRimAlpha = clamp(0.28 + zElev * 0.08, 0.14, 0.46);
        pGrad.addColorStop(0, pIdx === 0 ? "rgba(92, 124, 180, 0.40)" : `rgba(60, 86, 134, ${topRimAlpha})`);
        pGrad.addColorStop(0.24, `rgba(18, 25, 42, ${0.20 + tint})`);
        pGrad.addColorStop(0.84, "rgba(8, 12, 22, 0.48)");
        pGrad.addColorStop(1, "rgba(3, 5, 10, 0.84)");
        dg.fillStyle = pGrad;
        dg.fillRect(-4, py0 - 6, rx + 50, ph + 12);

        // 强化木纹细丝与纵向风化干裂纹
        for (let gIdx = 0; gIdx < 3; gIdx++) {
          const gy = py0 + ph * (0.22 + gIdx * 0.27) + (dr() - 0.5) * 2;
          const gx0 = dr() * rx * 0.35;
          const gx1 = gx0 + rx * (0.28 + dr() * 0.45);
          dg.strokeStyle = gIdx === 1 ? "rgba(182, 206, 240, 0.11)" : "rgba(4, 7, 15, 0.42)";
          dg.lineWidth = gIdx === 1 ? 0.9 : 1.15;
          dg.beginPath();
          dg.moveTo(gx0, gy);
          dg.quadraticCurveTo((gx0 + gx1) * 0.5, gy + (dr() - 0.5) * 2.4, gx1, gy + tilt * 0.3);
          dg.stroke();
        }

        // 木板端头潮湿月光泛白
        dg.fillStyle = `rgba(165, 200, 248, ${0.07 + Math.max(0, zElev) * 0.03})`;
        dg.fillRect(rx * 0.52, py0, rx * 0.42, ph * 0.38);

        // 木板接缝（错开位置）
        const jointX = rx * (0.22 + ((pIdx * 0.41) % 0.52));
        dg.strokeStyle = "#04060c";
        dg.lineWidth = 1.9;
        dg.beginPath(); dg.moveTo(jointX, py0 - 4); dg.lineTo(jointX + 1.4, py1 + 4); dg.stroke();
        // 接缝两侧微翘边缘高光
        dg.strokeStyle = "rgba(170, 200, 240, 0.16)";
        dg.lineWidth = 0.9;
        dg.beginPath(); dg.moveTo(jointX + 2.3, py0 - 4); dg.lineTo(jointX + 3.4, py1 + 4); dg.stroke();

        // 铁钉与沿木纹扩散的铁锈晕迹
        [jointX - 8, jointX + 9, rx - 15].forEach((nx, nIdx) => {
          if (nx < 8 || nx > rx - 4) return;
          const nyBase = py0 + ph * (nIdx === 2 ? 0.32 : 0.28) + (dr() - 0.5) * 1.8;
          [nyBase, nyBase + ph * 0.42].forEach(ny => {
            const nr = 1.9 + tMid * 0.95;
            // 沿木纹横向渗出的深褐与红棕锈斑
            const rustG = dg.createRadialGradient(nx, ny, 0.4, nx, ny, nr * 4.4);
            rustG.addColorStop(0, "rgba(112, 46, 18, 0.62)");
            rustG.addColorStop(0.42, "rgba(86, 36, 16, 0.34)");
            rustG.addColorStop(1, "rgba(42, 20, 12, 0)");
            dg.save();
            dg.translate(nx, ny);
            dg.scale(2.2, 0.92);
            dg.fillStyle = rustG;
            dg.beginPath(); dg.arc(0, 0, nr * 2.2, 0, Math.PI * 2); dg.fill();
            dg.restore();

            // 钉帽坑影 + 锈蚀铁钉本体 + 面向马灯/月光的一侧微亮边
            dg.fillStyle = "#171112";
            dg.beginPath(); dg.arc(nx, ny, nr * 1.15, 0, Math.PI * 2); dg.fill();
            dg.fillStyle = "#4e2919";
            dg.beginPath(); dg.arc(nx - 0.2, ny - 0.2, nr * 0.86, 0, Math.PI * 2); dg.fill();
            const towardLan = nx < lanPos.x ? 0.5 : -0.5;
            dg.fillStyle = Math.abs(nx - lanPos.x) < 240 ? "rgba(255, 192, 126, 0.44)" : "rgba(195, 215, 245, 0.30)";
            dg.beginPath(); dg.arc(nx + towardLan, ny - 0.5, nr * 0.45, 0, Math.PI * 2); dg.fill();
          });
        });

        // 错落木板的亮沿（靠近马灯时带暖金反光，否则冷月银）
        if (pIdx === 0 || zElev > 0.25) {
          const edgeAlpha = pIdx === 0 ? 0.46 : 0.24;
          dg.strokeStyle = `rgba(182, 212, 255, ${edgeAlpha})`;
          dg.lineWidth = pIdx === 0 ? 1.5 : 1.05;
          dg.beginPath();
          dg.moveTo(0, py0 + 0.8 - zElev * 0.45);
          dg.lineTo(rx, py0 + tilt + 0.8 - zElev * 0.45);
          dg.stroke();
        }
        dg.restore();
      });

      // 码头右端头系缆老木桩 + 右下方湖面木桩倒影
      {
        const px = rightEdgeTop - (mobile ? 8 : 12), py = dTop + 8;
        const pw = mobile ? 16 : 22, ph = mobile ? 48 : 62;
        const pRefG = dg.createLinearGradient(px, py + 8, px + 26, py + 38);
        pRefG.addColorStop(0, "rgba(5, 9, 18, 0.65)");
        pRefG.addColorStop(1, "rgba(5, 9, 18, 0)");
        dg.fillStyle = pRefG;
        dg.beginPath();
        dg.ellipse(px + 14, py + 22, pw * 0.9, 12, 0.38, 0, Math.PI * 2);
        dg.fill();

        dg.fillStyle = "rgba(3, 6, 12, 0.75)";
        dg.beginPath(); dg.ellipse(px, py + 8, pw * 0.9, 6, 0, 0, Math.PI * 2); dg.fill();
        const pg = dg.createLinearGradient(px - pw * 0.5, py, px + pw * 0.5, py);
        pg.addColorStop(0, "#4c382a");
        pg.addColorStop(0.45, "#232d42");
        pg.addColorStop(0.85, "#111726");
        pg.addColorStop(1, "#5c76a3");
        dg.fillStyle = pg;
        dg.beginPath();
        dg.roundRect ? dg.roundRect(px - pw * 0.5, py - ph, pw, ph + 10, 3) : dg.rect(px - pw * 0.5, py - ph, pw, ph + 10);
        dg.fill();
        dg.strokeStyle = "rgba(5, 8, 16, 0.55)";
        dg.lineWidth = 1;
        for (let k = -1; k <= 1; k++) {
          dg.beginPath(); dg.moveTo(px + k * pw * 0.22, py - ph + 6); dg.lineTo(px + k * pw * 0.24, py + 4); dg.stroke();
        }
        dg.fillStyle = "#313e58";
        dg.beginPath(); dg.ellipse(px, py - ph, pw * 0.5, pw * 0.2, 0, 0, Math.PI * 2); dg.fill();
        dg.strokeStyle = "rgba(190, 212, 248, 0.42)";
        dg.lineWidth = 1;
        dg.stroke();
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const ry = py - ph * 0.48 + rIdx * 4.5;
          dg.strokeStyle = "#4b3b2d";
          dg.lineWidth = 3.2;
          dg.beginPath(); dg.ellipse(px, ry, pw * 0.56, 3.2, 0.08, -0.2, Math.PI * 1.15); dg.stroke();
          dg.strokeStyle = "rgba(218, 186, 146, 0.35)";
          dg.lineWidth = 1;
          dg.beginPath(); dg.ellipse(px, ry - 0.8, pw * 0.54, 2.8, 0.08, Math.PI * 0.55, Math.PI * 1.1); dg.stroke();
        }
      }

      // 马灯暖光池 + 潮湿木板镜面反光（随每块木板高低和木纹产生断裂亮斑）
      dg.save();
      dg.beginPath();
      dg.moveTo(-4, dTop);
      dg.lineTo(rightEdgeTop + 6, dTop);
      dg.lineTo(rightEdgeBot + 6, dockH);
      dg.lineTo(-4, dockH);
      dg.closePath();
      dg.clip();
      dg.globalCompositeOperation = "lighter";
      const glowR = mobile ? 148 : 245;
      dg.save();
      dg.translate(lanPos.x, lanLocalY + 6);
      dg.scale(1, 0.44);
      const wGlow = dg.createRadialGradient(0, 0, 4, 0, 0, glowR);
      wGlow.addColorStop(0, "rgba(255, 178, 80, 0.52)");
      wGlow.addColorStop(0.28, "rgba(242, 140, 52, 0.30)");
      wGlow.addColorStop(0.62, "rgba(210, 96, 30, 0.10)");
      wGlow.addColorStop(1, "rgba(210, 96, 30, 0)");
      dg.fillStyle = wGlow;
      dg.beginPath(); dg.arc(0, 0, glowR, 0, Math.PI * 2); dg.fill();
      dg.restore();

      // 潮湿木板受马灯照亮的镜面反光条纹（湿润水膜反射出清晰的断续琥珀金亮线 + 板缘亮沿）
      plankBounds.forEach((pl, pIdx) => {
        const pyMid = (pl.py0 + pl.py1) * 0.5 - pl.zElev * 0.45;
        const dy = pyMid - lanLocalY;
        if (dy < -12 || dy > glowR * 0.60) return;
        const ph = pl.py1 - pl.py0;
        const falloff = Math.exp(-(dy * dy) / (glowR * glowR * 0.14));
        const halfSpan = (mobile ? 56 : 108) * (0.58 + (dy / (glowR * 0.55)) * 0.92);
        // 板上湿润高光条（沿木纹微碎裂）
        const wetG = dg.createLinearGradient(lanPos.x - halfSpan, pyMid, lanPos.x + halfSpan, pyMid);
        wetG.addColorStop(0, "rgba(255, 175, 78, 0)");
        wetG.addColorStop(0.28, `rgba(255, 192, 102, ${0.24 * falloff})`);
        wetG.addColorStop(0.5, `rgba(255, 234, 174, ${0.46 * falloff})`);
        wetG.addColorStop(0.72, `rgba(255, 192, 102, ${0.24 * falloff})`);
        wetG.addColorStop(1, "rgba(255, 175, 78, 0)");
        dg.fillStyle = wetG;
        dg.fillRect(lanPos.x - halfSpan, pl.py0 + 1.2, halfSpan * 2, ph * 0.62);

        // 潮湿木纹镜面碎光斑（窄而锐利的水面高光丝）
        for (let sIdx = 0; sIdx < 3; sIdx++) {
          const sy = pl.py0 + ph * (0.24 + sIdx * 0.24) - pl.zElev * 0.45;
          const sw = halfSpan * (0.34 + ((pIdx + sIdx) % 3) * 0.22);
          const sx = lanPos.x + ((sIdx - 1) * 24) + (pIdx % 2 === 0 ? 8 : -8);
          const sg = dg.createLinearGradient(sx - sw, sy, sx + sw, sy);
          sg.addColorStop(0, "rgba(255, 232, 172, 0)");
          sg.addColorStop(0.5, `rgba(255, 240, 198, ${(0.42 - sIdx * 0.08) * falloff})`);
          sg.addColorStop(1, "rgba(255, 232, 172, 0)");
          dg.strokeStyle = sg;
          dg.lineWidth = 1.25 + (pIdx & 1) * 0.4;
          dg.beginPath(); dg.moveTo(sx - sw, sy); dg.lineTo(sx + sw, sy); dg.stroke();
        }

        // 突出木板湿润倒角亮沿
        dg.strokeStyle = `rgba(255, 224, 152, ${(0.38 + (pIdx & 1) * 0.16) * falloff})`;
        dg.lineWidth = 1.35;
        dg.beginPath();
        dg.moveTo(lanPos.x - halfSpan * 0.82, pl.py0 + 1 - pl.zElev * 0.45);
        dg.lineTo(lanPos.x + halfSpan * 0.82, pl.py0 + 1 + pl.tilt * 0.35 - pl.zElev * 0.45);
        dg.stroke();
      });
      dg.restore();

      this.dock = dockCv;
      this.dockTop = dockTop;
      this.dockH = dockH;

      // 8. 前景分簇芦苇与香蒲
      const rScale = mobile ? 0.65 : 1.0;
      const rSpecs = [
        { seed: 61, x: L + SW * 0.03, y: H + 8, w: 150 * rScale, h: 195 * rScale, cnt: 22, lean: 1, warm: false, freq: 0.72, ph: 0.2, amp: 0.022 },
        { seed: 62, x: L + SW * 0.11, y: H + 12, w: 120 * rScale, h: 145 * rScale, cnt: 16, lean: 0.6, warm: true, freq: 0.95, ph: 1.8, amp: 0.018 },
        { seed: 63, x: rightEdgeTop + 14 * rScale, y: this.dockY + 46 * rScale, w: 96 * rScale, h: 120 * rScale, cnt: 12, lean: 0.5, warm: false, freq: 1.05, ph: 2.7, amp: 0.016 },
        { seed: 64, x: R - SW * 0.04, y: H + 10, w: 160 * rScale, h: 210 * rScale, cnt: 24, lean: -1, warm: false, freq: 0.78, ph: 4.1, amp: 0.024 },
        { seed: 65, x: R - SW * 0.12, y: H + 14, w: 115 * rScale, h: 150 * rScale, cnt: 14, lean: -0.7, warm: false, freq: 1.12, ph: 5.3, amp: 0.019 },
      ];
      this.reedClusters = rSpecs.map(sp => ({
        canvas: bakeReedCluster(sp.seed, sp.w, sp.h, sp.cnt, sp.lean, sp.warm, crispDpr),
        x: sp.x, y: sp.y, w: sp.w, h: sp.h, freq: sp.freq, ph: sp.ph, amp: sp.amp,
      }));
    },

    spawn(idea) {
      this.angler=null; this.label("抛竿");
      this.site=this.pickWater(LP.stage.safe.r*.56,this.eye.horizon+LP.stage.H*.18,LP.stage);
      this.camera(LP.stage,0);
      const f = this.floatAt;
      const { W } = LP.stage;
      const L = LP.stage.safe.l, SW = Math.max(240, LP.stage.safe.r - L);
      for (const old of this.carriers) {
        if (!old.alive || old.superseded) continue;
        old.superseded = true;
        old.retreatT = 0;
        const slot = ((this._retreatSlot = (this._retreatSlot || 0) + 1) % 3);
        old.retreatTargetX = L + SW * (0.20 + slot * 0.06);
        old.startX = old.fx != null ? old.fx : f.x - (W < 760 ? 32 : 54);
        old.startY = old.fy != null ? old.fy : f.y + 8;
        old.fx = old.startX;
        old.fy = old.startY;
        old.wasInAir = old.phase === "hoist" || old.phase === "hold" || (old.phase === "release" && old.startY < f.y - 6);
        old.splashed = !old.wasInAir;
      }
      const c = {
        idea,
        alive: true,
        revealed: false,
        x: f.x,
        y: f.y,
        r: 56,
        t: 0,
        phase: "nibble",
        fx: null,
        fy: null,
        swing: 0,
        alpha: 1,
        color: (LP.TYPES[idea.type] || LP.TYPES.chance).color,
      };
      this.carriers.push(c);
      return c;
    },

    ripple(x, y, max, col, multi = false) {
      this.ripples.push({ x, y, r: 2, max, a: 1, col: col || "#cfe0ff" });
      if (multi) this.ripples.push({ x, y, r: 1, max: max * 0.66, a: 0.85, col: "#f0f5ff" });
    },

    splash(x, y, col, n = 12) {
      for (let i = 0; i < n; i++) {
        const a = -Math.PI * (0.14 + Math.random() * 0.72), sp = 45 + Math.random() * 125;
        this.splashes.push({
          x: x + (Math.random() - 0.5) * 18,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 1,
          dec: 1.35 + Math.random() * 0.75,
          sz: 1.8 + Math.random() * 2.2,
          col,
        });
      }
    },

    update(dt, t, S, raw) {
      this.camera(S,dt);
      this.afterTimer=Math.max(0,this.afterTimer-dt);
      if(S.view.parked){dt=0;raw=0;}
      const { W, H } = S, f = this.floatAt;
      const mobile = W < 760;
      const L = S.safe.l, SW = Math.max(240, S.safe.r - L);

      for (const p of this.ripples) {
        p.r += dt * (22 + p.max * 0.28);
        p.a = 1 - p.r / p.max;
      }
      this.ripples = this.ripples.filter(p => p.a > 0);

      for (const sp of this.splashes) {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 290 * dt;
        sp.life -= sp.dec * dt;
      }
      this.splashes = this.splashes.filter(sp => sp.life > 0);

      const waterHitY = f.y;
      for (const dr of this.drips) {
        dr.vy += 320 * dt;
        dr.x += dr.vx * dt;
        dr.y += dr.vy * dt;
        if (dr.y >= dr.targetY) {
          dr.dead = true;
          this.ripple(dr.x, dr.targetY, 26, dr.col);
        }
      }
      this.drips = this.drips.filter(dr => !dr.dead);

      if (!S.reduceMotion || Math.random() < 0.35) {
        this._steamT = (this._steamT || 0) + dt;
        if (this._steamT > (S.reduceMotion ? 0.5 : 0.16)) {
          this._steamT = 0;
          const tp = this.propPos.thermos;
          this.steam.push({
            x: tp.x + (Math.random() - 0.5) * 4,
            y: tp.y - 45 * tp.sc,
            vx: -3 + Math.random() * 5,
            vy: -(12 + Math.random() * 9),
            life: 1,
            dec: 0.45 + Math.random() * 0.18,
            r: 7 + Math.random() * 5,
            ph: Math.random() * 6,
          });
        }
        this._smokeT = (this._smokeT || 0) + dt;
        if (this._smokeT > 0.5) {
          this._smokeT = 0;
          this.smoke.push({
            x: this.cabinX - (mobile ? 6 : 8),
            y: this.hy - (mobile ? 21 : 27),
            vx: 5 + Math.random() * 5,
            vy: -(6.5 + Math.random() * 4.5),
            life: 1,
            dec: 0.28 + Math.random() * 0.14,
            r: 5 + Math.random() * 3,
          });
        }
      }
      for (const st of this.steam) {
        st.x += (st.vx + Math.sin(t * 2.2 + st.ph) * 4.5) * dt;
        st.y += st.vy * dt;
        st.r += dt * 9.5;
        st.life -= st.dec * dt;
      }
      this.steam = this.steam.filter(st => st.life > 0);
      for (const sm of this.smoke) {
        sm.x += sm.vx * dt;
        sm.y += sm.vy * dt;
        sm.r += dt * 6;
        sm.life -= sm.dec * dt;
      }
      this.smoke = this.smoke.filter(sm => sm.life > 0);

      if ((this._rt = (this._rt || 0) + dt) > 2.5) {
        this._rt = 0;
        this.ripple(f.x, f.y + 2, 48, "#b7cef8");
      }
      this.nextRing -= dt;
      if (this.nextRing <= 0) {
        this.nextRing = U.rand(4.5, 8.8);
        const rx = L + SW * U.rand(0.14, 0.86);
        const ry = this.eye.horizon + (H - this.eye.horizon) * U.rand(0.10, 0.34);
        this.ripple(rx, ry, 34, "#8fb0e8");
      }

      const cdt = S.reduceMotion ? Math.max(dt, raw * 0.65) : dt;
      let targetBend = 0, targetLift = 0, targetSlack = 1, reelSpeed = 0;
      let bobX = f.x, bobY = f.y + Math.sin(t * 1.9) * 1.8;

      const active = this.angler || this.carriers.at(-1);
      for (const c of this.angler ? [this.angler] : this.carriers) {
        if (!c.alive) continue;
        c.t += cdt;
        if (c===this.angler && c.pull>0 && c.phase==="fight") {
          c.t += cdt*1.25;
          c.pull=Math.max(0,c.pull-cdt);
        }
        const col = c.color;
        if (c !== active) {
          // 前一个尚未走完的载体独立向左侧深水区落水潜游退场，绝不与新浮漂/新鱼重叠
          c.retreatT = (c.retreatT || 0) + cdt;
          const rt = c.retreatT;
          if (c.wasInAir && rt < 0.42) {
            const kk = U.easeInOut(rt / 0.42);
            c.fx = lerp(c.startX, c.retreatTargetX, kk);
            c.fy = lerp(c.startY, f.y + 12, kk);
            c.swimAng = lerp(-Math.PI * 0.5 + (c.swing || 0), Math.PI * 0.66, kk);
            c.alpha = 1;
          } else {
            const subT = c.wasInAir ? rt - 0.42 : rt;
            if (!c.splashed) {
              c.splashed = true;
              this.ripple(c.retreatTargetX, f.y, 64, col, true);
              this.splash(c.retreatTargetX, f.y, "#dceaff", 8);
            }
            const kk = clamp(subT / 0.72, 0, 1);
            c.fx = lerp(c.wasInAir ? c.retreatTargetX : c.startX, c.retreatTargetX - (mobile ? 48 : 86), U.easeOut(kk));
            c.fy = f.y + 22 + kk * (mobile ? 38 : 54);
            c.swimAng = Math.PI * 0.72; // 顺势斜扎入深水
            c.submergeClipY = f.y;
            c.alpha = (1 - smooth(kk)) * 0.74;
            if (kk >= 1) c.alive = false;
          }
          c.x = c.fx; c.y = c.fy;
          continue;
        }

        if (c.phase === "casting") {
          const u=clamp(c.t/.9,0,1);
          // 收竿后前甩，浮漂沿抛物线飞向选中的水面。
          const back=smooth(Math.min(1,u/.31)), cast=clamp((u-.31)/.69,0,1);
          targetLift=1.12*back*(1-smooth(Math.min(1,cast*2.8)));
          targetSlack=.18+cast*.58;
          targetBend=Math.sin(cast*6.28)*.71;
          const ax=lerp(c.startU*W,this.tip.x+.145*W,back);
          const ay=lerp(c.startV*H,this.tip.y+H*.056,back);
          bobX=lerp(ax,f.x,U.easeOut(cast));
          bobY=lerp(ay,f.y,cast)-Math.sin(cast*Math.PI)*H*.241;
          reelSpeed=-22*cast;
          if (u>=1) {
            c.t=0;c.phase="nibble";
            this.ripple(f.x,f.y,70,"#d7eeff",true);
            this.splash(f.x,f.y,"#adccf9",11);
            this.label("收回");
            S.emit("lakeSound","splash");
          }
        } else if (c.phase === "nibble") {
          const tap = Math.max(0, Math.sin(c.t * 17)) * (c.t < 1.2 ? 1 : 0.45);
          bobY = f.y + tap * 5.5;
          targetBend = tap * 0.09;
          if (Math.floor(c.t * 3.4) !== Math.floor((c.t - cdt) * 3.4)) this.ripple(f.x, f.y + 2, 34, col);
          c.x = bobX; c.y = bobY;
          if (c.t > (c.delay || 1.45)) {
            c.phase = "bite"; c.t = 0; this.ripple(f.x, f.y, 78, col, true);
            if (c===this.angler) {
              this.label("提竿",true);
              S.emit("lakeSound","bite");
            }
          }
        } else if (c.phase === "bite") {
          const k = Math.min(1, c.t / 0.72);
          bobY = f.y + k * 22;
          targetBend = 0.88 * k;
          targetSlack = 1 - k;
          c.x = bobX; c.y = bobY;
          if (c===this.angler) {
            bobY+=Math.sin(c.t*14)*5;
            if (c.t>2.35) {
              this.afterText="鱼溜走了，再抛一次";
              this.afterTimer=2;
              this.label("抛竿");
              this.ripple(f.x,f.y,52,col,true);
              c.alive=false;
            }
          } else if (c.t > 0.72) {
            c.phase = "fight"; c.t = 0;
            c.fx = f.x; c.fy = f.y + 6;
            this.splash(c.fx, c.fy, col, 16);
            this.ripple(c.fx, c.fy, 98, col, true);
          }
        } else if (c.phase === "fight") {
          const T = 1.85, k = Math.min(1, c.t / T);
          const pullX = lerp(f.x, L + SW * 0.56, smooth(k));
          const thrash = Math.sin(c.t * 18) * (mobile ? 14 : 22) * (1 - k * 0.42);
          c.fx = pullX + thrash;
          c.fy = f.y + 4 - Math.abs(Math.sin(c.t * 13)) * 11;
          bobX = c.fx; bobY = c.fy - 10;
          targetLift = smooth(k) * 0.84;
          targetBend = 1.04 - k * 0.16 + Math.sin(c.t * 19) * 0.09;
          targetSlack = 0;
          reelSpeed = 16;
          if (Math.floor(c.t * 6.5) !== Math.floor((c.t - cdt) * 6.5)) {
            this.splash(c.fx, f.y, col, 7);
            this.ripple(c.fx, f.y, 68, col);
          }
          c.x = c.fx; c.y = c.fy;
          if (k >= 1) {
            c.phase = "hoist"; c.t = 0;
            if (c===this.angler) {this.label("上钩");S.emit("lakeSound","splash");}
            c.startX = c.fx; c.startY = f.y;
            this.splash(c.fx, f.y, "#e8f2ff", 14);
          }
        } else if (c.phase === "hoist") {
          const T = 1.2, k = U.easeOut(Math.min(1, c.t / T));
          targetLift = 1.0;
          targetBend = 0.64 - k * 0.16;
          targetSlack = 0;
          reelSpeed = (1 - k) * 11;
          const tipCur = this.calcTip(targetLift, targetBend, t);
          const hangX = tipCur.x - (mobile ? 48 : 16);
          const hangY = mobile
            ? clamp(tipCur.y + H * 0.215, this.eye.horizon + 22, this.eye.horizon + (H - this.eye.horizon) * 0.28)
            : clamp(tipCur.y + H * 0.245, this.eye.horizon + 8, this.eye.horizon + (H - this.eye.horizon) * 0.14);
          c.fx = lerp(c.startX, hangX, k);
          c.fy = lerp(c.startY, hangY, k);
          c.swing = Math.sin(t * 4.2) * 0.11 * (1 - k * 0.35);
          bobX = c.fx; bobY = c.fy - (mobile ? 80 : 98);
          c.x = c.fx; c.y = c.fy;
          c.r = mobile ? 56 : 70;
          if (!c.revealed && k > .56) {
            if (c===this.angler) {
              c.revealed=true;
              S.burst(c.x,c.y,"#ffdda0",17);
              S.emit("lakeSound","win");
            } else S.reveal(c);
          }
          if (k >= 1) { c.phase = "hold"; c.t = 0; if (c===this.angler) this.label("放生"); }
        } else if (c.phase === "hold") {
          targetLift = 1.0;
          targetBend = 0.46 + Math.sin(t * 3.4) * 0.03;
          targetSlack = 0;
          const tipCur = this.calcTip(this.rodLift, this.rodBend, t);
          c.fx = tipCur.x - (mobile ? 46 : 14) + Math.sin(t * 2.6) * 5;
          c.fy = mobile
            ? clamp(tipCur.y + H * 0.215, this.eye.horizon + 22, this.eye.horizon + (H - this.eye.horizon) * 0.28)
            : clamp(tipCur.y + H * 0.245, this.eye.horizon + 8, this.eye.horizon + (H - this.eye.horizon) * 0.14);
          c.swing = Math.sin(t * 2.6) * 0.085;
          bobX = c.fx; bobY = c.fy - (mobile ? 80 : 98);
          c.x = c.fx; c.y = c.fy;
          if (Math.floor(c.t * 3.2) !== Math.floor((c.t - cdt) * 3.2)) {
            this.drips.push({
              x: c.fx + (Math.random() - 0.5) * 10,
              y: c.fy + (mobile ? 60 : 76),
              vx: (Math.random() - 0.5) * 8,
              vy: 28,
              targetY: waterHitY + (Math.random() - 0.5) * 14,
              col,
            });
          }
          if (c.t > 2.6) { if (c===this.angler) this.label("放生中"); c.phase = "release"; c.t = 0; c.startX = c.fx; c.startY = c.fy; c.unhooked = false; }
        } else if (c.phase === "release") {
          const T = 1.5, k = Math.min(1, c.t / T);
          if (k < 0.46) {
            const kk = U.easeInOut(k / 0.46);
            targetLift = 1 - kk * 0.62;
            targetBend = 0.36 * (1 - kk);
            targetSlack = 0;
            c.fx = lerp(c.startX, f.x * 0.32 + c.startX * 0.68, kk);
            c.fy = lerp(c.startY, f.y + 4, kk);
            c.swing = lerp(c.swing || 0, 0.32, kk);
            c.alpha = 1;
            bobX = c.fx; bobY = c.fy - 36;
          } else {
            if (!c.unhooked) {
              c.unhooked = true;
              c.dropX = c.fx;
              c.dropY = c.fy;
              this.ripple(c.dropX, f.y, 78, col, true);
              this.splash(c.dropX, f.y, "#dceaff", 12);
            }
            const kk = clamp((k - 0.46) / 0.54, 0, 1);
            const kkEase = U.easeOut(kk);
            targetLift = 0.38 * (1 - kkEase);
            targetBend = Math.sin(kkEase * Math.PI) * 0.24;
            targetSlack = kkEase;
            bobX = lerp(this.tip.x - 40, f.x, kkEase);
            bobY = lerp(this.tip.y + 42, f.y, kkEase) - Math.sin(kkEase * Math.PI) * H * 0.13;
            // 鱼脱钩后头朝左下扎入深水中，按水面裁切、染深水蓝并自然渐隐退场
            c.fx = c.dropX - kkEase * (mobile ? 48 : 78);
            c.fy = lerp(c.dropY, f.y + (mobile ? 52 : 68), kkEase);
            c.swimAng = lerp(-Math.PI * 0.5 + 0.32, Math.PI * 0.68, Math.min(1, kk * 1.6));
            c.submergeClipY = f.y;
            c.alpha = (1 - smooth(clamp((kk - 0.10) / 0.90, 0, 1))) * 0.72;
          }
          // 放生期间仍可点鱼回看点子，命中位置随鱼入水，不留在原来的悬停处。
          c.x = c.alpha > .02 ? c.fx : null; c.y = c.fy;
          if (k >= 1) { this.ripple(f.x, f.y, 62, "#cfe2ff"); this.cat.sulkT = 2.6; c.alive = false; }
        }
      }
      this.carriers = this.carriers.filter(c => c.alive);
      if (this.angler && !this.angler.alive) { this.angler=null; this.label("抛竿"); }

      const sub = Math.min(0.033, dt);
      this.rodBendVel += (145 * (targetBend - this.rodBend) - 16 * this.rodBendVel) * sub;
      this.rodBend = clamp(this.rodBend + this.rodBendVel * sub, -0.2, 1.35);
      this.rodLiftVel += (78 * (targetLift - this.rodLift) - 13 * this.rodLiftVel) * sub;
      this.rodLift = clamp(this.rodLift + this.rodLiftVel * sub, 0, 1.15);
      this.lineSlack += (targetSlack - this.lineSlack) * Math.min(1, dt * 8);
      this.reelAngle += reelSpeed * dt;

      this.bobX = bobX;
      this.bobY = bobY;

      this.updateCat(dt, t, active);
    },

    updateCat(dt, t, active) {
      const cat = this.cat;
      if (!cat) return;
      const phase = active && !active.superseded ? active.phase : null;
      if (cat.sulkT > 0) cat.sulkT = Math.max(0, cat.sulkT - dt);

      let tCrouch = 0, tReach = 0, tFlop = 0, tYawn = 0, tLick = 0, tEar = 0;
      let targetX = this.bobX, targetY = this.bobY;

      if (phase === "nibble") {
        tCrouch = 0.34;
        tEar = 0.72;
        cat.sulkT = 0;
      } else if (phase === "bite" || phase === "fight") {
        tCrouch = 1.0;
        tEar = 1.0;
        cat.sulkT = 0;
        if (active.fx != null) { targetX = active.fx; targetY = active.fy; }
      } else if (phase === "hoist" || phase === "hold") {
        tReach = 1.0;
        tEar = 0.92;
        cat.sulkT = 0;
        if (active.fx != null) { targetX = active.fx; targetY = active.fy; }
      } else if (phase === "release" || cat.sulkT > 0) {
        tFlop = 1.0;
        tEar = -0.88;
        targetX = this.floatAt.x; targetY = this.floatAt.y + 8;
      } else {
        // 平时：盯浮漂、偶尔打哈欠、偶尔舔爪子
        cat.idleCycle = (cat.idleCycle + dt) % 13.5;
        const cyc = cat.idleCycle;
        if (cyc > 3.2 && cyc < 5.0) {
          tYawn = Math.sin(((cyc - 3.2) / 1.8) * Math.PI);
          tEar = -0.25 * tYawn;
        } else if (cyc > 8.6 && cyc < 11.2) {
          tLick = Math.sin(((cyc - 8.6) / 2.6) * Math.PI);
          tLick = clamp(tLick * 1.45, 0, 1);
        }
      }

      if (cat.pet>0) {
        cat.pet=Math.max(0,cat.pet-dt);
        tCrouch=0; tFlop=0; tReach=.75*Math.sin(cat.pet*Math.PI/1.8);
        tEar=.92; targetX=this.eye.cx;targetY=this.eye.horizon;
      }

      const blend = (cur, tgt, spd) => cur + (tgt - cur) * Math.min(1, dt * spd);
      cat.crouch = blend(cat.crouch, tCrouch, 7.5);
      cat.reach = blend(cat.reach, tReach, 8.2);
      cat.flop = blend(cat.flop, tFlop, 5.6);
      cat.yawn = blend(cat.yawn, tYawn, 9.5);
      cat.lick = blend(cat.lick, tLick, 8.0);
      cat.earAlert = blend(cat.earAlert, tEar, 8.5);

      const cp = this.propPos.cat, contact=this.project(cp.x,cp.y);
      const dx = targetX - contact.x, dy = targetY - (contact.y - 36 * cp.sc*contact.k);
      const ang = Math.atan2(dy, Math.max(40, dx));
      cat.lookX = blend(cat.lookX, clamp(dx / 240, -0.4, 1.0), 7);
      cat.lookY = blend(cat.lookY, clamp(ang, -0.68, 0.32), 7);

      const tailSpd = 1.5 + cat.crouch * 4.5 + cat.reach * 2.8 - cat.flop * 0.9;
      cat.tailPhase += dt * tailSpd;
      cat.wigglePhase += dt * (cat.crouch > 0.45 ? 16.5 : 3.0);

      cat.blinkTimer -= dt;
      if (cat.blinkTimer <= 0) cat.blinkTimer = 2.8 + Math.random() * 3.4;
      const bWin = cat.blinkTimer < 0.16 ? Math.sin((cat.blinkTimer / 0.16) * Math.PI) : 0;
      cat.blink = Math.max(bWin, cat.yawn * 0.92,cat.pet>.55?.97:0);
    },

    calcTip(lift, bend, t) {
      const { W, H } = LP.stage;
      const mobile = W < 760;
      const idleSway = Math.sin(t * 0.95) * 2.1;
      return {
        x: this.tip.x + this.rodAim - bend * (mobile ? 14 : 18) + lift * W * (this.angler?.phase==="casting"?.16:.025),
        y: this.tip.y - lift * H * (this.angler?.phase==="casting"?.21:.085) + bend * H * 0.056 + idleSway - LP.stage.view.throttle*H*.032,
      };
    },

    draw(g, S) {
      const { W,H }=this.world, t=S.t, hy=this.hy, deep=H-hy;
      const mobile=S.W<760;
      const e=this.eye;
      g.save();
      g.translate(e.cx-e.pivot,e.horizon-hy);

      // 1. 天空与闪烁星光
      g.drawImage(this.sky, 0, 0, W, hy + 2);
      for (const st of this.twinkleStars) {
        const tw = 0.55 + 0.45 * Math.sin(t * st.sp + st.ph);
        g.fillStyle = U.rgba(st.col, st.a * tw * 0.9);
        g.fillRect(st.x, st.y, st.sz, st.sz);
      }

      // 2. 满月光晕 + 发光满月盘面 + 银边薄云
      U.glow(g, this.mx, this.my, this.mr * 9.8, "#7498ed", 0.22);
      U.glow(g, this.mx, this.my, this.mr * 4.0, "#e6eeff", 0.36);
      const msp = this._moonSprite;
      g.drawImage(msp.canvas, this.mx - msp.offset, this.my - msp.offset, msp.size, msp.size);

      for (const cl of this.clouds) {
        const cx = ((cl.baseX + t * cl.speed) % (W + cl.w)) - cl.w * 0.25;
        g.save();
        g.globalAlpha = 0.76;
        g.drawImage(cl.canvas, cx, cl.y, cl.w, cl.h);
        g.restore();
      }

      // 3. 远山、近岸松林、小木屋及柔和炊烟 + 左上角问候区柔和暗雾
      g.drawImage(this.mountains, 0, hy - this.mountainsH + 2, W, this.mountainsH);
      g.translate(-e.side*.047,0);
      g.drawImage(this.shore, 0, hy - this.shoreH, W, this.shoreH);
      if (this.greetVignette) {
        g.drawImage(this.greetVignette.canvas, 0, 0, this.greetVignette.w, this.greetVignette.h);
      }

      if (this.smoke.length) {
        g.save();
        for (const sm of this.smoke) {
          g.globalAlpha = sm.life * 0.14;
          g.drawImage(WISP_SPRITE, sm.x - sm.r, sm.y - sm.r, sm.r * 2, sm.r * 2);
        }
        g.restore();
      }
      const winFlick = 0.85 + 0.15 * Math.sin(t * 2.2) * Math.cos(t * 5.3);
      U.glow(g, this.cabinX, this.cabinY, mobile ? 14 : 18, "#ffb95e", 0.28 * winFlick);

      // 4. 透视湖面与连续柔和波纹倒影（零重叠逐行偏移后单次双线性放大合成，消除扫描线条纹）
      g.drawImage(this.water, 0, hy, W, deep);
      const ref = this.reflBuffer, refH = this.reflH;
      const work = this._reflWork, wg = this._reflWorkG;
      if (work && wg) {
        const rw = work.width, rh = work.height;
        wg.clearRect(0, 0, rw, rh);
        for (let py = 0; py < rh; py++) {
          const d = py / Math.max(1, rh - 1);
          const amp = 0.6 + d * 5.5;
          const wave = Math.sin(py * 0.44 - t * 2.1) * 0.58 + Math.sin(py * 0.19 + t * 1.35) * 0.42;
          const sx = this._reflPad - wave * amp;
          wg.drawImage(ref, sx, py, rw, 1, 0, py, rw, 1);
        }
        g.drawImage(work, 0, hy, W, refH);
      }

      // 4.5 中景元素：远岸芦苇荡、几盏渔火与摇曳倒影、停泊小木船与水影
      if (this._midReeds) {
        g.drawImage(this._midReeds, this.midReedPos.x, this.midReedPos.y, this._midReedsW, this._midReedsH);
      }
      if (this.fishingLights) {
        for (const fl of this.fishingLights) {
          const lf = 0.82 + 0.18 * Math.sin(t * 3.1 + fl.ph) * Math.cos(t * 6.7 + fl.ph);
          if (fl.boat) {
            g.fillStyle = "#080e1c";
            g.beginPath();
            g.moveTo(fl.x - 12, fl.y);
            g.quadraticCurveTo(fl.x, fl.y + 3.5, fl.x + 13, fl.y - 1);
            g.lineTo(fl.x + 10, fl.y + 3);
            g.lineTo(fl.x - 10, fl.y + 3);
            g.closePath();
            g.fill();
            g.strokeStyle = "rgba(150, 180, 224, 0.24)";
            g.lineWidth = 0.7;
            g.beginPath(); g.moveTo(fl.x - 7, fl.y); g.lineTo(fl.x - 7, fl.y - 6); g.stroke();
          } else {
            g.strokeStyle = "#0b1222";
            g.lineWidth = 1.2;
            g.beginPath(); g.moveTo(fl.x, fl.y + 2); g.lineTo(fl.x, fl.y - 6); g.stroke();
          }
          const lx = fl.boat ? fl.x - 7 : fl.x, ly = fl.y - 6.5;
          g.save();
          g.globalCompositeOperation = "lighter";
          U.glow(g, lx, ly, (mobile ? 11 : 15) * lf, "#ff993b", 0.42 * lf, 0.22);
          g.fillStyle = `rgba(255, 225, 168, ${0.9 * lf})`;
          g.beginPath(); g.arc(lx, ly, 1.5, 0, Math.PI * 2); g.fill();
          const fSteps = 9;
          for (let i = 0; i < fSteps; i++) {
            const u = i / fSteps;
            const wy = fl.y + 4 + Math.pow(u, 1.15) * (mobile ? 28 : 42);
            const wa = (0.34 - u * 0.30) * (0.65 + 0.35 * Math.sin(t * 3.4 + i * 1.4 + fl.ph)) * lf;
            if (wa <= 0.01) continue;
            const wx = lx + Math.sin(t * 2.5 + i * 0.9 + fl.ph) * (1.0 + u * 3.5);
            g.fillStyle = `rgba(255, 168, 72, ${wa})`;
            g.fillRect(wx - 1.8 - u * 1.4, wy, 3.6 + u * 2.8, 1.1 + u * 0.5);
          }
          g.restore();
        }
      }
      if (this._boat && this.boatPos) {
        const bp = this.boatPos, bt = this._boat, p=this.boatCamera;
        g.save();
        g.translate(p.x - e.cx + e.pivot+e.side*.047,p.y-e.horizon+hy);
        g.scale(p.k,p.k); g.translate(-bp.x,-bp.y);
        const bw = bt.w * bp.sc, bh = bt.h * bp.sc;
        const bob = Math.sin(t * 1.35) * 1.4;
        const tilt = Math.sin(t * 1.05 + 0.7) * 0.018;
        const waterLineY = bp.y;
        const boatTopY = waterLineY - bt.wl * bp.sc + bob;
        // 船影（水波横向柔摆）
        g.save();
        g.globalAlpha = 0.65;
        g.drawImage(bt.refl, bp.x - bw * 0.5 + Math.sin(t * 1.8) * 1.8, boatTopY + 2, bw, bh);
        g.restore();
        // 船身本尊
        g.save();
        g.translate(bp.x, waterLineY + bob);
        g.rotate(tilt);
        g.drawImage(bt.canvas, -bw * 0.5, -bt.wl * bp.sc, bw, bh);
        g.restore();
        g.restore();
      }

      // 对岸小木屋细腻的暖金水柱倒影
      const colSteps = mobile ? 20 : 28;
      g.save();
      g.globalCompositeOperation = "lighter";
      for (let i = 0; i < colSteps; i++) {
        const u = i / colSteps;
        const wy = hy + 3 + Math.pow(u, 1.15) * (mobile ? 80 : 120);
        const wa = (0.36 - u * 0.32) * (0.7 + 0.3 * Math.sin(t * 2.9 + i * 1.15)) * winFlick;
        if (wa <= 0.01) continue;
        const wx = this.cabinX + Math.sin(t * 2.3 + i * 0.85) * (1.8 + u * 7);
        const ww = 5 + Math.sin(t * 3.4 + i * 1.7) * 3.5 + u * 6;
        g.fillStyle = `rgba(255, 186, 94, ${wa})`;
        g.fillRect(wx - ww * 0.5, wy, ww, 1.2 + u * 0.8);
      }
      g.restore();

      // 5. 全湖面波纹起伏高光 + 更宽更亮的月光碎银路
      g.save();
      g.globalCompositeOperation = "lighter";
      // 宽广月光路水底银辉
      U.glow(g, this.mx, hy + deep * 0.25, this.mr * 5.2, "#9cbfff", 0.22);
      U.glow(g, this.mx, hy + deep * 0.58, this.mr * 6.8, "#7da6f2", 0.14);

      // 全湖面行波波峰（靠月光在波峰上的高光表现起伏）
      for (const wc of this.waveCrests) {
        const y = hy + 6 + wc.d * deep * 0.90;
        const swell = Math.sin(wc.x * 0.015 + wc.d * 19 - t * wc.sp + wc.ph);
        const crestA = Math.max(0, swell) * wc.bright * (0.42 + wc.d * 0.30);
        if (crestA < 0.04) continue;
        const moonProx = Math.exp(-Math.pow((wc.x - this.mx) / (W * 0.52), 2));
        g.globalAlpha = Math.min(0.88, crestA * (0.62 + moonProx * 0.68));
        g.drawImage(WAVE_CREST, wc.x - wc.w * 0.5 + Math.sin(t * 0.9 + wc.ph) * 4, y - wc.h * 0.5, wc.w, wc.h);
      }

      // 500 颗碎银烁点（从月亮正下方铺到近处，近处更大更散）
      for (const gl of this.glints) {
        const y = hy + 4 + gl.d * deep * 0.92;
        const waveBeat = Math.sin(t * gl.sp + gl.ph) * 0.60 + Math.sin(t * gl.sp * 1.65 - gl.d * 16) * 0.40;
        const a = Math.max(0, waveBeat) * (0.98 - gl.d * 0.28);
        if (a < 0.04) continue;
        const gx = this.mx + gl.dx + Math.sin(t * 1.45 + gl.ph) * (2.5 + gl.d * 11);
        g.globalAlpha = Math.min(1, a);
        const spr = gl.spark ? GLINT_SPARK : (gl.warm ? GLINT_WARM : GLINT_SILVER);
        g.drawImage(spr, gx - gl.w * 0.5, y - gl.h * 0.5, gl.w, gl.h);
      }
      g.restore();

      // 6. 水面薄雾（3 层缓缓流动，岸边与近远水面清晰可见）
      for (const ms of this.mistStrips) {
        const mxOff = ((t * ms.speed) % ms.w + ms.w) % ms.w;
        const myPos = hy + ms.yOff;
        g.drawImage(ms.canvas, mxOff - ms.w * 0.4, myPos, ms.w, ms.h);
        g.drawImage(ms.canvas, mxOff - ms.w * 1.4, myPos, ms.w, ms.h);
      }

      g.restore();
      // 7. 透视压扁涟漪
      for (const p of this.ripples) {
        const persp = clamp(0.10 + ((p.y - hy) / Math.max(1, deep)) * 0.34, 0.09, 0.38);
        g.strokeStyle = U.rgba(p.col, p.a * 0.62);
        g.lineWidth = 1.1 + ((p.y - hy) / Math.max(1, deep)) * 0.85;
        g.beginPath(); g.ellipse(p.x, p.y, p.r, p.r * persp, 0, 0, Math.PI * 2); g.stroke();
      }

      // 8. 萤火虫
      g.save();
      g.translate(e.cx-e.pivot-e.side*.45,e.horizon-hy);
      g.globalCompositeOperation = "lighter";
      for (const fl of this.flies) {
        const pulse = Math.pow(Math.max(0, Math.sin(t * fl.sp + fl.ph)), 2.8);
        if (pulse < 0.04) continue;
        const fx = (fl.x * W + Math.sin(t * 0.42 + fl.ph) * fl.amp + W) % W;
        const fy = fl.y * H + Math.cos(t * 0.58 + fl.ph) * 7;
        if (fy > this.dockY + 4 && fx < this.dockRight) continue;
        U.glow(g, fx, fy, 8.5, "#d8ff7a", pulse * 0.68, 0.25);
      }
      g.restore();

      // 9. 木栈道与全套钓具 + 实时马灯潮湿木板反光 + 栈道上的猫咪 + 保温杯热气
      this.drawPier(g,S);
      const anchor=pos=>{
        const p=this.project(pos.x,pos.y);
        g.save(); g.translate(p.x,p.y);g.scale(p.k,p.k);g.translate(-pos.x,-pos.y);
      };
      const lan = this.propPos.lantern;
      anchor(lan);
      const flameX = lan.x, flameY = lan.y - 31 * lan.sc;
      const flick = 0.86 + 0.14 * Math.sin(t * 9.5) * Math.cos(t * 14.2);
      const swayF = Math.sin(t * 5.2) * 1.1;

      // 栈道湿板在火光跳动下的实时暖金光泽闪烁（水膜镜面碎光）
      g.save();
      g.globalCompositeOperation = "lighter";
      [0, 1, 2, 3, 4].forEach(wi => {
        const wy = lan.y + (mobile ? 8 : 11) + wi * (mobile ? 10 : 15);
        if (wy > H - 6) return;
        const ww = (mobile ? 46 : 82) + wi * 24;
        const wflick = (0.24 - wi * 0.036) * flick * (0.82 + 0.18 * Math.sin(t * 7.8 + wi * 1.7));
        g.globalAlpha = wflick;
        g.drawImage(GLINT_WARM, lan.x + swayF * 2.5 + (wi % 2 === 0 ? 6 : -6) - ww * 0.5, wy - 3.5, ww, 5.5 + wi * 1.3);
        if (wi < 3) {
          g.globalAlpha = wflick * 0.72;
          g.drawImage(GLINT_SPARK, lan.x + swayF * 1.8 - ww * 0.28, wy - 2, ww * 0.56, 3.8);
        }
      });
      g.globalAlpha=1;
      U.glow(g, flameX, flameY + 8, (mobile ? 120 : 195) * flick, "#ff9938", 0.30 * flick);
      U.glow(g, flameX, flameY, (mobile ? 42 : 60) * flick, "#ffcf75", 0.83 * flick, 0.2);
      g.fillStyle = `rgba(255, 166, 66, ${0.88 * flick})`;
      g.beginPath();
      g.moveTo(flameX - 3.6 * lan.sc, flameY + 4 * lan.sc);
      g.quadraticCurveTo(flameX - 4 * lan.sc, flameY - 4 * lan.sc, flameX + swayF, flameY - 10 * lan.sc * flick);
      g.quadraticCurveTo(flameX + 4 * lan.sc, flameY - 4 * lan.sc, flameX + 3.6 * lan.sc, flameY + 4 * lan.sc);
      g.closePath();
      g.fill();
      g.fillStyle = "#fff8dc";
      g.beginPath();
      g.ellipse(flameX + swayF * 0.4, flameY, 1.8 * lan.sc, 4.4 * lan.sc * flick, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();

      g.restore();
      if (this.steam.length) {
        anchor(this.propPos.thermos);
        for (const st of this.steam) {
          g.globalAlpha = st.life * 0.20;
          g.drawImage(WISP_SPRITE, st.x - st.r, st.y - st.r, st.r * 2, st.r * 2);
        }
        g.restore();
      }

      // 栈道上钓鱼人旁边的猫
      anchor(this.propPos.cat);
      this.drawCat(g,t,mobile,flick);
      if (this.cat.pet>0) {
        const p=this.propPos.cat;
        g.save();g.translate(p.x+21*p.sc,p.y-72*p.sc-(1.8-this.cat.pet)*20);
        g.globalAlpha=Math.min(1,this.cat.pet*1.5);
        U.glow(g,0,0,18,"#ff9d92",.5);
        g.fillStyle="#ffb6ab";g.beginPath();g.moveTo(0,7);
        g.bezierCurveTo(-2,4,-12,-2,-7,-7);g.quadraticCurveTo(-3,-9,0,-5);
        g.quadraticCurveTo(3,-9,7,-7);g.bezierCurveTo(12,-2,2,4,0,7);g.fill();
        g.restore();
      }
      g.restore();

      // 10. 鱼线、浮漂、大鱼载体与水影倒映
      const tip = this.calcTip(this.rodLift, this.rodBend, t);
      const active=this.angler || this.carriers.at(-1);
      const bobX = this.bobX, bobY = this.bobY;
      const inAir = active && (active.phase === "hoist" || active.phase === "hold" || (active.phase === "release" && !active.unhooked && active.fx != null));
      const hookX = active && !active.unhooked && active.fx != null ? active.fx : bobX;
      const hookY = active && !active.unhooked && active.fy != null ? active.fy : bobY - 24;

      const bobTopAttachY = inAir ? bobY - 24 : bobY - 26;
      g.strokeStyle = active && active.phase !== "nibble" ? "rgba(232, 244, 255, 0.78)" : "rgba(206, 224, 255, 0.42)";
      g.lineWidth = active && active.phase !== "nibble" ? 1.35 : 1.0;
      g.beginPath();
      g.moveTo(tip.x, tip.y);
      const midX = (tip.x + (inAir ? bobX : hookX)) * 0.5;
      const midY = (tip.y + bobTopAttachY) * 0.5 + this.lineSlack * 34;
      g.quadraticCurveTo(midX, midY, inAir ? bobX : hookX, bobTopAttachY);
      g.stroke();

      const bobCol = active ? active.color : "#6ff7a8";
      const bobGlow = active && active.phase === "bite" ? 0.35 : 1.0;
      if (inAir) {
        g.strokeStyle = "rgba(224, 240, 255, 0.76)";
        g.lineWidth = 1.15;
        g.beginPath(); g.moveTo(bobX, bobY + 9); g.lineTo(hookX, hookY - (mobile ? 42 : 52)); g.stroke();
      }
      g.fillStyle = "#162033";
      g.beginPath(); g.ellipse(bobX, bobY - 4, 3.2, 6.2, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#d95b4e";
      g.beginPath(); g.ellipse(bobX, bobY - 7, 2.5, 2.5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#d6e6ff";
      g.fillRect(bobX - 0.8, bobY + 1, 1.6, 8);
      g.save();
      g.globalCompositeOperation = "lighter";
      g.fillStyle = bobCol;
      g.fillRect(bobX - 1.4, bobY - 24, 2.8, 15);
      U.glow(g, bobX, bobY - 17, 24, bobCol, 0.78 * bobGlow, 0.25);
      if (!inAir) U.glow(g, bobX, bobY + 12, 20, bobCol, 0.34 * bobGlow);
      g.restore();

      // 悬鱼照亮下方水面：在湖水表面映出一抹柔和的类型色荡漾水光
      if (active && active.fx != null && (active.phase === "hoist" || active.phase === "hold")) {
        const waterHitY = this.floatAt.y;
        const reflY = Math.max(e.horizon + 22, waterHitY);
        g.save();
        g.globalCompositeOperation = "lighter";
        g.translate(active.fx, reflY);
        g.scale(1.6, 0.42);
        U.glow(g, 0, 0, mobile ? 36 : 48, active.color, 0.24);
        g.restore();
      }

      // 绘制所有仍在场且可见的鱼载体（含多载体交错退场的水下鱼）
      for (const c of this.angler?[this.angler]:this.carriers) {
        if (c.fx != null && (c.superseded || c.phase === "fight" || c.phase === "hoist" || c.phase === "hold" || c.phase === "release")) {
          this.drawFish(g, c, t, mobile);
        }
      }

      if (this.drips.length) {
        g.save();
        g.globalCompositeOperation = "lighter";
        for (const dr of this.drips) {
          g.fillStyle = "rgba(232, 244, 255, 0.85)";
          g.beginPath(); g.ellipse(dr.x, dr.y, 1.5, 3.2, 0, 0, Math.PI * 2); g.fill();
        }
        g.restore();
      }

      if (this.splashes.length) {
        g.save();
        g.globalCompositeOperation = "lighter";
        for (const sp of this.splashes) {
          U.glow(g, sp.x, sp.y, sp.sz * sp.life * 2.1 + 1.2, sp.col, sp.life * 0.85, 0.2);
        }
        g.restore();
      }

      // 11. 鱼竿
      this.drawRod(g, tip, this.rodBend, mobile);

      // 12. 摇曳芦苇香蒲
      for (const rc of this.reedClusters) {
        const sway = S.reduceMotion ? 0 : Math.sin(t * rc.freq + rc.ph) * rc.amp;
        g.save();
        const p=this.project(rc.x,rc.y);
        g.translate(p.x,p.y);
        g.scale(p.k,p.k);
        g.transform(1, 0, sway, 1, 0, 0);
        g.drawImage(rc.canvas, -rc.w * 0.5, -rc.h, rc.w, rc.h);
        g.restore();
      }
      this.displayFishHint(g,S,this.angler);
    },

    // 绘制栈道上的猫（夜色融合三档明暗、左暖马灯侧光、右/顶冷月光轮廓、眼眸反光、卷尾巴与四段动作）
    drawCat(g, t, mobile, flick) {
      const cat = this.cat;
      const pos = this.propPos.cat;
      if (!cat || !pos) return;
      const sc = pos.sc;
      const crouch = cat.crouch, reach = cat.reach, flop = cat.flop;
      const yawn = cat.yawn, lick = cat.lick;

      // 动作偏移参数
      const breathe = Math.sin(t * 2.1) * 0.85 * (1 - crouch * 0.5);
      const wiggle = Math.sin(cat.wigglePhase) * 4.2 * crouch * (1 - flop);
      const pounceDrop = crouch * 6.0;
      const standLift = reach * 15.5;
      const flopSquash = flop;

      const bodyW = 19.0 + flopSquash * 9.0 - reach * 2.2;
      const bodyH = 24.5 - crouch * 4.0 + reach * 8.0 - flopSquash * 10.5;
      const torsoX = wiggle * 0.45 + reach * 4.0 + flopSquash * 2.5;
      const torsoY = -bodyH * 0.84 - standLift * 0.45 + pounceDrop * 0.45 + flopSquash * 3.8 + breathe * 0.5;

      const headX = torsoX + 5.2 + crouch * 6.5 + reach * 3.8 + flopSquash * 12.0;
      const headY = torsoY - bodyH * 0.70 + crouch * 8.5 - standLift * 0.44 + flopSquash * 6.2 + lick * 5.8 - yawn * 2.0;
      const headTilt = cat.lookY * 0.40 + crouch * 0.14 - reach * 0.34 - yawn * 0.24 + lick * (0.26 + Math.sin(t * 11) * 0.08) + flopSquash * 0.08;

      g.save();
      g.translate(pos.x, pos.y);
      g.scale(sc, sc);

      // 1. 栈道木板上的软接触阴影
      const shW = 28 + flopSquash * 14 + crouch * 5;
      const shG = g.createRadialGradient(2 + flopSquash * 4, 2, 3, 2 + flopSquash * 4, 2, shW);
      shG.addColorStop(0, "rgba(3, 5, 11, 0.84)");
      shG.addColorStop(0.62, "rgba(4, 6, 14, 0.46)");
      shG.addColorStop(1, "rgba(4, 6, 14, 0)");
      g.fillStyle = shG;
      g.beginPath(); g.ellipse(2 + flopSquash * 4, 2, shW, 7.5 + flopSquash * 2.5, 0, 0, Math.PI * 2); g.fill();

      // 2. 卷着的尾巴（平时环抱在侧、带虎斑尾环、尾巴尖慢摆；扑击时翘起晃动；趴下时贴木板垂软）
      {
        const tailBaseX = torsoX - bodyW * 0.66 + wiggle * 0.7;
        const tailBaseY = -4.5 - crouch * 4 - reach * 4 + flopSquash * 1.5;
        const tipSway = Math.sin(cat.tailPhase) * (3.8 + crouch * 5.4 + reach * 3.0 - flopSquash * 2.4);
        const curlMidX = tailBaseX - 15 - flopSquash * 5 + crouch * 4;
        const curlMidY = tailBaseY + 3.8 - crouch * 13 - reach * 11 + flopSquash * 2.5;
        const curlTipX = lerp(torsoX + 6, tailBaseX - 16, clamp(crouch + flopSquash * 0.65, 0, 1)) + tipSway;
        const curlTipY = lerp(2.0, tailBaseY - 18 - reach * 7, crouch * 0.9 + reach * 0.65) + flopSquash * 1.8 + Math.cos(cat.tailPhase) * 1.9 * (1 - flopSquash * 0.7);

        g.lineCap = "round";
        g.strokeStyle = "#1c1824";
        g.lineWidth = 8.4;
        g.beginPath();
        g.moveTo(tailBaseX, tailBaseY);
        g.quadraticCurveTo(curlMidX, curlMidY, curlTipX, curlTipY);
        g.stroke();

        const tailG = g.createLinearGradient(tailBaseX, tailBaseY, curlTipX, curlTipY);
        tailG.addColorStop(0, "#4a3228");
        tailG.addColorStop(0.55, "#b56c3a");
        tailG.addColorStop(0.84, "#d68c54");
        tailG.addColorStop(1, "#e2cdb4");
        g.strokeStyle = tailG;
        g.lineWidth = 6.4;
        g.beginPath();
        g.moveTo(tailBaseX, tailBaseY);
        g.quadraticCurveTo(curlMidX, curlMidY, curlTipX, curlTipY);
        g.stroke();

        // 尾巴虎斑环纹
        g.strokeStyle = "rgba(56, 30, 22, 0.42)";
        g.lineWidth = 1.8;
        [0.28, 0.52, 0.74].forEach(u => {
          const qx = (1 - u) * (1 - u) * tailBaseX + 2 * (1 - u) * u * curlMidX + u * u * curlTipX;
          const qy = (1 - u) * (1 - u) * tailBaseY + 2 * (1 - u) * u * curlMidY + u * u * curlTipY;
          g.beginPath(); g.arc(qx, qy, 2.3, 0, Math.PI * 2); g.stroke();
        });

        // 尾巴受马灯暖光一侧泛橘，顶沿受月光冷银勾边
        g.strokeStyle = "rgba(176, 208, 255, 0.44)";
        g.lineWidth = 1.35;
        g.beginPath();
        g.moveTo(tailBaseX - 1, tailBaseY - 2.6);
        g.quadraticCurveTo(curlMidX - 2, curlMidY - 2.8, curlTipX - 1, curlTipY - 2.2);
        g.stroke();
      }

      // 3. 躯干与后臀（融入夜色的暖橘焦糖毛色 + 左暖马灯侧照 + 右上冷月光轮廓）
      const traceTorso = () => {
        g.beginPath();
        const hipX = torsoX - bodyW * 0.42 + wiggle;
        const hipY = torsoY + bodyH * 0.46 - crouch * 4.5;
        const shX = torsoX + bodyW * 0.36;
        const shY = torsoY - bodyH * 0.38;
        g.moveTo(torsoX - bodyW * 0.72 + wiggle * 0.6, 1.5);
        g.bezierCurveTo(hipX - bodyW * 0.56, hipY - bodyH * 0.5, hipX, torsoY - bodyH * 0.92 - crouch * 3, shX, shY);
        g.bezierCurveTo(shX + bodyW * 0.62, torsoY - bodyH * 0.05, torsoX + bodyW * 0.76, 1.5, torsoX + bodyW * 0.38, 2.2);
        g.quadraticCurveTo(torsoX, 3.2, torsoX - bodyW * 0.72 + wiggle * 0.6, 1.5);
        g.closePath();
      };
      traceTorso();

      const bodyG = g.createLinearGradient(torsoX - bodyW, torsoY - bodyH, torsoX + bodyW * 0.8, torsoY + bodyH);
      bodyG.addColorStop(0, `rgba(232, 146, 76, 1)`);   // 左侧迎着马灯的暖橘绒毛
      bodyG.addColorStop(0.32, "#a35e35");               // 焦糖琥珀中调
      bodyG.addColorStop(0.72, "#593b34");               // 夜色暗调过渡
      bodyG.addColorStop(1, "#252638");                  // 背光夜蓝阴影
      g.fillStyle = bodyG;
      g.fill();

      g.save();
      traceTorso();
      g.clip();

      // 柔和虎斑暗纹
      g.strokeStyle = "rgba(44, 24, 20, 0.45)";
      g.lineWidth = 3.0; g.lineCap = "round";
      for (let ti = -1; ti <= 2; ti++) {
        const sy = torsoY - bodyH * 0.28 + ti * 6.4;
        g.beginPath();
        g.moveTo(torsoX - bodyW * 0.65 + wiggle * 0.5, sy - 2);
        g.quadraticCurveTo(torsoX - bodyW * 0.1 + wiggle * 0.25, sy + 2.5, torsoX + bodyW * 0.2, sy - 1);
        g.stroke();
      }

      // 夜间柔和奶油胸毛围兜（带月夜淡蓝灰阴影，不刺眼白）
      const chestG = g.createRadialGradient(torsoX + bodyW * 0.20, torsoY + 2, 2, torsoX + bodyW * 0.22, torsoY + 2, bodyH * 0.85);
      chestG.addColorStop(0, "#e6d2bc");
      chestG.addColorStop(0.55, "#b9a69d");
      chestG.addColorStop(1, "rgba(120, 118, 138, 0)");
      g.fillStyle = chestG;
      g.beginPath();
      g.ellipse(torsoX + bodyW * 0.22, torsoY + 4, bodyW * 0.48, bodyH * 0.72, 0.15, 0, Math.PI * 2);
      g.fill();

      // 毛发纹理平铺
      if (!this._furPat) this._furPat = g.createPattern(FUR_PAT, "repeat");
      g.fillStyle = this._furPat;
      g.fillRect(torsoX - bodyW * 1.4, torsoY - bodyH * 1.4, bodyW * 2.8, bodyH * 2.4);

      // 左侧受马灯暖光染出的橘金边缘光
      const lanBounce = g.createLinearGradient(torsoX - bodyW, torsoY, torsoX + 6, torsoY);
      lanBounce.addColorStop(0, `rgba(255, 178, 82, ${0.52 * flick})`);
      lanBounce.addColorStop(0.65, "rgba(255, 160, 72, 0)");
      g.fillStyle = lanBounce;
      g.fillRect(torsoX - bodyW * 1.3, torsoY - bodyH * 1.3, bodyW * 1.7, bodyH * 2.4);
      g.restore();

      // 躯干背部与右缘受月光照出的冷银轮廓光
      g.strokeStyle = "rgba(188, 218, 255, 0.56)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(torsoX - bodyW * 0.35 + wiggle * 0.6, torsoY - bodyH * 0.76);
      g.bezierCurveTo(torsoX + bodyW * 0.25, torsoY - bodyH * 0.82, torsoX + bodyW * 0.65, torsoY - bodyH * 0.18, torsoX + bodyW * 0.62, -2);
      g.stroke();

      // 4. 以肩部为轴心的前臂与小爪（沿 +X 伸出：PI/2 向下撑地，-0.78 朝右上鱼儿伸爪“给我”，-2.05 举爪舔）
      const drawPaw = (sx, sy, ang, len, padVisible, isRight) => {
        g.save();
        g.translate(sx, sy);
        g.rotate(ang);
        const pawG = g.createLinearGradient(-2, -3.5, len, 3.5);
        pawG.addColorStop(0, isRight ? "#7c4b36" : "#b87a4a");
        pawG.addColorStop(0.55, isRight ? "#cbb4a3" : "#dbc3ae");
        pawG.addColorStop(1, "#e8d6c4");
        g.fillStyle = pawG;
        g.beginPath();
        g.moveTo(0, -3.6);
        g.lineTo(len - 2, -3.1);
        g.quadraticCurveTo(len + 3.8, 0, len - 2, 3.4);
        g.lineTo(0, 3.8);
        g.quadraticCurveTo(-3.2, 0, 0, -3.6);
        g.closePath();
        g.fill();
        // 臂缘月光冷银高光 / 马灯暖光
        g.strokeStyle = isRight ? "rgba(188, 218, 255, 0.36)" : "rgba(255, 200, 134, 0.42)";
        g.lineWidth = 0.95;
        g.beginPath(); g.moveTo(1, -3.3); g.lineTo(len - 2, -2.9); g.stroke();
        if (padVisible > 0.25) {
          g.fillStyle = `rgba(238, 146, 158, ${0.86 * padVisible})`;
          g.beginPath(); g.ellipse(len - 1.2, 0.2, 1.5, 2.0, 0, 0, Math.PI * 2); g.fill();
          [-1.6, 0, 1.6].forEach((ty, idx) => {
            g.beginPath(); g.arc(len + 1.0 + (idx === 1 ? 0.5 : 0), ty, 0.68, 0, Math.PI * 2); g.fill();
          });
        }
        g.restore();
      };

      const kneadL = reach * Math.sin(t * 9.5) * 0.18;
      const kneadR = reach * Math.cos(t * 9.5) * 0.18;
      const shBaseY = torsoY + bodyH * 0.18 + crouch * 3.0 - reach * 6.5 + flopSquash * 2.5;
      // 左前爪（靠近马灯与嘴巴：负责平时坐撑、舔爪、伸爪“给我”、趴下前伸）
      const lShX = torsoX + 1.4 + reach * 1.4;
      const lShY = shBaseY - reach * 3.0;
      const lAng = lerp(Math.PI * 0.5, -2.02, lick) * (1 - reach - flopSquash) +
        reach * (-0.98 + kneadL) +
        flopSquash * 0.09;
      const lLen = 13.5 + reach * 12.5 + flopSquash * 5.0 - lick * 1.5;
      drawPaw(lShX, lShY, lAng, lLen, reach * 0.9, false);

      // 右前爪（负责撑地、提鱼时与左爪一起朝鱼伸出、趴下前伸）
      const rShX = torsoX + 7.6 + reach * 1.6;
      const rShY = shBaseY + 1.2;
      const rAng = Math.PI * 0.5 * (1 - reach - flopSquash) +
        reach * (-0.54 - kneadR) +
        flopSquash * 0.05;
      const rLen = 13.0 + reach * 12.0 + flopSquash * 6.0;
      drawPaw(rShX, rShY, rAng, rLen, reach * 0.95, true);

      // 5. 头部、耳朵（带毛簇）、M字虎斑额纹、胡须与大眼睛（反射马灯暖光 + 月光亮斑）
      g.save();
      g.translate(headX, headY);
      g.rotate(headTilt);

      const drawEar = (side) => {
        const alertTilt = (1 - cat.earAlert) * 0.34;
        const tipX = side * (11.2 + alertTilt * 13), tipY = -22.2 + Math.max(0, -cat.earAlert) * 9.5;
        const outX = side * (13.6 + alertTilt * 6), outY = -4.5 + Math.max(0, -cat.earAlert) * 5;
        const inX = side * 3.4, inY = -12.8;

        g.fillStyle = side < 0 ? "#9c5932" : "#563834";
        g.beginPath();
        g.moveTo(inX, inY);
        g.quadraticCurveTo((inX + tipX) * 0.5, tipY + 2, tipX, tipY);
        g.quadraticCurveTo(outX + side * 1.5, (tipY + outY) * 0.5, outX, outY);
        g.closePath();
        g.fill();

        g.fillStyle = side < 0 ? "#e6ab96" : "#a87e7a";
        g.beginPath();
        g.moveTo(lerp(inX, tipX, 0.25), lerp(inY, tipY, 0.22));
        g.lineTo(lerp(inX, tipX, 0.85), lerp(inY, tipY, 0.85) + 1.5);
        g.lineTo(lerp(outX, tipX, 0.25), lerp(outY, tipY, 0.22));
        g.closePath();
        g.fill();

        g.strokeStyle = side > 0 ? "rgba(196, 224, 255, 0.65)" : `rgba(255, 194, 120, ${0.58 * flick})`;
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(tipX, tipY);
        g.quadraticCurveTo(outX + side * 1.5, (tipY + outY) * 0.5, outX, outY);
        g.stroke();
      };
      drawEar(-1);
      drawEar(1);

      const traceHead = () => {
        g.beginPath();
        g.moveTo(0, -14.2);
        g.bezierCurveTo(10, -14.5, 15.6, -7.5, 15.2, 0.5);
        g.lineTo(17.0, 2.2);
        g.lineTo(14.5, 4.6);
        g.bezierCurveTo(12.2, 11.2, 5.2, 12.8, 0, 12.6);
        g.bezierCurveTo(-5.8, 12.8, -12.6, 11.0, -14.6, 4.4);
        g.lineTo(-17.2, 2.0);
        g.lineTo(-15.0, 0.2);
        g.bezierCurveTo(-15.4, -7.8, -9.8, -14.5, 0, -14.2);
        g.closePath();
      };
      traceHead();
      const headG = g.createLinearGradient(-16, -12, 15, 12);
      headG.addColorStop(0, `rgba(244, 166, 92, 1)`); // 左颊迎着马灯暖光
      headG.addColorStop(0.32, "#bd713d");
      headG.addColorStop(0.75, "#874b30");
      headG.addColorStop(1, "#3d2f3c");                // 右耳后偏夜色冷暗
      g.fillStyle = headG;
      g.fill();

      g.save();
      traceHead();
      g.clip();
      const muzzleG = g.createRadialGradient(2.5, 6.2, 1, 2.5, 6.2, 12.0);
      muzzleG.addColorStop(0, "#ebd8c2");
      muzzleG.addColorStop(0.68, "#c9b3a2");
      muzzleG.addColorStop(1, "rgba(180, 158, 146, 0)");
      g.fillStyle = muzzleG;
      g.beginPath(); g.ellipse(2.4, 6.6, 11.2, 7.0, 0, 0, Math.PI * 2); g.fill();

      g.strokeStyle = "rgba(62, 32, 22, 0.56)";
      g.lineWidth = 1.45; g.lineCap = "round";
      [-2.6, 0, 2.6].forEach((mxOff, idx) => {
        g.beginPath();
        g.moveTo(1.5 + mxOff, -12.6);
        g.lineTo(1.2 + mxOff * 0.7, -8.2 + (idx === 1 ? 0.6 : 0));
        g.stroke();
      });

      g.fillStyle = this._furPat;
      g.fillRect(-18, -16, 36, 32);
      g.restore();

      g.strokeStyle = "rgba(196, 224, 255, 0.60)";
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(-2, -14.1);
      g.bezierCurveTo(9.5, -14.2, 15.2, -7.5, 14.8, 0.2);
      g.stroke();

      const excited = clamp(crouch * 0.7 + reach * 1.1, 0, 1);
      const droop = flopSquash * 0.62;
      const drawEye = (ex, ey, er) => {
        if (cat.blink > 0.55) {
          g.strokeStyle = "#2b1b16";
          g.lineWidth = 1.65;
          g.beginPath();
          g.arc(ex, ey + 1.2, er * 0.85, Math.PI * 1.15, Math.PI * 1.85);
          g.stroke();
          return;
        }
        g.fillStyle = "#24181a";
        g.beginPath(); g.ellipse(ex, ey, er * 1.08, er * (1.02 - droop * 0.35), 0, 0, Math.PI * 2); g.fill();

        const irisG = g.createRadialGradient(ex - er * 0.2, ey + er * 0.2, 0.5, ex, ey, er);
        irisG.addColorStop(0, excited > 0.5 ? "#ffe37a" : "#f2c15a");
        irisG.addColorStop(0.62, excited > 0.5 ? "#e09d32" : "#b87a2e");
        irisG.addColorStop(1, "#5c3d1e");
        g.fillStyle = irisG;
        g.beginPath(); g.ellipse(ex, ey, er * 0.96, er * (0.94 - droop * 0.32), 0, 0, Math.PI * 2); g.fill();

        const pupW = lerp(er * 0.42, er * 0.72, excited);
        const pupH = lerp(er * 0.76, er * 0.76, excited) * (1 - droop * 0.3);
        const gazeX = clamp(cat.lookX * 0.9, -0.7, 1.1);
        const gazeY = clamp(cat.lookY * 0.9, -0.9, 0.6);
        g.fillStyle = "#0b0d14";
        g.beginPath(); g.ellipse(ex + gazeX, ey + gazeY, pupW, pupH, 0, 0, Math.PI * 2); g.fill();

        // 马灯暖光反射（左下角橘黄小火苗弧光）+ 月亮星光亮斑（右上角）
        g.fillStyle = `rgba(255, 198, 96, ${0.90 * flick})`;
        g.beginPath(); g.ellipse(ex - er * 0.38, ey + er * 0.30, er * 0.25, er * 0.34, 0.35, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#ffffff";
        g.beginPath(); g.arc(ex + er * 0.32, ey - er * 0.30, er * (0.28 + reach * 0.14), 0, Math.PI * 2); g.fill();

        if (reach > 0.35) {
          g.save();
          g.globalCompositeOperation = "lighter";
          g.globalAlpha = (reach - 0.35) * 1.45;
          U.glow(g, ex, ey, er * 2.2, "#ffd878", 0.54, 0.25);
          g.fillStyle = "#fff8dc";
          const sx = ex + er * 0.30, sy = ey - er * 0.28, sl = er * 0.95;
          g.fillRect(sx - sl, sy - 0.45, sl * 2, 0.9);
          g.fillRect(sx - 0.45, sy - sl, 0.9, sl * 2);
          g.restore();
        }

        if (droop > 0.08) {
          g.fillStyle = "#9d5d36";
          g.beginPath();
          g.rect(ex - er * 1.15, ey - er * 1.15, er * 2.3, er * 1.15 * droop * 1.35);
          g.fill();
          g.strokeStyle = "#2b1b16";
          g.lineWidth = 1.25;
          g.beginPath();
          g.moveTo(ex - er * 1.05, ey - er * (1.0 - droop * 1.35));
          g.lineTo(ex + er * 1.05, ey - er * (1.0 - droop * 1.35));
          g.stroke();
        }
      };
      drawEye(-3.6, -1.6, 3.6);
      drawEye(6.8, -1.5, 3.5);

      g.fillStyle = "#e28890";
      g.beginPath();
      g.moveTo(1.2, 3.1); g.lineTo(4.0, 3.1); g.lineTo(2.6, 4.9);
      g.closePath();
      g.fill();

      if (yawn > 0.18) {
        const yOpen = yawn * 4.2;
        g.fillStyle = "#5c1f29";
        g.beginPath(); g.ellipse(2.6, 6.4 + yOpen * 0.35, 3.0, 1.1 + yOpen, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#ee8a98";
        g.beginPath(); g.ellipse(2.6, 7.0 + yOpen * 0.58, 2.0, 0.8 + yOpen * 0.42, 0, 0, Math.PI * 2); g.fill();
      } else {
        g.strokeStyle = "#4d2f28";
        g.lineWidth = 1.1; g.lineCap = "round";
        g.beginPath();
        g.moveTo(2.6, 4.9); g.lineTo(2.6, 6.0);
        g.quadraticCurveTo(0.8, 7.6, -1.2, 6.4);
        g.moveTo(2.6, 6.0);
        g.quadraticCurveTo(4.4, 7.6, 6.2, 6.4);
        g.stroke();
        if (lick > 0.35) {
          g.fillStyle = "#f28e9c";
          g.beginPath(); g.ellipse(2.6, 7.2 + Math.sin(t * 14) * 0.9, 1.6, 2.1, 0.1, 0, Math.PI * 2); g.fill();
        }
      }

      [-1, 1].forEach(side => {
        g.strokeStyle = side < 0 ? "rgba(255, 220, 172, 0.72)" : "rgba(218, 234, 255, 0.60)";
        g.lineWidth = 0.75;
        [-0.18, 0.04, 0.24].forEach((ang, wi) => {
          const sx = 2.6 + side * 6.5, sy = 4.6 + wi * 1.2;
          g.beginPath();
          g.moveTo(sx, sy);
          g.quadraticCurveTo(sx + side * 8, sy + ang * 7, sx + side * 15, sy + ang * 14);
          g.stroke();
        });
      });

      g.restore();
      g.restore();
    },

    drawRod(g, tip, bend, mobile) {
      const butt = this.butt;
      const steps = 16;
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const bx = lerp(butt.x, tip.x, u) - Math.pow(u, 2.35) * (1 - u) * (38 + bend * 52);
        const by = lerp(butt.y, tip.y, u) - Math.sin(u * Math.PI) * (24 - bend * 74);
        pts.push([bx, by]);
      }

      g.lineCap = "round";
      for (let i = 0; i < steps; i++) {
        const u = (i + 0.5) / steps;
        const p0 = pts[i], p1 = pts[i + 1];
        const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;

        const isCork = u >= 0.06 && u <= 0.25;
        const w = isCork ? (mobile ? 11 : 13.5) : lerp(mobile ? 9 : 11, 1.9, (u - 0.25) / 0.75);

        g.strokeStyle = isCork ? "#47311f" : "#0b111e";
        g.lineWidth = w;
        g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.stroke();

        if (isCork) {
          g.strokeStyle = "#916b46";
          g.lineWidth = w * 0.42;
          g.beginPath();
          g.moveTo(p0[0] + nx * 2.0, p0[1] + ny * 2.0);
          g.lineTo(p1[0] + nx * 2.0, p1[1] + ny * 2.0);
          g.stroke();
          g.fillStyle = "rgba(38, 22, 12, 0.42)";
          g.beginPath(); g.arc((p0[0] + p1[0]) * 0.5 + nx * 1.4, (p0[1] + p1[1]) * 0.5 + ny * 1.4, 1.4, 0, Math.PI * 2); g.fill();
        } else {
          g.strokeStyle = u < 0.36 ? "rgba(255, 206, 148, 0.34)" : "rgba(208, 226, 255, 0.42)";
          g.lineWidth = Math.max(0.85, w * 0.22);
          g.beginPath();
          g.moveTo(p0[0] + nx * w * 0.32, p0[1] + ny * w * 0.32);
          g.lineTo(p1[0] + nx * w * 0.32, p1[1] + ny * w * 0.32);
          g.stroke();
        }
      }

      [0.25, 0.49, 0.73].forEach(uf => {
        const idx = Math.round(uf * steps);
        const p = pts[idx], prev = pts[Math.max(0, idx - 1)];
        const ang = Math.atan2(p[1] - prev[1], p[0] - prev[0]);
        g.save();
        g.translate(p[0], p[1]);
        g.rotate(ang);
        g.fillStyle = uf === 0.25 ? "#8b98b0" : "#1e2a40";
        const fw = lerp(12, 5, uf);
        g.fillRect(-3, -fw * 0.55, 6, fw * 1.1);
        g.fillStyle = "#c89c56";
        g.fillRect(-1.5, -fw * 0.58, 1.5, fw * 1.16);
        g.restore();
      });

      const guideUs = [0.32, 0.43, 0.54, 0.65, 0.77, 0.88, 0.99];
      const guidePts = [];
      for (const ug of guideUs) {
        const fi = ug * steps, i0 = Math.min(steps - 1, Math.floor(fi)), t0 = fi - i0;
        const p0 = pts[i0], p1 = pts[i0 + 1];
        const gx = lerp(p0[0], p1[0], t0), gy = lerp(p0[1], p1[1], t0);
        const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
        const len = Math.hypot(dx, dy) || 1;
        const tx = dx / len, ty = dy / len;
        const underX = ty, underY = -tx;
        const off = lerp(mobile ? 8.5 : 11.0, 2.8, (ug - 0.32) / 0.68);
        const rx = gx + underX * off, ry = gy + underY * off;
        const gr = lerp(mobile ? 3.8 : 4.8, 1.5, (ug - 0.32) / 0.68);
        const rodAng = Math.atan2(dy, dx);

        g.strokeStyle = "rgba(130, 154, 194, 0.72)";
        g.lineWidth = Math.max(0.85, 1.7 - ug * 0.8);
        g.beginPath();
        g.moveTo(gx - tx * 5.5, gy - ty * 5.5);
        g.lineTo(rx, ry);
        g.lineTo(gx + tx * 3.5, gy + ty * 3.5);
        g.stroke();

        g.save();
        g.translate(rx, ry);
        g.rotate(rodAng);
        g.strokeStyle = "#121a2a";
        g.lineWidth = Math.max(1.4, 2.6 - ug * 1.1);
        g.beginPath(); g.ellipse(0, 0, gr * 0.46, gr, 0, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = "rgba(196, 218, 252, 0.72)";
        g.lineWidth = Math.max(0.7, 1.2 - ug * 0.45);
        g.beginPath(); g.ellipse(0, 0, gr * 0.42, gr * 0.92, 0, 0, Math.PI * 2); g.stroke();
        g.restore();

        guidePts.push([rx, ry]);
      }

      // 纺车渔轮（含线规金属弧线与旋转摇把）
      const ru = 0.22, rfi = ru * steps, ri0 = Math.floor(rfi);
      const rp0 = pts[ri0], rp1 = pts[ri0 + 1];
      const rx = lerp(rp0[0], rp1[0], rfi - ri0);
      const ry = lerp(rp0[1], rp1[1], rfi - ri0);
      const rAng = Math.atan2(rp1[1] - rp0[1], rp1[0] - rp0[0]);
      const rs = mobile ? 0.82 : 1.05;

      g.save();
      g.translate(rx, ry);
      g.rotate(rAng);
      g.fillStyle = "#192336";
      g.beginPath();
      g.moveTo(-4 * rs, 0); g.lineTo(4 * rs, 0);
      g.lineTo(6 * rs, -18 * rs); g.lineTo(-6 * rs, -18 * rs);
      g.closePath(); g.fill();

      const rBody = g.createLinearGradient(-16 * rs, -14 * rs, 12 * rs, -32 * rs);
      rBody.addColorStop(0, "#687da4");
      rBody.addColorStop(0.5, "#233046");
      rBody.addColorStop(1, "#0b111e");
      g.fillStyle = rBody;
      g.beginPath(); g.ellipse(-2 * rs, -22 * rs, 13 * rs, 9 * rs, -0.22, 0, Math.PI * 2); g.fill();

      const spG = g.createLinearGradient(7 * rs, -28 * rs, 22 * rs, -12 * rs);
      spG.addColorStop(0, "#eef4ff");
      spG.addColorStop(0.45, "#788cb0");
      spG.addColorStop(1, "#2a364d");
      g.fillStyle = spG;
      g.beginPath();
      g.roundRect ? g.roundRect(7 * rs, -28 * rs, 14 * rs, 16 * rs, 3) : g.rect(7 * rs, -28 * rs, 14 * rs, 16 * rs);
      g.fill();
      g.fillStyle = "rgba(182, 206, 242, 0.45)";
      g.fillRect(10 * rs, -26 * rs, 8 * rs, 12 * rs);

      // 抛线金属弧线规（Bail wire）
      g.strokeStyle = "rgba(214, 230, 255, 0.72)";
      g.lineWidth = 1.4 * rs;
      g.beginPath();
      g.arc(13 * rs, -20 * rs, 10.5 * rs, -0.8, 0.9);
      g.stroke();

      const ca = this.reelAngle;
      const hx = -2 * rs + Math.cos(ca) * 14 * rs;
      const hy = -22 * rs + Math.sin(ca) * 14 * rs;
      g.strokeStyle = "#c0d2ef";
      g.lineWidth = 2.6 * rs;
      g.beginPath(); g.moveTo(-2 * rs, -22 * rs); g.lineTo(hx, hy); g.stroke();
      g.fillStyle = "#69482e";
      g.beginPath(); g.ellipse(hx, hy, 4.5 * rs, 3 * rs, ca, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255, 210, 155, 0.5)";
      g.beginPath(); g.arc(hx - 1, hy - 1, 1.4 * rs, 0, Math.PI * 2); g.fill();
      g.restore();

      g.strokeStyle = "rgba(218, 234, 255, 0.34)";
      g.lineWidth = 0.9;
      g.beginPath();
      const spoolOutX = rx + Math.cos(rAng) * 14 * rs + Math.sin(rAng) * 16 * rs;
      const spoolOutY = ry + Math.sin(rAng) * 14 * rs - Math.cos(rAng) * 16 * rs;
      g.moveTo(spoolOutX, spoolOutY);
      for (const gp of guidePts) g.lineTo(gp[0], gp[1]);
      g.lineTo(tip.x, tip.y);
      g.stroke();
      const grab=pts[2], direction=Math.atan2(grab[1]-pts[3][1],grab[0]-pts[3][0]);
      U.grip(g,grab[0],grab[1],direction,clamp(LP.stage.H/790,.69,1.3),1,false);
    },

    drawFish(g, c, t, mobile) {
      const alpha = c.alpha ?? 1;
      if (alpha <= 0.02) return;
      const col = c.color;
      const fighting = c.phase === "fight";
      const swimming = c.swimAng != null;
      const len = (mobile ? 124 : 152) * (c.size==null?1:.86+c.size*.26);
      const bodyLen = len * 0.74;
      const maxHalfH = len * 0.148;
      const baseAng = swimming ? c.swimAng : fighting ? Math.sin(t * 15) * 0.24 : (-Math.PI * 0.5 + (c.swing || 0));
      const flexAmp = fighting ? 10.5 : swimming ? 7.5 : 4.2;
      const flexFreq = fighting ? 24 : swimming ? 18 : 11;

      const submerged = c.submergeClipY != null;
      g.save();
      if (submerged) {
        g.beginPath();
        g.rect(0, c.submergeClipY, LP.stage.W, LP.stage.H - c.submergeClipY);
        g.clip();
      }
      g.globalAlpha = alpha;
      g.save();
      g.globalCompositeOperation = "lighter";
      U.glow(g, c.fx, c.fy, len * (submerged ? 0.45 : 0.84), col, (submerged ? 0.12 : 0.44) * alpha);
      if (!submerged) U.glow(g, c.fx, c.fy, len * 0.28, "#ffffff", 0.08 * alpha);
      g.restore();

      g.save();
      g.translate(c.fx, c.fy);
      g.rotate(baseAng);

      const N = 16;
      const spine = [], topPts = [], botPts = [];
      const profile = u => {
        if (u < 0.18) return Math.pow(Math.sin((u / 0.18) * (Math.PI * 0.5)), 0.78) * 0.76;
        if (u < 0.36) return lerp(0.76, 1.0, smooth((u - 0.18) / 0.18));
        return lerp(1.0, 0.22, Math.pow((u - 0.36) / 0.64, 1.18));
      };
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const x = lerp(bodyLen * 0.52, -bodyLen * 0.48, u);
        const bend = Math.sin(u * 4.4 - t * flexFreq) * flexAmp * (u * u);
        spine.push({ x, y: bend, w: profile(u) * maxHalfH, u });
      }
      for (let i = 0; i <= N; i++) {
        const cur = spine[i], prev = spine[Math.max(0, i - 1)], next = spine[Math.min(N, i + 1)];
        const tx = next.x - prev.x, ty = next.y - prev.y;
        const l = Math.hypot(tx, ty) || 1;
        const nx = -ty / l, ny = tx / l;
        const sgn = ny > 0 ? -1 : 1;
        topPts.push([cur.x + nx * sgn * cur.w, cur.y + ny * sgn * cur.w]);
        botPts.push([cur.x - nx * sgn * cur.w * 0.92, cur.y - ny * sgn * cur.w * 0.92]);
      }

      const tailBase = spine[N];
      const tailLen = len * 0.26;
      const tailTipSwing = Math.sin(4.4 - t * flexFreq + 0.8) * flexAmp * 0.9;

      const drawFinPoly = (pts, fillTop, fillBot) => {
        const fg = g.createLinearGradient(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
        fg.addColorStop(0, fillTop);
        fg.addColorStop(1, fillBot);
        g.fillStyle = fg;
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.closePath();
        g.fill();
      };

      const d0 = topPts[5], d1 = topPts[10], dMid = topPts[7];
      drawFinPoly([
        d0,
        [d0[0] - bodyLen * 0.08, d0[1] - maxHalfH * 0.95],
        [dMid[0] - bodyLen * 0.06, dMid[1] - maxHalfH * 0.90],
        [d1[0] - bodyLen * 0.04, d1[1] - maxHalfH * 0.62],
        d1,
      ], U.rgba(col, 0.84), U.rgba(U.mix(col, "#e8f4ff", 0.35), 0.32));
      g.strokeStyle = U.rgba(col, 0.75);
      g.lineWidth = 0.9;
      for (let rIdx = 0; rIdx < 5; rIdx++) {
        const rx = lerp(d0[0], d1[0], rIdx / 4), ry = lerp(d0[1], d1[1], rIdx / 4);
        g.beginPath(); g.moveTo(rx, ry); g.lineTo(rx - bodyLen * 0.055, ry - maxHalfH * (0.85 - rIdx * 0.08)); g.stroke();
      }

      const ad = topPts[13];
      drawFinPoly([ad, [ad[0] - bodyLen * 0.04, ad[1] - maxHalfH * 0.38], topPts[14]], U.rgba(col, 0.68), "rgba(220,238,255,0.22)");
      const a0 = botPts[10], a1 = botPts[13];
      drawFinPoly([a0, [a0[0] - bodyLen * 0.06, a0[1] + maxHalfH * 0.58], [a1[0] - bodyLen * 0.03, a1[1] + maxHalfH * 0.42], a1], U.rgba(col, 0.65), "rgba(210, 230, 255, 0.25)");
      const pv = botPts[6];
      drawFinPoly([pv, [pv[0] - bodyLen * 0.09, pv[1] + maxHalfH * 0.55], botPts[8]], U.rgba(col, 0.68), "rgba(220, 236, 255, 0.25)");

      const txEnd = tailBase.x - tailLen, tyEnd = tailBase.y + tailTipSwing * 0.4;
      const tSpread = maxHalfH * 1.18;
      const tailG = g.createLinearGradient(tailBase.x, tailBase.y, txEnd, tyEnd);
      tailG.addColorStop(0, U.rgba(col, 0.90));
      tailG.addColorStop(0.55, U.rgba(U.mix(col, "#e8f2ff", 0.32), 0.68));
      tailG.addColorStop(1, U.rgba(col, 0.30));
      g.fillStyle = tailG;
      g.beginPath();
      g.moveTo(topPts[N][0], topPts[N][1]);
      g.quadraticCurveTo(tailBase.x - tailLen * 0.45, tailBase.y - tSpread * 0.72, txEnd, tyEnd - tSpread);
      g.quadraticCurveTo(txEnd + tailLen * 0.34, tyEnd, txEnd + tailLen * 0.26, tyEnd);
      g.quadraticCurveTo(txEnd + tailLen * 0.34, tyEnd, txEnd, tyEnd + tSpread);
      g.quadraticCurveTo(tailBase.x - tailLen * 0.45, tailBase.y + tSpread * 0.72, botPts[N][0], botPts[N][1]);
      g.closePath();
      g.fill();
      g.strokeStyle = U.rgba(U.mix(col, "#ffffff", 0.45), 0.45);
      g.lineWidth = 0.85;
      for (let fIdx = -3; fIdx <= 3; fIdx++) {
        g.beginPath();
        g.moveTo(tailBase.x, tailBase.y);
        g.lineTo(txEnd + (fIdx === 0 ? tailLen * 0.26 : Math.abs(fIdx) * 1.5), tyEnd + (fIdx / 3) * tSpread * 0.88);
        g.stroke();
      }

      const traceBody = () => {
        g.beginPath();
        g.moveTo(spine[0].x, spine[0].y);
        for (let i = 1; i <= N; i++) g.lineTo(topPts[i][0], topPts[i][1]);
        for (let i = N; i >= 1; i--) g.lineTo(botPts[i][0], botPts[i][1]);
        g.closePath();
      };
      traceBody();
      const bodyGrad = g.createLinearGradient(0, -maxHalfH, 0, maxHalfH);
      bodyGrad.addColorStop(0, U.mix(col, "#13203b", 0.38));
      bodyGrad.addColorStop(0.28, U.mix(col, "#a8cdf8", 0.22));
      bodyGrad.addColorStop(0.56, U.mix(col, "#e8f2ff", 0.62));
      bodyGrad.addColorStop(0.84, "#eef5ff");
      bodyGrad.addColorStop(1, "#7b93ba");
      g.fillStyle = bodyGrad;
      g.fill();

      g.save();
      traceBody();
      g.clip();

      if (!this._scalePat) this._scalePat = g.createPattern(SCALE_PAT, "repeat");
      g.globalAlpha = 0.78;
      g.fillStyle = this._scalePat;
      g.fillRect(-bodyLen * 0.55, -maxHalfH * 1.2, bodyLen * 0.84, maxHalfH * 2.4);
      g.globalAlpha = 1;

      g.fillStyle = U.rgba(U.mix(col, "#081226", 0.65), 0.45);
      for (let sIdx = 4; sIdx <= 13; sIdx += 2) {
        const sp = spine[sIdx];
        g.beginPath(); g.ellipse(sp.x, sp.y - sp.w * 0.58, 2.2, 1.4, 0.2, 0, Math.PI * 2); g.fill();
      }

      g.strokeStyle = U.rgba(U.mix(col, "#ffffff", 0.32), 0.82);
      g.lineWidth = 1.25;
      g.setLineDash([2.8, 2.2]);
      g.beginPath();
      for (let i = 4; i <= N - 1; i++) {
        const lx = spine[i].x, ly = spine[i].y - spine[i].w * 0.14;
        if (i === 4) g.moveTo(lx, ly); else g.lineTo(lx, ly);
      }
      g.stroke();
      g.setLineDash([]);

      g.strokeStyle = "rgba(255, 255, 255, 0.58)";
      g.lineWidth = maxHalfH * 0.22;
      g.lineCap = "round";
      g.beginPath();
      for (let i = 3; i <= 12; i++) {
        const hx = spine[i].x, hy = spine[i].y - spine[i].w * 0.46;
        if (i === 3) g.moveTo(hx, hy); else g.lineTo(hx, hy);
      }
      g.stroke();

      g.strokeStyle = U.rgba(U.mix(col, "#ffffff", 0.55), 0.92);
      g.lineWidth = 1.7;
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        if (i === 0) g.moveTo(topPts[i][0], topPts[i][1]);
        else g.lineTo(topPts[i][0], topPts[i][1]);
      }
      g.stroke();
      if (submerged) {
        g.fillStyle = "rgba(8, 22, 54, 0.52)";
        g.fillRect(-bodyLen * 0.65, -maxHalfH * 1.4, bodyLen * 1.35, maxHalfH * 2.8);
      }
      g.restore();

      const headS = spine[0], gillS = spine[3];
      g.strokeStyle = "rgba(18, 30, 56, 0.55)";
      g.lineWidth = 1.6;
      g.beginPath(); g.arc(gillS.x - 4, gillS.y, maxHalfH * 0.62, -0.78, 0.88); g.stroke();
      g.strokeStyle = "rgba(240, 248, 255, 0.52)";
      g.lineWidth = 1.0;
      g.beginPath(); g.arc(gillS.x - 5.2, gillS.y, maxHalfH * 0.58, -0.68, 0.68); g.stroke();

      const pec = spine[4];
      g.save();
      g.translate(pec.x, pec.y + pec.w * 0.35);
      g.rotate(0.45 + Math.sin(t * 9) * 0.14);
      const pecG = g.createLinearGradient(0, 0, -16, 10);
      pecG.addColorStop(0, U.rgba(col, 0.82));
      pecG.addColorStop(1, "rgba(232, 245, 255, 0.24)");
      g.fillStyle = pecG;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(-bodyLen * 0.14, 4, -bodyLen * 0.17, maxHalfH * 0.68);
      g.quadraticCurveTo(-bodyLen * 0.08, maxHalfH * 0.65, -2, maxHalfH * 0.15);
      g.closePath();
      g.fill();
      g.restore();

      g.strokeStyle = "rgba(15, 26, 48, 0.65)";
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(headS.x - 1, headS.y + 1.5);
      g.quadraticCurveTo(headS.x - 6, headS.y + 4, headS.x - 11, headS.y + 2.5);
      g.stroke();
      // 小银钩穿在嘴唇（仅在挂钩阶段绘制）
      if (!c.unhooked && !c.superseded) {
        g.strokeStyle = "rgba(232, 242, 255, 0.88)";
        g.lineWidth = 1.3;
        g.beginPath(); g.arc(headS.x + 1.8, headS.y, 3.0, 0.3, Math.PI * 1.45); g.stroke();
      }

      const eyeX = lerp(headS.x, gillS.x, 0.42);
      const eyeY = lerp(headS.y, gillS.y, 0.42) - maxHalfH * 0.24;
      const eyeR = maxHalfH * 0.23;
      g.fillStyle = "rgba(10, 18, 34, 0.6)";
      g.beginPath(); g.arc(eyeX, eyeY, eyeR * 1.25, 0, Math.PI * 2); g.fill();
      g.fillStyle = U.mix(col, "#f2dca0", 0.55);
      g.beginPath(); g.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#080e1c";
      g.beginPath(); g.arc(eyeX + 0.3, eyeY, eyeR * 0.62, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#ffffff";
      g.beginPath(); g.arc(eyeX + eyeR * 0.28, eyeY - eyeR * 0.28, eyeR * 0.26, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(220, 236, 255, 0.7)";
      g.beginPath(); g.arc(eyeX - eyeR * 0.24, eyeY + eyeR * 0.22, eyeR * 0.14, 0, Math.PI * 2); g.fill();

      g.restore();
      g.restore();
    },
  });
})();
