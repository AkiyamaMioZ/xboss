/* 月映雪峰 · 人坐在独木舟中。相机朝 -Z，航行距离和水面物体用米计。
 * 远山由受光的高度场生成，岸边每件物体独立投影。水面重采样本帧的倒影。
 * Three.js 负责相机和船身的世界变换，离线文件预览也可用同一几何、等价投影。
 */
(() => {
  "use strict";
  const U=LP.u, {clamp,lerp,rng}=U;
  const {sin,cos,abs,min,max,sqrt,PI}=Math, tau=2*PI;
  const soft=v=>U.smooth(clamp(v,0,1));
  const mix=(a,b,k)=>[lerp(a[0],b[0],k),lerp(a[1],b[1],k),lerp(a[2],b[2],k)];
  const rgb=a=>"rgb("+a.map(n=>Math.round(n)).join(",")+")";
  const paint=(g,col,pts,stroke=0)=>{
    if (pts.length<2 || pts.some(p=>!p)) return;
    g.beginPath();g.moveTo(pts[0].x,pts[0].y);
    for(let i=1;i<pts.length;i++) g.lineTo(pts[i].x,pts[i].y);
    if(stroke){g.lineWidth=stroke;g.strokeStyle=col;g.stroke();}
    else {g.closePath();g.fillStyle=col;g.fill();}
  };
  const poly=(g,col,pts)=>{
    g.fillStyle=col; g.beginPath();g.moveTo(pts[0],pts[1]);
    for(let i=2;i<pts.length;i+=2)g.lineTo(pts[i],pts[i+1]);
    g.closePath();g.fill();
  };
  function dot(g,x,y,r,c) {
    if(r<.02)return;
    g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,tau);g.fill();
  }
  function noiseField(seed){
    const random=rng(seed), nums=Float32Array.from({length:65536},random);
    function noise(x,y) {
      const i=Math.floor(x),j=Math.floor(y),a=U.smooth(x-i),b=U.smooth(y-j);
      const l=i&255,r=(i+1)&255,t=(j&255)<<8,d=((j+1)&255)<<8;
      return lerp(lerp(nums[t+l],nums[t+r],a),lerp(nums[d+l],nums[d+r],a),b);
    }
    return noise;
  }
  const noise=noiseField(82911);
  const oct=(x,y)=>noise(x,y)*.54+noise(2.09*x,2.09*y)*.267+noise(4.17*x,4.17*y)*.13+noise(8.4*x,8.4*y)*.063;
  const bank=z=>2.55*sin(z*.035)+.95*sin(z*.079-1.3);
  const mod=(n,d)=>(n%d+d)%d;

  // 把雪线、碎石坡和冰川画到远景。每一深度层使用相邻斜率计算背光、积雪厚度。
  function mountains(g,w,h,R,seed,peaks,colors) {
    const [rock,lit,snow,sun,haze]=colors;
    const zCount=122, rand=rng(seed);
    const ridge=new Float32Array(w), index=new Int32Array(w);
    const relief=new Float32Array(w*zCount);
    for(let i=0;i<w;i++) {
      const x=(i-w*.5)/R;
      let y=0;
      for(let j=0;j<peaks.length;j++) {
        const p=peaks[j], v=p[1]-abs(x-p[0])*(x<p[0]?p[2]:p[3]);
        if(v>y){y=v;index[i]=j;}
      }
      ridge[i]=max(.044,y)+.115*(oct(x*8,seed)-.5)+.046*(oct(x*25,seed*7)-.5)+.012*(oct(x*91,seed)-.5);
    }
    for(let d=0;d<zCount;d++) {
      const u=d/(zCount-1);
      for(let i=0;i<w;i++) {
        const x=(i-w*.5)/R, peak=peaks[index[i]][0];
        const f=(x-peak)*.55*u+.11*(noise(x*5,u*3)-.5)*u;
        const j=clamp(Math.round(i-f*R),0,w-1);
        const v=(x-f)*11.4+seed+.215*noise(x*17,u*14);
        const cliff=abs(oct(v,u*3+seed)-.5)*2;
        const flutes=.069*cliff+.037*abs(oct(v*2.91,u*12+3)-.55)+.004*noise(x*275,u*63);
        relief[d*w+i]=ridge[j]*(1-.82*u)-.092*u+flutes*(.3+.9*Math.sin(u*PI))-.012;
      }
    }
    const img=g.getImageData(0,0,w,h), pixels=img.data;
    for(let i=0;i<w;i++){
      let last=h, occlusion=0;
      for(let d=zCount-2; d>=0;d--) {
        const j=d*w+i,v=relief[j], y=max(0,Math.round(h-v*R));
        if(y>=last || y>=h)continue;
        const dx=(relief[j+(i<w-1?1:0)]-relief[j-(i?1:0)])*R*.5;
        const dz=(v-relief[j+w])*zCount*2.5;
        const slope=sqrt(1+dx*dx+dz*dz);
        const light=clamp((.54-dx*.91-dz*.145)/slope,0,1);
        const frost=clamp((v-.105)*7.9+.45+noise(i*.034+seed,d*.1)*.43-.32*slope,0,1);
        const albedo=soft(1.44*light)*(.86+.14*noise(i*.064,d*.22));
        const fog=soft((.18-v)*5)*.86;
        const shade=.47+rand()*.48;
        occlusion=.65*occlusion+.35*shade;
        const snowAmount=.96*soft(frost);
        const tint=(.91+occlusion*.13);
        const a=lerp(lerp(rock[0],lit[0],albedo),lerp(snow[0],sun[0],albedo),snowAmount);
        const b=lerp(lerp(rock[1],lit[1],albedo),lerp(snow[1],sun[1],albedo),snowAmount);
        const c=lerp(lerp(rock[2],lit[2],albedo),lerp(snow[2],sun[2],albedo),snowAmount);
        for(let k=y;k<last;k++){
          const p=(k*w+i)*4, sparkle=(rand()-.52)*6;
          pixels[p]=lerp(a,haze[0],fog)*tint+sparkle;
          pixels[p+1]=lerp(b,haze[1],fog)*tint+sparkle;
          pixels[p+2]=lerp(c,haze[2],fog)*tint+sparkle;
        }
        last=y;
      }
    }
    g.putImageData(img,0,0);
  }

  function makeSky(aspect){
    const R=clamp(Math.round(1024/Math.max(1,aspect*.52)),680,930);
    const w=Math.round((aspect+2.15)*R), h=Math.round(.85*R), rand=rng(7083);
    const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
    const g=canvas.getContext("2d",{willReadFrequently:true});
    const portrait=aspect<.87;
    const mx=w*.5+R*(portrait?.128:.31),my=h-R*(portrait?.337:.297);
    const radius=R*(portrait?.045:.058);
    const stops=[[0,[255,188,140]],[.119,[255,156,126]],[.202,[231,134,141]],
      [.275,[151,102,144]],[.365,[77,71,126]],[.486,[30,43,88]],[.677,[9,25,55]],[1,[2,11,31]]];
    const img=g.createImageData(w,h), data=img.data;
    for(let j=0;j<h;j++){
      const v=(h-j)/R;
      const idx=stops.findIndex(s=>s[0]>=v), prev=stops[idx-1],next=stops[idx];
      const col=mix(prev[1],next[1],(v-prev[0])/(next[0]-prev[0]));
      for(let i=0;i<w;i++){
        const x=(i-mx)/R, y=(j-my)/R, r2=x*x+y*y;
        const light=.67/(1+18*r2), haze=.54/(1+x*x*2+42*(v-.128)*(v-.128));
        const cirrus=abs(v-.234)*4.5>=1 ? 0 : oct(x*3+21,(v+noise(x*4,v*9)*.013)*41);
        const banks=soft((cirrus-.49)*5.7)*max(0,1-abs(v-.234)*4.5);
        const rim=soft((cirrus-.44)*10)*max(0,1-abs(v-.241)*6);
        const n=(rand()-.5)*3.1;
        const p=(j*w+i)*4;
        data[p]=col[0]+light*89+haze*45+banks*30+rim*21+n;
        data[p+1]=col[1]+light*80+haze*64+banks*12+rim*11+n;
        data[p+2]=col[2]+light*45+haze*40-banks*4+rim*7+n;
        data[p+3]=255;
      }
    }
    g.putImageData(img,0,0);
    for(let i=0;i<4000;i++){
      const x=rand()*w,y=rand()*h;
      const f=soft(((h-y)/R-.25)*5)*rand();
      if(f<.08)continue;
      g.globalAlpha=f*.77; dot(g,x,y,.31+.63*rand(),"#ffefe0");
      if(f>.84) U.glow(g,x,y,6.5,"#fac3aa",.5,.06);
    }
    g.globalAlpha=1;
    for (const [s,a] of [[6,.23],[3,.32],[1.55,.73]]) U.glow(g,mx,my,radius*s,"#ffc58b",a);
    g.save(); g.beginPath();g.arc(mx,my,radius,0,tau);g.clip();
    g.fillStyle=U.vgrad(g,my-radius,my+radius,[[0,"#fffdf0"],[.5,"#fff5cb"],[1,"#ffd79b"]]);
    g.fillRect(mx-radius-1,my-radius-1,radius*2+2,radius*2+2);
    for(let i=0;i<1300;i++){
      const x=rand()*2-1,y=rand()*2-1;
      const f=soft((oct(5+x*3.3,y*4)-.41)*4);
      if(f<.1)continue;
      g.globalAlpha=.08*f;dot(g,mx+x*radius,my+y*radius,radius*(.006+.108*rand()),"#e49076");
    }
    g.restore();
    mountains(g,w,h,R,61,[
      [-1.81,.32,.5,.75],[-1.5,.26,.56,.6],[-1.08,.33,.6,.63],[-.75,.28,.56,.64],
      [-.52,.24,.65,.72],[-.23,.32,.74,.51],[-.14,.27,.64,.7],[.073,.246,.9,.6],
      [.213,.164,.65,.63],[.34,.164,.66,.57],[.48,.24,.71,.81],[.74,.30,.55,.78],
      [1.12,.365,.71,.5],[1.44,.28,.6,.64],[1.81,.362,.69,.57]
    ],[[116,90,141],[241,144,137],[192,151,175],[255,206,157],[250,164,142]]);
    mountains(g,w,h,R,29,[
      [-1.8,.25,.66,.66],[-1.3,.34,.71,.73],[-.88,.38,.7,.73],[-.638,.218,.73,.52],
      [-.395,.29,.62,.72],[-.345,.233,.83,.64],[-.157,.19,.69,.72],
      [portrait?-.094:-.045,portrait?.255:.267,.97,.66],[.034,.192,.74,.61],
      [.14,.158,.76,.64],[.292,.092,.44,.32],[.538,.198,.78,.69],[.624,.244,.82,.68],
      [.87,.37,.66,.49],[1.3,.35,.65,.71],[1.77,.324,.63,.55]
    ],[[46,55,101],[209,116,113],[133,151,189],[255,198,155],[214,129,131]]);
    // 错落的杉林沿谷底向水边层层靠近，保留河谷开口。
    for(let k=0;k<4;k++) {
      const col=["#665381","#4a4978","#343d69","#263358"][k];
      g.fillStyle=col; g.beginPath();g.moveTo(0,h);
      for(let i=0;i<w;i++){
        const x=(i-w*.5)/R;
        const height=.011+max(0,1-k*.225)*(.017+.115*min(1,abs(x-.21)*1.33)+.12*(oct(x*5.5,3.1*k+11)-.37));
        const y=h-max(.009,height)*R;
        g.lineTo(i,y-rand()*R*(.003+k*.0028));
      }
      g.lineTo(w,h);g.fill();
    }
    return {canvas,w,h,R,mx,my,radius};
  }

  // 树冠按枝条生成，重复使用少量几何变体。每株杉树在岸边有独立的位置和高度。
  function spruce(seed) {
    const r=rng(seed),w=210,h=432,[cv,g]=U.layer(w,h,1);
    g.lineCap="round"; g.lineJoin="round";
    const c=["#15233c","#091a30","#0a1c34","#132942","#1a2e44"];
    const bend=(r()-.5)*11;
    poly(g,"#172138",[103,0,108,0,112+bend,432,98+bend,432]);
    const lean=lerp(.7,1.1,r());
    for(let j=0;j<62;j++) {
      const a=(62-j)/62,t=11+a*372, pos=105+bend*a;
      const span=(.16+.87*a**.69)*lean,dir=(r()>.5?1:-1);
      const len=span*(53+37*r()), yOff=(2+r()*15+35*a);
      g.strokeStyle=c[Math.floor(r()*4)];g.lineWidth=1.35+2*a;
      g.beginPath();g.moveTo(pos,t);g.quadraticCurveTo(pos+dir*len*.43,t+yOff*.86,pos+dir*len,t+yOff*.88);g.stroke();
      for(let side of [-1,1]) {
        const l=(side===dir?len:len*(.45+.64*r()))*side;
        const light=side<0?r()*.17:r()*.33;
        g.fillStyle=rgb(mix([9,21,40],[65,86,108],light+a*.08));
        g.beginPath();g.moveTo(pos-2*side,t-11);
        for(let k=0;k<=14;k++) {
          const u=k/14;
          g.lineTo(pos+l*u, t+yOff*(.2+u*.75)-r()*6-6);
        }
        for(let k=14;k>=0;k--){
          const u=k/14,m=r()*13;
          const x=pos+l*u,y=t+yOff*(.35+u*.62)+r()*19*(1-u*.63);
          g.lineTo(x+side*m,y+6);
          g.lineTo(x+side*.08*m,y-1);
        }
        g.closePath();g.fill();
        g.strokeStyle=side<0?"#35466866":"#e8ab9360";
        g.lineWidth=.85;g.beginPath();
        g.moveTo(pos+l*.68,t+yOff*.66-5);g.lineTo(pos+l,t+yOff*.91-6);g.stroke();
      }
    }
    return cv;
  }

  function rock(seed) {
    const r=rng(seed),[cv,g]=U.layer(220,120,1);
    const head=45+r()*80;
    const verts=[0,118,16,57,head,9,169,24,211,72,220,120];
    poly(g,"#27324d",verts);
    poly(g,"#121c32",[0,118,16,57,head+17,48,head+52,94,head+49,120]);
    poly(g,"#404967",[16,57,head,9,head+17,47]);
    poly(g,"#885569",[head+17,47,head,9,169,24,211,72]);
    poly(g,"#d48472",[head,8,169,24,197,57,151,28]);
    poly(g,"#1d2945",[head+17,47,211,72,220,120,head+49,120]);
    g.globalCompositeOperation="source-atop";
    for(let i=0;i<90;i++){
      const x=r()*220,y=r()*120;
      g.fillStyle=r()>.5?"#ffffff14":"#070e2461";g.fillRect(x,y,1+r()*10,.4+r());
    }
    for(let i=0;i<9;i++) {
      const x=r()*215,y=r()*113;
      poly(g,i%2?"#fbd39514":"#00153226",[x,y,x+r()*55,y+r()*13,x+r()*25,y+16+r()*13]);
    }
    g.fillStyle=U.vgrad(g,0,120,[[0,"#ffb88824"],[.53,"#29345825"],[1,"#080d2077"]]);
    g.fillRect(0,0,220,120);
    g.globalCompositeOperation="source-over";
    return cv;
  }

  function cabin(seed) {
    const r=rng(seed), [cv,g]=U.layer(440,330,1);
    // 胡桃木梁、带霜山墙、廊檐灯与烟囱。
    poly(g,"#152139",[59,149,196,67,367,130,368,278,59,278]);
    poly(g,"#201d33",[207,124,368,147,368,283,207,288]);
    for(let i=0;i<14;i++){
      g.fillStyle="#4f3846"; g.fillRect(58,143+i*10,311,3);
      g.fillStyle="#0f182b"; g.fillRect(58,148+i*10,311,2);
    }
    g.fillStyle="#1e233c";g.fillRect(272,61,23,78);g.fillRect(268,57,31,6);
    g.fillStyle="#ec977e";g.fillRect(290,63,5,42);
    poly(g,"#151d36",[36,167,124,67,224,165]);
    poly(g,"#28263b",[124,67,283,77,397,170,224,165]);
    poly(g,"#734353",[124,71,129,88,220,170,396,171,390,160,281,78]);
    for (let i=0;i<21;i++) {
      const v=i/21;
      const x=126+157*v,y=70+9*v;
      paint(g,"#332b40",[{x,y},{x:x+104,y:y+90}],2.4);
    }
    poly(g,"#df997e",[116,69,127,62,285,73,387,154,277,83,128,70,53,158,36,166]);
    poly(g,"#fbd7b3",[113,66,127,60,286,71,291,77,125,66,66,127]);
    for(const x of [65,183,220,289,363]) {g.fillStyle="#0a182b";g.fillRect(x,168,7,117);}
    for(const [x,y,w,h] of [[101,127,38,28],[85,194,61,49],[235,188,44,47],[305,187,46,47]]) {
      g.fillStyle="#080c19";g.fillRect(x-4,y-4,w+8,h+10);
      g.fillStyle=U.vgrad(g,y,y+h,[[0,"#f39545"],[.47,"#ffe298"],[1,"#dc6633"]]);
      g.fillRect(x,y,w,h);
      for(let j=1;j<4;j++){g.fillStyle="#422635";g.fillRect(x+w*j/4,y,3,h);g.fillRect(x,y+h*.42,w,3);}
      U.glow(g,x+w*.5,y+h*.5,w*1.18,"#ff8e35",.49);
    }
    for(let i=0;i<14;i++){
      const x=211+12*i,y=170+sin(i*.238)*6;
      U.glow(g,x,y,12,"#fb6b25",.73,.16);dot(g,x,y,2+r(),"#fff6ca");
    }
    g.fillStyle="#0b152a";
    g.fillRect(27,278,382,16);
    for(let i=0;i<9;i++)g.fillRect(40+i*44,289,10,42);
    paint(g,"#b57c68",[{x:31,y:278},{x:410,y:278}],3);
    g.fillRect(39,250,335,5);
    for(let i=0;i<17;i++)g.fillRect(40+i*21,246,3,35);
    return cv;
  }

  function beacon(){
    const [cv,g]=U.layer(124,310,1);
    g.fillStyle="#151e33";g.fillRect(48,82,28,228);
    g.fillStyle="#935958";g.fillRect(67,93,8,215);
    for(let i=0;i<8;i++){
      g.fillStyle="#4d3b41";g.fillRect(42,133+i*6,41,5);
      g.fillStyle="#d69066";g.fillRect(46,133+i*6,38,1.5);
    }
    g.fillStyle="#202336";g.fillRect(35,33,55,69);
    g.fillStyle=U.vgrad(g,25,95,[[0,"#ff7341"],[.61,"#fff7ad"],[1,"#ffa350"]]);
    g.fillRect(41,41,42,50);g.fillStyle="#672f34";g.fillRect(60,41,4,50);
    poly(g,"#152035",[23,36,62,4,102,36]);
    poly(g,"#b77155",[62,4,88,22,102,36,93,35]);
    U.glow(g,62,68,59,"#ff9438",.95,.14);
    return cv;
  }

  function surroundings(){
    const sprites={pine:Array.from({length:9},(_,i)=>spruce(187+i)),stone:Array.from({length:6},(_,i)=>rock(741+i)),house:[cabin(4392)],post:[beacon()]};
    const r=rng(235), banks=[], length=336;
    function put(kind,x,z,h,ratio,sign) {
      const stock=sprites[kind];
      banks.push({kind,x,z:mod(z,length),h,w:h*ratio,sign,img:stock[Math.floor(stock.length*r())]});
    }
    for(let j=0;j<28;j++) for(const side of [-1,1]){
      const z=j*12+(side===1?0:5);
      const home=(side===1?j%7===2:j%7===5);
      const width=8+2.1*sin(.069*z+side*.683)+r()*1.7;
      for(let i=0;i<9;i++) {
        const u=z+r()*12, h=5+r()*9;
        put("pine",side*(width+2+r()*6),u,h,.47+r()*.11,side);
      }
      for(let i=0;i<6;i++){
        const u=z+2*i,h=.45+r()*1.37;
        put("stone",side*(width+.75+r()*1.7),u,h,1.53+r()*2.03,side);
      }
      if(home) put("house",side*(width-1.6),z,3.93,1.52,side);
      else {
        put("pine",side*(width+.5),z+1,3.1+r()*6.4,.47,side);
        if(r()>.35)put("stone",side*(width-1.35),z+2,.42+r()*.59,1.82+r()*1.2,side);
      }
      if(side===(j%2===0?1:-1))put("post",side*(4.4+r()*.86),z+9,1.53,.41,side);
    }
    return {banks,length};
  }

  // 透视相机和随船的局部坐标系。共享一套变换矩阵，避免反射、船体与地标脱节。
  function projection(three) {
    const camera=new three.PerspectiveCamera(), boat=new three.Object3D();
    const lens=new three.Matrix4(), deck=new three.Matrix4();
    return (eye,W,H)=>{
      camera.aspect=W/H;camera.near=.035;camera.far=500;
      camera.fov=2*Math.atan2(H*.5,eye.f)*180/PI;camera.updateProjectionMatrix();
      camera.position.set(eye.x,eye.height,0);
      camera.rotation.set(eye.pitch,-eye.yaw,0,"YXZ");
      camera.updateMatrixWorld();
      boat.position.set(eye.x,eye.heave,0);
      boat.rotation.set(eye.nose,-eye.heading,eye.bank,"YXZ");
      boat.updateMatrixWorld();
      lens.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      deck.multiplyMatrices(lens,boat.matrixWorld);
      function raster({elements:m}) {
        return (x,y,z)=>{
          const d=m[3]*x+m[7]*y-m[11]*z+m[15];
          if (d<.05) return null;
          return {
            x:eye.cx+W*.5*(m[0]*x+m[4]*y-m[8]*z+m[12])/d,
            y:eye.cy-H*.5*(m[1]*x+m[5]*y-m[9]*z+m[13])/d,
            k:eye.f/d
          };
        };
      }
      eye.world=raster(lens);
      eye.boat=raster(deck);
    };
  }

  function localLens(e) {
    const ca=cos(e.yaw),sa=sin(e.yaw),cb=cos(e.pitch),sb=sin(e.pitch);
    const ch=cos(e.heading),sh=sin(e.heading),cn=cos(e.nose),sn=sin(e.nose),cr=cos(e.bank),sr=sin(e.bank);
    e.world=(x,y,z)=>{
      const a=x-e.x, b=y-e.height, c=z*ca+a*sa, d=c*cb+b*sb;
      if(d<.05) return null;
      return {x:e.cx+(a*ca-z*sa)*e.f/d, y:e.cy-(b*cb-c*sb)*e.f/d, k:e.f/d};
    };
    e.boat=(x,y,z)=>{
      const a=x*cr-y*sr,b=x*sr+y*cr,c=z*cn-b*sn;
      return e.world(e.x+a*ch+c*sh,e.heave+b*cn+z*sn,c*ch-a*sh);
    };
  }

  // 船首由两舷木条逐段放样，内侧每条肋条按曲面宽度收窄。桨叶入水时投影到真实水线。
  const widthAt=z=>.055+.58*Math.pow(clamp(1-(z/3.14)**2,0,1),.84);
  const railAt=z=>.305+.285*(z/3.14)**3;
  function hull(g,e,scene) {
    const at=e.boat, step=20;
    const ring=(z,side,v,over=0)=>at((widthAt(z)*(.43+.57*v**.65)+over)*side,.105+(railAt(z)-.105)*v,z);
    const grain=["#492a2a","#693c2d","#955037","#ad6040","#8f3e2d","#b9673d","#6b302a"];
    const z0=.51,z1=3.14;
    paint(g,"#391c1c",[ring(1,-1,.9),ring(3.14,-1,1),ring(3.14,1,1),ring(1,1,.9)]);
    const stations=Array.from({length:step+1},(_,i)=>lerp(z0,z1,i/step));
    const shape=(u,fn)=>stations.map(z=>fn(z,u));
    const skin=(a,b,col)=>paint(g,col,a.concat(b.slice().reverse()));
    const thin=max(1,e.f/740);
    for(let side of [-1,1]) {
      const outer=shape(side,(z,s)=>ring(z,s,.98,.046));
      const inner=shape(side,(z,s)=>ring(z,s,0));
      skin(outer,inner,"#331c21");
      // 外板、白色水线、沿舷的琥珀反光
      skin(outer,shape(side,(z,s)=>at((widthAt(z)+.014)*s,.055,z)),"#51202a");
      const line=shape(side,(z,s)=>at((widthAt(z)+.04)*s,railAt(z)-.06,z));
      paint(g,"#e69558",line,3.2*thin);
    }
    const under=s=>shape(s,(z,side)=>ring(z,side,0));
    skin(under(-1),under(1),"#392126");
    for(let j=0;j<9;j++){
      const plank=j=>shape(j,(z,i)=>at((i/4.5-1)*widthAt(z)*.45,.112,z));
      skin(plank(j),plank(j+1),j%2?"#773729":"#6a352b");
      paint(g,"#351b1d",plank(j),thin*1.1);
    }
    for(let side of [-1,1]){
      for(let j=0;j<grain.length;j++) {
        const h=grain.length,v0=j/h,v1=(j+1)/h;
        const edge=(v)=>shape(side,(z,s)=>ring(z,s,v));
        skin(edge(v0),edge(v1),grain[j]);
        paint(g,"#462128",edge(v0),thin*1.6);
        paint(g,"#ffc17888",edge(v0+.018),thin*.66);
        for(let row=1;row<3;row++) {
          const pts=stations.map((z,i)=>ring(z,side,v0+.045*row+.014*Math.sin(i*1.16+j*3+row)));
          paint(g,row===1?"#fda7765c":"#4b232a88",pts,thin*.9);
        }
      }
      for(let z=2.9;z>.84;z-=.37){
        const rib=dz=>Array.from({length:7},(_,j)=>ring(z+dz,side,j/6,-.008));
        skin(rib(-.032),rib(.032),"#381e23");
        skin(rib(-.021),rib(.022),"#965137");
        paint(g,"#e69155",rib(-.019),1.15*thin);
      }
      const rim=(w,dy)=>shape(side,(z,s)=>at(s*(widthAt(z)+w),railAt(z)+dy,z));
      skin(rim(-.03,-.036),rim(.052,.014),"#411622");
      skin(rim(-.034,.016),rim(.057,.016),"#d78a49");
      skin(rim(-.023,.017),rim(.042,.017),"#7f3528");
      paint(g,"#ffda8b",rim(.049,.018),thin*2.2);
      paint(g,"#ffb767",rim(-.027,.017),thin*1.45);
      for(let z=3.05;z>.65;z-=.28) {
        const p=at(side*(widthAt(z)+.005),railAt(z)+.017,z);
        if(p) {dot(g,p.x,p.y,p.k*.006,"#401d20");dot(g,p.x-1,p.y-1,p.k*.0031,"#ffce74");}
      }
    }
    function seat(z,d,y) {
      const place=(z,side,h)=>at(side*(widthAt(z)-.032),y+h,z);
      const a=place(z,-1,0),b=place(z,1,0),c=place(z+d,1,0),l=place(z+d,-1,0);
      paint(g,"#411e1e",[a,b,place(z,1,-.043),place(z,-1,-.043)]);
      paint(g,"#ac5d35",[a,b,c,l]);
      paint(g,"#ffd080",[a,b],thin*2);
      for(let i=1;i<=13;i++) {
        const u=z+i*d/14;
        paint(g,i%3?"#56242d8a":"#ffcb727a",[place(u,-1,0),at(.055,y+.005*cos(i*1.4),u),place(u,1,0)],thin*(i%4?.82:2));
      }
      for(let side of [-1,1]){
        const p=at(side*(widthAt(z+d*.5)-.06),y+.005,z+d*.5);
        if(p){dot(g,p.x,p.y,p.k*.015,"#321f23");dot(g,p.x-1,p.y-1,p.k*.008,"#ffc273");}
      }
    }
    seat(1.54,.235,.279);
    seat(2.36,.15,.345);
    // 船头铜护角与系缆绳。
    const prow=[at(-.059,.603,3.14),at(.059,.603,3.14),at(.266,.434,2.60),at(-.266,.434,2.60)];
    paint(g,"#7a3324",prow);
    paint(g,"#d68949",[at(-.054,.613,3.14),at(.054,.613,3.14),at(.088,.571,2.96),at(-.088,.571,2.96)]);
    paint(g,"#ffe49c",[at(-.059,.614,3.14),at(.059,.614,3.14)],thin*2);
    for(let j=0;j<6;j++) {
      const z=2.855-j*.023;
      paint(g,"#391e24",[at(-widthAt(z)-.038,railAt(z)+.021,z),at(widthAt(z)+.038,railAt(z)+.022,z)],4*thin);
      paint(g,"#d79859",[at(-widthAt(z)-.038,railAt(z)+.026,z),at(widthAt(z)+.038,railAt(z)+.027,z)],2.2*thin);
    }
    // 磁罗盘，指针由航向角驱动。玻璃和铜环在同一透视平面上绘制。
    const p=at(0,.322,1.65);
    if(p && p.y<LP.stage.H+110 && p.x>-120 && p.x<LP.stage.W+120) {
      const r=p.k*.089;
      g.save();g.translate(p.x,p.y);
      g.rotate(e.bank+.23*sin(e.yaw-e.heading));
      g.scale(r,r*.81);
      dot(g,0,.17,1.09,"#351b23");
      dot(g,0,0,1.05,"#ffd485");dot(g,0,0,1,"#8b4629");
      dot(g,0,0,.94,"#efb46a");dot(g,0,0,.86,"#132336");
      g.rotate(-e.heading);
      for(let i=0;i<32;i++){
        g.rotate(PI/16);g.fillStyle="#ffdea4";
        g.fillRect(-.013,-.81,.026,i%4===3?.12:.059);
      }
      g.fillStyle="#ffebbd";g.font="bold .195px system-ui";g.textAlign="center";g.fillText("N",0,-.478);
      poly(g,"#ec6954",[-.12,0,0,-.46,.12,0]);
      poly(g,"#ffe2a9",[-.12,0,0,.52,.12,0]);
      dot(g,0,0,.086,"#f4ce79");
      g.fillStyle="#ffefdd35";g.beginPath();g.ellipse(-.21,-.28,.51,.147,-.65,0,tau);g.fill();
      g.restore();
    }
  }

  function paddle(g,scene) {
    const e=scene.eye, a=e.boat, s=scene.paddleSide;
    // 桨长固定。手臂前伸入水、后拉、抬起回桨。按取景宽度调整握位和桨叶摆角，
    // 竖屏也能看到握桨的手与桨尖入水，换侧时从原来一边自然划出视野。
    const phase=(scene.phase-.235)*tau;
    const dip=max(0,sin(phase)), lift=max(0,-sin(phase));
    const sweep=.5-.5*cos(phase);
    const ww=clamp(LP.stage.W/e.f,.65,2.24);
    const bz=.77-.169*sweep;
    const portrait=clamp((1.4-ww)*2.05,0,1);
    const bx=(.381+.009*sweep-(.130+.054*dip)*portrait)*ww*bz;
    const by=.744+.061*dip-.045*lift-(.129+.034*dip)*portrait;
    const y=.105-.254*dip+.37*lift;
    const length=Math.sqrt(2.24**2-(by-y)**2);
    const out=(lift**3*.81+sweep**6*.057)*ww;
    const turn=Math.asin((max(.882,ww*.554)-bx)/length)+sweep**2*.237+lift*lift*.96
      +portrait*dip*(.046+.07*abs(LP.stage.view.yaw));
    const butt=[s*(bx+out),by,bz];
    const tip=[s*(bx+out+length*sin(turn)),y,bz+length*cos(turn)];
    // 以水线求交，露出水面的桨叶和打碎的倒影随入水深度变化。
    const cap=tip[1]<0?butt[1]/(butt[1]-tip[1]):1;
    // 桨叶宽向垂直于木杆。进入水面后，两条边分别按各自的高度截断。
    const spread=.41+.51*portrait;
    const edgeY=sqrt(1-spread**2);
    const edgeZ=(edgeY*(by-y)-spread*length*sin(turn))/(length*max(.25,cos(turn)));
    const point=(u,w=0)=>{
      u=min((by+w*edgeY)/(by-y),u);
      return a(lerp(butt[0],tip[0],u)+w*s*spread,lerp(butt[1],tip[1],u)+w*edgeY,lerp(butt[2],tip[2],u)+w*edgeZ);
    };
    if (cap>=.69) {
      const cut=(u,w)=>point(u,w*.54/sqrt(1+edgeZ*edgeZ));
      const blade=[cut(.44,.021),cut(.58,.091),cut(.684,.14),cut(.928,.15),cut(.987,.124),cut(1,.055),cut(1,-.069),cut(.965,-.138),cut(.748,-.14),cut(.57,-.093),cut(.44,-.019)];
      paint(g,"#633228",blade);
      paint(g,"#d0884a",[cut(.447,.012),cut(.678,.134),cut(.971,.139),cut(.999,.047),cut(.943,.012)]);
      paint(g,"#ac5a37",[cut(.45,-.015),cut(.931,-.021),cut(.94,-.129),cut(.713,-.106)]);
      paint(g,"#f6bf77",blade,1.45);
      paint(g,"#ffca84",[cut(.464,.014),cut(.927,.021),cut(.99,-.032),cut(.556,-.014)]);
      if(cap>.84)paint(g,"#f6d49e",[cut(.812,-.13),cut(.812,.14)],2.5);
    }
    const A=point(0),B=point(.76);
    if(!A||!B)return;
    const dx=B.x-A.x,dy=B.y-A.y,ang=Math.atan2(dy,dx);
    const nx=-sin(ang),ny=cos(ang);
    const stroke=(u,v,w,c,off=0)=>{
      const p=point(u),q=point(v);
      if(!p||!q)return;
      const corner=(p,m)=>({x:p.x+nx*p.k*(m*w+off),y:p.y+ny*p.k*(m*w+off)});
      paint(g,c,[corner(p,-1),corner(p,1),corner(q,1),corner(q,-1)]);
    };
    stroke(-.024,.526,.022,"#34151c");
    stroke(0,.526,.018,"#965332");
    stroke(0,.526,.008,"#cf8146",-.008);
    stroke(0,.526,.0025,"#ffd98e",-.014);
    for(let u=.425;u<.478;u+=.011)stroke(u,u+.009,.0215,u<.46?"#d5b688":"#683121");
    const grip=point(.023);
    if(grip) U.grip(g,grip.x,grip.y,Math.atan2(-dy,-s*dx),clamp(grip.k*.00151,.6,2.25),s,true);
    if(tip[1]<0 && cap<1) {
      const p=point(cap);
      if (p && p.k<e.f*2) {
        g.save();g.translate(p.x,p.y);g.scale(p.k,p.k*.26);
        for(let i=0;i<4;i++){
          const u=mod(scene.phase*3.44+i*.25,1);
          g.strokeStyle=U.rgba("#ffe5ce",.85*(1-u)*dip);g.lineWidth=.006;
          g.beginPath();g.ellipse(0,u*.19,.065+.29*u,.048+.24*u,0,0,tau);g.stroke();
        }
        g.restore();
        // 溅起的水珠沿短抛物线落回桨侧，用划程驱动以配合加速和停桨。
        for(let j=0;j<16;j++){
          const u=mod(scene.phase*6.9+j*.618,1), arc=4*u*(1-u);
          const reach=.052+.133*abs(sin(j*452));
          const color=U.rgba(j%3?"#ffe5ce":"#d1ecff",.9*dip*(1-u*u));
          dot(g,p.x+cos(j*34)*p.k*(.038+u*reach),p.y-arc*p.k*reach*.69,p.k*.0043*arc+.29,color);
        }
      }
    }
  }

  function gulls(g,scene) {
    const e=scene.eye,t=scene.time;
    for(let i=0;i<8;i++) {
      const d=mod(52+t*2.5+i*.78,93);
      const z=16+5*sin(i*44.5)+16*abs(d/93-.44);
      const x=(d-51)*.635-e.x*.33;
      const y=4.2+sin(t*.45+i)*.49+i*.107;
      const wing=.29+.44*sin(i*3.7+t*6.54)*(.55+.43*cos(t*.94+i));
      const p=(u,v,w)=>e.world(x+u+e.x,y+v,z+w);
      for(const dir of [-1,1]){
        const flap=sin(wing)*.5;
        const q=p(.015,flap,.39*dir), tip=p(-.202,flap*1.23-.064,dir*.79);
        paint(g,"#2a2940",[p(.124,.027,0),q,tip,p(-.11,flap*.76-.02,dir*.43),p(-.15,-.018,0)]);
        paint(g,"#ffd8ac",[p(.122,.038,0),q,tip],.59);
      }
      paint(g,"#222539",[p(-.32,.062,0),p(.31,.036,0),p(.22,-.028,0),p(-.1,-.06,0)]);
    }
  }

  function vista(g,scene,S) {
    const {sky,eye:e}=scene,t=scene.time;
    const horizon=e.horizon, w=S.W, h=S.H;
    const xx=e.cx-e.f*Math.tan(e.yaw);
    const k=max(h/sky.R,2*(max(xx,w-xx)+1)/sky.w);
    const bx=xx-sky.w*k*.5, by=horizon-sky.h*k;
    const mx=bx+sky.mx*k,my=by+sky.my*k;
    scene.lightX=mx;
    scene.panorama={x:bx,k};
    g.drawImage(sky.canvas,bx,by,sky.w*k,sky.h*k+1.1);
    g.save();g.globalCompositeOperation="lighter";
    for(const p of scene.stars){
      const x=xx+p.u*h,y=horizon-p.v*h;
      if(x<0||x>w||y<-4)continue;
      const a=p.a*(.57+.43*sin(t*p.sp+p.ph));
      if(a<.12)continue;
      U.glow(g,x,y,2.8+p.a*2,"#e8f6ff",a*.53,.129);
    }
    const age=mod(t+5,19);
    if (age<1.2){
      const x=mx+.42*h-age*h*.52,y=my-.24*h+age*h*.24;
      const trail=g.createLinearGradient(x,y,x+h*.16,y-h*.075);
      trail.addColorStop(0,"#ffedd5");trail.addColorStop(1,"#ffb68f00");
      g.globalAlpha=sin(age*PI/1.2);
      paint(g,trail,[{x,y},{x:x+h*.16,y:y-h*.075}],1.3);
      U.glow(g,x,y,9,"#ffcb9e",.9,.19);
    }
    g.restore();
    gulls(g,scene);
  }

  function shoreObjects(g,scene,S) {
    const {eye:e,world,reflect:mirror}=scene, m=mirror.ctx, W=S.W,H=S.H;
    const shoreY=e.horizon;
    const objects=[];
    for(const item of world.banks){
      const dz=mod(item.z-scene.distance+7,world.length)-7;
      if(dz<-4||dz>125)continue;
      const x=bank(scene.distance+dz)+item.x;
      const p=e.world(x,0,dz);
      if(!p || p.k>e.f*1.1)continue;
      const w=item.w*p.k, h=item.h*p.k;
      if(p.x+w*.58<0||p.x-w*.58>W||p.y-h>H)continue;
      const top=e.world(x,item.h,dz);
      if(!top)continue;
      objects.push({item,p,top,w,h,dist:Math.hypot(x-e.x,dz)});
    }
    objects.sort((a,b)=>b.dist-a.dist);
    m.save();m.setTransform(mirror.scale,0,0,mirror.scale,0,0);
    m.fillStyle="#172b4c";m.fillRect(0,0,W,mirror.H);
    // 天空在湖面下形成镜像。岸边物体绕自己的水线翻转，远近互相遮挡。
    const {x,k}=scene.panorama;
    m.save();m.scale(1,-1);m.drawImage(scene.sky.canvas,x,-scene.sky.h*k,scene.sky.w*k,scene.sky.h*k);m.restore();
    scene.lightPoints=[];
    for (const {item,p,top,w,h,dist} of objects){
      const alpha=clamp((125-dist)/43,0,1)*(.985-.47*soft((dist-13)/87));
      if(alpha<=.01)continue;
      const high=max(0,p.y-top.y);
      if(!high) continue;
      const left=p.x-w*.5;
      m.globalAlpha=alpha;
      m.save();m.translate(p.x,p.y-shoreY);m.scale(1,-1);
      m.drawImage(item.img,-w*.5,-h,w,h+1);
      m.restore();
      if(item.kind==="post"||item.kind==="house") {
        const isHouse=item.kind==="house";
        const pulse=.87+.13*sin(scene.time*6.43+item.z)*cos(scene.time*2);
        scene.lightPoints.push([p.x,p.y,isHouse?.35:.13,p.k,pulse]);
      }
    }
    m.restore();
    // 水面得先于岸上的实物绘制，否则近处的栈桥和灯柱会被地平面截断。
    lakeSurface(g,scene,S);
    for(const {item,p,top,w,dist} of objects) {
      const dx=top.x-p.x, h=p.y-top.y;
      if (h<=0)continue;
      const alpha=clamp((125-dist)/43,0,1)*(.996-.39*soft((dist-16)/89));
      g.globalAlpha=alpha;
      g.save(); g.translate(p.x,p.y);
      if(abs(dx)>.55) g.transform(1,0,-dx/h,1,0,0);
      g.drawImage(item.img,-w*.5,-h,w,h+.3);
      g.restore();
      if(item.kind==="post" || item.kind==="house") {
        const house=item.kind==="house", u=house?.36:.78;
        U.glow(g,p.x+dx*u,p.y-h*u,clamp(w*(house?.49:1.26),9,180),"#ff9938",house?.26:.37,.067);
        if(!house) {
          g.lineWidth=.77;g.strokeStyle="rgba(255,212,167,.62)";
          g.beginPath();g.ellipse(p.x,p.y+.26,w*.42,w*.07,0,0,tau);g.stroke();
        }
      }
    }
    g.globalAlpha=1;
  }

  function lakeSurface(g,scene,S) {
    const {W,H}=S,{eye:e,reflect,lightX}=scene,t=scene.time;
    const start=Math.floor(e.horizon), ground=H-start;
    g.fillStyle=U.vgrad(g,start,H,[[0,"#685980"],[.16,"#484d78"],[.55,"#233d62"],[1,"#0b2643"]]);
    g.fillRect(0,start,W,ground+1);
    g.save();
    const rows=reflect.canvas.height, strip=1/reflect.scale;
    for(let row=0;row<rows;row++){
      const n=row*strip, d=n/ground;
      if(d>1.01)break;
      const t0=t*(1.55+1.5*d), y0=row*1.13;
      const wobble=sin(y0*.34+t0)+.62*sin(y0*.75-t0*1.3)+.56*sin(y0*1.14+t0*.61);
      const x=(.66+d*8.9)*wobble, amt=(.63+3.6*d)*sin(t0+row*.72);
      const y=clamp(row*.99+wobble*(.7+d*5)+amt,0,rows-1.5);
      g.globalAlpha=clamp(.91-d*.78+wobble*.022,.075,.95);
      // 以连续行边界采样，避免半透明条带交叠产生等距栅栏。
      const y0px=Math.round((start+n)*S.dpr)/S.dpr;
      const height=Math.round((start+n+strip)*S.dpr)/S.dpr-y0px;
      g.drawImage(reflect.canvas,0,y,reflect.canvas.width,1.65,x-4,y0px,W+8,height);
    }
    g.globalAlpha=1;
    g.save();g.translate(lightX,start+ground*.25);g.scale(.53,1);
    U.glow(g,0,0,H*.41,"#ff8050",.22);g.restore();
    g.globalCompositeOperation="lighter";
    // 各组波峰固定在世界水面。船前进时，光斑沿视线向两侧及身后滑过。
    const tick=t*.17;
    for(const r of scene.waves) {
      const z=mod(r.z-scene.distance-tick,39);
      const p=e.world(bank(scene.distance+z)+r.x,0,z);
      if(!p||p.y<start||p.y>H+3||p.x< -52||p.x>W+52)continue;
      const l=clamp(p.k*r.w,1,130);
      const a=(.53+.47*sin(t*1.45+r.ph+z*1.91))*(.109+.146*r.f);
      g.globalAlpha=a;
      g.fillStyle="#9cbad5";g.fillRect(p.x-l*.5,p.y,l,clamp(p.k*.009,.52,1.34));
    }
    // 月光反射和暖灯的破碎光柱。
    for(const r of scene.glints){
      const p=mod(r.z+scene.distance*.015,1),d=p*p;
      const ph=t*(1.05+r.speed)+r.ph;
      const a=max(0,.63*sin(ph)+.37*sin(ph*2.71+r.z*12));
      if(a<.12) continue;
      const x=lightX+r.dx*H*(.065+d*.151)+sin(ph)*d*11;
      const y=start+3+d*ground;
      const w=(1+d*4)*r.width;
      g.globalAlpha=a*(.95-.59*d);
      g.fillStyle="#ffc584";
      g.fillRect(x-w*.5,y,w,.5+d*1.1);
      if (r.width>6.1 && a>.62) U.glow(g,x,y,3+d*5,"#ffd9a0",.5,.13);
    }
    for(const [x,y,width,k,pulse] of scene.lightPoints) {
      if(y>H||k>540)continue;
      for(let j=0;j<18;j++){
        const u=j/18, fy=y+k*(.06+u*u*.79);
        const len=k*width*(.34+.28*sin(j*41.25+t*1.9));
        g.globalAlpha=pulse*(1-u*.8)*.82;
        g.fillStyle="#ff7725";g.fillRect(x-len*.5+sin(j*1.671+t*1.74)*(.09*k*u+2),fy,len,clamp(k*.012,.6,2.25));
      }
    }
    g.restore();
  }

  function wakes(g,scene) {
    const {eye:e,speed}=scene;
    const q=e.boat;
    g.save();g.lineCap="round";
    g.globalAlpha=clamp(speed*.32,0,1);
    for(const side of [-1,1]){
      for(let j=0;j<6;j++) {
        const pts=[];
        for(let i=0;i<24;i++){
          const u=i/23, z=3.13-u*1.7;
          const x=widthAt(z)+.103+u*(.46+j*.174)+.021*sin(5*i+scene.time*4+j);
          pts.push(q(side*x,-e.heave+.018*sin(i*2.6+scene.time*7),z));
        }
        paint(g,U.rgba("#e4f4ff",.47/(1+j*.94)),pts,1+(j%2)*.8);
      }
      for(let i=0;i<80;i++) {
        const u=mod(scene.distance*.42+sin(i*84)*18.25,1), z=3.08-u*1.54;
        const x=widthAt(z)+.12+u*(.25+.32*(1+sin(i*1431)));
        const p=q(side*x,.014+.03*sin(u*6.2+i*3.9)+.009*speed*sin(u*PI),z);
        if (p) dot(g,p.x,p.y,(.55+u*1.84),i%3?"#caddf2b9":"#ffdec0e0");
      }
    }
    g.restore();
    for(const r of scene.rings) {
      const z=r.z-scene.distance;
      const p=e.world(r.x,0,z);
      if(!p||p.k>e.f*1.75)continue;
      for(let j=0;j<3;j++){
        const u=(scene.time-r.created-j*.13)/1.85;
        if(u<0||u>1)continue;
        const radius=p.k*(.045+.84*Math.sqrt(u));
        g.lineWidth=1.55-u;g.strokeStyle=U.rgba("#ffedc3",.85*(1-u)**2);
        g.beginPath();g.ellipse(p.x,p.y,radius,radius*clamp(p.k/e.f,.04,.53),0,0,tau);g.stroke();
      }
    }
  }

  const scene=LP.scene({
    id:"moon",name:"月映雪峰",tagline:"顺着月光划过松林之间的水道",
    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 19 10 6l5 8 3-5 5 10H2Z M7 11l3 1 2-2M13 19l3-6"/><circle cx="17" cy="5" r="2.5"/></svg>',
    art:{src:"img/scenes/moon.webp",focus:.6,hint:"点左、右水面换边划桨，按空格交替划行。"},
    actionLabel:"划桨",
    init(S,resized) {
      const {W,H}=S;
      if(!resized){
        this.distance=this.strokeCount=this.kick=this.time=0;
        this.paddleSide=1;
        this.phase=.166;this.strokeActive=false;this.rings=[];
        this.heading=0;this.speed=0;
        this.aim=S.zen||S.dispatch?.5:.55;
        const r=rng(49);
        this.stars=Array.from({length:440},()=>({u:r()*3.6-1.8,v:.265+r()*.47,ph:r()*tau,sp:.35+r()*.65,a:r()*.85}));
        this.waves=Array.from({length:1120},()=>({x:(r()-.5)*28,z:r()*39,w:.025+r()*.349,ph:r()*tau,f:r()}));
        this.glints=Array.from({length:534},()=>({dx:r()+r()+r()-1.5,z:r(),ph:r()*tau,width:1+r()*6,speed:r()*2.6}));
        this.world=surroundings();
        clearTimeout(this.cacheTimer);
        if (!this.loading && location.protocol!=="file:") {
          this.loading=import("../../vendor/three.module.min.js").then(three=>{
            this.lens=projection(three);
            if(S.scene===this)S.dirty=true;
          }).catch(()=>{this.loading=null;});
        }
      }
      const ar=clamp(W/H,.58,3.75);
      if(!this.sky || abs(ar-this.aspect)>.05) {
        this.aspect=ar;
        this.sky=makeSky(ar);
      }
      const scale=min(.83,1080/W),height=H*.84;
      const [canvas,ctx]=U.layer(W,height,scale);
      this.reflect={canvas,ctx,scale,H:height};
    },
    dispose(){
      this.rings=[];
      this.reflect=this.world=null;
      // 快速来回切景只保留最近一次的同宽高比雪山。闲置后释放这块约 10 MiB 的缓冲。
      this.cacheTimer=setTimeout(()=>{ if (LP.stage.scene!==this) this.sky=null; },90000);
    },
    interact(x,y,S,command) {
      this.strokeCount++;
      this.wasParked=S.view.parked;
      this.kick=min(4.7,this.kick+3.07);
      this.paddleSide=command?-this.paddleSide:(x>=S.W*.5?1:-1);
      this.phase=.138;this.strokeActive=true;
      const e=this.eye;
      if(!e)return;
      const target=command?e.cx+this.paddleSide*S.W*.28:x;
      const dy=clamp((command?S.H*.66:y)-e.horizon,.051*S.H,.405*S.H);
      const u=(target-e.cx)/e.f, v=(e.cy-(dy+e.horizon))/e.f;
      const d=e.height/Math.max(.027,-(v*cos(e.pitch)+sin(e.pitch)));
      const z=(cos(e.pitch)-v*sin(e.pitch))*d;
      this.rings.push({x:e.x+u*d*cos(e.yaw)+z*sin(e.yaw),z:this.distance+z*cos(e.yaw)-u*d*sin(e.yaw),created:this.time});
      if(this.rings.length>16)this.rings.shift();
    },
    spawn(idea,S) {
      const c={idea,x:S.W*.74,y:S.H*.42,r:38,alive:true,age:0};
      this.carriers.push(c);return c;
    },
    update(dt,t,S,raw){
      const {W,H,view:v}=S;
      this.time+=dt;
      if(v.parked && !this.wasParked) this.kick=0;
      this.wasParked=v.parked;
      const glide=this.speed=2.66*v.speed+this.kick;
      this.kick*=Math.exp(-dt*1.65);
      const progress=glide*dt;
      this.distance+=progress;
      // 一次手动动作跑完入水到回桨，避免连续点击或加速时一帧闪过。
      if(this.strokeActive){
        this.phase+=dt*(.61+.073*max(0,v.speed-1));
        if(this.phase>.844)this.strokeActive=false;
      } else this.phase+=progress/6.4;
      if(this.phase>=1){this.phase-=1;this.paddleSide*=-1;}
      this.rings=this.rings.filter(r=>this.time-r.created<2.2);
      const bob=.018*sin(this.time*1.79)+.007*sin(this.time*3.8);
      const drive=clamp(glide/3,0,1);
      const heave=bob+.013*sin(tau*this.phase)*drive;
      const heading=Math.atan2(bank(this.distance+6)-bank(this.distance),6)*.74+v.steer*.143;
      const pitch=v.pitch*.196+bob*.146-.011*this.kick;
      const yaw=heading+v.yaw*clamp(.53*W/H,.385,.514);
      const f=clamp(W*.84,H*.51,H*.99);
      const wide=W/H>1.25;
      this.aim=lerp(this.aim,S.zen||S.dispatch||!wide?.5:.553,S.reduceMotion?1:1-Math.exp(-8*raw));
      const eye=this.eye={
        x:bank(this.distance)+v.side*2.61,height:1.047+heave,heave,heading,pitch,yaw,f,cx:W*this.aim,cy:H*.457+(.99*H-f)*.109,
        bank:sin(this.time*.931)*.014-.04*v.steer+.023*sin(this.phase*tau)*drive*this.paddleSide,
        nose:-.006*cos(this.time*1.48)+.0066*sin(tau*this.phase)*drive
      };
      eye.horizon=eye.cy+Math.tan(pitch)*f;
      (this.lens||localLens)(eye,W,H);
      for(const c of this.carriers){
        c.age+=raw;
        const u=clamp(c.age/3.14,0,1);
        c.x=clamp(S.safe.r*(.82-.17*U.easeOut(u))+.035*W*sin(u*PI*2),S.safe.l+38,S.safe.r-38);
        c.y=lerp(eye.horizon+.029*H,eye.horizon+H*.197,u*u)+sin(u*PI*9)*u*2;
        c.radius=(.013+.025*u*u)*min(W,H);c.r=max(28,c.radius*1.33);
        if(u>=1){c.alive=false;S.reveal(c);}
      }
      this.carriers=this.carriers.filter(c=>c.alive);
    },
    draw(g,S){
      g.save();
      vista(g,this,S);
      shoreObjects(g,this,S);
      wakes(g,this);
      for (const c of this.carriers) {
        const r=c.radius,x=c.x,y=c.y,col=c.color||"#ffc776";
        U.glow(g,x,y,r*3.3,col,.69,.13);
        g.save();g.translate(x,y);g.rotate(sin(this.time*2.8)*.11);
        poly(g,"#f9e0ae",[-r,-r*.1,-r*.56,r*.42,r*.61,r*.42,r,-r*.1]);
        poly(g,"#fff3dc",[-r,-r*.1,r*.69,r*.42,-r*.56,r*.42]);
        g.fillStyle=col;g.fillRect(-r*.46,-r,r*.92,r*.85);
        g.strokeStyle="#fff2bd";g.lineWidth=1.7;g.strokeRect(-r*.46,-r,r*.92,r*.85);
        dot(g,0,-.55*r,.21*r,"#fff7d6");
        g.restore();
      }
      hull(g,this.eye,this);
      paddle(g,this);
      g.restore();
    }
  });
})();
