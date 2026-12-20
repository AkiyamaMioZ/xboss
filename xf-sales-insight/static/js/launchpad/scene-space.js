/* 星际驾驶舱。舱外分三层独立渲染。
 * 恒星、星云和带环行星在无限远天球上，随头部转动。
 * 近景的星尘、碎石和导航信标在航路坐标系中按透视投影，视差随距离变化。
 * 舷窗框、仪表和摇头公仔跟随座椅，转向、推力、跃迁联动姿态和读数。
 * 点子仍在屏幕空间单独引导，转动视角和侧移不影响点击命中。
 */
(function () {
  "use strict";
  const LP = window.LP, U = LP.u;
  const HUD = "#74e4ff";

  // ---------------------------------------------------------------- 快速自含噪声与纹理工具
  const PERM = new Uint8Array(512);
  (() => {
    const r = U.rng(4207), p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = (r() * (i + 1)) | 0;
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  })();

  function noise2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const aa = PERM[PERM[X] + Y] / 255;
    const ba = PERM[PERM[X + 1] + Y] / 255;
    const ab = PERM[PERM[X] + Y + 1] / 255;
    const bb = PERM[PERM[X + 1] + Y + 1] / 255;
    return (aa + (ba - aa) * u) + ((ab + (bb - ab) * u) - (aa + (ba - aa) * u)) * v;
  }

  function fbm(x, y, oct = 4) {
    let s = 0, a = 0.5, f = 1, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * noise2(x * f, y * f);
      n += a;
      a *= 0.5;
      f *= 2.04;
    }
    return s / n;
  }

  /** 脊状噪声：用于星云纤维边缘与岩石裂隙 */
  function ridgeFbm(x, y, oct = 4) {
    let s = 0, a = 0.5, f = 1, n = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(noise2(x * f, y * f) * 2 - 1);
      v = v * v * w;
      w = Math.min(1, Math.max(0.2, v * 1.4));
      s += v * a;
      n += a;
      a *= 0.5;
      f *= 2.1;
    }
    return s / n;
  }

  const smoothstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  /** 共享一次性材质纹理缓存（拉丝金属、碳纤遮光台、3D 小行星精灵图集、双面友舰精灵） */
  const CACHE = {};

  function getTextures() {
    if (CACHE.tex) return CACHE.tex;
    const r = U.rng(913);

    // 1. 拉丝钛合金纹理（256x256 可平铺）
    const [metalCv, mg] = U.layer(256, 256, 1);
    const mImg = mg.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      const rowBias = (noise2(0.5, y * 0.45) - 0.5) * 18;
      for (let x = 0; x < 256; x++) {
        const streak = (noise2(x * 0.06, y * 1.2) - 0.5) * 22;
        const fine = (r() - 0.5) * 10;
        const v = Math.max(0, Math.min(255, Math.round(128 + rowBias + streak + fine)));
        const idx = (y * 256 + x) * 4;
        mImg.data[idx] = v;
        mImg.data[idx + 1] = Math.min(255, v + 4);
        mImg.data[idx + 2] = Math.min(255, v + 10);
        mImg.data[idx + 3] = 28;
      }
    }
    mg.putImageData(mImg, 0, 0);

    // 2. 碳纤/抗反光磨砂台面纹理（128x128）
    const [carbCv, cg] = U.layer(128, 128, 1);
    const cImg = cg.createImageData(128, 128);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const weave = ((x >> 1) + (y >> 1)) & 1 ? 8 : -8;
        const grain = (r() - 0.5) * 16;
        const v = Math.max(0, Math.min(255, Math.round(128 + weave + grain)));
        const idx = (y * 128 + x) * 4;
        cImg.data[idx] = v; cImg.data[idx + 1] = v + 2; cImg.data[idx + 2] = v + 6; cImg.data[idx + 3] = 24;
      }
    }
    cg.putImageData(cImg, 0, 0);

    // 3. 远景恒星核心与衍射光晕精灵（360x360 @ 1.5x）
    const [starCv, sg] = U.layer(360, 360, 1.5);
    const sc = 180;
    const corona = sg.createRadialGradient(sc, sc, 1.5, sc, sc, 155);
    corona.addColorStop(0, "rgba(255,253,248,1)");
    corona.addColorStop(0.03, "rgba(255,238,205,0.94)");
    corona.addColorStop(0.095, "rgba(255,190,128,0.42)");
    corona.addColorStop(0.24, "rgba(130,192,255,0.12)");
    corona.addColorStop(0.58, "rgba(75,135,230,0.028)");
    corona.addColorStop(1, "rgba(40,80,180,0)");
    sg.fillStyle = corona;
    sg.fillRect(0, 0, 360, 360);

    sg.save();
    sg.translate(sc, sc);
    sg.globalCompositeOperation = "lighter";
    const drawRay = (ang, len, width, col, alpha) => {
      sg.save();
      sg.rotate(ang);
      const rg = sg.createLinearGradient(-len, 0, len, 0);
      rg.addColorStop(0, "rgba(255,255,255,0)");
      rg.addColorStop(0.42, U.rgba(col, alpha * 0.42));
      rg.addColorStop(0.5, U.rgba("#fff8ee", alpha));
      rg.addColorStop(0.58, U.rgba(col, alpha * 0.42));
      rg.addColorStop(1, "rgba(255,255,255,0)");
      sg.fillStyle = rg;
      sg.beginPath();
      sg.ellipse(0, 0, len, width, 0, 0, Math.PI * 2);
      sg.fill();
      sg.restore();
    };
    drawRay(0, 155, 1.45, "#b8ddff", 0.56);
    drawRay(Math.PI * 0.5, 108, 1.15, "#ffe4c4", 0.46);
    drawRay(0.78, 62, 0.8, "#cce6ff", 0.2);
    drawRay(-0.78, 62, 0.8, "#cce6ff", 0.2);
    sg.restore();

    CACHE.tex = { metalCv, carbCv, starCv };
    return CACHE.tex;
  }

  /** 预烘焙 24 帧真 3D 自转凹凸小行星精灵图集（冷硬岩石质感、深浅陨石坑、克制深裂隙铁红斑） */
  function getRockAtlas() {
    if (CACHE.rockAtlas) return CACHE.rockAtlas;
    const frames = 24;
    const size = 164;
    const scale = 1.125;
    const pxSize = Math.round(size * scale);
    const half = pxSize * 0.5;
    const baseR = pxSize * 0.34;

    const craters = [
      { x: 0.72, y: 0.34, z: 0.60, r: 0.44, d: 0.24 },
      { x: -0.58, y: 0.62, z: 0.52, r: 0.36, d: 0.21 },
      { x: -0.78, y: -0.35, z: -0.52, r: 0.46, d: 0.25 },
      { x: 0.26, y: -0.82, z: 0.51, r: 0.34, d: 0.19 },
      { x: 0.54, y: -0.45, z: -0.71, r: 0.39, d: 0.22 },
      { x: -0.22, y: 0.18, z: -0.96, r: 0.31, d: 0.18 },
      { x: 0.12, y: 0.89, z: -0.44, r: 0.28, d: 0.16 },
      { x: -0.91, y: 0.14, z: 0.38, r: 0.27, d: 0.16 },
    ];
    for (const c of craters) {
      const m = Math.hypot(c.x, c.y, c.z) || 1;
      c.x /= m; c.y /= m; c.z /= m;
    }

    const rockSample = (nx, ny, nz) => {
      // 柔和三轴非对称岩块瓣状起伏，保持天然岩石轮廓而不生锯齿
      const lobe = Math.sin(nx * 1.9 + nz * 1.2) * 0.055 + Math.cos(ny * 2.1 - nx * 1.0) * 0.045;
      const macro = fbm(nx * 1.9 + 3.1, ny * 1.9 + nz * 1.4 + 5.7, 3) - 0.5;
      const strata = ridgeFbm(nx * 3.4 + nz * 1.8 + 11.2, ny * 3.4 - nx * 0.9 + 4.3, 3);
      const micro = fbm(nx * 9.5 + 21.3, ny * 9.5 + nz * 7.8 + 9.4, 2) - 0.5;
      let h = 1.0 + lobe + macro * 0.34 + (strata - 0.5) * 0.16 + micro * 0.065;
      let craterRim = 0, craterBowl = 0;
      for (let i = 0; i < craters.length; i++) {
        const c = craters[i];
        const dot = nx * c.x + ny * c.y + nz * c.z;
        const ang = Math.acos(Math.max(-1, Math.min(1, dot)));
        if (ang < c.r * 1.35) {
          const u = ang / c.r;
          if (u < 1.0) {
            h -= (1 - u * u) * c.d;
            craterBowl = Math.max(craterBowl, 1 - u);
          }
          const rimDist = Math.abs(u - 1.02);
          if (rimDist < 0.32) {
            const rim = Math.cos((rimDist / 0.32) * Math.PI * 0.5);
            h += rim * rim * c.d * 0.38;
            craterRim = Math.max(craterRim, rim);
          }
        }
      }
      return { h, strata, craterBowl, craterRim, micro };
    };

    const lx = -0.56, ly = -0.58, lz = 0.59;
    const stripCv = document.createElement("canvas");
    stripCv.width = pxSize * frames;
    stripCv.height = pxSize;
    const sg = stripCv.getContext("2d");

    // 保留首帧以便立刻命中小行星。其余帧按行分段，在巡航更新的空隙生成。
    const atlas = { canvas: stripCv, frames, pxSize, size, ready: 0 };
    function* bake() {
      for (let f = 0; f < frames; f++) {
        const ang = (f / frames) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const tilt = 0.38, ct = Math.cos(tilt), st = Math.sin(tilt);
        const img = sg.createImageData(pxSize, pxSize);
        const d = img.data;

        const toObj = (wx, wy, wz) => {
          const x1 = wx * ct - wy * st;
          const y1 = wx * st + wy * ct;
          return [x1 * ca + wz * sa, y1, -x1 * sa + wz * ca];
        };

        for (let py = 0; py < pxSize; py++) {
          if (f && (py & 15) === 0) yield;
          const dy = (py - half) / baseR;
          for (let px = 0; px < pxSize; px++) {
            const dx = (px - half) / baseR;
            const r2 = dx * dx + dy * dy;
            if (r2 > 1.75) continue;

            const r = Math.sqrt(r2);
            let hit = false, sx = dx, sy = dy, sz = 0, hitH = 1;
            if (r <= 1.28) {
              const clampedR = Math.min(0.998, r / 1.24);
              const zApprox = Math.sqrt(Math.max(0, 1 - clampedR * clampedR));
              const dirScale = r > 0.001 ? clampedR / r : 1;
              const [ox, oy, oz] = toObj(dx * dirScale, dy * dirScale, zApprox);
              const smp = rockSample(ox, oy, oz);
              // 陨石坑在轮廓边缘处渐弱平滑，既保留天然凹凸又绝不产生锯齿缺口或穿孔
              const frontGuard = smoothstep(0.0, 0.38, zApprox);
              const limbSmooth = smoothstep(0.06, 0.45, zApprox);
              const safeH = U.lerp(1.0 + (smp.h - 1.0) * 0.48, smp.h, limbSmooth);
              hitH = Math.max(0.84 + frontGuard * 0.18, safeH + frontGuard * smp.craterBowl * 0.35);
              if (r <= hitH) {
                hit = true;
                const nr = Math.min(0.996, r / hitH);
                sz = Math.sqrt(Math.max(0, 1 - nr * nr));
                sx = dx / hitH;
                sy = dy / hitH;
              }
            }
            if (!hit) continue;

            const eps = 0.032;
            const [ox0, oy0, oz0] = toObj(sx, sy, sz);
            const [oxx, oyx, ozx] = toObj(Math.min(0.99, sx + eps), sy, Math.sqrt(Math.max(0.001, 1 - Math.min(0.99, (sx + eps) ** 2 + sy * sy))));
            const [oxy, oyy, ozy] = toObj(sx, Math.min(0.99, sy + eps), Math.sqrt(Math.max(0.001, 1 - Math.min(0.99, sx * sx + (sy + eps) ** 2))));
            const s0 = rockSample(ox0, oy0, oz0);
            const sx1 = rockSample(oxx, oyx, ozx);
            const sy1 = rockSample(oxy, oyy, ozy);
            const bump = 2.75;
            let nx = sx - (sx1.h - s0.h) / eps * bump * 0.14;
            let ny = sy - (sy1.h - s0.h) / eps * bump * 0.14;
            let nz = sz;
            const nm = Math.hypot(nx, ny, nz) || 1;
            nx /= nm; ny /= nm; nz /= nm;

            const ndotl = nx * lx + ny * ly + nz * lz;
            const diff = smoothstep(-0.22, 0.85, ndotl);
            const fresnel = Math.pow(Math.max(0, 1 - nz), 2.5);
            const rim = fresnel * smoothstep(-0.15, 0.55, ndotl);
            const ao = 1.0 - s0.craterBowl * 0.48;

            // 冷硬硅酸盐矿石岩体色调 + 极细微暗部矿脉暖光（告别糊红斑）
            const strataMix = smoothstep(0.32, 0.78, s0.strata);
            const baseRCol = U.lerp(76, 152, strataMix) + s0.micro * 32;
            const baseGCol = U.lerp(70, 138, strataMix) + s0.micro * 28;
            const baseBCol = U.lerp(72, 128, strataMix) + s0.micro * 24;

            const lit = (0.13 + diff * 1.12 + s0.craterRim * diff * 0.28) * ao;
            const ambR = 16 * (1 - diff), ambG = 22 * (1 - diff), ambB = 38 * (1 - diff);
            const fissure = s0.strata < 0.17 ? (0.17 - s0.strata) * 4.2 * (1 - diff * 0.7) : 0;

            let Rcol = baseRCol * lit + ambR + rim * 165 + fissure * 135;
            let Gcol = baseGCol * lit + ambG + rim * 145 + fissure * 38;
            let Bcol = baseBCol * lit + ambB + rim * 125 + fissure * 24;

            const edgeAlpha = smoothstep(hitH, hitH - 0.032, r);
            const idx = (py * pxSize + px) * 4;
            d[idx] = Math.min(255, Math.max(0, Rcol));
            d[idx + 1] = Math.min(255, Math.max(0, Gcol));
            d[idx + 2] = Math.min(255, Math.max(0, Bcol));
            d[idx + 3] = Math.round(edgeAlpha * 255);
          }
        }
        sg.putImageData(img, f * pxSize, 0);
        atlas.ready++;
      }
    }
    atlas.steps = bake();
    atlas.steps.next();
    CACHE.rockAtlas = atlas;
    return CACHE.rockAtlas;
  }

  /** 预烘焙 2x 精度 3/4 立体视角探险友舰底板（含厚实立体装甲分块、大穹顶舷窗框架、引擎舱与双色尾喷口；窗内可爱外星人动态叠加） */
  function getShipSprites() {
    if (CACHE.ships) return CACHE.ships;
    const { metalCv } = getTextures();
    const build = (dir) => {
      const w = 320, h = 176;
      const [cv, g] = U.layer(w, h, 2);
      const cx = w * 0.5, cy = h * 0.52;
      const metalPat = g.createPattern(metalCv, "repeat");

      g.save();
      g.translate(cx, cy);
      const X = v => v * dir;

      // 1. 远侧上背翼 + 远侧引擎吊舱（提供厚实纵深轮廓）
      g.beginPath();
      g.moveTo(X(18), -18); g.lineTo(X(-58), -66); g.lineTo(X(-98), -61); g.lineTo(X(-62), -14);
      g.closePath();
      const uwg = g.createLinearGradient(0, -66, 0, -14);
      uwg.addColorStop(0, "#4e5d7b"); uwg.addColorStop(1, "#21293a");
      g.fillStyle = uwg; g.fill();
      g.strokeStyle = "rgba(184,156,255,0.42)"; g.lineWidth = 1.2; g.stroke();

      g.fillStyle = "#293347";
      g.beginPath(); g.roundRect(X(-92) - (dir < 0 ? 48 : 0), -29, 48, 16, 4); g.fill();
      g.strokeStyle = "rgba(195,218,255,0.22)"; g.lineWidth = 0.9; g.stroke();

      // 2. 主舰体下半部（饱满圆润腹甲 + 底部星云靛青反光与轮廓）
      g.beginPath();
      g.moveTo(X(118), 4);
      g.quadraticCurveTo(X(104), 24, X(52), 30);
      g.lineTo(X(-60), 34);
      g.lineTo(X(-106), 21);
      g.lineTo(X(-90), 2);
      g.closePath();
      const bellyG = g.createLinearGradient(0, 2, 0, 35);
      bellyG.addColorStop(0, "#5c6d8c");
      bellyG.addColorStop(0.55, "#2f3a50");
      bellyG.addColorStop(1, "#182032");
      g.fillStyle = bellyG; g.fill();
      g.strokeStyle = "rgba(128,176,255,0.28)"; g.lineWidth = 1; g.stroke();

      // 3. 主舰体上半部（强受光流线脊背 + 饱满观景穹顶前舱）
      g.beginPath();
      g.moveTo(X(119), 3);
      g.quadraticCurveTo(X(106), -14, X(68), -22);
      g.quadraticCurveTo(X(26), -38, X(-18), -32);
      g.lineTo(X(-74), -25);
      g.lineTo(X(-106), -10);
      g.lineTo(X(-94), 6);
      g.closePath();
      const topG = g.createLinearGradient(0, -38, 0, 10);
      topG.addColorStop(0, "#e2eaf8");
      topG.addColorStop(0.36, "#9fb0ca");
      topG.addColorStop(0.75, "#607290");
      topG.addColorStop(1, "#3d4c66");
      g.fillStyle = topG; g.fill();

      // 金属拉丝、面板色差与机械细节
      g.save();
      g.clip();
      g.globalAlpha = 0.52; g.fillStyle = metalPat; g.fillRect(-145, -50, 290, 95);
      g.globalAlpha = 1;
      const panels = [
        [X(62), -22, X(102), -12, X(92), 4, X(56), 3, "rgba(255,255,255,0.12)"],
        [X(-64), -26, X(-16), -31, X(-22), 5, X(-68), 5, "rgba(18,24,38,0.22)"],
        [X(-98), -11, X(-64), -21, X(-68), 5, X(-96), 6, "rgba(255,255,255,0.09)"],
      ];
      for (const [x1, y1, x2, y2, x3, y3, x4, y4, fill] of panels) {
        g.fillStyle = fill;
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x3, y3); g.lineTo(x4, y4); g.closePath(); g.fill();
      }
      // 护甲接缝与高光倒角线
      for (const px of [72, -16, -54, -78]) {
        g.strokeStyle = "rgba(12,16,24,0.6)"; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(X(px), -34); g.lineTo(X(px - 7), 8); g.stroke();
        g.strokeStyle = "rgba(255,255,255,0.26)";
        g.beginPath(); g.moveTo(X(px + 1.2), -34); g.lineTo(X(px - 5.8), 8); g.stroke();
      }
      // 散热百叶格栅与舰体铆钉
      for (let k = 0; k < 5; k++) {
        const rx = X(-32 - k * 6.5);
        g.fillStyle = "rgba(14,18,28,0.72)";
        g.fillRect(rx - 1.7, -21, 3.4, 8);
      }
      // 人才类型紫色徽标与边条 (#b89cff)
      g.strokeStyle = "#b89cff"; g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(X(96), -1); g.lineTo(X(-82), -3); g.stroke();
      g.fillStyle = "rgba(184,156,255,0.92)";
      g.beginPath(); g.moveTo(X(-24), -16); g.lineTo(X(-42), -16); g.lineTo(X(-49), -9); g.lineTo(X(-31), -9); g.closePath(); g.fill();
      // 鼻锥传感器探头
      g.fillStyle = "#212b3d";
      g.beginPath(); g.roundRect(X(104) - (dir < 0 ? 12 : 0), 0, 12, 5, 2); g.fill();
      g.fillStyle = "#88e6ff";
      g.beginPath(); g.arc(X(113), 2.5, 1.8, 0, Math.PI * 2); g.fill();
      g.restore();

      // 顶部通讯阵列天线
      g.strokeStyle = "#dce6f5"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(X(-14), -31); g.lineTo(X(-22), -45); g.stroke();
      g.fillStyle = "#b89cff";
      g.beginPath(); g.arc(X(-22), -45, 1.9, 0, Math.PI * 2); g.fill();

      // 4. 大型全景观景舷窗框与舱内腔体（窗内小外星人由 drawShipAlien 实时渲染，可清晰看见挥手/竖大拇指）
      const winX = X(24), winY = -14;
      const winW = 64, winH = 34;
      const frameG = g.createLinearGradient(0, winY - winH * 0.55, 0, winY + winH * 0.55);
      frameG.addColorStop(0, "#4c5c78"); frameG.addColorStop(0.5, "#232c3d"); frameG.addColorStop(1, "#111622");
      g.fillStyle = frameG;
      g.beginPath();
      g.ellipse(winX, winY, winW * 0.5 + 4.5, winH * 0.5 + 4, dir * 0.08, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(220,240,255,0.42)"; g.lineWidth = 1.2; g.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rvx = winX + Math.cos(a) * (winW * 0.5 + 2.2);
        const rvy = winY + Math.sin(a) * (winH * 0.5 + 2.0);
        g.fillStyle = "#0b0f18"; g.beginPath(); g.arc(rvx, rvy, 1.1, 0, Math.PI * 2); g.fill();
      }
      g.save();
      g.beginPath();
      g.ellipse(winX, winY, winW * 0.5, winH * 0.5, dir * 0.08, 0, Math.PI * 2);
      g.clip();
      const cabBg = g.createRadialGradient(winX + X(6), winY + 8, 4, winX, winY, 36);
      cabBg.addColorStop(0, "#243b54");
      cabBg.addColorStop(0.55, "#152136");
      cabBg.addColorStop(1, "#0a101d");
      g.fillStyle = cabBg;
      g.fillRect(winX - 40, winY - 24, 80, 48);
      g.fillStyle = "#1c263b";
      g.beginPath(); g.roundRect(winX - X(18) - (dir > 0 ? 12 : 0), winY - 8, 12, 24, 4); g.fill();
      g.restore();

      // 后段乘客小圆舷窗（与主大舷窗协调）
      for (let i = 0; i < 3; i++) {
        const px = X(-22 - i * 15);
        g.fillStyle = "#161d2b";
        g.beginPath(); g.arc(px, -3, 3.2, 0, Math.PI * 2); g.fill();
        g.fillStyle = i === 1 ? "rgba(175,236,255,0.88)" : "rgba(255,228,168,0.9)";
        g.beginPath(); g.arc(px, -3, 2.0, 0, Math.PI * 2); g.fill();
      }

      // 5. 近侧下掠翼 + 翼根折角高光 + 翼尖航行灯座
      g.beginPath();
      g.moveTo(X(26), 8); g.lineTo(X(-62), 62); g.lineTo(X(-106), 57); g.lineTo(X(-68), 12); g.closePath();
      const lwg = g.createLinearGradient(0, 8, 0, 62);
      lwg.addColorStop(0, "#8698b5"); lwg.addColorStop(0.45, "#45536e"); lwg.addColorStop(1, "#1e2638");
      g.fillStyle = lwg; g.fill();
      g.save();
      g.clip();
      g.globalAlpha = 0.45; g.fillStyle = metalPat; g.fillRect(-130, 0, 260, 75);
      g.globalAlpha = 1;
      g.strokeStyle = "rgba(184,156,255,0.82)"; g.lineWidth = 2.0;
      g.beginPath(); g.moveTo(X(8), 20); g.lineTo(X(-84), 50); g.stroke();
      g.restore();
      g.strokeStyle = "rgba(232,244,255,0.62)"; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(X(26), 8); g.lineTo(X(-62), 62); g.stroke();

      // 6. 尾部双主引擎喷口罩（热灼铜钛渐变 + 散热环）
      for (const ey of [-9, 16]) {
        const ex = dir > 0 ? -108 : 80;
        const ng = g.createLinearGradient(0, ey - 8, 0, ey + 8);
        ng.addColorStop(0, "#b4c3d8"); ng.addColorStop(0.42, "#515a6e"); ng.addColorStop(1, "#1c202e");
        g.fillStyle = ng;
        g.beginPath(); g.roundRect(ex, ey - 7.5, 28, 15, 3.5); g.fill();
        g.strokeStyle = "rgba(255,195,145,0.28)"; g.lineWidth = 1.0; g.stroke();
        g.fillStyle = "#d2beff";
        g.beginPath(); g.ellipse(X(-108), ey, 2.7, 5.4, 0, 0, Math.PI * 2); g.fill();
      }

      // 7. 主船脊与鼻锥受光轮廓光
      g.strokeStyle = "rgba(255,244,225,0.84)"; g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(X(119), 3);
      g.quadraticCurveTo(X(106), -14, X(68), -22);
      g.quadraticCurveTo(X(26), -38, X(-18), -32);
      g.lineTo(X(-74), -25);
      g.stroke();

      g.restore();
      return { cv, w, h, winOffX: 24, winOffY: -14, winW: 64, winH: 34 };
    };
    CACHE.ships = { r: build(1), l: build(-1) };
    return CACHE.ships;
  }

  /** 预烘焙 2x 精度驾驶舱常驻外星人摇头公仔部件（底座与宇航服躯干 + 立体小外星人头像，弹簧脖与眨眼触角实时合成） */
  function getBobbleSprites() {
    if (CACHE.bobble) return CACHE.bobble;

    const bw = 72, bh = 56;
    const [bodyCv, bg] = U.layer(bw, bh, 2);
    const bx = bw * 0.5, by = bh - 7;

    bg.fillStyle = "rgba(0,0,0,0.68)";
    bg.beginPath(); bg.ellipse(bx, by + 1, 21, 5.2, 0, 0, Math.PI * 2); bg.fill();

    const baseG = bg.createLinearGradient(bx - 19, by - 8, bx + 19, by + 2);
    baseG.addColorStop(0, "#4c5c78"); baseG.addColorStop(0.45, "#232c3e"); baseG.addColorStop(1, "#0d121b");
    bg.fillStyle = baseG;
    bg.beginPath(); bg.ellipse(bx, by - 1, 18.5, 4.8, 0, 0, Math.PI * 2); bg.fill();
    bg.beginPath(); bg.roundRect(bx - 16, by - 8, 32, 7, 3.5); bg.fill();
    bg.strokeStyle = "rgba(255,197,61,0.72)"; bg.lineWidth = 1.0;
    bg.beginPath(); bg.ellipse(bx, by - 6.5, 14.5, 3.1, 0, 0, Math.PI * 2); bg.stroke();
    bg.fillStyle = "#19202e";
    bg.beginPath(); bg.ellipse(bx, by - 7.5, 14, 3.0, 0, 0, Math.PI * 2); bg.fill();

    const suitG = bg.createLinearGradient(bx - 12, by - 26, bx + 12, by - 7);
    suitG.addColorStop(0, "#dce7f7");
    suitG.addColorStop(0.42, "#7486a4");
    suitG.addColorStop(1, "#2a354a");
    bg.fillStyle = suitG;
    bg.beginPath();
    bg.moveTo(bx - 11, by - 7);
    bg.quadraticCurveTo(bx - 13, by - 20, bx - 8, by - 25);
    bg.lineTo(bx + 8, by - 25);
    bg.quadraticCurveTo(bx + 13, by - 20, bx + 11, by - 7);
    bg.closePath(); bg.fill();
    bg.strokeStyle = "rgba(225,242,255,0.42)"; bg.lineWidth = 0.85; bg.stroke();

    bg.fillStyle = "#222b3d";
    bg.beginPath(); bg.roundRect(bx - 5.2, by - 20, 10.4, 7.5, 2); bg.fill();
    bg.fillStyle = "#74e4ff"; bg.fillRect(bx - 3.2, by - 17.8, 3.2, 2.2);
    bg.fillStyle = "#ffc53d"; bg.fillRect(bx + 1.0, by - 17.8, 2.2, 2.2);
    bg.fillStyle = "#b89cff";
    bg.beginPath(); bg.ellipse(bx, by - 25, 8.2, 2.4, 0, 0, Math.PI * 2); bg.fill();

    bg.strokeStyle = "#95a7c4"; bg.lineWidth = 4.2; bg.lineCap = "round";
    bg.beginPath(); bg.moveTo(bx - 9, by - 22); bg.quadraticCurveTo(bx - 16, by - 16, bx - 11, by - 11); bg.stroke();
    bg.beginPath(); bg.moveTo(bx + 9, by - 22); bg.quadraticCurveTo(bx + 16, by - 26, bx + 17, by - 31); bg.stroke();
    bg.fillStyle = "#9af5ab";
    bg.beginPath(); bg.arc(bx - 11, by - 11, 2.5, 0, Math.PI * 2); bg.fill();
    bg.beginPath(); bg.arc(bx + 17, by - 31, 2.6, 0, Math.PI * 2); bg.fill();

    const hw = 72, hh = 64;
    const [headCv, hg] = U.layer(hw, hh, 2);
    const hx = hw * 0.5, hy = hh * 0.58;

    hg.save();
    hg.beginPath();
    hg.moveTo(hx, hy - 18.5);
    hg.bezierCurveTo(hx + 18, hy - 18.5, hx + 20.5, hy - 1, hx + 14.5, hy + 10.5);
    hg.bezierCurveTo(hx + 9, hy + 18, hx - 9, hy + 18, hx - 14.5, hy + 10.5);
    hg.bezierCurveTo(hx - 20.5, hy - 1, hx - 18, hy - 18.5, hx, hy - 18.5);
    hg.closePath();

    const headG = hg.createRadialGradient(hx - 5, hy - 9, 2, hx + 2, hy + 2, 23);
    headG.addColorStop(0, "#b2f0bd");
    headG.addColorStop(0.36, "#5ec278");
    headG.addColorStop(0.74, "#297446");
    headG.addColorStop(1, "#113322");
    hg.fillStyle = headG; hg.fill();

    hg.clip();
    const chinG = hg.createLinearGradient(0, hy + 4, 0, hy + 18);
    chinG.addColorStop(0, "rgba(116,228,255,0)");
    chinG.addColorStop(1, "rgba(116,228,255,0.34)");
    hg.fillStyle = chinG; hg.fillRect(hx - 24, hy, 48, 22);
    hg.fillStyle = "rgba(255,252,235,0.42)";
    hg.beginPath(); hg.ellipse(hx - 6.5, hy - 11.5, 6.2, 3.2, -0.42, 0, Math.PI * 2); hg.fill();
    hg.restore();

    hg.strokeStyle = "rgba(215,255,224,0.55)"; hg.lineWidth = 0.95;
    hg.beginPath();
    hg.moveTo(hx - 13, hy - 11);
    hg.quadraticCurveTo(hx - 2, hy - 19, hx + 11, hy - 14);
    hg.stroke();

    hg.fillStyle = "rgba(255,146,166,0.34)";
    hg.beginPath(); hg.ellipse(hx - 10.5, hy + 4.5, 3.4, 1.9, 0, 0, Math.PI * 2); hg.fill();
    hg.beginPath(); hg.ellipse(hx + 10.5, hy + 4.5, 3.4, 1.9, 0, 0, Math.PI * 2); hg.fill();

    for (const side of [-1, 1]) {
      const ex = hx + side * 6.8, ey = hy - 1.5;
      hg.fillStyle = "#0a101b";
      hg.beginPath(); hg.ellipse(ex, ey, 4.7, 5.8, side * -0.18, 0, Math.PI * 2); hg.fill();
      hg.strokeStyle = "rgba(148,255,186,0.42)"; hg.lineWidth = 0.7; hg.stroke();
      hg.fillStyle = "#ffffff";
      hg.beginPath(); hg.arc(ex - 1.5, ey - 2.2, 1.65, 0, Math.PI * 2); hg.fill();
      hg.beginPath(); hg.arc(ex + 1.4, ey + 1.8, 0.85, 0, Math.PI * 2); hg.fill();
    }

    hg.strokeStyle = "#163d28"; hg.lineWidth = 1.35; hg.lineCap = "round";
    hg.beginPath(); hg.arc(hx, hy + 5.8, 4.0, 0.25, Math.PI - 0.25); hg.stroke();

    CACHE.bobble = { bodyCv, bw, bh, headCv, hw, hh };
    return CACHE.bobble;
  }

  /** 预烘焙 2x 精度偶发太空漫步彩蛋精灵（宇航服身体 + 太空猫头 / 小外星人头，挥手爪爪实时摆动） */
  function getEasterSprites() {
    if (CACHE.easter) return CACHE.easter;
    const w = 104, h = 116;
    const buildSuit = (kind) => {
      const [cv, g] = U.layer(w, h, 2);
      const cx = w * 0.5, cy = h * 0.54;

      g.fillStyle = "#2b3548";
      g.beginPath(); g.roundRect(cx - 21, cy - 12, 14, 24, 4); g.fill();
      g.strokeStyle = "rgba(180,215,255,0.3)"; g.lineWidth = 1; g.stroke();
      g.fillStyle = "#74e4ff";
      g.fillRect(cx - 17, cy - 7, 3, 6);

      const legG = g.createLinearGradient(cx - 12, cy + 14, cx + 12, cy + 36);
      legG.addColorStop(0, "#dbe6f5"); legG.addColorStop(0.55, "#8797b3"); legG.addColorStop(1, "#38455e");
      g.fillStyle = legG;
      g.beginPath(); g.roundRect(cx - 10, cy + 15, 9, 18, 4.5); g.fill();
      g.beginPath(); g.roundRect(cx + 2, cy + 14, 9, 17, 4.5); g.fill();
      g.fillStyle = "#2d374b";
      g.beginPath(); g.roundRect(cx - 11, cy + 29, 11, 6, 3); g.fill();
      g.beginPath(); g.roundRect(cx + 2, cy + 28, 11, 6, 3); g.fill();

      const bodyG = g.createLinearGradient(cx - 16, cy - 6, cx + 16, cy + 20);
      bodyG.addColorStop(0, "#eef5ff"); bodyG.addColorStop(0.45, "#a6b5ce"); bodyG.addColorStop(1, "#44526c");
      g.fillStyle = bodyG;
      g.beginPath(); g.roundRect(cx - 14, cy - 5, 28, 24, 9); g.fill();
      g.strokeStyle = "rgba(255,255,255,0.4)"; g.lineWidth = 1; g.stroke();
      g.fillStyle = "#1c2536";
      g.beginPath(); g.roundRect(cx - 6, cy + 1, 12, 9, 2.5); g.fill();
      g.fillStyle = "#ffc53d"; g.fillRect(cx - 4, cy + 3, 4, 2.5);
      g.fillStyle = "#74e4ff"; g.fillRect(cx + 1, cy + 3, 3, 2.5);

      g.strokeStyle = "#c3d0e5"; g.lineWidth = 6.5; g.lineCap = "round";
      g.beginPath(); g.moveTo(cx - 12, cy + 1); g.quadraticCurveTo(cx - 20, cy + 10, cx - 15, cy + 16); g.stroke();
      g.fillStyle = "#ff9a4d";
      g.beginPath(); g.arc(cx - 15, cy + 16, 3.8, 0, Math.PI * 2); g.fill();

      g.fillStyle = "#485873";
      g.beginPath(); g.ellipse(cx, cy - 6, 15, 4.5, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#ffc53d"; g.lineWidth = 1.2; g.stroke();

      const hx = cx, hy = cy - 23;
      const hR = 20.5;
      const cabG = g.createRadialGradient(hx + 3, hy + 4, 3, hx, hy, hR);
      cabG.addColorStop(0, "#243b57"); cabG.addColorStop(0.7, "#111b2d"); cabG.addColorStop(1, "#070c16");
      g.fillStyle = cabG;
      g.beginPath(); g.arc(hx, hy, hR, 0, Math.PI * 2); g.fill();

      if (kind === "cat") {
        g.fillStyle = "#f29d52";
        g.beginPath(); g.moveTo(hx - 13, hy - 4); g.lineTo(hx - 12, hy - 16); g.lineTo(hx - 3, hy - 10); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(hx + 13, hy - 4); g.lineTo(hx + 12, hy - 16); g.lineTo(hx + 3, hy - 10); g.closePath(); g.fill();
        g.fillStyle = "#ffd4d8";
        g.beginPath(); g.moveTo(hx - 11, hy - 6); g.lineTo(hx - 10.5, hy - 13); g.lineTo(hx - 5, hy - 9); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(hx + 11, hy - 6); g.lineTo(hx + 10.5, hy - 13); g.lineTo(hx + 5, hy - 9); g.closePath(); g.fill();

        const catG = g.createRadialGradient(hx - 4, hy - 5, 2, hx, hy, 15);
        catG.addColorStop(0, "#fff0dc"); catG.addColorStop(0.55, "#f5aa62"); catG.addColorStop(1, "#b8682b");
        g.fillStyle = catG;
        g.beginPath(); g.ellipse(hx, hy + 1, 13.5, 11.5, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#fff8ef";
        g.beginPath(); g.ellipse(hx, hy + 4.5, 8.5, 6.2, 0, 0, Math.PI * 2); g.fill();
        for (const s of [-1, 1]) {
          const ex = hx + s * 5.2, ey = hy - 0.5;
          g.fillStyle = "#101926"; g.beginPath(); g.arc(ex, ey, 3.0, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#ffffff"; g.beginPath(); g.arc(ex - 1, ey - 1.1, 1.15, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = "#ff8599"; g.beginPath(); g.arc(hx, hy + 3, 1.5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "#7a3f1b"; g.lineWidth = 1.0; g.lineCap = "round";
        g.beginPath(); g.arc(hx - 2, hy + 4.8, 2, 0.1, Math.PI - 0.2); g.stroke();
        g.beginPath(); g.arc(hx + 2, hy + 4.8, 2, 0.2, Math.PI - 0.1); g.stroke();
        g.strokeStyle = "rgba(255,244,230,0.75)"; g.lineWidth = 0.7;
        for (const s of [-1, 1]) {
          g.beginPath(); g.moveTo(hx + s * 6, hy + 3.5); g.lineTo(hx + s * 13, hy + 2.2); g.stroke();
          g.beginPath(); g.moveTo(hx + s * 6, hy + 5.2); g.lineTo(hx + s * 13, hy + 5.8); g.stroke();
        }
      } else {
        const aG = g.createRadialGradient(hx - 4, hy - 6, 2, hx, hy, 15);
        aG.addColorStop(0, "#c8ffd0"); aG.addColorStop(0.55, "#6fdb89"); aG.addColorStop(1, "#246640");
        g.fillStyle = aG;
        g.beginPath(); g.ellipse(hx, hy + 1, 12.2, 11.8, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "#8bf2a6"; g.lineWidth = 1.5; g.lineCap = "round";
        g.beginPath(); g.moveTo(hx - 4.5, hy - 9.5); g.quadraticCurveTo(hx - 7, hy - 14.5, hx - 9, hy - 15.5); g.stroke();
        g.beginPath(); g.moveTo(hx + 4.5, hy - 9.5); g.quadraticCurveTo(hx + 7, hy - 14.5, hx + 9, hy - 15.5); g.stroke();
        g.fillStyle = "#ffe588";
        g.beginPath(); g.arc(hx - 9, hy - 15.5, 2.0, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(hx + 9, hy - 15.5, 2.0, 0, Math.PI * 2); g.fill();
        for (const s of [-1, 1]) {
          const ex = hx + s * 4.8, ey = hy - 0.5;
          g.fillStyle = "#0a111d"; g.beginPath(); g.ellipse(ex, ey, 3.2, 3.9, s * -0.15, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#ffffff"; g.beginPath(); g.arc(ex - 1, ey - 1.3, 1.2, 0, Math.PI * 2); g.fill();
        }
        g.strokeStyle = "#16402a"; g.lineWidth = 1.1;
        g.beginPath(); g.arc(hx, hy + 4.8, 3.2, 0.2, Math.PI - 0.2); g.stroke();
      }

      const glassG = g.createRadialGradient(hx - 6, hy - 7, 2, hx, hy, hR);
      glassG.addColorStop(0, "rgba(215,248,255,0.22)");
      glassG.addColorStop(0.65, "rgba(116,228,255,0.06)");
      glassG.addColorStop(1, "rgba(165,235,255,0.28)");
      g.fillStyle = glassG;
      g.beginPath(); g.arc(hx, hy, hR, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(210,242,255,0.58)"; g.lineWidth = 1.4; g.stroke();

      g.strokeStyle = "rgba(255,255,255,0.68)"; g.lineWidth = 2.0; g.lineCap = "round";
      g.beginPath(); g.arc(hx, hy, hR - 3.5, -2.5, -1.65); g.stroke();

      return { cv, w, h };
    };
    CACHE.easter = { cat: buildSuit("cat"), alien: buildSuit("alien") };
    return CACHE.easter;
  }

  // 左右、上下、纵深用米表示，屏幕 y 向下。相机的侧移发生在旋转之前。
  const TAU = Math.PI * 2;
  const CRUISE = 96;
  const GATE_RADIUS = 51, GATE_DEPTH = 6, GATE_LEAN = .088;
  // 首环在轴线上，后续环略微交错。保持巡航也能通过，逆向打满才会偏离。
  const GATE_ROUTE = [0, 38, -38, 15, -38, 38];
  const SPECTRA = ["#e1faff","#cadfff","#91c8ff","#fff2ca","#a2f4ff"];
  function makeStar(index, r) {
    const a = TAU * r(), range = 6 + 225 * r() ** 1.13;
    return {
      x: Math.cos(a) * range, y: Math.sin(a) * range * .54,
      z: 9 + r() * 404, strength: r() ** 2, phase: TAU * r(),
      depth: index % 3, color: SPECTRA[Math.floor(r() * SPECTRA.length)]
    };
  }

  // 近景有自己的三维顶点和旋转轴，分面法线跟着石块一起转动。切面上保留冷暖两侧的反光。
  function shard(r, i) {
    const vertices = [], faces = [];
    const sides = 7, length = .68 + r() * .52, height = .51 + r() * .45;
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < sides; k++) {
        const angle = TAU * (k + .36 * (j % 2) + r() * .23) / sides;
        const radius = (j === 1 ? 1 : .72) * (.75 + r() * .44);
        vertices.push([
          radius * Math.cos(angle) * length, (.65 * (j - 1) + (r() - .5) * .27) * height,
          radius * Math.sin(angle)
        ]);
      }
    }
    vertices.push([.36 * (r() - .5), -height, 0], [0, height, .32 * (r() - .5)]);
    for (let k = 0; k < sides; k++) {
      const m = (k + 1) % sides;
      faces.push([k, m, sides * 3], [k+14, sides*3 + 1, m+14]);
      for (let j = 0; j < 2; j++) {
        const a = k + j * sides, b = m + j * sides;
        faces.push([a, a+sides, b], [b, a+sides, b+sides]);
      }
    }
    const near = i % 5 === 0;
    const facets = [];
    if (near) {
      // 相邻切面共享裂纹顶点，避免翻滚时石块沿边缘露出星空。
      const edges = new Map();
      const chip = U.rng(i*1049+68);
      function fracture(a,b) {
        const key=Math.min(a,b)*32+Math.max(a,b);
        if (!edges.has(key)) {
          const amount=.458+chip()*.107;
          const v=vertices[a].map((value,k) => (value+vertices[b][k])*amount);
          edges.set(key,vertices.push(v)-1);
        }
        return edges.get(key);
      }
      for (const [a,b,c] of faces) {
        const ab=fracture(a,b), bc=fracture(b,c), ca=fracture(c,a);
        facets.push([a,ab,ca],[ab,b,bc],[ca,bc,c],[ab,bc,ca]);
      }
    }
    const sign = i % 2 ? 1 : -1;
    const x = sign * (near ? (40 + 21 * r()) : (70 + 270 * r()));
    const big = near ? 4.6 + r() * 5.9 : .85 + r() ** 2 * 6.1;
    return {
      vertices, faces, facets, projected: vertices.map(() => [0,0,0,0,0]),
      x, y: x * -.17 + (r() - .5) * (near ? 45 : 167),
      radius: big, rotation: (r() - .5) * 2.5, spin: TAU * r(), tilt: r() - .5,
      z: 20 + ((i * 574.77 + r() * 36) % 930),
      ice: r() < .38, near
    };
  }

  function makeFlight() {
    const r = U.rng(17277);
    return {
      distance: 0, speed: 1, turn: 0, bank: 0, cameraX: 0, surge: 0, fov: 1, pulse: null,
      heading: 42, pitch: 0, yaw: 0, throttle: 0, shake: 0,
      gateZ: 744, gateX: 0, gateIndex: 0, gateSignal: null, gateMix: 1, gatePoints: [{},{},{},{}],
      rocks: Array.from({length: 53}, (_, i) => shard(r, i)),
      a: {}, b: {}, c: {}
    };
  }

  function project(f, x, y, z, out) {
    const rear = x * f.sinYaw + z * f.cosYaw;
    out.z = rear * f.cosPitch - y * f.sinPitch;
    const k = f.lens / Math.max(.1, out.z);
    out.x = f.cx + (x * f.cosYaw - z * f.sinYaw) * k;
    out.y = f.cy + (y * f.cosPitch + rear * f.sinPitch) * k;
    out.k = k;
    return out;
  }

  function drawShard(g, f, body, p, r) {
    const cs = Math.cos(body.spin), sn = Math.sin(body.spin);
    const tx = Math.cos(body.tilt), ty = Math.sin(body.tilt);
    const points = body.projected;
    // 遥远的小碎片用基础网格，近身大块渲染细分面，每个顶点有自己的相机深度。
    const detailed = body.near && r > 17;
    const limit = detailed ? points.length : 23;
    for (let i = 0; i < limit; i++) {
      const v = body.vertices[i], q = points[i];
      const x = v[0] * cs - v[2] * sn;
      const z = v[2] * cs + v[0] * sn;
      const y = v[1] * tx - z * ty;
      q[2] = z * tx + v[1] * ty;
      q[3] = x; q[4] = y;
      const pos=project(f,body.x-f.cameraX+x*body.radius,body.y+y*body.radius,body.z+q[2]*body.radius,f.c);
      q[0]=pos.x; q[1]=pos.y;
    }
    const pulse = f.surge * 38;
    g.lineWidth = .54;
    g.lineJoin = "round";
    for (const face of (detailed ? body.facets : body.faces)) {
      const a = points[face[0]], b = points[face[1]], c = points[face[2]];
      const dx = b[0]-a[0], dy = b[1]-a[1], ux = c[0]-a[0], uy = c[1]-a[1];
      const area = dx * uy - dy * ux;
      if (area > -.04) continue;
      const ax=b[3]-a[3], ay=b[4]-a[4], az=b[2]-a[2];
      const bx=c[3]-a[3], by=c[4]-a[4], bz=c[2]-a[2];
      const nx=ay*bz-az*by, ny=az*bx-ax*bz, nz=ax*by-ay*bx;
      const n = Math.hypot(nx, ny, nz) || 1;
      const light = Math.max(0, Math.min(1, (-.43 * nx - .72 * ny - .16 * nz) / n));
      const rim = (1 - Math.abs(nz/n)) ** 3;
      const l = light ** 1.45, cold = body.ice ? 1 : 0;
      // 一个上方的太阳和蓝色星环散射光，不对整块岩体作统一明暗渐变。
      const red = 14 + (174 - cold*60)*l + rim*30;
      const green = 19 + (130 + cold*32)*l + rim*(53 + pulse);
      const blue = 33 + (104 + cold*92)*l + rim*(74 + pulse);
      g.fillStyle = g.strokeStyle = 'rgb('+ (red|0) +','+ (green|0) +','+ (blue|0) +')';
      g.beginPath(); g.moveTo(a[0],a[1]); g.lineTo(b[0],b[1]); g.lineTo(c[0],c[1]); g.closePath();
      g.fill(); g.stroke();
    }
  }

  LP.scene({
    id: "space",
    name: "星际航行",
    tagline: "穿越碎石带，追踪深空信号",
    actionLabel: "跃迁",
    art: {src:"img/scenes/space.webp", focus:.65, hint:"左右移动对准导航环，轻点舷窗或按空格跃迁"},
    icon: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5c2.6 1.6 3.6 4.4 3 7.6L9.6 11H6.4L5 9.1C4.4 5.9 5.4 3.1 8 1.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="8" cy="6.2" r="1.3" fill="currentColor"/><path d="M6.6 12.6 8 14.6l1.4-2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
    carriers: [],

    init(S, resized) {
      getTextures();
      getRockAtlas();
      getShipSprites();
      getBobbleSprites();
      getEasterSprites();

      if (!this.flight) this.flight = makeFlight();
      if (!this.stars) {
        const random = U.rng(3815);
        this.stars = Array.from({length: 980}, (_, i) => makeStar(i, random));
      }
      if (!this.cabinDust) {
        const r = U.rng(331);
        this.cabinDust = Array.from({ length: 24 }, () => ({
          x: r(), y: r(), s: 0.7 + r() * 1.3,
          vx: (r() - 0.5) * 0.012, vy: -0.008 - r() * 0.01,
          ph: r() * 6.28,
        }));
      }
      if (!this.ambientEvents) {
        this.ambientEvents = [];
        this.nextAmbientAt = (S.t || 0) + 3.5;
      }
      if (!this.bobble) {
        this.bobble = {
          ang: 0, angV: 0, dx: 0, dy: 0, vx: 0, vy: 0,
          antX: 0, antVx: 0,
          nextBlink: (S.t || 0) + 2.8, blinkEnd: 0,
          nextNudge: (S.t || 0) + 7.5,
        };
      }
      if (this.easterCount === undefined) this.easterCount = 0;
      if (!this.nextEasterAt) this.nextEasterAt = (S.t || 0) + U.rand(46, 54);

      this.hx = this.hx || 0;
      this.hy = this.hy || 0;
      this.prevHx = this.hx;
      this.prevHy = this.hy;
      this.prevHvx = 0;
      this.prevHvy = 0;
      this.prerender(S, resized);

      if (!this._wired) {
        this._wired = true;
        S.on("safe", () => { if (S.scene === this) this.prerender(S, true); });
        S.on("summary", () => { if (S.scene === this) this.layoutScreens(S); });
        S.on("reveal", () => {
          if (S.scene === this && this.bobble) {
            this.bobble.angV += (Math.random() < 0.5 ? 1 : -1) * 5.2;
            this.bobble.vy -= 48;
          }
        });
      }
    },

    acquireX(S) {
      const {l, r} = S.safe;
      const w = r - l;
      if (S.compact) return l + w * .61;
      return l + w * (this.mobile ? .70 : w < 800 ? .74 : w < 1100 ? .63 : .545);
    },

    adaptTargets(S) {
      // 改变窗口宽度或收放侧栏时重算飞行路线。已经揭晓过的点子继续退场。
      for (const c of this.carriers) {
        const x = this.acquireX(S), y = S.H * (this.mobile ? .42 : .352);
        const dx = x - c.revX, dy = y - c.revY;
        if (c.startX != null) { c.startX += dx; c.startY += dy; }
        c.x += dx; c.y += dy;
        c.revX = x; c.revY = y;
        if (c.kind === "rock") c.maxR = Math.min(this.mobile ? 44 : 72, S.H * .128);
      }
    },

    interact(x, y, S=LP.stage, command=false) {
      if (S.reduceMotion || !this.flight) return;
      const f = this.flight;
      // 舷窗内的点击定位跃迁闪光。空格与点击仪表等价，瞄向前方。
      const aimed = !command && Number.isFinite(x) && Number.isFinite(y) && y < this.top;
      const tx = aimed ? x : f.focusX ?? this.cx;
      const ty = aimed ? y : f.focusY ?? this.cy;
      f.pulse = {age: 0, x: tx / S.W, y: ty / S.H};
      f.shake = .66;
      if (this.bobble) {
        this.bobble.angV += tx < this.cx ? 2.7 : -2.7;
        this.bobble.vy = -52;
      }
      S.dirty = true;
    },

    advanceFlight(dt, t, S, raw) {
      const f = this.flight, v = S.view || {};
      const atlas = CACHE.rockAtlas;
      if (atlas.ready < atlas.frames && !S.reduceMotion) {
        const limit = performance.now() + 2;
        do { atlas.steps.next(); } while (atlas.ready < atlas.frames && performance.now() < limit);
      }
      const turn = v.steer || 0, side = v.side || 0;
      const follow = 1 - Math.exp(-raw * 6);
      f.turn += (turn - f.turn) * follow;
      f.throttle += ((v.throttle || 0) - f.throttle) * follow;
      const cruise = S.reduceMotion ? 0 : (v.speed ?? 1);
      if (S.reduceMotion) {
        f.pulse = null; f.turn = f.throttle = f.shake = 0;
      }
      f.surge = 0;
      if (f.pulse) {
        const a = f.pulse.age += raw;
        f.surge = smoothstep(.1,.52,a) * (1-smoothstep(.92,2.72,a));
        if (a > 2.72) f.pulse = null;
      }
      f.shake *= Math.exp(-raw * 4.7);
      f.speed = cruise + f.surge * (cruise ? 5.5 : 0);
      f.fov = 1 - .026 * Math.max(0, cruise-1) - .116 * f.surge;
      f.yaw = (v.yaw || 0) * .31 + side * .046 + f.turn * .032;
      f.pitch = (v.pitch || 0) * .21 - f.throttle * .018;
      f.bank = f.turn * .153 + side * .019 + f.yaw * .064;
      f.heading = Math.round(42 + 15 * side + 7 * f.turn);
      const lastX = f.cameraX;
      f.cameraX = side * 19;
      f.cosYaw = Math.cos(f.yaw); f.sinYaw = Math.sin(f.yaw);
      f.cosPitch = Math.cos(f.pitch); f.sinPitch = Math.sin(f.pitch);
      f.lens = this.focal * f.fov;
      f.cx = this.cx; f.cy = this.cy;
      const front = project(f, 0, 0, 1, f.a);
      const ca = Math.cos(f.bank), sa = Math.sin(f.bank);
      f.focusX = f.cx + (front.x-f.cx)*ca + (front.y-f.cy)*sa;
      f.focusY = f.cy + (front.y-f.cy)*ca - (front.x-f.cx)*sa;
      // 座椅与外界有不同的旋转中心，惯性位移远小于舷窗外的偏移。
      const power = cruise * .26 + 2 * f.surge + f.shake * 4.5;
      const gain = S.reduceMotion ? 0 : this.mobile ? .5 : 1;
      this.hx = U.clamp(gain * (-f.yaw * 77 + f.turn * 7 + Math.sin(t*.67)*2.1 + Math.sin(t*33)*power), -38, 38);
      this.hy = gain * (f.pitch * 70 + Math.cos(t*.95)*1.9 + Math.cos(t*42)*power + 5*f.surge);

      const travel = dt * CRUISE * f.speed;
      f.distance += travel;
      // 飞船沿水平航道移动。转头、侧倾只改变投影，判定用航道坐标和环的后端面。
      if (f.gateSignal) {
        f.gateSignal.age += raw;
        if (!S.zen || S.reduceMotion || f.gateSignal.age >= 1.85) f.gateSignal = null;
      }
      const before = f.gateZ + GATE_DEPTH + GATE_LEAN * (lastX - f.gateX);
      f.gateZ -= travel;
      const after = f.gateZ + GATE_DEPTH + GATE_LEAN * (f.cameraX - f.gateX);
      if (after <= 0 && travel > 0) {
        if (S.zen && !S.reduceMotion) {
          const crossingX = before > 0 ? U.lerp(lastX, f.cameraX, before / (before - after)) : f.cameraX;
          const offset = crossingX - f.gateX;
          const through = Math.abs(offset) < GATE_RADIUS;
          f.gateSignal = { age: 0, offset, through, color: through ? "#82ffe0" : "#ffbc79" };
        }
        f.gateZ += 1720;
        f.gateIndex = S.zen ? (f.gateIndex + 1) % GATE_ROUTE.length : 0;
        f.gateX = GATE_ROUTE[f.gateIndex];
      }
      f.gateMix += ((this.carriers.length ? .18 : 1) - f.gateMix) * (1-Math.exp(-raw*5));
      for (const star of this.stars) {
        star.z -= travel;
        if (star.z <= 9) {
          star.z += 404;
          // 重生于远端时绕航向轴转一个黄金角，避免短周期地重复同一束星流。
          const x=star.x, y=star.y/.54;
          star.x = x * -.737368878 - y * .675490294;
          star.y = .54 * (x * .675490294 - y * .737368878);
        }
      }
      for (const rock of f.rocks) {
        rock.spin += dt * rock.rotation;
        rock.z -= travel;
        if (rock.z <= 20) rock.z += 930;
      }
      f.rocks.sort((a,b) => b.z-a.z);
    },

    layoutGeometry(S) {
      const { W, H } = S;
      const mobile = W <= 760;
      this.mobile = mobile;
      this.tight = S.compact && H < 286;
      this.clearLeft = S.dispatch ? 0 : document.querySelector(".welcome")?.getBoundingClientRect().right || 0;
      const safeW = Math.max(240, S.safe.r - S.safe.l);
      this.cx = S.safe.l + safeW * .5;
      this.top = H * (this.tight ? .596 : S.compact ? .622 : mobile ? .68 : .644);
      if (S.zen && mobile && H > W) {
        // 短屏竖握时给下方的摇杆、手指和转向惯性预留空间。
        const panel = 22 + Math.min(100, H * .129);
        this.top = U.clamp(H - 156 - panel, H * .54, this.top);
      }
      this.cy = H * (S.compact ? .405 : mobile ? .39 : .347);
      this.focal = Math.max(W * .585, Math.min(W, H) * .865);
      this.starPos = mobile
        ? { x: W * (S.compact ? .594 : .27), y: S.compact ? Math.max(62,H*.19) : H*.215, scale: S.compact ? .315 : .62 }
        : { x: S.safe.l + safeW * .565, y: H * .175, scale: Math.min(1, H / 710) };
      this.planetSpec = {
        px: S.safe.l + safeW * (mobile ? .758 : .769),
        py: H * (S.compact ? .348 : mobile ? .305 : .33),
        pr: Math.min(safeW * (mobile ? .125 : .104), H * (S.compact ? .126 : .143)),
      };
    },

    prerender(S) {
      const { W, H } = S;
      const pad = 42;
      this.pad = pad;
      this.layoutGeometry(S);

      const bgKey = `${W}x${H}_${S.dpr}`;
      if (this._bgKey !== bgKey) {
        this._bgKey = bgKey;
        this.renderSpaceBackdrop(S, pad);
      }

      const pKey = `${Math.round(this.planetSpec.pr * 2)}_${S.dpr}`;
      if (this._pKey !== pKey) {
        this._pKey = pKey;
        this.renderPlanet(S);
      }
      this.renderCockpit(S, pad);
      this.adaptTargets(S);
    },

    /** 烘焙深空背景 + 银河星带 + 暗尘埃带 + 克制优雅的纤维星云 + 恒星周边深邃对比口袋 */
    renderSpaceBackdrop(S, pad) {
      const { W, H } = S;
      const lw = W + pad * 2;
      const skyH = Math.ceil(H * .86 + pad * 2);
      const scale = Math.min(S.dpr, 1.2, Math.sqrt(2000000 / (lw * skyH)));
      const mobile = this.mobile;

      const [bg, g] = U.layer(lw, skyH, scale);
      g.fillStyle = U.vgrad(g, 0, skyH, [
        [0, "#02040b"],
        [0.45, "#050916"],
        [0.85, "#080b1c"],
        [1, "#060812"],
      ]);
      g.fillRect(0, 0, lw, skyH);

      const nw = Math.max(96, Math.min(700, Math.round(lw * 0.41)));
      const nh = Math.max(72, Math.min(460, Math.round(skyH * 0.41)));
      const [nebSmall, nsg] = U.layer(nw, nh, 1);
      const img = nsg.createImageData(nw, nh);
      const d = img.data;

      const cosG = Math.cos(-0.46), sinG = Math.sin(-0.46);
      const starNx = (this.starPos.x + pad) / lw;
      const starNy = (this.starPos.y + pad) / skyH;

      for (let y = 0; y < nh; y++) {
        const ny = y / nh;
        for (let x = 0; x < nw; x++) {
          const nx = x / nw;

          // 严格保护左上角问候语区（约 520x380px）处于静谧深邃星空下
          const gxMask = mobile
            ? smoothstep(0.18, 0.62, nx) * 0.55 + smoothstep(0.38, 0.66, ny) * 0.9
            : smoothstep(0.32, 0.52, nx) * 0.85 + smoothstep(0.46, 0.74, ny) * 0.85;
          const quietCorner = .74 + .26 * Math.min(1, gxMask);

          // 恒星正后方保留一片较深的天鹅绒宇宙背景，衬托纯正恒星日冕与衍射芒
          const starDist = Math.hypot((nx - starNx) * 1.4, ny - starNy);
          const starPocket = 0.45 + 0.55 * smoothstep(0.04, 0.19, starDist);

          const dx = nx - 0.56, dy = ny - 0.54;
          const u = dx * cosG - dy * sinG;
          const v = dx * sinG + dy * cosG;
          const band = Math.exp(-v * v * 9.5) * (0.68 + 0.32 * Math.cos(u * 2.1));

          const wx = fbm(nx * 4.2 + 1.7, ny * 4.2 + 6.3, 3);
          const wy = fbm(nx * 4.2 + 9.4, ny * 4.2 + 2.8, 3);
          const qx = nx * 5.2 + wx * 1.9;
          const qy = ny * 5.2 + wy * 1.9;

          const fil1 = ridgeFbm(qx, qy, 4);
          const fil2 = ridgeFbm(qx * 1.7 + 7.1, qy * 1.7 + 3.9, 3);
          const coreCloud = fbm(nx * 3.1 + wx * 1.2 + 14.0, ny * 3.1 + wy * 1.2 + 4.2, 4);

          const dustNoise = ridgeFbm(nx * 6.8 + wx * 2.1 + 27.0, ny * 6.8 + wy * 2.1 + 19.0, 4);
          const dustLane = smoothstep(0.46, 0.73, dustNoise) * (0.55 + 0.45 * band);
          const transmittance = 1.0 - dustLane * 0.9;

          const shockEdge = smoothstep(0.42, 0.53, dustNoise) * (1 - smoothstep(0.53, 0.66, dustNoise));

          const emRose = Math.max(0, fil1 - 0.42) * 1.3 * (0.35 + 0.85 * band) + shockEdge * 0.38 * band;
          const emCyan = Math.max(0, fil2 - 0.41) * 1.85 * smoothstep(0.32, 0.88, nx);
          const plunge = fbm(qx * 4, qy * 5, 4);
          const milky = Math.max(0, coreCloud - .27) * 1.9 * band * (.24 + plunge * 1.32);

          // 电影感克制星云色彩（深青蓝、暖古铜琥珀、玫瑰紫晶）
          const m = transmittance * quietCorner * starPocket;
          const R = (146 * emRose + 34 * emCyan + 135 * milky + 215 * shockEdge * band * 0.55) * m;
          const G = (68 * emRose + 158 * emCyan + 156 * milky + 122 * shockEdge * band * 0.48) * m;
          const B = (128 * emRose + 206 * emCyan + 207 * milky + 92 * shockEdge * band * 0.35) * m;
          const A = Math.min(240, (emRose * 78 + emCyan * 116 + milky * 125) * (0.25 + 0.75 * transmittance) * quietCorner * starPocket);

          // 由高频尘埃和热气体构成倾斜的银河核心，在局部出现亮纹与断裂暗带。
          const plane = ny - .68 + (nx-.36)*.8 + (wx-.42)*.26;
          const glow = Math.exp(-19*plane*plane);
          const core = Math.exp(-235*plane*plane);
          const cloud = fbm(nx*41+qx,ny*32+qy,3);
          const darkDust = smoothstep(.31,.67,cloud*.66 + dustNoise*.34);
          const lum = (glow*.42 + core*.66) * (.28 + plunge*.85) * darkDust * .82;
          const hot = smoothstep(.13,.84,nx);
          const idx = (y * nw + x) * 4;
          d[idx] = Math.min(255, R + lum*(186 - hot*104));
          d[idx + 1] = Math.min(255, G + lum*(150 + hot*48));
          d[idx + 2] = Math.min(255, B + lum*(186 + hot*55));
          d[idx + 3] = Math.min(242, A + lum*175 + glow*26);
        }
      }
      nsg.putImageData(img, 0, 0);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.drawImage(nebSmall, 0, 0, lw, skyH);

      // 数千颗多色温星点
      const r = U.rng(2026);
      const starCols = ["#b7d5ff", "#e8f0ff", "#fff7ea", "#ffdba8", "#ffae70"];
      const count = mobile ? 1600 : 3000;
      for (let i = 0; i < count; i++) {
        let sx = r() * lw, sy = r() * skyH;
        if (r() < 0.45) {
          const t = r();
          sx = lw * (0.12 + t * 0.85) + (r() - 0.5) * lw * 0.24;
          sy = skyH * (0.82 - t * 0.65) + (r() - 0.5) * skyH * 0.26;
          if (sx < 0 || sx > lw || sy < 0 || sy > skyH) continue;
        }
        const b = Math.pow(r(), 2.4);
        const temp = r();
        const col = temp < 0.22 ? starCols[0] : temp < 0.58 ? starCols[1] : temp < 0.8 ? starCols[2] : temp < 0.93 ? starCols[3] : starCols[4];
        const inGreet = sx < pad + (mobile ? 330 : 490) && sy < pad + (mobile ? 320 : 410);
        const alpha = (0.16 + b * 0.82) * (inGreet ? 0.55 : 1.0);
        const sz = b > 0.92 ? 1.75 : b > 0.72 ? 1.2 : 0.85;
        g.fillStyle = U.rgba(col, alpha);
        if (sz > 1.35) {
          g.beginPath(); g.arc(sx, sy, sz * 0.52, 0, Math.PI * 2); g.fill();
          if (b > 0.965 && !inGreet) U.glow(g, sx, sy, 6, col, 0.34);
        } else {
          g.fillRect(sx, sy, sz, sz);
        }
      }

      for (let i=0; i < (mobile ? 1200 : 4200); i++) {
        const u=r(), v=.68-(u-.36)*.8+(r()+r()+r()-1.5)*.23;
        const bright=r()**4;
        const color=u>.46?"#a7defd":"#ffdfb8";
        g.fillStyle=U.rgba(color,.12+bright*.46);
        g.fillRect(u*lw,v*skyH,.55+bright*.8,.55+bright*.8);
      }
      // 年轻亮星团嵌入星云亮核（锐利星点 + 克制柔光）
      const clX = pad + (mobile ? W * 0.68 : S.safe.l + (S.safe.r - S.safe.l) * 0.66);
      const clY = pad + H * (mobile ? 0.57 : 0.31);
      for (let i = 0; i < (mobile ? 14 : 22); i++) {
        const ang = r() * Math.PI * 2;
        const dist = Math.pow(r(), 1.35) * (mobile ? 46 : 86);
        const sx = clX + Math.cos(ang) * dist * 1.2;
        const sy = clY + Math.sin(ang) * dist * 0.72;
        const sz = 0.75 + r() * 1.15;
        U.glow(g, sx, sy, sz * (mobile ? 3.8 : 4.6), i % 3 === 0 ? "#8de3ff" : "#cfe4ff", mobile ? 0.22 : 0.28);
        g.fillStyle = "#ffffff";
        g.beginPath(); g.arc(sx, sy, sz * 0.55, 0, Math.PI * 2); g.fill();
      }

      // 远景旋涡星系（避开载体核心区与问候语区）
      const gx = pad + (mobile ? W * 0.21 : S.safe.l + (S.safe.r - S.safe.l) * 0.88);
      const gy = pad + H * (mobile ? 0.61 : 0.13);
      g.save();
      g.translate(gx, gy);
      g.rotate(-0.42);
      g.scale(1, 0.34);
      U.glow(g, 0, 0, mobile ? 46 : 68, "#7e9dff", 0.26);
      U.glow(g, 0, 0, mobile ? 22 : 32, "#ffd9a8", 0.52);
      U.glow(g, 0, 0, 10, "#fff5e4", 0.88, 0.25);
      for (let arm = 0; arm < 2; arm++) {
        for (let k = 0; k < 50; k++) {
          const t = k / 50;
          const ang = arm * Math.PI + t * 3.1;
          const rr = (mobile ? 5 : 8) + t * (mobile ? 28 : 44);
          const px = Math.cos(ang) * rr + (r() - 0.5) * 3.5;
          const py = Math.sin(ang) * rr + (r() - 0.5) * 3.5;
          g.fillStyle = U.rgba(t < 0.35 ? "#ffe5c2" : "#9dc6ff", (1 - t) * 0.32);
          g.beginPath(); g.arc(px, py, 1.2 + (1 - t) * 1.4, 0, Math.PI * 2); g.fill();
        }
      }
      g.restore();
      this.bg = bg;
      this.skyH = skyH;

      // 中景悬浮细丝星云层
      const mw = Math.max(80, Math.min(488, Math.round(lw * 0.32)));
      const mh = Math.max(60, Math.min(300, Math.round(skyH * 0.32)));
      const [nebSmall2, n2g] = U.layer(mw, mh, 1);
      const img2 = n2g.createImageData(mw, mh);
      const d2 = img2.data;
      for (let y = 0; y < mh; y++) {
        const ny = y / mh;
        for (let x = 0; x < mw; x++) {
          const nx = x / mw;
          const quiet = smoothstep(0.24, 0.54, nx) + smoothstep(0.42, 0.70, ny) * 0.7;
          const w1 = fbm(nx * 5.0 + 31.4, ny * 5.0 + 12.7, 3);
          const fil = ridgeFbm(nx * 6.5 + w1 * 1.6 + 8.1, ny * 6.5 - w1 * 1.2 + 19.3, 4);
          const mask = Math.exp(-((nx - 0.68) ** 2 * 3.8 + (ny - 0.45) ** 2 * 5.5));
          const a = Math.max(0, fil - 0.48) * 2.4 * mask * Math.min(1, quiet);
          const idx = (y * mw + x) * 4;
          d2[idx] = 88; d2[idx + 1] = 202; d2[idx + 2] = 242;
          d2[idx + 3] = Math.min(154, a * 87);
        }
      }
      n2g.putImageData(img2, 0, 0);
      const [nebMid, nmg] = U.layer(lw, skyH, 0.85);
      nmg.imageSmoothingEnabled = true;
      nmg.imageSmoothingQuality = "high";
      nmg.drawImage(nebSmall2, 0, 0, lw, skyH);
      this.nebMid = nebMid;

      // 英雄级闪烁亮星表
      this.brightStars = [];
      const bCount = mobile ? 9 : 16;
      for (let i = 0; i < bCount * 3 && this.brightStars.length < bCount; i++) {
        const bx = pad + W * (0.06 + r() * 0.88);
        const by = pad + H * (0.08 + r() * 0.54);
        if (bx < pad + 50 || by < pad + 30) continue;
        this.brightStars.push({
          x: bx - pad, y: by - pad,
          r: 1.25 + r() * 1.2,
          ray: 8 + r() * 12,
          col: starCols[(r() * starCols.length) | 0],
          ph: r() * 6.28,
          sp: 0.9 + r() * 1.8,
        });
      }
    },

    /** 逐像素真 3D 球面与倾斜星环光线相交烘焙 */
    renderPlanet(S) {
      const { px, py, pr } = this.planetSpec;
      const pw = Math.ceil(pr * 5.2);
      const ph = Math.ceil(pr * 2.85);
      const cxp = pw * 0.5;
      const cyp = ph * 0.52;
      const scale = Math.min(S.dpr, 1.45, Math.sqrt(475000 / (pw * ph)));
      const [pl, pg] = U.layer(pw, ph, scale);

      const cw = pl.width, ch = pl.height;
      const img = pg.createImageData(cw, ch);
      const data = img.data;

      let lx = this.starPos.x - px;
      let ly = this.starPos.y - py;
      let lz = pr * 1.45;
      const lm = Math.hypot(lx, ly, lz) || 1;
      lx /= lm; ly /= lm; lz /= lm;

      const tilt = -0.29, pitch = 0.28;
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const rx0 = 0, ry0 = cp, rz0 = sp;
      const rnx = rx0 * ct - ry0 * st;
      const rny = rx0 * st + ry0 * ct;
      const rnz = rz0;

      const ringDensity = (rr) => {
        if (rr < 1.36 || rr > 2.38) return null;
        let alpha = 0, tone = 0.5;
        if (rr < 1.54) {
          alpha = 0.14 * smoothstep(1.36, 1.42, rr);
          tone = 0.22;
        } else if (rr < 1.91) {
          const fine = 0.8 + 0.2 * Math.sin(rr * 115) * Math.cos(rr * 43);
          alpha = (0.55 + 0.28 * Math.sin((rr - 1.54) * 14)) * fine;
          tone = 0.86 * fine;
        } else if (rr < 1.975) {
          alpha = 0.03;
          tone = 0.15;
        } else if (rr <= 2.32) {
          const encke = Math.abs(rr - 2.21) < 0.012 ? 0.15 : 1.0;
          const fine = 0.85 + 0.15 * Math.sin(rr * 165);
          alpha = (0.42 - (rr - 1.975) * 0.45) * fine * encke;
          tone = 0.66 * fine;
        } else {
          const f = Math.exp(-((rr - 2.355) ** 2) / 0.00018);
          alpha = f * 0.38;
          tone = 0.78;
        }
        return { alpha: Math.max(0, Math.min(0.92, alpha)), tone };
      };

      const toPlanetLocal = (vx, vy, vz) => {
        const x1 = vx * ct + vy * st;
        const y1 = -vx * st + vy * ct;
        return [x1, y1 * cp + vz * sp, -y1 * sp + vz * cp];
      };

      const invScale = 1 / scale;
      const cxDev = cxp * scale, cyDev = cyp * scale;
      const maxX = pr * 2.48, maxY = pr * 1.45;

      for (let pyi = 0; pyi < ch; pyi++) {
        const y = (pyi - cyDev) * invScale / pr;
        if (Math.abs(y * pr) > maxY) continue;
        for (let pxi = 0; pxi < cw; pxi++) {
          const x = (pxi - cxDev) * invScale / pr;
          if (Math.abs(x * pr) > maxX) continue;

          const r2 = x * x + y * y;
          const hasSphere = r2 < 1.0;

          const zRing = -(rnx * x + rny * y) / rnz;
          const rr = Math.hypot(x, y, zRing);
          const ringSample = ringDensity(rr);

          let outR = 0, outG = 0, outB = 0, outA = 0;
          let zSphere = -1e9;

          if (!hasSphere && r2 < 1.15) {
            const dist = Math.sqrt(r2);
            const [nx, ny] = [x / dist, y / dist];
            const ndotl = nx * lx + ny * ly;
            const halo = Math.exp(-(dist - 1.0) * 47) * smoothstep(-0.18, 0.72, ndotl);
            outR = 148; outG = 208; outB = 255; outA = halo * 0.45;
          }

          if (hasSphere) {
            zSphere = Math.sqrt(1 - r2);
            const [lxP, lyP, lzP] = toPlanetLocal(x, y, zSphere);
            const lat = Math.asin(Math.max(-1, Math.min(1, lyP)));
            const lon = Math.atan2(lxP, lzP);

            const shear = Math.sin(lat * 11.0) * 0.16;
            const warp1 = fbm(lon * 2.4 + shear + 2.1, lat * 6.5 + 4.4, 3);
            const warp2 = fbm(lon * 4.8 + warp1 * 1.4 + 8.3, lat * 12.0 + warp1 * 0.9, 3);
            const filaments = fbm(lon*12 + warp2*4, lat*38 + warp1*6, 3);
            const latTurb = lat + (warp1 - .5)*.18 + (warp2 - .5)*.076 + (filaments - .5)*.037;

            const bandWave = Math.sin(latTurb * 19.0) * 0.5 + 0.5;
            const fineBand = Math.sin(latTurb * 44.0 + warp2 * 3.2) * 0.5 + 0.5;
            const jet = .5*(1+Math.sin(latTurb*129 + warp1*3));
            const bandMix = U.clamp(bandWave*.51 + fineBand*.22 + warp2*.14 + filaments*.12 + jet*.065,0,1);

            let pR, pG, pB;
            if (bandMix < 0.35) {
              const t = bandMix / 0.35;
              pR = U.lerp(116, 168, t); pG = U.lerp(62, 95, t); pB = U.lerp(56, 74, t);
            } else if (bandMix < 0.7) {
              const t = (bandMix - 0.35) / 0.35;
              pR = U.lerp(168, 224, t); pG = U.lerp(95, 168, t); pB = U.lerp(74, 126, t);
            } else {
              const t = (bandMix - 0.7) / 0.3;
              pR = U.lerp(224, 244, t); pG = U.lerp(168, 214, t); pB = U.lerp(126, 180, t);
            }

            const polar = smoothstep(0.62, 1.32, Math.abs(lat));
            pR = U.lerp(pR, 128, polar * 0.55);
            pG = U.lerp(pG, 146, polar * 0.45);
            pB = U.lerp(pB, 174, polar * 0.5);

            // 南半球主涡旋大琥珀斑（带亮杏色环领）
            const sd1 = Math.hypot((lon - 0.32) / 0.24, (lat + 0.27) / 0.115);
            if (sd1 < 1.35) {
              const swirl = Math.sin(sd1 * 13 + Math.atan2(lat + 0.27, lon - 0.32) * 2) * 0.5 + 0.5;
              const collar = smoothstep(1.35, 1.0, sd1) * smoothstep(0.7, 1.0, sd1);
              const sm = smoothstep(1.15, 0.2, sd1);
              pR = U.lerp(pR, 218 + swirl * 26, sm * 0.86) + collar * 24;
              pG = U.lerp(pG, 102 + swirl * 34, sm * 0.86) + collar * 20;
              pB = U.lerp(pB, 68 + swirl * 20, sm * 0.86) + collar * 14;
            }
            const sd2 = Math.hypot((lon + 0.38) / 0.16, (lat - 0.31) / 0.08);
            if (sd2 < 1.2) {
              const sm2 = smoothstep(1.2, 0.2, sd2);
              pR = U.lerp(pR, 232, sm2 * 0.72);
              pG = U.lerp(pG, 236, sm2 * 0.72);
              pB = U.lerp(pB, 245, sm2 * 0.72);
            }

            let ringShadow = 1.0;
            const denom = rnx * lx + rny * ly + rnz * lz;
            if (Math.abs(denom) > 0.001) {
              const tHit = -(rnx * x + rny * y + rnz * zSphere) / denom;
              if (tHit > 0) {
                const hx = x + tHit * lx, hy = y + tHit * ly, hz = zSphere + tHit * lz;
                const rs = ringDensity(Math.hypot(hx, hy, hz));
                if (rs) ringShadow = 1.0 - rs.alpha * 0.8;
              }
            }

            const ndotl = x * lx + y * ly + zSphere * lz;
            const lambert = smoothstep(-0.14, 0.78, ndotl) * ringShadow;
            const limbDark = Math.pow(Math.max(0.08, zSphere), 0.24);
            const termGlow = Math.exp(-((ndotl - 0.03) ** 2) / 0.022) * ringShadow;
            const atmoRim = Math.pow(1 - zSphere, 2.9) * smoothstep(-0.12, 0.55, ndotl);

            const nightR = 11, nightG = 14, nightB = 28;
            const sR = nightR + pR * lambert * limbDark * 1.04 + termGlow * 72 + atmoRim * 122;
            const sG = nightG + pG * lambert * limbDark * 1.0 + termGlow * 30 + atmoRim * 182;
            const sB = nightB + pB * lambert * limbDark * 0.96 + termGlow * 10 + atmoRim * 240;

            outR = sR; outG = sG; outB = sB;
            outA = smoothstep(1.0, 0.985, Math.sqrt(r2));
          }

          // 星环绘制：处于行星阴影区时大幅降低反射亮度与遮挡度，不产生生硬暗灰糊块
          if (ringSample && (!hasSphere || zRing > zSphere)) {
            const proj = x * lx + y * ly + zRing * lz;
            let planetShadowOnRing = 1.0;
            if (proj < 0) {
              const px2 = x - proj * lx, py2 = y - proj * ly, pz2 = zRing - proj * lz;
              const perpDist = Math.hypot(px2, py2, pz2);
              if (perpDist < 1.045) {
                planetShadowOnRing = 0.05 + 0.95 * smoothstep(0.955, 1.045, perpDist);
              }
            }
            const t = ringSample.tone;
            const rCol = U.lerp(168, 246, t) * planetShadowOnRing + 14 * (1 - planetShadowOnRing);
            const gCol = U.lerp(144, 220, t) * planetShadowOnRing + 18 * (1 - planetShadowOnRing);
            const bCol = U.lerp(138, 198, t) * planetShadowOnRing + 34 * (1 - planetShadowOnRing);
            // 阴影中的冰粒不再强烈反光，只保留轻微暗影轮廓，让后方星云自然透现
            const ra = ringSample.alpha * (0.28 + 0.72 * planetShadowOnRing);

            outR = rCol * ra + outR * (1 - ra) * outA;
            outG = gCol * ra + outG * (1 - ra) * outA;
            outB = bCol * ra + outB * (1 - ra) * outA;
            outA = ra + outA * (1 - ra);
            if (outA > 0.001) {
              outR /= outA; outG /= outA; outB /= outA;
            }
          }

          if (outA <= 0.002) continue;
          const idx = (pyi * cw + pxi) * 4;
          data[idx] = Math.min(255, Math.max(0, outR));
          data[idx + 1] = Math.min(255, Math.max(0, outG));
          data[idx + 2] = Math.min(255, Math.max(0, outB));
          data[idx + 3] = Math.min(255, Math.round(outA * 255));
        }
      }
      pg.putImageData(img, 0, 0);

      // 陨石坑卫星
      const mr = Math.max(5, pr * .144);
      const mScale = 2;
      const mDiam = Math.ceil(mr * 2.5);
      const [mCv, mg] = U.layer(mDiam, mDiam, mScale);
      const mcw = mCv.width, mch = mCv.height, mh = mcw * 0.5, mrDev = mr * mScale;
      const mImg = mg.createImageData(mcw, mch);
      const md = mImg.data;
      const mCraters = [
        { x: -0.25, y: -0.28, z: 0.92, r: 0.34 },
        { x: 0.42, y: 0.16, z: 0.89, r: 0.24 },
        { x: -0.58, y: 0.32, z: 0.74, r: 0.28 },
        { x: 0.14, y: -0.58, z: 0.80, r: 0.22 },
        { x: 0.48, y: -0.45, z: 0.75, r: 0.18 },
      ];
      for (let pyi = 0; pyi < mch; pyi++) {
        const dy = (pyi - mh) / mrDev;
        for (let pxi = 0; pxi < mcw; pxi++) {
          const dx = (pxi - mh) / mrDev;
          const r2 = dx * dx + dy * dy;
          if (r2 >= 1.0) continue;
          const dz = Math.sqrt(1 - r2);
          const maria = fbm(dx * 3.1 + 7.2, dy * 3.1 + dz * 2.2 + 3.4, 3);
          const reg = fbm(dx * 12 + 1.1, dy * 12 + 4.8, 2);
          let nx = dx, ny = dy, nz = dz, bowl = 0, rim = 0;
          for (const mc of mCraters) {
            const ang = Math.acos(Math.max(-1, Math.min(1, dx * mc.x + dy * mc.y + dz * mc.z)));
            const u = ang / mc.r;
            if (u < 1.28) {
              if (u < 1.0) {
                bowl = Math.max(bowl, (1 - u * u) * 0.45);
                nx -= (dx - mc.x) * 0.48 * (1 - u * 0.4);
                ny -= (dy - mc.y) * 0.48 * (1 - u * 0.4);
              } else {
                const k = 1 - Math.abs(u - 1.05) / 0.23;
                rim = Math.max(rim, Math.max(0, k));
                nx += (dx - mc.x) * 0.3 * Math.max(0, k);
                ny += (dy - mc.y) * 0.3 * Math.max(0, k);
              }
            }
          }
          const nm = Math.hypot(nx, ny, nz) || 1;
          nx /= nm; ny /= nm; nz /= nm;
          const ndotl = nx * lx + ny * ly + nz * lz;
          const diff = smoothstep(-0.12, 0.85, ndotl);
          const alb = U.lerp(110, 206, smoothstep(0.32, 0.72, maria)) + (reg - 0.5) * 26;
          const lit = (0.09 + diff * 1.08 + rim * diff * 0.28) * (1 - bowl * 0.35);
          const rEdge = smoothstep(1.0, 0.92, Math.sqrt(r2));
          const idx = (pyi * mcw + pxi) * 4;
          md[idx] = Math.min(255, alb * lit + 14 * (1 - diff));
          md[idx + 1] = Math.min(255, (alb + 4) * lit + 18 * (1 - diff));
          md[idx + 2] = Math.min(255, (alb + 14) * lit + 32 * (1 - diff));
          md[idx + 3] = Math.round(rEdge * 255);
        }
      }
      mg.putImageData(mImg, 0, 0);
      this.moon = {canvas:mCv, size:mDiam};

      this.planet = pl;
      this.planetCxp = cxp;
      this.planetCyp = cyp;
      this.planetW = pw;
      this.planetH = ph;
    },

    /** 烘焙驾驶舱：保证侧翼开关模块无论点子栏开合始终稳妥入框，操纵杆直接嵌在倾角翼台面板上 */
    renderCockpit(S, pad) {
      const { W, H } = S;
      const lw = W + pad * 2, lh = H + pad * 2;
      const cx = pad + this.cx;
      const top = pad + this.top;
      const mobile = this.mobile;
      const { metalCv, carbCv } = getTextures();

      const scale = Math.min(S.dpr, 1.5, Math.sqrt(2600000 / (lw * lh)));
      const [ck, g] = U.layer(lw, lh, scale);
      const metalPat = g.createPattern(metalCv, "repeat");
      const carbPat = g.createPattern(carbCv, "repeat");

      const safeW = Math.max(260, S.safe.r - S.safe.l);
      const topArchMidY = pad + H * (mobile ? 0.061 : 0.074);
      const topArchSideY = pad + H * (mobile ? 0.015 : 0.018);
      const pillarTopXSpan = mobile ? W * 0.435 : Math.min(W * 0.46, Math.max(460, safeW * 0.47));
      const pillarBotXSpan = mobile ? W * .41 : Math.min(W * .385, Math.max(345, safeW * .41));

      const pLTx = cx - pillarTopXSpan, pRTx = cx + pillarTopXSpan;
      const pLBx = cx - pillarBotXSpan, pRBx = cx + pillarBotXSpan;
      const shoulderY = pad + H * (mobile ? 0.775 : 0.785);

      // 1. 挡风玻璃极淡反射 + 微划痕 + 星光灰尘
      g.save();
      g.beginPath();
      g.moveTo(0, topArchSideY);
      g.quadraticCurveTo(cx, topArchMidY, lw, topArchSideY);
      g.lineTo(lw, shoulderY);
      g.lineTo(pRBx, top);
      g.lineTo(pLBx, top);
      g.lineTo(0, shoulderY);
      g.closePath();
      g.clip();

      const glassRef = g.createLinearGradient(0, top - 115, 0, top);
      glassRef.addColorStop(0, "rgba(116,228,255,0)");
      glassRef.addColorStop(1, "rgba(116,228,255,0.038)");
      g.fillStyle = glassRef;
      g.fillRect(pad, top - 115, W, 115);

      const sheen = g.createLinearGradient(pad, pad, pad + W * 0.55, pad + H * 0.45);
      sheen.addColorStop(0, "rgba(180,220,255,0.022)");
      sheen.addColorStop(0.4, "rgba(180,220,255,0)");
      g.fillStyle = sheen;
      g.fillRect(pad, pad, W, top - pad);

      const sr = U.rng(808);
      g.lineCap = "round";
      for (let i = 0; i < 36; i++) {
        const sx = pad + (sr() < 0.5 ? sr() * W * 0.25 : W * 0.62 + sr() * W * 0.36);
        const sy = pad + H * (0.14 + sr() * 0.5);
        if (!mobile && sx < pad + 490 && sy < pad + 400) continue;
        const len = 8 + sr() * 24;
        const ang = -0.3 + (sr() - 0.5) * 1.4;
        g.strokeStyle = `rgba(215,235,255,${0.03 + sr() * 0.055})`;
        g.lineWidth = 0.65;
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(sx + Math.cos(ang) * len * 0.5, sy + Math.sin(ang) * len * 0.5 + 2, sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
        g.stroke();
      }
      for (let i = 0; i < 42; i++) {
        const dx = pad + sr() * W, dy = pad + sr() * (top - pad);
        if (!mobile && dx < pad + 490 && dy < pad + 400) continue;
        g.fillStyle = `rgba(255,240,218,${0.06 + sr() * 0.14})`;
        g.fillRect(dx, dy, 1.1, 1.1);
      }
      g.restore();

      // 2. 顶部座舱盖与左右 A 柱（含拉丝金属与角撑加强筋）
      const frameDark = U.vgrad(g, 0, lh, [[0, "#151b26"], [0.45, "#0d1119"], [1, "#05070b"]]);
      g.fillStyle = frameDark;
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(lw, 0); g.lineTo(lw, topArchSideY + 12);
      g.quadraticCurveTo(cx, topArchMidY + 12, 0, topArchSideY + 12);
      g.closePath(); g.fill();
      g.beginPath(); g.moveTo(0, 0); g.lineTo(pLTx, 0); g.lineTo(pLBx, top); g.lineTo(0, shoulderY); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(lw, 0); g.lineTo(pRTx, 0); g.lineTo(pRBx, top); g.lineTo(lw, shoulderY); g.closePath(); g.fill();

      g.save();
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(lw, 0); g.lineTo(lw, shoulderY);
      g.lineTo(pRBx, top); g.lineTo(pRTx, 0); g.lineTo(pLTx, 0); g.lineTo(pLBx, top); g.lineTo(0, shoulderY);
      g.closePath(); g.clip();
      g.fillStyle = metalPat;
      g.fillRect(0, 0, lw, shoulderY + 40);
      g.restore();

      g.strokeStyle = "rgba(186,216,255,0.16)"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, topArchSideY + 10); g.quadraticCurveTo(cx, topArchMidY + 10, lw, topArchSideY + 10); g.stroke();
      g.strokeStyle = "#040508"; g.lineWidth = 4;
      g.beginPath(); g.moveTo(0, topArchSideY + 13); g.quadraticCurveTo(cx, topArchMidY + 13, lw, topArchSideY + 13); g.stroke();

      // 顶部座舱盖中央顶控台加强肋、沉头铆钉与微弱传感器指示灯（避开左上问候区）
      if (!mobile) {
        const ovW = Math.min(340, safeW * 0.34);
        const ovY = topArchMidY - 12;
        g.fillStyle = "#0f141e";
        g.beginPath();
        g.roundRect(cx - ovW * 0.5, ovY - 8, ovW, 18, 4);
        g.fill();
        g.strokeStyle = "rgba(165,205,245,0.16)"; g.lineWidth = 1; g.stroke();
        for (let i = -3; i <= 3; i++) {
          const rx = cx + i * (ovW * 0.13);
          g.fillStyle = "#07090e";
          g.beginPath(); g.arc(rx, ovY + 1, 1.8, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#3f4c64";
          g.beginPath(); g.arc(rx - 0.4, ovY + 0.6, 1.0, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = "rgba(116,228,255,0.55)";
        g.fillRect(cx - 18, ovY + 2, 12, 2);
        g.fillStyle = "rgba(255,197,61,0.55)";
        g.fillRect(cx + 6, ovY + 2, 12, 2);
      }

      const drawPillarDetails = (tx, bx, side) => {
        const bevelW = mobile ? 10 : 18;
        const innerX_t = tx, innerX_b = bx;
        const outerX_t = tx + side * bevelW, outerX_b = bx + side * bevelW * 1.25;

        const bg = g.createLinearGradient(innerX_b, 0, outerX_b, 0);
        bg.addColorStop(0, side < 0 ? "#2a3548" : "#1d2534");
        bg.addColorStop(0.6, "#161d29");
        bg.addColorStop(1, "#0b0e15");
        g.fillStyle = bg;
        g.beginPath();
        g.moveTo(innerX_t, 0); g.lineTo(outerX_t, 0); g.lineTo(outerX_b, top); g.lineTo(innerX_b, top);
        g.closePath(); g.fill();

        g.strokeStyle = "#040509"; g.lineWidth = 3.5;
        g.beginPath(); g.moveTo(innerX_t, 0); g.lineTo(innerX_b, top); g.stroke();

        g.strokeStyle = side > 0 ? "rgba(255,232,205,0.36)" : "rgba(165,212,255,0.22)";
        g.lineWidth = 1.3;
        g.beginPath(); g.moveTo(innerX_t + side * 2, 0); g.lineTo(innerX_b + side * 2, top); g.stroke();

        g.strokeStyle = "rgba(8,11,16,0.9)"; g.lineWidth = 2;
        g.beginPath(); g.moveTo(outerX_t, 0); g.lineTo(outerX_b, top); g.stroke();
        g.strokeStyle = "rgba(160,198,245,0.14)"; g.lineWidth = 1;
        g.beginPath(); g.moveTo(outerX_t + side * 1.4, 0); g.lineTo(outerX_b + side * 1.4, top); g.stroke();

        const steps = mobile ? 5 : 8;
        for (let i = 1; i < steps; i++) {
          const t = i / steps;
          const rx = U.lerp(innerX_t + side * bevelW * 0.52, innerX_b + side * bevelW * 0.62, t);
          const ry = U.lerp(pad + 20, top - 16, t);
          g.fillStyle = "#06080d"; g.beginPath(); g.arc(rx, ry, 2.3, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#3e4b64"; g.beginPath(); g.arc(rx - 0.5, ry - 0.5, 1.4, 0, Math.PI * 2); g.fill();
        }

        // A 柱底部三角结构加强筋 + 外侧液压/通讯管线
        if (!mobile) {
          g.fillStyle = "#161d29";
          g.beginPath();
          g.moveTo(innerX_b, top - 34);
          g.lineTo(innerX_b - side * 22, top);
          g.lineTo(innerX_b, top);
          g.closePath();
          g.fill();
          g.strokeStyle = "rgba(170,210,255,0.18)"; g.lineWidth = 1; g.stroke();

          g.strokeStyle = "#1d2534"; g.lineWidth = 4;
          g.beginPath();
          g.moveTo(outerX_b + side * 12, top * 0.56);
          g.quadraticCurveTo(outerX_b + side * 22, top * 0.78, outerX_b + side * 14, top + 18);
          g.stroke();
          g.strokeStyle = "rgba(170,210,255,0.14)"; g.lineWidth = 1;
          g.beginPath();
          g.moveTo(outerX_b + side * 10.5, top * 0.56);
          g.quadraticCurveTo(outerX_b + side * 20.5, top * 0.78, outerX_b + side * 12.5, top + 18);
          g.stroke();
        }
      };
      drawPillarDetails(pLTx, pLBx, -1);
      drawPillarDetails(pRTx, pRBx, 1);

      this.drawCanopy(g,S,cx,pRTx,pRBx,top,pad);
      this.handles = null;
      // 3. 主仪表台多层立体结构 + 分块装甲接缝
      const deckGrad = U.vgrad(g, top, lh, [
        [0, "#1d2432"],
        [0.14, "#131823"],
        [0.52, "#0b0e15"],
        [1, "#040508"],
      ]);
      g.fillStyle = deckGrad;
      g.beginPath();
      g.moveTo(0, shoulderY); g.lineTo(pLBx, top); g.lineTo(pRBx, top);
      g.lineTo(lw, shoulderY); g.lineTo(lw, lh); g.lineTo(0, lh); g.closePath();
      g.fill();

      g.save();
      g.clip();
      g.fillStyle = metalPat;
      g.fillRect(0, top - 10, lw, lh - top + 10);
      // 倾斜主面板立体折线与装甲缝线
      g.strokeStyle = "rgba(5,7,11,0.72)"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(pLBx - 16, top + 18); g.lineTo(pLBx - 95, lh); g.stroke();
      g.beginPath(); g.moveTo(pRBx + 16, top + 18); g.lineTo(pRBx + 95, lh); g.stroke();
      g.strokeStyle = "rgba(180,215,255,0.08)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(pLBx - 14.5, top + 18); g.lineTo(pLBx - 93.5, lh); g.stroke();
      g.beginPath(); g.moveTo(pRBx + 14.5, top + 18); g.lineTo(pRBx + 93.5, lh); g.stroke();
      g.restore();

      // 遮光罩（抗反光碳纤台檐 + 立体厚度 + AO 阴影）
      const coamH = mobile ? 14 : 22;
      g.save();
      g.beginPath();
      g.moveTo(0, shoulderY); g.lineTo(pLBx, top); g.lineTo(pRBx, top); g.lineTo(lw, shoulderY);
      g.lineTo(lw, shoulderY + coamH); g.lineTo(pRBx + 8, top + coamH);
      g.lineTo(pLBx - 8, top + coamH); g.lineTo(0, shoulderY + coamH);
      g.closePath();
      const coamGrad = U.vgrad(g, top, top + coamH + 16, [[0, "#2b364a"], [0.45, "#19202d"], [1, "#0d1119"]]);
      g.fillStyle = coamGrad; g.fill();
      g.clip();
      g.fillStyle = carbPat; g.fillRect(0, top, lw, shoulderY + coamH - top + 10);
      g.restore();

      g.strokeStyle = "rgba(215,232,255,0.24)"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(0, shoulderY); g.lineTo(pLBx, top); g.lineTo(pRBx, top); g.lineTo(lw, shoulderY); g.stroke();

      g.strokeStyle = "rgba(116,228,255,0.34)"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(pLBx + 28, top + coamH * 0.72); g.lineTo(pRBx - 28, top + coamH * 0.72); g.stroke();

      const aoGrad = g.createLinearGradient(0, top + coamH, 0, top + coamH + 26);
      aoGrad.addColorStop(0, "rgba(0,0,0,0.74)"); aoGrad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = aoGrad;
      g.fillRect(0, top + coamH, lw, 26);

      // 中央 HUD 光学投影镜头盒 + 两侧遮光台通风格栅与警示条纹
      const hudBoxW = mobile ? 76 : 124;
      g.fillStyle = "#10141d";
      g.beginPath(); g.roundRect(cx - hudBoxW * 0.5, top - 6, hudBoxW, 18, 4); g.fill();
      g.strokeStyle = "rgba(155,210,255,0.26)"; g.lineWidth = 1; g.stroke();
      const emitterG = g.createLinearGradient(cx - 24, top, cx + 24, top + 6);
      emitterG.addColorStop(0, "rgba(116,228,255,0.1)");
      emitterG.addColorStop(0.5, "rgba(165,242,255,0.76)");
      emitterG.addColorStop(1, "rgba(116,228,255,0.1)");
      g.fillStyle = emitterG;
      g.fillRect(cx - hudBoxW * 0.28, top - 2, hudBoxW * 0.56, 4);
      U.glow(g, cx, top - 2, 26, HUD, 0.22);

      // 4. 三块数据屏（保证左右留出清晰侧翼面板空间）与屏幕外溢光晕
      this.layoutScreens(S);
      if (!mobile) {
        const lCoamSpan = (cx - hudBoxW * 0.5 - 24) - (pLBx + 38);
        if (lCoamSpan > 80) {
          const lvW = Math.min(124, lCoamSpan * 0.5);
          this.drawVentGrille(g, pLBx + 40, top + 6, lvW, 9, 9);
          if (lCoamSpan > 175) {
            this.drawNameplate(g, pLBx + 48 + lvW, top + 4, 64, 12, "HUD · SYS");
          }
          this.drawHazardStrip(g, cx - hudBoxW * 0.5 - 42, top + 6, 30, 6);
          this.drawHazardStrip(g, cx + hudBoxW * 0.5 + 12, top + 6, 30, 6);
        }
        const rVentX = cx + hudBoxW * 0.5 + 54;
        const rVentMax = this.screens[2].x + pad + this.screens[2].w * 0.42;
        if (rVentMax - rVentX > 65) {
          this.drawVentGrille(g, rVentX, top + 6, Math.min(126, rVentMax - rVentX), 9, 9);
        }
      } else {
        this.drawVentGrille(g, pLBx + 16, top + 4, 48, 6, 5);
        this.drawHazardStrip(g, pRBx - 46, top + 4, 30, 5);
      }

      // 屏幕投射到周边仪表台面的柔和光斑（青色与右侧暖琥珀反光）
      for (const sc of this.screens) {
        const sx = sc.x + pad, syp = sc.y + pad;
        const spillCol = sc.kind === "ring" ? "#ffc53d" : HUD;
        const spillA = sc.kind === "ring" ? 0.14 : 0.16;
        U.glow(g, sx + sc.w * 0.5, syp + sc.h + 12, sc.w * 0.55, spillCol, spillA);
        U.glow(g, sx + sc.w * 0.5, syp - 10, sc.w * 0.44, spillCol, 0.08);
        if (sc.kind === "trend") {
          // 最右柱状条在右下边框投出一抹暖红反光
          U.glow(g, sx + sc.w - 18, syp + sc.h + 9, 34, "#ff685c", 0.14);
        }
      }

      for (const sc of this.screens) {
        const sx = sc.x + pad, syp = sc.y + pad;
        U.glow(g, sx + sc.w * 0.5, syp + sc.h * 0.5, Math.max(sc.w, sc.h) * 0.92, HUD, 0.15);

        const bz = 5;
        const bzG = U.vgrad(g, syp - bz, syp + sc.h + bz, [[0, "#313c4f"], [0.5, "#19202b"], [1, "#0b0e14"]]);
        g.fillStyle = bzG;
        g.beginPath(); g.roundRect(sx - bz, syp - bz, sc.w + bz * 2, sc.h + bz * 2, 10); g.fill();
        g.strokeStyle = "rgba(210,235,255,0.17)"; g.lineWidth = 1; g.stroke();

        g.fillStyle = "#030811";
        g.beginPath(); g.roundRect(sx, syp, sc.w, sc.h, 7); g.fill();
        g.strokeStyle = "rgba(116,228,255,0.42)"; g.lineWidth = 1.2; g.stroke();

        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const bx2 = sx - 2.5 + dx * (sc.w + 5);
          const by2 = syp - 2.5 + dy * (sc.h + 5);
          g.fillStyle = "#090c12"; g.beginPath(); g.arc(bx2, by2, 1.7, 0, Math.PI * 2); g.fill();
          const px2 = sx + dx * sc.w, py2 = syp + dy * sc.h;
          g.strokeStyle = "rgba(145,236,255,0.72)"; g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(px2 + (dx ? -9 : 9), py2); g.lineTo(px2, py2); g.lineTo(px2, py2 + (dy ? -9 : 9));
          g.stroke();
        }

        g.save();
        g.beginPath(); g.roundRect(sx + 1, syp + 1, sc.w - 2, sc.h - 2, 6); g.clip();
        g.fillStyle = "rgba(116,228,255,0.036)";
        for (let y = syp + 3; y < syp + sc.h; y += 3) g.fillRect(sx + 2, y, sc.w - 4, 1);
        const sGlare = g.createLinearGradient(sx, syp, sx + sc.w * 0.7, syp + sc.h * 0.7);
        sGlare.addColorStop(0, "rgba(220,248,255,0.055)");
        sGlare.addColorStop(0.45, "rgba(220,248,255,0.01)");
        sGlare.addColorStop(0.46, "rgba(220,248,255,0)");
        g.fillStyle = sGlare; g.fillRect(sx, syp, sc.w, sc.h);
        g.restore();
      }

      // 5. 侧翼开关与指针仪表模块 + 外侧辅控翼台 + 磨损贴纸 + 下排航电按键 + HOTAS 操纵杆（全部留在底部 90px 按钮区之上）
      this.lights = [];
      this.dials = [];
      if (!mobile && this.screens.length === 3) {
        const leftS = this.screens[0], rightS = this.screens[2];
        const lEdge = leftS.x + pad - 14, rEdge = rightS.x + rightS.w + pad + 14;
        const deckBaseY = top + coamH + 10;
        const panelH = Math.min(122, Math.max(76, H + pad - deckBaseY - 102));
        const maxBottomY = pad + H - 94;

        const lwW = Math.min(124, Math.max(82, lEdge - Math.max(pad + 20, pLBx - 10)));
        const lModX = lEdge - lwW;
        if (lModX > pad + 10 && panelH > 62) {
          this.drawSwitchModule(g, lModX, deckBaseY, lwW, panelH, "left", pad);
          this.addConsoleLights(lModX - pad, deckBaseY - pad, lwW, panelH, "left");
        }
        const rwW = Math.min(124, Math.max(82, Math.min(pad + S.safe.r - 18, pRBx + 10) - rEdge));
        if (rEdge + rwW < pad + S.safe.r - 8 && panelH > 62) {
          this.drawSwitchModule(g, rEdge, deckBaseY, rwW, panelH, "right", pad);
          this.addConsoleLights(rEdge - pad, deckBaseY - pad, rwW, panelH, "right");
        }

        // 左右外侧翼面控制台（填充三块屏两侧大片深色空区域，含按键阵列、通风格栅、警示条纹、铭牌与贴纸）
        const lWingStart = pad + 26;
        const lWingW = lModX - 10 - lWingStart;
        const wingH = Math.min(176, maxBottomY - deckBaseY);
        if (lWingW >= 62 && wingH >= 96) {
          this.drawWingConsole(g, lWingStart, deckBaseY, lWingW, wingH, "left", pad);
        }
        const rWingStart = rEdge + rwW + 10;
        const rWingEnd = pad + S.safe.r - 26;
        const rWingW = rWingEnd - rWingStart;
        if (rWingW >= 62 && wingH >= 96) {
          this.drawWingConsole(g, rWingStart, deckBaseY, rWingW, wingH, "right", pad);
        }

        // 中央屏幕下方航电告警与系统指令键槽 + 底层散热百叶维护裙板
        const barY = this.screens[1].y + this.screens[1].h + pad + 10;
        if (barY + 32 < pad + H - 88) {
          const barW = Math.min(540, rightS.x + rightS.w - leftS.x);
          const barX = cx - barW * 0.5;
          // 屏幕光晕洒在指令条顶部边框
          U.glow(g, cx, barY + 2, barW * 0.42, HUD, 0.08);
          g.fillStyle = "#080b12";
          g.strokeStyle = "rgba(165,205,245,0.2)";
          g.lineWidth = 1;
          g.beginPath(); g.roundRect(barX, barY, barW, 29, 5); g.fill(); g.stroke();

          const grpW = (barW - 24) / 3;
          const tags = [
            ["NAV", "COM", "LIDAR", "AUTO"],
            ["THR", "RCS", "SHLD", "SCAN"],
            ["VENT", "COOL", "AUX", "LOG"],
          ];
          for (let grp = 0; grp < 3; grp++) {
            const gx = barX + 8 + grp * (grpW + 4);
            g.fillStyle = "#101622";
            g.beginPath(); g.roundRect(gx, barY + 4, grpW, 21, 3); g.fill();
            const bw = (grpW - 10) / 4;
            for (let k = 0; k < 4; k++) {
              const bx = gx + 4 + k * bw + 1.5;
              const btnW = bw - 3;
              g.fillStyle = "#192232";
              g.beginPath(); g.roundRect(bx, barY + 6, btnW, 17, 2); g.fill();
              g.strokeStyle = "rgba(195,225,255,0.16)"; g.lineWidth = 0.7; g.stroke();
              g.fillStyle = "rgba(190,224,255,0.52)";
              g.font = U.font(7.5, 600);
              g.textAlign = "center";
              g.fillText(tags[grp][k], bx + btnW * 0.5, barY + 20);
              this.lights.push({
                x: bx + btnW * 0.5 - pad,
                y: barY + 10 - pad,
                c: (grp === 1 && k === 3) ? "#ffc53d" : (grp === 0 && k === 2) ? "#ff685c" : HUD,
                ph: (grp * 4 + k) * 0.8,
              });
            }
          }
          g.textAlign = "left";

          // 指令槽下方嵌入式散热维护板与序列铭牌（彻底填补下缘空面板，且保持底部 90px 按钮区干净）
          const skirtY = barY + 35;
          if (skirtY + 20 < pad + H - 86) {
            const skW = Math.min(barW * 0.92, 490);
            const skX = cx - skW * 0.5;
            g.fillStyle = "#080b11";
            g.strokeStyle = "rgba(160,198,240,0.12)";
            g.lineWidth = 1;
            g.beginPath(); g.roundRect(skX, skirtY, skW, 22, 4); g.fill(); g.stroke();
            this.drawHazardStrip(g, skX + 8, skirtY + 7, 26, 7);
            this.drawVentGrille(g, skX + 42, skirtY + 6, skW * 0.3, 10, 9);
            this.drawNameplate(g, cx - 52, skirtY + 4, 104, 14, "XF-042 // BRIDGE");
            this.drawVentGrille(g, cx + 60, skirtY + 6, skW * 0.3, 10, 9);
            this.drawHazardStrip(g, skX + skW - 34, skirtY + 7, 26, 7);
          }
        }

        if (safeW > 840 && H >= 565) {
          this.handles = {
            lx: leftS.x - Math.min(82,safeW*.068), rx: rightS.x + rightS.w + Math.min(52,safeW*.046),
            scale: Math.min(1.23, H / 815, safeW / 1140)
          };
        }

        // 摇头外星人公仔基座坐标（稳坐右侧遮光台上方，并补上台面落座投影）
        const bpX = rightS.x + rightS.w * 0.78;
        const bpY = this.top + 14;
        g.fillStyle = "rgba(0,0,0,0.68)";
        g.beginPath(); g.ellipse(bpX + pad, bpY + pad + 1, 20, 5.5, 0, 0, Math.PI * 2); g.fill();
        this.bobblePos = {
          x: bpX,
          y: bpY,
          s: 0.86,
        };
      } else {
        // 手机端：屏幕下方增加紧凑物理微动按键槽 + 铭牌散热条，高于底部操作区
        const stripY = this.screens[0].y + this.screens[0].h + pad + 9;
        if (stripY + 24 < pad + H - 92) {
          const sw2 = Math.min(W - 40, 328);
          const bx0 = cx - sw2 * 0.5;
          g.fillStyle = "#080c13";
          g.strokeStyle = "rgba(165,205,245,0.18)";
          g.lineWidth = 1;
          g.beginPath(); g.roundRect(bx0, stripY, sw2, 22, 4); g.fill(); g.stroke();
          const mobTags = ["NAV", "COM", "SCAN", "THR", "SHLD", "LOG"];
          const kw = (sw2 - 14) / 6;
          for (let i = 0; i < 6; i++) {
            const kx = bx0 + 7 + i * kw + 1.5;
            g.fillStyle = "#161e2c";
            g.beginPath(); g.roundRect(kx, stripY + 3, kw - 3, 16, 2); g.fill();
            g.strokeStyle = "rgba(185,220,255,0.15)"; g.lineWidth = 0.7; g.stroke();
            g.fillStyle = "rgba(190,224,255,0.48)";
            g.font = U.font(7, 600);
            g.textAlign = "center";
            g.fillText(mobTags[i], kx + (kw - 3) * 0.5, stripY + 16);
            this.lights.push({
              x: kx + (kw - 3) * 0.5 - pad, y: stripY + 7 - pad,
              c: i === 2 ? "#ffc53d" : HUD, ph: i * 1.1,
            });
          }
          g.textAlign = "left";
          const mSkirtY = stripY + 27;
          if (mSkirtY + 16 < pad + H - 145) {
            this.drawVentGrille(g, bx0 + 6, mSkirtY + 2, 72, 8, 6);
            this.drawNameplate(g, cx - 44, mSkirtY, 88, 12, "XF-042");
            this.drawHazardStrip(g, bx0 + sw2 - 42, mSkirtY + 2, 34, 7);
          }
        }
        this.bobblePos = {
          x: W - 42,
          y: this.top + 11,
          s: 0.62,
        };
      }

      // 6. 底部 90px 安静暗区渐变过渡
      const botShade = g.createLinearGradient(0, pad + H - Math.min(96, H * .109), 0, pad + H + 10);
      botShade.addColorStop(0, "rgba(3,5,9,0)");
      botShade.addColorStop(0.55, "rgba(3,5,9,0.58)");
      botShade.addColorStop(1, "rgba(2,3,6,0.9)");
      g.fillStyle = botShade;
      g.fillRect(0, pad + H - 102, lw, 102 + pad);

      this.ck = ck;
    },

    /** 辅助：绘制凹陷散热百叶格栅 */
    drawVentGrille(g, x, y, w, h, slats) {
      g.save();
      g.fillStyle = "#06080e";
      g.strokeStyle = "rgba(165,205,245,0.14)";
      g.lineWidth = 0.8;
      g.beginPath(); g.roundRect(x, y, w, h, 2.5); g.fill(); g.stroke();
      const sw = (w - 8) / slats;
      for (let i = 0; i < slats; i++) {
        const sx = x + 4 + i * sw;
        g.fillStyle = "#18202e";
        g.fillRect(sx, y + 2, Math.max(1.5, sw - 2.5), h - 4);
        g.fillStyle = "rgba(180,218,255,0.16)";
        g.fillRect(sx, y + 2, Math.max(1.5, sw - 2.5), 0.9);
      }
      g.restore();
    },

    /** 辅助：绘制做旧黑黄警示条纹 */
    drawHazardStrip(g, x, y, w, h) {
      g.save();
      g.beginPath(); g.roundRect(x, y, w, h, 2); g.clip();
      g.fillStyle = "#14171f";
      g.fillRect(x, y, w, h);
      g.fillStyle = "rgba(218,156,38,0.68)";
      const step = h * 1.15;
      for (let sx = x - h; sx < x + w + h; sx += step * 1.8) {
        g.beginPath();
        g.moveTo(sx, y + h);
        g.lineTo(sx + h * 0.75, y);
        g.lineTo(sx + h * 0.75 + step * 0.85, y);
        g.lineTo(sx + step * 0.85, y + h);
        g.closePath();
        g.fill();
      }
      g.restore();
      g.strokeStyle = "rgba(255,215,130,0.16)"; g.lineWidth = 0.7;
      g.beginPath(); g.roundRect(x, y, w, h, 2); g.stroke();
    },

    /** 辅助：绘制带四角铆钉的拉丝金属铭牌 */
    drawNameplate(g, x, y, w, h, text) {
      g.save();
      const ng = U.vgrad(g, y, y + h, [[0, "#2f394b"], [0.5, "#1b2230"], [1, "#0f141e"]]);
      g.fillStyle = ng;
      g.beginPath(); g.roundRect(x, y, w, h, 2.5); g.fill();
      g.strokeStyle = "rgba(205,228,255,0.22)"; g.lineWidth = 0.8; g.stroke();
      for (const [rx, ry] of [[x + 3.5, y + 3.5], [x + w - 3.5, y + 3.5], [x + 3.5, y + h - 3.5], [x + w - 3.5, y + h - 3.5]]) {
        g.fillStyle = "#080a0f"; g.beginPath(); g.arc(rx, ry, 1.1, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = "rgba(205,226,255,0.62)";
      g.font = U.font(Math.max(6.5, Math.min(8.5, h * 0.56)), 600);
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(text, x + w * 0.5, y + h * 0.54);
      g.restore();
    },

    /** 辅助：绘制一块带磨损刮痕与卷角阴影的小型星际任务图形贴纸（生活感彩蛋） */
    drawWornSticker(g, cx, cy, size) {
      g.save();
      g.translate(cx, cy);
      g.rotate(-0.14);
      const r = size * 0.5;
      // 略微起翘的投影
      g.fillStyle = "rgba(0,0,0,0.52)";
      g.beginPath(); g.arc(1.5, 2.2, r, 0, Math.PI * 2); g.fill();
      // 做旧泛黄星标贴纸底
      const sg = g.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r);
      sg.addColorStop(0, "#e2d4b0");
      sg.addColorStop(0.65, "#c5a978");
      sg.addColorStop(1, "#8c6d45");
      g.fillStyle = sg;
      g.beginPath(); g.arc(0, 0, r, 0.25, Math.PI * 2 - 0.1);
      g.lineTo(r * 0.68, -r * 0.16);
      g.closePath();
      g.fill();
      // 翻折小翘角高光
      g.fillStyle = "#6c593e";
      g.beginPath();
      g.moveTo(r * 0.99, -r * 0.1);
      g.lineTo(r * 0.68, -r * 0.16);
      g.lineTo(r * 0.96, r * 0.24);
      g.closePath();
      g.fill();
      // 贴纸上的可爱复古土星/火箭涂鸦（不用文字梗）
      g.strokeStyle = "#303b54"; g.lineWidth = 1.6;
      g.beginPath(); g.ellipse(0, 1, r * 0.62, r * 0.2, -0.35, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#d45946";
      g.beginPath(); g.arc(0, 1, r * 0.32, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#2b3852";
      g.beginPath(); g.arc(-r * 0.1, 0.5, 1.3, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(r * 0.12, 0.5, 1.3, 0, Math.PI * 2); g.fill();
      // 表面磨痕与褪色小划痕
      g.strokeStyle = "rgba(42,32,20,0.45)"; g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(-r * 0.55, -r * 0.2); g.lineTo(-r * 0.15, -r * 0.48); g.stroke();
      g.beginPath(); g.moveTo(-r * 0.3, r * 0.55); g.lineTo(r * 0.2, r * 0.38); g.stroke();
      g.restore();
    },

    /** 辅助：绘制嵌入式实体指针仪表底盘并记录到动态指针列表 */
    drawAnalogGauge(g, gx, gy, r, pad, spec) {
      g.save();
      g.fillStyle = "#05070c";
      g.beginPath(); g.arc(gx, gy, r + 3, 0, Math.PI * 2); g.fill();
      const rimG = g.createLinearGradient(gx - r, gy - r, gx + r, gy + r);
      rimG.addColorStop(0, "#4b5b75"); rimG.addColorStop(0.5, "#212938"); rimG.addColorStop(1, "#0d121a");
      g.strokeStyle = rimG; g.lineWidth = 2.4;
      g.beginPath(); g.arc(gx, gy, r + 1, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#080d16";
      g.beginPath(); g.arc(gx, gy, r - 0.5, 0, Math.PI * 2); g.fill();

      // 绿色安全区 + 琥珀高负载区 + 红色警戒弧线
      const arcR = r - 4;
      g.lineWidth = 2.0;
      g.strokeStyle = "rgba(109,240,168,0.55)";
      g.beginPath(); g.arc(gx, gy, arcR, Math.PI * 0.78, Math.PI * 1.75); g.stroke();
      g.strokeStyle = "rgba(255,197,61,0.72)";
      g.beginPath(); g.arc(gx, gy, arcR, Math.PI * 1.75, Math.PI * 2.05); g.stroke();
      g.strokeStyle = "rgba(255,93,82,0.82)";
      g.beginPath(); g.arc(gx, gy, arcR, Math.PI * 2.05, Math.PI * 2.25); g.stroke();

      // 刻度线
      g.strokeStyle = "rgba(205,232,255,0.52)"; g.lineWidth = 0.85;
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * 0.78 + (i / 8) * (Math.PI * 1.47);
        const r1 = r - 2.2, r2 = r - (i % 2 === 0 ? 6.2 : 4.4);
        g.beginPath();
        g.moveTo(gx + Math.cos(a) * r1, gy + Math.sin(a) * r1);
        g.lineTo(gx + Math.cos(a) * r2, gy + Math.sin(a) * r2);
        g.stroke();
      }
      // 玻璃微弧反光
      g.strokeStyle = "rgba(220,248,255,0.22)"; g.lineWidth = 1.2;
      g.beginPath(); g.arc(gx, gy, r - 3, -2.55, -1.45); g.stroke();
      g.restore();

      this.dials.push({
        x: gx - pad, y: gy - pad, r: r - 3.5,
        base: spec.base, amp: spec.amp, sp: spec.sp, ph: spec.ph, col: spec.col,
      });
    },

    /** 辅助：绘制带红色防误触保护罩的金属拨动开关 */
    drawToggleSwitch(g, tx, ty, up, guarded) {
      if (guarded) {
        g.fillStyle = "rgba(200,52,44,0.88)";
        g.beginPath(); g.roundRect(tx - 5.5, ty - 14, 11, 10, 2); g.fill();
        g.strokeStyle = "rgba(255,195,180,0.45)"; g.lineWidth = 0.7; g.stroke();
      }
      g.fillStyle = "#1c2331"; g.beginPath(); g.arc(tx, ty, 4.8, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(180,210,245,0.24)"; g.lineWidth = 0.8; g.stroke();
      g.strokeStyle = "#bcc9de"; g.lineWidth = 2.3; g.lineCap = "round";
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx + 1.5, ty + up * 9); g.stroke();
      g.fillStyle = guarded ? "#ff6d64" : "#e6eefc";
      g.beginPath(); g.arc(tx + 1.5, ty + up * 9, 2.0, 0, Math.PI * 2); g.fill();
    },

    drawSwitchModule(g, x, y, w, h, side, pad) {
      g.fillStyle = "#0a0e16";
      g.strokeStyle = "rgba(165,205,245,0.18)";
      g.lineWidth = 1;
      g.beginPath(); g.roundRect(x, y, w, h, 7); g.fill(); g.stroke();

      if (side === "left") {
        // 左侧：旋钮 + 真实物理指针表盘 + 2 颗拨动开关（含红色防误触保护罩）
        const kx = x + w * 0.25, ky = y + h * 0.34, kr = Math.min(15, w * 0.14);
        U.glow(g, kx, ky, kr * 1.5, HUD, 0.08);
        g.fillStyle = "#05070c"; g.beginPath(); g.arc(kx, ky, kr + 3, 0, Math.PI * 2); g.fill();
        const kg = g.createLinearGradient(kx - kr, ky - kr, kx + kr, ky + kr);
        kg.addColorStop(0, "#4e5d75"); kg.addColorStop(0.5, "#232b3a"); kg.addColorStop(1, "#0f141d");
        g.fillStyle = kg; g.beginPath(); g.arc(kx, ky, kr, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "#ffc53d"; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(kx, ky); g.lineTo(kx + Math.cos(-0.9) * (kr - 3), ky + Math.sin(-0.9) * (kr - 3)); g.stroke();

        const gr = Math.min(16, w * 0.145);
        this.drawAnalogGauge(g, x + w * 0.56, y + h * 0.34, gr, pad, {
          base: -1.1, amp: 0.22, sp: 1.7, ph: 0.4, col: "#ffc53d",
        });
        this.drawToggleSwitch(g, x + w * 0.84, y + h * 0.35, -1, true);
      } else {
        // 右侧：双动态指针表盘（护盾电容 + 反应堆温度）+ 防误触拨杆
        const gr = Math.min(15, w * 0.14);
        this.drawToggleSwitch(g, x + w * 0.17, y + h * 0.35, 1, false);
        this.drawAnalogGauge(g, x + w * 0.46, y + h * 0.34, gr, pad, {
          base: -0.7, amp: 0.16, sp: 1.3, ph: 1.8, col: HUD,
        });
        this.drawAnalogGauge(g, x + w * 0.78, y + h * 0.34, gr, pad, {
          base: -1.5, amp: 0.19, sp: 2.1, ph: 3.1, col: "#ff7868",
        });
      }

      const cols = 4, bw = (w - 18) / cols;
      for (let i = 0; i < cols; i++) {
        const bx = x + 9 + i * bw + 2, by = y + h * 0.66;
        g.fillStyle = "#161d2b";
        g.beginPath(); g.roundRect(bx, by, bw - 4, 15, 2.5); g.fill();
        g.strokeStyle = "rgba(180,215,255,0.18)"; g.lineWidth = 0.8; g.stroke();
      }
    },

    /** 外侧翼台辅助控制台（按键矩阵、冷却格栅、警示条纹、金属铭牌、以及生活感磨损贴纸） */
    drawWingConsole(g, x, y, w, h, side, pad) {
      g.save();
      g.fillStyle = "#080b12";
      g.strokeStyle = "rgba(165,205,245,0.14)";
      g.lineWidth = 1;
      g.beginPath(); g.roundRect(x, y, w, h, 7); g.fill(); g.stroke();

      // 顶部边缘金属铭牌 + 警示条纹
      if (w >= 96) {
        this.drawNameplate(g, x + 8, y + 7, Math.min(92, w - 46), 13, side === "left" ? "PORT · THRUST" : "STBD · AVIONICS");
        this.drawHazardStrip(g, x + w - 34, y + 9, 26, 8);
      } else {
        this.drawNameplate(g, x + 6, y + 7, w - 12, 12, side === "left" ? "THRUST" : "AVION");
      }

      // 中段：背光按键阵列（左）或 信号电平柱 + 防误触拨杆组（右）
      const midY = y + 26;
      const midH = Math.min(72, h - 78);
      if (midH >= 42) {
        if (side === "left") {
          const cols = w >= 120 ? 4 : 3;
          const rows = 3;
          const gridW = Math.min(w - 16, cols * 24);
          const gx0 = x + 8;
          const kw = gridW / cols, kh = (midH - 6) / rows;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const kx = gx0 + c * kw + 1.5, ky = midY + r * kh + 1.5;
              g.fillStyle = "#141b29";
              g.beginPath(); g.roundRect(kx, ky, kw - 3, kh - 3, 2); g.fill();
              g.strokeStyle = "rgba(185,220,255,0.15)"; g.lineWidth = 0.7; g.stroke();
              const active = (r + c * 2) % 3 === 0;
              g.fillStyle = active ? (r === 2 && c === 0 ? "rgba(255,197,61,0.55)" : "rgba(116,228,255,0.38)") : "rgba(116,228,255,0.12)";
              g.fillRect(kx + 3, ky + 3, kw - 9, 2.5);
              if (active) {
                this.lights.push({
                  x: kx + (kw - 3) * 0.5 - pad, y: ky + 4 - pad,
                  c: (r === 2 && c === 0) ? "#ffc53d" : HUD, ph: r * 1.7 + c * 0.9,
                });
              }
            }
          }
          // 若翼台较宽，在按键右侧补一组竖排状态拨杆
          if (w >= 135) {
            const tx = x + gridW + 22;
            if (tx + 14 < x + w) {
              this.drawToggleSwitch(g, tx, midY + 18, -1, true);
              this.drawToggleSwitch(g, tx, midY + 50, 1, false);
            }
          }
        } else {
          // 右侧辅台：信号强度 LED 矩阵 + 拨杆 + 磨损任务贴纸（窄屏时也确保保留贴纸）
          const cols = w >= 120 ? 3 : 2;
          const bx0 = x + 10;
          for (let i = 0; i < cols; i++) {
            const tx = bx0 + 12 + i * 22;
            this.drawToggleSwitch(g, tx, midY + 20, i === 0 ? -1 : 1, i === 0);
          }
          // 一小排状态电平柱
          const stickerSz = w >= 106 ? 32 : 24;
          const barX = x + 10, barY = midY + 42, barW = Math.min(72, w - stickerSz - 24);
          if (barW > 20) {
            g.fillStyle = "#05070c";
            g.beginPath(); g.roundRect(barX, barY, barW, 18, 2.5); g.fill();
            const bars = 6, bw = (barW - 8) / bars;
            for (let b = 0; b < bars; b++) {
              const bh = 4 + ((b * 3 + 2) % 9);
              g.fillStyle = b === 5 ? "#ff685c" : b >= 3 ? "#ffc53d" : HUD;
              g.fillRect(barX + 4 + b * bw, barY + 14 - bh, bw - 2, bh);
            }
          }
          // 生活感磨损小贴纸（全桌面宽度可见）
          if (w >= 60) {
            this.drawWornSticker(g, x + w - stickerSz * 0.5 - 8, midY + 34, stickerSz);
          }
        }
      }

      // 两侧剩余空间布置带琥珀灯的分区断路器，超宽屏时延伸至舷窗两侧。
      const bx = x + (midH < 42 ? 9 : side === "left" ? 142 : 98);
      const bw = x + w - bx - (midH < 42 || side === "left" ? 9 : 48);
      if (bw > 54) {
        const n = Math.floor(bw / 25);
        const pitch = bw / n, cy = midY + (h - 52) * .5, hh = Math.min(36, (h - 62) * .5);
        const metal = U.vgrad(g,cy-hh,cy+hh,[[0,"#263449"],[.24,"#152031"],[1,"#0c1019"]]);
        const lever = U.vgrad(g,-8,8,[[0,"#516373"],[.22,"#243348"],[.45,"#2c4054"],[1,"#09101b"]]);
        for (let j = 0; j < n; j++) {
          const px = bx + (j + .5) * pitch;
          const open = j % 5 === (side === "left" ? 1 : 3);
          const amber = j % 4 === 0;
          g.fillStyle = metal;
          g.beginPath(); g.roundRect(px - pitch*.5 + 1, cy-hh, pitch-2, hh*2, 3); g.fill();
          g.fillStyle = "#02050a"; g.fillRect(px-5,cy-hh*.53,10,hh*1.21);
          g.save();
          g.translate(px,cy + (open ? 1 : -1) * (hh*.43 - 3));
          g.fillStyle = lever; g.beginPath(); g.roundRect(-7,-7,14,14,2); g.fill();
          g.fillStyle = open ? "#718599" : amber ? "#eabb76" : "#8ec1ca";
          g.fillRect(-4,-4,8,1.8);
          g.restore();
          if (!open) this.lights.push({x:px-pad, y:cy-hh*.76-pad, c:amber?"#ffc53d":HUD, ph:j*.53});
        }
      }
      // 下沿冷却百叶格栅（避开最底部操作按钮区）
      const ventY = y + h - 22;
      this.drawVentGrille(g, x + 8, ventY, w - 16, 13, Math.max(5, Math.floor((w - 20) / 10)));
      g.restore();
    },

    addConsoleLights(x, y, w, h, side) {
      const cols = 4, bw = (w - 18) / cols;
      for (let i = 0; i < cols; i++) {
        this.lights.push({
          x: x + 9 + i * bw + bw * 0.5,
          y: y + h * 0.66 + 4,
          c: side === "left" ? (i === 0 ? "#ffc53d" : HUD) : (i === 3 ? "#ff685c" : "#6df0a8"),
          ph: i * 1.4 + (side === "right" ? 2.2 : 0),
        });
      }
    },

    // 舱口内衬。所有线束和护板都位于玻璃后方，随舱架而动。
    drawCanopy(g,S,cx,xt,xb,base,pad) {
      const mobile=this.mobile;
      const a=xt-cx, b=xb-cx;
      const rib=Math.min((S.W/2 - b)*.53, mobile?14:58);
      g.save();
      for (const side of [-1,1]) {
        g.save();
        g.translate(cx,0);
        g.scale(side,1);
        // 沿斜向窗柱建立局部轴，沿着同一倾角绘制不同材质。
        g.transform(1,0,(b-a)/base,1,a,0);
        const steel=g.createLinearGradient(-6,0,rib,0);
        for(const [s,col] of [[0,"#7596af"],[.05,"#314454"],[.13,"#243448"],[.45,"#111923"],[.53,"#354251"],[.62,"#1a222d"],[1,"#07101a"]]){
          steel.addColorStop(s,col);
        }
        g.fillStyle=steel;
        g.fillRect(mobile?-2:-5,0,rib+4,base);
        g.fillStyle="#090e18"; g.fillRect(rib*.1,0,rib*.135,base);
        g.fillStyle="#56697b"; g.fillRect(rib*.245,0,.74,base);
        const dark=g.createLinearGradient(0,pad,0,base);
        dark.addColorStop(0,"rgba(18,31,48,.35)");dark.addColorStop(.38,"rgba(6,13,24,0)");
        dark.addColorStop(1,"rgba(1,4,7,.46)");
        g.fillStyle=dark;g.fillRect(-5,0,rib+5,base);
        const width=mobile?2.1:3.8;
        // 引导灯条及嵌在条槽中的固定件。
        for(let i=0;i<4;i++) {
          const y=pad+(base-pad)*(.202+.127*i);
          g.fillStyle="#071017";g.fillRect(-1.3,y-1,width+2,(base-pad)*.109+2);
          g.fillStyle=i===3?"#edac5a":"#72d9fc";
          g.fillRect(0,y,width,(base-pad)*.109);
          g.fillStyle="#d9fcff";g.fillRect(0,y,.78,(base-pad)*.109);
          U.glow(g,0,y,width*5,i===3?"#ffb969":HUD,.16);
        }
        if (!mobile) {
          const depth=base-pad;
          for(let i=1;i<=6;i++){
            const y=pad+depth*i/7;
            const x=rib*.46;
            g.fillStyle="#090f18";g.strokeStyle="#465870";g.lineWidth=.7;
            g.beginPath();g.arc(x,y,3.4,0,TAU);g.fill();g.stroke();
            g.fillStyle="#475567";g.beginPath();g.arc(x-.5,y-.6,1.5,0,TAU);g.fill();
          }
          const av=pad+depth*.65;
          for (let k=0;k<3;k++) {
            const x=rib+.18*rib*k;
            g.lineCap="round";g.lineWidth=6;g.strokeStyle="#050912";
            g.beginPath();g.moveTo(x,av);
            g.bezierCurveTo(x,base-depth*.14,x+rib*.3,base-depth*.26,x+rib*.7,base-5);
            g.stroke();
            g.lineWidth=2.2;g.strokeStyle=k===1?"#58626d":"#353e4c";g.stroke();
          }
          const shroud=g.createLinearGradient(0,av,0,av+48);
          shroud.addColorStop(0,"#344356");shroud.addColorStop(.13,"#202e40");shroud.addColorStop(1,"#080d17");
          g.fillStyle=shroud;g.strokeStyle="#4b6170";g.lineWidth=1;
          g.beginPath();g.roundRect(rib*.31,av-16,rib*1.21,46,5);g.fill();g.stroke();
          this.drawVentGrille(g,rib*.4,av-8,rib*.98,16,6);
          this.drawHazardStrip(g,rib*.54,av+17,rib*.7,6);
          g.fillStyle="#15202f";
          g.beginPath();g.moveTo(-9,base-24);g.lineTo(rib*.29,base-63);
          g.lineTo(rib*1.5,base-21);g.lineTo(rib*1.5,base+4);g.lineTo(-32,base+4);g.closePath();g.fill();
          g.strokeStyle="#344656";g.stroke();
        }
        g.restore();
      }
      // 头顶控制台的双重密封边和薄反光。
      const right=S.W+pad*2;
      const y=pad+S.H*(mobile ? .015 : .018)+16, middle=pad+S.H*(mobile ? .061 : .074)+16;
      g.strokeStyle="rgba(110,156,182,.36)";g.lineWidth=1;
      g.beginPath();g.moveTo(0,y);g.quadraticCurveTo(cx,middle,right,y);g.stroke();
      if (!mobile) {
        g.strokeStyle="#03060b";g.lineWidth=2;
        for(let i=0;i<2;i++) {
          g.beginPath();g.moveTo(0,y-9-i*6);g.quadraticCurveTo(cx,middle-9-i*6,right,y-9-i*6);g.stroke();
        }
      }
      g.restore();
    },

    // 双手操纵位置。金属、橡胶和凹槽只在初始化时光栅化一次，运动时绕各自的枢轴绘制。
    buildControls() {
      if (CACHE.handles) return CACHE.handles;
      const handles=[];
      for(const stick of [false,true]) {
        const [cv,g]=U.layer(220,242,1.4);
        g.translate(110,235);
        const box=(x,y,w,h,r,c,b)=>{
          g.fillStyle=c;
          g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
          if(b){g.strokeStyle=b;g.lineWidth=1;g.stroke();}
        };
        const shade=(x,w)=>{
          const metal=g.createLinearGradient(x,0,x+w,0);
          for(const [s,c] of [[0,"#070c14"],[.05,"#374456"],[.11,"#172233"],[.2,"#273347"],[.59,"#101a26"],[.89,"#0a0d15"],[.95,"#303e50"],[1,"#060a10"]])metal.addColorStop(s,c);
          return metal;
        };
        const ring=(x,y,r,c)=>{
          g.fillStyle="#040a10";g.strokeStyle="#657b8f";g.lineWidth=.85;
          g.beginPath();g.arc(x,y,r+1.5,0,TAU);g.fill();g.stroke();
          const button=U.vgrad(g,y-r,y+r,[[0,"#f1f1ec"],[.21,c],[.95,"#111622"]]);
          g.fillStyle=button;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
        };
        const steel=shade(-40,80);
        box(-38,-120,76,120,15,steel,"#253c4d");
        box(-22,-95,44,87,9,shade(-22,44));
        for (let i=0;i<7;i++) box(-30,-76+i*11,60,8,4,"#091019","#1a2533");
        const top=U.vgrad(g,-203,-97,[[0,"#687b8a"],[.035,"#374457"],[.145,"#1d293a"],[.88,"#0a101c"],[1,"#05060a"]]);
        if(stick){
          g.fillStyle=top;g.lineWidth=1.5;g.strokeStyle="#4a5e6d";
          g.beginPath();g.moveTo(-35,-74);g.lineTo(-63,-129);g.lineTo(-64,-180);
          g.lineTo(-40,-206);g.lineTo(37,-206);g.lineTo(59,-187);g.lineTo(59,-134);
          g.lineTo(35,-83);g.closePath();g.fill();g.stroke();
          box(-50,-187,95,59,12,shade(-50,95),"#34434e");
          ring(-23,-157,18,"#526780");ring(21,-166,11,"#ff6258");
          g.fillStyle="#021020";g.fillRect(-26,-171,6,28);g.fillRect(-37,-160,28,6);
          box(9,-145,22,5,2,"#ff965f");U.glow(g,20,-143,27,"#ff8c53",.32);
          box(-25,-116,50,9,3,"#030811","#394655");
          box(-18,-114,36,3,1,"#74d8ed");
          U.glow(g,0,-112,48,HUD,.19);
          box(57,-164,8,32,3,"#842821","#ec6351");
        } else {
          box(-83,-184,166,91,16,top,"#40576c");
          box(-76,-169,152,57,10,shade(-76,152),"#253546");
          for(let i=0;i<12;i++) {
            const x=-65+i*11.55;
            box(x,-161,4,39,2,"#0a101b","#304052");
          }
          box(-43,-148,86,18,6,"#080c14","#354553");
          for(let i=0;i<9;i++) {
            g.fillStyle=i<6?"#90eaff":"#f7a954";g.fillRect(-35+i*8,-142,5,5);
          }
          U.glow(g,0,-140,65,HUD,.14);
          box(-68,-105,136,9,3,"#050a11");
          this.drawHazardStrip(g,-62,-104,124,6);
        }
        // 方向性表面划痕只落在手柄外壳上。
        const r=U.rng(75);
        g.globalCompositeOperation="source-atop";
        for(let i=0;i<340;i++) {
          g.fillStyle="rgba(191,220,255,"+r()*.1+")";
          g.fillRect(-88+r()*176,-209+r()*210,r()*5,.6);
        }
        handles.push(cv);
      }
      CACHE.handles=handles;
      return handles;
    },

    drawGrips(g,S) {
      if (!this.handles) return;
      const f=this.flight, {lx,rx,scale}=this.handles;
      const grips=this.buildControls();
      g.save();
      for(let i=0;i<2;i++){
        const x=i?rx:lx, bend=i ? .102 + f.turn*.32 : -.105;
        const lift=i? Math.abs(f.turn)*8 : -(f.throttle*21+f.surge*12);
        g.save();
        g.translate(x+this.hx*.5,S.H+41*scale+lift);
        g.scale(scale,scale);
        g.rotate(bend);
        g.drawImage(grips[i],-110,-235,220,242);
        g.restore();
      }
      g.fillStyle=U.vgrad(g,S.H-93,S.H,[[0,"rgba(4,7,11,0)"],[1,"rgba(3,6,10,.94)"]]);
      g.fillRect(0,S.H-93,S.W,93+42);
      g.restore();
    },

    layoutScreens(S) {
      const { W, H } = S;
      const mobile = this.mobile;
      if (mobile) {
        const totalW = Math.min(!S.compact && W > H ? Math.max(W - 260, W * .53) : W - 36, 344);
        const gap = 10;
        const w1 = Math.round(totalW * 0.62);
        const w2 = totalW - w1 - gap;
        const sy = this.top + (this.tight ? 14 : S.compact ? 15 : 22);
        const maxH = S.zen && H > W ? Math.min(100, H - sy - 149) : 100;
        const sh = this.tight ? 23 : Math.max(34, Math.min(H * (S.compact ? .124 : .129), maxH));
        const sx0 = this.cx - totalW * 0.5;
        this.screens = [
          { x: sx0, y: sy, w: w1, h: sh, kind: "trend" },
          { x: sx0 + w1 + gap, y: sy, w: w2, h: sh, kind: "ring" },
        ];
        return;
      }
      const safeW = Math.max(480, S.safe.r - S.safe.l);
      const sw = Math.min(safeW * 0.165, 206);
      const sh = Math.max(38, Math.min(H * 0.143, 130));
      const sy = this.top + 25;
      const gap = Math.max(12, sw * 0.08);
      const cw = sw * 1.24;
      this.screens = [
        { x: this.cx - cw * 0.5 - gap - sw, y: sy + 6, w: sw, h: sh, kind: "radar" },
        { x: this.cx - cw * 0.5, y: sy, w: cw, h: sh, kind: "trend" },
        { x: this.cx + cw * 0.5 + gap, y: sy + 6, w: sw, h: sh, kind: "ring" },
      ];
    },

    spawn(idea, S) {
      const { W, H } = S;
      const t = idea.type;
      const c = {
        idea, alive: true, revealed: false, x: null, y: null, r: 64,
        age: 0, wallAge: 0, flyAge: 0, wallAfterRev: 0, lock: 0, entryDelay: 0,
      };
      const mobile = this.mobile;

      // 安全区中部位置，彻底避开左上问候语与右侧行星
      const safeW = S.safe.r - S.safe.l;
      const revX = this.acquireX(S);
      const revY = mobile ? H * .42 : H * .352;

      // 新载体到来时，通知仍在场的旧载体立刻让位退场，并按真实时间错峰入场，杜绝重叠
      let needDelay = false;
      for (const prev of this.carriers) {
        if (!prev.alive) continue;
        prev.yielding = true;
        if (prev.x != null && Math.hypot(prev.x - revX, prev.y - revY) < 195) needDelay = true;
      }
      if (needDelay) c.entryDelay = 0.72;

      if (t === "risk") {
        c.kind = "rock";
        c.z = 1.05;
        c.revX = revX;
        c.revY = revY;
        c.startX = revX + (mobile ? -46 : -92);
        c.startY = H * (mobile ? 0.33 : 0.16);
        c.rot = U.rand(0, 6.28);
        c.tilt = U.rand(-0.35, 0.35);
        c.maxR = Math.min(mobile ? 44 : 72, H * .128);
        c.r = 20;
        c.x = c.startX; c.y = c.startY;
      } else if (t === "people" || t === "chance") {
        c.kind = "ship";
        c.dir = mobile ? 1 : (Math.random() < 0.8 ? 1 : -1);
        c.startX = c.dir > 0 ? S.safe.l - 185 : S.safe.r + 185;
        c.startY = mobile ? revY : H * (c.dir > 0 ? 0.50 : 0.25);
        c.x = c.startX;
        c.y = c.startY;
        c.revX = revX;
        c.revY = revY;
        c.r = mobile ? 66 : 92;
        c.navPh = Math.random() * 6;
        c.shipPhase = "approach";
        c.flashT = 0;
        c.departVx = 0;
      } else {
        c.kind = "meteor";
        const fromRight = mobile ? true : Math.random() < 0.7;
        c.dir = fromRight ? -1 : 1;
        c.x = fromRight ? Math.min(S.safe.r - 30, revX + (mobile ? 150 : 240)) : Math.max(S.safe.l + 440, revX - 200);
        c.y = H * (mobile ? 0.24 : 0.10);
        const dx = revX - c.x, dy = revY - c.y;
        const flyDur = 2.15;
        c.vx = dx / flyDur;
        c.vy = dy / flyDur;
        c.revX = revX;
        c.r = mobile ? 44 : 58;
        c.sparks = Array.from({ length: 36 }, (_, i) => ({
          off: i / 36,
          lat: (Math.random() - 0.5) * 28,
          sz: 1.4 + Math.random() * 3.4,
          ph: Math.random() * 6.28,
        }));
      }
      c.revY = revY;
      this.carriers.push(c);
      return c;
    },

    /** 偶发太空漫步彩蛋（约每 50 秒触发一次：穿宇航服的太空猫或小外星人从舷窗外慢悠悠飘过并挥手） */
    spawnEaster(S) {
      const { W, H } = S;
      const mobile = W < 760;
      const kind = (this.easterCount++ % 2 === 0) ? "cat" : "alien";
      this.easter = {
        kind,
        x: mobile ? W + 38 : S.safe.r + 42,
        y: H * (mobile ? 0.43 : U.rand(0.16, 0.22)),
        vx: mobile ? -30 : -46,
        vy: mobile ? -4 : -4,
        minX: mobile ? -46 : Math.max(S.safe.l + 525, 525),
        age: 0,
        rot0: U.rand(-0.1, 0.1),
        puffs: [],
        nextPuff: 0.6,
      };
    },

    update(dt, t, S, raw) {
      this.advanceFlight(dt, t, S, raw);

      // 物理弹簧摇头公仔动力学更新（耦合飞船晃动加速度 + 眨眼 + 偶尔微颤）
      if (this.bobble) {
        const b = this.bobble;
        const sdt = Math.max(0.004, Math.min(0.04, raw || dt || 0.016));
        const hvx = (this.hx - (this.prevHx || 0)) / sdt;
        const hvy = (this.hy - (this.prevHy || 0)) / sdt;
        const hax = (hvx - (this.prevHvx || 0)) / sdt;
        const hay = (hvy - (this.prevHvy || 0)) / sdt;
        this.prevHx = this.hx; this.prevHy = this.hy;
        this.prevHvx = hvx; this.prevHvy = hvy;

        if (!S.reduceMotion && t >= b.nextNudge) {
          b.nextNudge = t + U.rand(5.5, 9.0);
          b.angV += (Math.random() < 0.5 ? 1 : -1) * U.rand(1.6, 2.8);
          b.vy -= U.rand(14, 24);
        }
        const driveX = S.reduceMotion ? 0 : U.clamp(-hax * .09, -260, 260);
        const driveY = S.reduceMotion ? 0 : U.clamp(-hay * .09, -200, 200);
        b.angV += (-92 * b.ang - 4.2 * b.angV + driveX * 0.38) * sdt;
        b.ang = U.clamp(b.ang + b.angV * sdt, -0.44, 0.44);
        b.vx += (-128 * b.dx - 5.2 * b.vx + driveX * 1.4) * sdt;
        b.vy += (-128 * b.dy - 5.2 * b.vy + driveY * 1.4) * sdt;
        b.dx = U.clamp(b.dx + b.vx * sdt, -8, 8);
        b.dy = U.clamp(b.dy + b.vy * sdt, -7, 7);
        b.antVx += (-145 * (b.antX - b.ang * 5.2) - 5.8 * b.antVx) * sdt;
        b.antX = U.clamp(b.antX + b.antVx * sdt, -6, 6);

        if (t >= b.nextBlink) {
          b.blinkEnd = t + 0.15;
          b.nextBlink = t + U.rand(3.4, 5.8);
        }
      }

      if (!S.reduceMotion && this.cabinDust) {
        for (const d of this.cabinDust) {
          d.x = (d.x + d.vx * dt + 1) % 1;
          d.y = (d.y + d.vy * dt + 1) % 1;
        }
      }

      if (!S.reduceMotion && t >= this.nextAmbientAt) {
        this.nextAmbientAt = t + U.rand(6.5, 11.5);
        const safeW = Math.max(260, S.safe.r - S.safe.l);
        const isSat = Math.random() < 0.5;
        this.ambientEvents.push({
          sat: isSat,
          x: S.safe.l + safeW * (isSat ? U.rand(0.48, 0.92) : U.rand(0.56, 0.96)),
          y: S.H * U.rand(0.11, 0.46),
          vx: (isSat ? (Math.random() < 0.5 ? 1 : -1) * 32 : -220) * (S.W < 760 ? 0.6 : 1),
          vy: isSat ? U.rand(-10, 10) : 95,
          life: 1,
          decay: isSat ? 0.16 : 0.85,
          ph: Math.random() * 6.28,
        });
      }
      for (let i = this.ambientEvents.length - 1; i >= 0; i--) {
        const a = this.ambientEvents[i];
        a.x += a.vx * dt; a.y += a.vy * dt;
        a.life -= dt * a.decay;
        if (a.life <= 0) this.ambientEvents.splice(i, 1);
      }

      // 偶发彩蛋调度与飘浮更新（每 ~50 秒一次）
      if (!S.reduceMotion && !this.easter && t >= this.nextEasterAt) {
        this.spawnEaster(S);
        this.nextEasterAt = t + U.rand(46, 54);
      }
      if (this.easter) {
        const e = this.easter;
        e.age += raw || dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        // 临近左上问候区前平滑向上升空离开舷窗，避免遮挡问候语
        if (!this.mobile && e.x < e.minX + 110) {
          e.vy -= 26 * dt;
        }
        if (e.age >= e.nextPuff) {
          e.nextPuff = e.age + U.rand(1.4, 2.2);
          e.puffs.push({ x: e.x + 14, y: e.y + 4, vx: 22, vy: 8, life: 1 });
        }
        for (let i = e.puffs.length - 1; i >= 0; i--) {
          const p = e.puffs[i];
          p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 0.9;
          if (p.life <= 0) e.puffs.splice(i, 1);
        }
        if (e.x < e.minX - 60 || e.y < -85 || e.age > 20) this.easter = null;
      }

      const cdt = dt;
      for (const c of this.carriers) {
        const wdt = raw || cdt;
        c.age += cdt;
        c.wallAge += wdt;
        if (c.wallAge < c.entryDelay) continue;
        c.flyAge += cdt;
        if (c.revealed) {
          c.lock = Math.min(1, c.lock + cdt * 2.4);
          c.wallAfterRev += wdt;
        }
        if (c.yielding || (c.kind === "ship" && (c.shipPhase === "flash" || c.shipPhase === "depart")) || (c.kind === "rock" && c.wallAfterRev > 2.2)) {
          c.hudFade = Math.max(0, (c.hudFade == null ? 1 : c.hudFade) - wdt * 3.5);
        }

        if (c.kind === "meteor") {
          const mul = c.yielding ? 2.6 : 1.0;
          c.x += c.vx * cdt * mul;
          c.y += c.vy * cdt * mul;
          const reached = c.dir < 0 ? c.x <= c.revX : c.x >= c.revX;
          if (!c.revealed && !c.yielding && (reached || c.flyAge > 2.6)) LP.stage.reveal(c);
          if (c.x < S.safe.l - 380 || c.x > S.safe.r + 380 || c.y > this.top + 90 || c.flyAge > 14) c.alive = false;
        } else if (c.kind === "rock") {
          c.rot += cdt * (c.yielding ? 1.4 : 0.82);
          if (c.yielding || (c.revealed && c.wallAfterRev > 2.3)) {
            c.exitT = (c.exitT || 0) + wdt;
            const sp = (c.yielding ? 380 : 195) + c.exitT * 160;
            c.x += sp * 0.56 * wdt;
            c.y -= sp * 0.84 * wdt;
            c.r = Math.max(26, c.r * (1 - wdt * 0.24));
          } else {
            const approachSpeed = c.revealed ? 0.018 : 0.32;
            c.z = Math.max(0.08, c.z - cdt * approachSpeed);
            const prog = U.smooth(U.clamp((1.05 - c.z) / 0.85, 0, 1));
            c.r = U.lerp(20, c.maxR, prog);
            c.x = U.lerp(c.startX, c.revX, prog);
            c.y = U.lerp(c.startY, c.revY, prog);
            if (!c.revealed && (prog >= 0.94 || c.flyAge > 3.2)) LP.stage.reveal(c);
          }
          if (c.y < -140 || c.x > S.safe.r + 200 || c.flyAge > 18) c.alive = false;
        } else {
          // 友舰（people）分段演出：接近减速并排 -> 外星人挥手/竖大拇指揭晓 -> 闪两下航行灯 -> 加速离开
          const approachDur = 2.2;
          if (c.yielding && c.shipPhase !== "depart") {
            c.shipPhase = "depart";
            c.departVx = c.dir * 380;
          } else if (c.shipPhase === "approach") {
            const p = U.clamp(c.flyAge / approachDur, 0, 1);
            const ep = U.easeOut(p);
            c.x = U.lerp(c.startX, c.revX, ep);
            c.y = U.lerp(c.startY, c.revY, U.smooth(p)) + Math.sin(t * 1.4) * 4;
            if (p >= 0.96 || c.flyAge >= approachDur) {
              c.shipPhase = "hold";
              if (!c.revealed && !c.yielding) LP.stage.reveal(c);
            }
          } else if (c.shipPhase === "hold") {
            c.x += c.dir * 12 * wdt;
            c.y = c.revY + Math.sin(t * 1.6) * 5;
            if (c.wallAfterRev >= 2.2) {
              c.shipPhase = "flash";
              c.flashT = 0;
            }
          } else if (c.shipPhase === "flash") {
            c.flashT += wdt;
            c.x += c.dir * 20 * wdt;
            c.y = c.revY + Math.sin(t * 1.6) * 4;
            if (c.flashT >= 0.92) {
              c.shipPhase = "depart";
              c.departVx = c.dir * 140;
            }
          } else {
            c.departVx += c.dir * (c.yielding ? 620 : 440) * wdt;
            c.x += c.departVx * wdt;
            c.y += (c.dir > 0 ? -48 : 42) * wdt;
          }
          const outPad = c.yielding ? 95 : 230;
          if (c.x < S.safe.l - outPad || c.x > S.safe.r + outPad || c.flyAge > 20) c.alive = false;
        }
      }
      this.carriers = this.carriers.filter(c => c.alive);
    },

    orbit(g, r, t) {
      // 运行在星环外沿的冰晶，后半轨道由气态巨行星本体遮挡。
      g.save();
      g.rotate(-.29);
      for (let i = 0; i < 136; i++) {
        const theta = i * 2.399963 + t * (.038 + i%5*.003);
        const radius = (2.27 + .32 * Math.sin(i*38.8)**2) * r;
        const x = Math.cos(theta) * radius, y = Math.sin(theta) * radius * .28;
        if (y > 0 && x*x+y*y < r*r) continue;
        const sparkle = Math.sin(i*64 + t*1.4)**18;
        g.fillStyle = 'rgba(255,221,189,'+(.18+.56*sparkle)+')';
        g.fillRect(x,y,.54 + sparkle,.48 + sparkle);
        if (sparkle > .87) U.glow(g,x,y,4,"#f5d4b6",.35);
      }
      g.restore();
    },

    drawStardust(g, S, f, vx, vy, close, t) {
      // 由真实景深计算曝光期间星尘走过的屏幕距离。停船即消除拖影，跃迁时拉长。
      const {W,H} = S;
      const length = S.compact ? 420 : this.mobile ? 570 : 980;
      const exposure = CRUISE * f.speed * (.048 + .069*f.surge);
      const left = -.14 * W, right = 1.14*W, top = -.165*H, bottom = .83*H;
      g.save();
      g.lineCap = "round";
      for (let i = 0; i < length; i++) {
        const s = this.stars[i];
        if (close !== (s.z < 102)) continue;
        const p = project(f,s.x-f.cameraX,s.y,s.z,f.a);
        if (p.z < 6 || p.x < left || p.x > right || p.y < top || p.y > bottom) continue;
        const age = smoothstep(413,331,s.z) * smoothstep(6,24,p.z);
        const k = exposure / (p.z + exposure);
        const x = p.x + (vx-p.x)*k, y = p.y + (vy-p.y)*k;
        const alpha = age * (.29 + .65*s.strength) * (.91 + .09*Math.sin(s.phase+t*2.7));
        const w = (.4 + .83*s.strength + .5*f.surge) * (this.mobile ? .78 : 1);
        g.globalAlpha = Math.min(.94,alpha * (1 + .68*f.surge));
        g.strokeStyle = s.color;
        g.lineWidth = w;
        g.beginPath(); g.moveTo(x,y); g.lineTo(p.x+.05,p.y); g.stroke();
        if (s.strength>.82 && (close || f.surge>.07)) {
          U.glow(g,p.x,p.y,4+f.surge*6,s.color,.63);
          if (f.surge>.12) {
            g.globalAlpha *= .21;
            g.strokeStyle = s.depth ? "#5acaff" : "#c3a4ff";
            g.lineWidth = w*3;
            g.stroke();
          }
        }
      }
      g.restore();
    },

    // 航线上的分段式导航环。所有端面、灯和侧壁都按世界坐标透视投影，
    // 因此侧移靠近一侧时，那一侧会先掠出视野，环心仍然留在航路上。
    drawGate(g,S,f) {
      const z=f.gateZ;
      if (z>1120 || z<12) return;
      const fade=smoothstep(1120,690,z)*smoothstep(12,27,z)*f.gateMix;
      if (fade<.01) return;
      const k=f.lens/z, pieces=8, detail=k>2.2;
      const inner=GATE_RADIUS, outer=inner+4, yaw=f.distance*.00015+S.t*.035;
      // 两端各有一副不同半径的环面，连起来就是中空舱壁。
      function point(a,r,depth,out) {
        const x=r*Math.cos(a), y=r*Math.sin(a);
        return project(f,x+f.gateX-f.cameraX,y,z+depth+GATE_LEAN*x-.054*y,out);
      }
      const [a,b,c,d] = f.gatePoints;
      function quad(c1,c2,c3,c4,fill) {
        if (Math.min(c1.z,c2.z,c3.z,c4.z)<2) return;
        g.fillStyle=fill;
        g.beginPath();
        g.moveTo(c1.x,c1.y);g.lineTo(c2.x,c2.y);g.lineTo(c3.x,c3.y);g.lineTo(c4.x,c4.y);
        g.closePath();g.fill();
      }
      function arc(start,end,r,depth,color,width) {
        g.strokeStyle=color;
        g.lineWidth=width;
        g.beginPath();
        let seen=false;
        for(let n=0;n<=6;n++){
          point(U.lerp(start,end,n/6),r,depth,a);
          if(a.z<2) {seen=false;continue;}
          if(!seen) g.moveTo(a.x,a.y);
          else g.lineTo(a.x,a.y);
          seen=true;
        }
        g.stroke();
      }
      g.save();
      g.lineJoin="round";g.lineCap="butt";
      const alpha=fade*(S.zen?1:.88);
      for(let i=0;i<pieces;i++) {
        const angle=i*TAU/pieces + yaw;
        const start=angle-.345, end=angle+.345;
        const lamp=i%4===2?"#ffb862":HUD;
        g.globalAlpha=alpha;
        // 每段环背光面向前收窄，在通过环时能看到内侧深度与支撑结构。
        for(let j=0;j<6;j++) {
          const lo=U.lerp(start,end,j/6), hi=U.lerp(start,end,(j+1)/6);
          point(lo,inner,0,a); point(hi,inner,0,b);
          point(hi,inner,GATE_DEPTH,c); point(lo,inner,GATE_DEPTH,d);
          quad(a,b,c,d,j%2 ? "#0b1726" : "#0f2237");
          if (detail) {
            point(hi-.008,inner+.1,1,c);point(lo+.002,inner+.1,1,d);
            quad(a,b,c,d,"#617b92");
          }
          point(lo,outer,0,a);point(hi,outer,0,b);
          point(hi,inner,0,c);point(lo,inner,0,d);
          quad(a,b,c,d,j%2 ? "#354759" : "#263c50");
        }
        arc(start,end,outer,0,"#8198aa",Math.max(.62,k*.22));
        arc(start,end,inner,0,"#050c19",Math.max(1,k*.63));
        arc(start+.016,end-.016,inner+1,0,lamp,Math.max(.84,k*.58));
        g.globalAlpha=alpha*.28;
        arc(start+.018,end-.018,inner+1,0,lamp,Math.max(2,k*1.72));
        g.globalAlpha=alpha*.74;
        if (detail) {
          for (let j=0;j<6;j++){
            const lo=U.lerp(start,end,j/6);
            arc(lo+.016,lo+.095,outer-.82,0,"#0e2135",Math.max(1,k*.98));
          }
          arc(start+.064,end-.064,inner,5.5,lamp,Math.max(.56,k*.23));
        }
        // 连接桁架与信标。光源固定在环上，并随深度变化。
        g.globalAlpha=alpha;
        point(angle-.046,outer+3,-.8,a);point(angle+.046,outer+3,-.8,b);
        point(angle+.033,inner-.86,-.8,c);point(angle-.033,inner-.86,-.8,d);
        quad(a,b,c,d,"#192737");
        point(angle,outer+.64,-1,a);
        if (a.z<=1 || a.x<0 || a.x>S.W || a.y<0 || a.y>this.top+35) continue;
        const brightness=.68+.26*Math.sin(S.t*4+i*1.57);
        g.globalCompositeOperation="lighter";
        U.glow(g,a.x,a.y,Math.min(68,3+k*4.5),lamp,brightness);
        g.fillStyle=lamp;
        g.beginPath();g.arc(a.x,a.y,Math.max(.67,Math.min(9,k*.61)),0,TAU);g.fill();
        g.globalCompositeOperation="source-over";
      }
      g.restore();
    },

    drawBelt(g,S,f) {
      const {W,H} = S;
      g.save();
      let gateDrawn=false;
      for (const stone of f.rocks) {
        if (!gateDrawn && stone.z<f.gateZ) {
          this.drawGate(g,S,f);
          gateDrawn=true;
        }
        const p=project(f,stone.x-f.cameraX,stone.y,stone.z,f.a);
        if (p.z<=12) continue;
        const size=stone.radius*p.k;
        if (p.x + size < -.12*W || p.x-size > W*1.12 || p.y+size < -.13*H || p.y-size > H*.8) continue;
        const opacity = smoothstep(950,710,stone.z) * smoothstep(20,40,stone.z);
        if (opacity<=.012) continue;
        g.globalAlpha = opacity;
        if (size > (this.mobile ? 5 : 7.5)) drawShard(g,f,stone,p,size);
        else {
          // 远处的小碎片只投影轮廓与一条受光棱线，避免亚像素三角形闪烁。
          g.fillStyle = stone.ice ? "#384358" : "#332e33";
          g.strokeStyle = stone.ice ? "#9fcbeb" : "#b3988a";
          g.lineWidth = .62;
          g.beginPath();
          g.moveTo(p.x-size,p.y); g.lineTo(p.x-size*.32,p.y-size*.77);
          g.lineTo(p.x+size*.66,p.y-size*.33); g.stroke();
          g.lineTo(p.x+size*.84,p.y+size*.58); g.lineTo(p.x-size*.44,p.y+size*.5); g.fill();
        }
      }
      if (!gateDrawn) this.drawGate(g,S,f);
      g.restore();
    },

    drawLane(g,S,f,t) {
      // 成对的导航灯沿同一条航路飞过。不同深度下间距、地平线和投影高度一起变化。
      g.save();
      const count = S.compact ? 7 : 10;
      for (let i = count-1; i >= 0; i--) {
        const z = 16 + (i+1)*86 - (f.distance % 86);
        const strength = smoothstep(count*86, 410, z) * smoothstep(22,58,z);
        if (strength<.005) continue;
        for (const dir of [-1,1]) {
          const x = dir*31 - f.cameraX;
          const p = project(f,x,18,z,f.a), q = project(f,x,18,z+10,f.b);
          const k = p.k;
          if (p.z < 10 || p.y > S.H*.83 || p.x < -40 || p.x>S.W+40) continue;
          const dx = (dir === 1 ? -1 : 1) * 2.9 * k;
          const pulse = (1+Math.sin(t*3.7+i*.83))*.5;
          const color = dir > 0 ? "#ffbd7e" : HUD;
          g.globalAlpha = strength * (.34 + pulse*.3);
          g.strokeStyle = color;
          g.beginPath(); g.lineWidth = Math.min(2.1,.48+k*.23);
          g.moveTo(p.x+dx,p.y); g.lineTo(p.x,p.y); g.lineTo(q.x,q.y);
          g.stroke();
          g.globalAlpha = strength;
          g.fillStyle = "#e1fcff";
          g.beginPath(); g.arc(p.x,p.y,Math.min(2.7,k*.27+.4),0,TAU); g.fill();
          U.glow(g,p.x,p.y,Math.min(22,4+k*2),color,.32+pulse*.26);
        }
      }
      g.restore();
    },

    drawPulse(g,S,f) {
      const {age,x,y}=f.pulse, radius=Math.min(S.W,S.H);
      const approach=smoothstep(.03,.51,age);
      const cx=U.lerp(x*S.W,f.focusX,approach), cy=U.lerp(y*S.H,f.focusY,approach);
      g.save();
      g.globalCompositeOperation="lighter";
      const flash=Math.exp(-((age-.28)**2)/.016);
      U.glow(g,cx,cy,radius*(.19+.25*flash),HUD,.13*f.surge+.53*flash);
      U.glow(g,cx,cy,radius*.064,"#ffffff",flash);
      g.fillStyle = U.rgba("#75eaff",.16*flash);
      g.beginPath(); g.ellipse(cx,cy,radius*(.22+.34*flash),1.2*flash+.01,0,0,TAU); g.fill();
      for (let i=0; i<3; i++) {
        const phase=age - .21*i;
        if (phase<0 || phase>1.06) continue;
        const r=radius*(.022+1.03*phase**1.77);
        const opacity=.63*(1-phase/1.06);
        g.strokeStyle=U.rgba(i===1?"#bb9aff":HUD,opacity);
        g.lineWidth=.65+phase*1.4;
        g.beginPath(); g.arc(cx,cy,r,0,TAU); g.stroke();
        g.globalAlpha=.18;
        g.lineWidth=.7+r*.046; g.stroke();
        g.globalAlpha=1;
      }
      if (f.surge>.02) {
        const halo=g.createRadialGradient(cx,cy,radius*.13,cx,cy,Math.max(S.W,S.H)*.74);
        halo.addColorStop(0,"rgba(0,0,0,0)");
        halo.addColorStop(.54,U.rgba("#4682ff",f.surge*.12));
        halo.addColorStop(1,U.rgba("#9a60fa",f.surge*.46));
        g.fillStyle=halo;g.fillRect(0,0,S.W,this.top+6);
      }
      g.restore();
    },

    draw(g, S) {
      const { W, H } = S;
      const t = S.t;
      const pad = this.pad, hx = this.hx, hy = this.hy;
      const lw = W + pad * 2;
      const f = this.flight;
      const front = project(f,0,0,1,f.a);
      const vx = front.x, vy = front.y;
      g.save();
      g.fillStyle = "#020610";
      g.fillRect(0,0,W,H);
      g.translate(this.cx,this.cy);
      g.rotate(-f.bank);
      g.translate(-this.cx,-this.cy);

      // 远景的角位移与姿态同步。取景保留四周余量，侧转时露出更多天区。
      g.save();
      const skyW = W*.5, skyY = H*.362;
      // 按最大滚转角留出天球余量，宽屏抬头同时转向时也不露出缓存边界。
      const cover = Math.max(1.32, 1 + H/W * .17, (H*.775 + W*.221) / this.skyH);
      const bank = Math.abs(Math.sin(f.bank));
      const edge = H*.42*bank;
      const allowance = (skyW+pad)*cover-skyW-edge;
      const dx=U.clamp((vx-f.cx)*.82,-allowance,allowance);
      const drop = Math.max(this.cx,W-this.cx)*bank;
      const dy=U.clamp((vy-f.cy)*.82,
        H*.733 + drop - skyY - (this.skyH-pad-skyY)*cover,
        H*.024 - drop - skyY + (skyY+pad)*cover);
      g.translate(skyW+dx,skyY+dy);
      g.scale(cover,cover);
      g.translate(-skyW,-skyY);
      g.drawImage(this.bg,-pad,-pad,lw,this.skyH);
      g.globalAlpha = .77 + .13 * Math.sin(t*.22);
      g.drawImage(this.nebMid,-pad + Math.sin(t*.11)*7 - f.cameraX*.7, -pad + Math.sin(t*.083)*4,lw,this.skyH);
      g.globalAlpha = 1;
      for (const b of this.brightStars) {
        const tw = .68 + .32 * Math.sin(t*b.sp + b.ph);
        U.glow(g,b.x,b.y,b.r*5.2,b.col,.44*tw);
        g.strokeStyle = U.rgba(b.col,.31*tw);
        g.lineWidth = .7;
        const d = b.ray*.72;
        g.beginPath();
        g.moveTo(b.x-d,b.y); g.lineTo(b.x+d,b.y);
        g.moveTo(b.x,b.y-d); g.lineTo(b.x,b.y+d); g.stroke();
        g.fillStyle = "#ffffff";
        g.beginPath(); g.arc(b.x,b.y,b.r*.74,0,TAU); g.fill();
      }
      g.restore();

      const sun = this.starPos;
      const solar = project(f,sun.x-f.cx,sun.y-f.cy,this.focal,f.a);
      this.drawHeroStar(g,S,t,sun.x-solar.x,sun.y-solar.y);
      for (const ae of this.ambientEvents) {
        const ax = ae.x + vx-f.cx, ay = ae.y + vy-f.cy;
        if (ae.sat) {
          const blink = Math.sin(t*7+ae.ph) > .35 ? 1 : .2;
          g.fillStyle = U.rgba("#ffd394",.75 * ae.life * blink);
          g.beginPath(); g.arc(ax,ay,1.3,0,TAU); g.fill();
          if (blink>.5) U.glow(g, ax, ay, 7, "#ffbd6b", .35 * ae.life);
        } else {
          const tx = ax-ae.vx*.14, ty = ay-ae.vy*.14;
          const mg = g.createLinearGradient(ax,ay,tx,ty);
          mg.addColorStop(0,U.rgba("#d9efff",.85*ae.life));
          mg.addColorStop(1,"rgba(217,239,255,0)");
          g.strokeStyle=mg; g.lineWidth=1.2;
          g.beginPath(); g.moveTo(ax,ay); g.lineTo(tx,ty); g.stroke();
        }
      }

      const {px,py,pr} = this.planetSpec;
      const planet = project(f,px-f.cx - f.cameraX*.44,py-f.cy,this.focal,f.a);
      const scale = planet.k * (1 + Math.sin(f.distance*.000082)*.048);
      g.save();
      g.translate(planet.x,planet.y);
      g.scale(scale,scale);
      U.glow(g, -pr*.38, -pr*.21, pr*1.7, "#bca0ea", .23);
      const orbitPhase = -.87 + t * .022;
      const moonSize = this.moon.size;
      const moonX = Math.cos(orbitPhase)*pr*2.044 - moonSize*.5;
      const moonY = Math.sin(orbitPhase)*pr*1.39 - moonSize*.5;
      if (moonY >= 0) g.drawImage(this.moon.canvas,moonX,moonY,moonSize,moonSize);
      g.drawImage(this.planet,-this.planetCxp,-this.planetCyp,this.planetW,this.planetH);
      this.orbit(g, pr, t);
      if (moonY < 0) g.drawImage(this.moon.canvas,moonX,moonY,moonSize,moonSize);
      g.restore();

      this.drawLane(g,S,f,t);
      this.drawStardust(g,S,f,vx,vy,false,t);
      this.drawBelt(g,S,f);
      this.drawStardust(g,S,f,vx,vy,true,t);
      if (this.easter) this.drawEasterEgg(g,S,t,f.cx-vx,f.cy-vy);
      g.restore();
      if (f.pulse) this.drawPulse(g,S,f);
      for (const c of this.carriers) {
        if (c.wallAge >= c.entryDelay) this.drawCarrier(g, c, S, t);
      }

      if (!S.reduceMotion && this.cabinDust) {
        g.save();
        for (const d of this.cabinDust) {
          const dx = d.x * W + hx * 0.82;
          const dy = d.y * this.top + hy * 0.82;
          if (!this.mobile && dx < 460 && dy < 380) continue;
          const al = 0.08 + 0.12 * Math.sin(t * 1.4 + d.ph);
          g.fillStyle = `rgba(186,232,255,${al})`;
          g.beginPath(); g.arc(dx, dy, d.s, 0, Math.PI * 2); g.fill();
        }
        g.restore();
      }

      g.drawImage(this.ck, -pad + hx, -pad + hy, lw, H + pad * 2);
      g.save();
      g.translate(hx, hy);
      this.drawScreens(g, S, t);
      this.drawInjector(g, S, t);
      // 实时动态物理指针仪表
      if (this.dials) {
        for (const d of this.dials) {
          const ang = d.base + Math.sin(t * d.sp + d.ph) * d.amp * .36 +
            (d.x < this.cx ? this.flight.turn * .9 : (Math.min(this.flight.speed, 3) - 1) * .74);
          g.strokeStyle = d.col;
          g.lineWidth = 1.4;
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(d.x, d.y);
          g.lineTo(d.x + Math.cos(ang) * d.r, d.y + Math.sin(ang) * d.r);
          g.stroke();
          g.fillStyle = "#d9e6fa";
          g.beginPath(); g.arc(d.x, d.y, 1.9, 0, Math.PI * 2); g.fill();
        }
      }
      for (const l of this.lights) {
        const pulse = 0.55 + 0.45 * Math.sin(t * 1.8 + l.ph);
        g.fillStyle = pulse > 0.35 ? l.c : "#141822";
        g.beginPath(); g.arc(l.x, l.y, 1.9, 0, Math.PI * 2); g.fill();
        if (pulse > 0.35) U.glow(g, l.x, l.y, 6.5, l.c, 0.42 * pulse);
      }
      if (this.bobblePos) this.drawBobblehead(g, S, t);
      this.drawGrips(g,S);
      g.restore();

      this.drawHUD(g, S, t, this.flight.focusX-this.cx, this.flight.focusY-this.cy);
    },

    /** 常驻仪表台外星人摇头公仔（含底座投影、螺旋金属弹簧脖、受光外星人头、眨眼及随晃动摆动的触角） */
    drawBobblehead(g, S, t) {
      const bp = this.bobblePos;
      const b = this.bobble;
      const spr = getBobbleSprites();
      g.save();
      g.translate(bp.x, bp.y);
      g.scale(bp.s, bp.s);

      // 1. 底座 + 宇航服身体
      g.drawImage(spr.bodyCv, -spr.bw * 0.5, -spr.bh + 7, spr.bw, spr.bh);

      // 2. 螺旋金属弹簧脖（连接领口 (0, -25) 与头部底座 (headX, headY + 12)）
      const collarY = -25;
      const headCx = b.dx;
      const headCy = -47 + b.dy;
      const neckEndX = headCx - Math.sin(b.ang) * 11;
      const neckEndY = headCy + Math.cos(b.ang) * 11;
      const midX = (neckEndX) * 0.35;
      const midY = (collarY + neckEndY) * 0.5;
      for (let i = 0; i < 5; i++) {
        const u = (i + 0.5) / 5;
        const omt = 1 - u;
        const px = omt * omt * 0 + 2 * omt * u * midX + u * u * neckEndX;
        const py = omt * omt * collarY + 2 * omt * u * midY + u * u * neckEndY;
        const coilW = 4.6;
        g.strokeStyle = "#263042"; g.lineWidth = 1.6;
        g.beginPath(); g.ellipse(px, py, coilW, 1.5, b.ang * 0.5, Math.PI, Math.PI * 2); g.stroke();
        g.strokeStyle = "#dce8fa"; g.lineWidth = 1.65;
        g.beginPath(); g.ellipse(px, py, coilW, 1.5, b.ang * 0.5, 0, Math.PI); g.stroke();
      }

      // 3. 随物理晃动的立体小外星人头 + 眨眼 + 触角
      g.save();
      g.translate(headCx, headCy);
      g.rotate(b.ang);
      g.drawImage(spr.headCv, -spr.hw * 0.5, -spr.hh * 0.58, spr.hw, spr.hh);

      if (t < b.blinkEnd) {
        g.fillStyle = "#5cc97b";
        for (const side of [-1, 1]) {
          g.beginPath(); g.ellipse(side * 6.8, -1.5, 5.2, 6.2, side * -0.18, 0, Math.PI * 2); g.fill();
          g.strokeStyle = "#143824"; g.lineWidth = 1.4;
          g.beginPath(); g.arc(side * 6.8, -1.0, 3.8, 0.2, Math.PI - 0.2); g.stroke();
        }
      }

      // 两根带二次延迟摆动的可爱触角 + 发光小圆球
      for (const side of [-1, 1]) {
        const ax0 = side * 6.5, ay0 = -16.5;
        const tipX = side * 12.5 + b.antX * 0.9, tipY = -28.5 + Math.abs(b.antX) * 0.25;
        g.strokeStyle = "#7ce395"; g.lineWidth = 2.0; g.lineCap = "round";
        g.beginPath();
        g.moveTo(ax0, ay0);
        g.quadraticCurveTo(side * 9.5 + b.antX * 0.35, -23.0, tipX, tipY);
        g.stroke();
        U.glow(g, tipX, tipY, 5.5, "#ffd978", 0.55);
        g.fillStyle = "#ffe58f";
        g.beginPath(); g.arc(tipX, tipY, 2.5, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      g.restore();
    },

    /** 渲染舷窗外偶发太空漫步彩蛋（穿宇航服的太空猫或小外星人，慢悠悠飘过挥手） */
    drawEasterEgg(g, S, t, ox, oy) {
      const e = this.easter;
      const spr = getEasterSprites()[e.kind];
      const sc = this.mobile ? 0.58 : 0.78;
      const x = e.x - ox, y = e.y - oy + Math.sin(t * 1.4) * 7;

      // 推进背包喷出的微量白色 RCS 气雾
      g.save();
      for (const p of e.puffs) {
        g.fillStyle = `rgba(215,240,255,${p.life * 0.34})`;
        g.beginPath(); g.arc(p.x - ox, p.y - oy, (1.4 - p.life) * 4.5, 0, Math.PI * 2); g.fill();
      }
      g.restore();

      g.save();
      g.translate(x, y);
      g.rotate(e.rot0 + Math.sin(t * 0.9) * 0.16);
      g.scale(sc, sc);
      U.glow(g, 0, -18, 34, "#74e4ff", 0.12);
      g.drawImage(spr.cv, -spr.w * 0.5, -spr.h * 0.54, spr.w, spr.h);

      // 右侧正在热情招手的小爪子/手套臂（带金色腕环与对比边）
      const waveAng = -0.58 + Math.sin(t * 7.2) * 0.44;
      g.save();
      g.translate(15, -1);
      g.rotate(waveAng);
      g.strokeStyle = "#182236"; g.lineWidth = 8.4; g.lineCap = "round";
      g.beginPath(); g.moveTo(0, 0); g.lineTo(15, -11); g.stroke();
      g.strokeStyle = "#e6effc"; g.lineWidth = 6.2;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(15, -11); g.stroke();
      g.strokeStyle = "#ffc53d"; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(9, -6.5); g.lineTo(12, -8.8); g.stroke();
      g.fillStyle = "#ff9a4d";
      g.beginPath(); g.arc(16, -12, 4.4, 0, Math.PI * 2); g.fill();
      g.restore();
      g.restore();
    },

    /** 在友舰大型观景舷窗内实时渲染挥手/竖大拇指的小外星人 + 舱内灯光 + 玻璃反光 */
    drawShipAlien(g, c, spr, targetW, sc, t) {
      const winX = c.x + spr.winOffX * c.dir * sc;
      const winY = c.y + spr.winOffY * sc;
      const rx = spr.winW * 0.5 * sc;
      const ry = spr.winH * 0.5 * sc;
      const X = v => v * c.dir * sc;

      g.save();
      g.beginPath();
      g.ellipse(winX, winY, rx, ry, c.dir * 0.08, 0, Math.PI * 2);
      g.clip();

      // 舱内控制台由下往上的暖琥珀+青色照明
      const cabGlow = g.createRadialGradient(winX + X(6), winY + 12 * sc, 2 * sc, winX, winY + 2 * sc, rx * 1.15);
      cabGlow.addColorStop(0, "rgba(255,224,148,0.52)");
      cabGlow.addColorStop(0.55, "rgba(116,228,255,0.24)");
      cabGlow.addColorStop(1, "rgba(10,16,30,0)");
      g.fillStyle = cabGlow;
      g.fillRect(winX - rx - 4, winY - ry - 4, rx * 2 + 8, ry * 2 + 8);

      // 小外星人躯干与可爱圆脸（略偏窗后半侧，前侧留给清晰的挥手/竖大拇指动作）
      const ax = winX - X(7), ay = winY + 2.5 * sc;
      const tilt = Math.sin(t * 2.2) * 0.08;
      g.save();
      g.translate(ax, ay);
      g.rotate(tilt);

      // 紫色宇航服小肩膀
      g.fillStyle = "#7b65b8";
      g.beginPath(); g.ellipse(0, 12 * sc, 11 * sc, 6.5 * sc, 0, 0, Math.PI * 2); g.fill();

      // 绿色大头 + 舱内灯光高光
      const headG = g.createRadialGradient(X(2), 1 * sc, 1 * sc, 0, -2 * sc, 11 * sc);
      headG.addColorStop(0, "#c8ffd0");
      headG.addColorStop(0.5, "#6ee08a");
      headG.addColorStop(1, "#225c3c");
      g.fillStyle = headG;
      g.beginPath(); g.ellipse(0, -2 * sc, 9.5 * sc, 8.8 * sc, 0, 0, Math.PI * 2); g.fill();

      // 头顶两根小触角
      g.strokeStyle = "#8bf2a6"; g.lineWidth = 1.6 * sc; g.lineCap = "round";
      for (const s of [-1, 1]) {
        const sw = Math.sin(t * 5.2 + s) * 1.4 * sc;
        g.beginPath(); g.moveTo(s * 3.8 * sc, -9.5 * sc);
        g.quadraticCurveTo(s * 5.6 * sc, -13.5 * sc, s * 6.8 * sc + sw, -15 * sc); g.stroke();
        g.fillStyle = "#ffe58a";
        g.beginPath(); g.arc(s * 6.8 * sc + sw, -15 * sc, 1.7 * sc, 0, Math.PI * 2); g.fill();
      }

      // 大眼睛与自然眨眼
      const blink = ((t * 0.7 + c.navPh) % 4.5) < 0.14;
      for (const s of [-1, 1]) {
        const ex = s * 3.8 * sc + X(1.2), ey = -2.8 * sc;
        if (blink) {
          g.strokeStyle = "#123622"; g.lineWidth = 1.3 * sc;
          g.beginPath(); g.arc(ex, ey, 2.3 * sc, 0.2, Math.PI - 0.2); g.stroke();
        } else {
          g.fillStyle = "#090f1c";
          g.beginPath(); g.ellipse(ex, ey, 2.7 * sc, 3.4 * sc, s * -0.15, 0, Math.PI * 2); g.fill();
          g.fillStyle = "#ffffff";
          g.beginPath(); g.arc(ex - 0.8 * sc, ey - 1.1 * sc, 1.05 * sc, 0, Math.PI * 2); g.fill();
        }
      }
      // 开心微笑
      g.strokeStyle = "#153d28"; g.lineWidth = 1.2 * sc;
      g.beginPath(); g.arc(X(1.0), 2.2 * sc, 2.8 * sc, 0.2, Math.PI - 0.2); g.stroke();

      // 可爱小手动作：接近与告别时招手，揭晓核心时刻竖大拇指！
      const thumbsUp = c.revealed && c.wallAfterRev < 1.65 && c.shipPhase === "hold";
      const handX = X(16.5), handY = 2.0 * sc;
      g.save();
      g.translate(handX, handY);
      if (thumbsUp) {
        const pop = Math.sin(Math.min(1, c.wallAfterRev * 4) * Math.PI * 0.5);
        g.rotate(c.dir * -0.1);
        g.strokeStyle = "#153d28"; g.lineWidth = 4.5 * sc; g.lineCap = "round";
        g.beginPath(); g.moveTo(-X(6), 5 * sc); g.lineTo(0, 1 * sc); g.stroke();
        g.strokeStyle = "#7ce395"; g.lineWidth = 2.8 * sc;
        g.beginPath(); g.moveTo(-X(6), 5 * sc); g.lineTo(0, 1 * sc); g.stroke();
        U.glow(g, 0, -4 * sc, 12 * sc, "#ffe58f", 0.48);
        g.fillStyle = "#153d28";
        g.beginPath(); g.roundRect(-4.6 * sc, -4.2 * sc, 9.2 * sc, 8.2 * sc, 3.2 * sc); g.fill();
        g.beginPath(); g.roundRect(-2.4 * sc, -11.4 * sc * pop, 4.8 * sc, 8.8 * sc * pop, 2.2 * sc); g.fill();
        g.fillStyle = "#a2f8b4";
        g.beginPath(); g.roundRect(-3.7 * sc, -3.3 * sc, 7.4 * sc, 6.4 * sc, 2.5 * sc); g.fill();
        g.beginPath(); g.roundRect(-1.6 * sc, -10.4 * sc * pop, 3.2 * sc, 7.8 * sc * pop, 1.5 * sc); g.fill();
      } else {
        const wAng = Math.sin(t * 9.5) * 0.48;
        g.rotate(wAng);
        g.strokeStyle = "#153d28"; g.lineWidth = 4.6 * sc; g.lineCap = "round";
        g.beginPath(); g.moveTo(-X(4), 6 * sc); g.lineTo(0, -4 * sc); g.stroke();
        g.strokeStyle = "#7ce395"; g.lineWidth = 2.8 * sc;
        g.beginPath(); g.moveTo(-X(4), 6 * sc); g.lineTo(0, -4 * sc); g.stroke();
        g.fillStyle = "#a2f8b4";
        g.beginPath(); g.arc(0, -5.5 * sc, 3.8 * sc, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      g.restore();

      // 舷窗弧形玻璃反光盖在最前面，做出真玻璃质感
      const glassOverlay = g.createLinearGradient(winX - rx, winY - ry, winX + rx * 0.5, winY + ry);
      glassOverlay.addColorStop(0, "rgba(225,248,255,0.34)");
      glassOverlay.addColorStop(0.28, "rgba(180,235,255,0.08)");
      glassOverlay.addColorStop(0.55, "rgba(116,228,255,0)");
      glassOverlay.addColorStop(1, "rgba(184,156,255,0.14)");
      g.fillStyle = glassOverlay;
      g.fillRect(winX - rx - 2, winY - ry - 2, rx * 2 + 4, ry * 2 + 4);
      g.strokeStyle = "rgba(255,255,255,0.52)"; g.lineWidth = 1.2 * sc;
      g.beginPath(); g.arc(winX - rx * 0.25, winY + 2 * sc, ry * 0.85, -2.55, -1.55); g.stroke();
      g.restore();
    },

    drawHeroStar(g, S, t, ox, oy) {
      const sx = this.starPos.x - ox, sy = this.starPos.y - oy;
      const sc = this.starPos.scale * (0.97 + 0.03 * Math.sin(t * 1.6));
      const { starCv } = getTextures();
      const sz = 360 * sc;

      g.save();
      g.globalCompositeOperation = "lighter";
      g.drawImage(starCv, sx - sz * 0.5, sy - sz * 0.5, sz, sz);

      const vx = this.cx - sx, vy = this.cy - sy;
      const ghosts = [
        { k: 0.35, r: 15 * sc, col: "#74d4ff", a: 0.042 },
        { k: 0.62, r: 8 * sc, col: "#ffc685", a: 0.046 },
        { k: 0.92, r: 22 * sc, col: "#85b8ff", a: 0.028 },
      ];
      for (const gh of ghosts) {
        const gx = sx + vx * gh.k, gy = sy + vy * gh.k;
        g.strokeStyle = U.rgba(gh.col, gh.a * 1.4);
        g.fillStyle = U.rgba(gh.col, gh.a);
        g.lineWidth = 1;
        g.beginPath(); g.arc(gx, gy, gh.r, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      g.restore();
    },

    /** 挡风玻璃全息 HUD：有载体活动时自动淡出中央准星，并将航向标签稳妥置于中央投影罩上方，绝不遮挡点子主角 */
    drawHUD(g, S, t, ox, oy) {
      const cx = this.cx + ox, cy = this.cy + oy;
      const rMain = this.mobile ? Math.min(S.H * .046, 19) : 28;
      const busy = this.carriers.length > 0;
      const reticleAlpha = busy ? .15 : 1;

      g.save();
      g.beginPath();
      g.rect(0,0,S.W,this.top+this.hy);
      g.clip();
      const cone = g.createLinearGradient(cx, this.top + this.hy, cx, cy + 40);
      cone.addColorStop(0, "rgba(116,228,255,0.045)");
      cone.addColorStop(1, "rgba(116,228,255,0)");
      g.fillStyle = cone;
      g.beginPath();
      g.moveTo(this.cx + this.hx - 28, this.top + this.hy);
      g.lineTo(cx - 125, cy + 20);
      g.lineTo(cx + 125, cy + 20);
      g.lineTo(this.cx + this.hx + 28, this.top + this.hy);
      g.closePath();
      g.fill();

      g.globalAlpha = reticleAlpha;
      g.strokeStyle = "rgba(116,228,255,0.32)";
      g.lineWidth = 1.05;
      g.beginPath(); g.arc(cx, cy, rMain, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = "rgba(116,228,255,0.14)";
      g.beginPath(); g.arc(cx, cy, rMain + 16, -0.65, 0.65); g.stroke();
      g.beginPath(); g.arc(cx, cy, rMain + 16, Math.PI - 0.65, Math.PI + 0.65); g.stroke();

      g.strokeStyle = "rgba(116,228,255,0.42)";
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5 + t * 0.14;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (rMain + 5), cy + Math.sin(a) * (rMain + 5));
        g.lineTo(cx + Math.cos(a) * (rMain + 14), cy + Math.sin(a) * (rMain + 14));
        g.stroke();
      }

      const roll = -this.flight.bank;
      g.save();
      g.translate(cx, cy);
      g.rotate(roll);
      g.strokeStyle = "rgba(116,228,255,0.22)";
      for (const side of [-1, 1]) {
        g.beginPath(); g.moveTo(side * (rMain + 28), 0); g.lineTo(side * (rMain + 54), 0); g.lineTo(side * (rMain + 54), 6); g.stroke();
        g.beginPath(); g.moveTo(side * (rMain + 34), -20); g.lineTo(side * (rMain + 48), -20); g.stroke();
        g.beginPath(); g.moveTo(side * (rMain + 34), 20); g.lineTo(side * (rMain + 48), 20); g.stroke();
      }
      g.restore();

      const f=this.flight;
      const hudY=this.top + this.hy - (S.compact ? 13 : 20);
      const leftEdge = S.zen || S.compact ? 0 : this.clearLeft + 10;
      const labelX=Math.max(this.cx + this.hx,leftEdge + 74);
      if (this.tight || (leftEdge && labelX+78 > this.bobblePos.x+this.hx-20)) {
        g.restore();
        return;
      }
      const hdg=String(f.heading).padStart(3,"0");
      const velocity=Math.round(CRUISE*f.speed);
      const status=S.reduceMotion ? "静止" : velocity===0 ? "悬停" : f.surge>.12 ? "跃迁" : f.speed>1.2 ? "加速" : "巡航";
      g.globalAlpha=busy ? .48 : 1;
      g.font=U.font(S.compact?9.5:this.mobile?11:12,600);
      g.fillStyle=f.surge>.12?"#ffffff":"#92edff";
      g.shadowColor="#061525";g.shadowBlur=4;
      g.textAlign="center";
      g.fillText(`HDG ${hdg}°    ${status}    ${velocity} m/s`, labelX, hudY);
      if (!S.compact && !busy) {
        g.shadowBlur=0;
        g.strokeStyle="rgba(126,225,250,.43)";g.lineWidth=.85;
        for(let i=-7;i<=7;i++) {
          const x=labelX+i*10-(f.heading-42)%5*2;
          g.beginPath();g.moveTo(x,hudY-20);g.lineTo(x,hudY-(i%3===0?26:23));g.stroke();
        }
        g.fillStyle="#bfefff";
        g.beginPath();g.moveTo(labelX,hudY-17);g.lineTo(labelX-3,hudY-21);g.lineTo(labelX+3,hudY-21);g.fill();
      }
      g.restore();
    },

    // 导航姿态球与电子速度尺只在驾驶时使用，正常桌面保留真实经营指标。
    flightDisplay(g, sc, S) {
      const f=this.flight,{x,y,w,h}=sc;
      const small=h<76 || w<154, cx=x+w*.72, cy=y+h*.53, r=Math.min(h*.395,w*.205);
      g.save();
      g.translate(cx,cy);
      g.beginPath();g.arc(0,0,r,0,TAU);g.clip();
      g.rotate(-f.bank*2);
      const d=r*f.pitch*2.1;
      g.fillStyle="#114161";g.fillRect(-r,-r,r*2,r+d);
      g.fillStyle="#163044";g.fillRect(-r,d,r*2,r-d);
      for(let j=-4;j<=4;j++) {
        const dy=d+j*r*.218,dx=j ? r*(j%2 ? .165 : .27) : r;
        g.strokeStyle=j?"#539ab6":"#92eafb";
        g.lineWidth=j ? .8 : 1.25;
        g.beginPath();g.moveTo(-dx,dy);g.lineTo(dx,dy);g.stroke();
      }
      g.restore();
      g.strokeStyle=HUD;g.lineWidth=1.2;
      g.beginPath();g.arc(cx,cy,r,-2.63,-.51);g.stroke();
      g.strokeStyle="#ffcb75";g.lineWidth=1.7;
      g.beginPath();
      for(const k of [-1,1]){
        g.moveTo(cx+k*r*.7,cy);g.lineTo(cx+k*r*.19,cy);g.lineTo(cx,cy+r*.16);
      }
      g.stroke();
      g.fillStyle="#89dff6";
      const margin=small?7:12;
      if (h<35) {
        g.font=U.font(11,600);g.textBaseline="middle";
        g.fillText(Math.round(CRUISE*f.speed)+" m/s",x+margin,y+h*.5);
        return;
      }
      const signal = S.zen && !S.reduceMotion && f.gateSignal;
      const dx = f.gateX - f.cameraX;
      const depth = Math.max(0, Math.ceil(f.gateZ + GATE_DEPTH - GATE_LEAN * dx));
      const approaching = S.zen && !S.reduceMotion && depth < 1000;
      const drift = approaching && Math.abs(dx) >= GATE_RADIUS;
      const correction = dx > 0 ? "向右修正" : "向左修正";
      g.font=U.font(small?9:11,500);
      if (!small || !signal) {
        if (small && drift) g.fillStyle="#ffbc79";
        g.fillText(small && drift ? correction : "航速  m/s",x+margin,y+h*.16);
      }
      g.fillStyle="#e4fbff";
      g.font=U.font(small?15:Math.min(h*.29,29),600);
      g.fillText(String(Math.round(CRUISE*f.speed)).padStart(3,"0"),x+margin,y+h*(small ? .44 : .31));
      if (signal) {
        const py = y + h * (small ? .27 : .786);
        g.globalAlpha = 1 - smoothstep(1.4,1.85,signal.age);
        g.fillStyle=signal.color;
        g.beginPath();g.arc(x+margin+4,py,3.2,0,TAU);g.fill();
        U.glow(g,x+margin+4,py,11,signal.color,.55);
        g.textBaseline="middle"; g.font=U.font(small?10:13,600);
        g.fillText(signal.through ? "已穿环" : signal.offset < 0 ? "偏左" : "偏右",x+margin+14,py);
      } else if (!small) {
        g.font=U.font(11,500); g.fillStyle=drift ? "#ffbc79" : "#9ad9f2";
        const next = approaching ? "航标 "+depth+" m" : "HDG "+String(f.heading).padStart(3,"0")+"°";
        g.fillText(drift ? correction : next,x+margin,y+h*.73);
      }
    },

    powerDisplay(g,sc) {
      const {x,y,w,h}=sc, f=this.flight;
      const p=Math.min(1,f.speed/2.4), cx=x+w*.5, cy=y+h*.57;
      const r=Math.min(w*.38,h*.425), start=Math.PI*.77, arc=Math.PI*1.46;
      for(let i=0;h>=32 && i<27;i++) {
        const a=start+i/26*arc, d=r*.8;
        g.strokeStyle=i/27<p ? (i>20?"#ffb973":HUD) : "#204359";
        g.lineWidth=h<64?1.5:3;
        g.beginPath();
        g.moveTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);g.lineTo(cx+Math.cos(a)*d,cy+Math.sin(a)*d);g.stroke();
      }
      g.fillStyle="#ecfaff";g.textAlign="center";g.textBaseline="middle";
      g.font=U.font(h<66?11:16,700);
      g.fillText((f.speed).toFixed(1)+"×",cx,cy);
      if (h>=76) {
        g.fillStyle="#86dcea";g.font=U.font(10,500);
        g.fillText(f.surge>.08 ? "跃迁" : "推进",cx,cy+r*.64);
      }
    },

    // 通过后光带从舷壁沿仪表上缘掠过，偏离时只亮一侧。不更改驾驶视野。
    gateEcho(g,S,signal) {
      const { age, offset, through, color } = signal;
      if (age > .74) return;
      const strength = smoothstep(0,.07,age) * (1-smoothstep(.15,.74,age));
      const radius = Math.min(S.H*.26,S.W*.21);
      g.save();
      g.globalCompositeOperation="lighter";
      for (const side of [-1,1]) {
        if (!through && side*offset>0) continue;
        const q = U.clamp((age + side*offset*.0018) / .69,0,1);
        const nx = this.cx + side*S.W*(.455-.422*(1-(1-q)**2));
        const ny = this.top + q*S.H*.075;
        U.glow(g,nx,ny,radius,color,strength*.28);
        g.save();g.translate(nx,this.top);g.scale(1,.075);
        U.glow(g,0,0,radius*.9,color,strength*.72);
        g.restore();
      }
      g.restore();
    },

    drawInjector(g,S,t) {
      const f=this.flight;
      if (S.zen && !S.reduceMotion && f.gateSignal) this.gateEcho(g,S,f.gateSignal);
      const pass=smoothstep(116,50,f.gateZ)*smoothstep(8,42,f.gateZ);
      if (f.surge<.012 && Math.abs(f.throttle)<.03 && Math.abs(f.turn)<.03 && pass<.01) return;
      const k=Math.min(1, f.surge + .46*Math.abs(f.throttle) + .22*Math.abs(f.turn)+.76*pass);
      g.save();
      g.globalCompositeOperation="lighter";
      for (const dir of [-1,1]) {
        const side=this.cx + dir*S.W*.365, energy=k*(.9+.1*Math.sin(24*t));
        U.glow(g,side,this.top,S.H*.335,f.throttle<0?"#ff935c":HUD,.21*energy);
        if (pass>0) U.glow(g,side,this.top*.61,S.H*.51,HUD,.13*pass);
        const x=this.cx + dir * .28 * S.W;
        g.strokeStyle=U.rgba(HUD, .62*energy);
        g.lineWidth=1.8;
        g.beginPath();g.moveTo(x,this.top);g.lineTo(x+dir*.085*S.W,this.top);g.stroke();
      }
      g.restore();
    },

    // In management mode the cockpit reads this month's verified metrics. No sales
    // placeholders or a notional zero for missing targets, even with a single imported sheet.
    operatingDisplay(g, {x,y,w,h}, data, pad) {
      if (!data) {
        g.fillText("等待经营数据", x+pad, y+8);
        return;
      }
      const hasMetrics=data.metrics.length>0;
      const metrics=hasMetrics?data.metrics:[
        {label:"经营表",value:data.counts[0]+" 行"},{label:"项目表",value:data.counts[1]+" 行"},
        {label:"应收表",value:data.counts[2]+" 行"}
      ];
      const end=x+w-pad, height=(h-28)/metrics.length;
      const cap=hasMetrics?"本期经营":"经营表覆盖";
      g.fillText(cap, x+pad,y+8);
      g.textAlign="right";
      g.fillText(data.period.slice(0,4)+" / "+data.period.slice(4),end,y+8);
      const ratioMax=Math.max(1.08,...metrics.map(m=>m.ratio||0));
      for(let i=0;i<metrics.length;i++){
        const m=metrics[i], full=Number.isFinite(m.ratio);
        const yy=y+23+(i+.5)*height;
        g.font=U.font(Math.min(11,Math.max(9,height-1)),600); g.textBaseline="middle";
        g.fillStyle="#c3e7f7";
        g.textAlign="left";
        g.fillText(m.label,x+pad,yy);
        g.textAlign="right";
        const from=x+pad+(hasMetrics?32:46), delta=end-from;
        if(!full) {
          g.fillText(m.value,end,yy,delta);
          g.fillStyle="#35607a"; g.fillRect(from,yy,Math.max(0,delta-g.measureText(m.value).width-8),1);
          continue;
        }
        const bw=Math.max(20,delta-64);
        g.fillStyle="#f4fcff";g.fillText(m.rate,end,yy,59);
        g.fillStyle="rgba(85,176,203,.19)";g.fillRect(from,yy-2,bw,4);
        g.fillStyle=(m.ratio<0 || m.rate.startsWith("<100"))?"#ff9c74":"#77e6ed";
        g.fillRect(from,yy-2,Math.max(0,m.ratio)/ratioMax*bw,4);
        g.fillStyle="#ffd598";g.fillRect(from+bw/ratioMax,yy-4,1.5,8);
      }
    },

    drawScreens(g, S, t) {
      const sm = LP.summary || {};
      const operations = document.body.classList.contains("dispatch");
      const dashboard = operations && LP.dispatch?.instruments;
      for (const sc of this.screens) {
        // 首页左侧经营摘要会覆盖部分仪表，隐藏被切断的字，沉浸模式恢复完整表盘。
        const left = S.zen || S.compact ? 0 : this.clearLeft + 8 - this.hx;
        const x = Math.max(sc.x,left), w = sc.w - (x-sc.x), {y,h} = sc;
        if (x > sc.x && w < 119) continue;
        const pad = this.mobile ? 9 : 11;
        g.save();
        g.beginPath(); g.roundRect(x, y, w, h, 7); g.clip();

        g.fillStyle = "rgba(130,234,255,0.85)";
        g.font = U.font(this.mobile ? 10 : 10.5, 600);
        g.textBaseline = "top";

        if (sc.kind === "trend" && (S.zen || S.compact || w < 200 || h < 62)) {
          this.flightDisplay(g, {x,y,w,h}, S);
        } else if (sc.kind === "ring" && (S.zen || S.compact || w < 152 || h < 85)) {
          this.powerDisplay(g, {x,y,w,h});
        } else if (operations && sc.kind === "trend") {
          this.operatingDisplay(g, {x,y,w,h}, dashboard, pad);
        } else if (sc.kind === "trend") {
          g.fillText("月度报告金额 · 近 12 个月", x + pad, y + 8);
          const m = (sm.monthly || []).slice(-12);
          const max = Math.max(1, ...m.map(v => v[1]));
          const bw = (w - pad * 2) / Math.max(12, m.length);
          const base = y + h - 12;
          const chartH = h - 42;
          g.strokeStyle = "rgba(116,228,255,0.1)"; g.lineWidth = 1;
          for (const f of [0.33, 0.66]) {
            g.beginPath(); g.moveTo(x + pad, base - chartH * f); g.lineTo(x + w - pad, base - chartH * f); g.stroke();
          }
          m.forEach(([, v], i) => {
            const bh = (v / max) * chartH;
            const last = i === m.length - 1;
            const bx2 = x + pad + i * bw + 1.5;
            const by2 = base - bh;
            const barW = Math.max(2, bw - 3.5);
            const bg = g.createLinearGradient(0, by2, 0, base);
            if (last) {
              bg.addColorStop(0, "rgba(255,112,98,0.95)"); bg.addColorStop(1, "rgba(255,75,65,0.22)");
            } else {
              bg.addColorStop(0, "rgba(116,228,255,0.78)"); bg.addColorStop(1, "rgba(56,162,215,0.18)");
            }
            g.fillStyle = bg; g.fillRect(bx2, by2, barW, bh);
            g.fillStyle = last ? "#ffd0ca" : "#d4f7ff"; g.fillRect(bx2, by2, barW, 1.8);
          });
          if (m.length) {
            g.fillStyle = "#eef9ff"; g.font = U.font(this.mobile ? 11 : 12, 700); g.textAlign = "right";
            g.fillText(`${(m[m.length - 1][1] / 1e8).toFixed(2)} 亿`, x + w - pad, y + 8);
            g.textAlign = "left";
          }
        } else if (sc.kind === "ring") {
          g.fillText(operations ? "本期可分析问题" : this.mobile ? "年度累计进度" : "今年累计 / 去年全年", x + pad, y + 8);
          const p = operations ? (dashboard?.total ? dashboard.available/dashboard.total : 0) : sm.ytd_vs_last_full || 0;
          const cx = x + w * 0.5, cy = y + h * 0.5 + 8;
          const R = Math.min(w, h) * (this.mobile ? 0.29 : 0.31);

          g.strokeStyle = "rgba(116,228,255,0.24)"; g.lineWidth = 1;
          for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            const r1 = R + 6, r2 = R + (i % 6 === 0 ? 10 : 8);
            g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); g.stroke();
          }

          g.strokeStyle = "rgba(116,228,255,0.14)"; g.lineWidth = this.mobile ? 5.5 : 7;
          g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();

          g.strokeStyle = p >= 1 ? "#ffc53d" : HUD; g.lineCap = "round";
          g.beginPath(); g.arc(cx, cy, R, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * Math.min(1, p)); g.stroke();

          if (p > 1) {
            g.strokeStyle = "#ff685c"; g.lineWidth = 3.5;
            g.beginPath(); g.arc(cx, cy, R - (this.mobile ? 8 : 10), -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * Math.min(1, p - 1)); g.stroke();
          }

          g.fillStyle = "#f2faff"; g.font = U.font(this.mobile ? 15 : 17, 700);
          g.textAlign = "center"; g.textBaseline = "middle";
          const dial=operations ? (dashboard ? dashboard.available+"/"+dashboard.total : "—") : p ? `${Math.round(p * 100)}%` : "-";
          g.fillText(dial, cx, cy, R*1.65);
          g.textAlign = "left"; g.lineCap = "butt";
        } else {
          g.fillText(S.zen ? "近域扫描" : operations ? "本月新预警" : w < 166 ? "今日点子" : "舱外扫描 · 今日点子", x + pad, y + 8);
          const cx = x + w * 0.5, cy = y + h * 0.5 + 8;
          const R = Math.min(w, h) * 0.34;
          const a = t * 1.35;

          g.strokeStyle = "rgba(116,228,255,0.22)"; g.lineWidth = 1;
          for (const k of [1, 0.65, 0.32]) { g.beginPath(); g.arc(cx, cy, R * k, 0, Math.PI * 2); g.stroke(); }
          g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();

          if (g.createConicGradient) {
            const sweep = g.createConicGradient(a - 0.85, cx, cy);
            sweep.addColorStop(0, "rgba(116,228,255,0)");
            sweep.addColorStop(0.14, "rgba(116,228,255,0.36)");
            sweep.addColorStop(0.15, "rgba(116,228,255,0)");
            g.fillStyle = sweep;
          } else {
            g.fillStyle = "rgba(116,228,255,0.22)";
          }
          g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a - 0.85, a); g.closePath(); g.fill();

          const today = operations ? dashboard?.alerts || [] : (LP.state && LP.state.basket) || [];
          if (S.zen) {
            // 雷达俯视图。范围 400 米，近身的物体颜色变暖并从仪表下端掠过。
            const f=this.flight;
            for (const rock of f.rocks) {
              const dx=(rock.x-f.cameraX)/400, dy=(rock.z-106)/400;
              if (dx*dx+dy*dy>.97) continue;
              const color=rock.z<126 ? "#ffb476" : "#72ddee";
              const bx=cx+R*dx, by=cy-R*dy;
              U.glow(g,bx,by,4.5,color,.45);
              g.fillStyle=color;
              g.beginPath();g.arc(bx,by,rock.near?1.77:1.05,0,TAU);g.fill();
            }
            g.fillStyle="#effcff"; g.textAlign="right";
            g.fillText("400 m",x+w-pad,y+8);
            g.restore();
            continue;
          }
          today.slice(0, 12).forEach((b, i) => {
            const ang = i * 2.39996, rr = R * (0.28 + ((i * 37) % 62) / 100);
            const col = operations ? "#ffb476" : (LP.TYPES[b.idea.type] || LP.TYPES.chance).color;
            const bx = cx + Math.cos(ang) * rr, by = cy + Math.sin(ang) * rr;
            g.fillStyle = col; g.beginPath(); g.arc(bx, by, 2.3, 0, Math.PI * 2); g.fill();
            U.glow(g, bx, by, 5.5, col, 0.42);
          });
          for (const c of this.carriers) {
            if (!c.revealed && Math.sin(t * 10) > 0) {
              const bx = cx + R * 0.66, by = cy - R * 0.38;
              g.fillStyle = "#ffffff"; g.beginPath(); g.arc(bx, by, 2.8, 0, Math.PI * 2); g.fill();
              U.glow(g, bx, by, 9, LP.TYPES[c.idea.type].color, 0.75);
            }
          }
          g.fillStyle = "rgba(235,248,255,0.85)"; g.font = U.font(10.5, 600); g.textAlign = "right";
          g.fillText(operations && !dashboard ? "—" : `${today.length} 个`, x + w - pad, y + 8);
          g.textAlign = "left";
        }
        g.restore();
      }
      g.textBaseline = "alphabetic";
    },

    drawCarrier(g, c, S, t) {
      const col = LP.TYPES[c.idea.type].color;
      g.save();

      let boxW = Math.max(34, (c.r || 48) * 1.04);
      let boxH = boxW;

      if (c.kind === "meteor") {
        const spd = Math.hypot(c.vx, c.vy) || 1;
        const dx = c.vx / spd, dy = c.vy / spd;
        const tailLen = this.mobile ? 150 : 235;
        const tx = c.x - dx * tailLen, ty = c.y - dy * tailLen;

        g.save();
        g.globalCompositeOperation = "lighter";

        // 1. 柔和羽化反射尘埃尾扇
        const dustGrad = g.createLinearGradient(c.x, c.y, tx, ty + 20);
        dustGrad.addColorStop(0, U.rgba(col, 0.5));
        dustGrad.addColorStop(0.32, U.rgba(col, 0.16));
        dustGrad.addColorStop(1, U.rgba(col, 0));
        g.fillStyle = dustGrad;
        g.beginPath();
        g.moveTo(c.x - dy * 7, c.y + dx * 7);
        g.quadraticCurveTo(c.x - dx * tailLen * 0.45 - dy * 14, c.y - dy * tailLen * 0.45 + dx * 14 + 10, tx, ty + 20);
        g.lineTo(c.x + dy * 7, c.y - dx * 7);
        g.closePath();
        g.fill();

        // 2. 分层渐变离子等离子尾（外柔光 + 内白热芯 + 轻微波动喷流）
        for (const [lw, al, cStr] of [[9, 0.25, col], [4.0, 0.72, col], [1.6, 0.94, "#ffffff"]]) {
          const ig = g.createLinearGradient(c.x, c.y, tx, ty);
          ig.addColorStop(0, U.rgba(cStr, al));
          ig.addColorStop(0.28, U.rgba(col, al * 0.42));
          ig.addColorStop(1, U.rgba(col, 0));
          g.strokeStyle = ig;
          g.lineWidth = lw;
          g.lineCap = "round";
          g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(tx, ty); g.stroke();
        }

        // 3. 喷发物质碎屑与烧蚀火星
        for (const sp of c.sparks) {
          const prog = (sp.off + t * 0.85) % 1;
          const sx = c.x - dx * tailLen * prog - dy * sp.lat * prog;
          const sy = c.y - dy * tailLen * prog + dx * sp.lat * prog;
          const al = (1 - prog) * (0.5 + 0.5 * Math.sin(t * 14 + sp.ph));
          U.glow(g, sx, sy, sp.sz * (1.15 - prog * 0.6) * 2.0, col, al * 0.68);
          g.fillStyle = U.rgba("#ffffff", al * 0.85);
          g.fillRect(sx - 0.8, sy - 0.8, 1.6, 1.6);
        }

        U.glow(g, c.x, c.y, this.mobile ? 42 : 56, col, 0.78);
        U.glow(g, c.x, c.y, 17, "#ffffff", 0.96, 0.3);
        g.restore();

        // 冰岩核心与迎风气体喷流（带立体受光月牙）
        const nucR = this.mobile ? 6.2 : 7.5;
        g.fillStyle = "#5c6d82";
        g.beginPath(); g.arc(c.x, c.y, nucR, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#fff8eb";
        g.beginPath(); g.arc(c.x + dx * 1.6, c.y + dy * 1.6, nucR * 0.82, 0, Math.PI * 2); g.fill();
      } else if (c.kind === "rock") {
        const atlas = getRockAtlas();
        const fIdx = (((c.rot / (Math.PI * 2)) * atlas.frames) % atlas.frames + atlas.frames) % atlas.frames | 0;
        const drawSz = (c.r / 0.34) * 1.02;

        g.save();
        g.globalCompositeOperation = "lighter";
        U.glow(g, c.x, c.y, c.r * 1.38, col, 0.14 + 0.06 * Math.sin(t * 6));
        g.restore();

        g.save();
        g.translate(c.x, c.y);
        g.rotate(c.tilt + Math.sin(c.rot * 0.5) * 0.12);
        g.drawImage(
          atlas.canvas,
          Math.min(fIdx, atlas.ready - 1) * atlas.pxSize, 0, atlas.pxSize, atlas.pxSize,
          -drawSz * 0.5, -drawSz * 0.5, drawSz, drawSz
        );
        g.restore();
      } else {
        const ships = getShipSprites();
        const spr = c.dir > 0 ? ships.r : ships.l;
        // 桌面端船体主宽约 223 CSS 像素（处于 180~240px 理想区间），手机端约 166 CSS 像素
        const targetW = Math.min(this.mobile ? 212 : 300, S.H * .57);
        const targetH = targetW * (spr.h / spr.w);
        const sc = targetW / spr.w;
        boxW = targetW * 0.54;
        boxH = targetH * 0.48;

        g.save();
        g.globalCompositeOperation = "lighter";
        const pulse = 0.85 + 0.15 * Math.sin(t * 28);
        const plumeLen = (c.shipPhase === "depart" ? 115 : c.shipPhase === "hold" ? 42 : 66) * sc * pulse;
        for (const ey of [-9, 16]) {
          const ex = c.x - c.dir * 108 * sc;
          const wy = c.y + ey * sc;
          const tailX = ex - c.dir * plumeLen;
          const pg = g.createLinearGradient(ex, wy, tailX, wy);
          pg.addColorStop(0, "rgba(255,255,255,0.96)");
          pg.addColorStop(0.24, U.rgba(col, 0.88));
          pg.addColorStop(1, U.rgba(col, 0));
          g.fillStyle = pg;
          g.beginPath();
          g.moveTo(ex, wy - 6.2 * sc); g.lineTo(tailX, wy); g.lineTo(ex, wy + 6.2 * sc);
          g.closePath(); g.fill();
          for (let k = 1; k <= 3; k++) {
            const mx = ex - c.dir * plumeLen * (k * 0.22);
            U.glow(g, mx, wy, (6.5 - k) * sc, col, 0.58);
          }
          U.glow(g, ex, wy, 24 * sc, col, 0.78);
        }
        g.restore();

        g.drawImage(spr.cv, c.x - targetW * 0.5, c.y - targetH * 0.52, targetW, targetH);

        // 在大观景舷窗内画上挥手 / 竖大拇指的小外星人与玻璃反光
        this.drawShipAlien(g, c, spr, targetW, sc, t);

        // 航行灯控制：离开前执行清晰的两下双闪信号（flash1 + 暗间隔 + flash2）
        let navOn, strobeOn;
        if (c.shipPhase === "flash") {
          const fp = c.flashT / 0.92;
          const doubleFlash = (fp > 0.04 && fp < 0.26) || (fp > 0.48 && fp < 0.72);
          navOn = doubleFlash;
          strobeOn = doubleFlash;
        } else {
          navOn = Math.sin(t * 6.5 + c.navPh) > 0.25;
          strobeOn = Math.sin(t * 4.2 + c.navPh) > 0.72;
        }
        const wingLowX = c.x - c.dir * 62 * sc, wingLowY = c.y + 60 * sc;
        const wingHighX = c.x - c.dir * 58 * sc, wingHighY = c.y - 63 * sc;
        const beaconX = c.x - c.dir * 22 * sc, beaconY = c.y - 45 * sc;
        if (navOn) {
          const rBoost = c.shipPhase === "flash" ? 16 : 9;
          U.glow(g, wingLowX, wingLowY, rBoost, c.dir > 0 ? "#48ff95" : "#ff4b4b", 0.96);
          U.glow(g, wingHighX, wingHighY, rBoost - 1, c.dir > 0 ? "#ff4b4b" : "#48ff95", 0.92);
          if (c.shipPhase === "flash") {
            U.glow(g, wingLowX, wingLowY, 4, "#ffffff", 0.95);
            U.glow(g, wingHighX, wingHighY, 4, "#ffffff", 0.95);
          }
        }
        if (strobeOn) {
          U.glow(g, beaconX, beaconY, c.shipPhase === "flash" ? 20 : 13, col, 1);
          U.glow(g, beaconX, beaconY, 4.5, "#ffffff", 1);
        }
      }
      g.restore();

      // HUD 目标锁定框（进场进入主视野才平滑上锁，退场让位时平滑淡出，绝不遗留孤立标签在屏幕中央）
      let hudAcquire = 1;
      if (!this.mobile) {
        if (c.kind === "ship") {
          hudAcquire = c.dir > 0
            ? smoothstep(S.safe.l + 290, S.safe.l + 430, c.x)
            : smoothstep(S.safe.r - 110, S.safe.r - 230, c.x);
        } else {
          hudAcquire = smoothstep(0.35, 1.0, c.flyAge);
        }
      }
      const hudFade = (c.hudFade == null ? 1 : c.hudFade) * hudAcquire;
      if (hudFade <= 0.02) return;

      const scaleK = 1.42 - c.lock * 0.34;
      const bw = boxW * scaleK, bh = boxH * scaleK;
      const a = (c.revealed ? 0.95 : 0.45 + 0.32 * Math.sin(t * 8)) * hudFade;
      g.save();

      if (c.kind === "rock" && c.revealed) {
        // 风险小行星红色雷达横向扫描线
        const scanY = c.y - bh * 0.8 + ((t * 58) % (bh * 1.6));
        g.strokeStyle = U.rgba(col, 0.32 * hudFade);
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(c.x - bw * 0.78, scanY); g.lineTo(c.x + bw * 0.78, scanY); g.stroke();
      }

      g.strokeStyle = U.rgba(col, a);
      g.lineWidth = 1.65;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        g.beginPath();
        g.moveTo(c.x + sx * bw, c.y + sy * bh * 0.56);
        g.lineTo(c.x + sx * bw, c.y + sy * bh);
        g.lineTo(c.x + sx * bw * 0.62, c.y + sy * bh);
        g.stroke();
      }

      if (c.revealed) {
        g.strokeStyle = U.rgba(col, 0.38 * hudFade); g.lineWidth = 1;
        g.beginPath();
        g.moveTo(c.x - bw - 7, c.y); g.lineTo(c.x - bw + 4, c.y);
        g.moveTo(c.x + bw - 4, c.y); g.lineTo(c.x + bw + 7, c.y);
        g.stroke();
      }

      const labelMap = {
        meteor: c.idea.type === "good" ? "✦ 彗星信号" : "✦ 流星轨迹",
        rock: "⚠ 危险小行星",
        ship: "◈ 友舰信号",
      };
      const label = this.tight ? labelMap[c.kind] : `${labelMap[c.kind]} · ${LP.TYPES[c.idea.type].label}`;
      g.font = U.font(12, 700);
      const textW = g.measureText(label).width;

      // 优先放在不碰撞问候区、行星和尾迹的干净象限，且不远离载体本身
      let lx, ly;
      if (this.mobile) {
        lx = U.clamp(c.x - textW * 0.5, S.safe.l + 14, S.safe.r - textW - 14);
        ly = Math.min(this.top - 8, c.y + bh + 20);
      } else if (c.kind === "meteor") {
        lx = U.clamp(c.x - bw, c.x - bw, S.safe.r - textW - 12);
        ly = c.y + bh + 20;
      } else if (c.kind === "ship") {
        lx = U.clamp(c.x + bw - textW, c.x - bw, S.safe.r - textW - 12);
        ly = c.y - bh - 12;
      } else {
        lx = c.x + bw + 10;
        if (lx + textW > S.safe.r - 12 || (lx + textW > this.planetSpec.px - this.planetSpec.pr * 1.1 && c.y > this.planetSpec.py - this.planetSpec.pr)) {
          lx = Math.max(S.safe.l + 495, c.x - bw);
          ly = c.y - bh - 10;
        } else {
          ly = Math.max(S.safe.t + 18, c.y - bh + 12);
        }
      }

      g.fillStyle = `rgba(4,7,14,${0.72 * hudFade})`;
      g.beginPath(); g.roundRect(lx - 6, ly - 13, textW + 12, 19, 4); g.fill();
      g.strokeStyle = U.rgba(col, a * 0.5); g.lineWidth = 0.85; g.stroke();
      g.fillStyle = U.rgba(col, a);
      g.fillText(label, lx, ly);
      g.restore();
    },

    dispose() {
      this.bg = null;
      this.nebMid = null;
      this.flight = this.stars = this.cabinDust = this.ambientEvents = this.bobble = null;
      this.easter = this.nextEasterAt = this.brightStars = null;
      this.hx = this.hy = 0;
      for (const key of Object.keys(CACHE)) delete CACHE[key];
      this.planet = this.moon = this.handles = null;
      this.ck = null;
      this._bgKey = null;
      this._pKey = null;
    },
  });
})();
