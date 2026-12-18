/* 湖边夜钓。天光、栈桥和山体在一幅原画上固定。
 * 猫、钓竿、活鱼和湖面按 1672 × 941 的景别绘制，载体命中坐标转换到 CSS 像素。
 */
(() => {
  "use strict";
  const {u:U, stage:S} = LP;
  const {clamp, smooth, lerp} = U;
  let SCALE_PAT, FUR_PAT;
  function textures() {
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
  }

  const rng = U.rng(4237);
  const stars = Array.from({length:132}, () => [rng()*1490, rng()*318, rng(), rng()*7]);
  const skyLights = Array.from({length:180}, (_,i) => {
    const x = 560 + i * 6.2;
    const y = 400 - (x-560)*.36 - Math.sin(x*.016)*12 - 6*rng();
    return [x,y,45+96*rng(),rng()*.05+.09];
  });
  const lake = LP.water(771, "M0 508 L1672 508 V710 L1500 690 L1072 690 V941 H0 Z", [
    [880,511,360,310,"#81ffdd",340,.57],
    [1277,511,170,34,"#ffbb66",95,.95],
    [400,511,350,240,"#9ad4ff",90,.32],
  ]);
  const rand = U.rng(3323);
  const dust = Array.from({length:15},() => [1250+350*rand(),595+190*rand(),rand()*7]);
  const step = (a,b,x) => smooth(clamp((x-a)/(b-a),0,1));

  // 极光沿着磁力线有相位差地增强，星空与码头的灯各有不同的时间尺度。
  function lights(g, t) {
    g.save();
    g.globalCompositeOperation = "lighter";
    g.fillStyle = "#eefaff";
    for (const [x,y,a,p] of stars) {
      const pulse = .5 + .5*Math.cos(p + t*(a+.72));
      g.globalAlpha = pulse*.82;
      g.beginPath(); g.arc(x,y,.6+a*.8,0,Math.PI*2); g.fill();
      if (a>.9) U.glow(g,x,y,8,"#cfedff",.68);
    }
    g.globalAlpha = 1;
    // 下方山脊处收束。光柱在空中生成，随风平缓流动。
    for (const [x,y,len,a] of skyLights) {
      const pulse = .5 + .5*Math.sin(x*.029 - t*.91+Math.sin(x*.012+t*.34));
      const fall = .5 + .5*Math.cos(x*.011 + t*.43);
      g.save();
      g.translate(x+13*Math.cos(t*.7+x*.008),y-len*.28);
      g.rotate(.35);
      g.scale(.09,1);
      U.glow(g,0,0,len,"#75ffbf",pulse*fall*a);
      g.restore();
    }
    const flame = .32 + .055*Math.cos(t*4.6) + .03*Math.sin(t*8.9);
    U.glow(g,1428,667,113,"#ffa03d",flame);
    U.glow(g,1277,479,37,"#ffc667",.25+.11*Math.sin(t*1.4));
    for (const [x,y,p] of dust) {
      const a = Math.max(0, Math.cos(p+t*.93));
      U.glow(g,x+12*Math.sin(t*.6+p),y-24*Math.cos(t*.45+p*3),4.3,"#ffba59",a*.8,.21);
    }
    g.restore();
  }

  const scene = LP.scene({
    id:"lake", name:"湖边夜钓", tagline:"极光下，陪橘猫等一尾鱼",
    art:{src:"img/scenes/lake.webp",ratio:1672/941,focus:.735,desktopX:.697,mobileX:.67,zenX:.74,
      get mobileH(){return S.H<690?.46:.515;},mobileY:.03,cropY:.72,hint:"轻点湖面抛竿，或摸摸栈桥上的猫"},
    icon:'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4C10 4 11 17.5 3 12m3-2-3 2 1 3M21 4v8M3 19q2.25-2.5 4.5 0t4.5 0 4.5 0 4.5 0"/><path d="M19 14a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z"/></svg>',
    propPos:{cat:{x:1240,y:752,sc:1.93}},
    butt:{x:1282,y:957},
    floatAt:{x:827,y:687},
    init(s, resized) {
      textures();
      const f=s.frame;
      this.k=f.w/1672;
      this.left = -f.x/this.k;
      const hud = s.W>760 && !document.body.classList.contains("zen")
        ? document.querySelector(".welcome").getBoundingClientRect().right : 0;
      this.castingMin = clamp(this.left+(hud ? (hud+33)/this.k : 86), 720,1026);
      this.home = {x:Math.max(this.castingMin,820),y:680};
      if (!resized || !this.cat) {
        this.cat = {
          crouch:0, reach:0, flop:0, yawn:0, lick:0, earAlert:0, tailPhase:0,
          wigglePhase:0, blink:0, blinkTimer:2.8, idleCycle:0, sulkT:0, lookX:0, lookY:0,
        };
        this.reelAngle=0;
        this.lift=0;
        this.bend=0;
        this.vBend=0;
        this.pet=0;
        this.nextRing=1;
        this.cast=null;
        s.cv.addEventListener("click", interact);
      }
      this.floatAt={...this.home};
      if (resized) this.cast=null;
    },
    dispose() {
      S.cv.removeEventListener("click",interact);
      this.cat=null; this.cast=null;
      lake.clear();
    },
    spawn(idea) {
      this.cast=null;
      const c = {idea,age:0,alive:true,phase:"nibble",r:32,alpha:1,color:LP.TYPES[idea.type].color};
      this.carriers=[c];
      this.place(c,this.floatAt.x,this.floatAt.y);
      return c;
    },
    place(c,x,y) {
      c.fx=x; c.fy=y;
      c.x=S.frame.x+x*this.k; c.y=S.frame.y+y*this.k;
    },
    update(dt,t,s,raw) {
      const f=this.floatAt, c=this.carriers[0];
      if (s.reduceMotion) {
        this.bobX=f.x; this.bobY=f.y;
        this.tip={x:Math.max(878,this.castingMin+42),y:460};
        if (c) { s.reveal(c); this.carriers.length=0; }
        return;
      }
      lake.update(dt);
      this.pet=Math.max(0,this.pet-dt);
      this.nextRing-=dt;
      if (this.nextRing<=0) {
        lake.ring(f.x,f.y,47);
        this.nextRing=2.7+rand();
      }
      let lift=0, bend=0, spin=0;
      this.bobX=f.x;
      this.bobY=f.y+Math.sin(t*2.3)*2;
      if (this.cast) {
        const cast=this.cast;
        const p=clamp((cast.age+=dt)/1.05,0,1);
        lift=Math.sin(p*Math.PI)**2;
        bend=.65*Math.sin(p*Math.PI*2);
        spin=12;
        this.bobX=lerp(cast.from.x,cast.to.x,smooth(p));
        this.bobY=lerp(cast.from.y,cast.to.y,p)-138*4*p*(1-p);
        if(p>=1) {
          this.floatAt=cast.to;
          lake.ring(cast.to.x,cast.to.y,84,"#aceddc",true);
          this.cast=null;
        }
      } else if (c) {
        const a=c.age+=Math.max(dt,raw*.42);
        const tug=step(.9,2.1,a)-step(2.55,3.4,a);
        const up=step(2.12,3.1,a)-step(5.42,6.18,a);
        c.phase=a<.9?"nibble":a<1.36?"bite":a<2.12?"fight":a<3?"hoist":a<5.42?"hold":"release";
        lift=up;
        bend=.14*(1+Math.sin(a*19))*(1-up)+tug*.85+.35*up;
        spin=tug*21;
        const x=lerp(f.x,Math.max(this.castingMin+14,900),up)+tug*20*Math.sin(a*18);
        const y=lerp(f.y,495,up)+Math.sin(a*13)*tug*9;
        c.swing=.13*Math.sin(a*3.8);
        this.bobX=x; this.bobY=y-94*up;
        if (a>=1.36 && !c.emerged) { c.emerged=true; lake.ring(f.x,f.y,110,c.color,true); }
        if (a>=5.42) {
          const p=clamp((a-5.42)/.86,0,1);
          c.unhooked=true;
          c.swimAng=-(1-p)*Math.PI*.5+Math.PI*p;
          this.place(c, x-44*p, y+84*p*p);
          c.alpha=1-step(.68,1,p);
          if (p>.66 && !c.landed) {
            c.landed=true;
            this.cat.sulkT=2.1;
            lake.ring(c.fx,f.y,116,"#a9faff",true);
          }
          if (p>=1) this.carriers.length=0;
        } else {
          this.place(c,x,y);
          if (a>=2.92) s.reveal(c);
        }
      }
      // 拉线和收线时用阻尼弹簧控制竿尖的回弹。分步计算使低帧率下也稳定。
      const n=Math.ceil(dt/.014);
      for(let i=0;i<n;i++) {
        this.vBend+=((bend-this.bend)*78-this.vBend*9)*dt/n;
        this.bend+=this.vBend*dt/n;
      }
      this.lift+=(lift-this.lift)*Math.min(1,dt*9);
      this.reelAngle+=spin*dt;
      this.tip={x:Math.max(878,this.castingMin+42)+this.lift*34-this.bend*22,
        y:463-this.lift*151+this.bend*50+2*Math.sin(t*.95)};
      this.updateCat(dt,t,c || (this.pet>.7?{phase:"hoist"}:this.pet?{phase:"nibble"}:null));
    },
    draw(g,s) {
      g.clearRect(0,0,s.W,s.H);
      const t=s.reduceMotion?0:s.t;
      const c=this.carriers[0], {x,y}=s.frame;
      g.save();
      g.translate(x,y); g.scale(this.k,this.k);
      if (!s.reduceMotion) { lights(g,t); lake.draw(g,t); }
      const bx=this.bobX, by=this.bobY;
      const col=c?.color || "#ffb153";
      g.strokeStyle=c?"#ebf8ffcd":"#d6eaff99";
      g.lineWidth=1.2;
      g.beginPath(); g.moveTo(this.tip.x,this.tip.y);
      g.quadraticCurveTo((this.tip.x+bx)/2,(this.tip.y+by)/2+21*(1-this.lift),bx,by-20);
      g.stroke();
      g.fillStyle="#af4229"; g.beginPath(); g.ellipse(bx,by-5,4,6,0,0,Math.PI*2); g.fill();
      g.fillStyle=col; g.fillRect(bx-1.5,by-24,3,15);
      U.glow(g,bx,by-15,21,col,.78,.12);
      if (c?.emerged) {
        if (!c.unhooked && c.fy-by>54) {
          g.strokeStyle="#def7ffbd"; g.beginPath(); g.moveTo(bx,by); g.lineTo(c.fx,c.fy-54); g.stroke();
        }
        this.drawFish(g,c,t,false);
      }
      this.drawCat(g,t,false,.92+.07*Math.cos(3.4*t));
      this.drawRod(g,this.tip,this.bend,false);
      g.restore();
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

      const blend = (cur, tgt, spd) => cur + (tgt - cur) * Math.min(1, dt * spd);
      cat.crouch = blend(cat.crouch, tCrouch, 7.5);
      cat.reach = blend(cat.reach, tReach, 8.2);
      cat.flop = blend(cat.flop, tFlop, 5.6);
      cat.yawn = blend(cat.yawn, tYawn, 9.5);
      cat.lick = blend(cat.lick, tLick, 8.0);
      cat.earAlert = blend(cat.earAlert, tEar, 8.5);

      const cp = this.propPos.cat;
      const dx = cp.x - targetX, dy = targetY - (cp.y - 36 * cp.sc);
      const ang = Math.atan2(dy, Math.max(40, dx));
      cat.lookX = blend(cat.lookX, clamp(dx / 240, -0.4, 1.0), 7);
      cat.lookY = blend(cat.lookY, clamp(ang, -0.68, 0.32), 7);

      const tailSpd = 1.5 + cat.crouch * 4.5 + cat.reach * 2.8 - cat.flop * 0.9;
      cat.tailPhase += dt * tailSpd;
      cat.wigglePhase += dt * (cat.crouch > 0.45 ? 16.5 : 3.0);

      cat.blinkTimer -= dt;
      if (cat.blinkTimer <= 0) cat.blinkTimer = 2.8 + Math.random() * 3.4;
      const bWin = cat.blinkTimer < 0.16 ? Math.sin((cat.blinkTimer / 0.16) * Math.PI) : 0;
      cat.blink = Math.max(bWin, cat.yawn * 0.92);
    },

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
      g.scale(-sc, sc);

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
    },

    drawFish(g, c, t, mobile) {
      const alpha = c.alpha ?? 1;
      if (alpha <= 0.02) return;
      const col = c.color;
      const fighting = c.phase === "fight";
      const swimming = c.swimAng != null;
      const len = mobile ? 124 : 152;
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

  function interact(e) {
    if (S.reduceMotion || S.scene!==scene || S.fadeDir || !scene.cat) return;
    const x=(e.clientX-S.frame.x)/scene.k, y=(e.clientY-S.frame.y)/scene.k;
    if (Math.hypot(x-1240,y-691)<82) {
      scene.pet=1.85;
      scene.cat.blinkTimer=.12;
      return;
    }
    if (y<510 || y>940 || (x>1072 && y>687)) return;
    if (scene.carriers.length || scene.cast) { lake.ring(x,y,82); return; }
    const to={x:clamp(x,scene.castingMin,1030),y:clamp(y,579,795)};
    scene.cast={from:{...scene.floatAt},to,age:0};
    lake.ring(x,y,54);
  }
})();
