/* 灯笼夜路。江南拱桥是一幅固定的蓝调夜景。
 * 天灯用折纸的侧面和底圈绘制，雨后桥畔的微光、落花和河灯与它们独立运动。
 */
(() => {
  "use strict";
  const {stage:S,u:U}=LP;
  const {sin,cos,PI}=Math, TAU=2*PI;
  const seed=U.rng(931);
  const between=(lo,hi,v)=>U.smooth(U.clamp((v-lo)/(hi-lo),0,1));
  const glowSources=[
    [1590,75,160],[1554,184,98],[1513,228,80],[1486,256,65],
    [1008,451,46],[1105,418,42],[1228,416,42],[1247,429,38],[1299,454,49],
    [1319,467,44],[1370,488,43],[760,535,92],[933,513,50],[1268,268,118],
    [1373,789,53],[1458,721,48],[1238,859,48]
  ];
  const petals=Array.from({length:42},()=>({
    x:1186+seed()*592, y:seed(), speed:.041+seed()*.057, size:2.3+seed()**2*8, phase:TAU*seed()
  }));
  const insects=Array.from({length:71},()=>[seed()*1460,389+seed()*490,seed()*TAU,seed()]);
  const lanterns=Array.from({length:21},()=>[.48+seed()*.255,seed(),seed()*.024+.016,seed()*6.28,seed()]);
  const canal=LP.water(955,"M220 645 L970 621 1249 588 L1253 645 1074 761 953 770 685 941 H300Z",[
    [1115,608,160,128,"#ffc48a",233,.76],
    [769,646,171,52,"#ff9f50",128,.75],
    [1019,622,129,43,"#ffb453",93,.86],
    [622,651,205,312,"#814f9d",62,.42]
  ]);
  const releases=[];
  let clock=0, visitor=null;
  const map=(f,x,y)=>[f.x+x*f.w/1672,f.y+y*f.h/941];

  // 以风为参照系，每只天灯有不同的上升速度和远近。近景透过纸面可见芯火。
  function paper(g,x,y,r,yaw,lean,brightness,signal) {
    if(brightness<.01) return;
    g.save();
    g.translate(x,y); g.rotate(lean);
    g.globalAlpha=brightness;
    const flame=.78+.13*sin(5.2*clock+yaw)+.08*cos(9.1*clock-yaw);
    U.glow(g,0,.34*r,r*3.7,signal||"#ff7f2e",.46*flame);
    if(r<3.1) {
      g.fillStyle="#ff9650"; g.fillRect(-r*.74,-r,r*1.48,1.94*r);
      U.glow(g,0,.75*r,Math.max(1,r*1.15),"#ffdfa4",flame,.34);
      g.restore(); return;
    }
    const gradient=g.createLinearGradient(0,-r*1.27,0,1.27*r);
    gradient.addColorStop(0,"#ff612d"); gradient.addColorStop(.33,"#ff8432");
    gradient.addColorStop(.72,"#ffcd66"); gradient.addColorStop(1,"#ff8737");
    // 以视线高度决定底面的可见量，背面不绘制。
    function vertex(a,h,width) {
      return [r*cos(a)*width,r*(h+sin(a)*.19*width)];
    }
    for(let i=0;i<8;i++) {
      const a=yaw+i*PI/4,b=a+PI/4,mid=(a+b)/2;
      if(sin(mid)<0) continue;
      const points=[vertex(a,-1.25,.84),vertex(b,-1.25,.84),vertex(b,-.7,1),
        vertex(b,1.13,.67),vertex(a,1.13,.67),vertex(a,-.7,1)];
      g.beginPath(); g.moveTo(...points[0]); for(const p of points.slice(1))g.lineTo(...p);
      g.closePath(); g.fillStyle=gradient; g.fill();
      g.fillStyle="rgba(164,20,5,"+(.07+.2*(1-sin(mid))+.05*cos(mid))+")"; g.fill();
      g.strokeStyle="#ffec954d"; g.lineWidth=Math.max(.44,r*.015);g.stroke();
    }
    g.beginPath();g.ellipse(0,1.1*r,.68*r,.18*r,0,0,TAU);
    g.fillStyle="#ffcc67";g.fill();g.strokeStyle="#843a22";g.lineWidth=Math.max(.6,r*.043);g.stroke();
    U.glow(g,0,.65*r,1.12*r,"#fff8b5",flame*.94,.17);
    if(r>10) {
      g.fillStyle="#fff8d3";
      g.beginPath();g.moveTo(-.105*r,r*1.05);
      g.quadraticCurveTo(-.19*r,.84*r,r*.063*sin(clock*8),r*(.89-.52*flame));
      g.quadraticCurveTo(.17*r,.83*r,.105*r,r*1.06);g.fill();
      if(signal) U.glow(g,0,.93*r,r*.72,signal,.73,.25);
    }
    g.restore();
  }
  function air(g,t) {
    // 天灯从远岸渐升，越过山脊才亮起来。
    for (const [u,p,v,a,z] of lanterns) {
      const height=(t*v+p)%1;
      const x=u*1672-99*height+18*sin(t*.4+a);
      const y=432-height*468;
      const alpha=between(.01,.29,height)*(1-between(.82,1,height));
      paper(g,x,y,1.6+z*z*6.5,.24*t+a,.09*sin(t*.48+a),alpha*.96);
    }
    for (const p of releases) {
      const progress=p.age/10;
      const lift=(1-Math.exp(-progress*2.9))*716;
      const x=p.x-110*progress+32*sin(p.age*.59+p.phase)-32*sin(p.phase);
      paper(g,x,p.y-lift,Math.max(2,30*(1-.88*progress)),p.phase+p.age*.42,
        .16*cos(p.age*1.19),between(0,.25,p.age)*(1-between(.68,1,progress)));
    }
    for (const p of petals) {
      const q=(p.y+p.speed*t)%1;
      const x=p.x-236*q-38*sin(t*1.45+p.phase)*q, y=65+q*877;
      const roll=t*2.74+p.phase, size=p.size;
      g.save(); g.translate(x,y); g.rotate(roll*.63);
      g.scale(size,Math.max(.12,Math.abs(cos(roll)))*size);
      g.globalAlpha=.7*between(0,.12,q)*(1-between(.79,1,q));
      g.fillStyle=sin(roll)>0?"#f499ae":"#c15a70";
      g.beginPath();g.moveTo(-.9,0);g.bezierCurveTo(-.4,-.1,.47,-.97,.9,-.12);
      g.quadraticCurveTo(.26,.6,-.9,0);g.fill();g.restore();
    }
    g.save();g.globalCompositeOperation="lighter";
    for (let i=0;i<glowSources.length;i++) {
      const [x,y,r]=glowSources[i];
      const fire=.18+.06*cos(t*3.4+i*.5)+.04*sin(t*1.87+i*2.81);
      U.glow(g,x,y,r,"#ff8a34",fire);
    }
    for(const [x,y,a,z] of insects) {
      const px=x+cos(.7*t+a)*46+sin(t*2.13+a)*8;
      const py=y+sin(.83*t+a)*14+sin(t*1.73+a)*7;
      const light=Math.max(0,cos(.86*t+7*a))**2;
      U.glow(g,px,py,4+z*8,z>.41?"#ffcd67":"#cafb8e",light*.89,.165);
    }
    g.restore();
  }

  // 小幽灵手里提的红纸灯笼保留旧版的竹骨与透光纹理。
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
  const scene=LP.scene({
    id:"lantern",name:"灯笼夜路",tagline:"江南入夜，桥头点起万家灯",
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true" stroke-linejoin="round" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"><path d="M12 1v3m-4 0h8M8 18h8m-4 0v5m-3.5-3v1m7-1v1"/><rect x="4.5" y="4" width="15" height="14" rx="6"/><ellipse cx="12" cy="11" rx="3.3" ry="7"/></svg>',
    art:{src:"img/scenes/lantern.webp",ratio:1672/941,focus:.696,desktopX:.67,mobileX:.635,
      get mobileH(){return S.H<720?.485:.562;},zenX:.51,cropY:.43,
      hint:"轻点放飞天灯，点石桥寻访提灯小幽灵"},
    init(s, resized) {
      if (!resized) clock=0;
      this.miniLanternSprite ||= bakeLanternSprite(26,true);
      s.cv.addEventListener("click",interact);
    },
    dispose(s) {
      s.cv.removeEventListener("click",interact);
      this.miniLanternSprite=null;
      canal.clear(); releases.length=0; visitor=null;
    },
    spawn(idea,s) {
      const [x,y]=map(s.frame,1112,656);
      const c={idea,x,y,r:39,age:0,alive:true,risk:idea.type==="risk"};
      this.carriers.push(c);
      return c;
    },
    update(dt,t,s,raw) {
      if(!s.reduceMotion) {
        clock+=dt; canal.update(dt);
        for(const p of releases)p.age+=dt;
        while(releases.length && releases[0].age>10) releases.shift();
        if (visitor && clock-visitor.start>6) visitor=null;
        if (!visitor && clock%46>=39 && clock%46<39+dt) visitor={start:clock};
      }
      for(const c of this.carriers) {
        const a=c.age+=raw;
        const d=U.easeOut(Math.min(1,a/3));
        const leave=between(5.4,8.8,a);
        c.u=1112-161*d+18*sin(a*1.24)-67*leave;
        c.v=652-d*336+sin(2.11*a)*8-390*leave;
        c.alpha=between(0,.4,a)*(1-leave);
        [c.x,c.y]=map(s.frame,c.u,c.v);
        if(!c.revealed && (s.reduceMotion || a>=3.1)) s.reveal(c);
        c.alive=!s.reduceMotion && a<8.8;
      }
      this.carriers=this.carriers.filter(c=>c.alive);
    },
    draw(g,s) {
      g.clearRect(0,0,s.W,s.H);
      if(s.reduceMotion) return;
      const k=s.frame.w/1672;
      g.save(); g.translate(s.frame.x,s.frame.y);g.scale(k,k);
      canal.draw(g,clock);
      air(g,clock);
      if (visitor) {
        const age=clock-visitor.start;
        const u=between(0,.9,age)*(1-between(4.7,6,age));
        const x=1152+30*cos(age*.89),y=601-u*54+4*sin(age*4);
        this.drawGhost(g,{x,y,h:74,t:clock,alpha:u,groundP:{x,y:610},waterRefl:true,
          wink:sin(age*3),tilt:sin(age*2.73)*.1,lanternAng:.39*sin(age*3.51),lanternLift:u});
      }
      for (const c of this.carriers) {
        if(c.risk) {
          this.drawGhost(g,{x:c.u,y:c.v,h:107,t:clock,alpha:c.alpha,tilt:.075*sin(clock*2),
            mood:c.revealed?"shy":"curious",blink:cos(c.age*2.31),lanternLift:.6+.4*cos(clock*2.1),
            lanternAng:.31*sin(c.age*3.3),blush:.7});
        } else {
          const r=U.lerp(17,42,between(0,2.8,c.age));
          paper(g,c.u,c.v,r,c.age*.66, .1*sin(clock*1.62),c.alpha,c.color);
        }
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
  });

  function interact(event) {
    if(S.reduceMotion || S.scene!==scene || S.fadeDir) return;
    if(scene.carriers.some(c=>Math.hypot(event.clientX-c.x,event.clientY-c.y)<c.r)) return;
    const x=(event.clientX-S.frame.x)*1672/S.frame.w, y=(event.clientY-S.frame.y)*941/S.frame.h;
    if(y>941) return;
    if (x>928 && x<1354 && y>424 && y<625) {
      visitor={start:clock}; canal.ring(1156,633,75,"#ffe1aa"); return;
    }
    if(y>618) canal.ring(x,y,103,"#fff1cc");
    if(releases.length>=15) releases.shift();
    releases.push({x,y,phase:seed()*TAU,age:0});
  }
})();
