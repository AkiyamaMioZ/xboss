/* 智慧森林 · 鹿鸣溪谷
 * 原画坐标 1672 × 941。画布只绘制独立的光、雾、水纹和生物，不拉伸底图。
 * 紫蓝蝶是可点的灵感，暖白的小粉蝶和林间萤火只用来营造景深。
 */
(() => {
  "use strict";
  const {stage:S, u:U} = LP;
  const {sin, cos, PI, abs, min, max} = Math;
  const W = 1672, H = 941, TAU = 2*PI;
  const rng = U.rng(20261218);
  const range = (lo, hi) => lo + rng() * (hi - lo);
  const span = (n, fn) => Array.from({length:n}, (_,i) => fn(i));
  const pulse = x => .5 + .5 * cos(x);
  const ripple = [], visits = [];
  const stream = new Path2D(
    "M670 590L822 586L799 631L884 638L897 651L962 636L1058 648L1218 657L1270 674L1323 675L1348 699L1487 717L1572 749L1609 791" +
    "L1345 861L1373 941H928L890 881L752 893L767 849L736 825L642 813L583 823L492 778L457 736L270 718L298 647L432 625L509 603L641 601Z"
  );
  const stones = new Path2D("M543 777Q582 737 653 770Q629 795 543 777Z");
  const sparks = span(175, i => {
    // 三段亮水带：远处浅滩、日光反射、右岸碎光。
    const a = i%6, p = rng(), z = p*p;
    const x = a === 0 ? range(525,785) : a === 1 ? range(1085,1324) : 937 + (rng()+rng()-1)*(188-62*z);
    const y = a === 0 ? 631+55*p : a === 1 ? 695+168*z : 657+283*z;
    return {x,y,phase:rng()*TAU, dx:range(1,8), scale:range(.5,1.8), speed:range(1.4,3.4)};
  });
  const pollen = span(95, () => ({
    x:range(621,1270), y:range(0,557), depth:rng(), phase:rng()*TAU, drift:range(2,11)
  }));
  const lights = span(48, i => ({
    x:i%4 ? range(496,1062) : range(1335,1580), y:range(370,669),
    depth:rng(), phase:rng()*TAU, speed:range(.34,1.2)
  }));
  const shafts = [
    // 入射点，横向跨度，纵向跨度，半宽，亮度
    [1153,51,-467,391,18,.108], [1140,80,-428,416,46,.064],
    [1127,89,-300,413,18,.074], [1136,110,-266,422,62,.058],
    [1210,14,-268,308,16,.063], [1086,45,-391,330,8,.087]
  ];
  let ray, blue, ivory, hit;
  let clock=0, greeting=-20;

  // 离屏绘制无硬边的光束，各束分别模拟枝叶遮光造成的强度和角度变化。
  function lightMap() {
    const [bitmap, g] = U.layer(64,256,1);
    const stripe = g.createLinearGradient(0,0,64,0);
    [[0,0],[.22,.16],[.38,.68],[.48,1],[.64,.58],[.8,.19],[1,0]].forEach(
      ([p, a]) => stripe.addColorStop(p, "rgba(255,213,143,"+a+")")
    );
    g.fillStyle = stripe;
    g.fillRect(0,0,64,256);
    g.globalCompositeOperation = "destination-in";
    g.fillStyle = U.vgrad(g,0,256,[[0,"#fff0"],[.24,"#fff"],[.52,"#fffd"],[.8,"#fff4"],[1,"#fff0"]]);
    g.fillRect(0,0,64,256);
    return bitmap;
  }

  function sunlight(g, t) {
    shafts.forEach(([x,y,dx,dy,r,a],i) => {
      g.save();
      g.translate(x,y);
      g.rotate(Math.atan2(-dx,dy) + .012*sin(.16*t+i));
      g.globalAlpha = a*(.3 + .7*pulse(.67*t+2.4*i) + .24*sin(1.2*t + i));
      g.drawImage(ray,-r,0,2*r,Math.hypot(dx,dy));
      g.restore();
    });
    U.glow(g,1157,81,192,"#ffd79e",.068+.055*sin(t*.71));
    g.fillStyle = "#fff4cb";
    for (const p of pollen) {
      const y = (p.y + p.drift*t) % 568;
      const x = p.x + 26*sin(p.phase + t*.23) - .27*y;
      const distance = abs(x+.96*y-1210);
      const a = max(0,1-distance/269) * (.2+.8*pulse(p.phase+t*.88));
      if (a < .09 || y<46) continue;
      g.globalAlpha = a;
      const r = .34 + p.depth*1.24;
      if (p.depth>.71) U.glow(g,x,y,r*3.5,"#ffce80",.28);
      g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
    }
    g.globalAlpha=1;
    // 林下的萤火在空间中缓慢上升，靠近叶片时隐去。
    for (const p of lights) {
      const k = t*p.speed+p.phase;
      const x = p.x+sin(k*.81)*25+cos(k*.28)*19;
      const y = p.y+19*cos(k*.96)+7*sin(.63*t);
      const a = (.34+.65*p.depth)*pulse(k*1.65)**2;
      if (a<.05) continue;
      const r = .84+1.7*p.depth;
      U.glow(g,x,y,8*r,"#e1ff91",a*.62);
      U.glow(g,x,y,2*r,"#fff2a0",a,.34);
    }
    // 寒晨的短促吐息，从鼻端沿风向散去。
    for (let j=0;j<5;j++) {
      const v = ((t + 7.7 - .082*j) % 5.9) / 2.45;
      if (v>1) continue;
      U.glow(g,1058-v*(57+3*j),317+v*(16+3*j)-v*v*52,5+v*(25+1.6*j),"#ffecca",
             .096*sin(PI*Math.sqrt(v)));
    }
  }

  // 只在鹿身和鹿角范围响应。鹿角上的晨露沿原画的分枝依次亮起。
  const stag = new Path2D("M1053 307L1085 301L1083 258L1148 230L1254 228L1245 288L1151 319L1137 337L1159 371L1298 385L1325 399L1333 443L1313 466L1335 522L1326 583H1248L1252 557L1271 504L1247 471L1185 479L1181 582H1128L1137 472L1102 445L1079 381L1087 341L1050 332Z");
  // 使用放大 5 倍的局部坐标勾勒鹿角和眼睑，便于控制毫米级的高光。
  const branches = [
    "M448 490 Q505 500 516 470 C665 440 741 500 938 343 Q1016 253 998 170",
    "M460 479 C510 465 497 403 567 337 Q635 320 681 206",
    "M493 485 Q464 377 504 340 M427 485 C420 423 361 425 423 312",
    "M411 485 C426 446 309 404 380 312 M546 355 Q555 237 614 185",
    "M543 349 Q612 327 666 332 Q695 324 738 276 M570 465 Q603 468 667 331",
    "M695 448 Q732 426 753 363 M787 424 Q824 397 851 300",
    "M873 394 Q938 350 906 173 M954 327 Q1049 379 1080 249"
  ].map(d=>new Path2D(d));
  const dew = [[504,340],[423,312],[380,312],[614,185],[681,206],[738,276],[753,363],[851,300],[906,173],[998,170],[1080,249]];
  function stagLight(g,t) {
    const age=t-greeting;
    const blink=(t+3.2)%7.1, response=age-.29;
    const lid = max(0,1-abs(blink-.14)/.14,1-abs(response)/.15);
    if (age>4.5 && !lid) return;
    g.save();
    g.translate(1025,205);g.scale(.2,.2);
    if (lid) {
      const y=520+56*U.smooth(lid);
      const coat=g.createLinearGradient(350,530,410,563);
      coat.addColorStop(0,"#efcf9e");coat.addColorStop(1,"#b58c60");
      g.beginPath();g.moveTo(347,565);g.quadraticCurveTo(382,505,421,568);
      g.quadraticCurveTo(382,y,347,565);g.fillStyle=coat;g.fill();
      g.beginPath();g.moveTo(350,564);g.quadraticCurveTo(382,y,417,566);
      g.lineWidth=5;g.strokeStyle="#54341e";g.stroke();
    }
    if (age<4.5) {
      g.globalCompositeOperation="lighter";g.lineCap="round";
      const wave=U.clamp(age/3.7,0,1);
      const halo=sin(PI*Math.sqrt(wave));
      g.globalAlpha=halo;
      for (const path of branches) {
        g.lineWidth=17;g.strokeStyle="#ffb9582b";g.stroke(path);
        g.lineWidth=5;g.strokeStyle="#ffe5a5ac";g.stroke(path);
      }
      g.globalAlpha=1;
      dew.forEach(([x,y],i)=>{
        const p=(age-i*.114)/2.86;
        if(p<=0 || p>=1) return;
        const light=min(1,p*11,(1-p)*1.65);
        U.glow(g,x,y,66,"#ffd88a",light*.56,.12);
        for(let k=0;k<3;k++){
          const a=(i*2.57+k)*1.44;
          const u=x+p*(130*cos(a)-80)+9*sin(p*21);
          const v=y+p*(80*sin(a)-234)+74*p*p;
          U.glow(g,u,v,19,"#ffd38c",light*.87,.21);
        }
      });
    }
    g.restore();
  }

  function waves(g, x, y, age, size) {
    const ratio = .09 + (y-597)*.00039;
    g.lineWidth = 1.23;
    for (let n=0; n<4; n++) {
      const p=(age-.223*n)/2.45;
      if (p<=0 || p>=1) continue;
      const r = 1 + size*Math.sqrt(p);
      const fade = (1-p)**2 * (1-.09*n);
      for (let j=0;j<6;j++) {
        const a = j*PI/3+.2*sin(age+n*j);
        g.strokeStyle = j%2 ? "#fce3ac" : "#c8e5d6";
        g.globalAlpha = fade*(j%2 ? .66 : .41);
        g.beginPath(); g.ellipse(x,y,r,r*ratio,0,a,a+PI*.27); g.stroke();
      }
    }
    g.globalAlpha=1;
  }

  function water(g,t) {
    g.save();
    g.clip(stream);
    g.fillStyle="#ffdda2";
    for (const p of sparks) {
      const k=t*p.speed+p.phase;
      const a=.64*max(0,sin(k))**5;
      if (a<.018) continue;
      const x=p.x+p.dx*sin(k*.61), y=p.y+1.4*cos(k*.84);
      const w=(1+(y-620)*.019)*p.scale;
      g.globalAlpha=a;
      g.beginPath();g.ellipse(x,y,w,.36+.48*p.scale,0,0,TAU);g.fill();
      if (p.scale>1.47 && a>.33) U.glow(g,x,y,10,"#ffb963",.53);
    }
    g.globalAlpha=1;
    waves(g,686,677,(t+1.08)%9,58);
    waves(g,1031,818,(t+3.5)%13.4,91);
    waves(g,1191,723,(t+5.3)%11.85,60);
    for (const r of ripple) waves(g,r.x,r.y,clock-r.at,r.size);
    g.restore();
  }

  // 一枚叶片从斜枝落下。在接触水面的瞬间转平，顺流漂移，涟漪留在落点。
  const blade = new Path2D("M-9 0Q-3 -9 11 -2Q4 7 -9 0");
  function driftingLeaf(g,t) {
    const age=(t+4.3)%23;
    if (age>18) return;
    const p=min(age/12,1), afloat=max(age-12,0);
    const x=936-p*132+sin(p*TAU*3)*38+afloat*7;
    const y=167+p*512+sin(p*TAU*3)*9+afloat*1.9;
    if (afloat>0) waves(g,804,679,afloat,51);
    g.save();
    g.globalAlpha=min(1,age*1.3,(18-age)*.52);
    g.translate(x,y);
    g.rotate(.11+.94*sin(p*TAU*3)+afloat*.054);
    g.scale(.6+p*.36,afloat ? .26 : .23+.74*sin(PI*11*p));
    g.fillStyle="#de9a32"; g.fill(blade);
    g.lineWidth=.9;g.strokeStyle="#ffdd86";
    g.beginPath();g.moveTo(-12,1);g.quadraticCurveTo(2,-2,10,-2);g.stroke();
    g.restore();
  }

  // 蝴蝶上、下翅分别描边，复眼斑及脉络共用纹理。翼根在图中 (5, 84)。
  function wing(azure) {
    const [sprite, g] = U.layer(116,166,2);
    g.translate(5,84);
    const top = new Path2D("M0 -4C17 -38 46 -67 93 -73 Q104 -74 102 -62Q97 -55 99 -48Q91 -40 95 -33Q88 -28 91 -21Q85 -17 87 -10Q79 -9 80 0C64 14 32 15 0 3Z");
    const bottom = new Path2D("M0 1C23 -11 72 -10 78 8Q83 21 73 23Q74 37 63 38Q64 48 56 49Q46 53 41 59Q35 63 27 57C17 58 4 44 0 1Z");
    const paint = g.createRadialGradient(3,-2,4,3,-2,117);
    const colors = azure ? ["#123b52","#7bf7e2","#47c8eb","#3970be","#103452"] :
                           ["#885926","#ffd27c","#fffad7","#ffda90","#a4681e"];
    colors.forEach((c,i) => paint.addColorStop([0,.21,.57,.85,1][i],c));
    g.strokeStyle = azure ? "#082e43" : "#71451c";
    g.lineWidth=6;
    for (const contour of [bottom,top]) {
      g.fillStyle=paint; g.fill(contour);g.stroke(contour);
    }
    g.strokeStyle=azure?"#07445eab":"#9c640648";
    g.lineWidth=1.7;
    g.stroke(new Path2D("M3 -2 Q31 -34 56 -35L59 -26L49 -17L4 -1M6 1Q42 4 46 17Q39 31 8 6"));
    for(const [x,y] of [[98,-65],[94,-37],[86,-18],[78,0],[58,8],[70,25],[54,46],[33,57]]) {
      g.beginPath();g.moveTo(0,0);g.quadraticCurveTo(x*.49,y*.8-7,x,y);g.stroke();
    }
    if (azure) {
      // 与主脉呈小夹角的鳞粉纹理，随蝶翅起伏出现明暗变化。
      const dust=U.rng(27);
      g.save();g.clip(top);g.lineWidth=.85;g.strokeStyle="#e1fff782";
      g.beginPath();
      for (let j=0;j<330;j++) {
        const x=dust()*93,y=dust()*78-72;
        g.moveTo(x,y);g.lineTo(x+1.7,y-.68);
      }
      g.stroke();g.restore();
      for (const [x,y] of [[56,31],[34,43]]) {
        for(const [r,c] of [[6,"#123f5b"],[4,"#f4c873"],[2.5,"#102933"]]){
          g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
        }
      }
    }
    g.fillStyle="#fffacc";
    for (const [x,y,r] of [[91,-60,3.9],[92,-50,2.8],[88,-40,2.3],[84,-31,2.3],[67,17,3.3],[61,29,2.7],[49,39,2.9],[37,48,2.5]]) {
      g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
    }
    return sprite;
  }

  // 翅绕胸节纵轴拍动，转弯时身体侧倾，两片翅面分别按视角投影。
  function butterfly(g, x, y, size, t, roll, bright, rest=0) {
    const beat = t * (bright ? 21.3 : 27.5) + sin(t*1.7)*1.9;
    const raise = .47+.86*sin(beat)*(1-.82*rest);
    const view = .56+.13*cos(.89*t);
    const bank = .32*sin(1.9*t)+roll*.32;
    g.save();
    g.translate(x,y);g.rotate(roll);
    g.scale(size/204,size/204);
    for (const side of [-1,1]) {
      g.save();
      const a = raise + bank*side;
      g.transform(side*cos(a), -sin(a)*sin(view), 0, cos(view), side*2, 0);
      g.globalAlpha*=.92+.08*side*sin(a);
      g.drawImage(bright ? blue : ivory,-5,-84,116,166);
      g.restore();
    }
    g.strokeStyle="#291e1b";g.lineWidth=4.1;g.lineCap="round";
    g.beginPath();g.moveTo(0,-19);g.lineTo(0,38);g.stroke();
    g.fillStyle=bright ? "#0d3745" : "#7b552a";
    g.beginPath();g.ellipse(0,-3,5.1,20,0,0,TAU);g.fill();
    g.lineWidth=1.6;g.beginPath();
    g.moveTo(0,-16);g.quadraticCurveTo(1,-35,-16,-43);
    g.moveTo(0,-16);g.quadraticCurveTo(-1,-35,16,-43);
    g.stroke();g.restore();
  }

  function visitors(g,t) {
    for (let i=0;i<3;i++) {
      const time = t+i*13;
      const x = [902,996,1354][i] + 37*sin(time*.46)+14*cos(time*1.25);
      const y = [510,561,487][i] + 13*cos(time*.75)+5*sin(time*4.07);
      const angle=.63*cos(time*.69)+.16*sin(time*.25);
      g.globalAlpha=.76;
      butterfly(g,x,y,[19,12,22][i],time,angle,false);
    }
    for (const v of visits) {
      const a = clock-v.at;
      for (let i=0; i<3; i++) {
        const p=(a-.12*i)/3.8;
        if(p<=0 || p>1) continue;
        const x=v.x+p*(v.dir*90+(i-1)*121)+sin(4*PI*p+i)*23*min(1,8*p);
        const y=v.y-141*p+23*sin(3*PI*p+i)*min(1,5*p);
        g.globalAlpha=min(1,p*12,4-4*p);
        butterfly(g,x,y,(30-i*5)*v.scale,t+i*.7,.43*sin(t+i)+(i-1)*.42,false);
      }
    }
    g.globalAlpha=1;
  }

  function touch(event) {
    if (S.reduceMotion || !event.isPrimary || event.button!==0) return;
    if (scene.carriers.some(c=>c.alive && Math.hypot(c.x-event.clientX,c.y-event.clientY)<c.r)) return;
    const f=S.frame;
    const x=(event.clientX-f.x)*W/f.w, y=(event.clientY-f.y)*H/f.h;
    if (x<0 || x>W || y<0 || y>H) return;
    if (hit.isPointInPath(stag,x,y)) {
      greeting=clock;
    } else if (hit.isPointInPath(stream,x,y) && !hit.isPointInPath(stones,x,y)) {
      ripple.push({x,y,at:clock,size:105});
      if (ripple.length>6) ripple.shift();
    } else {
      visits.push({x,y,at:clock,dir:x>1320?-1:1,scale:U.clamp(W/f.w,1,1.7)});
      if(visits.length>4) visits.shift();
    }
  }

  function approach(event) {
    for(const c of scene.carriers) {
      c.hover=event.type!=="pointerleave" && Math.hypot(c.x-event.clientX,c.y-event.clientY)<c.r;
    }
  }

  function place(c, s) {
    const f=s.frame, p=s.reduceMotion ? 1 : U.smooth(min(1,c.age/3.8));
    const flutter = s.reduceMotion ? 0 : sin(c.age*3.7);
    const phone=s.W<=760 && s.W<s.H;
    if (phone) {
      // 短屏为营业金额让位。长屏在问候和数字之间留出一段飞行路线。
      const short=s.H<=740;
      c.x=s.W*(short ? .87 : .445+.05*p+.047*sin(p*TAU))+4*flutter;
      c.y=s.H*(short ? .258-.085*p : .335-.069*p)+3*flutter;
      c.r=29;
      return;
    }
    const tablet=s.W/s.H<1.09;
    const x=(tablet ? 1398 : 932)+36*p+sin(p*TAU)*48+12*flutter;
    const y=555-262*p+19*sin(p*PI*4.5)+7*flutter;
    const right=min(s.safe.r-58,s.W-55);
    const left=min(right,s.W*.515);
    c.x=U.clamp(f.x+x*f.w/W,left,right);
    c.y=U.clamp(f.y+y*f.h/H,86,s.H-92);
    c.r=U.clamp(f.w/W*41,31,50);
  }

  const scene = LP.scene({
    id:"forest", name:"智慧森林", tagline:"溪流映晨光，白鹿听风来",
    art:{src:"img/scenes/forest.webp",focus:.714,ratio:W/H,mobileX:.742,mobileY:0,
      get mobileH() { return S.H<=690 ? .435 : S.H<765 ? .491 : .562; },
      hint:"点白鹿，鹿角亮起。轻触林间惊起粉蝶，点溪水泛起涟漪。"},
    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M5 18C1 8 13 7 20 3c1 11-3 18-13 15M3 21 15 9m-5 5v-4m1 3h5"/></svg>',
    init(s,resize) {
      if (!resize) { clock=0;greeting=-20; }
      for (const c of this.carriers) {
        c.hover=false;
        c.trail.length=0;
        place(c,s);
      }
      if (s.reduceMotion) return;
      ray ||= lightMap();
      blue ||= wing(true);
      ivory ||= wing(false);
      hit ||= U.layer(1,1,1)[1];
      s.cv.addEventListener("pointerdown",touch);
      s.cv.addEventListener("pointermove",approach);
      s.cv.addEventListener("pointerleave",approach);
    },
    dispose(s) {
      s.cv.removeEventListener("pointerdown",touch);
      s.cv.removeEventListener("pointermove",approach);
      s.cv.removeEventListener("pointerleave",approach);
      ray=blue=ivory=hit=null;
      visits.length=ripple.length=this.carriers.length=0;
    },
    spawn(idea,s=S) {
      const c={idea,age:0,alive:true,revealed:false,hover:false,rest:0,trail:[]};
      place(c,s); this.carriers.push(c);
      return c;
    },
    update(dt,t,s,raw) {
      clock+=dt;
      while (ripple.length && clock-ripple[0].at>3.2) ripple.shift();
      while (visits.length && clock-visits[0].at>4.1) visits.shift();
      for(const c of this.carriers) {
        c.age+=raw;
        c.rest+=((c.hover?1:0)-c.rest)*min(1,raw*8);
        if (!c.hover) place(c,s);
        if (c.trail.length>=15) c.trail.shift();
        c.trail.push({x:c.x,y:c.y});
        if (!c.revealed && (s.reduceMotion || c.age>=3.8)) s.reveal(c);
        c.alive=!s.reduceMotion && c.age<9.1;
      }
      if (this.carriers.length) this.carriers=this.carriers.filter(c=>c.alive);
    },
    draw(g,s) {
      g.clearRect(0,0,s.W,s.H);
      if(s.reduceMotion || !s.frame) return;
      const f=s.frame;
      g.save();
      g.translate(f.x,f.y);g.scale(f.w/W,f.h/H);
      g.globalCompositeOperation="lighter";
      sunlight(g,clock);
      water(g,clock);
      g.globalCompositeOperation="source-over";
      stagLight(g,clock);
      driftingLeaf(g,clock);
      visitors(g,clock);
      g.restore();
      if(document.body.classList.contains("zen")) return;
      for (const c of this.carriers) {
        g.save();
        g.globalAlpha=min(1,c.age*3,(9.1-c.age)*1.55);
        g.globalCompositeOperation="lighter";
        U.glow(g,c.x,c.y,c.r*1.7,"#a4fff1",.25+.082*cos(clock*4)+c.rest*.31);
        c.trail.forEach((point,j)=>{
          const x=point.x+sin(6*j+clock*1.5)*11;
          const y=point.y+3*(15-j);
          U.glow(g,x,y,1+j*.27,"#d2fffb",.1+j*.054,.21);
        });
        g.globalCompositeOperation="source-over";
        butterfly(g,c.x,c.y,c.r*(1.5+c.rest*.17),clock,.23+.35*sin(clock*2),true,c.rest);
        g.restore();
      }
    }
  });
})();
