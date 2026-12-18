/* 西部公路 · 迟来的晴天
 * 固定长焦机位。车身在世界坐标中行驶，按原画的消失点及车道宽度投影。
 * 背景、构图和画布生命周期由 stage 统一管理，不另起渲染循环。 */
(() => {
  "use strict";
  const {u: U} = LP;
  const TAU = Math.PI * 2;
  const W = 1672, H = 941, sun = [1179.5, 466.5];
  const VP = [1180, 575], F = 1180, EYE = 1.94, LANE = 1.8;
  const rng = U.rng(7431);
  const drops = Array.from({length:160}, () => [rng(), rng(), rng()]);
  const dust = Array.from({length:68}, () => [rng(), rng(), rng(), rng()]);
  const reflections = Array.from({length:120}, () => [rng(), rng(), rng()]);
  const paints = [
    // 阴面、主色、朝天表面、金边
    ["#341423","#9c201c","#e34727","#ffc590"],
    ["#1c2030","#394354","#728089","#ffd6af"],
    ["#3a2131","#bf5624","#e8994a","#ffe1a0"],
    ["#122332","#1a4651","#4b8891","#ffdfb3"]
  ];
  let cars, clock, nextCar, serial, stage;

  function poly(g, color, ...pts) {
    g.fillStyle = color;
    g.beginPath();
    pts.forEach(([x,y], i) => i ? g.lineTo(x,y) : g.moveTo(x,y));
    g.closePath(); g.fill();
  }
  function oval(g, color, x, y, a, b, tilt=0) {
    g.fillStyle=color;
    g.beginPath(); g.ellipse(x,y,a,b,tilt,0,TAU); g.fill();
  }
  function line(g, color, width, ...pts) {
    g.strokeStyle = color; g.lineWidth = width;
    g.beginPath();
    pts.forEach(([x,y], i) => i ? g.lineTo(x,y) : g.moveTo(x,y));
    g.stroke();
  }

  // 路面在远坡后逐渐被遮挡。相机稍偏心，车道中心和车宽与距离同尺度变化。
  function car(g, vehicle) {
    const {z, incoming, paint, flash} = vehicle;
    if (z < -4.7 || z > 190) return;
    const x0 = (incoming ? -LANE : LANE)-.22;
    function p(x,y,d=0) {
      const scale = F / Math.max(.3,z+d);
      return [VP[0]+(x0+(incoming ? -x : x))*scale, VP[1]+(EYE-y)*scale];
    }
    const [cx,cy]=p(0,0), k=F/Math.max(1,z);
    const [dark, mid, bright, edge]=paints[paint];
    const light=incoming ? "#ffdf98" : "#ff3821";
    const shine=incoming ? "#fffdea" : "#ffaf80";
    const beam=flash>0 ? 1.65 : 1;
    g.save();
    g.globalAlpha=U.clamp((190-z)/60,0,1);
    // 车底的接触阴影向近处逐渐散开。
    if (z>0 && k>=16) {
      for(let i=0;i<7;i++) {
        const width=.82+i*.056;
        poly(g,"#160f1a23",p(-width,.02,-.39-i*.24),p(width,.02,-.39-i*.24),
          p(width,.02,4.5),p(-width,.02,4.5));
      }
    }
    // 沿车道投射椭圆光斑，在相同的路面纹理上叠加零碎高光。
    if (z>0) {
      const length=Math.min(z*.7, incoming ? 13 : 6.4);
      for (const side of [-1,1]) {
        const x=side*.63;
        const top=p(x,.06), end=p(x,0,-length);
        g.save();
        g.globalCompositeOperation="lighter";
        g.translate(...top);
        g.transform(.41*k,0,end[0]-top[0],Math.max(2,end[1]-top[1]),0,0);
        U.glow(g,0,.25,1,light,incoming ? .44 : .25,.1);
        if (k>30) {
          const alpha=g.globalAlpha;
          for (const [u,v,r] of reflections) {
            const dx=(u-.5)*1.42;
            g.globalAlpha=alpha*.21*(1-v)*(1-Math.abs(dx));
            oval(g,light,dx,v,.045+r*.11,.005+r*.004);
          }
        }
        g.restore();
      }
    }
    if (k<16) {
      // 远处只保留车轮、车顶和车灯的可见轮廓。
      oval(g,"#201729ab",cx,cy,k*1.12,k*.21);
      poly(g,"#342235",p(-.91,.11),p(-.9,.84),p(-.55,1.29),p(.55,1.29),p(.91,.84),p(.91,.11));
      line(g,"#ef9e6f",.9,p(-.5,1.29),p(.51,1.29));
    } else {
      const near=incoming ? 1.38 : .76, far=incoming ? 3.38 : 2.83;
      const s1=near+.68, s2=far-.62;
      // 车体几何尺寸为米，轮廓分片按遮挡次序绘制。
      const surface=(color,h1,h2,z1,z2,w1,w2=w1) =>
        poly(g,color,p(-w1,h1,z1),p(w1,h1,z1),p(w2,h2,z2),p(-w2,h2,z2));
      const strip=(color,bottom,top,w,d=.02) => surface(color,bottom,top,d,d,w);
      const panel=(color,x1,x2,y1,y2,d=0) =>
        poly(g,color,p(x1,y1,d),p(x2,y1,d),p(x2,y2,d),p(x1,y2,d));
      surface("#090813bd",.03,.03,.03,3.96,.96);
      for (const d of [3.52,.71]) {
        for (const s of [-1,1]) {
          const x=s*.79;
          surface("#0d0c16",.2,.2,d-.3,d+.3,.89);
          poly(g,"#100f1b",p(x-.127,.015,d-.12),p(x+.127,.015,d-.12),
            p(x+.127,.56,d-.28),p(x-.127,.56,d-.28));
          if (x>0) continue;
          // 左侧可见轮毂，按透视投影圆周上的采样点。
          for (const [radius,color] of [[.333,"#100f19"],[.208,"#595050"],[.155,"#201c26"]]) {
            const pts=[];
            for (let j=0;j<18;j++) pts.push(p(-.921,.338+radius*Math.sin(j*TAU/18),d+radius*Math.cos(j*TAU/18)));
            poly(g,color,...pts);
          }
        }
      }
      const cap=p(0,1.34,s1)[1];
      const bodyPaint=U.vgrad(g,cap,cy,[[0,edge],[.14,bright],[.43,mid],[.85,dark],[1,"#171220"]]);
      // 左侧翼子板、腰线、后视镜
      poly(g,dark,p(-.83,.17,.105),p(-.93,.825,0),p(-.913,.86,4.31),p(-.89,.31,4.3),
        p(-.9,.27,3.92),p(-.92,.66,3.75),p(-.92,.73,3.31),p(-.92,.24,3.12),
        p(-.91,.18,1.13),p(-.92,.7,.89),p(-.92,.71,.55),p(-.91,.31,.32));
      surface(mid,.825,.86,0,4.31,.93,.913);
      poly(g,mid,p(-.93,.83,0),p(-.913,.86,4.31),p(-.93,.73,4.29),p(-.943,.68,0));
      line(g,edge,Math.min(2,.009*k),p(-.943,.68,.02),p(-.93,.73,4.25));
      line(g,"#827578",.013*k,p(-.9,.18,1.1),p(-.91,.22,3.2));
      for (const s of [-1,1]) {
        const d=incoming ? near+.12 : far-.1;
        poly(g,dark,p(s*.77,.87,d),p(s*1.04,.91,d),p(s*1.04,1.01,d),p(s*.82,1,d));
        line(g,edge,.011*k,p(s*.9,1,d),p(s*1.04,1.01,d));
      }
      // 车窗反射夕照，夹有地平线的暗色剪影。
      poly(g,dark,p(-.88,.81,near),p(-.68,1.35,s1),p(-.66,1.33,s2),p(-.84,.83,far));
      surface(bright,1.33,.83,s2,far,.66,.84);
      surface(bodyPaint,.83,1.35,near,s1,.88,.68);
      surface(bodyPaint,1.35,1.33,s1,s2,.68,.66);
      poly(g,"#181626",p(-.842,.88,near+.15),p(-.665,1.31,s1),p(-.65,1.31,s2),p(-.836,.88,far-.12));
      const glass=U.vgrad(g,cap,p(0,.82,near)[1],
        [[0,"#ffbb7e"],[.11,"#a56760"],[.32,"#543346"],[.63,"#282334"],[1,"#16131e"]]);
      surface(glass,.9,1.302,near+.09,s1-.059,.782,.624);
      surface("#1c1824",.896,.945,near+.088,near+.15,.76,.73);
      line(g,edge,Math.max(.6,.012*k),p(-.68,1.35,s1),p(-.55,1.374,s1),p(.5,1.374,s1),p(.68,1.35,s1));
      for (const x of [-.39,.39]) oval(g,"#17121ec2",...p(x,.95,near+.17),.128*k,.079*k);
      surface(bright,.842,.85,0,near,.91,.88);
      surface(mid,.835,.845,.02,near,.79,.77);
      for (const s of [-1,1]) {
        const l=.034*s, r=.177*s;
        poly(g,dark,p(l,.85,0),p(r,.85,0),p(r,.86,near),p(l,.86,near));
      }
      line(g,edge,.011*k,p(-.91,.847,.01),p(.91,.847,.01));
      // 收口的船尾、镀铬保险杠、灯罩和无字牌照
      surface(bodyPaint,.16,.83,.105,0,.834,.93);
      strip("#15111d",.42,.74,.899);
      strip("#150f19",.196,.311,.844);
      strip("#655156",.302,.39,.899);
      strip("#e7a982",.375,.398,.899);
      if (!incoming) {
        panel("#15121d",-.233,.233,.33,.539);
        panel("#b89b80",-.161,.161,.355,.471);
        panel("#41323c",-.123,.123,.382,.428);
      }
      for (const s of [-1,1]) {
        const x=s*.633;
        if (incoming) {
          for (const off of [-.095,.095]) {
            oval(g,"#9d7569",...p(x+off,.6),.097*k,.099*k);
            oval(g,shine,...p(x+off,.6),.079*k,.082*k);
          }
        } else {
          panel("#9b1c1c",x-.204,x+.204,.488,.669);
          for (const off of [-.134,0,.134]) {
            panel("#ff4228",x+off-.053,x+off+.053,.508,.647);
            panel(shine,x+off-.053,x+off+.053,.59,.611);
          }
          oval(g,"#0b0b13",...p(x,.229),.068*k,.038*k);
        }
      }
    }
    g.globalCompositeOperation="lighter";
    for (const s of [-1,1]) {
      const [x,y]=p(s*.63,.591);
      const size=Math.min(108, (incoming ? .68 : .44)*k+2);
      U.glow(g,x,y,size,light,beam*(incoming ? .57 : .34));
      U.glow(g,x,y,.29*size,light,beam*.65,.16);
      if (k<20) oval(g,shine,x,y,k*.135,k*.062);
    }
    g.restore();
  }

  function weather(g,t) {
    // 暴雨正在远处山后落下，日光从云层的缺口照到右侧路面。
    g.save();
    g.globalCompositeOperation="lighter";
    U.glow(g,...sun,112,"#ffac58",.105+.025*Math.sin(t*.52));
    for (const [a,b,c] of drops) {
      const h=(b+t*(.21+c*.1))%1;
      const x=470+a*215+h*31+6*Math.sin(t*.24+a);
      const y=331+h*(104+a*47);
      line(g,"rgba(200,174,191,"+(.041*Math.sin(h*Math.PI)*Math.sin(a*Math.PI))+")",
        .75+c*1.3,[x,y],[x+5,y+18+c*17]);
    }
    for (const [a,b,c] of reflections) {
      const flicker=Math.sin(t*(.6+c)+a*45)*.5+.5;
      if (flicker<.68) continue;
      const x=1179+(.11+.27*a)*b*365, y=578+327*b;
      oval(g,"rgba(255,177,96,"+((flicker-.68)*.36)+")",x,y,1.2+7*c,.4+b,-.05);
    }
    for (const [a,b,c,d] of dust) {
      const u=(a+t*(.012+.023*c))%1;
      const alpha=.28*Math.sin(u*Math.PI)*Math.max(0,Math.sin(d*12+t*.81));
      if (alpha<.035) continue;
      const x=897+u*793, y=582+141*b+22*Math.sin(d*12+t*.36);
      U.glow(g,x,y,1.8+3*c,"#ffb15c",alpha,.18);
    }
    g.restore();
    // 鹰群借暖气流盘旋。内外翼分别转动，坡度决定投影翼展。
    for (let i=0;i<3;i++) {
      const a=t*.077+i*.37, bank=.24*Math.sin(a*1.5);
      const x=1122+147*Math.sin(a)+i*29, y=328+53*Math.cos(a*.84)+i*12;
      const span=(i===0?14:8)*(1-.32*Math.abs(Math.sin(a)));
      g.save(); g.translate(x,y); g.rotate(bank);
      for (const s of [-1,1]) {
        const beat=.14*Math.sin(4.5*t+i)*Math.max(0,Math.sin(.52*t+i))**6;
        const dy=span*(.22+beat);
        poly(g,"#3c2029",[-1,1],[s*span*.52,-dy],[s*span,-dy+.56],[s*span*.58,-dy+1.7],[s,.94]);
      }
      g.restore();
    }
  }

  // 载体是飞越峡谷的双翼机，尾迹沿实时航线采样。点飞机会提前揭晓，稍后再点可打开点子。
  function route(c,s,age) {
    const mobile=s.W<=760, w=Math.min(s.W,s.safe.r);
    const height=mobile?Math.min(s.frame.h,s.H*.52):s.H;
    const x=w*(.963-.078*age), y=height*((mobile ? .54 : .39)-.032*age-.056*Math.sin(age*.88));
    return [x,y];
  }
  function airplane(g,s,c) {
    const size=U.clamp(s.W/1370,.7,1.24);
    const tint=c.color||"#ffc66b";
    g.save();
    g.globalAlpha*=U.clamp(Math.min(c.age*3,(6.5-c.age)*1.6),0,1);
    const trail=g.createLinearGradient(c.x,c.y,c.x+s.W*.19,c.y);
    trail.addColorStop(0,"#fff5df84");
    trail.addColorStop(.52,"#f8ddbc38");
    trail.addColorStop(1,"#e3e3cc00");
    for (const bend of [-1,0,1]) {
      const pts=[];
      for (let i=0;i<=34;i++) {
        const u=i/34, t=c.age-2.3*u;
        if (t<0) break;
        const [x,y]=route(c,s,t);
        pts.push([x+size*14,y+u*4*(bend+Math.sin(18*u+c.age+bend))]);
      }
      line(g,trail,(bend ? 1.4 : 2.2)*size,...pts);
    }
    g.translate(c.x,c.y);
    const ahead=route(c,s,c.age+.01);
    g.rotate(Math.atan2(c.y-ahead[1],c.x-ahead[0])-.02);
    g.scale(size,size);
    const ink="#3b1925";
    line(g,ink,1.3,[-10,2],[-7,9],[-2,2]);
    oval(g,ink,-7,9,2.1,2.1);
    poly(g,ink,[8,1],[16,-6],[18,-6],[19,1]);
    oval(g,ink,0,-3,5,4);
    poly(g,ink,[-16,-4],[4,-3],[20,.3],[19,2],[-10,4],[-16,2]);
    line(g,tint,1.1,[-16,-3],[2,-2],[16,.6]);
    poly(g,ink,[-16,-10],[9,-8],[8,-6],[-14,-7]);
    poly(g,ink,[-12,1],[11,5],[8,6],[-12,4]);
    line(g,ink,.95,[-11,-8],[-9,2],[2,-7],[4,4]);
    oval(g,"#eed9bb76",-18,-.5,1.3,9);
    poly(g,ink,[-19,-1],[-15,-3],[-15,1]);
    g.globalCompositeOperation="lighter";
    U.glow(g,15,.3,11,tint,.88,.17);
    U.glow(g,-11,-9,6,"#ffe692",.7,.09);
    g.restore();
  }

  function sendCar(event) {
    const {frame:f,reduceMotion}=stage;
    if(reduceMotion || !f || event.button!==0) return;
    const x=(event.clientX-f.x)*W/f.w, y=(event.clientY-f.y)*H/f.h;
    if(y<502 || y>H || Math.abs(x-VP[0])>Math.max(45,(y-VP[1])*2.24)) return;
    if (cars.some(v=>!v.incoming && v.z<9)) return;
    cars.push({incoming:false, z:-4.6, paint:serial++%4, flash:2.5});
    nextCar=clock+26;
  }
  LP.scene({
    id:"road", name:"西部公路", tagline:"雨过山谷，一路向西",
    art:{src:"img/scenes/road.webp",ratio:W/H,focus:sun[0]/W,mobileX:.70,mobileH:.527,mobileY:0,
      hint:"点击公路，送一辆车驶向日落"},
    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="m3 21 6-13h6l6 13M12 10v2m0 3v2m0 2v2M2 8h20M15 8a3 3 0 1 0-6 0"/></svg>',
    init(s,resize) {
      if(resize && stage) return;
      stage=s; clock=0; nextCar=24; serial=1;
      cars=[{z:18,paint:0},{z:99,incoming:true,paint:1}];
      s.cv.addEventListener("pointerdown",sendCar);
    },
    dispose(s) {
      s.cv.removeEventListener("pointerdown",sendCar);
      s.cv.style.cursor=""; this.carriers.length=0; cars=null; stage=null;
    },
    spawn(idea) {
      const c={idea,alive:true,age:0,r:30};
      [c.x,c.y]=route(c,stage,0);
      this.carriers.push(c);
      return c;
    },
    update(dt,t,s,raw) {
      if(!s.reduceMotion) {
        clock+=dt;
        for(const vehicle of cars) {
          const speed=6.2+11*Math.max(0,1-vehicle.z/30);
          vehicle.z+=dt*speed*(vehicle.incoming ? -1 : 1);
          if(vehicle.flash) vehicle.flash=Math.max(0,vehicle.flash-dt);
        }
        cars=cars.filter(v=>v.z>=-4.7 && v.z<=190);
        if(!cars.some(v=>v.incoming)) cars.push({incoming:true,z:190,paint:1});
        if(clock>=nextCar) {
          cars.push({z:-4.6,paint:serial++%4});
          nextCar=clock+24+rng()*10;
        }
      }
      for(const c of this.carriers) {
        c.age+=raw;
        [c.x,c.y]=route(c,s,s.reduceMotion?3:c.age);
        if(!c.revealed && (c.age>=2.9 || s.reduceMotion)) s.reveal(c);
        if(c.age>=6.5 || s.reduceMotion) c.alive=false;
      }
      if(this.carriers.length) this.carriers=this.carriers.filter(c=>c.alive);
    },
    draw(g,s) {
      const f=s.frame;
      g.clearRect(0,0,s.W,s.H);
      if(!f) return;
      g.save();
      g.translate(f.x,f.y); g.scale(f.w/W,f.h/H);
      g.beginPath(); g.rect(0,0,W,H); g.clip();
      weather(g,clock);
      for(const vehicle of cars) car(g,vehicle);
      g.restore();
      for(const c of this.carriers) airplane(g,s,c);
    }
  });
})();
