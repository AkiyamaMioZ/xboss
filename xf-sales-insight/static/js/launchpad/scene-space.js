/* 星际驾驶舱 · 光环转移轨道。
 * 以原画尺寸为舷窗坐标系。巡航艇和碎冰由分面网格投影到同一个透视相机，
 * 仪表和日冕以舷窗为基准，接收器命中区域则始终使用舞台的 CSS 像素。 */
(() => {
  "use strict";
  const { stage: S, u: U } = LP;
  const W = 1672, H = 941, PI = Math.PI, TAU = PI * 2;
  const { sin, cos, abs, min, max, exp, hypot } = Math;
  const iceBlue = "#7cdfff", sunlight = "#ffad61";
  const probes = [], stars = [], ice = [], flecks = [];
  let glass, craft, orbit, cabinPulse = 0, localTime = 0;

  // 将绘制范围限制在玻璃以内，飞掠物经过舷窗边缘时会被前景遮住。
  function prepare() {
    const rand = U.rng(4156);
    glass = new Path2D("M0 0 H1550 Q1690 94 1592 476 L1510 692 Q1490 752 1458 761 " +
      "L1355 753 L1327 749 L1012 747 L977 776 L920 777 L844 802 L80 847 Q35 844 0 804 Z");
    // 星星只位于行星、近月和座舱后方的可见天区。
    for (let i = 0; i < 380; i++) {
      const x = 1600 * rand(), y = 838 * rand();
      if (hypot(x - 1129, y - 426) < 328 || y > 772 - .38 * (x - 730) ||
          abs(y - ringY(x)) < 60) continue;
      stars.push({ x, y, size: .4 + rand() ** 6 * 1.25, phase: rand() * TAU, rate: .5 + rand() });
    }
    for (let i = 0; i < 96; i++) {
      flecks.push({ phase: rand(), offset: 45 * rand() - 18, size: .55 + rand(), speed: 8 + rand() * 18 });
    }
    for (let i = 0; i < 10; i++) {
      ice.push({ mesh: fragment(rand), phase: i / 10, span: .7 + rand() ** 3 * 4.1, rate: .07 + .3 * rand(),
        offset: 46 + 96 * rand() });
    }
    craft = surveyor();
  }

  // 小型凸体网格。预先求出每面的外法线，运行时仅需旋转、剔背、深度排序和光照。
  function meshBuilder() {
    const vertices = [], faces = [];
    function shell(points, surfaces, color) {
      const base = vertices.length;
      vertices.push(...points);
      const center = [0, 1, 2].map(k => points.reduce((sum, p) => sum + p[k], 0) / points.length);
      for (const face of surfaces) {
        const [a,b,c] = face.map(i => points[i]);
        const e = b.map((x,i) => x - a[i]), f = c.map((x,i) => x - a[i]);
        const n = [e[1]*f[2]-e[2]*f[1], e[2]*f[0]-e[0]*f[2], e[0]*f[1]-e[1]*f[0]];
        const dir = n.reduce((sum,x,i) => sum + x*(a[i]-center[i]), 0) < 0 ? -1 : 1;
        const norm = hypot(...n);
        if (norm > .0001) faces.push({ index: face.map(i => i + base), normal: n.map(x => dir*x/norm), color });
      }
    }
    // 每相邻两截构成一段独立壳体，接缝处保留细发丝线。
    function loft(a, b, color) {
      const n = a.length, faces = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        faces.push([i,j,n+j,n+i]);
      }
      faces.push(a.map((_,i) => i), b.map((_,i) => i+n));
      shell([...a,...b], faces, color);
    }
    return { shell, loft, vertices, faces };
  }

  function fragment(rand) {
    const mesh = meshBuilder(), points = [[0,-.85,0], [.22,.9,.12]], faces = [];
    for (let i = 0; i < 6; i++) {
      const a = i * PI/3, len = .58 + .72 * rand();
      points.push([len*cos(a), rand()*.42 - .21, len*sin(a)]);
      faces.push([0,2+i,2+(i+1)%6], [1,2+i,2+(i+1)%6]);
    }
    mesh.shell(points, faces, [138,155,172]);
    return mesh;
  }

  function surveyor() {
    // 船首朝 +X，翼展沿 Z。截面为 [纵向位置, 半宽, 半高, 高度偏移]。
    const mesh = meshBuilder();
    const porcelain = [174,193,211], warm = [204,136,72], alloy = [118,142,161],
      graphite = [42,54,71], canopy = [30,90,119], rim = [155,169,186];
    const section = ([x,w,h,y=0],z) => [
      [x,y-h,z-.55*w],[x,y-h,z+.55*w],[x,y-.46*h,z+w],[x,y+.46*h,z+w],
      [x,y+h,z+.55*w],[x,y+h,z-.55*w],[x,y+.46*h,z-w],[x,y-.46*h,z-w]
    ];
    function hull(z, slices, palette) {
      for (let i=1;i<slices.length;i++) {
        mesh.loft(section(slices[i-1],z), section(slices[i],z), palette[i-1]);
      }
    }
    hull(0, [[-19,2,2],[-17,2.7,2.6],[-14,2.6,2.5],[-13,3.6,2.9],[-8,4.2,3.1],
      [-6,4.2,3.1],[-1,4.15,3],[-.3,4.1,3],[8,3.9,2.7],[15,3.1,2.4],[23,1.9,1.3],[26,.7,.48]],
      [graphite,alloy,graphite,porcelain,warm,alloy,graphite,porcelain,rim,porcelain,graphite]);
    hull(0, [[3,2.6,.45,-2.65],[7,2.5,1.4,-3.1],[11,2.2,1.36,-3],[14,1.6,.95,-2.8],[17,1.3,.34,-2]],
      [graphite,canopy,graphite,canopy]);
    // 中脊两侧相互错开的散热隔栅，与舱盖共享光向。
    for (let i=0; i<4; i++) {
      const x=-12+i*2.05;
      mesh.loft(section([x,1.5,.17,-3.08],0),section([x+1.35,1.5,.24,-3.08],0),graphite);
    }
    for (const side of [1,-1]) {
      const wing = (z,x0,x1,y,h) => [[x0,y-h,z*side],[x1,y-h*.65,z*side],[x1,y+h*.65,z*side],[x0,y+h,z*side]];
      mesh.loft(wing(2,-13,13,0,1.5), wing(8,-16,5,-.3,1), alloy);
      mesh.loft(wing(7,-16,4,-.3,1), wing(16,-17,-8,-1,.5), porcelain);
      mesh.loft(wing(16,-17,-8,-1,.5), wing(18,-18,-11,-1.3,.44), warm);
      mesh.loft(wing(18,-18,-11,-1.3,.44), wing(21,-20,-15,-1.8,.34), graphite);
      // 上翘的垂直安定面与外侧推进舱
      mesh.loft(wing(9,-16,-6,-1.3,.7), wing(12,-20,-16,-7.3,.44), rim);
      mesh.loft(wing(12,-20,-16,-7.3,.44), wing(12.6,-20.5,-17,-8,.38), warm);
      hull(8.1 * side, [[-21.7,1.85,1.8],[-20.5,2.4,2.22],[-18.4,2.3,2.2],[-17,2.9,2.6],
        [-12,3.1,2.7],[-10,3.05,2.6],[-2,2.55,2.1],[4,1.52,1.2],[5,.96,.72]],
        [alloy,graphite,rim,porcelain,warm,porcelain,alloy,graphite]);
    }
    return mesh;
  }

  // 观察坐标系中 +Z 远离相机、+Y 朝下。复合旋转一次后由网格和发动机光源共用。
  function camera(x, y, depth, focal, yaw, bank, pitch) {
    const cy=cos(yaw), sy=sin(yaw), cb=cos(bank), sb=sin(bank), cp=cos(pitch), sp=sin(pitch);
    function rotate([u,v,w]) {
      const a = v*cb - w*sb, b = w*cb + v*sb;
      const c = u*cy - b*sy;
      return [c*cp - a*sp, a*cp + c*sp, b*cy + u*sy];
    }
    function project(point) {
      const [u,v,w] = rotate(point), z = depth + w;
      return [x + u*focal/z, y + v*focal/z, z];
    }
    return { project, rotate, scale: focal/depth };
  }

  function drawMesh(g, mesh, cam, small = false) {
    const points = mesh.vertices.map(cam.project), visible = [];
    for (const face of mesh.faces) {
      const [nx,ny,nz] = cam.rotate(face.normal);
      if (nz > .04) continue;
      let z = 0;
      for (const i of face.index) z += points[i][2];
      // 朝向日出的暖光与近月反射的冷色填充光分开计算。
      const sun = max(0,nx*.63 - ny*.755 - nz*.18), fill = max(0,-nx*.8 - ny*.25 - nz*.46);
      const glint = max(0,nx*.38 - ny*.46 - nz*.8)**19;
      const [red,green,blue] = face.color;
      const color = `rgb(${red*(.12 + sun*1.12 + fill*.2) + glint*88},
                          ${green*(.17 + sun*.95 + fill*.26) + glint*76},
                          ${blue*(.23 + sun*.74 + fill*.36) + glint*67})`;
      visible.push({ z: z / face.index.length, index: face.index, color });
    }
    visible.sort((a,b) => b.z - a.z);
    g.lineJoin = "round";
    g.lineWidth = small ? .25 : .42;
    for (const { index, color } of visible) {
      g.beginPath();
      for (const i of index) g.lineTo(points[i][0], points[i][1]);
      g.closePath();
      g.fillStyle = color;
      g.strokeStyle = small ? color : "#08172973";
      g.fill(); g.stroke();
    }
  }

  function segment(g,x,y,xx,yy,color,width) {
    g.strokeStyle = color; g.lineWidth = width;
    g.beginPath(); g.moveTo(x,y); g.lineTo(xx,yy); g.stroke();
  }

  function engines(g,cam,t) {
    g.save();
    g.globalCompositeOperation="lighter";
    for (const side of [-1,0,1]) {
      const z = side*8.1, x = side ? -21.75 : -19;
      const [px,py] = cam.project([x,0,z]);
      const [tx,ty] = cam.project([x - 10 - sin(t*8+side)*.6,0,z]);
      const r = cam.scale * (side ? 1.65 : 1.35);
      const plasma = g.createLinearGradient(px,py,tx,ty);
      plasma.addColorStop(0,"#caffff"); plasma.addColorStop(.2,"#61cfffcd"); plasma.addColorStop(1,"#3a7cfd00");
      segment(g,px,py,tx,ty,plasma,r*1.28);
      U.glow(g,px,py,r*4.3,"#2f9dff",.8,.13);
      U.glow(g,px,py,r*1.8,iceBlue,.84,.23);
    }
    g.restore();
  }

  // 前半轨可见喷口，后半轨由船身遮挡。近地点更快、更大，远地点收成一道巡航灯。
  function flight(g,t) {
    const a = t * TAU/84 + .24;
    const depth = 660 - 214*cos(a);
    const u = 214*sin(a)*855/depth, v = 42*cos(a)*855/depth;
    const x = 999 + u*.974 + v*.225, y = 512 + v*.974 - u*.225;
    const yaw = a + .21, bank = .50 + .15*sin(a*2.7), pitch = -.23 - .052*sin(2*a);
    const cam = camera(x,y,depth,1040,yaw,bank,pitch);
    if (sin(yaw) <= 0) engines(g,cam,t);
    drawMesh(g,craft,cam);
    if (sin(yaw) > 0) engines(g,cam,t);
    g.save(); g.globalCompositeOperation = "lighter";
    for (const side of [-1,1]) {
      const [lx,ly] = cam.project([-18,-1.8,side*21]);
      U.glow(g,lx,ly,cam.scale*4.2,side > 0 ? iceBlue : sunlight,.23 + .7*max(0,cos(t*3.9))**14,.14);
    }
    g.restore();
    orbit = { x,y,a };
  }

  function ringY(x) { const d = x - 1100; return 402 - d*.314 - d*d*.000058; }
  function sky(g,t) {
    g.save(); g.globalCompositeOperation = "lighter";
    for (const star of stars) {
      const strength = .56 + .38*cos(t*star.rate + star.phase);
      g.globalAlpha = strength;
      g.fillStyle = "#d0e9ff";
      g.fillRect(star.x,star.y,star.size,star.size);
      if (star.size > 1.35) U.glow(g,star.x,star.y,star.size*5,iceBlue,.68);
    }
    g.globalAlpha = 1;
    // 星环内沿背光的冰晶，分速运动。
    for (const f of flecks) {
      const x = 255 + ((f.phase*1360 + f.speed*t) % 1360);
      const y = ringY(x) + f.offset;
      const strength = max(0,.4 + .6*sin(f.phase*390 + t*f.speed*.19))**3;
      U.glow(g,x,y,f.size*3.6,"#ffd5a7",strength*.74,.16);
    }
    // 恒星从外沿透出。水平衍射芒和近月地平线由同一太阳照亮。
    const shine = .64 + .1*cos(t*1.1) + .12*sin(t*.52);
    U.glow(g,1337,166,83,sunlight,shine*.42);
    U.glow(g,1337,166,24,"#ffe6bc",shine,.23);
    g.translate(1337,166); g.scale(1,.022);
    U.glow(g,0,0,238,"#ffd5a1",shine*.56);
    g.restore();
    g.save(); g.globalCompositeOperation = "lighter";
    g.translate(1217,586); g.rotate(-.267); g.scale(1,.085);
    U.glow(g,0,0,113,sunlight,.18 + .16*shine);
    g.restore();
  }

  function fragments(g,t) {
    for (const chunk of ice) {
      const a = (chunk.phase + t*(.009 + chunk.span*.004)) % 1;
      const x = 445 + 1225*a, y = ringY(x) + chunk.offset;
      const scale = chunk.span * (.54 + a*.64);
      const cam = camera(x,y,72,scale*72,t*chunk.rate,chunk.phase*8,t*chunk.rate*.6);
      g.globalAlpha = min(.9,a*6);
      drawMesh(g,chunk.mesh,cam,true);
    }
    g.globalAlpha = 1;
  }

  function arc(g,x,y,r,from,to,color,width) {
    g.strokeStyle = color; g.lineWidth = width;
    g.beginPath(); g.arc(x,y,r,from,to); g.stroke();
  }

  // 两只仪表在原画里都呈椭圆，分别处理驾驶台的俯视缩短与左右透视。
  function instruments(g,t) {
    g.save(); g.globalCompositeOperation = "lighter";
    const scanner = t*1.14;
    g.save(); g.translate(1271,858); g.scale(1,.74);
    g.strokeStyle = "#71deff38"; g.lineWidth = .75;
    g.beginPath();
    for (let i=0;i<48;i++) {
      const a=TAU*i/48, r=i%4 ? 38 : 35;
      g.moveTo(r*cos(a),r*sin(a)); g.lineTo(41*cos(a),41*sin(a));
    }
    g.stroke();
    arc(g,0,0,30,0,TAU,"#61d5f527",.7);
    arc(g,0,0,17,0,TAU,"#61d5f533",.8);
    // 舷外巡航艇与雷达光斑共用轨道相位。扫过光斑后按余辉衰减。
    const angle = orbit.a - PI/2, r = 28;
    const decay = ((scanner - angle) % TAU + TAU) % TAU;
    U.glow(g,cos(angle)*r,sin(angle)*r,7,iceBlue,.36 + .64*exp(-decay),.2);
    if (g.createConicGradient) {
      const fade = g.createConicGradient(scanner - 1.1,0,0);
      fade.addColorStop(0,"#74dfff00");
      fade.addColorStop(1.1/TAU,"#60e5ff62");
      g.fillStyle = fade;
      g.beginPath(); g.moveTo(0,0); g.arc(0,0,39,scanner - 1.1,scanner); g.closePath(); g.fill();
    }
    segment(g,0,0,39*cos(scanner),39*sin(scanner),"#87f3ffb5",1.1);
    U.glow(g,0,0,52,iceBlue,.09 + cabinPulse*.28);
    g.restore();

    g.save(); g.translate(1121,877); g.scale(1,.69);
    const needle = -.45*PI + .67*sin(orbit.a) - cabinPulse*.52;
    arc(g,0,0,24,-PI+.2,needle,"#51cef1a3",1.5);
    segment(g,0,0,23*cos(needle),23*sin(needle),"#a5f2ffb8",1.2);
    U.glow(g,0,0,4,iceBlue,.82,.13);
    g.restore();
    // 面板、舷框与导航弧带共用一条状态流，放出探测器时短暂点亮。
    for (const [x,y,dx,dy,n] of [[962,816,12.8,-.22,6],[1425,813,14,1,2],
        [1531,825,15.7,1.9,3],[533,865,15,-.9,4],[766,905,9.4,-.62,9]]) {
      for (let i=0; i<n; i++) {
        const phase = (.5+.5*cos(i*.83-t*2.7+x))**3;
        const level = .11 + .60*phase + cabinPulse*.44;
        U.glow(g,x+i*dx,y+i*dy,5 + 11*level,sunlight,level,.09);
      }
    }
    for (const [x,y,a] of [[1644,101,-.29],[1651,385,.24],[1595,603,.37]]) {
      g.save(); g.translate(x,y); g.rotate(a); g.scale(.23,1);
      U.glow(g,0,0,42,sunlight,.22 + .12*cos(.95*t+x) + cabinPulse*.56,.15);
      g.restore();
    }
    g.restore();
  }

  // 轻触舷窗，探测器从此刻的巡航艇位置出发。复用当前帧坐标，避免滚动/缩放误差。
  function survey(e) {
    if (!orbit || e.button !== 0 || S.scene !== scene) return;
    if (scene.carriers.some(c => c.alive && hypot(c.x-e.clientX,c.y-e.clientY) < c.r)) return;
    const frame=S.frame, scale=frame.w/W;
    const x=(e.clientX-frame.x)/scale, y=(e.clientY-frame.y)/scale;
    if (x < 0 || x > W || y < 0 || y > H) return;
    if (!S.reduceMotion) cabinPulse = 1;
    if (!S.g.isPointInPath(glass, x*S.dpr, y*S.dpr)) return;
    const dx=x-orbit.x, dy=y-orbit.y;
    const reach = max(26, hypot(dx,dy));
    const offset = min(138,reach*.32);
    probes.push({age:0, x,y, x0:orbit.x, y0:orbit.y, midX:(x+orbit.x)/2 + dy/reach*offset,
      midY:(y+orbit.y)/2 - dx/reach*offset, duration:.38 + min(1.5,reach/670)});
    if (probes.length > 4) probes.shift();
  }
  function beacon(g,x,y,r,angle,color) {
    for (let j=0;j<4;j++) {
      const a=angle + j*PI/2;
      arc(g,x,y,r,a-.32,a+.32,color,1.45);
    }
  }
  function surveyDraw(g,p,still,scale) {
    const u = still ? 1 : min(1,p.age/p.duration);
    const a = still ? 0 : max(0,p.age-p.duration);
    const strength = 1 - U.smooth(min(1,a/1.55));
    const size = 1 / scale;
    g.save();
    g.globalAlpha = strength;
    const color = "#abf7ff";
    // 暗色的衬边使星环高光上的定位点清晰可见。
    const r = (15+10*(1-u))*size;
    beacon(g,p.x,p.y,r+size,a*.8,"#102f4c99");
    beacon(g,p.x,p.y,r,a*.8,color);
    U.glow(g,p.x,p.y,4*size,"#ffffff",1,.3);
    if (!still) {
      g.globalCompositeOperation="lighter";
      for (let j=13; j>=0; j--) {
        const t = u - j*.013;
        if (t < 0 || a > .12) continue;
        const x = p.x0*(1-t)**2 + p.midX*2*t*(1-t) + p.x*t*t;
        const y = p.y0*(1-t)**2 + p.midY*2*t*(1-t) + p.y*t*t;
        U.glow(g,x,y,(j===0 ? 14 : 4)*size,iceBlue,1-j/14,.18);
        if (!j) U.glow(g,x,y,28*size,iceBlue,.24);
      }
      for (const offset of [0,.29]) {
        if (a < offset) continue;
        const radius=(10+76*Math.sqrt(a-offset))*size;
        arc(g,p.x,p.y,radius,0,TAU,"#99f5ff82",1.1*size);
        arc(g,p.x,p.y,radius+4*size,-.5+a,.68+a,"#b5fcffad",1.5*size);
      }
    }
    g.restore();
  }

  // 点子以中继信标的形式出现，悬停一会儿再自动揭晓。端点在屏幕安全区内，
  // 手机避开左上问候语，桌面避开右侧点子列表；展开和缩放时重新计算锚点。
  function advance(c,s,raw) {
    c.age += raw;
    const portrait = s.W <= 760 && s.W < s.H;
    const xMax = max(s.W*.46, s.safe.r-63);
    const x = min(xMax,s.W*(portrait ? .79 : .58));
    const y = s.H*(portrait ? .254 : .308);
    const k = U.easeOut(min(1,c.age/2.7));
    c.x = x + (1-k)*min(170, s.W*.16);
    c.y = y - sin(k*PI)*30 + (1-k)*min(74,s.H*.1);
    c.r = 38;
    if (c.age >= 4.4 || s.reduceMotion || document.body.classList.contains("zen")) s.reveal(c);
    if (c.revealed) c.alive = false;
  }

  function relay(g,c) {
    const r = min(1, c.age/.42), color = c.color || iceBlue;
    if (r <= .001) return;
    g.save();
    g.translate(c.x,c.y); g.scale(r,r);
    U.glow(g,0,0,59,"#021324",.96);
    U.glow(g,0,0,47,color,.49);
    // 两片展开的光伏板、镀金发射器及锁定光环。
    g.save(); g.rotate(-.44 + .12*sin(c.age*1.2));
    segment(g,-22,0,22,0,"#ced4d9",2.2);
    for (const side of [-1,1]) {
      g.save(); g.scale(side,1);
      g.fillStyle="#113452"; g.strokeStyle="#d1edf7"; g.lineWidth=.84;
      g.fillRect(9,-5,14,10); g.strokeRect(9,-5,14,10);
      for (let j=1; j<=3; j++) segment(g,9+j*3.5,-5,9+j*3.5,5,"#67a4d4",.7);
      segment(g,9,0,23,0,"#83c1eb",.7);
      g.restore();
    }
    g.fillStyle="#b98237"; g.strokeStyle="#ffe7b8"; g.lineWidth=1.2;
    g.fillRect(-6,-8,12,16); g.strokeRect(-6,-8,12,16);
    g.restore();
    beacon(g,0,0,30+1.2*sin(4*c.age),c.age*.7,"#eeffffd9");
    arc(g,0,0,34,-PI/2,-PI/2+TAU*min(1,c.age/4.4),color,1.6);
    g.globalCompositeOperation="lighter";
    U.glow(g,0,0,13,color,.72+.2*cos(c.age*4.2),.24);
    g.restore();
  }

  const scene = LP.scene({
    id:"space", name:"星际驾驶舱", tagline:"跟随巡航艇，飞越冰晶星环",
    art:{src:"img/scenes/space.webp", focus:.675, ratio:W/H, mobileX:.666, mobileH:.565, zenX:.445,
      cropY:.40, hint:"轻点星空，派出探测器"},
    icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="12" cy="12" r="7.4"/><path d="M5 11C-1 16-1 20 8 17.5S29 4 18 7"/></svg>',
    init(s,resize) {
      if (!resize) {
        localTime = cabinPulse = 0;
        prepare();
        s.cv.addEventListener("click",survey);
      }
      probes.length = 0;
    },
    dispose(s) {
      s.cv.removeEventListener("click",survey);
      probes.length = stars.length = flecks.length = ice.length = 0;
      glass = craft = orbit = null;
    },
    spawn(idea,s) {
      const carrier = {idea,age:0,x:s.W*.73,y:s.H*.56,r:38,alive:true};
      this.carriers.push(carrier);
      return carrier;
    },
    update(dt,t,s,raw) {
      if (!s.reduceMotion) localTime += dt;
      cabinPulse = max(0,cabinPulse - raw*1.25);
      for (let i=probes.length-1;i>=0;i--) {
        const p=probes[i]; p.age += raw;
        if (p.age > (s.reduceMotion ? 1 : p.duration+1.55)) probes.splice(i,1);
      }
      for (let i=this.carriers.length-1; i>=0; i--) {
        const c=this.carriers[i];
        advance(c,s,raw);
        if (!c.alive) this.carriers.splice(i,1);
      }
    },
    draw(g,s) {
      const f=s.frame;
      g.clearRect(0,0,s.W,s.H);
      g.save(); g.translate(f.x,f.y); g.scale(f.w/W,f.h/H);
      g.save(); g.clip(glass);
      sky(g,localTime);
      fragments(g,localTime);
      flight(g,localTime);
      for (const p of probes) surveyDraw(g,p,s.reduceMotion,f.w/W);
      g.restore();
      instruments(g,localTime);
      g.restore();
      for (const c of this.carriers) relay(g,c);
    }
  });
})();
