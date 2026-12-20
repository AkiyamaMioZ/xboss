/* 西部公路 · 敞篷车、硬派越野与复古 GT
 * 公路由有高度、曲率的短路段组成。车辆沿弯道行进，驾驶者可以变道、
 * 转头或停下。地面、两侧物件、动物和广告牌都按它们在道路上的位置投影。 */
(function () {
  "use strict";
  const LP = window.LP, U = LP.u;

  // 夕阳下的金属漆。各档从受光面、主色、半影到遮蔽处，车身与后视镜共用。
  const finishes = {
    cherry: { name:"樱桃红", high:"#d41b20", base:"#9d0e14", mid:"#5c070b", low:"#2c0306", deep:"#160306" },
    amber:  { name:"琥珀橙", high:"#ffbd54", base:"#dd6418", mid:"#9f3510", low:"#5b210a", deep:"#2b0c08" },
    jade:   { name:"松石绿", high:"#54bda6", base:"#22786b", mid:"#114338", low:"#092821", deep:"#071315" },
    cobalt: { name:"钴蓝",   high:"#5599e8", base:"#214f9c", mid:"#122e60", low:"#0d1b3a", deep:"#080e1c" },
    ivory:  { name:"象牙白", high:"#fff4cc", base:"#dec69d", mid:"#a78b69", low:"#584454", deep:"#241e28" },
    slate:  { name:"石墨灰", high:"#87939e", base:"#454e5e", mid:"#262e40", low:"#161822", deep:"#0a0b0f" },
  };

  // ---------------------------------------------------------------- 基础常量与调色板
  // 两张独立的表盘、三辐方向盘仅在首次进入时烘焙。仪表和方向盘的轴心单独运动。
  const circle = (g,x,y,r,color,line=0) => {
    g.beginPath(); g.arc(x,y,r,0,Math.PI*2);
    if (line) { g.lineWidth=line; g.strokeStyle=color; g.stroke(); }
    else { g.fillStyle=color; g.fill(); }
  };
  function steeringWheel() {
    return sprite(512,512, g => {
      g.translate(256,256);
      const metal=U.vgrad(g,-38,38,[[0,"#633e32"],[.16,"#eed4ac"],[.28,"#c29771"],[.74,"#786259"],[.89,"#4c3530"],[1,"#171722"]]);
      for (const a of [-.12,Math.PI+.12,Math.PI/2]) {
        g.save(); g.rotate(a);
        g.fillStyle=metal;
        g.beginPath(); g.moveTo(35,-34);
        g.bezierCurveTo(122,-12,155,-13,212,-26);
        g.lineTo(215,28); g.bezierCurveTo(186,12,125,11,38,39);
        g.fill();
        for (let i=0;i<3;i++) {
          circle(g,85+42*i,1,14-2*i,"#ead7c5");
          circle(g,85+42*i,-1,14-2*i,"#14111b");
          circle(g,85+42*i,-1,14-2*i,"#392523",2);
        }
        g.restore();
      }
      // 深色皮革握把，圆形剖面和内侧双针缝线。
      const hide=g.createRadialGradient(0,0,195,0,0,251);
      for (const [k,c] of [[0,"#0d0910"],[.18,"#332027"],[.35,"#160f14"],[.58,"#0d0b10"],
                           [.8,"#342326"],[.92,"#603936"],[1,"#2e1521"]]) hide.addColorStop(k,c);
      circle(g,0,0,222,hide,50);
      circle(g,0,0,246,"#ffe0ab89",2);
      g.setLineDash([4,6]); circle(g,0,0,207,"#cd714ea1",1.9); g.setLineDash([]);
      for (const side of [-1,1]) {
        for (let i=0; i<10; i++) {
          const a=(i-4.5)*.044;
          g.strokeStyle="#0906118c"; g.lineWidth=2;
          g.beginPath(); g.moveTo(side*209*Math.cos(a),209*Math.sin(a));
          g.lineTo(side*240*Math.cos(a),240*Math.sin(a)); g.stroke();
        }
      }
      const center=U.vgrad(g,-248,-196,[[0,"#fff7bf"],[.26,"#efb445"],[.7,"#935221"],[1,"#ffca69"]]);
      g.fillStyle=center; g.fillRect(-9,-247,18,50);
      for(const x of [-15,13]) g.fillRect(x,-246,2,49);
      // 固定铆钉、金属喇叭盖与红宝石色翼徽。
      circle(g,0,0,65,"#0a080f"); circle(g,0,0,62,metal,5);
      circle(g,0,0,51,"#36202c"); circle(g,0,0,46,"#15151f");
      for(let i=0; i<6; i++) {
        const a=(i+.5)*Math.PI/3;
        circle(g,54*Math.cos(a),54*Math.sin(a),2.1,"#f2d4a6");
      }
      g.fillStyle=metal;
      g.beginPath(); g.moveTo(-39,-9); g.lineTo(39,-9); g.lineTo(0,14); g.fill();
      circle(g,0,0,15,"#fcd590"); circle(g,0,0,12,"#a02226");
    });
  }

  function gauge(tach) {
    return sprite(240,240,g=>{
      g.translate(120,120);
      const chrome=U.vgrad(g,-117,117,[[0,"#ffdeb2"],[.12,"#b88266"],[.46,"#544752"],[.5,"#181821"],[.91,"#8f6f60"],[1,"#f2a66e"]]);
      circle(g,0,0,120,"#100b11"); circle(g,0,0,112,chrome,10);
      circle(g,0,0,100,"#17151c");
      const halo=g.createRadialGradient(0,0,21,0,0,105);
      halo.addColorStop(0,"#130e15"); halo.addColorStop(.8,"#352127"); halo.addColorStop(1,"#110d16");
      circle(g,0,0,102,halo); circle(g,0,0,99,"#dfa973",1.4);
      g.font='bold 19px system-ui'; g.textAlign="center"; g.textBaseline="middle";
      for(let n=0;n<=40;n++) {
        const a=(.75+1.5*n/40)*Math.PI, s=Math.sin(a), c=Math.cos(a), major=n%5===0;
        const inner=major ? 80 : 88;
        g.fillStyle=g.strokeStyle=tach && n>31 ? "#ff5643" : "#ffdb99";
        g.lineWidth=major ? 4:2;
        g.beginPath(); g.moveTo(c*inner,s*inner); g.lineTo(c*97,s*97); g.stroke();
        if (major) g.fillText(String(n*(tach ? .2:4)),65*c,65*s);
      }
      g.font='bold 12px system-ui';g.fillStyle="#eeb781";
      g.fillText(tach?"RPM × 1000":"km/h",0,37);
      g.fillStyle="#f3ad8f16";g.beginPath();g.ellipse(-8,-39,79,47,-.14,0,Math.PI*2);g.fill();
    });
  }

  // 一双手分别沿轮缘行进。右手的局部坐标原点在握把中心，左手镜像。
  // 皮革、滚边、针脚与牛仔布只在进入场景时绘制一次。
  function drivingGlove() {
    return sprite(376,472,g=>{
      g.scale(2,2);g.translate(80,108);
      const r=U.rng(523), path=d=>new Path2D(d);
      g.lineCap=g.lineJoin="round";
      const paint=(d,c)=>{ g.fillStyle=c; g.fill(path(d)); };
      const line=(d,c,w=1)=>{g.strokeStyle=c;g.lineWidth=w;g.stroke(path(d));};
      const shade=(x,y,u,v,...stops)=>{
        const a=g.createLinearGradient(x,y,u,v);
        stops.forEach((c,i)=>a.addColorStop(i/(stops.length-1),c));return a;
      };
      const seam=(d)=>{
        line(d,"#270c1199",2.6);line(d,"#dda17380",.7);
        g.setLineDash([1.25,2.5]);line(d,"#f5bc86",.7);g.setLineDash([]);
      };
      const leather=(x,y,u,v)=>shade(x,y,u,v,"#e59049","#9c4927","#783015","#542219","#34151a","#1c1017");
      const hole=(x,y,w,h)=>{
        g.beginPath();g.ellipse(x,y+.86,w,h,.16,0,Math.PI*2);g.fillStyle="#efab7188";g.fill();
        g.beginPath();g.ellipse(x,y,w,h,.16,0,Math.PI*2);g.fillStyle="#271016";g.fill();
      };
      // 贴着轮圈的阴影。外侧四指向前扣紧，第二指节折向方向盘背后。
      const shape="M-12 -55 Q-5 -72 12 -73 Q35 -72 40 -62 Q46 -58 44 -47 Q53 -41 53 -28 Q53 -22 51 -19 Q60 -11 57 5 Q64 14 59 29 Q56 45 59 62 L62 84 Q25 110 -15 92 Q-27 73 -23 38 Q-25 19 -26 -1 L-32 -19 Q-36 -31 -23 -44 Z";
      g.save();g.translate(-2,8);g.shadowColor="#0b0611";g.shadowBlur=22;paint(shape,"#0a0711b0");g.restore();
      paint(shape,leather(-24,-46,57,28));
      g.save();g.clip(path(shape));
      const fingers=[
        [8,-72,35,26,-.14],[13,-48,40,29,-.03],[16,-22,41,29,.09],[19,3,40,27,.18]
      ];
      for(const [x,y,w,h,a] of fingers) {
        g.save(); g.translate(x,y);g.rotate(a);
        const crease="M-5 4 Q1 -1 13 0 C32 0 45 6 40 17 Q37 27 30 27 L12 25 Q6 19 -2 20Z";
        paint(crease,shade(8,0,21,30,"#9d4b27","#9f4920","#723015","#451916","#231017"));
        line("M3 21 Q9 18 15 24 Q25 27 38 25","#2e0c0ce0",1.95);
        line("M9 19 Q17 26 31 24","#f0a05770",.85);
        line("M16 5 Q25 10 20 17 M22 5 Q29 12 25 17","#411814ad",1);
        line("M15 7 Q20 9 20 13","#dfa3727a",.8);
        for(let j=0;j<3;j++)for(let k=0;k<2;k++)hole(26+j*4,8+6*k+j,1,1.35);
        g.restore();
      }
      const back="M-25 -15 C-12 -28 -7 -64 9 -70 Q18 -74 29 -65 C21 -51 42 -38 33 -24 Q48 -7 37 3 Q48 15 42 27 C38 44 65 58 70 84 L18 110 L-21 98Z";
      paint(back,leather(-24,-31,46,29));
      line("M-13 33 Q-6 18 3 10 M-6 34 Q-2 19 13 14 M3 32 Q13 19 19 18","#400e1063",1.3);
      line("M-11 32 Q-5 19 2 13 M-4 36 Q3 17 12 15","#ffa05f5c",.9);
      U.glow(g,0,-42,49,"#e6984a",.39);
      line("M-9 -55 Q3 -75 24 -69","#ffbe75",2.8);
      seam("M-5 -47 Q-2 -60 15 -67 M30 30 Q51 40 53 61");
      // 四个包边的透气孔和掌骨之间的双排细孔。
      for(let n=0;n<4;n++){
        const x=[15,20,24,25][n],y=[-53,-30,-6,16][n];
        hole(x,y,5.45,6.78);
        g.beginPath();g.ellipse(x,y,6.9,8.5,-.24,0,Math.PI*2);
        g.strokeStyle="#d4895285";g.lineWidth=1.3;g.stroke();
        for(let j=0;j<4;j++)for(let q=0;q<2;q++)hole(x-11-4.1*j,y-2+q*5+2*j,1,1.28);
      }
      line("M-13 39 Q7 29 26 38 Q38 43 55 32 M-4 41 Q19 35 32 43","#281013b0",1.4);
      line("M-9 37 Q6 28 22 36 M18 38 Q30 44 43 40","#fbad768c",.9);
      g.restore();
      line(shape,"#391016",1.45);
      line("M-16 -49 Q-4 -75 13 -73 Q34 -72 40 -62 M44 -47 Q52 -43 53 -31","#ffc57d",2);
      // 虎口压住握把内侧，拇指沿着皮革边缘向上，盖住食指根部。
      const thumb="M-19 43 C-26 32 -27 20 -27 6 Q-27 -2 -34 -13 Q-42 -26 -40 -41 Q-38 -62 -29 -69 Q-21 -76 -12 -67 Q-7 -61 -10 -47 L-9 -34 C-8 -15 5 7 -3 21 Q-14 36 -19 43Z";
      g.save();g.shadowColor="#140407";g.shadowOffsetX=3;g.shadowOffsetY=6;g.shadowBlur=11;
      paint(thumb,leather(-42,-34,-3,-44));g.restore();
      line("M-25 22 Q-24 1 -35 -15 Q-43 -26 -39 -46 Q-33 -79 -17 -70","#ffc274",2.4);
      line("M-36 -49 Q-31 -70 -20 -70","#fff2b4",1.4);
      seam("M-30 1 Q-41 -24 -32 -48 Q-29 -61 -18 -66");
      line("M-28 -36 Q-26 -49 -27 -49 M-30 -28 Q-24 -33 -12 -32 M-31 -24 Q-25 -30 -16 -27 M-7 -4 Q-12 0 -16 12","#280e11ae",1.4);
      line("M-31 -27 Q-25 -32 -15 -30","#eda86d83",1);
      for(let i=0;i<3;i++) for (let j=0;j<2;j++)hole(-26+6*j,-54+i*6,.92,1.42);
      // 手腕搭扣，双针缝线及黄铜按扣。
      const strap="M-23 54 Q17 42 59 49 Q66 58 64 80 Q39 92 -16 89 Q-24 81 -23 54Z";
      paint(strap,leather(-15,58,62,61));
      seam("M-20 59 Q11 47 60 54 M-17 84 Q28 89 61 76");
      const tab="M58 56 Q43 59 22 58 C3 56 2 79 21 80 L58 78 Z";
      paint(tab,shade(25,55,25,80,"#91502f","#572218","#321416"));line(tab,"#270f13",1.45);
      circle(g,23,69,9,"#1c0c0e");
      circle(g,23,68,7.7,shade(19,60,23,76,"#ffedae","#c37b3b","#452516","#c3935e"));
      circle(g,23,68,5.6,"#442622",1);
      circle(g,20,65,1.6,"#ffdea0");
      g.globalCompositeOperation="source-atop";
      for(let i=0;i<3000;i++){
        g.fillStyle=r()>.5?"#ffd69727":"#14051032";
        g.fillRect(r()*110-42,r()*170-75,.7+r()*.8,.6);
      }
    });
  }

  function jacketSleeve(){
    return sprite(520,1152,g=>{
      g.scale(2,2);g.translate(130,4);
      const sleeve="M-46 10 Q-55 12 -51 29 L-57 43 L-55 58 Q-71 64 -67 83 Q-68 88 -63 95 Q-86 117 -77 133 Q-93 223 -123 555 L127 555 Q90 223 85 156 Q91 136 72 114 Q80 92 65 81 L61 56 Q56 44 57 31 Q61 1 46 6 Q-3 -3 -46 10Z";
      const p=new Path2D(sleeve);
      const grad=g.createLinearGradient(-86,0,94,0);
      ["#3a2629","#16131e","#11101a","#1e202a","#33303a","#4e3736","#996040"].forEach((c,i)=>grad.addColorStop(i/6,c));
      g.fillStyle=grad;g.fill(p);
      g.save();g.clip(p);
      g.lineCap="round";
      for(const [d,col,w] of [
        ["M-63 23 Q-8 7 65 16","#0e0f1c",19],
        ["M-63 12 Q-14 -1 60 3","#d3a471",15],
        ["M-63 16 Q-8 5 64 11","#ffe4aa",2],
        ["M-59 52 Q-30 48 62 48","#060b13",7],
        ["M-60 49 Q-28 42 59 44","#935344",2],
        ["M-68 81 Q-52 68 42 61 Q-12 70 -25 102 Q-17 80 -68 81","#0b0b14a0",12],
        ["M-71 71 Q-59 63 -5 61","#eda46a6e",4],
        ["M-70 131 Q-60 102 28 102 M71 153 Q34 107 -31 119","#0a090f99",10],
        ["M-67 117 Q-37 100 6 101","#cab19b45",4]]) {
        g.strokeStyle=col;g.lineWidth=w;g.stroke(new Path2D(d));
      }
      // 弯肘处压出波折，外侧沿袖管留下一道夕阳的暖色轮廓光。
      for(const [d,c,w] of [
        ["M56 54 Q56 4 42 5 M56 46 L64 70 Q73 72 65 91","#f7ae6d",2],
        ["M73 145 Q58 158 10 149 Q57 173 89 169","#0c08128c",5],
        ["M86 167 Q63 168 40 174 Q-10 183 -35 152 Q-18 188 23 187","#181421",7],
        ["M87 174 Q45 172 19 187","#ebb27946",2],
        ["M-69 95 Q-39 87 -21 109 M-78 129 Q-24 139 16 133","#0e0b159e",7],
        ["M46 102 Q64 146 61 223 T72 578","#0e0b158f",5],
        ["M48 102 Q66 146 63 223 T74 578","#efb17754",1.7]]) {
        g.strokeStyle=c;g.lineWidth=w;g.stroke(new Path2D(d));
      }
      g.strokeStyle="#ffda9661";g.lineWidth=2.6;g.stroke(p);
      const r=U.rng(1077);
      for(let i=0;i<7800;i++){
        g.fillStyle=r()>.5?"#ffefcb1a":"#0a071822";
        g.fillRect(r()*210-105,r()*450+14,.45+r(),.61);
      }
      for(let j=-47;j<60;j+=4) {
        g.strokeStyle="#b07c5632";g.lineWidth=1.2;g.beginPath();g.moveTo(j,17);g.lineTo(j+1,44);g.stroke();
      }
      g.restore();
    });
  }

  function drivingHands(g,turn,speed){
    for(const side of [-1,1]) {
      // 配合入弯推动轮圈，大角度时换握力，腕部仍停留在表盘外侧。
      const effort=U.clamp((speed-64)/100,-.62,1);
      const angle=.54+.031*side-.515*Math.tanh(turn*side/.515)+effort*.033;
      g.save();g.scale(side,1);g.rotate(-angle);g.translate(229,0);
      g.save();g.translate(21,70);g.rotate(angle*.64-.30+effort*.047);
      g.drawImage(IMG.sleeve,0,0,520,400,-130,-2,260,200);
      g.drawImage(IMG.sleeve,0,400,520,690,-130,197,260,904);
      g.restore();
      g.drawImage(IMG.glove,-80,-108,188,236);
      g.restore();
    }
  }

  function metal(g,y1,y2) {
    return U.vgrad(g,y1,y2,[[0,"#ce9474"],[.24,"#ffecc4"],[.46,"#bea987"],[.50,"#574856"],
      [.61,"#241e2a"],[.88,"#897b6c"],[1,"#ffe2ae"]]);
  }

  function cabinWheel(model) {
    const gt = model==="gt";
    return sprite(512,512,g=>{
      g.translate(256,256);
      // 越野车的四辐握把和双排按键。GT 的三辐辐条与喇叭铜环共轴。
      const chrome = metal(g,-33,36);
      for (const side of [-1,1]) {
        g.save();g.scale(side,1);
        if(gt) {
          trim(g,"M38 -9 221 -27 218 15 39 31Z",chrome,"#352023",2);
          trim(g,"M65 4Q119 -5 175 -6Q187 -3 176 4L66 15Q58 10 65 4Z","#322432","#fdd6a0",2);
          for(const x of [52,194])bolt(g,x,1,4.5);
        } else {
          const shell=U.vgrad(g,-50,70,[[0,"#4e4b4d"],[.24,"#20252c"],[1,"#0c0f16"]]);
          trim(g,"M37 -32 192 -64 212 -37 194 27 58 56Z",shell,"#0b0d12",3);
          trim(g,"M39 13 187 -9 184 23 57 47Z",chrome,"#11101a",2);
          trim(g,"M56 42 142 175 108 197 12 49Z",shell,"#87755e",3);
          trim(g,"M37 48 112 187",null,"#82796a",4);
          g.save();g.rotate(-.145);
          panel(g,84,-31,88,57,9,"#131820","#77726e",2);
          for (let i=0;i<3;i++) {
            panel(g,90+26*i,-24,21,41,4,"#242835","#121017");
            panel(g,96+26*i,-8,9,2,1,i===1?"#ffb06a":"#95e3df");
          }
          g.restore();
        }
        g.restore();
      }
      if(gt) {
        trim(g,"M-11 42 -27 221 27 221 11 42Z",metal(g,41,221),"#44281b",2);
        circle(g,0,0,73,"#120f16",8);circle(g,0,-1,73,metal(g,-75,75),5);
      }
      const ring=g.createRadialGradient(0,0,192,0,0,254);
      const stops = gt ? ["#32131b","#8e4122","#df8543","#8f3a1d","#c57740","#ffe6a3","#54212c"]
        : ["#040609","#1b1b21","#171822","#10151c","#252837","#4d4742","#131116"];
      stops.forEach((v,i)=>ring.addColorStop(i/(stops.length-1),v));
      circle(g,0,0,223,ring,gt?38:56);
      if(gt) {
        const random=U.rng(441);
        for(let i=0;i<280;i++) {
          const a=random()*Math.PI*2, r=205+random()*35;
          g.beginPath();g.arc(0,0,r,a,a+.08+random()*.43);
          g.strokeStyle=i%3===0 ? "#ffbd6552" : "#55191e56";g.lineWidth=random()*1.8;g.stroke();
        }
        for(let n=0;n<16;n++) {
          const a=(n+.5)*Math.PI/8;
          bolt(g,221*Math.cos(a),221*Math.sin(a),3.4);
        }
        circle(g,0,0,241,"#fff0bdcc",2);circle(g,0,0,204,"#ecd899a6",1.5);
        circle(g,0,0,55,"#291419");circle(g,0,0,52,metal(g,-53,54),7);
        circle(g,0,0,40,"#51251b");circle(g,0,0,37,"#d9a868",2);
        trim(g,"M-28 -7H-8L0 -16 8 -7H28L0 15Z","#efc787","#6b492a");
      } else {
        g.setLineDash([3,4]);circle(g,0,0,203,"#d29b63",2);g.setLineDash([]);
        for(let i=0;i<44;i++) {
          g.save();g.rotate(i*Math.PI/22);
          trim(g,"M-5 -247 3 -225 1 -206",null,"#06081098",2);
          g.restore();
        }
        panel(g,-14,-251,28,56,3,"#de8240","#f9ac6c",1.5);
        trim(g,"M-66 -41H66L87 -17 56 69H-56L-87 -17Z","#151923","#736550",3);
        trim(g,"M-60 -36H60L81 -13 51 60H-51L-81 -13Z","#292934","#090a14",2);
        for(const s of [-1,1]) bolt(g,s*60,-16,4);
        trim(g,"M-37 18 -11 -13 1 -2 12 -19 38 18 13 4 2 13 -9 1Z","#f1b471");
      }
    });
  }

  function ivoryDial(g,x,y,r,units,max) {
    g.save();g.translate(x,y);g.scale(r/100,r/100);
    circle(g,0,2,104,"#0c0b13");circle(g,0,0,98,metal(g,-101,99),10);
    circle(g,0,0,90,U.vgrad(g,-90,90,[[0,"#8c6e5a"],[.21,"#fbe4bc"],[.58,"#fff6d2"],[1,"#c77749"]]));
    circle(g,0,0,83,"#7c5233",1.5);circle(g,0,0,47,"#ac684a",1);
    g.textAlign="center";g.textBaseline="middle";g.font="bold 16px system-ui";
    const marks = max===60 ? 30 : 40;
    for(let i=0;i<=marks;i++){
      g.save();g.rotate(Math.PI*(.75+i*1.5/marks));
      g.fillStyle=i>marks*.85?"#b12a20":"#402a29";g.fillRect(i%5===0?66:74,-1, i%5===0?15:7, i%5===0?3:1.6);
      if(i%5===0) {
        g.translate(56,0);g.rotate(-Math.PI*(.75+i*1.5/marks));g.fillText(String(i*max/marks),0,0);
      }
      g.restore();
    }
    g.fillStyle="#5a2822";g.font="bold 13px system-ui";g.fillText(units,0,-26);
    g.restore();
  }

  function instruments(model) {
    return sprite(680,410,g=>{
      g.translate(340,230);
      if(model==="gt") {
        const cap = "M-291 88 -277 -54Q-253 -132 -172 -126C-99 -123 -132 -206 0 -206S99 -123 172 -126Q253 -132 277 -54L291 88Z";
        trim(g,cap,U.vgrad(g,-203,0,[[0,"#b67043"],[.07,"#532c24"],[.23,"#20161b"],[1,"#100d15"]]),"#efce9a",2);
        ivoryDial(g,-133,-69,47,"×1000",8);
        ivoryDial(g,133,-69,47,"SEC",60);
        ivoryDial(g,0,-102,85,"km/h",160);
      } else {
        trim(g,"M-293 102 -278 -80 -198 -170 -165 -193H165L198 -170 278 -80 293 102Z",
          U.vgrad(g,-193,47,[[0,"#8b735b"],[.044,"#373542"],[.19,"#151924"],[1,"#0b0b12"]]),"#c29f7a",2.3);
        trim(g,"M-200 -30 -177 -143 -147 -170H147L177 -143 200 -30Z","#0f121b","#463f3e",4);
        panel(g,-155,-160,310,124,15,"#06171e","#548489",1.6);
        panel(g,-149,-154,298,112,10,null,"#1b3845");
        for(const s of [-1,1]) {
          bolt(g,s*178,-62,4);bolt(g,s*148,-178,3);
          for(let i=0;i<5;i++)panel(g,s*115-9,-65-i*12,18,6,2,"#183743");
        }
        g.textAlign="center";g.fillStyle="#a0cfc7";g.font="bold 13px system-ui";
        g.fillText("km/h",0,-57);
      }
    });
  }

  function sweep(g,x,y,r,value) {
    g.save();g.translate(x,y);g.rotate(Math.PI*(.75+1.5*U.clamp(value,0,1)));
    trim(g,`M-12 -2L${r} -1V1L-12 3Z`,"#b3231f","#752624",.7);
    circle(g,0,0,4.8,"#272029");circle(g,0,-1,2.5,"#c08a5d");g.restore();
  }

  function customDashboard(g,cabin,angle,speed,rpm,S) {
    g.drawImage(cabin.cluster,-340,-230);
    if (cabin.model==="gt") {
      sweep(g,-133,-69,36,rpm/8);sweep(g,133,-69,36,(S.t%60)/60);sweep(g,0,-102,67,speed/160);
    } else {
      g.fillStyle="#b7fff2";g.textAlign="center";g.textBaseline="middle";g.font="bold 55px monospace";
      g.fillText(String(Math.round(speed)),0,-99);
      g.font="bold 22px monospace";g.fillStyle="#ffc283";g.fillText(speed<.1?"P":"D",-80,-90);
      // 右侧姿态水平仪，绿色光条随发动机转速升降。
      g.save();g.translate(82,-92);g.rotate(cabin.steerRoll*2);
      trim(g,"M-19 1H-7L0 -5 7 1H19",null,"#a4eddc",2);g.restore();
      for(let i=0;i<24;i++) {
        const c=i/24 >= rpm/8 ? "#17343c" : i>19 ? "#fc9562" : "#67f4d9";
        panel(g,-118+i*10,-145,7.5,10,1.5,c);
      }
      for(const s of [-1,1]) {
        const n=U.clamp(s>0?speed/160:rpm/8,0,1);
        for(let i=0;i<Math.round(n*5);i++)panel(g,s*115-9,-65-i*12,18,6,2,"#56e6d5");
      }
    }
    g.save();g.rotate(angle);g.drawImage(cabin.wheel,-256,-256);g.restore();
    drivingHands(g,angle,speed);
  }

  function dashboard(g, center, base, radius, angle, speed, rpm, cabin, S) {
    g.save(); g.translate(center,base); g.scale(radius/248,radius/248);
    if (cabin.model!=="open") {
      customDashboard(g,cabin,angle,speed,rpm,S);
      g.restore();
      return;
    }
    // 上翘遮光罩和两只凹入的琥珀色仪表。
    g.fillStyle=U.vgrad(g,-195,25,[[0,"#693634"],[.10,"#33191d"],[.34,"#130f18"],[1,"#06070e"]]);
    g.beginPath();g.moveTo(-277,108);g.lineTo(-267,-21);
    g.bezierCurveTo(-190,-204,-122,-188,0,-188);
    g.bezierCurveTo(122,-188,190,-204,267,-21);g.lineTo(277,108);
    g.fill();g.strokeStyle="#ffb77e99";g.lineWidth=2;g.stroke();
    for(let side of [-1,1]) {
      const x=side*82,y=-90;
      g.drawImage(side>0?IMG.speedo:IMG.tach,x-78,y-78,156,156);
      g.save();g.translate(x,y);g.rotate(Math.PI*(.75+1.5*U.clamp(side>0 ? speed/160 : rpm/8,0,1)));
      g.fillStyle="#ff6442";g.beginPath();g.moveTo(-13,-3);g.lineTo(61,-1);g.lineTo(62,1);g.lineTo(-13,3);g.fill();
      circle(g,0,0,6,"#e9a877"); circle(g,0,0,3,"#160f11");
      g.restore();
    }
    // 低头可见方向柱与消光饰板。
    g.fillStyle=U.vgrad(g,2,129,[[0,"#120d15"],[.15,"#2a1a21"],[.62,"#130d14"],[1,"#0a0b11"]]);
    g.fillRect(-151,5,302,161);
    circle(g,0,10,69,"#110f18"); circle(g,0,10,66,"#a9785a",2);
    for (const side of [-1,1]) {
      const x=side*111;
      circle(g,x,67,18,"#130f13");circle(g,x,67,16,"#ae805f",1.5);
      circle(g,x,67,11,"#36222a");circle(g,x,65,9,"#151019");
      circle(g,x-5,60,2,"#e7af87");
    }
    g.save(); g.rotate(angle);g.drawImage(IMG.wheel,-256,-256);g.restore();
    drivingHands(g,angle,speed);
    g.restore();
  }

  const SEG = 150;
  const ROAD_W = 2000;
  const CAM_H = 1060;
  const DRAW = 248;
  const SPEED = 8400;

  const HAZE_NEAR = "#e49b6c";
  const HAZE_FAR = "#c97065";
  const C = {
    sandBase: "#bc744a",
    sandWarm: "#ca7443",
    sandCool: "#ac5c3c",
    shoulderA: "#8d5841",
    shoulderB: "#82503b",
    roadDark: "#28202b",
    roadMid: "#3e3237",
    roadSheen: "#6c4842",
    track: "#292025",
    patch: "#2b2226",
    patchLight: "#4c3e42",
    crack: "#1b1417",
    edge: "#d7bd99",
    center: "#ebba52",
  };
  const RGB = Object.fromEntries(Object.entries({ ...C, hazeNear: HAZE_NEAR, hazeFar: HAZE_FAR }).map(([k, v]) => [k, U.hex(v)]));
  const lerpRgbStr = (a, b, t) => `rgb(${(a[0] + (b[0] - a[0]) * t) | 0},${(a[1] + (b[1] - a[1]) * t) | 0},${(a[2] + (b[2] - a[2]) * t) | 0})`;

  const FOG_TIERS = [0, 0.28, 0.56, 0.84];
  const FOGGED = Object.create(null);
  const IMG = { ready: false };

  // ---------------------------------------------------------------- 预计算可平铺噪声表（加速逐像素烘焙）
  const TBL_SIZE = 256;
  let NOISE_TBL = null;
  let GRIT_TBL = null;

  function ensureNoiseTables() {
    if (NOISE_TBL) return;
    NOISE_TBL = new Float32Array(TBL_SIZE * TBL_SIZE);
    GRIT_TBL = new Float32Array(TBL_SIZE * TBL_SIZE);
    const r = U.rng(9173);
    // 可平铺周期值噪声（4 个倍频）
    const grids = [8, 16, 32, 64].map(n => {
      const a = new Float32Array(n * n);
      for (let i = 0; i < a.length; i++) a[i] = r();
      return { n, a };
    });
    const sampleGrid = (g, u, v) => {
      const n = g.n, x = u * n, y = v * n;
      const x0 = Math.floor(x) % n, y0 = Math.floor(y) % n;
      const x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
      const fx = x - Math.floor(x), fy = y - Math.floor(y);
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const v00 = g.a[y0 * n + x0], v10 = g.a[y0 * n + x1];
      const v01 = g.a[y1 * n + x0], v11 = g.a[y1 * n + x1];
      return U.lerp(U.lerp(v00, v10, sx), U.lerp(v01, v11, sx), sy);
    };
    for (let y = 0; y < TBL_SIZE; y++) {
      const v = y / TBL_SIZE;
      for (let x = 0; x < TBL_SIZE; x++) {
        const u = x / TBL_SIZE;
        const n = sampleGrid(grids[0], u, v) * 0.52
          + sampleGrid(grids[1], u, v) * 0.27
          + sampleGrid(grids[2], u, v) * 0.14
          + sampleGrid(grids[3], u, v) * 0.07;
        const idx = y * TBL_SIZE + x;
        NOISE_TBL[idx] = n;
        GRIT_TBL[idx] = r();
      }
    }
  }

  function tileNoise(x, y) {
    const ix = ((x | 0) % TBL_SIZE + TBL_SIZE) % TBL_SIZE;
    const iy = ((y | 0) % TBL_SIZE + TBL_SIZE) % TBL_SIZE;
    return NOISE_TBL[iy * TBL_SIZE + ix];
  }

  function tileGrit(x, y) {
    const ix = ((x | 0) % TBL_SIZE + TBL_SIZE) % TBL_SIZE;
    const iy = ((y | 0) % TBL_SIZE + TBL_SIZE) % TBL_SIZE;
    return GRIT_TBL[iy * TBL_SIZE + ix];
  }

  // ---------------------------------------------------------------- 画布与雾化工具
  function sprite(w, h, draw) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d"), w, h);
    return c;
  }

  function mirror(src) {
    return sprite(src.width, src.height, (g, w) => {
      g.translate(w, 0);
      g.scale(-1, 1);
      g.drawImage(src, 0, 0);
    });
  }

  /** 为精灵图集预烘焙多档大气透视雾化版本 */
  function bakeFogTiers(src) {
    return FOG_TIERS.map(f => {
      if (f <= 0) return src;
      const haze = U.mix(HAZE_NEAR, HAZE_FAR, Math.min(1, f * 1.08));
      return sprite(src.width, src.height, (g, w, h) => {
        g.drawImage(src, 0, 0);
        g.globalCompositeOperation = "source-atop";
        g.fillStyle = U.rgba(haze, f * 0.88);
        g.fillRect(0, 0, w, h);
      });
    });
  }

  const shortTitle = (t, n) => {
    const s = String(t || "").replace(/\s+/g, " ").trim();
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  };

  /** 预烘焙柔和光学光斑精灵（无硬边几何多边形） */
  function makeHexFlareSprite() {
    return sprite(128, 128, (g, w, h) => {
      const cx = w / 2, cy = h / 2, rad = 52;
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 6;
        const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
        i ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.closePath();
      const rg = g.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
      rg.addColorStop(0, "rgba(255, 196, 130, 0.22)");
      rg.addColorStop(0.62, "rgba(255, 152, 108, 0.28)");
      rg.addColorStop(0.88, "rgba(255, 198, 148, 0.34)");
      rg.addColorStop(1, "rgba(255, 180, 120, 0)");
      g.fillStyle = rg;
      g.fill();
    });
  }

  // ---------------------------------------------------------------- 2 倍分辨率路边物件图集
  /** 巨柱仙人掌：多变体 + 纵棱沟壑 + 年轮木质底座 + 逆光金色刺簇 */
  function cactusSaguaro(seed) {
    const r = U.rng(seed);
    return sprite(290, 660, (g, w, h) => {
      const cx = w / 2;
      const tw = 56 + r() * 12;
      const top = 36 + r() * 52;
      const armCount = seed % 5 === 0 ? 1 : (seed % 3 === 0 ? 3 : 2);
      const arms = [];

      // 构造对称或非对称粗壮分支（带真实肘部收窄与向上弧度）
      if (armCount >= 1) {
        const yA = top + 125 + r() * 115;
        const lenA = 125 + r() * 80;
        arms.push({ dir: -1, y: yA, reach: 70 + r() * 20, up: lenA, w: 38 + r() * 6 });
      }
      if (armCount >= 2) {
        const yB = top + 150 + r() * 130;
        const lenB = 110 + r() * 85;
        arms.push({ dir: 1, y: yB, reach: 66 + r() * 22, up: lenB, w: 36 + r() * 6 });
      }
      if (armCount >= 3) {
        const yC = top + 270 + r() * 75;
        arms.push({ dir: -1, y: yC, reach: 54 + r() * 16, up: 92 + r() * 35, w: 30 });
      }

      const drawSil = () => {
        g.beginPath();
        g.roundRect(cx - tw / 2, top, tw, h - top + 16, tw / 2);
        g.fill();
        for (const a of arms) {
          const sx = cx + a.dir * (tw * 0.34);
          const ex = cx + a.dir * (tw * 0.5 + a.reach);
          const ey = a.y - a.up;
          g.lineCap = "round";
          g.lineJoin = "round";
          // 分支连接肘部稍微收细再舒展
          g.strokeStyle = g.fillStyle;
          g.lineWidth = a.w;
          g.beginPath();
          g.moveTo(sx, a.y);
          g.quadraticCurveTo(ex, a.y + 8, ex, a.y - a.w * 0.65);
          g.lineTo(ex, ey);
          g.stroke();
        }
      };

      // 1. 底色（偏冷幽暗的暮色仙人掌绿，绝非纯黑或平涂绿）
      g.fillStyle = "#1d291c";
      drawSil();

      // 2. 分层体积明暗 + 沙地暖色底反光 + 落日金边轮廓光
      g.save();
      g.globalCompositeOperation = "source-atop";
      const vol = g.createLinearGradient(cx - 125, 0, cx + 125, 0);
      vol.addColorStop(0, "rgba(18, 22, 24, 0.58)");
      vol.addColorStop(0.28, "rgba(38, 56, 33, 0.42)");
      vol.addColorStop(0.58, "rgba(74, 92, 46, 0.45)");
      vol.addColorStop(0.84, "rgba(176, 134, 62, 0.62)");
      vol.addColorStop(0.95, "rgba(255, 186, 102, 0.88)");
      vol.addColorStop(1, "rgba(255, 226, 155, 0.95)");
      g.fillStyle = vol;
      g.fillRect(0, 0, w, h);

      // 底部沙地暖色反射与老树皮木质栓化结痂
      const baseBark = g.createLinearGradient(0, h - 135, 0, h);
      baseBark.addColorStop(0, "rgba(85, 58, 40, 0)");
      baseBark.addColorStop(0.55, "rgba(85, 56, 38, 0.58)");
      baseBark.addColorStop(1, "rgba(52, 34, 24, 0.88)");
      g.fillStyle = baseBark;
      g.fillRect(0, h - 135, w, 135);

      // 3. 纵向棱脊与深凹棱沟（9 条）
      for (let k = -4; k <= 4; k++) {
        const rx = cx + k * (tw * 0.105);
        // 深棱槽
        g.strokeStyle = "rgba(12, 16, 14, 0.42)";
        g.lineWidth = 2.6;
        g.beginPath();
        g.moveTo(rx - 1.5, top + 16);
        g.lineTo(rx - 1.5, h);
        g.stroke();
        // 棱脊受光面
        g.strokeStyle = k >= 1 ? "rgba(255, 206, 132, 0.34)" : "rgba(118, 138, 86, 0.24)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(rx + 1.2, top + 16);
        g.lineTo(rx + 1.2, h - 25);
        g.stroke();
      }
      // 分支上的纵向棱纹
      for (const a of arms) {
        const ex = cx + a.dir * (tw * 0.5 + a.reach);
        const ey = a.y - a.up;
        for (let k = -2; k <= 2; k++) {
          g.strokeStyle = k > 0 ? "rgba(255, 198, 122, 0.28)" : "rgba(10, 15, 12, 0.35)";
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(ex + k * (a.w * 0.18), ey + 10);
          g.lineTo(ex + k * (a.w * 0.18), a.y - 6);
          g.stroke();
        }
        // 分支顶冠自然夕阳金边（不发白点）
        const ag = g.createLinearGradient(ex - a.w * 0.5, ey - a.w * 0.5, ex + a.w * 0.5, ey + a.w * 0.4);
        ag.addColorStop(0, "rgba(255, 206, 128, 0.36)");
        ag.addColorStop(0.65, "rgba(255, 175, 95, 0.12)");
        ag.addColorStop(1, "rgba(255, 175, 95, 0)");
        g.fillStyle = ag;
        g.fillRect(ex - a.w * 0.6, ey - a.w * 0.5, a.w * 1.2, a.w * 0.9);
      }

      // 横向生长皱褶纹理
      g.strokeStyle = "rgba(18, 22, 16, 0.22)";
      g.lineWidth = 1.4;
      for (let yy = top + 55; yy < h - 30; yy += 26 + r() * 14) {
        g.beginPath();
        g.moveTo(cx - tw * 0.48, yy);
        g.quadraticCurveTo(cx, yy + 4, cx + tw * 0.48, yy);
        g.stroke();
      }

      // 主干顶部自然夕阳暖晕
      const topGlow = g.createLinearGradient(0, top, 0, top + 58);
      topGlow.addColorStop(0, "rgba(255, 206, 134, 0.48)");
      topGlow.addColorStop(1, "rgba(255, 180, 96, 0)");
      g.fillStyle = topGlow;
      g.fillRect(0, top, w, 58);
      g.restore();

      // 4. 逆光发亮的金色尖刺簇（沿外轮廓与受光棱分布）
      g.strokeStyle = "rgba(255, 228, 170, 0.76)";
      g.lineWidth = 1.35;
      g.lineCap = "round";
      const addSpines = (x, y, nx, ny) => {
        for (let s = -1; s <= 1; s++) {
          const ang = Math.atan2(ny, nx) + s * 0.36;
          const len = 5 + r() * 5.5;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
          g.stroke();
        }
      };
      for (let yy = top + 18; yy < h - 75; yy += 16) {
        addSpines(cx + tw * 0.48, yy, 1, -0.2);
        if (yy % 32 < 16) addSpines(cx - tw * 0.48, yy, -1, -0.2);
      }
      for (const a of arms) {
        const ex = cx + a.dir * (tw * 0.5 + a.reach);
        const ey = a.y - a.up;
        for (let yy = ey + 8; yy < a.y - 12; yy += 17) {
          addSpines(ex + a.w * 0.46, yy, 1, -0.2);
          addSpines(ex - a.w * 0.46, yy, -1, -0.2);
        }
        addSpines(ex, ey - a.w * 0.42, 0.2, -1);
      }
      addSpines(cx, top, 0.2, -1);
    });
  }

  /** 仙人掌饼（刺梨仙人掌）：多片叠翠扁掌 + 逆光透亮绿金边缘 + 紫红果实 */
  function pricklyPear(seed) {
    const r = U.rng(seed);
    return sprite(270, 210, (g, w, h) => {
      const pads = [];
      const baseCx = w * 0.5;
      const pad = (x, y, rx, ry, ang, depth, fruit) => pads.push({ x, y, rx, ry, ang, depth, fruit });
      pad(baseCx - 16, h - 42, 34, 42, -0.15, 0, false);
      pad(baseCx + 24, h - 38, 32, 40, 0.22, 0, false);
      pad(baseCx - 48, h - 98, 28, 36, -0.45, 1, true);
      pad(baseCx - 4, h - 108, 30, 38, 0.08, 2, true);
      pad(baseCx + 46, h - 94, 28, 35, 0.38, 1, true);
      if (seed % 2 === 0) pad(baseCx + 16, h - 156, 22, 28, 0.16, 2, true);
      else pad(baseCx - 26, h - 152, 23, 29, -0.22, 2, true);

      pads.sort((a, b) => a.depth - b.depth);
      for (const p of pads) {
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.ang);
        // 扁掌主体
        const pg = g.createLinearGradient(-p.rx, -p.ry, p.rx, p.ry);
        if (p.depth === 0) {
          pg.addColorStop(0, "#1f2e18");
          pg.addColorStop(0.65, "#324421");
          pg.addColorStop(1, "#545b2c");
        } else {
          pg.addColorStop(0, "#24371b");
          pg.addColorStop(0.55, "#445a28");
          pg.addColorStop(0.88, "#82883f");
          pg.addColorStop(1, "#daaa52");
        }
        g.fillStyle = pg;
        g.beginPath();
        g.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
        g.fill();

        // 逆光透射发光边（次表面散射质感）
        g.strokeStyle = p.depth > 0 ? "rgba(255, 214, 128, 0.72)" : "rgba(180, 165, 92, 0.36)";
        g.lineWidth = 2.4;
        g.beginPath();
        g.ellipse(0, 0, p.rx - 1, p.ry - 1, 0, -Math.PI * 0.85, Math.PI * 0.25);
        g.stroke();

        // 刺座点（areoles）与短刺
        for (let k = 0; k < 12; k++) {
          const ax = (r() - 0.5) * p.rx * 1.3;
          const ay = (r() - 0.5) * p.ry * 1.3;
          if ((ax / p.rx) ** 2 + (ay / p.ry) ** 2 > 0.72) continue;
          g.fillStyle = "rgba(42, 34, 24, 0.65)";
          g.beginPath();
          g.arc(ax, ay, 1.5, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = "rgba(255, 224, 166, 0.68)";
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(ax, ay);
          g.lineTo(ax + (r() - 0.3) * 7, ay - 3 - r() * 4);
          g.stroke();
        }

        // 顶端成熟的洋红仙人掌果
        if (p.fruit && r() < 0.75) {
          for (const fx of [-p.rx * 0.32, p.rx * 0.24]) {
            g.fillStyle = "#8a223b";
            g.beginPath();
            g.ellipse(fx, -p.ry - 4, 5.5, 8.5, fx * 0.02, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = "rgba(255, 198, 148, 0.75)";
            g.beginPath();
            g.arc(fx + 2, -p.ry - 7, 2.2, 0, Math.PI * 2);
            g.fill();
          }
        }
        g.restore();
      }
    });
  }

  /** 红砂岩巨石：自然错落的层状砂岩露头（平顶台阶 + 侵蚀岩檐 + 颗粒岩理） */
  function sandstoneRock(seed) {
    const r = U.rng(seed);
    return sprite(420, 240, (g, w, h) => {
      const blocks = 2 + Math.floor(r() * 3);
      for (let b = 0; b < blocks; b++) {
        const bw = w * (0.36 + r() * 0.34);
        const bh = h * (0.42 + r() * 0.45);
        const bx = b === 0 ? w * 0.1 + r() * 36 : r() * (w - bw);
        // 阶梯状风化砂岩台块轮廓（避免规整金字塔）
        const pts = [
          [bx + bw * 0.01, h + 4],
          [bx + bw * (0.06 + r() * 0.08), h - bh * (0.44 + r() * 0.14)],
          [bx + bw * (0.18 + r() * 0.1), h - bh * (0.52 + r() * 0.14)],
          [bx + bw * (0.24 + r() * 0.1), h - bh * (0.88 + r() * 0.12)],
          [bx + bw * (0.58 + r() * 0.12), h - bh * (0.84 + r() * 0.12)],
          [bx + bw * (0.72 + r() * 0.08), h - bh * (0.54 + r() * 0.14)],
          [bx + bw * (0.88 + r() * 0.08), h - bh * (0.46 + r() * 0.12)],
          [bx + bw * 0.99, h + 4],
        ];
        g.save();
        g.beginPath();
        pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.closePath();

        const lg = g.createLinearGradient(bx, h - bh, bx + bw * 0.85, h);
        lg.addColorStop(0, "#a75b40");
        lg.addColorStop(0.42, "#5f3026");
        lg.addColorStop(1, "#2a1418");
        g.fillStyle = lg;
        g.fill();
        g.clip();

        // 顶部受暮天冷紫漫反射的台面
        g.fillStyle = "rgba(168, 108, 114, 0.34)";
        g.beginPath();
        g.moveTo(pts[2][0], pts[2][1]);
        g.lineTo(pts[3][0], pts[3][1]);
        g.lineTo(pts[4][0], pts[4][1]);
        g.lineTo(pts[5][0], pts[5][1]);
        g.lineTo(bx + bw * 0.48, h - bh * 0.56);
        g.closePath();
        g.fill();

        // 右侧受夕阳直射的暖橙岩面
        g.fillStyle = "rgba(246, 148, 88, 0.42)";
        g.beginPath();
        g.moveTo(pts[4][0], pts[4][1]);
        g.lineTo(pts[5][0], pts[5][1]);
        g.lineTo(pts[6][0], pts[6][1]);
        g.lineTo(pts[7][0], pts[7][1]);
        g.lineTo(bx + bw * 0.55, h);
        g.lineTo(bx + bw * 0.48, h - bh * 0.56);
        g.closePath();
        g.fill();

        // 水平砂岩沉积层理与凸出岩檐阴影
        for (let s = 1; s <= 7; s++) {
          const yy = h - bh * (0.12 * s) + (r() - 0.5) * 5;
          g.strokeStyle = s % 2 ? "rgba(28, 12, 14, 0.44)" : "rgba(255, 184, 126, 0.2)";
          g.lineWidth = 2.2 + r() * 1.4;
          g.beginPath();
          g.moveTo(bx, yy);
          g.lineTo(bx + bw * 0.5, yy + (r() - 0.5) * 7);
          g.lineTo(bx + bw, yy + (r() - 0.5) * 10);
          g.stroke();
        }
        // 岩石颗粒与风蚀孔隙
        for (let d = 0; d < 85; d++) {
          g.fillStyle = d % 2 ? "rgba(24, 10, 12, 0.36)" : "rgba(255, 198, 144, 0.24)";
          g.fillRect(bx + r() * bw, h - r() * bh, 2 + r() * 3.2, 1.5 + r() * 2);
        }
        // 垂直节理裂缝
        g.strokeStyle = "rgba(20, 9, 13, 0.55)";
        g.lineWidth = 2.2;
        g.beginPath();
        const cx1 = bx + bw * (0.44 + r() * 0.16);
        g.moveTo(cx1, h - bh * 0.85);
        g.lineTo(cx1 - 9, h - bh * 0.46);
        g.lineTo(cx1 + 5, h);
        g.stroke();

        // 岩脚沙砾掩埋过渡
        const fg = g.createLinearGradient(0, h - 22, 0, h);
        fg.addColorStop(0, "rgba(182, 110, 72, 0)");
        fg.addColorStop(1, "rgba(182, 110, 72, 0.58)");
        g.fillStyle = fg;
        g.fillRect(bx, h - 22, bw, 22);
        g.restore();

        // 夕阳背光金色亮脊线
        g.strokeStyle = "rgba(255, 208, 142, 0.68)";
        g.lineWidth = 2.4;
        g.beginPath();
        for (let k = 1; k <= 6; k++) {
          k === 1 ? g.moveTo(pts[k][0], pts[k][1]) : g.lineTo(pts[k][0], pts[k][1]);
        }
        g.stroke();
      }
    });
  }

  /** 荒漠灌木（鼠尾草 / 石炭酸灌木）：木质扭曲老枝 + 银灰绿叶簇 + 逆光暖毛边 */
  function desertBush(seed) {
    const r = U.rng(seed);
    const isCreosote = seed % 2 === 1;
    return sprite(240, 150, (g, w, h) => {
      const cx = w / 2;
      g.lineCap = "round";
      // 底层暗褐木质主枝
      for (let i = 0; i < 16; i++) {
        const a = -Math.PI / 2 + (r() - 0.5) * 1.9;
        const len = 36 + r() * 68;
        const x1 = cx + (r() - 0.5) * 26;
        const x2 = x1 + Math.cos(a) * len;
        const y2 = h + Math.sin(a) * len;
        g.strokeStyle = "#2b1c17";
        g.lineWidth = 2.6 + r() * 2.2;
        g.beginPath();
        g.moveTo(x1, h);
        g.quadraticCurveTo(x1 + Math.cos(a) * len * 0.45 + (r() - 0.5) * 12, h + Math.sin(a) * len * 0.55, x2, y2);
        g.stroke();
      }
      // 羽毛状叶簇（下暗上亮，顶端带逆光金边）
      const clusters = isCreosote ? 75 : 95;
      for (let i = 0; i < clusters; i++) {
        const ang = -Math.PI / 2 + (r() - 0.5) * 2.15;
        const dist = 24 + r() * 76;
        const px = cx + Math.cos(ang) * dist * 1.15;
        const py = h + Math.sin(ang) * dist * 0.92;
        const ht = 1 - Math.min(1, py / h); // 越高越亮
        if (isCreosote) {
          g.fillStyle = ht > 0.58 ? "rgba(182, 148, 76, 0.72)" : ht > 0.3 ? "rgba(74, 82, 46, 0.78)" : "rgba(38, 36, 26, 0.85)";
          g.beginPath();
          g.ellipse(px, py, 3.5 + r() * 4, 2 + r() * 2.5, ang, 0, Math.PI * 2);
          g.fill();
        } else {
          g.fillStyle = ht > 0.62 ? "rgba(218, 174, 118, 0.76)" : ht > 0.34 ? "rgba(112, 114, 92, 0.8)" : "rgba(52, 46, 44, 0.86)";
          g.beginPath();
          g.arc(px, py, 3 + r() * 5.2, 0, Math.PI * 2);
          g.fill();
        }
      }
    });
  }

  /** 木制电线杆：风化木纹 + 斜角铁撑 + 发光玻璃绝缘子 + 可选变压器 */
  function utilityPole(hasXfmr) {
    return sprite(170, 920, (g, w, h) => {
      const cx = w / 2;
      // 主木杆（带立木纹理和受光侧边）
      const pg = g.createLinearGradient(cx - 10, 0, cx + 10, 0);
      pg.addColorStop(0, "#1d1112");
      pg.addColorStop(0.55, "#422720");
      pg.addColorStop(0.86, "#9e5e3b");
      pg.addColorStop(1, "#e59a62");
      g.fillStyle = pg;
      g.fillRect(cx - 9, 26, 18, h - 26);

      // 纵木裂缝纹理
      g.strokeStyle = "rgba(16, 8, 10, 0.55)";
      g.lineWidth = 1.5;
      for (let y = 40; y < h; y += 68) {
        g.beginPath();
        g.moveTo(cx - 2, y);
        g.lineTo(cx - 1, y + 42);
        g.stroke();
      }

      // 金属斜撑支架
      g.strokeStyle = "#483a3b";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(cx - 38, 68);
      g.lineTo(cx, 102);
      g.lineTo(cx + 38, 68);
      g.stroke();

      // 双横担（背光木体 + 夕阳顶边）
      g.fillStyle = "#2b1b17";
      g.fillRect(10, 62, w - 20, 12);
      g.fillRect(26, 116, w - 52, 9);
      g.fillStyle = "rgba(255, 192, 132, 0.5)";
      g.fillRect(10, 62, w - 20, 3);
      g.fillRect(26, 116, w - 52, 2.5);

      // 4 个青绿玻璃绝缘子 + 夕阳高光
      [18, 48, w - 55, w - 25].forEach(ix => {
        g.fillStyle = "#3f6d6c";
        g.beginPath();
        g.roundRect(ix, 46, 9, 17, 3);
        g.fill();
        g.fillStyle = "rgba(255, 240, 198, 0.85)";
        g.fillRect(ix + 5, 48, 2.5, 9);
      });

      // 柱上式柱形变压器（间隔出现）
      if (hasXfmr) {
        const tx = cx + 10, ty = 148;
        const tg = g.createLinearGradient(tx, 0, tx + 34, 0);
        tg.addColorStop(0, "#2b282c");
        tg.addColorStop(0.7, "#514a4d");
        tg.addColorStop(1, "#c88664");
        g.fillStyle = tg;
        g.beginPath();
        g.roundRect(tx, ty, 34, 62, 5);
        g.fill();
        g.fillStyle = "#191518";
        g.fillRect(tx - 2, ty + 8, 38, 4);
        g.fillRect(tx - 2, ty + 48, 38, 4);
        g.fillStyle = "#7a8584";
        g.fillRect(tx + 8, ty - 12, 5, 12);
        g.fillRect(tx + 21, ty - 12, 5, 12);
      }
    });
  }

  /** 木栅栏桩（左侧荒漠牧场边界） */
  function ranchFencePost() {
    return sprite(46, 180, (g, w, h) => {
      const pg = g.createLinearGradient(14, 0, 32, 0);
      pg.addColorStop(0, "#241614");
      pg.addColorStop(0.65, "#4c3226");
      pg.addColorStop(1, "#bc7c52");
      g.fillStyle = pg;
      g.beginPath();
      g.moveTo(15, h);
      g.lineTo(15, 18);
      g.lineTo(24, 10);
      g.lineTo(31, 16);
      g.lineTo(31, h);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(255, 200, 142, 0.45)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(31, 16);
      g.lineTo(31, h);
      g.stroke();
    });
  }

  /** 公路反光路边小立柱 */
  function delineatorPost() {
    return sprite(44, 165, (g, w, h) => {
      const sg = g.createLinearGradient(14, 0, 30, 0);
      sg.addColorStop(0, "#8f847c");
      sg.addColorStop(0.65, "#dad1c4");
      sg.addColorStop(1, "#fff6e6");
      g.fillStyle = sg;
      g.fillRect(14, 10, 16, h - 10);
      g.fillStyle = "#d43326";
      g.fillRect(15, 22, 14, 20);
      g.fillStyle = "rgba(255, 232, 178, 0.8)";
      g.fillRect(24, 23, 4, 18);
    });
  }

  /** 黄色菱形弯道警示小牌（纯装饰路牌，比点子载体小得多） */
  function scenicWarningSign() {
    return sprite(130, 260, (g, w, h) => {
      g.fillStyle = "#3f3835";
      g.fillRect(w / 2 - 4, 96, 8, h - 96);
      g.fillStyle = "#968578";
      g.fillRect(w / 2 + 1, 96, 3, h - 96);
      g.save();
      g.translate(w / 2, 64);
      g.rotate(Math.PI / 4);
      g.fillStyle = "#c98b24";
      g.beginPath();
      g.roundRect(-38, -38, 76, 76, 7);
      g.fill();
      g.strokeStyle = "#221a14";
      g.lineWidth = 4;
      g.beginPath();
      g.roundRect(-32, -32, 64, 64, 5);
      g.stroke();
      g.restore();
      // 弯道箭头
      g.strokeStyle = "#221a14";
      g.lineWidth = 5;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(w / 2 - 8, 86);
      g.quadraticCurveTo(w / 2 - 8, 58, w / 2 + 10, 48);
      g.stroke();
    });
  }

  /** 逐像素生成的透视荒漠风纹、碎石滩与干涸碱土地面贴花 */
  function sandDecal(seed) {
    const r = U.rng(seed);
    return sprite(280, 84, (g, w, h) => {
      const img = g.createImageData(w, h);
      const data = img.data;
      const mode = seed % 3; // 0: 高对比风蚀沙纹, 1: 砂砾碎石群, 2: 干涸龟裂土块
      const ox = (r() * 200) | 0, oy = (r() * 200) | 0;
      for (let y = 0; y < h; y++) {
        const ny = (y / h) * 2 - 1;
        for (let x = 0; x < w; x++) {
          const nx = (x / w) * 2 - 1;
          const dist = nx * nx * 0.90 + ny * ny * 1.12;
          if (dist >= 1) continue;
          const edge = Math.pow(1 - dist, 1.25);
          const n = tileNoise(x * 0.65 + ox, y * 1.9 + oy);
          const grit = tileGrit(x * 2 + ox, y * 2 + oy);
          const idx = (y * w + x) * 4;
          if (mode === 0) {
            const wave = Math.sin(y * 0.56 + n * 8.4);
            const isCrest = wave > 0.08;
            data[idx] = isCrest ? 248 : 88;
            data[idx + 1] = isCrest ? 168 : 44;
            data[idx + 2] = isCrest ? 108 : 34;
            data[idx + 3] = Math.min(255, Math.abs(wave) * edge * 165);
          } else if (mode === 1) {
            const pebble = grit > 0.78 ? 1 : (n > 0.52 ? 0.42 : 0);
            const warm = grit > 0.9;
            data[idx] = warm ? 236 : 74;
            data[idx + 1] = warm ? 156 : 40;
            data[idx + 2] = warm ? 104 : 34;
            data[idx + 3] = Math.min(255, pebble * edge * 195);
          } else {
            const crack = Math.abs(tileNoise(x * 1.1 + ox, y * 2.2 + oy) - 0.5);
            const line = crack < 0.048 ? (1 - crack / 0.048) : 0;
            if (line > 0.1) {
              data[idx] = 68;
              data[idx + 1] = 36;
              data[idx + 2] = 30;
              data[idx + 3] = Math.min(255, line * edge * 168);
            } else {
              const patch = Math.max(0, n - 0.36) * 1.6;
              data[idx] = 222;
              data[idx + 1] = 152;
              data[idx + 2] = 100;
              data[idx + 3] = Math.min(255, patch * edge * 110);
            }
          }
        }
      }
      g.putImageData(img, 0, 0);
    });
  }

  /** 荒漠散落碎石块群（棱面岩块 + 夕阳暖顶 + 沙脚过渡） */
  function smallRock(seed) {
    const r = U.rng(seed);
    return sprite(180, 105, (g, w, h) => {
      const count = 2 + ((r() * 3) | 0);
      for (let i = 0; i < count; i++) {
        const bw = 36 + r() * 54;
        const bh = 22 + r() * 36;
        const bx = 18 + i * (w * 0.24) + (r() - 0.5) * 18;
        const pts = [
          [bx, h + 2],
          [bx + bw * 0.14, h - bh * (0.58 + r() * 0.25)],
          [bx + bw * 0.45, h - bh],
          [bx + bw * 0.78, h - bh * (0.68 + r() * 0.22)],
          [bx + bw, h + 2],
        ];
        g.save();
        g.beginPath();
        pts.forEach(([px, py], k) => (k ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.closePath();
        const lg = g.createLinearGradient(bx, h - bh, bx + bw, h);
        lg.addColorStop(0, "#502821");
        lg.addColorStop(0.55, "#874835");
        lg.addColorStop(1, "#c2734d");
        g.fillStyle = lg;
        g.fill();
        g.clip();
        g.fillStyle = "rgba(255, 192, 134, 0.38)";
        g.beginPath();
        g.moveTo(pts[2][0], pts[2][1]);
        g.lineTo(pts[3][0], pts[3][1]);
        g.lineTo(pts[4][0], pts[4][1]);
        g.lineTo(bx + bw * 0.52, h);
        g.closePath();
        g.fill();
        for (let d = 0; d < 18; d++) {
          g.fillStyle = d % 2 ? "rgba(24, 10, 12, 0.34)" : "rgba(255, 206, 154, 0.25)";
          g.fillRect(bx + r() * bw, h - r() * bh, 2 + r() * 2, 1.5);
        }
        g.restore();
        g.strokeStyle = "rgba(255, 212, 148, 0.6)";
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(pts[1][0], pts[1][1]);
        g.lineTo(pts[2][0], pts[2][1]);
        g.lineTo(pts[3][0], pts[3][1]);
        g.stroke();
      }
    });
  }

  /** 金黄干荒草丛（随风摇曳的荒漠茅草簇） */
  function dryGrass(seed) {
    const r = U.rng(seed);
    return sprite(160, 130, (g, w, h) => {
      const cx = w / 2;
      g.lineCap = "round";
      const blades = 22 + ((r() * 10) | 0);
      for (let i = 0; i < blades; i++) {
        const t = i / blades;
        const lean = (t - 0.5) * 1.95 + (r() - 0.5) * 0.35;
        const len = 38 + r() * 68;
        const x0 = cx + (r() - 0.5) * 28;
        const x2 = x0 + Math.sin(lean) * len;
        const y2 = h - Math.cos(lean * 0.72) * len;
        const cpX = x0 + Math.sin(lean) * len * 0.45;
        const cpY = h - len * 0.62;
        const grad = g.createLinearGradient(x0, h, x2, y2);
        grad.addColorStop(0, "#2f1e15");
        grad.addColorStop(0.55, "#875f35");
        grad.addColorStop(1, i % 3 === 0 ? "#ffd48c" : "#cf9452");
        g.strokeStyle = grad;
        g.lineWidth = 1.8 + r() * 1.8;
        g.beginPath();
        g.moveTo(x0, h + 2);
        g.quadraticCurveTo(cpX, cpY, x2, y2);
        g.stroke();
      }
    });
  }

  /** 逐像素预烘焙粗糙沥青路面骨料贴图（4 张无缝变化条带） */
  function makeRoadTex(seed) {
    const r = U.rng(seed);
    return sprite(512, 64, (g, w, h) => {
      const img = g.createImageData(w, h);
      const data = img.data;
      const ox = (r() * 200) | 0, oy = (r() * 200) | 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const u = x / w;
          const grit = tileGrit(x * 1.5 + ox, y * 2.1 + oy);
          const n = tileNoise(x * 0.42 + ox, y * 1.2 + oy);
          const idx = (y * w + x) * 4;
          // 粗骨料颗粒与晒白微石粒，中央和轮胎区略带橡胶磨光
          const wheel = Math.exp(-(((Math.abs(u - 0.5) - 0.22) * 8.5) ** 2));
          if (grit > 0.72) {
            const light = grit > 0.87;
            data[idx] = light ? 174 : 14;
            data[idx + 1] = light ? 136 : 10;
            data[idx + 2] = light ? 124 : 13;
            data[idx + 3] = light ? 96 : 105;
          } else if (n > 0.60 || n < 0.36) {
            const up = n > 0.60;
            data[idx] = up ? 126 : 20;
            data[idx + 1] = up ? 94 : 15;
            data[idx + 2] = up ? 88 : 18;
            data[idx + 3] = Math.round(42 + wheel * 20);
          }
        }
      }
      g.putImageData(img, 0, 0);
    });
  }

  /** 偶发彩蛋 1：立体缠绕风滚草贴图（粗实枯枝结构 + 内暗核心 + 夕阳金边外枝，路面和沙地皆醒目） */
  function makeTumbleweed() {
    const r = U.rng(606);
    return sprite(180, 180, (g, w, h) => {
      const cx = w / 2, cy = h / 2;
      g.lineCap = "round";
      // 柔和内部暗团底影，增强立体厚度
      const coreG = g.createRadialGradient(cx, cy, 10, cx, cy, 74);
      coreG.addColorStop(0, "rgba(44, 24, 14, 0.72)");
      coreG.addColorStop(0.6, "rgba(96, 58, 32, 0.36)");
      coreG.addColorStop(1, "rgba(180, 120, 66, 0)");
      g.fillStyle = coreG;
      g.beginPath();
      g.arc(cx, cy, 74, 0, Math.PI * 2);
      g.fill();

      // 3 层粗实干枯枝条缠绕成球
      for (let tier = 0; tier < 3; tier++) {
        const count = tier === 0 ? 52 : tier === 1 ? 74 : 60;
        const maxR = tier === 0 ? 56 : tier === 1 ? 72 : 82;
        for (let i = 0; i < count; i++) {
          const a1 = r() * Math.PI * 2;
          const a2 = a1 + (r() - 0.5) * 2.1 + 0.85;
          const r1 = (0.18 + r() * 0.78) * maxR;
          const r2 = (0.38 + r() * 0.62) * maxR;
          const x1 = cx + Math.cos(a1) * r1, y1 = cy + Math.sin(a1) * r1;
          const x2 = cx + Math.cos(a2) * r2, y2 = cy + Math.sin(a2) * r2;
          const cpx = cx + Math.cos((a1 + a2) * 0.5) * maxR * (0.45 + r() * 0.68);
          const cpy = cy + Math.sin((a1 + a2) * 0.5) * maxR * (0.45 + r() * 0.68);
          if (tier === 0) g.strokeStyle = "rgba(42, 22, 14, 0.92)";
          else if (tier === 1) g.strokeStyle = i % 2 ? "rgba(154, 102, 58, 0.92)" : "rgba(104, 62, 34, 0.92)";
          else g.strokeStyle = y1 < cy + 16 ? "rgba(255, 214, 138, 0.96)" : "rgba(196, 136, 78, 0.88)";
          g.lineWidth = tier === 0 ? 4.4 : tier === 1 ? 3.4 : 2.6;
          g.beginPath();
          g.moveTo(x1, y1);
          g.quadraticCurveTo(cpx, cpy, x2, y2);
          g.stroke();
        }
      }
    });
  }

  /** 偶发彩蛋 2：高速冲刺走鹃身体贴图（明快高对比羽色 + 炸毛头冠 + 上翘长尾） */
  function makeRoadrunnerBody() {
    return sprite(240, 140, (g) => {
      // 上翘长尾羽
      g.fillStyle = "#261c22";
      g.beginPath();
      g.moveTo(86, 82);
      g.quadraticCurveTo(40, 64, 6, 34);
      g.lineTo(16, 28);
      g.quadraticCurveTo(54, 52, 92, 72);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(255, 216, 148, 0.88)";
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(14, 32);
      g.quadraticCurveTo(54, 54, 92, 74);
      g.stroke();
      g.fillStyle = "#fff1da";
      g.beginPath();
      g.ellipse(12, 33, 8.5, 3.8, -0.5, 0, Math.PI * 2);
      g.fill();

      // 流线型俯冲躯干（深蓝褐背羽 + 奶油白腹部对比）
      const bg = g.createLinearGradient(96, 62, 136, 102);
      bg.addColorStop(0, "#382f38");
      bg.addColorStop(0.52, "#735849");
      bg.addColorStop(0.72, "#f3ddc0");
      bg.addColorStop(1, "#e2c39c");
      g.fillStyle = bg;
      g.beginPath();
      g.ellipse(126, 82, 44, 19, -0.08, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(255, 232, 196, 0.55)";
      g.lineWidth = 2.2;
      for (let i = 0; i < 6; i++) {
        g.beginPath();
        g.moveTo(96 + i * 9, 73);
        g.lineTo(107 + i * 9, 82);
        g.stroke();
      }

      // 前倾长颈与炸毛头冠
      g.strokeStyle = "#7e6354";
      g.lineWidth = 12;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(160, 74);
      g.quadraticCurveTo(176, 52, 188, 42);
      g.stroke();
      g.fillStyle = "#4c3934";
      g.beginPath();
      g.ellipse(192, 40, 14, 10.5, 0.1, 0, Math.PI * 2);
      g.fill();
      // 炸起羽毛头冠
      g.strokeStyle = "#22181d";
      g.lineWidth = 3.4;
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.moveTo(186 - k * 2, 32);
        g.lineTo(170 - k * 3.5, 17 + k * 3.5);
        g.stroke();
      }
      // 锐利尖喙
      g.fillStyle = "#2d2320";
      g.beginPath();
      g.moveTo(202, 36);
      g.lineTo(230, 43);
      g.lineTo(201, 45);
      g.closePath();
      g.fill();
      // 机灵眼睛 + 眼周青色斑
      g.fillStyle = "#5cb4d4";
      g.beginPath();
      g.arc(193, 39, 4.6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#110a0a";
      g.beginPath();
      g.arc(195, 39, 2.3, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#fff5e0";
      g.beginPath();
      g.arc(195.8, 38.2, 1, 0, Math.PI * 2);
      g.fill();
      // 逆光金边
      g.strokeStyle = "rgba(255, 222, 154, 0.88)";
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(92, 66);
      g.quadraticCurveTo(134, 60, 168, 66);
      g.stroke();
    });
  }

  // ---------------------------------------------------------------- 野牛与鸵鸟牛仔：2 倍分辨率艺术级分部图集
  function buildAnimalParts() {
    if (IMG.bisonHind) return;

    // 1A. 美洲野牛后躯（短毛顺滑，髋骨轮廓分明，与毛茸前躯形成强烈对比）
    IMG.bisonHind = sprite(280, 260, (g) => {
      const r = U.rng(305);
      const sil = () => {
        g.beginPath();
        g.moveTo(48, 126);
        g.quadraticCurveTo(58, 72, 124, 62);
        g.quadraticCurveTo(188, 56, 246, 52);
        g.lineTo(246, 178);
        g.quadraticCurveTo(186, 186, 134, 178);
        g.quadraticCurveTo(86, 184, 56, 158);
        g.closePath();
      };
      const bg = g.createLinearGradient(50, 54, 240, 184);
      bg.addColorStop(0, "#4a2a1e");
      bg.addColorStop(0.55, "#2d1712");
      bg.addColorStop(1, "#180b0a");
      g.fillStyle = bg;
      sil();
      g.fill();
      g.save();
      sil();
      g.clip();
      // 短毛质感细斜笔触
      for (let i = 0; i < 95; i++) {
        const px = 54 + r() * 190, py = 58 + r() * 120;
        g.strokeStyle = py < 100 ? "rgba(136, 82, 48, 0.34)" : "rgba(20, 10, 9, 0.45)";
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px - 8, py + 4);
        g.stroke();
      }
      g.restore();
      // 后臀背脊夕阳金边
      g.strokeStyle = "rgba(255, 202, 132, 0.68)";
      g.lineWidth = 2.8;
      g.beginPath();
      g.moveTo(52, 114);
      g.quadraticCurveTo(78, 66, 154, 60);
      g.lineTo(242, 53);
      g.stroke();
    });

    // 1B. 美洲野牛前躯（高耸厚重肩峰 + 披肩蓬松长毛 + 锯齿长毛边界 + 前腿厚毛裤）
    IMG.bisonFore = sprite(360, 320, (g) => {
      const r = U.rng(311);
      const sil = () => {
        g.beginPath();
        g.moveTo(74, 72); // 背腰衔接点
        g.quadraticCurveTo(126, 20, 198, 22); // 高耸肩峰顶
        g.quadraticCurveTo(256, 24, 294, 76); // 粗壮斜颈下滑
        g.quadraticCurveTo(318, 128, 304, 194); // 厚胸膛前缘
        g.quadraticCurveTo(286, 244, 246, 250); // 前胸垂毛裤
        g.quadraticCurveTo(208, 254, 184, 224);
        g.quadraticCurveTo(148, 224, 102, 204);
        // 锯齿状长毛披肩边界（前长后短的分界）
        g.lineTo(88, 184);
        g.lineTo(106, 162);
        g.lineTo(80, 136);
        g.lineTo(102, 110);
        g.closePath();
      };
      const fg = g.createLinearGradient(80, 20, 300, 245);
      fg.addColorStop(0, "#6d3a24");
      fg.addColorStop(0.35, "#422116");
      fg.addColorStop(0.75, "#26120e");
      fg.addColorStop(1, "#150908");
      g.fillStyle = fg;
      sil();
      g.fill();

      g.save();
      sil();
      g.clip();
      const humpGlow = g.createRadialGradient(196, 56, 12, 190, 108, 145);
      humpGlow.addColorStop(0, "rgba(218, 134, 74, 0.72)");
      humpGlow.addColorStop(0.55, "rgba(112, 58, 34, 0.35)");
      humpGlow.addColorStop(1, "rgba(24, 10, 10, 0)");
      g.fillStyle = humpGlow;
      g.fillRect(0, 0, 360, 320);

      // 层层垂挂的蓬松厚实长毛锁片
      for (let i = 0; i < 310; i++) {
        const px = 80 + r() * 230;
        const py = 24 + r() * 220;
        const topness = 1 - Math.min(1, (py - 24) / 195);
        g.fillStyle = topness > 0.72
          ? `rgba(214, 140, 78, ${0.42 + r() * 0.28})`
          : topness > 0.42
            ? `rgba(98, 52, 32, ${0.56 + r() * 0.25})`
            : `rgba(26, 13, 11, ${0.72 + r() * 0.22})`;
        g.beginPath();
        g.ellipse(px, py, 4.5 + r() * 5, 13 + r() * 14, 0.14 + (r() - 0.5) * 0.28, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      // 逆光金色绒毛轮廓边（紧贴肩峰轮廓内部与边缘，无浮空毛刺线段）
      g.strokeStyle = "rgba(255, 214, 142, 0.88)";
      g.lineWidth = 3.4;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(76, 72);
      g.quadraticCurveTo(126, 20, 198, 22);
      g.quadraticCurveTo(256, 24, 294, 76);
      g.stroke();
      g.strokeStyle = "rgba(255, 232, 182, 0.42)";
      g.lineWidth = 6.5;
      g.beginPath();
      g.moveTo(118, 42);
      g.quadraticCurveTo(188, 22, 256, 44);
      g.stroke();
    });

    // 1C. 侧面低垂巨首（肩峰前方下垂，明显与躯干分离）
    IMG.bisonHeadSide = sprite(240, 240, (g) => {
      const r = U.rng(319);
      const headSil = () => {
        g.beginPath();
        g.moveTo(46, 86);
        g.quadraticCurveTo(88, 36, 156, 56); // 庞大额顶卷毛帽
        g.quadraticCurveTo(192, 68, 198, 118); // 宽鼻梁
        g.quadraticCurveTo(198, 152, 174, 164); // 厚吻
        g.quadraticCurveTo(148, 178, 118, 176); // 下颌
        g.quadraticCurveTo(84, 172, 52, 148);
        g.closePath();
      };
      const hg = g.createLinearGradient(50, 44, 195, 172);
      hg.addColorStop(0, "#3a1e15");
      hg.addColorStop(0.55, "#23110e");
      hg.addColorStop(1, "#130807");
      g.fillStyle = hg;
      headSil();
      g.fill();

      g.save();
      headSil();
      g.clip();
      for (let i = 0; i < 110; i++) {
        const px = 48 + r() * 145, py = 46 + r() * 124;
        g.fillStyle = py < 95 ? "rgba(138, 76, 44, 0.52)" : "rgba(22, 10, 9, 0.85)";
        g.beginPath();
        g.arc(px, py, 5 + r() * 7, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      // 弯角（粗壮根部向上向前优雅弯曲）
      g.lineCap = "round";
      g.strokeStyle = "#dfd0b6";
      g.lineWidth = 10.5;
      g.beginPath();
      g.moveTo(118, 86);
      g.quadraticCurveTo(154, 54, 134, 28);
      g.stroke();
      g.strokeStyle = "#1b1412";
      g.lineWidth = 6.5;
      g.beginPath();
      g.moveTo(142, 48);
      g.quadraticCurveTo(144, 34, 132, 26);
      g.stroke();
      g.strokeStyle = "rgba(255, 224, 168, 0.72)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(122, 82);
      g.quadraticCurveTo(148, 56, 138, 36);
      g.stroke();

      // 暗亮有神的牛眼 + 眉骨毛
      g.fillStyle = "#080405";
      g.beginPath();
      g.arc(154, 106, 5.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#ffdfb8";
      g.beginPath();
      g.arc(155.5, 104, 1.8, 0, Math.PI * 2);
      g.fill();

      // 湿润黑鼻吻
      g.fillStyle = "#100809";
      g.beginPath();
      g.ellipse(188, 142, 13, 10, 0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(255, 206, 174, 0.34)";
      g.beginPath();
      g.arc(191, 137, 3.6, 0, Math.PI * 2);
      g.fill();

      // 胡须一样的颌下长毛（明显垂髯）
      g.fillStyle = "#180c0a";
      g.beginPath();
      g.moveTo(118, 168);
      g.quadraticCurveTo(128, 218, 142, 226);
      g.quadraticCurveTo(156, 212, 152, 166);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(182, 114, 68, 0.5)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(148, 170);
      g.quadraticCurveTo(150, 204, 142, 222);
      g.stroke();

      // 额顶逆光金边
      g.strokeStyle = "rgba(255, 212, 142, 0.78)";
      g.lineWidth = 2.8;
      g.beginPath();
      g.moveTo(64, 72);
      g.quadraticCurveTo(114, 38, 162, 60);
      g.stroke();
    });

    // 1D. 扭头盯着你的 3/4 正面大头颅（不含动态下颌/眼睛/草，便于每帧咀嚼眨眼动画）
    IMG.bisonHeadFrontCrown = sprite(240, 240, (g) => {
      const r = U.rng(333);
      // 双耳
      for (const side of [-1, 1]) {
        g.fillStyle = "#2b1612";
        g.beginPath();
        g.ellipse(120 + side * 66, 98, 16, 8.5, side * 0.3, 0, Math.PI * 2);
        g.fill();
      }
      // 宽厚蓬松额头与下颌厚绒毛颈圈（融入前胸无生硬圆底缝）
      const sil = () => {
        g.beginPath();
        g.moveTo(52, 112);
        g.quadraticCurveTo(46, 44, 120, 36);
        g.quadraticCurveTo(194, 44, 188, 112);
        g.quadraticCurveTo(186, 152, 158, 174);
        g.quadraticCurveTo(120, 190, 82, 174);
        g.quadraticCurveTo(54, 152, 52, 112);
        g.closePath();
      };
      const hg = g.createRadialGradient(120, 74, 14, 120, 104, 88);
      hg.addColorStop(0, "#6e3b24");
      hg.addColorStop(0.55, "#331913");
      hg.addColorStop(1, "#160a09");
      g.fillStyle = hg;
      sil();
      g.fill();

      g.save();
      sil();
      g.clip();
      for (let i = 0; i < 130; i++) {
        const px = 56 + r() * 128, py = 40 + r() * 120;
        g.fillStyle = py < 88 ? "rgba(154, 88, 48, 0.56)" : "rgba(22, 10, 9, 0.86)";
        g.beginPath();
        g.arc(px, py, 5 + r() * 7.5, 0, Math.PI * 2);
        g.fill();
      }
      // 眼眶周围略受夕阳余晖照亮的暖棕毛眉/颊绒，使呆萌眼神更清晰立体
      for (const side of [-1, 1]) {
        const eg = g.createRadialGradient(120 + side * 34, 108, 2, 120 + side * 34, 108, 24);
        eg.addColorStop(0, "rgba(158, 92, 50, 0.62)");
        eg.addColorStop(1, "rgba(62, 30, 20, 0)");
        g.fillStyle = eg;
        g.fillRect(50, 80, 140, 62);
      }
      g.restore();

      // 对称双弯角
      for (const side of [-1, 1]) {
        g.lineCap = "round";
        g.strokeStyle = "#dfd0b6";
        g.lineWidth = 10;
        g.beginPath();
        g.moveTo(120 + side * 52, 82);
        g.quadraticCurveTo(120 + side * 96, 62, 120 + side * 76, 26);
        g.stroke();
        g.strokeStyle = "#1b1412";
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(120 + side * 83, 46);
        g.quadraticCurveTo(120 + side * 84, 34, 120 + side * 75, 25);
        g.stroke();
        g.strokeStyle = "rgba(255, 224, 168, 0.72)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(120 + side * 56, 78);
        g.quadraticCurveTo(120 + side * 90, 58, 120 + side * 78, 32);
        g.stroke();
      }

      // 额顶金边
      g.strokeStyle = "rgba(255, 214, 144, 0.85)";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(64, 72);
      g.quadraticCurveTo(120, 34, 176, 72);
      g.stroke();
    });

    // 2A. 鸵鸟张开远侧翅膀（高扬维持奔跑平衡，圆润层叠黑覆羽 + 舒展奶白飞羽扇 + 夕阳金边）
    IMG.ostrichWingFar = sprite(440, 340, (g) => {
      g.scale(2, 2);
      const r = U.rng(401);
      // 远侧张开的奶白圆润飞羽扇（层叠展开，无细碎尖刺）
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const a = -1.35 + t * 0.88;
        const len = 54 + Math.sin(t * Math.PI) * 18;
        const bx = 54 + Math.cos(a) * len * 0.56;
        const by = 122 + Math.sin(a) * len * 0.56;
        g.fillStyle = i % 2 ? "#f8efe2" : "#e0d0bc";
        g.beginPath();
        g.ellipse(bx, by, len * 0.5, 11, a, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(136, 106, 92, 0.28)";
        g.lineWidth = 0.85;
        g.stroke();
      }
      // 中层与肩部深炭黑蓬松覆羽（贴合扇形展开）
      for (let i = 0; i < 12; i++) {
        const t = i / 11;
        const a = -1.28 + t * 0.82;
        const px = 48 + Math.cos(a) * (18 + (i % 3) * 7);
        const py = 124 + Math.sin(a) * (18 + (i % 3) * 7);
        g.fillStyle = i % 2 ? "#21191d" : "#382a2c";
        g.beginPath();
        g.ellipse(px, py, 14 + r() * 4, 8 + r() * 2.5, a + 0.15, 0, Math.PI * 2);
        g.fill();
      }
      // 沿远翼最外上缘柔顺勾勒夕阳轮廓金边
      g.strokeStyle = "rgba(255, 224, 168, 0.82)";
      g.lineWidth = 2.0;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(42, 114);
      g.quadraticCurveTo(54, 72, 74, 46);
      g.stroke();
    });

    // 2B. 鸵鸟蓬松黑白羽毛躯干（层次绒羽 + 奶白大尾扇 + 腿根绒毛裙 + 人才紫鞍毯与西部皮鞍）
    IMG.ostrichBody = sprite(680, 480, (g) => {
      g.scale(2, 2);
      const r = U.rng(407);
      // 1. 蓬松卷曲的奶白与浅棕多层尾羽扇
      for (let i = 0; i < 20; i++) {
        const t = i / 19;
        const ang = -0.62 + t * 1.48;
        const len = 46 + Math.sin(t * Math.PI) * 20 + (i % 3) * 6;
        g.fillStyle = i < 7 ? "#cbb098" : (i % 2 ? "#f9f1e5" : "#e5d4c0");
        g.beginPath();
        g.ellipse(62 - Math.cos(ang) * 24, 108 + Math.sin(ang) * 22, len * 0.56, 10.5, ang, 0, Math.PI * 2);
        g.fill();
      }
      // 尾羽精细羽片纹理与上缘金边
      g.strokeStyle = "rgba(154, 122, 102, 0.32)";
      g.lineWidth = 0.9;
      for (let i = 0; i < 8; i++) {
        const ang = -0.45 + (i / 7) * 1.1;
        g.beginPath();
        g.moveTo(64, 110);
        g.quadraticCurveTo(38, 102 + ang * 20, 18 + Math.abs(ang) * 14, 106 + Math.sin(ang) * 34);
        g.stroke();
      }
      g.strokeStyle = "rgba(255, 226, 174, 0.86)";
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(20, 88);
      g.quadraticCurveTo(48, 66, 82, 74);
      g.stroke();

      // 2. 蓬松带绒羽锯齿起伏的躯干剪影（深炭黑-暖褐背羽 + 奶白底绒对比）
      const sil = () => {
        g.beginPath();
        g.moveTo(86, 114);
        g.quadraticCurveTo(96, 74, 146, 66);
        g.quadraticCurveTo(188, 60, 234, 70);
        g.quadraticCurveTo(266, 80, 274, 118);
        g.quadraticCurveTo(276, 156, 246, 178);
        g.quadraticCurveTo(208, 196, 166, 194);
        g.quadraticCurveTo(122, 194, 94, 164);
        g.quadraticCurveTo(80, 140, 86, 114);
        g.closePath();
      };
      const bg = g.createRadialGradient(188, 86, 14, 178, 128, 104);
      bg.addColorStop(0, "#5e433a");
      bg.addColorStop(0.45, "#2b2024");
      bg.addColorStop(0.82, "#191317");
      bg.addColorStop(1, "#100b0f");
      g.fillStyle = bg;
      sil();
      g.fill();

      // 躯干内部多层黑白羽毛质感（背覆夕阳暖褐羽，腹部与尾基露蓬松白绒）
      g.save();
      sil();
      g.clip();
      for (let i = 0; i < 240; i++) {
        const px = 86 + r() * 188;
        const py = 66 + r() * 126;
        const isTop = py < 104;
        const isBelly = py > 166 || (px < 116 && py > 140);
        if (isBelly && r() < 0.54) {
          g.fillStyle = `rgba(236, 224, 210, ${0.34 + r() * 0.34})`;
        } else if (isTop) {
          g.fillStyle = `rgba(142, 98, 72, ${0.36 + r() * 0.28})`;
        } else {
          g.fillStyle = r() < 0.5 ? "rgba(22, 16, 20, 0.72)" : "rgba(64, 50, 52, 0.52)";
        }
        g.beginPath();
        g.ellipse(px, py, 11 + r() * 9, 5.2 + r() * 4.2, (r() - 0.5) * 0.42, 0, Math.PI * 2);
        g.fill();
      }
      // 柔和弯月形羽片亮缘增加蓬松层次
      g.strokeStyle = "rgba(186, 152, 134, 0.24)";
      g.lineWidth = 1.1;
      for (let i = 0; i < 42; i++) {
        const fx = 100 + r() * 150, fy = 78 + r() * 88;
        g.beginPath();
        g.arc(fx, fy, 7 + r() * 5, 0.2, 1.9);
        g.stroke();
      }
      // 胸前蓬松奶白毛领圈
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? "rgba(244, 232, 218, 0.72)" : "rgba(210, 194, 178, 0.62)";
        g.beginPath();
        g.ellipse(252 + (r() - 0.5) * 14, 102 + i * 4.5, 13, 8, 0.25, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();

      // 躯干外缘蓬松毛团（打破几何椭圆边缘，真羽毛绒感）
      for (let i = 0; i < 16; i++) {
        const ang = 0.5 + (i / 15) * 2.1;
        const tx = 176 + Math.cos(ang) * 90;
        const ty = 132 + Math.sin(ang) * 60;
        g.fillStyle = i < 3 || i > 12 ? "#e3d4c2" : (i % 2 ? "#241b1f" : "#3a2d30");
        g.beginPath();
        g.ellipse(tx, ty, 11, 7, ang + 0.6, 0, Math.PI * 2);
        g.fill();
      }

      // 3. 腿根蓬松黑白羽毛裤裙（修长鳞片双腿自然从绒羽里长出）
      for (let i = 0; i < 9; i++) {
        const fx = 142 + i * 8.2;
        const fy = 178 + Math.sin(i * 1.3) * 5;
        g.fillStyle = i % 3 === 0 ? "#dfd0be" : (i % 2 ? "#251c1f" : "#3d2f32");
        g.beginPath();
        g.ellipse(fx, fy, 11.5, 14.5, (i - 4) * 0.09, 0, Math.PI * 2);
        g.fill();
      }

      // 背脊与胸口夕阳轮廓金边
      g.strokeStyle = "rgba(255, 216, 148, 0.85)";
      g.lineWidth = 2.4;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(94, 78);
      g.quadraticCurveTo(174, 54, 256, 82);
      g.stroke();

      // 4. 人才紫镶边西部小鞍毯 + 立体皮鞍 + 胸前紫饰带
      g.strokeStyle = "#4d281a";
      g.lineWidth = 4.5;
      g.beginPath();
      g.moveTo(196, 84);
      g.quadraticCurveTo(234, 96, 260, 122);
      g.stroke();
      g.fillStyle = "#b89cff";
      g.beginPath();
      g.arc(236, 102, 4.2, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = "#3f225c";
      g.beginPath();
      g.moveTo(136, 66);
      g.quadraticCurveTo(174, 72, 212, 66);
      g.lineTo(208, 104);
      g.quadraticCurveTo(172, 110, 132, 98);
      g.closePath();
      g.fill();
      g.strokeStyle = "#8a68db";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(138, 92);
      g.quadraticCurveTo(172, 102, 204, 96);
      g.stroke();
      g.strokeStyle = "#b89cff";
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(136, 66);
      g.quadraticCurveTo(174, 72, 212, 66);
      g.lineTo(208, 104);
      g.quadraticCurveTo(172, 110, 132, 98);
      g.closePath();
      g.stroke();

      // 立体鞍座与前鞍桥（horn）
      const sd = g.createLinearGradient(140, 54, 206, 98);
      sd.addColorStop(0, "#7c4228");
      sd.addColorStop(0.55, "#542919");
      sd.addColorStop(1, "#32160e");
      g.fillStyle = sd;
      g.beginPath();
      g.moveTo(142, 62);
      g.quadraticCurveTo(174, 77, 204, 61);
      g.lineTo(212, 68);
      g.quadraticCurveTo(204, 93, 186, 99);
      g.lineTo(150, 96);
      g.closePath();
      g.fill();
      g.fillStyle = "#8b4b2d";
      g.beginPath();
      g.arc(204, 57, 5.2, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(255, 214, 152, 0.72)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(204, 57, 4.6, -2.5, -0.3);
      g.stroke();
    });

    // 2C. 鸵鸟张开平衡的近侧大翅膀（舒展后扬、黑白羽片根根分明且有透空层次，明显区别于尾羽）
    IMG.ostrichWingNear = sprite(560, 380, (g) => {
      g.scale(2, 2);
      const r = U.rng(413);
      // 外圈明显分瓣、微向上扬散开的奶白长飞羽（留出黑褐色羽隙增强张开感）
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const a = 0.06 - t * 0.72;
        const len = 74 + Math.sin(t * Math.PI) * 22;
        const cx = 198 - Math.cos(-a) * len * 0.72;
        const cy = 50 + Math.sin(-a) * len * 0.54;
        g.fillStyle = i % 2 ? "#fcf5eb" : "#e2cfba";
        g.beginPath();
        g.ellipse(cx, cy, len * 0.48, 8.2, -a * 0.85 - 0.08, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(110, 82, 68, 0.36)";
        g.lineWidth = 0.9;
        g.beginPath();
        g.moveTo(194, 52);
        g.lineTo(198 - Math.cos(-a) * len * 1.08, 50 + Math.sin(-a) * len * 0.84);
        g.stroke();
      }
      // 中层黑褐叠瓦次级覆羽（强化黑白羽毛对比）
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const a = 0.08 - t * 0.68;
        const len = 50 + Math.sin(t * Math.PI) * 14;
        const cx = 200 - Math.cos(-a) * len * 0.54;
        const cy = 50 + Math.sin(-a) * len * 0.44;
        g.fillStyle = i % 2 ? "#322528" : "#1c1418";
        g.beginPath();
        g.ellipse(cx, cy, len * 0.45, 8.8, -a * 0.82, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(222, 200, 182, 0.28)";
        g.lineWidth = 1.0;
        g.stroke();
      }
      // 翼肩黑绒羽垫
      for (let i = 0; i < 12; i++) {
        const px = 158 + r() * 54;
        const py = 33 + r() * 26;
        g.fillStyle = i % 2 ? "#181115" : "#423030";
        g.beginPath();
        g.ellipse(px, py, 12, 6.2, -0.25, 0, Math.PI * 2);
        g.fill();
      }
      // 近翼上缘明显夕阳轮廓金边（延长勾勒张开翼脊）
      g.strokeStyle = "rgba(255, 222, 156, 0.92)";
      g.lineWidth = 2.4;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(212, 44);
      g.quadraticCurveTo(154, 22, 92, 36);
      g.stroke();
    });

    // 2D. 骑鸵鸟的西部牛仔主体（迎风蓬松乱发 + 生动笑脸 + 褶皱皮革马甲/衬衫 + 夕阳轮廓光 + 紧抓鞍桥右臂；挥帽左臂与紫丝巾每帧动态画）
    IMG.cowboyOstrichRider = sprite(400, 420, (g) => {
      g.scale(2, 2);
      // 1. 远侧紧抓前鞍桥的右手与牛仔衬衫袖（带手肘布料褶皱与缰绳）
      g.strokeStyle = "#2d3c5c";
      g.lineWidth = 10.5;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.beginPath();
      g.moveTo(98, 82);
      g.lineTo(118, 96);
      g.lineTo(120, 114);
      g.stroke();
      g.strokeStyle = "rgba(255, 212, 154, 0.62)";
      g.lineWidth = 1.9;
      g.beginPath();
      g.moveTo(101, 78);
      g.lineTo(121, 94);
      g.stroke();
      g.fillStyle = "#e3ad86";
      g.beginPath();
      g.arc(121, 115, 5.2, 0, Math.PI * 2);
      g.fill();
      // 细皮缰绳连向鸵鸟胸口
      g.strokeStyle = "#4d2718";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(121, 117);
      g.quadraticCurveTo(142, 126, 158, 152);
      g.stroke();

      // 2. 坐姿牛仔裤与皮套裤（带膝盖弯曲褶皱、流苏感与马靴马镫）
      const jg = g.createLinearGradient(74, 116, 122, 178);
      jg.addColorStop(0, "#3b4c70");
      jg.addColorStop(0.6, "#25314a");
      jg.addColorStop(1, "#182133");
      g.fillStyle = jg;
      g.beginPath();
      g.moveTo(78, 114);
      g.quadraticCurveTo(118, 122, 118, 145);
      g.lineTo(106, 178);
      g.lineTo(84, 176);
      g.quadraticCurveTo(88, 146, 74, 128);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(18, 22, 36, 0.65)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(90, 140);
      g.quadraticCurveTo(100, 144, 108, 138);
      g.moveTo(88, 148);
      g.quadraticCurveTo(98, 152, 106, 147);
      g.stroke();

      // 棕色皮革套裤（chaps）与夕阳前缘反光
      const cg = g.createLinearGradient(80, 118, 118, 170);
      cg.addColorStop(0, "#8c502e");
      cg.addColorStop(0.65, "#5c2f1b");
      cg.addColorStop(1, "#35190f");
      g.fillStyle = cg;
      g.beginPath();
      g.moveTo(82, 118);
      g.quadraticCurveTo(117, 124, 116, 146);
      g.lineTo(105, 172);
      g.lineTo(87, 170);
      g.quadraticCurveTo(92, 144, 78, 128);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(255, 212, 148, 0.72)";
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(86, 119);
      g.quadraticCurveTo(117, 125, 115, 146);
      g.lineTo(106, 169);
      g.stroke();

      // 西部皮靴、马刺与细钢马镫
      g.fillStyle = "#1f120e";
      g.beginPath();
      g.moveTo(84, 170);
      g.lineTo(119, 173);
      g.quadraticCurveTo(123, 182, 107, 185);
      g.lineTo(83, 183);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(228, 214, 194, 0.85)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(93, 166);
      g.lineTo(91, 183);
      g.lineTo(105, 183);
      g.lineTo(103, 166);
      g.stroke();

      // 3. 上身西部蓝灰衬衫（肩轭线、衣褶与夕阳金边）
      const tg = g.createLinearGradient(64, 68, 114, 126);
      tg.addColorStop(0, "#4f6894");
      tg.addColorStop(0.52, "#354668");
      tg.addColorStop(1, "#222c44");
      g.fillStyle = tg;
      g.beginPath();
      g.moveTo(72, 74);
      g.quadraticCurveTo(92, 67, 107, 78);
      g.quadraticCurveTo(112, 104, 104, 126);
      g.lineTo(74, 126);
      g.quadraticCurveTo(64, 100, 72, 74);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(18, 24, 40, 0.48)";
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(78, 92);
      g.quadraticCurveTo(90, 96, 102, 92);
      g.moveTo(76, 106);
      g.quadraticCurveTo(88, 111, 100, 108);
      g.stroke();

      // 4. 西部麂皮马甲（更亮暖棕受光面 + 深折暗纹 + 亮脊棱 + 明显夕阳轮廓金边）
      const vg = g.createLinearGradient(68, 72, 104, 122);
      vg.addColorStop(0, "#995430");
      vg.addColorStop(0.45, "#67331d");
      vg.addColorStop(1, "#37190f");
      g.fillStyle = vg;
      g.beginPath();
      g.moveTo(70, 74);
      g.lineTo(84, 71);
      g.lineTo(95, 85);
      g.lineTo(104, 75);
      g.quadraticCurveTo(110, 98, 102, 122);
      g.lineTo(88, 120);
      g.lineTo(86, 124);
      g.lineTo(70, 118);
      g.quadraticCurveTo(66, 96, 70, 74);
      g.closePath();
      g.fill();
      // 明显布料褶皱（暗折谷 + 暖亮折脊）
      g.strokeStyle = "rgba(28, 10, 8, 0.72)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(72, 87);
      g.quadraticCurveTo(82, 93, 92, 90);
      g.moveTo(73, 101);
      g.quadraticCurveTo(84, 107, 97, 103);
      g.moveTo(73, 112);
      g.quadraticCurveTo(82, 116, 89, 114);
      g.stroke();
      g.strokeStyle = "rgba(218, 146, 94, 0.68)";
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(73, 85);
      g.quadraticCurveTo(82, 91, 91, 88);
      g.moveTo(74, 99);
      g.quadraticCurveTo(84, 105, 96, 101);
      g.stroke();
      // 黄铜纽扣
      g.fillStyle = "#f0c878";
      for (const by of [92, 102, 112]) {
        g.beginPath();
        g.arc(92, by, 1.6, 0, Math.PI * 2);
        g.fill();
      }
      // 马甲外翻领受光折叠边与外缘夕阳轮廓金边
      g.fillStyle = "#b2673d";
      g.beginPath();
      g.moveTo(74, 73);
      g.lineTo(84, 71);
      g.lineTo(90, 86);
      g.lineTo(79, 86);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(255, 222, 156, 0.94)";
      g.lineWidth = 2.1;
      g.beginPath();
      g.moveTo(70, 74);
      g.quadraticCurveTo(66, 96, 70, 118);
      g.moveTo(104, 75);
      g.quadraticCurveTo(110, 98, 102, 122);
      g.stroke();

      // 5. 脱帽骑手的生动立体脸庞与迎风飘散的蓬松栗色乱发（告别平直蘑菇头！）
      // 耳朵与脖颈
      g.fillStyle = "#c27f60";
      g.fillRect(88, 63, 10, 11);
      g.beginPath();
      g.arc(82, 57, 3.3, 0, Math.PI * 2);
      g.fill();

      // 立体侧颜头颅（带下巴与鼻梁剪影 + 暖腮红）
      const fg = g.createRadialGradient(99, 53, 3, 94, 56, 16);
      fg.addColorStop(0, "#f0be97");
      fg.addColorStop(0.68, "#cf8f6e");
      fg.addColorStop(1, "#9d6048");
      g.fillStyle = fg;
      g.beginPath();
      g.ellipse(94, 56, 12.5, 13.5, 0.06, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(222, 112, 86, 0.28)";
      g.beginPath();
      g.arc(90, 58, 3.2, 0, Math.PI * 2);
      g.fill();
      // 微翘小鼻尖受夕阳高光
      g.fillStyle = "#eab38c";
      g.beginPath();
      g.moveTo(103, 52);
      g.lineTo(108, 56);
      g.lineTo(102, 58);
      g.closePath();
      g.fill();

      // 自然凌乱的迎风飞扬头发（分层尖梢刘海与向后吹起的鬓发）
      g.fillStyle = "#3c2017";
      g.beginPath();
      g.moveTo(81, 55);
      g.quadraticCurveTo(75, 48, 65, 50); // 后脑飞起发束1
      g.quadraticCurveTo(73, 44, 67, 41); // 后脑飞起发束2
      g.quadraticCurveTo(79, 36, 94, 37);
      g.quadraticCurveTo(105, 38, 106, 46);
      // 额前碎发刘海锯齿（自然不死板）
      g.lineTo(100, 44);
      g.lineTo(97, 48);
      g.lineTo(92, 44);
      g.lineTo(88, 49);
      g.lineTo(83, 47);
      g.closePath();
      g.fill();
      // 头发发丝层次与顶部夕阳轮廓光
      g.strokeStyle = "#6c3e2b";
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(76, 44);
      g.quadraticCurveTo(88, 39, 100, 42);
      g.stroke();
      g.strokeStyle = "rgba(255, 218, 152, 0.9)";
      g.lineWidth = 1.9;
      g.beginPath();
      g.moveTo(67, 41);
      g.quadraticCurveTo(82, 36, 104, 42);
      g.stroke();

      // 弯眉笑眼 + 翘八字胡 + 畅快开怀笑容
      g.strokeStyle = "#2b1611";
      g.lineWidth = 1.4;
      g.lineCap = "round";
      g.beginPath();
      g.arc(92, 51.5, 2.4, Math.PI + 0.3, -0.3);
      g.arc(101, 51.5, 2.1, Math.PI + 0.3, -0.3);
      g.stroke();
      // 翘胡子
      g.strokeStyle = "#2b1611";
      g.lineWidth = 2.3;
      g.beginPath();
      g.moveTo(88, 59);
      g.quadraticCurveTo(94, 57, 97, 58.5);
      g.quadraticCurveTo(101, 57.5, 105, 56);
      g.stroke();
      // 弯弯露齿笑弧线（自然圆润不方硬）
      g.fillStyle = "#fff5ea";
      g.beginPath();
      g.moveTo(92, 62);
      g.quadraticCurveTo(96.5, 66.5, 101, 61.5);
      g.quadraticCurveTo(96.5, 63.2, 92, 62);
      g.fill();
    });

    // 2E. 牛仔高举挥舞的斯泰森宽檐帽（单独烘焙，帽顶褶皱 + 人才紫帽带 + 卷檐折痕 + 夕阳轮廓金边）
    IMG.cowboyHat = sprite(196, 124, (g) => {
      g.scale(2, 2);
      // 帽檐背面阴影底面
      g.fillStyle = "#180d0b";
      g.beginPath();
      g.ellipse(48, 41, 41, 12.5, 0, 0, Math.PI * 2);
      g.fill();

      // 帽顶主体（中心凹陷牛角折痕）
      const hg = g.createLinearGradient(24, 8, 72, 42);
      hg.addColorStop(0, "#633827");
      hg.addColorStop(0.45, "#3b2017");
      hg.addColorStop(1, "#1e100d");
      g.fillStyle = hg;
      g.beginPath();
      g.moveTo(23, 39);
      g.lineTo(31, 13);
      g.quadraticCurveTo(40, 10, 48, 16);
      g.quadraticCurveTo(56, 10, 65, 13);
      g.lineTo(73, 39);
      g.closePath();
      g.fill();

      // 帽冠挤压布料折痕阴影
      g.fillStyle = "rgba(18, 9, 8, 0.62)";
      g.beginPath();
      g.ellipse(48, 22, 10, 4.5, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(22, 11, 10, 0.65)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(35, 17);
      g.quadraticCurveTo(38, 28, 36, 36);
      g.moveTo(61, 17);
      g.quadraticCurveTo(58, 28, 60, 36);
      g.stroke();

      // 人才紫帽带 + 小金扣
      g.fillStyle = "#b89cff";
      g.beginPath();
      g.moveTo(24.5, 33);
      g.quadraticCurveTo(48, 37, 71.5, 33);
      g.lineTo(73, 39);
      g.quadraticCurveTo(48, 43, 23, 39);
      g.closePath();
      g.fill();
      g.fillStyle = "#ffd68a";
      g.fillRect(58, 33.5, 4.5, 4.5);

      // 两侧翻卷宽帽檐（带呢料波浪褶皱）
      const bg = g.createLinearGradient(8, 30, 88, 52);
      bg.addColorStop(0, "#4c2a1d");
      bg.addColorStop(0.5, "#2d1812");
      bg.addColorStop(1, "#1a0e0c");
      g.fillStyle = bg;
      g.beginPath();
      g.moveTo(6, 32);
      g.quadraticCurveTo(48, 49, 90, 32);
      g.quadraticCurveTo(93, 41, 76, 47);
      g.quadraticCurveTo(48, 54, 18, 46);
      g.quadraticCurveTo(4, 41, 6, 32);
      g.closePath();
      g.fill();
      // 帽檐布料折痕线
      g.strokeStyle = "rgba(196, 134, 92, 0.45)";
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(14, 38);
      g.quadraticCurveTo(30, 44, 44, 43);
      g.moveTo(82, 38);
      g.quadraticCurveTo(66, 44, 52, 43);
      g.stroke();

      // 帽冠与帽檐的夕阳金色轮廓光
      g.strokeStyle = "rgba(255, 220, 150, 0.9)";
      g.lineWidth = 2.0;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(29, 14);
      g.quadraticCurveTo(40, 10, 48, 15);
      g.quadraticCurveTo(56, 10, 66, 14);
      g.moveTo(8, 33);
      g.quadraticCurveTo(48, 47, 88, 33);
      g.stroke();
    });
  }

  function buildSprites() {
    if (IMG.ready) return;
    ensureNoiseTables();
    const cRaw = [3, 11, 19, 27, 35, 43].map(cactusSaguaro);
    IMG.cactus = cRaw.map(bakeFogTiers);
    IMG.cactusL = cRaw.map(mirror).map(bakeFogTiers);
    const pRaw = [51, 59, 67, 73].map(pricklyPear);
    IMG.prickly = pRaw.map(bakeFogTiers);
    const rRaw = [5, 8, 14, 22, 31].map(sandstoneRock);
    IMG.rock = rRaw.map(bakeFogTiers);
    IMG.rockL = rRaw.map(mirror).map(bakeFogTiers);
    const bRaw = [2, 9, 17, 24].map(desertBush);
    IMG.bush = bRaw.map(bakeFogTiers);
    const srRaw = [105, 113, 127, 139].map(smallRock);
    IMG.smallRock = srRaw.map(bakeFogTiers);
    const dgRaw = [149, 157, 163, 173].map(dryGrass);
    IMG.dryGrass = dgRaw.map(bakeFogTiers);
    IMG.pole = [bakeFogTiers(utilityPole(false)), bakeFogTiers(utilityPole(true))];
    IMG.fence = bakeFogTiers(ranchFencePost());
    IMG.post = bakeFogTiers(delineatorPost());
    IMG.warn = bakeFogTiers(scenicWarningSign());
    IMG.sandDecal = [101, 102, 103, 104, 105, 106, 107, 108].map(sandDecal).map(bakeFogTiers);
    IMG.roadTex = [701, 709, 719, 727].map(makeRoadTex);
    IMG.tumbleweed = makeTumbleweed();
    IMG.roadrunner = makeRoadrunnerBody();
    IMG.roadrunnerL = mirror(IMG.roadrunner);
    IMG.hexFlare = makeHexFlareSprite();
    buildAnimalParts();
    IMG.glove=drivingGlove(); IMG.sleeve=jacketSleeve();
    IMG.wheel = steeringWheel(); IMG.speedo = gauge(false); IMG.tach = gauge(true);
    IMG.ready = true;
  }

  // ---------------------------------------------------------------- 点子载体高精度贴图
  /** 机会 · 绿色高速路牌（槽钢立柱 + 混凝土基座 + 镀锌背架 + 反光绿膜 + 夕阳掠射光 + 顶部青色警示灯） */
  function signImg(idea, color) {
    return sprite(780, 560, (g, w, h) => {
      // 双镀锌槽钢立柱与混凝土柱墩
      [182, w - 204].forEach(x => {
        g.fillStyle = "#5c544e";
        g.beginPath();
        g.roundRect(x - 10, h - 38, 42, 38, 6);
        g.fill();
        g.fillStyle = "#3f4244";
        g.fillRect(x, 280, 13, h - 305);
        g.fillStyle = "#9da39e";
        g.fillRect(x + 13, 280, 7, h - 305);
        g.fillStyle = "rgba(255, 206, 142, 0.45)";
        g.fillRect(x + 18, 280, 2, h - 305);
      });
      // 背部铝合金横梁隐约外露
      g.fillStyle = "#4d5354";
      g.fillRect(36, 98, w - 72, 12);
      g.fillRect(36, 224, w - 72, 12);

      // 3D 牌体侧边厚度
      g.fillStyle = "#062c1c";
      g.beginPath();
      g.roundRect(30, 44, w - 50, 276, 20);
      g.fill();

      // 反光绿底渐变（带微观反光金属微粒纹理）
      const bg = g.createLinearGradient(0, 38, w * 0.6, 316);
      bg.addColorStop(0, "#158654");
      bg.addColorStop(0.55, "#0e6840");
      bg.addColorStop(1, "#084229");
      g.fillStyle = bg;
      g.beginPath();
      g.roundRect(22, 38, w - 50, 276, 20);
      g.fill();

      g.save();
      g.beginPath();
      g.roundRect(22, 38, w - 50, 276, 20);
      g.clip();
      // 夕阳掠射角斜向高光带
      const sheen = g.createLinearGradient(60, 38, 420, 314);
      sheen.addColorStop(0, "rgba(255, 214, 152, 0)");
      sheen.addColorStop(0.42, "rgba(255, 222, 168, 0.16)");
      sheen.addColorStop(0.56, "rgba(255, 240, 208, 0.22)");
      sheen.addColorStop(0.75, "rgba(255, 214, 152, 0)");
      g.fillStyle = sheen;
      g.fillRect(22, 38, w - 50, 276);
      g.restore();

      // 反光白色内框与四角螺栓铆钉
      g.strokeStyle = "#f2efe6";
      g.lineWidth = 7;
      g.beginPath();
      g.roundRect(38, 54, w - 82, 244, 13);
      g.stroke();

      [
        [189, 104], [w - 196, 104], [189, 230], [w - 196, 230],
        [54, 70], [w - 62, 70], [54, 282], [w - 62, 282],
      ].forEach(([rx, ry]) => {
        g.fillStyle = "rgba(228, 234, 230, 0.72)";
        g.beginPath();
        g.arc(rx, ry, 4, 0, Math.PI * 2);
        g.fill();
      });

      // 顶部双联青色太阳能公路警示灯（紧贴牌顶）
      [110, w - 144].forEach(bx => {
        g.fillStyle = "#1d2526";
        g.beginPath();
        g.roundRect(bx, 18, 34, 22, 6);
        g.fill();
        g.fillStyle = color;
        g.beginPath();
        g.arc(bx + 17, 29, 8.5, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#ffffff";
        g.beginPath();
        g.arc(bx + 17, 29, 3.5, 0, Math.PI * 2);
        g.fill();
      });

      // 牌面信息排布（高对比大字）
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(66, 80, 132, 48, 10);
      g.fill();
      g.fillStyle = "#0e1518";
      g.font = U.font(30, 800);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(LP.TYPES[idea.type].label, 132, 105);

      g.textAlign = "left";
      g.fillStyle = "#dfece4";
      g.font = U.font(28, 600);
      g.fillText("前方公路情报", 216, 105);

      g.fillStyle = "#ffffff";
      g.font = U.font(58, 700);
      g.fillText(shortTitle(idea.title, 11), 66, 182, w-132);

      g.fillStyle = "#ffe382";
      g.font = U.font(48, 800);
      g.fillText(String(idea.num || ""), 66, 250, w-132);
    });
  }

  /** 喜讯 · 荒漠木结构鹅颈射灯大广告牌（原木支柱斜撑 + 木板栈道 + 纸张拼贴纹理与真实翘边卷角） */
  function boardImg(idea, color) {
    return sprite(1120, 760, (g, w, h) => {
      const r = U.rng(917);

      // 1. 粗壮风化原木立柱与砂土混凝土基座
      [212, w - 246].forEach((x, idx) => {
        // 沙土嵌入水泥墩
        g.fillStyle = "#5c4d44";
        g.beginPath();
        g.roundRect(x - 14, h - 46, 62, 46, 6);
        g.fill();
        g.fillStyle = "#916244";
        g.beginPath();
        g.ellipse(x + 17, h - 4, 42, 7, 0, 0, Math.PI * 2);
        g.fill();

        // 原木主柱（左侧阴暗褐 → 右侧夕阳暖木色）
        const wg = g.createLinearGradient(x, 0, x + 34, 0);
        wg.addColorStop(0, "#241410");
        wg.addColorStop(0.55, "#593524");
        wg.addColorStop(0.88, "#8c5739");
        wg.addColorStop(1, "#cb8756");
        g.fillStyle = wg;
        g.fillRect(x, 426, 34, h - 456);

        // 纵裂木纹与年轮结疤
        g.strokeStyle = "rgba(18, 8, 6, 0.48)";
        g.lineWidth = 2;
        for (let k = 0; k < 4; k++) {
          const lx = x + 6 + k * 7;
          g.beginPath();
          g.moveTo(lx, 442 + k * 14);
          g.lineTo(lx + (k % 2 ? 1 : -1), h - 48);
          g.stroke();
        }
        // 木结构 45° 斜撑梁
        const dir = idx === 0 ? 1 : -1;
        g.fillStyle = "#482b1d";
        g.beginPath();
        g.moveTo(x + (idx === 0 ? 34 : 0), 542);
        g.lineTo(x + (idx === 0 ? 34 : 0), 566);
        g.lineTo(x + (idx === 0 ? 34 : 0) + dir * 108, 456);
        g.lineTo(x + (idx === 0 ? 34 : 0) + dir * 82, 456);
        g.closePath();
        g.fill();

        // 铁制角码铆钉板
        g.fillStyle = "#2b2524";
        g.fillRect(x + (idx === 0 ? 18 : -6), 446, 22, 26);
        g.fillStyle = "#8d8278";
        g.beginPath();
        g.arc(x + (idx === 0 ? 25 : 2), 454, 2.5, 0, Math.PI * 2);
        g.arc(x + (idx === 0 ? 25 : 2), 464, 2.5, 0, Math.PI * 2);
        g.fill();
      });

      // 交叉原木斜拉杆
      g.strokeStyle = "#3a2218";
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(246, 488);
      g.lineTo(w - 246, 676);
      g.moveTo(w - 246, 488);
      g.lineTo(246, 676);
      g.stroke();
      g.strokeStyle = "rgba(218, 148, 92, 0.35)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(246, 485);
      g.lineTo(w - 246, 673);
      g.stroke();

      // 2. 下沿木板检修栈道（实木板条 + 铁支架 + 护栏）
      for (let i = 0; i < 6; i++) {
        const bx = 136 + i * ((w - 272) / 5);
        g.fillStyle = "#261f1e";
        g.fillRect(bx - 3, 466, 6, 30);
        g.fillStyle = "#4d3122";
        g.fillRect(bx - 3, 428, 5, 38);
      }
      // 栈道水平护栏
      g.strokeStyle = "#5c3b28";
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(98, 432);
      g.lineTo(w - 98, 432);
      g.moveTo(98, 448);
      g.lineTo(w - 98, 448);
      g.stroke();
      // 铺木走道底板
      g.fillStyle = "#382117";
      g.fillRect(88, 464, w - 176, 12);
      g.fillStyle = "#7a4c32";
      g.fillRect(88, 464, w - 176, 4);

      // 3. 厚重旧木广告牌框（带右侧立体厚度与木接缝）
      g.fillStyle = "#523222";
      g.beginPath();
      g.roundRect(42, 62, w - 64, 392, 10);
      g.fill();
      const frameG = g.createLinearGradient(26, 54, 26, 446);
      frameG.addColorStop(0, "#4e3123");
      frameG.addColorStop(0.5, "#331e16");
      frameG.addColorStop(1, "#1e120f");
      g.fillStyle = frameG;
      g.beginPath();
      g.roundRect(26, 54, w - 64, 392, 10);
      g.fill();
      g.strokeStyle = "rgba(255, 198, 134, 0.42)";
      g.lineWidth = 2.2;
      g.stroke();

      // 底层深色木背板（翘边翻起时会露出来）
      const px0 = 50, py0 = 76, pw = w - 112, ph = 348;
      g.fillStyle = "#2b1b14";
      g.fillRect(px0, py0, pw, ph);
      g.strokeStyle = "rgba(18, 9, 7, 0.65)";
      g.lineWidth = 2;
      for (let yy = py0 + 28; yy < py0 + ph; yy += 29) {
        g.beginPath();
        g.moveTo(px0, yy);
        g.lineTo(px0 + pw, yy);
        g.stroke();
      }

      // 4. 海报纸张（右上角真实卷起翘边 + 左下角轻微掀边）
      const curlX = px0 + pw - 92;
      const curlY = py0 + 82;
      const posterClip = () => {
        g.beginPath();
        g.moveTo(px0, py0);
        g.lineTo(curlX, py0);
        g.quadraticCurveTo(curlX + 34, py0 + 38, px0 + pw, curlY);
        g.lineTo(px0 + pw, py0 + ph);
        g.lineTo(px0 + 48, py0 + ph);
        g.quadraticCurveTo(px0 + 20, py0 + ph - 4, px0, py0 + ph - 16);
        g.closePath();
      };

      g.save();
      posterClip();
      // 暖象牙旧纸渐变底
      const bg = g.createLinearGradient(0, py0, 0, py0 + ph);
      bg.addColorStop(0, "#fcf3df");
      bg.addColorStop(0.65, "#f3ddba");
      bg.addColorStop(1, "#e2bd8c");
      g.fillStyle = bg;
      g.fill();
      g.clip();

      // 纸纤维颗粒 + 拼接浆糊纸缝（真实糊墙广告纸分片感）
      for (let i = 0; i < 320; i++) {
        g.fillStyle = i % 2 ? "rgba(138, 86, 42, 0.075)" : "rgba(255, 255, 255, 0.16)";
        g.fillRect(px0 + r() * pw, py0 + r() * ph, 3 + r() * 16, 1.4);
      }
      // 三道横向/纵向弱拼纸搭接痕
      g.strokeStyle = "rgba(116, 72, 36, 0.16)";
      g.lineWidth = 2;
      [px0 + pw * 0.34, px0 + pw * 0.68].forEach(sx => {
        g.beginPath();
        g.moveTo(sx, py0);
        g.lineTo(sx, py0 + ph);
        g.stroke();
      });
      g.beginPath();
      g.moveTo(px0, py0 + ph * 0.52);
      g.lineTo(px0 + pw, py0 + ph * 0.52);
      g.stroke();
      // 局部微褶皱高光与阴影
      for (let i = 0; i < 5; i++) {
        const wx = px0 + 140 + i * 180;
        g.strokeStyle = "rgba(140, 92, 46, 0.08)";
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(wx, py0 + 20);
        g.quadraticCurveTo(wx + 14, py0 + ph * 0.4, wx - 6, py0 + ph - 20);
        g.stroke();
      }

      // 3 盏顶部射灯照亮纸面的明亮扇形暖光束
      [230, w / 2, w - 230].forEach(lx => {
        const cone = g.createLinearGradient(lx, py0 - 8, lx, py0 + ph);
        cone.addColorStop(0, "rgba(255, 250, 212, 0.56)");
        cone.addColorStop(0.52, "rgba(255, 224, 152, 0.2)");
        cone.addColorStop(1, "rgba(255, 198, 118, 0)");
        g.fillStyle = cone;
        g.beginPath();
        g.moveTo(lx - 26, py0);
        g.lineTo(lx + 26, py0);
        g.lineTo(lx + 175, py0 + ph);
        g.lineTo(lx - 175, py0 + ph);
        g.closePath();
        g.fill();
      });

      // 左侧类型金条带
      g.fillStyle = color;
      g.fillRect(px0, py0, 24, ph);

      // 排版字样
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(102, 104, 134, 50, 10);
      g.fill();
      g.fillStyle = "#16110e";
      g.font = U.font(30, 800);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(LP.TYPES[idea.type].label, 169, 130);

      g.textAlign = "left";
      g.fillStyle = "#8a562a";
      g.font = U.font(34, 600);
      g.fillText("xBoss 经营洞察", 256, 130);

      g.fillStyle = "#1b120e";
      g.font = U.font(70, 800);
      g.fillText(shortTitle(idea.title, 11), 102, 236, w-210);

      g.fillStyle = "#c92018";
      g.font = U.font(92, 800);
      g.fillText(String(idea.num || ""), 102, 352, w-210);
      g.restore();

      // 5. 翘边卷角与真实投影！
      // 右上角卷角在纸面和木背板上的柔和投影
      g.fillStyle = "rgba(18, 8, 5, 0.42)";
      g.beginPath();
      g.moveTo(curlX + 2, py0 + 2);
      g.quadraticCurveTo(curlX + 28, py0 + 52, px0 + pw - 2, curlY + 6);
      g.quadraticCurveTo(curlX + 12, py0 + 78, curlX - 18, py0 + 52);
      g.closePath();
      g.fill();
      // 右上卷起来的纸背卷筒（浅米黄纸背 + 受光曲面渐变）
      const curlG = g.createLinearGradient(curlX, py0, curlX + 40, py0 + 60);
      curlG.addColorStop(0, "#c8af8a");
      curlG.addColorStop(0.5, "#f8edd8");
      curlG.addColorStop(1, "#d9be97");
      g.fillStyle = curlG;
      g.beginPath();
      g.moveTo(curlX, py0);
      g.quadraticCurveTo(curlX + 34, py0 + 38, px0 + pw, curlY);
      g.quadraticCurveTo(curlX + 12, py0 + 62, curlX - 10, py0 + 38);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(104, 68, 38, 0.36)";
      g.lineWidth = 1.6;
      g.stroke();

      // 左下角微翘卷边
      g.fillStyle = "rgba(22, 10, 6, 0.48)";
      g.beginPath();
      g.moveTo(px0, py0 + ph - 16);
      g.quadraticCurveTo(px0 + 24, py0 + ph - 4, px0 + 48, py0 + ph);
      g.lineTo(px0, py0 + ph);
      g.closePath();
      g.fill();
      g.fillStyle = "#e6cfa9";
      g.beginPath();
      g.moveTo(px0, py0 + ph - 16);
      g.quadraticCurveTo(px0 + 24, py0 + ph - 6, px0 + 48, py0 + ph);
      g.quadraticCurveTo(px0 + 22, py0 + ph - 20, px0 + 8, py0 + ph - 30);
      g.closePath();
      g.fill();

      // 右下角微小二次翘起角（进一步强化真实糊墙海报手工感）
      const bCurlX = px0 + pw - 58, bCurlY = py0 + ph - 36;
      g.fillStyle = "#2b1b14";
      g.beginPath();
      g.moveTo(bCurlX, py0 + ph);
      g.lineTo(px0 + pw, py0 + ph);
      g.lineTo(px0 + pw, bCurlY);
      g.closePath();
      g.fill();
      g.fillStyle = "rgba(18, 8, 5, 0.36)";
      g.beginPath();
      g.moveTo(bCurlX - 10, py0 + ph - 6);
      g.lineTo(px0 + pw - 4, bCurlY - 8);
      g.lineTo(px0 + pw, bCurlY);
      g.lineTo(bCurlX, py0 + ph);
      g.closePath();
      g.fill();
      g.fillStyle = "#ead4b0";
      g.beginPath();
      g.moveTo(bCurlX, py0 + ph);
      g.quadraticCurveTo(px0 + pw - 34, py0 + ph - 30, px0 + pw, bCurlY);
      g.quadraticCurveTo(px0 + pw - 48, py0 + ph - 44, bCurlX - 6, py0 + ph - 20);
      g.closePath();
      g.fill();

      // 6. 顶部 3 盏立体鹅颈射灯灯罩与发光灯泡
      [230, w / 2, w - 230].forEach(lx => {
        g.fillStyle = "#221a18";
        g.fillRect(lx - 13, 46, 26, 12);
        // 弯曲铁质鹅颈管（朝向牌面正前方探出）
        g.strokeStyle = "#362c29";
        g.lineWidth = 8.5;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(lx, 48);
        g.quadraticCurveTo(lx, 12, lx + 8, 12);
        g.stroke();
        g.strokeStyle = "rgba(255, 212, 152, 0.48)";
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(lx - 2, 44);
        g.quadraticCurveTo(lx - 2, 12, lx + 7, 10);
        g.stroke();
        // 锥形搪瓷灯罩
        g.fillStyle = "#24362a";
        g.beginPath();
        g.moveTo(lx - 4, 10);
        g.lineTo(lx + 20, 10);
        g.lineTo(lx + 38, 36);
        g.lineTo(lx - 22, 36);
        g.closePath();
        g.fill();
        g.strokeStyle = "rgba(255, 214, 152, 0.35)";
        g.lineWidth = 1.6;
        g.stroke();
        // 炽亮灯口与内反射暖光
        g.fillStyle = "#ffe9ad";
        g.beginPath();
        g.ellipse(lx + 8, 36, 27, 6, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#ffffff";
        g.beginPath();
        g.arc(lx + 8, 35, 7, 0, Math.PI * 2);
        g.fill();
      });
    });
  }

  /** 喜讯 · 年度里程碑石碑（乱石底座 + 温润砂岩雕刻碑体 + 嵌青铜铭牌） */
  function milestoneImg(idea, color) {
    return sprite(460, 580, (g, w, h) => {
      const r = U.rng(808);
      // 1. 碑体立体侧面阴影面
      g.fillStyle = "#6e5645";
      g.beginPath();
      g.moveTo(w - 58, h - 38);
      g.lineTo(w - 58, 120);
      g.arc(w / 2 + 12, 120, w / 2 - 70, 0, -Math.PI * 0.5, true);
      g.lineTo(w - 38, h - 38);
      g.closePath();
      g.fill();

      // 2. 温润荒漠砂岩正面石碑（顶部半圆拱）
      const sg = g.createLinearGradient(46, 20, w - 58, h);
      sg.addColorStop(0, "#b8987d");
      sg.addColorStop(0.52, "#dbc4ab");
      sg.addColorStop(1, "#f2e1cb");
      g.fillStyle = sg;
      g.beginPath();
      g.moveTo(46, h - 36);
      g.lineTo(46, 120);
      g.arc(w / 2 - 12, 120, w / 2 - 58, Math.PI, 0);
      g.lineTo(w - 58, h - 36);
      g.closePath();
      g.fill();

      g.save();
      g.clip();
      for (let i = 0; i < 260; i++) {
        g.fillStyle = i % 2 ? "rgba(72, 48, 36, 0.16)" : "rgba(255, 244, 224, 0.24)";
        g.fillRect(46 + r() * (w - 104), 24 + r() * (h - 60), 2 + r() * 4.5, 1.5 + r() * 2.5);
      }
      // 顶部金色类型铭冠
      g.fillStyle = color || "#ffc53d";
      g.fillRect(46, 20, w - 104, 134);
      g.fillStyle = "rgba(255, 248, 224, 0.34)";
      g.fillRect(46, 20, w - 104, 52);
      g.restore();

      // 内嵌深青铜铭牌框 + 四角铜铆钉
      g.fillStyle = "#261c17";
      g.beginPath();
      g.roundRect(68, 182, w - 148, 276, 14);
      g.fill();
      g.strokeStyle = color || "#ffc53d";
      g.lineWidth = 4;
      g.stroke();
      [
        [82, 196], [w - 94, 196], [82, 444], [w - 94, 444],
      ].forEach(([rx, ry]) => {
        g.fillStyle = "#dfae48";
        g.beginPath();
        g.arc(rx, ry, 4.2, 0, Math.PI * 2);
        g.fill();
      });

      // 碑基乱石堆
      for (let i = 0; i < 6; i++) {
        const rx = 56 + i * 58 + (r() - 0.5) * 14;
        const rw = 34 + r() * 24, rh = 20 + r() * 14;
        g.fillStyle = i % 2 ? "#694235" : "#4a2c24";
        g.beginPath();
        g.ellipse(rx, h - 18, rw, rh, (r() - 0.5) * 0.25, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(255, 198, 138, 0.45)";
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(rx, h - 18, rw, rh, 0, -Math.PI * 0.85, -Math.PI * 0.15);
        g.stroke();
      }

      // 夕阳冠顶金色包边
      g.strokeStyle = "rgba(255, 232, 178, 0.85)";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(w / 2 - 12, 120, w / 2 - 58, Math.PI, 0);
      g.stroke();

      // 清晰字样
      g.fillStyle = "#19130f";
      g.font = U.font(34, 800);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(`${LP.TYPES[idea.type].label} · 里程碑`, w / 2 - 12, 108);

      g.fillStyle = "#ffe17d";
      g.font = U.font(68, 800);
      g.fillText(String(idea.num || "★"), w / 2 - 12, 266, w-174);

      g.fillStyle = "#f7efe4";
      g.font = U.font(26, 700);
      g.fillText(shortTitle(idea.title, 10), w / 2 - 12, 348, w-174);

      g.fillStyle = "#c8b79f";
      g.font = U.font(24, 600);
      g.fillText(shortTitle(idea.note || "年度进展", 10), w / 2 - 12, 410, w-174);
    });
  }

  // ---------------------------------------------------------------- 逐像素烘焙天空与 4 层方山
  /** 逐像素生成天空渐变 + 银河暮星 + 卷云与受夕阳照亮云底的层积云 */
  const skyHeight = H => Math.ceil(H * 1.2 * .72);
  function buildSky(W, H, hy, sunBaseX) {
    const skyH = skyHeight(H);
    const [sky, g] = U.layer(W, skyH, 1);

    // 用 0.5x 分辨率逐像素计算无缝晚霞与云层，放大后自带柔焦质感
    const rw = Math.max(160, Math.round(W * 0.5));
    const rh = Math.max(90, Math.round(hy * 0.5));
    const [cl, cg] = U.layer(rw, rh, 1);
    const img = cg.createImageData(rw, rh);
    const data = img.data;
    const sunU = U.clamp(sunBaseX / W, 0.25, 0.85);

    // 天空 5 档垂直暮色停点
    const stops = [
      [0.0, [3, 10, 29]],
      [0.28, [13, 24, 55]],
      [0.56, [81, 47, 95]],
      [0.80, [220, 74, 56]],
      [1.0, [255, 163, 85]],
    ];
    const skyAt = (v) => {
      for (let i = 1; i < stops.length; i++) {
        if (v <= stops[i][0]) {
          const t = (v - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
          const a = stops[i - 1][1], b = stops[i][1];
          return [U.lerp(a[0], b[0], t), U.lerp(a[1], b[1], t), U.lerp(a[2], b[2], t)];
        }
      }
      return stops[stops.length - 1][1];
    };

    for (let y = 0; y < rh; y++) {
      const v = y / rh;
      const baseCol = skyAt(v);
      for (let x = 0; x < rw; x++) {
        const u = x / rw;
        const idx = (y * rw + x) * 4;

        // 太阳方向的水平辉光增强
        const dxSun = u - sunU;
        const dySun = v - 0.94;
        const sunDist = Math.hypot(dxSun * 1.35, dySun);
        const sunGlow = Math.exp(-sunDist * 3.1) * 0.85;

        let rC = baseCol[0] + sunGlow * 75;
        let gC = baseCol[1] + sunGlow * 78;
        let bC = baseCol[2] + sunGlow * 30;

        // 左上问候区护盾：让左上角保持暗净沉稳，不被亮云抢眼
        const greetMask = U.clamp(Math.hypot((u - 0.2) * 1.25, (v - 0.26) * 1.35), 0.08, 1);

        // 1. 高空丝状卷云（斜向拉丝）
        const cirrusN = tileNoise(x * 0.28 + y * 0.42 + 12, y * 1.35 + 8);
        const cirrusBand = Math.exp(-(((v - 0.34) * 4.2) ** 2)) * greetMask;
        const cirrus = Math.max(0, cirrusN - 0.54) * 2.8 * cirrusBand;
        if (cirrus > 0.01) {
          const cA = Math.min(0.54, cirrus);
          rC = U.lerp(rC, 248, cA);
          gC = U.lerp(gC, 134 + v * 64, cA);
          bC = U.lerp(bC, 122, cA);
        }

        // 2. 层积云（明显暗紫云体 + 被落日仰照成粉橙金的云底 + 发亮边缘）
        const warp = tileNoise(x * 0.24 + 5, y * 0.6 + 17) * 14;
        const cloudDensity = tileNoise(x * 0.38 + warp + 37, y * 1.45 + 91) * 0.68
          + tileNoise(x * 0.92 + 11, y * 2.8 + 44) * 0.32;
        const bandMask = Math.exp(-(((v - 0.57) * 3.4) ** 2)) * (0.34 + 0.66 * greetMask);
        const cCov = Math.max(0, (cloudDensity - 0.44) * 3.6) * bandMask;
        if (cCov > 0.01) {
          const a = Math.min(0.88, cCov);
          const dn = tileNoise(x * 0.38 + warp + 37, (y + 3.5) * 1.45 + 91) - cloudDensity;
          const underlit = U.clamp(0.42 - dn * 11 + (v - 0.46) * 1.65, 0, 1);
          const bodyR = 64, bodyG = 28, bodyB = 64;
          const rimR = 255, rimG = 148 + sunGlow * 62, rimB = 102;
          const cr = U.lerp(bodyR, rimR, underlit);
          const cg2 = U.lerp(bodyG, rimG, underlit);
          const cb = U.lerp(bodyB, rimB, underlit);
          rC = U.lerp(rC, cr, a);
          gC = U.lerp(gC, cg2, a);
          bC = U.lerp(bC, cb, a);
        }

        // 细微色彩抖动消除渐变色带（banding）
        const dither = (tileGrit(x, y) - 0.5) * 3.5;
        data[idx] = U.clamp(rC + dither, 0, 255);
        data[idx + 1] = U.clamp(gC + dither, 0, 255);
        data[idx + 2] = U.clamp(bC + dither, 0, 255);
        data[idx + 3] = 255;
      }
    }
    cg.putImageData(img, 0, 0);

    g.fillStyle = "#f5ab5c";
    g.fillRect(0, 0, W, skyH);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(cl, 0, 0, W, hy + 4);

    // 上方高空点缀星点（避开太亮区域）
    const rng = U.rng(41);
    for (let i = 0; i < 88; i++) {
      const sx = rng() * W, sy = rng() * hy * 0.34;
      const sz = rng() < 0.12 ? 1.6 : 1;
      g.fillStyle = `rgba(255, 240, 228, ${0.14 + rng() * 0.48})`;
      g.fillRect(sx, sy, sz, sz);
    }

    return sky;
  }

  /** 逐像素地形照明生成方山层：平顶桌山 + 水平沉积岩层 + 侵蚀冲沟 + 碎石裙坡 */
  function buildMesaLayer(W, H, cfg) {
    const lw = Math.round(W * 1.55);
    const lh = Math.round(H * cfg.heightRatio);
    const [c, g] = U.layer(lw, lh, 1);
    const img = g.createImageData(lw, lh);
    const data = img.data;

    // 1. 生成无缝循环的西部纪念碑谷平顶方山（Mesa）与高耸孤峰（Butte），中央自然留出夕阳峡谷山口
    const topY = new Float32Array(lw);
    const ridgeSlope = new Float32Array(lw);
    const passCenter = cfg.passCenter ?? 0.355;
    const radius = Math.max(1.2, lw * cfg.freq * 0.22);
    for (let x = 0; x < lw; x++) {
      const u = x / lw;
      const ang = u * Math.PI * 2;
      // 在 2D 噪声空间沿圆周采样，确保左右接缝 100% 无缝衔接
      const nx = Math.cos(ang) * radius + cfg.seed * 13.7;
      const ny = Math.sin(ang) * radius + cfg.seed * 5.3;
      const m = U.fbm(nx, ny, 5);
      const stepMod = 0.78 + 0.22 * U.fbm(Math.cos(ang) * radius * 2.3 + cfg.seed * 2.1, Math.sin(ang) * radius * 2.3 + 4.4, 3);
      const detail = U.fbm(Math.cos(ang) * radius * 4.2 + 9.1, Math.sin(ang) * radius * 4.2 + cfg.seed, 3);
      const mesa = U.smooth(U.clamp((m - 0.43) / 0.14, 0, 1)) * cfg.plateau * stepMod;
      const spire = U.smooth(U.clamp((m - 0.62) / 0.08, 0, 1)) * (0.88 - cfg.plateau);
      // 在道路消失点太阳处形成天然低谷山口，两侧耸立错落方山孤峰
      const dPass = Math.min(Math.abs(u - passCenter), 1 - Math.abs(u - passCenter));
      const pass = 1 - cfg.passDepth * Math.exp(-((dPass / 0.12) ** 2));
      const base = 0.08 + detail * 0.12;
      // 侵蚀留下的红砂岩方塔。峭壁分层、山肩高低错落，避免全部山峰呈等宽平顶。
      let tower = 0;
      if (cfg.seed === 4.3 || cfg.seed === 9.1) {
        const near = cfg.seed === 9.1;
        const d = ((u - passCenter + 1.5) % 1) - .5;
        const cliff = (at, half, h) => {
          const r = Math.abs(d - at) / half;
          const ledge = U.smooth(U.clamp((1.12-r)*6,0,1));
          const cap = .037*Math.floor(U.fbm(nx*12,ny*12,3)*4);
          return h*(.22*Math.exp(-r*r*.43)+(.739+cap)*ledge)*(.95+.08*detail);
        };
        if (near) tower = Math.max(cliff(-.21,.023,.94),cliff(-.172,.007,.68),cliff(.184,.011,.78));
        else tower = Math.max(cliff(.108,.017,.9), cliff(.133,.009,.68),cliff(.08,.004,.69),cliff(-.08,.019,.48));
      }
      const hVal = Math.max(tower, Math.min(0.76, (base + mesa + spire) * cfg.amp * pass));
      topY[x] = Math.max(8, lh - hVal * lh);
    }
    for (let x = 0; x < lw; x++) {
      const xl = Math.max(0, x - 3), xr = Math.min(lw - 1, x + 3);
      ridgeSlope[x] = (topY[xr] - topY[xl]) / Math.max(1, xr - xl);
    }

    const baseRgb = U.hex(cfg.base);
    const litRgb = U.hex(cfg.lit);
    const shadowRgb = U.hex(cfg.shadow);
    const rimRgb = U.hex(cfg.rim);
    const hazeRgb = U.hex(HAZE_FAR);

    // 光源大致在屏幕偏右前方（x 方向略偏左的坡面朝向太阳或受侧面斜光）
    const sunAz = cfg.sunBias || 0.7;

    // 2. 逐像素计算岩层条纹、侵蚀冲沟与法线光影
    for (let x = 0; x < lw; x++) {
      const ty = Math.floor(topY[x]);
      const colH = Math.max(6, lh - ty);
      const slope = ridgeSlope[x];

      for (let y = ty; y < lh; y++) {
        const u = (y - ty) / colH; // 0: 山脊顶, 1: 山脚
        const distTop = y - ty;

        // 水平沉积岩层带（山顶崖壁较硬，下段碎石坡渐变柔和）
        const strataPhase = y * 0.22 + tileNoise(x * 0.35 + cfg.seed * 19, y * 0.4) * 2.8;
        const strata = Math.sin(strataPhase) * 0.5 + 0.5;
        const ledgeShade = u < .62 ? (strata-.5)*.16 + (strata>.7 ? .032 : -.024) : 0;

        // 垂直雨水侵蚀冲沟（沿山腰向下展开的沟壑明暗）
        const gullyA = tileNoise(x * cfg.gullyFreq + cfg.seed * 7, y * 0.14);
        const gullyB = tileNoise((x + 3) * cfg.gullyFreq + cfg.seed * 7, y * 0.14);
        const gullyDx = (gullyB - gullyA) * 14 + (tileNoise(x*1.24+u*12, y*.24)-.52)*.98; // >0 表示朝向太阳的沟壁

        // 碎石坡（Talus apron）底部的细碎颗粒纹理
        const talusWeight = U.clamp((u - 0.55) / 0.45, 0, 1);
        const grit = (tileGrit(x, y) - 0.5) * (0.08 + talusWeight * 0.12);

        // 综合法线光影：+1 为强受光面，-1 为冷紫背光面
        const light = U.clamp(sunAz * (gullyDx * 0.75 - slope * 0.38) + ledgeShade + grit, -1, 1);

        let rC, gC, bC;
        if (light >= 0) {
          const t = Math.min(1, light * 0.92);
          rC = U.lerp(baseRgb[0], litRgb[0], t);
          gC = U.lerp(baseRgb[1], litRgb[1], t);
          bC = U.lerp(baseRgb[2], litRgb[2], t);
        } else {
          const t = Math.min(1, -light * 0.95);
          rC = U.lerp(baseRgb[0], shadowRgb[0], t);
          gC = U.lerp(baseRgb[1], shadowRgb[1], t);
          bC = U.lerp(baseRgb[2], shadowRgb[2], t);
        }

        // 山脊顶 2.5px 夕阳镶金边
        if (distTop < 2.6) {
          const rim = (1 - distTop / 2.6) * cfg.rimStrength * .75;
          rC = U.lerp(rC, rimRgb[0], rim);
          gC = U.lerp(gC, rimRgb[1], rim);
          bC = U.lerp(bC, rimRgb[2], rim);
        }

        // 山脚融入大气夕照雾霭
        const footHaze = Math.pow(u, 2.2) * cfg.footFog;
        rC = U.lerp(rC, hazeRgb[0], footHaze);
        gC = U.lerp(gC, hazeRgb[1], footHaze);
        bC = U.lerp(bC, hazeRgb[2], footHaze);

        const idx = (y * lw + x) * 4;
        data[idx] = U.clamp(rC, 0, 255);
        data[idx + 1] = U.clamp(gC, 0, 255);
        data[idx + 2] = U.clamp(bC, 0, 255);
        data[idx + 3] = distTop === 0 ? 190 : 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  /** 逐像素荒漠远景底沙（0.5x 分辨率，增加风蚀斜纹与砾石噪点，消除光滑感） */
  function buildDesertBase(W, H, hy) {
    const bw = Math.max(120, Math.round(W * 0.5));
    const bh = Math.max(80, Math.round((H - hy) * 0.5 + 16));
    const [c, g] = U.layer(bw, bh, 1);
    const img = g.createImageData(bw, bh);
    const data = img.data;
    for (let y = 0; y < bh; y++) {
      const v = y / bh;
      for (let x = 0; x < bw; x++) {
        const u = x / bw;
        const n = tileNoise(x * 0.65, y * 1.7);
        const ripple = Math.sin(y * 1.15 + x * 0.18 + n * 5.2) * (5.5 + v * 6);
        const grit = (tileGrit(x * 2, y * 2) - 0.5) * (16 + v * 12);
        const dune = Math.sin(v * 26 + n * 4.8) * 9 + ripple;
        // 远景发粉金暖雾，近处逐渐沉稳
        const r = U.lerp(212, 146, Math.pow(v, 0.72)) + dune + grit;
        const gr = U.lerp(135, 85, Math.pow(v, 0.75)) + dune * 0.66 + grit * 0.72;
        const b = U.lerp(96, 58, Math.pow(v, 0.8)) + grit * 0.52;
        const vignette = 1 - Math.abs(u - 0.5) * 0.14;
        const idx = (y * bw + x) * 4;
        data[idx] = U.clamp(r * vignette, 0, 255);
        data[idx + 1] = U.clamp(gr * vignette, 0, 255);
        data[idx + 2] = U.clamp(b * vignette, 0, 255);
        data[idx + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // 车头轮廓与反射遮罩共享同一路径。手绘件以引擎盖中轴为原点，向左右各展开 500 单位。
  function hoodOutline(g,W,cx,hh,yOff,model) {
    if (model !== "open") {
      g.save();g.translate(cx,yOff);g.scale(W/1000,hh/200);
      g.beginPath();g.moveTo(-500,209);
      if (model === "trail") {
        g.lineTo(-438,94);g.lineTo(-408,69);g.lineTo(-323,61);g.lineTo(-292,39);
        g.quadraticCurveTo(0,25,292,39);
        g.lineTo(323,61);g.lineTo(408,69);g.lineTo(438,94);
      } else {
        g.bezierCurveTo(-427,44,-287,-10,-221,33);
        g.quadraticCurveTo(-189,58,-163,53);
        g.quadraticCurveTo(0,11,163,53);
        g.quadraticCurveTo(189,58,221,33);
        g.bezierCurveTo(287,-10,427,44,500,209);
      }
      g.lineTo(500,209);g.closePath();g.restore();
      return;
    }
    const top = hh*.24;
    g.beginPath();
    g.moveTo(0,yOff+hh+6);
    g.bezierCurveTo(0,yOff+hh*.54,W*.34,yOff+top*.92,cx,yOff+top*.86);
    g.bezierCurveTo(W*.66,yOff+top*.92,W,yOff+hh*.54,W,yOff+hh+6);
    g.closePath();
  }

  function trim(g,d,fill,line,w=1) {
    const path = new Path2D(d);
    if (fill) {g.fillStyle=fill;g.fill(path);}
    if (line) {g.lineWidth=w;g.strokeStyle=line;g.stroke(path);}
  }

  function panel(g,x,y,w,h,r,fill,line,lw=1) {
    g.beginPath();g.roundRect(x,y,w,h,r);
    if (fill) {g.fillStyle=fill;g.fill();}
    if (line) {g.strokeStyle=line;g.lineWidth=lw;g.stroke();}
  }

  function bolt(g,x,y,r) {
    circle(g,x,y+1,r+1,"#0d0c13");
    circle(g,x,y,r,"#82776d");circle(g,x,y-1,r*.77,"#caba96");circle(g,x,y,r*.45,"#312735");
  }

  function raisedHood(g,model,p) {
    const edge = U.vgrad(g,35,150,[[0,"#ffe8b9"],[.14,"#965d43"],[.18,"#ffe0bb"],[1,"#3d242b"]]);
    const shade = U.vgrad(g,40,186,[[0,p.high],[.08,p.base],[.48,p.mid],[1,p.low]]);
    for(const side of [-1,1]) {
      g.save();g.scale(side,1);
      if (model==="trail") {
        // 方形翼子板、散热格栅、铆接拉手及示宽灯。
        trim(g,"M295 39 413 70 487 184 366 190 316 81Z",shade,"#151922",2);
        trim(g,"M298 42 319 70 406 77 447 116",null,"#fff0be99",1.4);
        trim(g,"M235 40 272 38 348 191 310 193Z",p.deep+"69",p.high+"9e",1.3);
        trim(g,"M231 40 304 188",null,"#ffdda481",1.3);
        trim(g,"M50 35 123 37 225 176 72 173Z","#04080e35");
        trim(g,"M50 35 71 170",null,"#fff3ce7d",2);
        trim(g,"M115 89 195 86 220 138 134 144Z","#141721","#f8d5a57d",1.1);
        for (let i=0;i<6;++i) {
          const y=96+i*7, x=123+3*i;
          trim(g,`M${x} ${y}l70-4 2 4-70 4Z`,"#34343a","#070912",1.4);
        }
        panel(g,246,71,46,16,3,p.low,"#080a0f",2);
        for(const x of [251,282]) {
          panel(g,x,45,8,36,2,"#111622","#8b8981",1);
          bolt(g,x+4,78,2);
        }
        panel(g,249,42,43,10,3,"#141b22","#ad9d85",1.2);
        trim(g,"M356 71 359 60 381 62 386 75Z","#16151a");
        panel(g,362,64,16,6,2,"#ffb441","#ffdf90");
        U.glow(g,370,67,18,"#ff963b",.40);
      } else {
        // 圆润高耸的翼子板和双条竞速漆线。
        const wing = g.createLinearGradient(155,0,408,36);
        for (const [at,c] of [[0,p.deep],[.18,p.mid],[.42,p.high],[.63,p.base],[.98,p.mid]]) wing.addColorStop(at,c);
        trim(g,"M163 53 C233 64 230 -31 374 3L508 204 269 204Z",wing,p.low,1.3);
        trim(g,"M182 56 Q241 43 269 22 M165 54 Q213 94 270 205",null,"#ffe3afab",1.4);
        trim(g,"M189 72 Q233 116 275 210",null,"#190e1c7d",2);
        const stripe = p===finishes.slate || p===finishes.cobalt ? "#e7d1a4" : "#152436";
        trim(g,"M28 28 39 29 69 205 48 205Z",stripe+"cb");
        trim(g,"M43 30 45 30 81 205 76 205Z",stripe+"eb");
        for(let i=0;i<5;i++) {
          const x=117+5*i, y=85+10*i;
          trim(g,`M${x} ${y}l45-4 1 4-44 4Z`,p.low,"#ffdda768",1);
        }
        trim(g,"M319 40Q342 47 372 82",null,"#fff1ce78",2.5);
      }
      g.restore();
    }
    if(model==="gt") {
      trim(g,"M-2 40L-5 200H5L2 40Z",edge,"#4c3225",.8);
    } else {
      // 中轴抬起的装甲折边与凹入进风槽。
      trim(g,"M-51 71 -46 64H46L51 71 54 88H-54Z",shade,"#0b141b",1.7);
      trim(g,"M-48 72H48L51 85H-51Z","#0c1019","#efcd9a60",1);
      for(let x=-45;x<50;x+=6) panel(g,x,73,2,10,0,"#333439");
    }
  }

  function buildCarCockpit(W, H, cx, narrow,model,p) {
    const hh = Math.round(H * (narrow ? 0.185 : 0.225) * (model==="open" ? 1 : 1.095));
    const top = hh * 0.24;
    const [hood, hg] = U.layer(W, hh);

    hoodOutline(hg,W,cx,hh,0,model);
    hg.fillStyle = U.vgrad(hg, top * 0.86, hh, [
      [0, p.high], [0.24, p.base], [0.58, p.mid], [0.86, p.low], [1, p.deep],
    ]);
    hg.fill();

    hg.save();
    hoodOutline(hg,W,cx,hh,0,model);
    hg.clip();

    if (model !== "open") {
      hg.translate(cx,0);hg.scale(W/1000,hh/200);
      raisedHood(hg,model,p);
      hg.restore();
      hg.save();hoodOutline(hg,W,cx,hh,0,model);hg.clip();
      hg.translate(cx,0);hg.scale(W/1000,hh/200);
      trim(hg,"M-520 171Q0 181 520 171V215H-520Z","#11111a","#af9e88",2);
      for (const x of [-270,80]) {
        trim(hg,`M${x} 181l171-23 47 12`,null,"#211c20",6);
        trim(hg,`M${x+82} 160h184`,null,"#11121a",6);
        trim(hg,`M${x+80} 157h184`,null,"#e9c49087",1);
      }
      hg.restore();
      hoodOutline(hg,W,cx,hh,0,model);hg.lineWidth=2;hg.strokeStyle="#fff0c57d";hg.stroke();
      if(model==="gt") {
        hg.save();hg.translate(cx,hh*.16);
        const k=U.clamp(hh/202,.5,2);
        hg.scale(k,k);
        trim(hg,"M-4 4 -4 -9 -25 -17 -6 -16 0 -24 6 -16 25 -17 4 -9 4 4Z",metal(hg,-21,1),"#392330",1.35);
        circle(hg,0,-12,4.8,"#942122");circle(hg,0,-13,2.1,"#ffd6a7");hg.restore();
      }
      return { hood, hoodH:hh };
    }

    // 两侧前翼子板弧面隆起高光（Fender swells）
    for (const side of [-1, 1]) {
      const fx = cx + side * W * (narrow ? 0.34 : 0.27);
      const fg = hg.createRadialGradient(fx, top * 1.25, 10, fx, hh * 0.65, W * 0.16);
      fg.addColorStop(0, "rgba(255, 130, 95, 0.28)");
      fg.addColorStop(0.55, p.base+"20");
      fg.addColorStop(1, "rgba(0, 0, 0, 0)");
      hg.fillStyle = fg;
      hg.fillRect(0, 0, W, hh);
    }

    // 中央引擎盖力量鼓包（Power dome）体积渐变
    const domeW = W * (narrow ? 0.24 : 0.16);
    const dome = hg.createLinearGradient(cx - domeW, 0, cx + domeW, 0);
    dome.addColorStop(0, "rgba(0, 0, 0, 0)");
    dome.addColorStop(0.22, "rgba(16, 4, 8, 0.34)");
    dome.addColorStop(0.45, "rgba(255, 134, 96, 0.26)");
    dome.addColorStop(0.55, "rgba(255, 152, 108, 0.28)");
    dome.addColorStop(0.78, "rgba(16, 4, 8, 0.34)");
    dome.addColorStop(1, "rgba(0, 0, 0, 0)");
    hg.fillStyle = dome;
    hg.fillRect(0, top * 0.78, W, hh);

    // 引擎盖雕塑感流线进气凹槽（与车身曲面自然融合，非黑方框）
    for (const side of [-1, 1]) {
      const vx = cx + side * W * (narrow ? 0.11 : 0.072);
      const vy = top + hh * 0.34;
      const vw = W * (narrow ? 0.072 : 0.044);
      const vh = hh * 0.18;
      hg.save();
      hg.translate(vx, vy);
      hg.transform(1, 0, side * -0.32, 1, 0, 0);
      const vg = hg.createLinearGradient(0, -vh * 0.5, 0, vh * 0.5);
      vg.addColorStop(0, "rgba(255, 168, 128, 0.26)");
      vg.addColorStop(0.25, p.low);
      vg.addColorStop(0.75, p.deep);
      vg.addColorStop(1, "rgba(255, 150, 112, 0.24)");
      hg.fillStyle = vg;
      hg.beginPath();
      hg.moveTo(-vw * 0.55, -vh * 0.45);
      hg.lineTo(vw * 0.55, -vh * 0.45);
      hg.lineTo(vw * 0.35, vh * 0.48);
      hg.lineTo(-vw * 0.35, vh * 0.48);
      hg.closePath();
      hg.fill();
      hg.restore();
    }

    // 车头前缘细长雕塑银徽标矛饰（精致替换圆圈）
    const emY = top * 1.06;
    const emG = hg.createLinearGradient(cx - 18, emY, cx + 18, emY);
    emG.addColorStop(0, "rgba(255, 224, 192, 0)");
    emG.addColorStop(0.5, "rgba(248, 232, 214, 0.85)");
    emG.addColorStop(1, "rgba(255, 224, 192, 0)");
    hg.fillStyle = emG;
    hg.beginPath();
    hg.moveTo(cx - 18, emY);
    hg.lineTo(cx, emY - 2.6);
    hg.lineTo(cx + 18, emY);
    hg.lineTo(cx, emY + 2.2);
    hg.closePath();
    hg.fill();

    // 面板接缝线（深槽沟 + 紧挨的清漆反光亮边）
    for (const side of [-1, 1]) {
      // 主盖与翼子板接缝
      hg.strokeStyle = "rgba(18, 4, 6, 0.68)";
      hg.lineWidth = 2.2;
      hg.beginPath();
      hg.moveTo(cx + side * W * (narrow ? 0.34 : 0.25), hh);
      hg.quadraticCurveTo(cx + side * W * (narrow ? 0.24 : 0.175), top + hh * 0.32, cx + side * W * (narrow ? 0.19 : 0.135), top * 1.02);
      hg.stroke();
      hg.strokeStyle = "rgba(255, 192, 152, 0.36)";
      hg.lineWidth = 1;
      hg.beginPath();
      hg.moveTo(cx + side * W * (narrow ? 0.34 : 0.25) - side * 1.6, hh);
      hg.quadraticCurveTo(cx + side * W * (narrow ? 0.24 : 0.175) - side * 1.6, top + hh * 0.32, cx + side * W * (narrow ? 0.19 : 0.135) - side * 1.5, top * 1.02);
      hg.stroke();

      // 中央隆起棱线高光
      hg.strokeStyle = "rgba(255, 206, 172, 0.38)";
      hg.lineWidth = 1.5;
      hg.beginPath();
      hg.moveTo(cx + side * W * (narrow ? 0.13 : 0.085), hh);
      hg.quadraticCurveTo(cx + side * W * (narrow ? 0.095 : 0.06), top + hh * 0.32, cx + side * W * (narrow ? 0.065 : 0.04), top * 0.94);
      hg.stroke();
    }

    // 挡风玻璃下沿黑色通风饰板 + 双雨刮器 + 细微反光边
    const cowlH = Math.max(18, hh * 0.14);
    hg.fillStyle = "#120c0e";
    hg.fillRect(0, hh - cowlH, W, cowlH + 4);
    hg.strokeStyle = "rgba(255, 168, 130, 0.18)";
    hg.lineWidth = 1;
    hg.beginPath();
    hg.moveTo(0, hh - cowlH);
    hg.lineTo(W, hh - cowlH);
    hg.stroke();
    // 卧式雨刮器
    hg.strokeStyle = "#2b2528";
    hg.lineWidth = 3.5;
    hg.lineCap = "round";
    hg.beginPath();
    hg.moveTo(cx - W * 0.28, hh - cowlH * 0.35);
    hg.quadraticCurveTo(cx - W * 0.1, hh - cowlH * 0.62, cx + W * 0.04, hh - cowlH * 0.42);
    hg.moveTo(cx + W * 0.04, hh - cowlH * 0.32);
    hg.quadraticCurveTo(cx + W * 0.18, hh - cowlH * 0.56, cx + W * 0.32, hh - cowlH * 0.38);
    hg.stroke();
    hg.restore();

    // 引擎盖前缘夕阳清漆高光包边
    hg.strokeStyle = "rgba(255, 224, 182, 0.54)";
    hg.lineWidth = 2.2;
    hoodOutline(hg,W,cx,hh,0,model);
    hg.stroke();

    return { hood, hoodH: hh };
  }

  // 车厢横向部件预渲染一次。转头后越过屏幕边界的部分也能进入视野。
  function fascia(model) {
    return sprite(2400,470,g=>{
      const gt=model==="gt";
      g.translate(1200,32);
      const shell="M-1200 480V-24Q0 26 1200 -24V480Z";
      trim(g,shell,U.vgrad(g,-3,140,[[0,gt?"#612f27":"#4a4342"],[.13,gt?"#24151a":"#252530"],[.34,"#16141c"],[1,"#080a11"]]),
        gt?"#ffdda3":"#ac9d8a",2.5);
      g.save();g.clip(new Path2D(shell));
      if(gt) {
        // 贴面胡桃木、镶边及细密木纹。
        panel(g,-1200,21,2400,125,10,U.vgrad(g,22,142,[[0,"#56312b"],[.23,"#a25b30"],[.56,"#744027"],[1,"#341624"]]),
          "#170f17",4);
        const random=U.rng(6322);
        for(let n=0;n<170;n++) {
          const start=random()*128;
          g.strokeStyle=n%4===0?"#ffcf8435":"#2411143b";
          g.lineWidth=.4+random()*1.8;g.beginPath();
          for(let j=0;j<=70;j++){
            const y=start+21+Math.sin(j*.57+start*.037)*(3+random()*2)+Math.sin(j*.14+start*.065)*8;
            g.lineTo(j*36-1260,y);
          }
          g.stroke();
        }
        panel(g,-1200,19,2400,6,2,metal(g,19,25));
        panel(g,-1200,140,2400,7,2,metal(g,140,147));
        panel(g,332,38,220,78,12,"#201820",metal(g,38,119),5);
        panel(g,375,47,136,31,5,"#402828","#7d7060");
        for(let n=0;n<33;n++)panel(g,380+n*3.9,52,1.5,n%4?8:15,0,"#f1bd70");
        panel(g,462,50,2,25,0,"#f24539");
        for(let n=0;n<5;n++) panel(g,377+n*27,86,23,16,2,metal(g,86,102),"#080b12");
        for(const x of [355,530]) {
          circle(g,x,80,17,metal(g,63,97));circle(g,x,80,12,"#1b1419");circle(g,x,80,10,"#928671",1);
        }
        for(const x of [-508,619]) {
          circle(g,x,74,44,metal(g,32,121));circle(g,x,74,37,"#130d12");
          for(let i=-3;i<=3;i++) {
            const half=Math.sqrt(34*34-81*i*i), y=74+i*9;
            panel(g,x-half,y-2,half*2,4,1.5,metal(g,y-2,y+2));
          }
        }
      } else {
        panel(g,-1200,19,2400,175,6,"#181b24","#050812",4);
        for(let i=0;i<175;i++) panel(g,-1210+i*14,21,7,167,3,"#23262e");
        for (const x of [-497,354,672]) {
          panel(g,x-60,10,120,110,9,"#413a39","#12111a",4);
          panel(g,x-56,14,112,102,7,"#24242d","#8b7767",2);
          panel(g,x-45,26,90,58,3,"#0a0d13");
          for(let n=0;n<5;n++)panel(g,x-42,30+10*n,84,6,1,metal(g,29+n*10,41+n*10));
          panel(g,x-15,42,29,16,3,"#42444a","#a5a79b");
          panel(g,x-24,97,48,5,2,"#e08d4e");
          for(const s of [-1,1])bolt(g,x+s*45,100,3.3);
        }
        panel(g,432,26,161,82,9,"#17141d","#544846",3);
        panel(g,442,30,140,48,3,"#0d1016");
        for(const x of [450,573]){
          panel(g,x-11,50,22,52,4,"#413d3d","#1d1722",2);
          bolt(g,x,91,5);
        }
        panel(g,440,41,144,28,9,U.vgrad(g,40,68,[[0,"#ae8266"],[.2,"#3c393d"],[1,"#101118"]]),"#110e1a",2);
      }
      g.restore();
    });
  }

  // 前风挡的 A 柱、胶条和上沿跟随车身倾斜。越野使用近直立的支柱，GT 使用镀铬曲边。
  function windshield(g,model,p) {
    const gt=model==="gt";
    const outline=gt
      ? "M-736 820 C-680 459 -662 276 -596 153 Q-577 98 -492 83 Q0 17 492 83 Q577 98 596 153 C662 276 680 459 736 820"
      : "M-653 815 -593 131Q-588 84 -548 84L548 84Q588 84 593 131L653 815";
    const roof=gt
      ? "M-1290 -420H1290V104L689 118 596 153Q577 98 492 83Q0 17 -492 83Q-577 98 -596 153L-689 118 -1290 104Z"
      : "M-1290 -420H1290V83L626 115 585 99 548 84H-548L-585 99 -626 115 -1290 83Z";
    trim(g,roof,U.vgrad(g,-76,107,[[0,"#090c16"],[.75,gt?"#332027":"#191824"],[1,"#0a0b12"]]));
    g.save();g.lineCap="round";g.lineJoin="round";
    if (gt) {
      trim(g,outline,null,"#18131c",35);
      trim(g,outline,null,metal(g,39,270),28);
      trim(g,outline,null,"#3e2828",16);
      trim(g,outline,null,p.mid,11);
      trim(g,outline,null,"#fff0c694",2);
    } else {
      trim(g,outline,null,"#080b12",79);
      trim(g,outline,null,p.mid,72);
      trim(g,outline,null,"#3a363a",61);
      trim(g,outline,null,"#201f29",51);
      trim(g,outline,null,"#070910",3);
      for(const s of [-1,1]) {
        g.save();g.scale(s,1);
        for(const y of [190,459,540,730])bolt(g,593+(y-131)*.087,y,7);
        trim(g,"M606 253 583 270 573 389 594 409 621 408",null,"#0c0d15",27);
        trim(g,"M606 253 583 270 573 389 594 409 621 408",null,"#514b45",18);
        trim(g,"M597 261 579 278 569 385 590 406",null,"#efa8778f",2);
        g.restore();
      }
      for(const x of [-445,-205,205,445])bolt(g,x,84,6);
    }
    trim(g,outline+"L720 825H-730Z",U.vgrad(g,88,317,[[0,"#17344760"],[1,"#19314800"]]));
    g.restore();
  }

  // 后视镜内的道路按当前累计里程向镜面消失点后退，偏移量与方向盘、横向位置联动。
  function rearMirror(g,cabin) {
    const gt=cabin.model==="gt",r=gt?21:7;
    panel(g,-10,-119,20,103,7,gt?metal(g,-95,-20):"#151722","#27202d",2);
    panel(g,-104,-30,208,60,r,gt?metal(g,-30,31):"#171b24","#090a11",2);
    if(!gt)panel(g,-100,-26,200,52,7,null,"#736662",1.6);
    panel(g,-94,-22,188,44,gt?15:4,U.vgrad(g,-22,22,[[0,"#363563"],[.39,"#bf6f7c"],[.53,"#d68e70"],[1,"#392334"]]));
    g.save();g.clip();
    trim(g,"M-95 6V-4L-65 -12H-50L-43 -4 -33 -8 -20 -5 -4 0 34 -7 57 -12 76 -5 96 -8V6Z","#5f364b");
    g.translate(cabin.steerRoll*118,2);g.rotate(-cabin.steerRoll*.31);
    const dx=cabin.playerX*43;
    trim(g,`M-4 0H4L${65+dx} 28H${dx-65}Z`,"#292232");
    for(let i=0;i<5;i++) {
      const t=1-(cabin.pos/(SEG*18)+i/5)%1, z=t*t;
      panel(g,dx*z,25*z,1+2*z,1+6*z,0,"#e8b45d");
      const x=-30-78*z;
      panel(g,x,-1-22*z,1+z,3+29*z,0,"#361e30");
      panel(g,x-7*z,-1-20*z,14*z,1,0,"#361e30");
    }
    g.restore();
    trim(g,"M-71 20 -42 -21H-25L-52 20Z","#fbe5c125");
    circle(g,0,26,1.8,gt?"#e2b98b":"#90cdb8");
  }

  function cabinFrame(g,cabin,W,H,hub,sill,top) {
    const gt=cabin.model==="gt";
    g.save();g.translate(hub,top);g.scale(W/1440,(sill-top)/800);
    windshield(g,cabin.model,cabin.paint);g.restore();
    const scale=Math.min(W*.00108,H*.00125,1.75);
    const mirrorX=hub+W*(cabin.dispatch && W>760 ? .09 : .173);
    g.save();g.translate(mirrorX,top+H*(gt ? .123 : .163));g.scale(scale,scale);
    rearMirror(g,cabin);g.restore();
    g.save();g.translate(hub,sill);g.scale(W/1440,H/900);
    g.drawImage(cabin.fascia,-1200,-32);
    g.restore();
  }

  // ---------------------------------------------------------------- 平滑弯道与坡度生成
  function buildTrack() {
    const r = U.rng(2026);
    const segs = [];
    const lastY = () => (segs.length ? segs[segs.length - 1].p2.world.y : 0);
    const cosEase = t => 0.5 - 0.5 * Math.cos(Math.PI * t);

    const add = (curve, y) => {
      const n = segs.length;
      segs.push({
        index: n,
        curve,
        sprites: [],
        decals: [],
        patch: null,
        crack: null,
        edgeChip: r() < 0.34 ? { side: r() < 0.5 ? -1 : 1, len: 0.04 + r() * 0.05 } : null,
        stud: n % 6 === 0,
        passingLine: Math.floor(n / 120) % 3 === 1,
        p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
        p2: { world: { y, z: (n + 1) * SEG }, camera: {}, screen: {} },
      });
    };

    const road = (enter, hold, leave, curve, dy) => {
      const y0 = lastY(), y1 = y0 + dy, total = enter + hold + leave;
      for (let i = 0; i < enter; i++) add(U.lerp(0, curve, cosEase(i / enter)), U.lerp(y0, y1, cosEase(i / total)));
      for (let i = 0; i < hold; i++) add(curve, U.lerp(y0, y1, cosEase((enter + i) / total)));
      for (let i = 0; i < leave; i++) add(U.lerp(curve, 0, cosEase(i / leave)), U.lerp(y0, y1, cosEase((enter + hold + i) / total)));
    };

    road(36, 22, 32, 0, 0);
    road(62, 52, 56, 1.32, 490);
    road(64, 76, 55,-1.8,-880);
    road(45, 40, 62, .85, 340);
    for (let k = 0; k < 16; k++) {
      const straight = r() < 0.26;
      const curve = straight ? 0 : (r() < 0.5 ? -1 : 1) * (0.75 + r() * 1.65);
      const dy = (r() - 0.5) * 2400 * (r() < 0.62 ? 1 : 0);
      road(45 + ((r() * 48) | 0), 55 + ((r() * 85) | 0), 45 + ((r() * 48) | 0), curve, dy);
    }
    road(90, 80, 90, 0, -lastY());

    // 连续多段沥青修补块与分叉灌缝龟裂（彻底告别单段横条感）
    const totalSegs = segs.length;
    for (let n = 12; n < totalSegs - 10; n++) {
      if (r() < 0.032) {
        const span = 3 + ((r() * 4) | 0);
        const lane = r() < 0.35 ? -0.44 : r() < 0.7 ? 0.44 : 0.04;
        const baseW = 0.22 + r() * 0.20;
        const dark = r() < 0.62;
        let prevW = baseW * (0.85 + r() * 0.25);
        for (let k = 0; k < span && n + k < totalSegs; k++) {
          const nextW = k === span - 1 ? baseW * 0.85 : baseW * (0.86 + r() * 0.28);
          segs[n + k].patch = {
            lane: lane + (r() - 0.5) * 0.03,
            w1: prevW,
            w2: nextW,
            dark,
            capStart: k === 0 ? (r() - 0.5) * 0.6 : 0,
            capEnd: k === span - 1 ? (r() - 0.5) * 0.6 : 0,
          };
          prevW = nextW;
        }
        n += span + 4;
      }
    }
    for (let n = 8; n < totalSegs - 8; n++) {
      if (r() < 0.085) {
        const len = 3 + ((r() * 4) | 0);
        let curX = (r() - 0.5) * 1.3;
        for (let k = 0; k < len && n + k < totalSegs; k++) {
          const nextX = U.clamp(curX + (r() - 0.5) * 0.38, -0.82, 0.82);
          segs[n + k].crack = {
            x0: curX,
            x1: nextX,
            bend: (r() - 0.5) * 0.26,
            branch: r() < 0.42 ? (r() < 0.5 ? -0.22 : 0.22) : 0,
          };
          curX = nextX;
        }
        n += len + 2;
      }
    }

    // 路边物件、更多沙地石块、灌木丛与地面高对比风纹贴花
    segs.forEach((s, n) => {
      // 电线杆全部放在右侧（offset +2.38），避免穿透左上角问候语区
      if (n % 18 === 0) {
        s.sprites.push({ img: "pole", v: (n / 18) % 4 === 0 ? 1 : 0, offset: 2.38, w: 360, h: 5500, pole: true });
      }
      // 左侧低矮木栅栏
      if (n % 10 === 0) {
        s.sprites.push({ img: "fence", offset: -1.68, w: 125, h: 660, fence: true });
      }
      // 路边小反光桩
      if (n % 44 === 22) {
        s.sprites.push({ img: "post", offset: -1.18, w: 110, h: 520 });
      }
      if (n % 44 === 40) {
        s.sprites.push({ img: "post", offset: 1.18, w: 110, h: 520 });
      }
      // 偶尔出现的纯装饰性小弯道标牌
      if (n % 260 === 130) {
        s.sprites.push({ img: "warn", offset: 1.44, w: 340, h: 720 });
      }

      // 仙人掌、仙人掌饼、砂岩巨石、随风灌木（增加沙地石块与灌木丛密度）
      if (r() < 0.62) {
        const side = r() < 0.48 ? -1 : 1;
        // 左侧尽量避开极远外缘（防巨大仙人掌侵入左上问候区），近路肩侧正常点缀
        const off = side < 0 ? -(1.85 + r() * 3.8) : (1.85 + r() * 5.8);
        const kind = r();
        if (kind < 0.26) {
          s.sprites.push({ img: "cactus", v: (r() * 6) | 0, offset: off, w: 980 + r() * 140, h: 2200 + r() * 1200, tallLeft: side < 0 });
        } else if (kind < 0.40) {
          s.sprites.push({ img: "prickly", v: (r() * 4) | 0, offset: off * 0.92, w: 720 + r() * 240, h: 0 });
        } else if (kind < 0.56) {
          s.sprites.push({ img: "rock", v: (r() * 5) | 0, offset: off * 1.08, w: 1250 + r() * 1400, h: 0 });
        } else if (kind < 0.78) {
          s.sprites.push({ img: "bush", v: (r() * 4) | 0, offset: off * 0.92, w: 820 + r() * 360, h: 0, sway: true });
        } else {
          s.sprites.push({ img: "dryGrass", v: (r() * 4) | 0, offset: side * (1.42 + r() * 4.4), w: 640 + r() * 260, h: 0, sway: true });
        }
      }

      // 沙地近中景碎石块群（几乎每段两侧都有零散石块与低矮荒草，告别沙地光滑感）
      if (r() < 0.58) {
        const side = r() < 0.5 ? -1 : 1;
        s.sprites.push({
          img: r() < 0.65 ? "smallRock" : "dryGrass",
          v: (r() * 4) | 0,
          offset: side * (1.36 + r() * 5.6),
          w: 520 + r() * 380,
          h: 0,
          sway: false,
        });
      }

      // 沙地透视风纹与砾石斑（每段 1–2 个）
      const decCount = r() < 0.45 ? 2 : 1;
      for (let d = 0; d < decCount; d++) {
        const side = d === 0 ? (r() < 0.5 ? -1 : 1) : (r() < 0.5 ? 1 : -1);
        s.decals.push({
          v: (r() * 8) | 0,
          offset: side * (1.45 + r() * 6.2),
          w: 1750 + r() * 1450,
          h: 500 + r() * 340,
        });
      }
    });
    return segs;
  }

  // ---------------------------------------------------------------- 场景注册
  LP.scene({
    id: "road",
    finishes,
    art: { src: "img/scenes/road.webp", focus: .50, hint: "点公路或按空格鸣笛，留意路边的走鹃和风滚草" },
    name: "西部公路",
    actionLabel: "鸣笛",
    tagline: "沿峡谷向西，穿过落日下的弯道",
    icon: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.4 2 3 14M9.6 2 13 14M8 3.2v1.6M8 7v2M8 11.4v2.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    carriers: [],

    init(S, resized) {
      buildSprites();
      this.segs = this.segs || buildTrack();
      this.trackLen = this.segs.length * SEG;
      this.pos = this.pos || 0;
      this.totalPos = this.totalPos || this.pos;
      this.bgX = this.bgX || 0;
      this.camPitch = this.camPitch || 0;
      this.steerRoll = this.steerRoll || 0;
      this.playerX = this.playerX ?? .29;
      this.carSpeedFactor = this.carSpeedFactor ?? 1;
      this.hawk = this.hawk || { angle: 0.4, cx: 0.72, cy: 0.21, rx: 0.085, ry: 0.032 };
      this.dustDevil = this.dustDevil || { x: 0.22, dir: 1, phase: 0 };
      this.eggs = this.eggs || [];
      this.eggTimer = this.eggTimer ?? U.rand(12, 20);
      this.turn = this.turn || 0;
      this.lean = this.lean || 0;
      this.velocity = this.velocity ?? 1;
      this.burst = this.burst || 0;
      this.headX = this.headX || 0;
      this.headY = this.headY || 0;
      this.eggNext = this.eggNext || "tumbleweed";
      this.eggNextDir = this.eggNextDir || 1;
      this.dust = this.dust || Array.from({ length: 22 }, (_, i) => ({
        x: (i * 0.137) % 1,
        y: 0.52 + ((i * 0.271) % 0.4),
        sp: 0.45 + (i % 5) * 0.22,
        sz: 1 + (i % 3) * 0.85,
        mote: i % 2 === 0,
      }));

      // 拖动同一朝向的窗口可以复用旧贴图。手机全屏或旋转时立即按新投影重绘，
      // 否则前几帧会沿用半屏的山体和引擎盖高度。
      clearTimeout(this._resizeTimer);
      const sameLayout = this.compact === S.compact && this.landscape === (S.W >= S.H);
      if (resized && this.sky && sameLayout) {
        this.frame(S);
        this._resizeTimer = setTimeout(() => {
          if (LP.stage.scene === this) { this.prerender(S); S.dirty=true; }
        }, 120);
      } else {
        this.prerender(S);
      }

      if (!this._safe) {
        this._safe = true;
        S.on("safe", () => {
          if (S.scene === this) this.frame(S);
        });
      }
    },

    dispose() {
      clearTimeout(this._resizeTimer);
      this.eggs.length = this.carriers.length = 0;
      this.burst = 0;
      this.sky = this.layers = this.desertBase = this.hood = this.cluster = this.wheel = this.fascia = null;
      this.segs = null;
      this.headX = this.headY = this.turn = this.lean = this.steerRoll = 0;
      this.playerX = .29;
      this.carSpeedFactor = 1;
      for (const key of Object.keys(IMG)) delete IMG[key];
      NOISE_TBL = GRIT_TBL = null;
    },

    frame(S) {
      const { W, H } = S;
      this.zen = S.zen;
      this.dispatch = !S.zen && document.body.classList.contains("dispatch");
      const narrow = W <= 760;
      this.hy = H * (this.dispatch ? .469 : narrow && this.zen ? .47 : .482);
      this.depth = U.clamp(H / W * 1.57,.77,1.8);
      const safeW = Math.max(240, S.safe.r - S.safe.l);
      this.vpBaseX = this.dispatch ? W*.5 : S.safe.cx + safeW * (this.zen ? 0 : narrow ? .145 : .161);
    },

    prerender(S) {
      this.frame(S);
      const {W,H} = S, narrow = W <= 760, hy=this.hy;
      this.compact = S.compact;
      this.landscape = W >= H;
      this.sky = buildSky(W*1.66, H, hy+H*.165, this.vpBaseX+W*.33);
      this.skyOrigin = this.vpBaseX;

      this.desertBase = buildDesertBase(W, H, hy);

      // 4 层渐远方山（越来越多粉紫雾气与中央夕阳峡谷山口，移动端适当降低高度避免压住问候区）
      const mScale = narrow ? 1.18 : 1.6;
      const passC = (this.vpBaseX / (W * 1.55));
      this.layers = [
        {
          c: buildMesaLayer(W, H, { seed: 1.7, heightRatio: 0.22 * mScale, amp: 0.88, plateau: 0.62, freq: 0.0021, gullyFreq: 0.025, passCenter: passC, passDepth: 0.74, base: "#9f5a70", lit: "#cf8375", shadow: "#743e5d", rim: "#f2a988", rimStrength: 0.3, footFog: 0.72, sunBias: 0.55 }),
          k: 0.1,
        },
        {
          c: buildMesaLayer(W, H, { seed: 4.3, heightRatio: 0.18 * mScale, amp: 0.84, plateau: 0.56, freq: 0.0029, gullyFreq: 0.04, passCenter: passC, passDepth: 0.78, base: "#7e3d59", lit: "#d97a5a", shadow: "#4e2241", rim: "#ffbe7e", rimStrength: 0.48, footFog: 0.52, sunBias: 0.72 }),
          k: 0.24,
        },
        {
          c: buildMesaLayer(W, H, { seed: 9.1, heightRatio: 0.135 * mScale, amp: 0.82, plateau: 0.52, freq: 0.0041, gullyFreq: 0.055, passCenter: passC, passDepth: 0.7, base: "#5a2744", lit: "#c76449", shadow: "#33142b", rim: "#ffcb86", rimStrength: 0.64, footFog: 0.36, sunBias: 0.82 }),
          k: 0.46,
        },
        {
          c: buildMesaLayer(W, H, { seed: 16.4, heightRatio: 0.08 * mScale, amp: 0.8, plateau: 0.48, freq: 0.0064, gullyFreq: 0.08, passCenter: passC, passDepth: 0.55, base: "#3d1a32", lit: "#9c4a3f", shadow: "#230d1d", rim: "#ffd48f", rimStrength: 0.72, footFog: 0.24, sunBias: 0.9 }),
          k: 0.74,
        },
      ];

      this.fitVehicle(S);
    },

    // 换车仅重建近处零件，不碰道路、路旁消息、玩家输入或行驶进度。
    fitVehicle(S) {
      const { W,H } = S;
      const { model, color } = LP.garage?.current || { model:"open", color:"cherry" };
      if (this.model!==model || !this.wheel) {
        this.wheel = model==="open" ? null : cabinWheel(model);
        this.cluster = model==="open" ? null : instruments(model);
        this.fascia = model==="open" ? null : fascia(model);
      }
      this.model = model;
      this.paint = finishes[color];
      const car = buildCarCockpit(W*1.32, H*1.13, W*.66, W<=760, model, this.paint);
      this.hood = car.hood;
      this.hoodH = car.hoodH;
    },

    interact(x,y,S) {
      if (S.reduceMotion || this.burst>.78 || !this.segs) return;
      this.burst = 1;
      const kind = this.eggNext;
      this.spawnEgg(kind);
      const e = this.eggs[this.eggs.length-1];
      const side = x < this.vpBaseX ? -1 : 1;
      e.offset = side * (kind==="tumbleweed" ? 1.2 : 1.6);
      e.dir = -side;
      e.vx = -side * (kind==="tumbleweed" ? 1.78 : 3.8);
      e.worldZ = this.totalPos + (kind==="tumbleweed" ? 39 : 47)*SEG;
      this.eggTimer = U.rand(18,34);
    },

    spawn(idea, S) {
      const N = this.segs.length;
      const t = idea.type;
      const c = { idea, alive: true, revealed: false, x: null, y: null, r: 64 };
      const narrow = S.W < 760 || (S.safe.r - S.safe.l) < 920;

      // 多载体同场防重叠：计算所有在场载体的最远 Z，确保前后至少错开 52 段以上
      let maxActiveZ = this.totalPos + 40 * SEG;
      let hasActiveBison = false;
      for (const ex of this.carriers) {
        if (!ex.alive) continue;
        if (ex.worldZ > maxActiveZ) maxActiveZ = ex.worldZ;
        if (ex.kind === "bison") hasActiveBison = true;
      }
      const ensureSeparatedZ = baseZ => Math.max(baseZ, maxActiveZ + 54 * SEG);

      if (t === "risk") {
        // 留意 · 巨大美洲野牛慢悠悠走到路中停步，扭头盯着你嚼草甩尾再走开
        c.kind = "bison";
        c.dir = hasActiveBison ? -1 : 1;
        c.worldZ = ensureSeparatedZ(this.totalPos + 132 * SEG);
        c.fwdSpeed = 0;
        c.offset = c.dir > 0 ? -2.45 : 2.65;
        c.stopOffset = 0.14;
        c.speed = 1.45;
        c.phase = "enter"; // enter -> turning -> stare -> turnBack -> exit
        c.turnT = 0;
        c.stareTimer = 0;
        c.blinkAt = 0.65;
      } else if (t === "people") {
        // 人才 · 牛仔骑着鸵鸟在右路肩和你的车赛跑，并排时最清楚揭晓
        c.kind = "cowboy";
        c.worldZ = ensureSeparatedZ(this.totalPos + 96 * SEG);
        c.fwdSpeed = SPEED * 0.45;
        c.offset = narrow ? 0.96 : 1.32;
        c.revealAhead = narrow ? 26.0 : 30.8;
        c.raceTimer = 0;
        c.phase = "approach"; // approach -> race -> sprintAway
      } else if (t === "good" && idea.rule !== "ytd_milestone") {
        // 喜讯 · 路边木结构鹅颈射灯大广告牌
        c.kind = "board";
        c.worldZ = ensureSeparatedZ(this.totalPos + 158 * SEG);
        c.fwdSpeed = 0;
        c.offset = narrow ? 1.16 : 1.48;
        c.w = narrow ? 2580 : 2800;
        c.h = Math.round(c.w * 0.678);
        c.img = boardImg(idea, LP.TYPES[t].color);
        c.revealAhead = narrow ? 30 : 41;
      } else if (idea.rule === "ytd_milestone") {
        // 喜讯（年度里程碑）· 砂岩雕琢石碑
        c.kind = "mile";
        c.worldZ = ensureSeparatedZ(this.totalPos + 148 * SEG);
        c.fwdSpeed = 0;
        c.offset = narrow ? 1.04 : 1.24;
        c.w = narrow ? 1480 : 1180;
        c.h = Math.round(c.w * 1.26);
        c.img = milestoneImg(idea, LP.TYPES[t].color);
        c.revealAhead = narrow ? 30 : 35;
      } else {
        // 机会 · 绿色高速路牌
        c.kind = "sign";
        c.worldZ = ensureSeparatedZ(this.totalPos + 156 * SEG);
        c.fwdSpeed = 0;
        c.offset = narrow ? 1.14 : 1.44;
        c.w = narrow ? 2340 : 2460;
        c.h = Math.round(c.w * 0.718);
        c.img = signImg(idea, LP.TYPES[t].color);
        c.revealAhead = narrow ? 30 : 39;
      }
      c.seg = ((Math.floor(c.worldZ / SEG) % N) + N) % N;
      this.carriers.push(c);
      return c;
    },

    /** 偶发彩蛋生成器（风滚草 / 远处走鹃） */
    spawnEgg(kind) {
      const k = kind || this.eggNext;
      this.eggNext = k === "tumbleweed" ? "roadrunner" : "tumbleweed";
      if (k === "tumbleweed") {
        this.eggs.push({
          kind: "tumbleweed",
          worldZ: this.totalPos + 42 * SEG,
          fwdSpeed: SPEED * 0.88,
          offset: -2.4,
          vx: 1.75,
          rot: 0,
          bouncePh: 0,
          dust: [],
          alive: true,
        });
      } else {
        const dir = this.eggNextDir || 1;
        this.eggNextDir = -dir;
        this.eggs.push({
          kind: "roadrunner",
          worldZ: this.totalPos + 64 * SEG,
          fwdSpeed: SPEED * 0.96,
          dir,
          offset: -2.8 * dir,
          vx: 5.0 * dir,
          trail: [],
          trailAcc: 0,
          alive: true,
        });
      }
    },

    update(dt, t, S, raw = dt) {
      if (this.zen !== S.zen) this.frame(S);
      const N = this.segs.length;

      // 若有野牛正在路中间停步挡路，跑车优雅减速礼让，待野牛走过右车道后加速恢复
      let targetSpeed = 1;
      for (const c of this.carriers) {
        if (c.kind === "bison" && c.alive) {
          const ahead = (c.worldZ - this.totalPos) / SEG;
          const blocking = c.phase !== "exit" || (c.dir > 0 ? c.offset < 1.35 : c.offset > -0.95);
          if (ahead > 22 && ahead < 72 && blocking) {
            const want = (c.phase === "turning" || c.phase === "stare" || c.phase === "turnBack")
              ? 0.015
              : U.clamp((ahead - 35) / 32, 0.03, 1);
            targetSpeed = Math.min(targetSpeed, want);
          }
        }
      }
      const rate = targetSpeed < this.carSpeedFactor ? 4.2 : 2.2;
      this.carSpeedFactor += (targetSpeed - this.carSpeedFactor) * Math.min(1, raw * rate);

      const v=S.view || {};
      const damp=rate=>1-Math.exp(-rate*raw);
      const steer=v.steer || 0, throttle=v.throttle || 0;
      this.burst=Math.max(0,this.burst-raw*.76);
      const pedal=S.reduceMotion ? 0 : (v.speed ?? 1);
      // 减速礼让的约束独立于油门；高速时限制制动距离，防止穿过野牛。
      const surge=Math.sin(this.burst*Math.PI)*.42;
      let ratio=pedal*(1+surge)*this.carSpeedFactor;
      for(const c of this.carriers) {
        if(c.kind==="bison" && c.phase!=="exit") {
          const ahead=(c.worldZ-this.totalPos)/SEG;
          ratio=Math.min(ratio,Math.max(0,(ahead-32)*.045));
        }
      }
      this.velocity=ratio;
      const step = SPEED * ratio * dt;
      this.pos = (this.pos + step) % this.trackLen;
      this.totalPos += step;

      const segIdx = Math.floor(this.pos / SEG) % N;
      const seg = this.segs[segIdx];
      const lookSeg = this.segs[(segIdx + 12) % N];
      this.bgX += (seg.curve * step) / SEG * .00071;
      const side=v.side || 0;
      const lane=side < 0 ? .29 + side*1.02 : .29 + side*.48;
      this.playerX += (lane-this.playerX)*damp(12);
      this.headX += ((v.yaw || 0)-this.headX)*damp(15);
      this.headY += ((v.pitch || 0)-this.headY)*damp(15);
      this.turn += (steer*.97+lookSeg.curve*.158-this.turn)*damp(8);
      this.lean += (throttle*.19+surge*.62-this.lean)*damp(6);

      const slope = U.clamp((lookSeg.p2.world.y - seg.p1.world.y) / (12 * SEG), -0.18, 0.18);
      this.camPitch += (slope - this.camPitch) * Math.min(1, dt * 3.8);
      this.steerRoll += (U.clamp(seg.curve*ratio*.011+steer*.04,-.062,.062)-this.steerRoll)*damp(5);

      for (const c of this.carriers) {
        if (c.kind === "bison") {
          const ahead = (c.worldZ - this.totalPos) / SEG;
          c.seg = ((Math.floor(c.worldZ / SEG) % N) + N) % N;

          if (c.phase === "enter") {
            const spd = ahead < 120 ? c.speed : c.speed * 0.25;
            c.offset += c.dir * spd * dt;
            const reached = c.dir > 0 ? c.offset >= c.stopOffset : c.offset <= c.stopOffset;
            if(reached) c.offset=c.stopOffset;
            if (reached && ahead < 72) {
              c.phase = "turning";
              c.turnT = 0;
            }
          } else if (c.phase === "turning") {
            c.turnT = Math.min(1, c.turnT + raw * 2.6);
            if (!c.revealed && c.x != null && c.turnT >= 0.85) {
              LP.stage.reveal(c);
            }
            if (c.turnT >= 1) {
              c.phase = "stare";
              c.stareTimer = 0;
            }
          } else if (c.phase === "stare") {
            c.stareTimer += raw;
            if (!c.revealed && c.x != null) {
              LP.stage.reveal(c);
            }
            const waitDur = this.carriers.length > 1 ? 1.15 : 1.65;
            if (c.stareTimer >= waitDur) {
              c.phase = "turnBack";
            }
          } else if (c.phase === "turnBack") {
            c.turnT = Math.max(0, c.turnT - raw * 2.9);
            if (c.turnT <= 0) {
              c.phase = "exit";
            }
          } else {
            // 悠闲继续横穿公路走进右侧荒漠灌木丛，直到完全离开画框
            c.offset += c.dir * (c.speed * 1.25) * dt;
            if ((c.dir > 0 && c.offset > 4.6) || (c.dir < 0 && c.offset < -4.6) || ahead < -2) {
              c.alive = false;
            }
          }
        } else if (c.kind === "cowboy") {
          const aheadBefore = (c.worldZ - this.totalPos) / SEG;
          if (c.phase === "approach") {
            // 如果前方有野牛挡道停下，鸵鸟先配合减速等待；正常情况下让跑车追上至并排赛跑位置
            const baseFwd = SPEED * ratio * .46;
            c.fwdSpeed = aheadBefore < 40 ? U.lerp(baseFwd, SPEED * ratio * 0.96, U.clamp((40 - aheadBefore) / 10, 0, 1)) : baseFwd;
            c.worldZ += c.fwdSpeed * dt;
            const aheadNow = (c.worldZ - this.totalPos) / SEG;
            if (aheadNow <= c.revealAhead + 2) {
              c.phase = "race";
              c.raceTimer = 0;
            }
          } else if (c.phase === "race") {
            // 和车并排驰骋！保持在清晰好位置展示驼毛与牛仔挥手
            c.raceTimer += raw;
            c.fwdSpeed = SPEED * 0.98 * ratio;
            c.worldZ += c.fwdSpeed * dt;
            const aheadNow = (c.worldZ - this.totalPos) / SEG;
            if (aheadNow < c.revealAhead - 1.5) c.worldZ = this.totalPos + (c.revealAhead - 1.5) * SEG;
            if (!c.revealed && c.x != null && c.raceTimer >= 0.28) {
              LP.stage.reveal(c);
            }
            if (c.revealed && c.raceTimer >= 1.45) {
              c.phase = "sprintAway";
            }
          } else {
            // 揭晓后鸵鸟突然发力超车，沿着右路肩斜向前方夕阳沙地狂奔消失
            c.fwdSpeed = SPEED * (ratio + .52);
            c.worldZ += c.fwdSpeed * dt;
            c.offset += dt * 0.55;
            const aheadNow = (c.worldZ - this.totalPos) / SEG;
            if (aheadNow > 132 || c.offset > 4.4) c.alive = false;
          }
          c.seg = ((Math.floor(c.worldZ / SEG) % N) + N) % N;
        } else {
          // 静止路牌/广告牌/里程碑：揭晓后随汽车正常向前驶过右窗边缘自然离场（不卡在角落）
          const ahead = (c.worldZ - this.totalPos) / SEG;
          c.seg = ((Math.floor(c.worldZ / SEG) % N) + N) % N;
          if (!c.revealed && c.x != null && ahead <= c.revealAhead) {
            LP.stage.reveal(c);
          }
          if (ahead < -2 || (c.revealed && c.exited)) {
            c.alive = false;
          }
        }
      }
      this.carriers = this.carriers.filter(c => c.alive);

      // 偶发彩蛋调度（40～60 秒一次，避开载体揭晓窗口）
      if (!S.reduceMotion) {
        this.eggTimer -= raw;
        if (this.eggTimer <= 0) {
          const busy = this.carriers.some(c => {
            const ah = (c.worldZ - this.totalPos) / SEG;
            return ah > 12 && ah < 95;
          });
          if (busy) {
            this.eggTimer = 3.2;
          } else {
            this.spawnEgg();
            this.eggTimer = U.rand(22, 42);
          }
        }
      }

      // 更新偶发彩蛋运动与烟尘拖尾
      for (const e of this.eggs) {
        if (e.kind === "tumbleweed") {
          const prevSin = Math.abs(Math.sin(e.bouncePh));
          e.worldZ += e.fwdSpeed * ratio * dt;
          e.offset += e.vx * dt;
          e.rot += Math.sign(e.vx) * 5.2 * dt;
          e.bouncePh += 7.2 * dt;
          const curSin = Math.abs(Math.sin(e.bouncePh));
          if (prevSin > 0.16 && curSin <= 0.16 && e.dust) {
            e.dust.push({ offset: e.offset, age: 0, maxAge: 0.65 });
          }
          if (e.dust) {
            for (const dp of e.dust) dp.age += dt;
            e.dust = e.dust.filter(dp => dp.age < dp.maxAge);
          }
          const ah = (e.worldZ - this.totalPos) / SEG;
          if (Math.abs(e.offset) > 4.0 || ah < 2) e.alive = false;
        } else {
          e.worldZ += e.fwdSpeed * ratio * dt;
          e.offset += e.vx * dt;
          e.trailAcc += dt;
          if (Math.abs(e.offset) < 3.4 && e.trailAcc > 0.032) {
            e.trailAcc = 0;
            e.trail.push({ offset: e.offset - e.dir * 0.22, age: 0, maxAge: 1.15, r: U.rand(0.8, 1.3) });
          }
          for (const tp of e.trail) tp.age += dt;
          e.trail = e.trail.filter(tp => tp.age < tp.maxAge);
          const ah = (e.worldZ - this.totalPos) / SEG;
          if ((Math.abs(e.offset) > 4.2 && e.trail.length === 0) || ah < 2) e.alive = false;
        }
      }
      this.eggs = this.eggs.filter(e => e.alive);

      // 空中盘旋的鹰与远方尘卷风
      this.hawk.angle += dt * 0.26;
      this.dustDevil.phase += dt * 2.4;
      this.dustDevil.x += dt * 0.0032 * this.dustDevil.dir;
      if (this.dustDevil.x > 0.36 || this.dustDevil.x < 0.14) this.dustDevil.dir *= -1;

      if (!S.reduceMotion) {
        const dustScale = 0.2 + 0.8 * ratio;
        for (const d of this.dust) {
          d.y += dt * d.sp * dustScale * (d.mote ? 0.08 : 0.2);
          d.x += (d.x - 0.54) * dt * d.sp * dustScale * (d.mote ? 0.12 : 0.45);
          if (d.y > 0.94 || d.x < -0.05 || d.x > 1.05) {
            d.x = 0.18 + ((d.x * 7.3 + 0.37) % 0.64);
            d.y = 0.52;
          }
        }
      }
    },

    // 针孔相机：先绕竖轴左右观察，再绕水平轴抬头。两侧物体各有独立的相机深度。
    projectPoint(out,x,y,z) {
      const along=z*this.cosA+x*this.sinA;
      const depth=along*this.cosB+y*this.sinB;
      const unit=this.focal/Math.max(60,depth);
      out.x=this.vpBaseX+(x*this.cosA-z*this.sinA)*unit;
      out.y=this.horizon-(y*this.cosB-along*this.sinB)*unit;
      out.scale=depth>60 ? unit/this.halfW : 0;
      out.w=unit*ROAD_W/this.cosA;
      out.depth=depth;
      return out;
    },

    project(p,x,camY,camZ) {
      const q=p.camera;
      q.x=-x; q.y=p.world.y-camY; q.z=p.world.z-camZ;
      this.projectPoint(p.screen,q.x,q.y,q.z);
    },

    // 沿投影前的曲线插值，避免快速移动的动物在分段之间跳动。
    onTrack(seg,offset,frac=0) {
      const a=seg.p1.camera, b=seg.p2.camera;
      return this.projectPoint(this.point,U.lerp(a.x,b.x,frac)+offset*ROAD_W,
                               U.lerp(a.y,b.y,frac),U.lerp(a.z,b.z,frac));
    },

    draw(g, S) {
      const { W, H } = S;
      const N = this.segs.length;
      const F = W / 2;
      const narrow = W <= 760;
      this.point = this.point || {};
      this.halfW = F;
      this.camDepth=this.depth/(1+Math.max(0,this.velocity-1)*.061);
      this.focal=this.camDepth*F;
      const yaw=Math.atan(.285*W/this.focal)*this.headX+this.steerRoll*.4;
      const elevation=Math.atan(.176*H/this.focal)*this.headY;
      this.sinA=Math.sin(yaw); this.cosA=Math.cos(yaw);
      this.sinB=Math.sin(elevation); this.cosB=Math.cos(elevation);
      const panX=-this.focal*Math.tan(yaw)/this.cosB;
      const vpX = this.vpBaseX+panX;
      const pitchPx = U.clamp(this.camPitch * this.camDepth * F * 0.28, -H * 0.075, H * 0.075);
      this.horizon=this.hy+pitchPx+this.lean*H*.038;
      const hyDyn = this.horizon + this.focal*Math.tan(elevation);
      const sunX = vpX + W*.015 - Math.sin(this.bgX)*W*.086;
      const sunY = hyDyn - H * (narrow ? .084 : .092);
      const sr = Math.min(W, H) * (narrow ? .064 : .044);

      // 1. 暮色天空与太阳光晕
      const skyShiftY = (hyDyn-this.hy)*.79;
      const backdropPan = panX + this.vpBaseX - this.skyOrigin;
      g.fillStyle = "#0f0924";
      g.fillRect(0, 0, W, hyDyn + 6);
      // 连续调整窗口时按当前视口铺满天空。
      if (this.sky) g.drawImage(this.sky, U.clamp(backdropPan*.8, -W*.33, W*.33)-W*.33,
        Math.min(0, skyShiftY-H*.165), W*1.66, skyHeight(H));

      // 太阳体积辉光与柔边缘光盘
      g.save();
      g.globalCompositeOperation = "lighter";
      U.glow(g, sunX, sunY, sr * 10, "#ff8b46", 0.27);
      U.glow(g, sunX, sunY, sr * 3.8, "#ffc66b", 0.49);
      g.restore();

      const sunGrad = g.createRadialGradient(sunX, sunY, sr * 0.2, sunX, sunY, sr * 1.15);
      sunGrad.addColorStop(0, "#fff8e6");
      sunGrad.addColorStop(0.75, "#ffdd96");
      sunGrad.addColorStop(1, "rgba(255, 198, 110, 0)");
      g.fillStyle = sunGrad;
      g.beginPath();
      g.arc(sunX, sunY, sr * 1.15, 0, Math.PI * 2);
      g.fill();

      // 2. 4 层方山视差
      for (const L of this.layers) {
        const lw = L.c.width;
        const off = (((this.bgX * (.072+L.k*.54) - backdropPan/lw) % 1) + 1) % 1 * lw;
        const y = hyDyn - L.c.height + 3;
        for(let x=-off;x<W;x+=lw) g.drawImage(L.c,x,y,lw+.45,L.c.height);
      }

      // 3. 远景沙地底图
      if (this.desertBase) {
        g.drawImage(this.desertBase, 0, hyDyn - 2, W, H - hyDyn + 4);
      }

      // 4. 远方荒漠尘卷风 + 高空盘旋雄鹰
      g.save(); g.translate(panX,0);
      this.drawDustDevil(g, W, H, hyDyn, S);
      this.drawHawk(g, W, H, skyShiftY, S);
      g.restore();

      // 5. 道路投影与分段绘制（消除条纹，增加粗糙沥青颗粒贴图、多段补丁、连续龟裂与道钉）
      const baseSeg = this.segs[Math.floor(this.pos / SEG) % N];
      const pct = (this.pos % SEG) / SEG;
      const camY = U.lerp(baseSeg.p1.world.y, baseSeg.p2.world.y, pct) + CAM_H;
      let x = 0, dx = -(baseSeg.curve * pct), maxy = H;

      const drawn = [];
      for (let n = 0; n < DRAW; n++) {
        const seg = this.segs[(baseSeg.index + n) % N];
        const looped = seg.index < baseSeg.index;
        const camZ = this.pos - (looped ? this.trackLen : 0);
        this.project(seg.p1, this.playerX * ROAD_W - x, camY, camZ);
        this.project(seg.p2, this.playerX * ROAD_W - x - dx, camY, camZ);
        x += dx;
        dx += seg.curve;
        seg.clip = maxy;
        seg.n = n;
        drawn.push(seg);
        if (seg.p2.screen.depth <= 65 || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxy) continue;
        const fog = 1 - Math.exp(-Math.pow((n / DRAW) * 2.1, 2));
        this.segment(g, W, seg, fog, sunX, S);
        maxy = seg.p2.screen.y;
      }

      // 骨料表面只带少许低对比度颗粒，远景的沙粒则融进暖色尘雾。
      const veilY = hyDyn-H*.088;
      const dustFog = U.vgrad(g,veilY,hyDyn+H*.111,[
        [0,"#eea57600"],[.29,"#f1a06e38"],[.44,"#e6a076cc"],[.62,"#df917382"],[1,"#db8c7b00"]]);
      g.fillStyle=dustFog;
      g.fillRect(0,veilY,W,H*.20);

      // 6. 先画地面风纹与砾石贴花（最贴近地面，不参与立体阴影）
      for (let i = drawn.length - 1; i > 0; i--) {
        const seg = drawn[i], s = seg.p1.screen.scale;
        if (!(s > 0) || seg.p1.screen.y > seg.clip+1) continue;
        const fog = 1 - Math.exp(-Math.pow((seg.n / DRAW) * 2.1, 2));
        if (fog > 0.80) continue;
        const tier = fog < 0.18 ? 0 : fog < 0.44 ? 1 : fog < 0.68 ? 2 : 3;
        const fade = U.clamp((DRAW - seg.n) / 50, 0, 1) * (1 - fog * 0.35);
        for (const dec of seg.decals) {
          const img = IMG.sandDecal[dec.v][tier];
          const pt=this.onTrack(seg,dec.offset);
          const dw = dec.w * pt.scale * F, dh = dec.h * pt.scale * F;
          if (pt.x+dw/2<0 || pt.x-dw/2>W || pt.y>H) continue;
          this.sprite(g,img,pt.x-dw*.5,pt.y-dh*.5,dw,dh,H,fade*.76);
        }
      }

      // 7. 远→近绘制路边物件、投向镜头的长影、悬链线、灌木摇曳、运动模糊、彩蛋与点子载体（按 worldZ 远→近排序）
      let lastPole = null;
      let lastFence = null;
      const byIndex = new Map();
      const sortedCarriers = [...this.carriers].sort((a, b) => b.worldZ - a.worldZ);
      for (const c of sortedCarriers) {
        byIndex.set(c.seg, (byIndex.get(c.seg) || []).concat(c));
      }
      const eggsByIndex = new Map();
      for (const e of this.eggs) {
        const eSeg = ((Math.floor(e.worldZ / SEG) % N) + N) % N;
        eggsByIndex.set(eSeg, (eggsByIndex.get(eSeg) || []).concat(e));
      }

      for (let i = drawn.length - 1; i > 0; i--) {
        const seg = drawn[i], s = seg.p1.screen.scale;
        if (!(s > 0)) continue;
        const fog = 1 - Math.exp(-Math.pow((seg.n / DRAW) * 2.1, 2));
        const fade = U.clamp((DRAW - seg.n) / 48, 0, 1);
        const tier = fog < 0.16 ? 0 : fog < 0.44 ? 1 : fog < 0.70 ? 2 : 3;

        for (const sp of seg.sprites) {
          // 载体附近 8 段内隐藏纯装饰小标牌/反光桩，避免穿插挡住点子文字与鸵鸟牛仔
          if ((sp.img === "post" || sp.img === "warn") && this.carriers.some(cc => Math.abs((cc.seg - seg.index + N) % N) <= 8 || Math.abs((seg.index - cc.seg + N) % N) <= 8)) {
            continue;
          }
          let bank;
          if (sp.img === "cactus") bank = (sp.offset < 0 ? IMG.cactusL : IMG.cactus)[sp.v];
          else if (sp.img === "rock") bank = (sp.offset < 0 ? IMG.rockL : IMG.rock)[sp.v];
          else if (sp.img === "prickly") bank = IMG.prickly[sp.v];
          else if (sp.img === "bush") bank = IMG.bush[sp.v];
          else if (sp.img === "smallRock") bank = IMG.smallRock[sp.v];
          else if (sp.img === "dryGrass") bank = IMG.dryGrass[sp.v];
          else if (sp.img === "pole") bank = IMG.pole[sp.v];
          else bank = IMG[sp.img];

          const img = bank[tier];
          const pt = this.onTrack(seg, sp.offset);
          if(!pt.scale) continue;
          const sw = sp.w * pt.scale * F;
          const sh = sp.h ? sp.h * pt.scale * F : (sw * img.height) / img.width;
          const sx = pt.x, sy=pt.y;
          if ((sx+sw<0 || sx-sw>W || sw<.75) && !sp.pole && !sp.fence) continue;
          const clip=seg.p1.screen.y>seg.clip+1 ? seg.clip : H;

          // 左上角问候区净空保护：压暗或淡出紧贴左边缘且挺入左上问候区的巨柱仙人掌
          let spAlpha = fade;
          if (sp.tallLeft && !this.zen && !narrow && sx < 540 && sy - sh < 435) {
            spAlpha *= U.clamp((sx - 180) / 360, 0.12, 0.48);
          }

          // 太阳在前方，地面投影朝镜头方向拉长并略向太阳反侧偏斜
          if (sy < clip && sw > 3 && fog < 0.8) {
            this.castShadow(g, sx, sy, sw, sh, sunX, (1 - fog) * 0.42 * (spAlpha / Math.max(0.01, fade)), sp.pole || sp.fence);
          }

          // 近处快速掠过物体的径向运动模糊拖影
          if (!S.reduceMotion && this.velocity > 0.35 && seg.n < 26 && sw > 18 && sy < clip) {
            const blurT = ((26 - seg.n) / 26) * this.velocity;
            const vx = (sx - vpX) * 0.05 * blurT;
            const vy = (sy - hyDyn) * 0.032 * blurT;
            this.sprite(g, img, sx - sw / 2 + vx, sy - sh + vy, sw, sh, clip, spAlpha * .15 * blurT);
          }

          // 荒漠灌木与干草随风轻晃（贴地锚点剪切）
          if (sp.sway && !S.reduceMotion && sw > 10 && sy < clip) {
            const skew = Math.sin(S.t * 2.8 + seg.index * 0.65) * 0.065;
            g.save();
            g.translate(sx, sy);
            g.transform(1, 0, skew, 1, 0, 0);
            this.sprite(g, img, -sw / 2, -sh, sw, sh, clip - sy, spAlpha);
            g.restore();
          } else {
            this.sprite(g, img, sx - sw / 2, sy - sh, sw, sh, clip, spAlpha);
          }

          // 右侧电线杆悬链线（自然垂弧 + 夕阳微亮边）
          if (sp.pole) {
            const tx = sx, ty = sy - sh * 0.92;
            if (lastPole && lastPole.n - seg.n <= 20 && ty < seg.clip) {
              const sag = 16 * Math.max(s * F / 320, 0.28);
              g.lineWidth = Math.max(0.6, (1.4 * s * F) / 380);
              g.strokeStyle = `rgba(34, 18, 24, ${0.58 * fade * (1 - fog * 0.68)})`;
              for (const o of [-0.36, -0.14, 0.14, 0.36]) {
                g.beginPath();
                g.moveTo(lastPole.x + o * lastPole.w, lastPole.y);
                g.quadraticCurveTo(
                  (lastPole.x + tx) * 0.5 + o * sw * 0.42,
                  Math.max(lastPole.y, ty) + sag,
                  tx + o * sw * 0.36,
                  ty
                );
                g.stroke();
              }
              g.strokeStyle = `rgba(28, 16, 22, ${0.42 * fade * (1 - fog * 0.72)})`;
              g.beginPath();
              g.moveTo(lastPole.x, lastPole.y + lastPole.h * 0.08);
              g.quadraticCurveTo((lastPole.x + tx) * 0.5, Math.max(lastPole.y, ty) + sag * 1.45 + sh * 0.08, tx, ty + sh * 0.08);
              g.stroke();
            }
            lastPole = { x: tx, y: ty, w: sw, h: sh, n: seg.n };
          }

          // 左侧木栅栏双股铁丝连接线
          if (sp.fence) {
            if (lastFence && lastFence.n - seg.n <= 12 && sy < clip) {
              g.strokeStyle = `rgba(45, 28, 24, ${0.48 * fade * (1 - fog * 0.7)})`;
              g.lineWidth = Math.max(0.5, (1.0 * s * F) / 420);
              for (const hFrac of [0.38, 0.68]) {
                g.beginPath();
                g.moveTo(lastFence.x, lastFence.y - lastFence.h * hFrac);
                g.quadraticCurveTo(
                  (lastFence.x + sx) * 0.5,
                  Math.max(lastFence.y - lastFence.h * hFrac, sy - sh * hFrac) + 2,
                  sx,
                  sy - sh * hFrac
                );
                g.stroke();
              }
            }
            lastFence = { x: sx, y: sy, h: sh, n: seg.n };
          }
        }

        // 偶发彩蛋（风滚草 / 远处走鹃）
        for (const e of eggsByIndex.get(seg.index) || []) {
          this.drawEasterEgg(g, e, seg, fog, sunX, S);
        }

        // 点子载体（支持子分段平滑插值定位）
        for (const c of byIndex.get(seg.index) || []) {
          this.carrier(g, c, seg, fog, vpX, sunX, S);
        }
      }

      // 8. 远方地平线热浪扭曲微光（Heat shimmer）
      g.save();
      g.translate(sunX,sunY);
      g.scale(1.5,.81);
      g.globalCompositeOperation="lighter";
      U.glow(g,0,0,sr*5.7,"#ff9457",.38);
      g.restore();
      this.drawHeatShimmer(g, W, H, hyDyn, sunX, S);

      // 9. 光学六边形镜头光斑 + 逆光浮尘与外围速度线
      this.drawLensFlare(g, sunX, sunY, vpX, H * 0.5, W, H, S);
      if (!S.reduceMotion) {
        this.drawDustAndMotes(g, W, H, vpX, hyDyn);
      }

      // 10. 左上角问候区专属柔和暗雾暗角（压暗提纯，让“问候语 + 猜你想问”白字格外清晰可读）
      if(!this.zen && !this.dispatch) this.drawGreetingVignette(g, W, H, narrow);

      // 11. 近处车身相对远景有独立俯仰、侧倾，反射面与驾驶位一起移动。
      const shake = S.reduceMotion ? 0 : (Math.sin(S.t*46)*.42+Math.sin(S.t*12.5)*.38)*this.velocity;
      const headShift=this.headY*H*.141;
      // 窄屏上抬高驾驶位，给下方摇杆与按键留出空间。
      const gap=this.zen
        ? U.clamp(1380-W,0,340)/340 * Math.min(H*.18,114)
        : this.dispatch ? H * (S.compact ? .156 : .07) : narrow ? H*.089 : H*.014;
      const base=H-Math.max(H*.014,gap)+headShift+shake+this.lean*H*.045;
      const hub=this.vpBaseX+panX*.93-this.steerRoll*W*.18;
      const hoodCenter=hub+W*.055;
      const hoodY=base-this.hoodH*1.13;
      const width=W*1.32, left=hoodCenter-width*.5;
      const radius=Math.min(H*.225,W*(narrow ? .295:.19));
      g.save();
      g.translate(hub,base);
      g.rotate(this.steerRoll*.56);
      g.translate(-hub,-base);
      g.save(); g.translate(left,0);
      g.drawImage(this.hood,0,hoodY,width,this.hoodH);
      this.drawHoodReflection(g,width,H,width*.5,hoodY,this.hoodH,sunX-left,S);
      g.restore();
      if(this.model==="open" && (!narrow || this.zen)) {
        const scale=U.clamp(radius/104,.67,2.36);
        g.save();g.translate(hub-W*.465,base-this.hoodH*(narrow ? .675 : .55));
        g.scale(scale,scale);this.drawSideMirror(g,W,H,0,0,sunX);g.restore();
      }
      const sill=base-this.hoodH*.295;
      if(this.model==="open") {
        g.beginPath();g.moveTo(-W,sill-H*.24);
        g.quadraticCurveTo(hub,sill+H*.24,W*2,sill-H*.24);
        g.lineTo(W*2,H*2);g.lineTo(-W,H*2);g.closePath();
        g.fillStyle=U.vgrad(g,sill-25,sill+62,[[0,"#22121a"],[.2,"#593232"],[.29,"#26141a"],[.62,"#130e16"],[1,"#070910"]]);
        g.fill();g.lineWidth=2;g.strokeStyle="#edbc8d8e";g.stroke();
      } else cabinFrame(g,this,W,H,hub,sill,headShift+shake+this.lean*H*.045);
      const kmh=Math.min(160,this.velocity*64);
      const rpm=Math.min(7.7,.82+kmh*.03+Math.max(0,this.lean)*6+Math.sin(S.t*6)*.045);
      dashboard(g,hub,base,radius,this.turn,kmh,rpm,this,S);
      g.restore();
    },

    /** 左上角约 520×300 CSS 像素问候语区域的柔和暮雾暗角，降低局部对比度确保白字可读 */
    drawGreetingVignette(g, W, H, narrow) {
      g.save();
      if (narrow) {
        const vg = g.createLinearGradient(0, 0, 0, Math.min(H * 0.52, 430));
        vg.addColorStop(0, "rgba(10, 6, 22, 0.54)");
        vg.addColorStop(0.68, "rgba(14, 9, 28, 0.36)");
        vg.addColorStop(1, "rgba(14, 9, 28, 0)");
        g.fillStyle = vg;
        g.fillRect(0, 0, W, Math.min(H * 0.52, 430));
      } else {
        // 超宽平缓椭圆形暗雾遮罩覆盖左上角问候语区（消除径向渐变边界感）
        g.translate(220, 195);
        g.scale(1.9, 1.32);
        const rg = g.createRadialGradient(0, 0, 30, 0, 0, 360);
        rg.addColorStop(0, "rgba(10, 6, 24, 0.58)");
        rg.addColorStop(0.42, "rgba(11, 7, 25, 0.38)");
        rg.addColorStop(0.72, "rgba(13, 9, 27, 0.14)");
        rg.addColorStop(0.90, "rgba(14, 10, 28, 0.025)");
        rg.addColorStop(1, "rgba(14, 10, 28, 0)");
        g.fillStyle = rg;
        g.beginPath();
        g.arc(0, 0, 360, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    },

    /** 物体地面接触阴影 + 落日朝向镜头的透视拉长投影 */
    castShadow(g, sx, sy, sw, sh, sunX, alpha, narrowObj) {
      if (alpha <= 0.02) return;
      const dirX = U.clamp((sx - sunX) / 480, -1.2, 1.2);
      const lenY = narrowObj ? Math.min(sh * 0.25, sw * 2.4) : Math.min(sh * 0.42, sw * 1.15);
      const lenX = dirX * lenY * 0.72;
      g.save();
      // 落日下的影子在脚边清晰，近镜头处逐渐消散。
      const baseRx = narrowObj ? sw*.092 : sw*.25;
      g.globalAlpha *= alpha;
      g.fillStyle = "#1f0d19";
      g.beginPath();
      g.ellipse(sx,sy,baseRx*1.17, Math.max(1,sw*.05),0,0,Math.PI*2);
      g.fill();
      if (lenY>3) {
        const shadow=g.createLinearGradient(sx,sy,sx+lenX,sy+lenY);
        shadow.addColorStop(0,"#200810b0");
        shadow.addColorStop(.72,"#35122070");
        shadow.addColorStop(1,"#40121800");
        g.fillStyle = shadow;
        g.beginPath();
        g.moveTo(sx-baseRx,sy);
        g.lineTo(sx+baseRx,sy);
        g.lineTo(sx+lenX+baseRx*1.27,sy+lenY);
        g.quadraticCurveTo(sx+lenX,sy+lenY*1.08,sx+lenX-baseRx*1.34,sy+lenY);
        g.fill();
      }
      g.restore();
    },

    /** 盘旋在温暖右上天际的荒漠雄鹰（羽翼细节） */
    drawHawk(g, W, H, skyShiftY, S) {
      const h = this.hawk;
      const hx = (h.cx + Math.cos(h.angle) * h.rx) * W - Math.sin(this.bgX) * W * 0.08;
      const hy = (h.cy + Math.sin(h.angle) * h.ry) * H + skyShiftY;
      const sc = Math.min(W, H) / 900;
      const bank = Math.sin(h.angle) * 0.22;
      const flap = Math.sin(S.t * 3.1) * 2.4;

      g.save();
      g.translate(hx, hy);
      g.rotate(bank);
      g.scale(sc, sc);

      g.fillStyle = "rgba(32, 14, 24, 0.85)";
      g.beginPath();
      // 左翼与指状初级飞羽
      g.moveTo(-2, 0);
      g.quadraticCurveTo(-12, -5 + flap * 0.5, -24, -2 + flap);
      g.lineTo(-27, -4 + flap);
      g.lineTo(-23, 0 + flap);
      g.lineTo(-26, 2 + flap);
      g.quadraticCurveTo(-13, 2, -4, 3);
      // 扇形尾羽
      g.lineTo(-7, 10);
      g.lineTo(7, 10);
      // 右翼与初级飞羽
      g.lineTo(4, 3);
      g.quadraticCurveTo(13, 2, 26, 2 + flap);
      g.lineTo(23, 0 + flap);
      g.lineTo(27, -4 + flap);
      g.lineTo(24, -2 + flap);
      g.quadraticCurveTo(12, -5 + flap * 0.5, 2, 0);
      g.closePath();
      g.fill();

      // 夕阳勾勒的羽翼下方微暖亮边
      g.strokeStyle = "rgba(255, 184, 118, 0.45)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-22, 1 + flap);
      g.quadraticCurveTo(0, 4, 22, 1 + flap);
      g.stroke();
      g.restore();
    },

    /** 远景荒漠平地偶尔卷起的一股夕照尘卷风 */
    drawDustDevil(g, W, H, hyDyn, S) {
      const dd = this.dustDevil;
      const x = dd.x * W - this.bgX * W * 0.16;
      const baseY = hyDyn + H * 0.048;
      const h = H * 0.082;
      if (x < -40 || x > W + 40) return;

      g.save();
      for (let i = 0; i < 8; i++) {
        const k = i / 7;
        const wob = Math.sin(dd.phase + k * 4.5) * (3 + k * 5);
        const rx = 6 + k * 14;
        const ry = 2.5 + k * 3.5;
        const py = baseY - k * h;
        g.fillStyle = `rgba(242, 166, 118, ${(1 - k * 0.65) * 0.14})`;
        g.beginPath();
        g.ellipse(x + wob, py, rx, ry, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    },

    /** 远方路面与地平线交界处的热浪微颤 */
    drawHeatShimmer(g, W, H, hyDyn, sunX, S) {
      g.save();
      const shGrad = U.vgrad(g, hyDyn - H * 0.024, hyDyn + H * 0.055, [
        [0, "rgba(255, 198, 136, 0)"],
        [0.45, "rgba(255, 196, 132, 0.18)"],
        [1, "rgba(255, 196, 132, 0)"],
      ]);
      g.fillStyle = shGrad;
      g.fillRect(0, hyDyn - H * 0.024, W, H * 0.08);

      if (!S.reduceMotion) {
        g.globalCompositeOperation = "lighter";
        for (let i = 0; i < 4; i++) {
          const waveX = sunX + Math.sin(S.t * 3.4 + i * 1.9) * 34;
          const waveY = hyDyn + 4 + i * 5 + Math.cos(S.t * 4.2 + i) * 1.6;
          const rw = 52 + i * 28;
          g.fillStyle = `rgba(255, 214, 152, ${0.065 - i * 0.01})`;
          g.beginPath();
          g.ellipse(waveX, waveY, rw, 2.2, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();
    },

    /** 克制的六边形光学镜头光斑（远离太阳核心，柔和色散） */
    drawLensFlare(g, sunX, sunY, cx, cy, W, H, S) {
      g.save();
      g.globalCompositeOperation = "lighter";
      const streakW = W * 0.34;
      const st = g.createLinearGradient(sunX - streakW, sunY, sunX + streakW, sunY);
      st.addColorStop(0, "rgba(255, 180, 110, 0)");
      st.addColorStop(0.5, "rgba(255, 214, 156, 0.14)");
      st.addColorStop(1, "rgba(255, 180, 110, 0)");
      g.fillStyle = st;
      g.fillRect(sunX - streakW, sunY - 1.5, streakW * 2, 3);

      // 沿太阳到屏幕中心连线向斜下方延伸的光斑（避开太阳盘自身）
      const dx = cx - sunX, dy = (cy + H * 0.08) - sunY;
      const sc = Math.min(W, H) / 900;
      const hex = IMG.hexFlare;
      if (hex && !S.reduceMotion) {
        const ghosts = [
          [0.72, 16, 0.085],
          [1.18, 28, 0.065],
          [1.62, 12, 0.09],
          [2.05, 38, 0.05],
        ];
        for (const [k, rad, a] of ghosts) {
          const r = rad * sc;
          g.globalAlpha = a;
          g.drawImage(hex, sunX + dx * k - r, sunY + dy * k - r, r * 2, r * 2);
        }
      }
      g.restore();
    },

    drawDustAndMotes(g, W, H, vpX, hyDyn) {
      g.save();
      g.lineCap = "round";
      for (const d of this.dust) {
        const dxp = d.x * W, dyp = d.y * H;
        if (d.mote) {
          g.fillStyle = "rgba(255, 218, 160, 0.28)";
          g.beginPath();
          g.arc(dxp, dyp, d.sz * 1.1, 0, Math.PI * 2);
          g.fill();
        } else if (Math.abs(dxp - vpX) > W * 0.22) {
          g.strokeStyle = "rgba(255, 215, 175, 0.16)";
          g.lineWidth = 1.2;
          const vx = (dxp - vpX) * .052*this.velocity, vy = (dyp - hyDyn) * .039*this.velocity;
          g.beginPath();
          g.moveTo(dxp, dyp);
          g.lineTo(dxp + vx * d.sz, dyp + vy * d.sz);
          g.stroke();
        }
      }
      g.restore();
    },

    /** 引擎盖实时拉长晚霞倒影 + 柔焦曲面太阳高光 + 电线杆周期流光 */
    drawHoodReflection(g, W, H, cx, hoodY, hh, sunX, S) {
      const top = hh * 0.24;
      g.save();
      hoodOutline(g,W,cx,hh,hoodY,this.model);
      g.clip();

      g.globalCompositeOperation = "lighter";
      const refX = U.lerp(cx, sunX, 0.72);
      if (this.model==="trail") g.globalAlpha*=.52;
      // 柔和晚霞粉金大片倒影
      U.glow(g, refX, hoodY + top + hh * 0.14, W * 0.36, "#ff8b54", 0.26);

      // 沿曲面柔和椭圆拉长的太阳亮金清漆高光（无硬边折角）
      g.save();
      g.translate(refX, hoodY + top + hh * 0.28);
      g.scale(0.55, 1.45);
      U.glow(g, 0, 0, hh * 0.78, "#ffcf86", 0.34);
      g.restore();
      g.save();
      g.translate(refX, hoodY + top * 1.05);
      g.scale(1.6, 0.42);
      U.glow(g, 0, 0, W * 0.09, "#ffecc2", 0.36);
      g.restore();

      // 驶过电线杆时的周期微弱反光掠过引擎盖
      const phase = (this.pos / (SEG * 18)) % 1;
      const sweepY = hoodY + top * 0.92 + phase * hh * 0.88;
      const sweepAlpha = Math.sin(phase * Math.PI) * 0.13;
      if (!S.reduceMotion && sweepAlpha > 0.01) {
        const sg = g.createLinearGradient(0, sweepY - 10, 0, sweepY + 10);
        sg.addColorStop(0, "rgba(255, 215, 170, 0)");
        sg.addColorStop(0.5, `rgba(255, 220, 175, ${sweepAlpha})`);
        sg.addColorStop(1, "rgba(255, 215, 170, 0)");
        g.fillStyle = sg;
        g.fillRect(0, sweepY - 10, W, 20);
      }
      g.restore();
    },

    /** 跑车左下角完整流线驾驶侧后视镜（清理原两侧白竖条与孤立红点，带车门基座+弯柄+反射暮色公路的镜面） */
    drawSideMirror(g, W, H, hoodY, hh, sunX) {
      const baseY = hoodY + hh * 0.58;
      g.save();

      const p=this.paint;
      g.fillStyle = p.low;
      g.beginPath(); g.ellipse(7,baseY+15,12,5,-.12,0,Math.PI*2); g.fill();

      // 2. 实体红色流线镜臂支架（与车门角浑然一体）
      g.strokeStyle = p.mid;
      g.lineWidth = 11;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(6, baseY + 12);
      g.quadraticCurveTo(24, baseY + 4, 38, baseY - 3);
      g.stroke();
      g.strokeStyle = "rgba(255, 206, 166, 0.58)";
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(8, baseY + 7);
      g.quadraticCurveTo(24, 0 + baseY, 37, baseY - 7);
      g.stroke();

      // 3. 空气动力学樱桃红后视镜外壳（带三档体积明暗与夕阳高光边缘）
      const mx = 52, my = baseY - 12;
      const bodyGrad = g.createLinearGradient(mx - 26, my - 18, mx + 26, my + 18);
      bodyGrad.addColorStop(0, p.high);
      bodyGrad.addColorStop(0.52, p.base);
      bodyGrad.addColorStop(1, p.low);
      g.fillStyle = bodyGrad;
      g.beginPath();
      g.moveTo(mx - 24, my + 4);
      g.bezierCurveTo(mx - 26, my - 16, mx + 12, my - 21, mx + 28, my - 9);
      g.bezierCurveTo(mx + 30, my + 8, mx + 18, my + 17, mx - 12, my + 15);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(255, 218, 178, 0.56)";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(mx - 22, my - 2);
      g.bezierCurveTo(mx - 14, my - 16, mx + 12, my - 19, mx + 26, my - 9);
      g.stroke();

      // 4. 内嵌镀铬镜框 + 真实反射身后紫橙暮色与后退公路的光学镜片
      g.save();
      g.beginPath();
      g.ellipse(mx + 4, my + 1, 18.5, 11, -0.06, 0, Math.PI * 2);
      g.fillStyle = "#191518";
      g.fill();
      g.strokeStyle = "rgba(235, 224, 214, 0.55)";
      g.lineWidth = 1.4;
      g.stroke();
      g.clip();

      // 镜中倒影：身后暗紫渐变为粉橙的晚霞 + 后方沙漠地面与公路条带
      const skyRef = g.createLinearGradient(0, my - 10, 0, my + 12);
      skyRef.addColorStop(0, "#24133e");
      skyRef.addColorStop(0.45, "#a64362");
      skyRef.addColorStop(0.55, "#59352a");
      skyRef.addColorStop(1, "#231a1d");
      g.fillStyle = skyRef;
      g.fillRect(mx - 16, my - 12, 42, 26);

      // 镜中斜向后退的公路暗带与模糊黄线点
      g.fillStyle = "#2b2126";
      g.beginPath();
      g.moveTo(mx - 8, my + 2);
      g.lineTo(mx + 4, my + 2);
      g.lineTo(mx + 18, my + 14);
      g.lineTo(mx - 16, my + 14);
      g.closePath();
      g.fill();
      g.fillStyle = "rgba(235, 186, 82, 0.72)";
      for (let j=0;j<3;j++) {
        const k = 1 - (this.pos/(SEG*15) + j/3)%1;
        g.fillRect(mx-2-this.playerX*k*9, my+2+k*k*10, .44+k, k*3);
      }

      // 镜片斜向玻璃反光高光
      g.fillStyle = "rgba(255, 240, 220, 0.24)";
      g.beginPath();
      g.moveTo(mx - 10, my - 12);
      g.lineTo(mx - 2, my - 12);
      g.lineTo(mx - 14, my + 14);
      g.lineTo(mx - 22, my + 14);
      g.closePath();
      g.fill();
      g.restore();

      g.restore();
    },

    /** 路面与沙地分段绘制：全连续 RGB 插值 + 预烘焙沥青骨料贴图 + 多段补丁 + 分叉龟裂 + 双黄线与海市蜃楼 */
    segment(g, W, seg, fog, sunX, S) {
      const p1 = seg.p1.screen, p2 = seg.p2.screen;
      // 相邻路段对齐物理像素，避免沙地透过分段边缘形成横纹。
      const top = Math.round(p2.y*S.dpr)/S.dpr;
      const bottom = Math.round(p1.y*S.dpr)/S.dpr;
      if (bottom<=top) return;
      const q = Math.round(fog * 44);
      const haze = fog > 0.52 ? U.mix(HAZE_NEAR, HAZE_FAR, (fog - 0.52) / 0.48) : HAZE_NEAR;
      const f = c => (q ? FOGGED[c + q] || (FOGGED[c + q] = U.mix(c, haze, q / 44)) : c);
      const hazeRgb = fog > 0.52
        ? [
          RGB.hazeNear[0] + (RGB.hazeFar[0] - RGB.hazeNear[0]) * ((fog - 0.52) / 0.48),
          RGB.hazeNear[1] + (RGB.hazeFar[1] - RGB.hazeNear[1]) * ((fog - 0.52) / 0.48),
          RGB.hazeNear[2] + (RGB.hazeFar[2] - RGB.hazeNear[2]) * ((fog - 0.52) / 0.48),
        ]
        : RGB.hazeNear;

      // 1. 沙地连续正弦沙丘平滑插值（彻底消除阶跃横条纹）
      const z = seg.p1.world.z;
      const dune = U.clamp(0.5 + 0.34 * Math.sin(z * 0.0014) + 0.16 * Math.cos(z * 0.0038), 0, 1);
      const sandBase = [
        RGB.sandCool[0] + (RGB.sandWarm[0] - RGB.sandCool[0]) * dune,
        RGB.sandCool[1] + (RGB.sandWarm[1] - RGB.sandCool[1]) * dune,
        RGB.sandCool[2] + (RGB.sandWarm[2] - RGB.sandCool[2]) * dune,
      ];
      g.fillStyle = lerpRgbStr(sandBase, hazeRgb, fog);
      g.fillRect(0, top, W, bottom-top);

      const quad = (x1, w1, x2, w2, col) => {
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(x1 - w1, bottom);
        g.lineTo(x1 + w1, bottom);
        g.lineTo(x2 + w2, top);
        g.lineTo(x2 - w2, top);
        g.fill();
      };

      // 2. 砂石路肩（连续渐变色 + 边缘崩碎碎石）
      const shBase = [
        RGB.shoulderB[0] + (RGB.shoulderA[0] - RGB.shoulderB[0]) * dune,
        RGB.shoulderB[1] + (RGB.shoulderA[1] - RGB.shoulderB[1]) * dune,
        RGB.shoulderB[2] + (RGB.shoulderA[2] - RGB.shoulderB[2]) * dune,
      ];
      quad(p1.x, p1.w * 1.28, p2.x, p2.w * 1.28, lerpRgbStr(shBase, hazeRgb, fog));

      // 3. 沥青主路面（连续近暗远润色阶）
      const sheenT = U.clamp((fog - 0.15) * 1.15, 0, 1);
      const roadBase = [
        RGB.roadDark[0] + (RGB.roadSheen[0] - RGB.roadDark[0]) * sheenT,
        RGB.roadDark[1] + (RGB.roadSheen[1] - RGB.roadDark[1]) * sheenT,
        RGB.roadDark[2] + (RGB.roadSheen[2] - RGB.roadDark[2]) * sheenT,
      ];
      quad(p1.x, p1.w, p2.x, p2.w, lerpRgbStr(roadBase, hazeRgb, fog));

      // 路面朝向夕阳的纵向哑光拉丝高光带
      const sheenW1 = p1.w * 0.36, sheenW2 = p2.w * 0.36;
      const sheenShift1 = U.clamp((sunX - p1.x) * 0.08, -p1.w * 0.4, p1.w * 0.4);
      const sheenShift2 = U.clamp((sunX - p2.x) * 0.08, -p2.w * 0.4, p2.w * 0.4);
      if (fog > 0.12 && fog < 0.88) {
        g.fillStyle = `rgba(255, 176, 118, ${0.065 * Math.sin(fog * Math.PI)})`;
        g.beginPath();
        g.moveTo(p1.x + sheenShift1 - sheenW1, p1.y);
        g.lineTo(p1.x + sheenShift1 + sheenW1, p1.y);
        g.lineTo(p2.x + sheenShift2 + sheenW2, top);
        g.lineTo(p2.x + sheenShift2 - sheenW2, top);
        g.fill();
      }

      // 4. 两条长期行车压出的深色车辙磨痕
      quad(p1.x - p1.w * 0.45, p1.w * 0.14, p2.x - p2.w * 0.45, p2.w * 0.14, f(C.track));
      quad(p1.x + p1.w * 0.45, p1.w * 0.14, p2.x + p2.w * 0.45, p2.w * 0.14, f(C.track));

      // 3B. 预烘焙粗糙沥青骨料颗粒贴图（大幅消除近中景路面光滑感）
      if (IMG.roadTex && fog < 0.58 && p1.y - top >= 1.2) {
        const tex = IMG.roadTex[seg.index & 3];
        const syOff = (seg.index * 11) % 48;
        const texAlpha = (1 - fog / 0.58) * 0.72;
        g.save();
        g.globalAlpha = texAlpha;
        if (seg.n < 14) {
          g.beginPath();
          g.moveTo(p1.x - p1.w * 0.9, p1.y);
          g.lineTo(p1.x + p1.w * 0.9, p1.y);
          g.lineTo(p2.x + p2.w * 0.9, top);
          g.lineTo(p2.x - p2.w * 0.9, top);
          g.closePath();
          g.clip();
          g.drawImage(tex, 0, syOff, 512, 16, p1.x - p1.w * 0.9, top, p1.w * 1.8, p1.y - top);
        } else {
          g.drawImage(tex, 0, syOff, 512, 16, p2.x - p2.w * 0.88, top, p2.w * 1.76, p1.y - top);
        }
        g.restore();
      }

      // 5. 多段不规则沥青修补块（两侧渐收、斜角端头封缝，告别僵硬方框）与分叉沥青龟裂
      if (seg.patch && fog < 0.65) {
        const px1 = p1.x + p1.w * seg.patch.lane;
        const px2 = p2.x + p2.w * seg.patch.lane;
        const pw1 = p1.w * seg.patch.w1, pw2 = p2.w * seg.patch.w2;
        quad(px1, pw1, px2, pw2, f(seg.patch.dark ? "#20171b" : "#564548"));
        const sw1 = Math.max(0.8, p1.w * 0.011), sw2 = Math.max(0.6, p2.w * 0.011);
        quad(px1 - pw1, sw1, px2 - pw2, sw2, f("#140d10"));
        quad(px1 + pw1, sw1, px2 + pw2, sw2, f("#140d10"));
        if (seg.patch.capStart) {
          g.strokeStyle = f("#140d10");
          g.lineWidth = Math.max(1.2, p1.w * 0.014);
          g.beginPath();
          g.moveTo(px1 - pw1, p1.y - 0.5);
          g.lineTo(px1 + pw1, p1.y - 0.5 + (p1.y - top) * seg.patch.capStart * 0.35);
          g.stroke();
        }
        if (seg.patch.capEnd) {
          g.strokeStyle = f("#140d10");
          g.lineWidth = Math.max(1.0, p2.w * 0.013);
          g.beginPath();
          g.moveTo(px2 - pw2, top + 0.5);
          g.lineTo(px2 + pw2, top + 0.5 + (p1.y - top) * seg.patch.capEnd * 0.35);
          g.stroke();
        }
      }
      if (seg.crack && fog < 0.60) {
        const cx1 = p1.x + p1.w * seg.crack.x0 * 0.58;
        const cx2 = p2.x + p2.w * seg.crack.x1 * 0.58;
        const midX = (cx1 + cx2) * 0.5 + p1.w * seg.crack.bend * 0.18;
        const midY = (p1.y + top) * 0.5;
        // 裂缝旁略受夕阳微照的边缘
        g.strokeStyle = `rgba(182, 138, 114, ${0.24 * (1 - fog / 0.6)})`;
        g.lineWidth = Math.max(0.8, p1.w * 0.014);
        g.beginPath();
        g.moveTo(cx1 + 1.5, p1.y);
        g.quadraticCurveTo(midX + 1.5, midY, cx2 + 1.2, top);
        g.stroke();
        // 明显黑色灌缝主裂缝
        g.strokeStyle = f("#160f12");
        g.lineWidth = Math.max(1.0, p1.w * 0.0115);
        g.beginPath();
        g.moveTo(cx1, p1.y);
        g.quadraticCurveTo(midX, midY, cx2, top);
        g.stroke();
        if (seg.crack.branch) {
          g.lineWidth = Math.max(0.7, p1.w * 0.0075);
          g.beginPath();
          g.moveTo(midX, midY);
          g.lineTo(midX + p1.w * seg.crack.branch * 0.55, top + (p1.y - top) * 0.18);
          g.stroke();
        }
      }

      // 路边破损碎边与路肩砂砾颗粒
      if (seg.edgeChip && fog < 0.45) {
        const ex1 = p1.x + seg.edgeChip.side * p1.w * 0.98;
        g.fillStyle = f("#6e4330");
        g.fillRect(ex1 - p1.w * seg.edgeChip.len * 0.5, (p1.y + top) * 0.5, p1.w * seg.edgeChip.len, Math.max(1.6, (p1.y - top) * 0.42));
      }
      if (seg.index % 2 === 0 && fog < 0.5) {
        g.fillStyle = f("#643927");
        const side = seg.index % 4 === 0 ? -1 : 1;
        const gx = p1.x + side * p1.w * (1.05 + (seg.index % 5) * 0.055);
        const gw = Math.max(2, p1.w * 0.032);
        g.fillRect(gx, p1.y - 2, gw, Math.max(1.5, gw * 0.35));
      }

      // 6. 白色边线（轻微磨损，不过度刺白）
      const e1 = p1.w * 0.032, e2 = p2.w * 0.032;
      quad(p1.x - p1.w * 0.91, e1, p2.x - p2.w * 0.91, e2, f(C.edge));
      quad(p1.x + p1.w * 0.91, e1, p2.x + p2.w * 0.91, e2, f(C.edge));

      // 7. 褪色双黄线（美国西部高速风格：连续线 + 段落虚线交替）
      const cw1 = p1.w * 0.017, cw2 = p2.w * 0.017;
      const gap1 = p1.w * 0.034, gap2 = p2.w * 0.034;
      quad(p1.x - gap1, cw1, p2.x - gap2, cw2, f(C.center));
      if (!seg.passingLine || Math.floor(seg.index / 4) % 2 === 0) {
        quad(p1.x + gap1, cw1, p2.x + gap2, cw2, f(C.center));
      }

      // 8. 凸起反光道钉（被低垂夕阳与前灯点亮出微小金属金芒）
      if (seg.stud && fog < 0.68) {
        const studR = Math.max(1.2, p1.w * 0.012);
        const studAlpha = (1 - fog / 0.68) * 0.88;
        g.fillStyle = `rgba(255, 224, 134, ${studAlpha})`;
        g.beginPath();
        g.arc(p1.x, p1.y - 1, studR, 0, Math.PI * 2);
        g.fill();
        if (fog < 0.32 && !S.reduceMotion) {
          g.fillStyle = `rgba(255, 248, 224, ${studAlpha * 0.9})`;
          g.fillRect(p1.x - studR * 2.2, p1.y - 1.3, studR * 4.4, 0.8);
        }
      }

      // 9. 远方路面反光的“海市蜃楼”水影（Mirage）
      if (fog > 0.56 && fog < 0.92 && seg.index % 3 === 0) {
        const mirA = Math.sin(((fog - 0.56) / 0.36) * Math.PI) * 0.24;
        const wob = S.reduceMotion ? 0 : Math.sin(S.t * 4.8 + seg.index * 0.45) * p1.w * 0.06;
        g.fillStyle = `rgba(255, 214, 154, ${mirA})`;
        g.beginPath();
        g.ellipse(p1.x + wob, (p1.y + top) * 0.5, p1.w * 0.72, Math.max(1, (p1.y - top) * 0.9), 0, 0, Math.PI * 2);
        g.fill();
      }
    },

    sprite(g, img, x, y, w, h, clipY, alpha) {
      if (w < 0.5 || y >= clipY || alpha <= 0.01) return;
      const visible = Math.min(h, clipY - y);
      if (visible <= 0) return;
      g.globalAlpha = alpha;
      g.drawImage(img, 0, 0, img.width, img.height * (visible / h), x, y, w, visible);
      g.globalAlpha = 1;
    },

    /** 偶发彩蛋渲染：风滚草弹跳滚过路面 / 远处走鹃高速横穿拖烟尘 */
    drawEasterEgg(g, e, seg, fog, sunX, S) {
      const F = S.W / 2;
      const frac = U.clamp((e.worldZ % SEG) / SEG, 0, 1);
      const {x:sx,y:sy,scale:s}=this.onTrack(seg,e.offset,frac);
      if (!(s>0) || sy>S.H || seg.p1.screen.y>seg.clip+1) return;
      const k = s * F;

      if (e.kind === "tumbleweed") {
        const sz = Math.max(24, k * 680);
        const bounce = Math.abs(Math.sin(e.bouncePh)) * sz * 0.34;
        // 弹跳接触扬尘
        if (e.dust && e.dust.length) {
          for (const dp of e.dust) {
            const pt=this.onTrack(seg,dp.offset,frac);
            const dl = 1 - dp.age / dp.maxAge;
            U.glow(g,pt.x,pt.y-dp.age*24,(12+dp.age*46)*k*8,"#e7a669",dl*.62);
          }
        }
        // 弹跳地面阴影（腾空越高影子越淡小）
        const shScale = 1 - (bounce / Math.max(1, sz * 0.42)) * 0.45;
        g.save();
        g.fillStyle = `rgba(20, 9, 12, ${0.46 * shScale * (1 - fog * 0.55)})`;
        g.beginPath();
        g.ellipse(sx, sy + 1, sz * 0.4 * shScale, Math.max(2.5, sz * 0.09 * shScale), 0, 0, Math.PI * 2);
        g.fill();

        g.translate(sx, sy - sz * 0.48 - bounce);
        g.rotate(e.rot);
        g.globalAlpha = 1 - fog * 0.35;
        g.drawImage(IMG.tumbleweed, -sz / 2, -sz / 2, sz, sz);
        g.restore();
        return;
      }

      // 远处走鹃 + 身后小烟尘
      const sc = k * 6.4;
      // 1. 拖在身后的夕照烟尘
      g.save();
      for (const tp of e.trail) {
        const pt=this.onTrack(seg,tp.offset,frac);
        const pLife = 1 - tp.age / tp.maxAge;
        const rad = (17 + tp.age * 42) * tp.r * sc;
        const y=pt.y-(5+tp.age*25*tp.r)*sc;
        U.glow(g,pt.x,y,rad*1.7,"#f8c28c",pLife*.48*(1-fog*.35));
        U.glow(g,pt.x+rad*.3,y+rad*.21,rad*.46,"#f8d99e",pLife*.18);
      }
      g.restore();

      if (Math.abs(e.offset) > 3.6) return;
      const bw = 240 * sc, bh = 140 * sc;
      const img = e.dir > 0 ? IMG.roadrunner : IMG.roadrunnerL;
      this.castShadow(g, sx, sy, bw * 0.6, bh * 0.5, sunX, 0.28 * (1 - fog * 0.5), false);

      // 一足蹬地时另一足折起，脚趾顺着奔跑方向。
      g.save();
      g.translate(sx, sy - bh * .35);
      g.lineCap="round";
      for (let l = 0; l < 2; l++) {
        const a = S.t * 32 + l * Math.PI;
        const dx = Math.cos(a)*sc*37*e.dir;
        const dy = (48 - Math.max(0,Math.sin(a))*24)*sc;
        const ankle = dx*.55 - 21*e.dir*sc;
        g.strokeStyle = l ? "#d79968" : "#613f36";
        g.lineWidth = Math.max(1,3.1*sc);
        g.beginPath();g.moveTo(0,7*sc);
        g.lineTo(ankle,24*sc);
        g.lineTo(dx,dy);
        g.lineTo(dx+e.dir*15*sc,dy);
        g.stroke();
      }
      g.globalAlpha = 1 - fog * 0.35;
      g.drawImage(img, -bw / 2, -bh * 0.65, bw, bh);
      g.restore();
    },

    /** 五种点子载体渲染（牌匾 / 碑刻 / 路牌 / 停步扭头野牛 / 骑鸵鸟赛跑牛仔） */
    carrier(g, c, seg, fog, vpX, sunX, S) {
      const col = LP.TYPES[c.idea.type].color;
      const F = S.W / 2;
      const frac = U.clamp((c.worldZ % SEG) / SEG, 0, 1);
      const pt=this.onTrack(seg,c.offset,frac);
      const sy=pt.y, s=pt.scale;
      if (!(s>0) || sy>S.H || seg.p1.screen.y>seg.clip+1) return;
      let sx = pt.x;
      const pulse = 0.65 + 0.25 * Math.sin(S.t * 5.8);
      const narrow = S.W < 760 || (S.safe.r - S.safe.l) < 920;

      // 一、静止高精牌匾类载体（木结构广告牌 / 高速路牌 / 砂岩里程碑）
      if (c.img) {
        let w = c.w * s * F;
        let h = c.h * s * F;
        const maxW = Math.max(140, (S.safe.r - S.safe.l) * (narrow ? 0.66 : 0.44));
        // 收到点子后的慢镜头内保持牌面可读，驶过时再连续回到实际投影。
        // 用车辆行驶的距离来插值，停车不会令牌面自行滑出。
        const ahead = (c.worldZ-this.totalPos)/SEG;
        const release = c.revealed ? U.smooth(U.clamp((c.revealAhead*.8-ahead)/(c.revealAhead*.49),0,1)) : 0;
        const limit = U.lerp(maxW,S.W*.85,release);
        if (w>limit) { h*=limit/w; w=limit; }
        const margin = 10 + w*.5;
        const bounded = U.clamp(sx,S.safe.l+margin,S.safe.r-margin);
        sx = U.lerp(bounded,sx,release);
        if (c.revealed && (sx-w*.5>S.W+30 || sx+w*.5<-30)) {
          c.exited = true;
          return;
        }

        if (fog < 0.85) {
          this.castShadow(g, sx, sy, w * 0.82, h * 0.55, sunX, (1 - fog) * 0.38, false);
        }

        g.save();
        g.globalCompositeOperation = "lighter";
        U.glow(g, sx, sy - h * 0.65, Math.max(w, h) * 0.72, col, 0.22 * pulse * (1 - fog * 0.45));
        if (c.kind === "board") {
          [0.24, 0.5, 0.76].forEach(k => U.glow(g, sx - w / 2 + w * k, sy - h * 0.94, w * 0.14, "#ffefbe", 0.54));
        } else if (c.kind === "sign") {
          [0.16, 0.84].forEach(k => U.glow(g, sx - w / 2 + w * k, sy - h * 0.95, w * 0.11, col, 0.52 * pulse));
        } else if (c.kind === "mile") {
          U.glow(g, sx, sy - h * 0.75, w * 0.68, col, 0.38 * pulse);
        }
        g.restore();

        this.sprite(g, c.img, sx - w / 2, sy - h, w, h, S.H, 1);
        c.x = sx;
        c.y = Math.min(S.H - 105, sy - h * (c.kind === "mile" ? 0.54 : 0.65));
        c.r = Math.max(36, w * 0.48);
        return;
      }

      const k = s * F;
      const safeW = S.safe.r - S.safe.l;

      // 二、全新重制美洲野牛（risk · 红：高耸肩峰 + 低垂大头弯角 + 颌下长髯 + 前长后短毛 + 关节粗腿 + 停步扭头嚼草甩尾）
      if (c.kind === "bison") {
        const drawScale = Math.min(k * (narrow ? 7.0 : 4.9), (safeW * (narrow ? 0.62 : 0.42)) / 380);
        if ((c.dir > 0 && sx - 220 * drawScale > S.W + 40) || (c.dir < 0 && sx + 220 * drawScale < -40)) {
          if (c.phase === "exit") c.alive = false;
          return;
        }
        const isStopped = c.phase === "turning" || c.phase === "stare" || c.phase === "turnBack";
        const ph = S.t * 8.6;
        const walkBob = isStopped ? Math.sin(S.t * 2.2) * 1.4 * drawScale : Math.sin(ph * 2) * 5 * drawScale;

        this.castShadow(g, sx, sy, 320 * drawScale, 250 * drawScale, sunX, 0.44 * (1 - fog * 0.6), false);

        // 背后微尘 + 警示红晕
        g.save();
        if (!isStopped) {
          for (let p = 0; p < 5; p++) {
            const drift = ((S.t * 24 + p * 18) % 60) / 60;
            const dx = sx - c.dir * (115 + p * 40 + drift * 28) * drawScale;
            const dy = sy - (14 + p * 8 + drift * 18) * drawScale;
            const dr = (18 + p * 9 + drift * 12) * drawScale;
            g.fillStyle = `rgba(228, 166, 114, ${(1 - drift * 0.65) * 0.24})`;
            g.beginPath();
            g.arc(dx, dy, dr, 0, Math.PI * 2);
            g.fill();
          }
        }
        g.globalCompositeOperation = "lighter";
        U.glow(g, sx + c.dir * 34 * drawScale, sy - 165 * drawScale, 225 * drawScale, col, 0.4 * pulse);
        U.glow(g, sx, sy - 20 * drawScale, 145 * drawScale, col, 0.22 * pulse);
        g.restore();

        g.save();
        g.translate(sx, sy);
        if (c.dir < 0) g.scale(-1, 1);

        // 1. 远侧关节粗腿（拉开步幅站位，四条腿清楚分明）
        const legPhH = isStopped ? 0.45 : ph + 0.6;
        const legPhF = isStopped ? -0.45 : ph + 3.4;
        this.drawBisonLeg(g, -148 * drawScale, -120 * drawScale + walkBob * 0.4, legPhH, false, true, drawScale, isStopped);
        this.drawBisonLeg(g, 76 * drawScale, -116 * drawScale + walkBob * 0.4, legPhF, false, false, drawScale, isStopped);

        // 2. 甩动牛尾（停步盯人时欢快甩甩尾巴！）
        const tailSw = isStopped ? Math.sin(S.t * 7.2) * 34 : Math.sin(ph) * 14;
        const tailX = -162 * drawScale, tailY = -168 * drawScale + walkBob;
        g.strokeStyle = "#24120d";
        g.lineWidth = Math.max(2, 7.5 * drawScale);
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(tailX, tailY);
        g.quadraticCurveTo(tailX - 30 * drawScale, tailY + (22 + tailSw * 0.45) * drawScale, tailX - (26 - tailSw) * drawScale, tailY + 62 * drawScale);
        g.stroke();
        // 尾梢蓬松黑毛穗
        g.fillStyle = "#160a08";
        g.beginPath();
        g.ellipse(tailX - (26 - tailSw) * drawScale, tailY + 66 * drawScale, 8 * drawScale, 14 * drawScale, (tailSw * 0.015), 0, Math.PI * 2);
        g.fill();

        // 3. 后躯（短毛紧实肌肉感）
        g.drawImage(IMG.bisonHind, -210 * drawScale, -275 * drawScale + walkBob, 280 * drawScale, 260 * drawScale);

        // 4. 前躯（高耸厚重肩峰 + 锯齿边缘蓬松披肩长毛 + 逆光金色轮廓）
        g.drawImage(IMG.bisonFore, -92 * drawScale, -295 * drawScale + walkBob, 360 * drawScale, 320 * drawScale);

        // 5. 近侧关节粗腿（前腿根部融入长毛裤）
        const legPhNH = isStopped ? -0.35 : ph + 2.2;
        const legPhNF = isStopped ? 0.35 : ph + 5.1;
        this.drawBisonLeg(g, -102 * drawScale, -118 * drawScale + walkBob * 0.4, legPhNH, true, true, drawScale, isStopped);
        this.drawBisonLeg(g, 128 * drawScale, -114 * drawScale + walkBob * 0.4, legPhNF, true, false, drawScale, isStopped);

        // 6. 低垂大头（侧脸行走 ↔ 扭头 3/4 正面盯你 + 嘴里嚼草 + 眨眼 + 颌下长髯）
        const turnT = c.turnT || 0;
        const headPivotX = U.lerp(166, 152, turnT) * drawScale;
        const headPivotY = -165 * drawScale + walkBob;
        const nod = isStopped ? Math.sin(S.t * 3.1) * 0.04 : Math.sin(ph) * 0.03;

        g.save();
        g.translate(headPivotX, headPivotY);
        g.rotate(nod);
        if (turnT < 0.55) {
          const sxFold = Math.max(0.28, Math.cos(turnT * 1.45));
          g.save();
          g.scale(sxFold, 1);
          g.globalAlpha = 1 - U.clamp((turnT - 0.3) / 0.25, 0, 1);
          g.drawImage(IMG.bisonHeadSide, -120 * drawScale, -110 * drawScale, 240 * drawScale, 240 * drawScale);
          g.restore();
        }
        if (turnT > 0.25) {
          const fAlpha = U.clamp((turnT - 0.25) / 0.35, 0, 1);
          const fScale = U.lerp(0.68, 1.0, U.smooth(fAlpha));
          g.save();
          g.globalAlpha = fAlpha;
          g.scale(fScale, 1);
          g.drawImage(IMG.bisonHeadFrontCrown, -120 * drawScale, -110 * drawScale, 240 * drawScale, 240 * drawScale);

          // 动态下颌咀嚼动作 + 摇晃颌下长髯
          const chewX = Math.sin(S.t * 8.4) * 5.5 * drawScale;
          const chewY = (Math.cos(S.t * 8.4 * 2) * 0.5 + 0.5) * 6.5 * drawScale;
          // 颌下垂髯（随下巴咀嚼左右上下微摆）
          g.fillStyle = "#160a09";
          g.beginPath();
          g.moveTo(-24 * drawScale + chewX * 0.5, 48 * drawScale + chewY);
          g.quadraticCurveTo(chewX * 1.2, 108 * drawScale + chewY, 0 + chewX * 0.9, 118 * drawScale + chewY);
          g.quadraticCurveTo(22 * drawScale + chewX * 0.8, 102 * drawScale + chewY, 24 * drawScale + chewX * 0.5, 48 * drawScale + chewY);
          g.closePath();
          g.fill();
          g.strokeStyle = "rgba(196, 128, 76, 0.52)";
          g.lineWidth = Math.max(1.2, 2.2 * drawScale);
          g.beginPath();
          g.moveTo(14 * drawScale + chewX * 0.6, 54 * drawScale + chewY);
          g.quadraticCurveTo(14 * drawScale + chewX, 94 * drawScale + chewY, chewX * 0.9, 114 * drawScale + chewY);
          g.stroke();

          // 宽厚大鼻吻 + 嘴巴咀嚼线
          g.fillStyle = "#130a0a";
          g.beginPath();
          g.ellipse(chewX * 0.35, 34 * drawScale + chewY * 0.35, 29 * drawScale, 21 * drawScale, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = "rgba(255, 208, 178, 0.25)";
          g.beginPath();
          g.ellipse(4 * drawScale + chewX * 0.35, 26 * drawScale + chewY * 0.35, 11 * drawScale, 5 * drawScale, 0, 0, Math.PI * 2);
          g.fill();
          // 鼻孔
          g.fillStyle = "#060203";
          g.beginPath();
          g.ellipse(-12 * drawScale + chewX * 0.35, 31 * drawScale + chewY * 0.35, 5 * drawScale, 3.6 * drawScale, -0.3, 0, Math.PI * 2);
          g.ellipse(12 * drawScale + chewX * 0.35, 31 * drawScale + chewY * 0.35, 5 * drawScale, 3.6 * drawScale, 0.3, 0, Math.PI * 2);
          g.fill();
          // 嘴巴微抿缝
          g.strokeStyle = "#2b1916";
          g.lineWidth = Math.max(1, 2.2 * drawScale);
          g.beginPath();
          g.moveTo(-14 * drawScale + chewX * 0.6, 50 * drawScale + chewY * 0.8);
          g.quadraticCurveTo(chewX * 0.6, 54 * drawScale + chewY, 14 * drawScale + chewX * 0.6, 50 * drawScale + chewY * 0.8);
          g.stroke();

          // 嘴角叼着的一撮荒漠金草（随着嚼动上下摇摆！）
          const grassAng = Math.sin(S.t * 8.4) * 0.24;
          g.save();
          g.translate(12 * drawScale + chewX * 0.7, 50 * drawScale + chewY * 0.85);
          g.rotate(grassAng);
          g.strokeStyle = "#a5b54b";
          g.lineWidth = Math.max(1.2, 2.6 * drawScale);
          g.lineCap = "round";
          g.beginPath();
          g.moveTo(0, 0);
          g.quadraticCurveTo(18 * drawScale, -3 * drawScale, 30 * drawScale, 10 * drawScale);
          g.moveTo(2 * drawScale, 1 * drawScale);
          g.quadraticCurveTo(14 * drawScale, 6 * drawScale, 25 * drawScale, 18 * drawScale);
          g.stroke();
          g.strokeStyle = "#ead279";
          g.lineWidth = Math.max(1, 1.8 * drawScale);
          g.beginPath();
          g.moveTo(0, 0);
          g.quadraticCurveTo(20 * drawScale, -8 * drawScale, 34 * drawScale, -2 * drawScale);
          g.stroke();
          g.restore();

          // 直盯你的温顺搞笑眼神（微垂上眼睑 + 暖棕瞳孔 + 高光 + 偶有眨眼，绝不显得惊悚）
          const blinkCycle = (c.stareTimer || 0) % 1.35;
          const isBlink = blinkCycle > 1.22;
          for (const ex of [-34, 34]) {
            const ey = -4 * drawScale;
            if (isBlink) {
              g.strokeStyle = "#160a09";
              g.lineWidth = Math.max(1.5, 3 * drawScale);
              g.beginPath();
              g.moveTo((ex - 7) * drawScale, ey);
              g.lineTo((ex + 7) * drawScale, ey);
              g.stroke();
            } else {
              g.fillStyle = "#5c3420";
              g.beginPath();
              g.ellipse(ex * drawScale, ey, 6.2 * drawScale, 5.2 * drawScale, 0, 0, Math.PI * 2);
              g.fill();
              g.fillStyle = "#0b0505";
              g.beginPath();
              g.arc(ex * drawScale, ey + 0.5 * drawScale, 3.8 * drawScale, 0, Math.PI * 2);
              g.fill();
              // 温和微眯的上眼睑
              g.fillStyle = "#26130f";
              g.beginPath();
              g.ellipse(ex * drawScale, ey - 3.6 * drawScale, 7.2 * drawScale, 3 * drawScale, 0, 0, Math.PI * 2);
              g.fill();
              g.fillStyle = "#fff4dc";
              g.beginPath();
              g.arc((ex + 1.5) * drawScale, ey - 0.8 * drawScale, 1.7 * drawScale, 0, Math.PI * 2);
              g.fill();
            }
          }
          g.restore();
        }
        g.restore();

        // 鼻息暖白热气（呼气呼出一点白雾）
        if (!S.reduceMotion) {
          const puff = (Math.sin(S.t * 3.8) + 1) * 0.5;
          const bx = turnT > 0.5 ? headPivotX + 14 * drawScale : headPivotX + 78 * drawScale;
          const by = headPivotY + 38 * drawScale + puff * 10 * drawScale;
          g.fillStyle = `rgba(255, 224, 190, ${0.18 * puff})`;
          g.beginPath();
          g.ellipse(bx, by, 16 * drawScale, 9 * drawScale, 0.25, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();

        c.x = sx + c.dir * 38 * drawScale;
        c.y = Math.min(S.H - 105, sy - 155 * drawScale);
        c.r = Math.max(44, 175 * drawScale);
        return;
      }

      // 三、牛仔骑鸵鸟赛跑（people · 紫，蓬松黑白羽毛+张开双翼+绒毛长脖+大眼长睫毛+鳞片关节长腿 + 挥帽紫巾牛仔）
      const drawScale = Math.min(k * (narrow ? 5.9 : 4.74), safeW / 425);
      if (c.phase !== "sprintAway") {
        const margin = 202*drawScale;
        sx = U.clamp(sx, S.safe.l+margin, S.safe.r-margin);
      }
      if (sx - 180 * drawScale > S.W + 40) {
        if (c.phase === "sprintAway") c.alive = false;
        return;
      }
      const ph = S.t * 17.5; // 鸵鸟两条长腿飞快倒腾！
      const runBob = Math.sin(ph * 2) * 5.0 * drawScale;

      this.castShadow(g, sx, sy, 245 * drawScale, 240 * drawScale, sunX, 0.38 * (1 - fog * 0.6), false);

      // 鸵鸟脚下飞溅的荒漠尘土 + 柔和人才紫轮廓氛围光
      g.save();
      for (let p = 0; p < 5; p++) {
        const dr = (12 + p * 7) * drawScale;
        const drift = ((S.t * 36 + p * 14) % 50) / 50;
        g.fillStyle = `rgba(234, 174, 124, ${(1 - drift * 0.7) * 0.3})`;
        g.beginPath();
        g.arc(sx - (56 + p * 28 + drift * 22) * drawScale, sy - (8 + p * 6 + drift * 14) * drawScale, dr, 0, Math.PI * 2);
        g.fill();
      }
      g.globalCompositeOperation = "lighter";
      U.glow(g, sx - 6 * drawScale, sy - 180 * drawScale, 126 * drawScale, col, 0.13 * pulse);
      g.restore();

      const bodyX = sx - 168 * drawScale;
      const bodyY = sy - 272 * drawScale + runBob;
      const wingFlap = Math.sin(ph) * 0.12;

      // 1. 远侧鳞片关节长腿
      this.drawOstrichLeg(g, sx + 12 * drawScale, sy - 128 * drawScale + runBob * 0.35, ph + Math.PI, false, drawScale);

      // 2. 远侧高举张开的平衡大翅膀（圆润层叠黑白羽毛在颈后扇动）
      g.save();
      g.translate(bodyX + 206 * drawScale, bodyY + 96 * drawScale);
      g.rotate(-0.18 + wingFlap);
      g.drawImage(IMG.ostrichWingFar, -44 * drawScale, -134 * drawScale, 220 * drawScale, 170 * drawScale);
      g.restore();

      // 3. 蓬松黑白羽毛鸵鸟躯干（含人才紫边小鞍毯与皮鞍）
      g.drawImage(IMG.ostrichBody, bodyX, bodyY, 340 * drawScale, 240 * drawScale);

      // 4. 一伸一缩的绒毛长脖子与大眼长睫毛滑稽脑袋
      const nx0 = bodyX + 252 * drawScale;
      const ny0 = bodyY + 114 * drawScale;
      const ext = Math.sin(ph) * 14 * drawScale;
      const headBob = Math.cos(ph) * 7 * drawScale;
      const hx = nx0 + 42 * drawScale + ext;
      const hy = ny0 - 92 * drawScale + headBob;
      this.drawOstrichNeckHead(g, nx0, ny0, hx, hy, ext, drawScale, S.t);

      // 5. 近侧鳞片关节长腿
      this.drawOstrichLeg(g, sx - 6 * drawScale, sy - 126 * drawScale + runBob * 0.35, ph, true, drawScale);

      // 6. 近侧张开扑扇维持平衡的大翅膀（略微向上向后舒展，翼与黑腹对比分明）
      g.save();
      g.translate(bodyX + 188 * drawScale, bodyY + 100 * drawScale);
      g.rotate(0.06 - wingFlap * 0.85);
      g.drawImage(IMG.ostrichWingNear, -206 * drawScale, -52 * drawScale, 280 * drawScale, 190 * drawScale);
      g.restore();

      // 7. 骑跨在鸵鸟背上的牛仔（紧抓鞍桥、脱帽微笑、布料褶皱马甲 + 夕阳轮廓光）
      const riderX = sx - 82 * drawScale;
      const riderY = bodyY - 56 * drawScale + runBob * 0.25;
      g.drawImage(IMG.cowboyOstrichRider, riderX, riderY, 200 * drawScale, 210 * drawScale);

      // 8. 迎风猎猎飘舞的人才紫（#b89cff）牛仔围巾（领前三角披巾 + 双条带立体衣褶 + 夕阳亮边）
      const neckX = riderX + 86 * drawScale;
      const neckY = riderY + 69 * drawScale;
      const fl1 = Math.sin(S.t * 14.2) * 10 * drawScale;
      const fl2 = Math.cos(S.t * 11.8) * 12 * drawScale;
      g.save();
      // 围巾下条带（背光面偏深紫 + 褶皱线）
      g.fillStyle = "#8a6be0";
      g.beginPath();
      g.moveTo(neckX - 6 * drawScale, neckY + 5 * drawScale);
      g.quadraticCurveTo(neckX - 30 * drawScale, neckY + 20 * drawScale + fl2 * 0.45, neckX - 64 * drawScale, neckY + 23 * drawScale + fl2);
      g.quadraticCurveTo(neckX - 28 * drawScale, neckY + 29 * drawScale + fl2 * 0.38, neckX - 2 * drawScale, neckY + 11 * drawScale);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(62, 34, 114, 0.58)";
      g.lineWidth = Math.max(1, 1.5 * drawScale);
      g.beginPath();
      g.moveTo(neckX - 10 * drawScale, neckY + 8 * drawScale);
      g.quadraticCurveTo(neckX - 32 * drawScale, neckY + 22 * drawScale + fl2 * 0.42, neckX - 56 * drawScale, neckY + 25 * drawScale + fl2 * 0.9);
      g.stroke();

      // 围巾上条带（人才紫渐变 + 布料翻折波纹 + 夕阳轮廓亮边）
      const sg = g.createLinearGradient(neckX - 74 * drawScale, neckY - 2 * drawScale, neckX + 10 * drawScale, neckY + 14 * drawScale);
      sg.addColorStop(0, "#decfff");
      sg.addColorStop(0.55, col);
      sg.addColorStop(1, "#7c5ed4");
      g.fillStyle = sg;
      g.beginPath();
      g.moveTo(neckX - 6 * drawScale, neckY + 1 * drawScale);
      g.quadraticCurveTo(neckX - 36 * drawScale, neckY + 8 * drawScale + fl1 * 0.52, neckX - 76 * drawScale, neckY + 3 * drawScale + fl1);
      g.quadraticCurveTo(neckX - 38 * drawScale, neckY + 20 * drawScale + fl1 * 0.4, neckX - 4 * drawScale, neckY + 9 * drawScale);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(74, 42, 136, 0.55)";
      g.beginPath();
      g.moveTo(neckX - 10 * drawScale, neckY + 4 * drawScale);
      g.quadraticCurveTo(neckX - 36 * drawScale, neckY + 12 * drawScale + fl1 * 0.46, neckX - 68 * drawScale, neckY + 8 * drawScale + fl1 * 0.92);
      g.stroke();

      // 胸前垂落的三角牛仔方巾前襟（清晰展示围巾布料褶皱）
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(neckX - 8 * drawScale, neckY - 3 * drawScale);
      g.quadraticCurveTo(neckX + 10 * drawScale, neckY - 2 * drawScale, neckX + 18 * drawScale, neckY + 3 * drawScale);
      g.lineTo(neckX + 10 * drawScale, neckY + 22 * drawScale);
      g.quadraticCurveTo(neckX - 2 * drawScale, neckY + 16 * drawScale, neckX - 8 * drawScale, neckY + 8 * drawScale);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(74, 42, 136, 0.65)";
      g.beginPath();
      g.moveTo(neckX - 4 * drawScale, neckY + 2 * drawScale);
      g.quadraticCurveTo(neckX + 6 * drawScale, neckY + 8 * drawScale, neckX + 14 * drawScale, neckY + 5 * drawScale);
      g.moveTo(neckX - 1 * drawScale, neckY + 7 * drawScale);
      g.quadraticCurveTo(neckX + 6 * drawScale, neckY + 13 * drawScale, neckX + 9 * drawScale, neckY + 19 * drawScale);
      g.stroke();
      // 围巾上缘夕阳轮廓亮边
      g.strokeStyle = "rgba(255, 232, 212, 0.78)";
      g.lineWidth = Math.max(1, 1.7 * drawScale);
      g.beginPath();
      g.moveTo(neckX - 7 * drawScale, neckY + 1 * drawScale);
      g.quadraticCurveTo(neckX - 36 * drawScale, neckY + 8 * drawScale + fl1 * 0.52, neckX - 74 * drawScale, neckY + 3 * drawScale + fl1);
      g.stroke();
      g.restore();

      // 9. 高举左臂清楚挥动斯泰森牛仔帽（袖管收细折袖 + 挥动弧线 + 帽口朝外正正高举摆动！）
      const wave = Math.sin(S.t * 7.6);
      const shX = riderX + 75 * drawScale;
      const shY = riderY + 82 * drawScale;
      const elX = shX - 36 * drawScale;
      const elY = shY - 11 * drawScale + wave * 4 * drawScale;
      const hdX = elX - 18 * drawScale + wave * 12 * drawScale;
      const hdY = elY - 33 * drawScale - Math.abs(wave) * 3 * drawScale;
      g.save();
      g.lineCap = "round";
      g.lineJoin = "round";
      // 锥形牛仔衣袖（上臂到前臂略收细 + 浅蓝翻折袖口）
      g.fillStyle = "#314266";
      g.beginPath();
      g.moveTo(shX - 4 * drawScale, shY + 5.5 * drawScale);
      g.lineTo(elX - 4.5 * drawScale, elY + 4.5 * drawScale);
      g.lineTo(hdX - 3.8 * drawScale, hdY + 2 * drawScale);
      g.lineTo(hdX + 3.8 * drawScale, hdY - 1 * drawScale);
      g.lineTo(elX + 4.5 * drawScale, elY - 4 * drawScale);
      g.lineTo(shX + 4.5 * drawScale, shY - 5 * drawScale);
      g.closePath();
      g.fill();
      // 卷起袖口
      g.strokeStyle = "#6e86b0";
      g.lineWidth = 3.5 * drawScale;
      g.beginPath();
      g.moveTo(hdX - 3.6 * drawScale, hdY + 4 * drawScale);
      g.lineTo(hdX + 3.6 * drawScale, hdY + 1.5 * drawScale);
      g.stroke();
      // 衬衫袖上缘夕阳轮廓光
      g.strokeStyle = "rgba(255, 214, 148, 0.82)";
      g.lineWidth = Math.max(1, 2.0 * drawScale);
      g.beginPath();
      g.moveTo(shX + 3 * drawScale, shY - 4.5 * drawScale);
      g.lineTo(elX + 3 * drawScale, elY - 4.0 * drawScale);
      g.lineTo(hdX + 3.2 * drawScale, hdY - 1.5 * drawScale);
      g.stroke();
      // 肘部衣褶
      g.strokeStyle = "rgba(16, 22, 36, 0.62)";
      g.lineWidth = Math.max(1, 1.4 * drawScale);
      g.beginPath();
      g.moveTo(elX - 2.5 * drawScale, elY - 2.5 * drawScale);
      g.lineTo(elX + 2.5 * drawScale, elY + 2.5 * drawScale);
      g.stroke();

      // 高举挥舞的斯泰森宽檐帽（帽冠朝上微斜向外挥动，动作一目了然！）
      const hatAngle = -0.20 + wave * 0.34;
      if (!S.reduceMotion) {
        g.save();
        g.translate(hdX - 24 * drawScale, hdY - 10 * drawScale);
        g.strokeStyle = "rgba(255, 236, 198, 0.45)";
        g.lineWidth = Math.max(1, 1.6 * drawScale);
        g.beginPath();
        g.arc(0, 12 * drawScale, 42 * drawScale, -2.35, -1.55);
        g.stroke();
        g.strokeStyle = "rgba(255, 236, 198, 0.25)";
        g.beginPath();
        g.arc(0, 12 * drawScale, 49 * drawScale, -2.25, -1.65);
        g.stroke();
        g.restore();
      }
      g.save();
      g.translate(hdX, hdY);
      g.rotate(hatAngle);
      g.drawImage(IMG.cowboyHat, -76 * drawScale, -36 * drawScale, 98 * drawScale, 62 * drawScale);
      g.restore();

      // 捏住帽檐的牛仔左手与拇指
      g.fillStyle = "#e7b38d";
      g.beginPath();
      g.ellipse(hdX + 1 * drawScale, hdY, 5.2 * drawScale, 4.4 * drawScale, hatAngle, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(hdX - 3 * drawScale, hdY - 2.5 * drawScale, 3.2 * drawScale, 2.0 * drawScale, hatAngle - 0.5, 0, Math.PI * 2);
      g.fill();
      g.restore();

      c.x = sx;
      c.y = Math.min(S.H - 105, sy - 165 * drawScale);
      c.r = Math.max(44, 165 * drawScale);
    },

    /** 鸵鸟动态一伸一缩绒毛长脖子与大眼长睫毛滑稽脑袋 */
    drawOstrichNeckHead(g, nx0, ny0, hx, hy, ext, sc, timeSec) {
      g.save();
      const c1x = nx0 + 36 * sc + ext * 0.55;
      const c1y = ny0 - 18 * sc;
      const c2x = hx - 24 * sc;
      const c2y = hy + 38 * sc;

      // 1. 脖子暗影、粉棕肤色与受光高光
      g.lineCap = "round";
      g.strokeStyle = "#915344";
      g.lineWidth = Math.max(3, 21 * sc);
      g.beginPath();
      g.moveTo(nx0, ny0);
      g.bezierCurveTo(c1x, c1y, c2x, c2y, hx, hy);
      g.stroke();

      g.strokeStyle = "#e6ac94";
      g.lineWidth = Math.max(2.4, 15.5 * sc);
      g.beginPath();
      g.moveTo(nx0 + 2 * sc, ny0 - 1 * sc);
      g.bezierCurveTo(c1x + 2 * sc, c1y - 1 * sc, c2x + 2 * sc, c2y - 1 * sc, hx + 1 * sc, hy);
      g.stroke();

      g.strokeStyle = "rgba(255, 228, 192, 0.72)";
      g.lineWidth = Math.max(1, 2.6 * sc);
      g.beginPath();
      g.moveTo(nx0 + 7 * sc, ny0 - 2 * sc);
      g.bezierCurveTo(c1x + 7 * sc, c1y - 2 * sc, c2x + 7 * sc, c2y - 2 * sc, hx + 6 * sc, hy - 2 * sc);
      g.stroke();

      // 2. 沿长脖贴附的柔软蓬松绒毛团与细绒微丝（替代直刺毛，柔软绒感！）
      const ptBez = (p0, p1, p2, p3, t) => {
        const u = 1 - t;
        return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
      };
      for (let i = 1; i <= 15; i++) {
        const t = i / 16;
        const bx = ptBez(nx0, c1x, c2x, hx, t);
        const by = ptBez(ny0, c1y, c2y, hy, t);
        const fluffR = (1.1 - t * 0.55) * 6.2 * sc;
        const side = i % 2 ? 1 : -1;
        g.fillStyle = i % 2 ? "rgba(248, 232, 216, 0.80)" : "rgba(232, 194, 174, 0.74)";
        g.beginPath();
        g.ellipse(bx + side * 6.2 * sc, by + (i % 3 - 1) * 1.5 * sc, fluffR * 1.15, fluffR * 0.85, side * 0.4, 0, Math.PI * 2);
        g.fill();
        // 内部点状细绒毛
        g.fillStyle = "rgba(252, 236, 222, 0.55)";
        g.beginPath();
        g.arc(bx + (i % 2 ? -2 : 2) * sc, by, fluffR * 0.52, 0, Math.PI * 2);
        g.fill();
      }
      // 少量向后吹拂的极短柔丝
      g.strokeStyle = "rgba(255, 240, 224, 0.52)";
      g.lineWidth = Math.max(0.7, 1.1 * sc);
      for (let i = 2; i <= 12; i += 2) {
        const t = i / 16;
        const bx = ptBez(nx0, c1x, c2x, hx, t);
        const by = ptBez(ny0, c1y, c2y, hy, t);
        g.beginPath();
        g.moveTo(bx - 7 * sc, by);
        g.quadraticCurveTo(bx - 10.5 * sc, by - 2.2 * sc, bx - 12 * sc, by + 1 * sc);
        g.stroke();
      }

      // 颈基部多层蓬松奶白绒毛围脖
      for (let i = 0; i < 6; i++) {
        const a = -0.7 + i * 0.34;
        g.fillStyle = i % 2 ? "#f4e6d6" : "#d8c4b0";
        g.beginPath();
        g.ellipse(nx0 + Math.cos(a) * 10 * sc, ny0 + Math.sin(a) * 7 * sc, 11.5 * sc, 8.5 * sc, a + 0.4, 0, Math.PI * 2);
        g.fill();
      }

      // 3. 更大的搞笑扁脑袋 + 靠后飘起的蓬松头顶呆毛（不遮挡远侧睫毛）
      const hg = g.createRadialGradient(hx + 8 * sc, hy - 6 * sc, 2 * sc, hx + 4 * sc, hy - 2 * sc, 24 * sc);
      hg.addColorStop(0, "#f5c4aa");
      hg.addColorStop(0.65, "#df9f88");
      hg.addColorStop(1, "#aa6c59");
      g.fillStyle = hg;
      g.beginPath();
      g.ellipse(hx + 4 * sc, hy - 2 * sc, 21.5 * sc, 16 * sc, -0.06, 0, Math.PI * 2);
      g.fill();
      // 头顶狂风吹乱的呆毛簇（略向后移，给额前大眼与长睫毛留净空）
      for (let i = 0; i < 5; i++) {
        g.strokeStyle = i % 2 ? "#4a2e28" : "#f2e2d0";
        g.lineWidth = Math.max(1.2, 2.1 * sc);
        g.beginPath();
        g.moveTo(hx - (6 + i * 2.2) * sc, hy - 14 * sc);
        g.quadraticCurveTo(hx - (18 + i * 3.5) * sc, hy - (24 - i * 1.5) * sc, hx - (29 + i * 3.5) * sc, hy - (17 - i * 2.5) * sc);
        g.stroke();
      }

      // 4. 搞笑张开的扁平橙黄大嘴（带鼻孔、深色嘴腔与小粉舌，奔跑大喘气既视感！）
      g.fillStyle = "#5c2022";
      g.beginPath();
      g.moveTo(hx + 20 * sc, hy - 3 * sc);
      g.lineTo(hx + 49 * sc, hy + 2 * sc);
      g.lineTo(hx + 44 * sc, hy + 13 * sc);
      g.lineTo(hx + 18 * sc, hy + 10 * sc);
      g.closePath();
      g.fill();
      g.fillStyle = "#df6e72";
      g.beginPath();
      g.ellipse(hx + 31 * sc, hy + 7.5 * sc, 7.5 * sc, 3.6 * sc, 0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#f29d44";
      g.beginPath();
      g.moveTo(hx + 19 * sc, hy - 9 * sc);
      g.quadraticCurveTo(hx + 38 * sc, hy - 8 * sc, hx + 54 * sc, hy - 1 * sc);
      g.lineTo(hx + 20 * sc, hy + 1.5 * sc);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(255, 232, 180, 0.72)";
      g.lineWidth = Math.max(0.8, 1.5 * sc);
      g.beginPath();
      g.moveTo(hx + 21 * sc, hy - 7.5 * sc);
      g.quadraticCurveTo(hx + 38 * sc, hy - 6.5 * sc, hx + 51 * sc, hy - 1.5 * sc);
      g.stroke();
      g.fillStyle = "#8a4618";
      g.beginPath();
      g.ellipse(hx + 34 * sc, hy - 4 * sc, 2.4 * sc, 1.3 * sc, 0.1, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#d07428";
      g.beginPath();
      g.moveTo(hx + 19 * sc, hy + 4.5 * sc);
      g.lineTo(hx + 46 * sc, hy + 12.5 * sc);
      g.lineTo(hx + 18 * sc, hy + 11.5 * sc);
      g.closePath();
      g.fill();

      // 5. 略微探出额头的远侧大眼 + 翘睫毛（增加3/4滑稽喜感）
      g.fillStyle = "#fffcf6";
      g.beginPath();
      g.arc(hx + 18 * sc, hy - 14.5 * sc, 5.5 * sc, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#160d0b";
      g.beginPath();
      g.arc(hx + 19.6 * sc, hy - 14.5 * sc, 2.8 * sc, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#1d110e";
      g.lineWidth = Math.max(1.1, 1.8 * sc);
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(hx + (15 + i * 2.2) * sc, hy - 19 * sc);
        g.quadraticCurveTo(hx + (13 + i * 2.2) * sc, hy - 24 * sc, hx + (9 + i * 2.4) * sc, hy - 25.5 * sc);
        g.stroke();
      }

      // 6. 主视角超级瞪圆滑稽大眼睛 + 浓密翘长睫毛（偶有快速眨眼）
      const ex = hx + 7 * sc;
      const ey = hy - 5 * sc;
      const er = 10.2 * sc;
      const blink = (timeSec % 2.9) > 2.76;
      if (blink) {
        g.strokeStyle = "#3a1e16";
        g.lineWidth = Math.max(1.5, 2.8 * sc);
        g.beginPath();
        g.arc(ex, ey, er * 0.8, 0.15, Math.PI - 0.15);
        g.stroke();
      } else {
        g.fillStyle = "#fffdf8";
        g.beginPath();
        g.arc(ex, ey, er, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#b97864";
        g.lineWidth = Math.max(1, 1.5 * sc);
        g.stroke();
        g.fillStyle = "#8a4d24";
        g.beginPath();
        g.arc(ex + 2.4 * sc, ey - 0.6 * sc, 5.6 * sc, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#120908";
        g.beginPath();
        g.arc(ex + 3.0 * sc, ey - 0.8 * sc, 3.3 * sc, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#ffffff";
        g.beginPath();
        g.arc(ex + 4.3 * sc, ey - 2.5 * sc, 2.0 * sc, 0, Math.PI * 2);
        g.arc(ex + 1.2 * sc, ey + 1.6 * sc, 0.95 * sc, 0, Math.PI * 2);
        g.fill();
      }
      // 显眼弯曲长睫毛（4根更翘长的上睫毛 + 2根娇俏下外眼角睫毛，一眼就看得出滑稽萌感！）
      g.strokeStyle = "#170c0b";
      g.lineWidth = Math.max(1.3, 2.3 * sc);
      g.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const a = -2.22 + i * 0.42;
        const sx0 = ex + Math.cos(a) * er * 0.94;
        const sy0 = ey + Math.sin(a) * er * 0.94;
        const lx = ex + Math.cos(a - 0.28) * (er + 11.2 * sc);
        const ly = ey + Math.sin(a - 0.28) * (er + 11.2 * sc);
        g.beginPath();
        g.moveTo(sx0, sy0);
        g.quadraticCurveTo(ex + Math.cos(a - 0.04) * (er + 5.8 * sc), ey + Math.sin(a - 0.04) * (er + 5.8 * sc), lx, ly);
        g.stroke();
      }
      g.lineWidth = Math.max(1.0, 1.5 * sc);
      for (let i = 0; i < 2; i++) {
        const a = 0.72 + i * 0.34;
        g.beginPath();
        g.moveTo(ex + Math.cos(a) * er * 0.95, ey + Math.sin(a) * er * 0.95);
        g.quadraticCurveTo(ex + Math.cos(a + 0.08) * (er + 3.2 * sc), ey + Math.sin(a + 0.08) * (er + 3.2 * sc), ex + Math.cos(a + 0.2) * (er + 6.2 * sc), ey + Math.sin(a + 0.2) * (er + 6.2 * sc));
        g.stroke();
      }
      g.restore();
    },

    /** 鸵鸟飞快倒腾的鳞片关节长腿（肌肉大腿 + 明显反弯跗关节皱褶 + 前缘立体弧形重迭角质鳞片 + 两趾爪） */
    drawOstrichLeg(g, hipX, hipY, phase, near, sc) {
      const sw = Math.sin(phase);
      const lift = Math.max(0, -Math.cos(phase));
      const kx = hipX - 18 * sc + sw * 38 * sc;
      const ky = hipY + 52 * sc - lift * 20 * sc;
      const fx = kx + 26 * sc + sw * 34 * sc - lift * 26 * sc;
      const fy = hipY + 128 * sc - lift * 32 * sc;

      g.save();
      // 1. 肌肉感上腿（裙底垂影过渡 + 饱满轮廓）
      const ug = g.createLinearGradient(hipX, hipY - 12 * sc, kx + 8 * sc, ky);
      ug.addColorStop(0, near ? "#784c3c" : "#4f3229");
      ug.addColorStop(0.35, near ? "#cf9377" : "#7c5345");
      ug.addColorStop(0.8, near ? "#b2765c" : "#664236");
      ug.addColorStop(1, near ? "#945f4b" : "#54352c");
      g.fillStyle = ug;
      g.beginPath();
      g.moveTo(hipX - 18 * sc, hipY - 12 * sc);
      g.quadraticCurveTo(hipX - 16 * sc, hipY + 24 * sc, kx - 9 * sc, ky);
      g.lineTo(kx + 9 * sc, ky);
      g.quadraticCurveTo(hipX + 20 * sc, hipY + 18 * sc, hipX + 18 * sc, hipY - 10 * sc);
      g.closePath();
      g.fill();

      // 2. 明显鼓起的脚踝反折关节（骨节轮廓 + 夕阳高光 + 折叠皮肤皱纹）
      g.fillStyle = near ? "#c2876d" : "#774f42";
      g.beginPath();
      g.ellipse(kx - 2 * sc, ky + 1 * sc, 11.5 * sc, 9.8 * sc, 0.25, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = near ? "#e2ac90" : "#8c6152";
      g.beginPath();
      g.ellipse(kx + 3.5 * sc, ky - 1 * sc, 6.5 * sc, 6 * sc, 0.2, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = near ? "rgba(72, 36, 26, 0.65)" : "rgba(42, 20, 16, 0.6)";
      g.lineWidth = Math.max(1, 1.5 * sc);
      for (const dy of [-3, 1.5, 5.5]) {
        g.beginPath();
        g.moveTo(kx - 8 * sc, ky + dy * sc);
        g.quadraticCurveTo(kx, ky + (dy + 2.2) * sc, kx + 7 * sc, ky + (dy - 1) * sc);
        g.stroke();
      }

      // 3. 粗实下胫骨（圆柱体积渐变，非平直斑马条纹）
      const lg = g.createLinearGradient(kx - 9 * sc, ky, kx + 9 * sc, ky);
      lg.addColorStop(0, near ? "#784b3b" : "#4b3028");
      lg.addColorStop(0.58, near ? "#b98166" : "#6c483c");
      lg.addColorStop(1, near ? "#dfa98c" : "#845b4d");
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(kx - 8.5 * sc, ky);
      g.lineTo(fx - 5.6 * sc, fy);
      g.lineTo(fx + 5.6 * sc, fy);
      g.lineTo(kx + 8.5 * sc, ky);
      g.closePath();
      g.fill();

      // 4. 前缘立体弧形重迭角质甲鳞（弧面包裹感，柔和暗缝 + 暖色甲面）
      const ang = Math.atan2(fy - ky, fx - kx) - Math.PI / 2;
      const steps = 11;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const lx = U.lerp(kx, fx, t);
        const ly = U.lerp(ky, fy, t);
        const pw = U.lerp(5.8, 3.8, t) * sc;
        const ph = U.lerp(4.6, 3.4, t) * sc;
        g.save();
        g.translate(lx + 1.8 * sc, ly);
        g.rotate(ang);
        // 前侧甲片本身微凸弧面
        g.fillStyle = near ? (i % 2 ? "#ce9476" : "#dba183") : "#7a5245";
        g.beginPath();
        g.roundRect(-pw * 0.35, -ph * 0.5, pw * 1.45, ph * 0.95, ph * 0.45);
        g.fill();
        // 下缘弧形叠压暗缝（只勾勒下弧线，避免僵硬横斑）
        g.strokeStyle = near ? "rgba(62, 28, 22, 0.52)" : "rgba(32, 14, 12, 0.48)";
        g.lineWidth = Math.max(0.8, 1.3 * sc);
        g.beginPath();
        g.moveTo(-pw * 0.2, ph * 0.38);
        g.quadraticCurveTo(pw * 0.45, ph * 0.62, pw * 1.05, ph * 0.3);
        g.stroke();
        if (near) {
          g.strokeStyle = "rgba(255, 228, 192, 0.56)";
          g.lineWidth = Math.max(0.7, 1.1 * sc);
          g.beginPath();
          g.moveTo(pw * 0.1, -ph * 0.32);
          g.quadraticCurveTo(pw * 0.65, -ph * 0.42, pw * 1.02, -ph * 0.18);
          g.stroke();
        }
        g.restore();
      }
      // 后侧细腻卵石小鳞
      if (near) {
        g.fillStyle = "rgba(68, 36, 28, 0.40)";
        for (let i = 2; i < steps - 1; i++) {
          const t = i / steps;
          const lx = U.lerp(kx, fx, t) - 4.2 * sc;
          const ly = U.lerp(ky, fy, t) + 1.5 * sc;
          g.beginPath();
          g.ellipse(lx, ly, 1.8 * sc, 2.2 * sc, ang, 0, Math.PI * 2);
          g.fill();
        }
      }

      // 5. 脚趾关节球突 + 典型两趾大脚掌（带趾甲鳞片与尖爪）
      g.fillStyle = near ? "#c2896e" : "#764f42";
      g.beginPath();
      g.ellipse(fx, fy + 1 * sc, 6.8 * sc, 5.4 * sc, 0, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = near ? "#be886e" : "#785143";
      g.beginPath();
      g.moveTo(fx - 5 * sc, fy);
      g.lineTo(fx + 26 * sc, fy + 5.5 * sc);
      g.lineTo(fx + 17 * sc, fy + 10.5 * sc);
      g.lineTo(fx - 8 * sc, fy + 6 * sc);
      g.closePath();
      g.fill();
      if (near) {
        g.strokeStyle = "rgba(64, 32, 24, 0.58)";
        g.lineWidth = Math.max(0.8, 1.2 * sc);
        for (const tx of [7, 13, 19]) {
          g.beginPath();
          g.moveTo(fx + tx * sc, fy + 1.2 * sc);
          g.lineTo(fx + (tx - 1.5) * sc, fy + 6.5 * sc);
          g.stroke();
        }
      }
      g.fillStyle = "#1b100e";
      g.beginPath();
      g.moveTo(fx + 22 * sc, fy + 4.5 * sc);
      g.lineTo(fx + 32 * sc, fy + 8.8 * sc);
      g.lineTo(fx + 20 * sc, fy + 8.8 * sc);
      g.closePath();
      g.fill();
      g.restore();
    },

    /** 野牛解剖级粗壮多关节四肢（丰厚大腿/上臂 → 明显膝/飞节弯折 → 强壮管骨 → 宽大偶蹄） */
    drawBisonLeg(g, hipX, hipY, phase, near, back, sc, isStopped) {
      const sw = isStopped ? 0 : Math.sin(phase);
      const lift = isStopped ? 0 : Math.max(0, -Math.cos(phase));
      // 后腿向后突出的飞节（Hock），前腿略向前屈的腕膝关节
      const kx = hipX + (back ? -14 : 6) * sc + sw * 22 * sc;
      const ky = hipY + (back ? 54 : 50) * sc - lift * 16 * sc;
      const fx = kx + (back ? 14 : -4) * sc + sw * 18 * sc - lift * 14 * sc;
      const fy = hipY + (back ? 118 : 114) * sc - lift * 22 * sc;

      g.save();
      const topW = (back ? 32 : 34) * sc;
      const midW = (back ? 14 : 13.5) * sc;
      const ankW = 8.5 * sc;

      // 1. 粗壮肌肉上腿（带蓬松长毛下摆 transition）
      g.fillStyle = near ? "#3b2016" : "#1d0f0c";
      g.beginPath();
      g.moveTo(hipX - topW, hipY - 18 * sc);
      g.quadraticCurveTo(hipX - topW * 0.8, hipY + 26 * sc, kx - midW, ky);
      g.lineTo(kx + midW, ky);
      g.quadraticCurveTo(hipX + topW * 0.78, hipY + 22 * sc, hipX + topW, hipY - 16 * sc);
      g.closePath();
      g.fill();

      // 2. 明显关节鼓包（飞节 / 腕节）
      g.fillStyle = near ? "#45261a" : "#22120e";
      g.beginPath();
      g.ellipse(kx, ky, midW * 1.12, 10 * sc, 0, 0, Math.PI * 2);
      g.fill();

      // 3. 粗实管骨与球节
      g.fillStyle = near ? "#2f1912" : "#180c09";
      g.beginPath();
      g.moveTo(kx - midW * 0.85, ky);
      g.lineTo(fx - ankW, fy - 4 * sc);
      g.lineTo(fx + ankW, fy - 4 * sc);
      g.lineTo(kx + midW * 0.85, ky);
      g.closePath();
      g.fill();

      // 球节与夕阳受光轮廓边
      if (near) {
        g.strokeStyle = "rgba(255, 198, 134, 0.44)";
        g.lineWidth = Math.max(1.2, 2.2 * sc);
        g.beginPath();
        g.moveTo(hipX + topW * 0.86, hipY - 10 * sc);
        g.quadraticCurveTo(hipX + topW * 0.72, hipY + 22 * sc, kx + midW, ky);
        g.lineTo(fx + ankW, fy - 4 * sc);
        g.stroke();
      }

      // 4. 宽大黑色偶蹄
      g.fillStyle = "#110808";
      g.beginPath();
      g.moveTo(fx - ankW * 1.25, fy - 5 * sc);
      g.lineTo(fx + ankW * 1.35, fy - 5 * sc);
      g.lineTo(fx + ankW * 1.95, fy + 8 * sc);
      g.lineTo(fx - ankW * 1.45, fy + 8 * sc);
      g.closePath();
      g.fill();
      g.restore();
    },
  });
})();
