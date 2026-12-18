/* 水面的第二光源。只渲染波峰、光斑和水波，原画保持原样。
 * 参数是原画坐标，每组灯光给出投影起点、深度、横向扩散和衰减。
 */
(() => {
  const {u: U} = LP;
  LP.water = function (seed, outline, lights) {
    const rand = U.rng(seed);
    const ripples = [], drops = [];
    let path;
    const fields = lights.map(([x, y, depth, width, color, count, intensity]) => ({
      color,
      points: Array.from({length: count}, () => {
        const z = rand() ** 1.55, dx = (rand() + rand() + rand() - 1.5);
        return {
          x: x + dx * (.45 + z) * width,
          y: y + z * depth,
          r: 1.6 + (3 + z * 13) * rand(),
          a: intensity * (1 - Math.abs(dx) * .56) * (1 - z * .63),
          depth: z, phase: rand() * 6.28, speed: .8 + rand() * 2.1
        };
      })
    }));
    function ring(x, y, size, color = "#ddf5ff", splash = false) {
      for (let i = 0; i < (splash ? 3 : 2); i++)
        ripples.push({x, y, size, color, t:-i * .22});
      if (splash) for (let i = 0; i < 16; i++) {
        const angle = rand() * Math.PI;
        drops.push({x, y, vx:Math.cos(angle) * (40 + rand() * 125),
          vy: -Math.sin(angle) * (60 + rand() * 170), r:rand() * 2.2 + .7, t:0});
      }
      if (ripples.length > 30) ripples.splice(0, ripples.length - 30);
      if (drops.length > 72) drops.splice(0, drops.length - 72);
    }
    return {
      ring,
      clear() { ripples.length = drops.length = 0; },
      update(dt) {
        for (let i = ripples.length - 1; i >= 0; i--) {
          if ((ripples[i].t += dt) > 2.35) ripples.splice(i, 1);
        }
        for (let i = drops.length - 1; i >= 0; i--) {
          const d = drops[i];
          d.t += dt;
          if (d.vy + 305 * d.t > 0) drops.splice(i, 1);
        }
      },
      draw(g,t) {
        path ||= new Path2D(outline);
        g.save();
        g.globalCompositeOperation = "lighter";
        g.save();
        g.clip(path);
        for (const {color, points} of fields) {
          g.fillStyle = color;
          for (const p of points) {
            const phase = p.phase + t * p.speed;
            const pulse = Math.max(0, Math.cos(phase));
            const alpha = p.a * pulse ** 4;
            if (alpha < .032) continue;
            const x = p.x + Math.cos(phase * .33) * (2 + p.depth * 11);
            const y = p.y + Math.sin(phase * .61) * (1 + p.depth * 2);
            g.globalAlpha = alpha;
            g.beginPath();
            g.ellipse(x, y, p.r * (.5 + pulse * .6), .4 + p.depth * .54, 0, 0, 2 * Math.PI);
            g.fill();
          }
        }
        for (const r of ripples) {
          if (r.t < 0) continue;
          const p = r.t / 2.35, radius = 1 + r.size * Math.sqrt(p);
          g.globalAlpha = (1-p) ** 2 * .66;
          g.strokeStyle = r.color;
          g.lineWidth = .75 + (1-p) * 1.1;
          g.beginPath(); g.ellipse(r.x,r.y,radius,radius*.17,0,0,Math.PI*2); g.stroke();
        }
        g.restore();
        for (const d of drops) {
          const x = d.x + d.vx * d.t, y = d.y + d.t * (d.vy + 305*d.t);
          U.glow(g,x,y,d.r*2.2,"#dbf8ff",.82,.31);
        }
        g.restore();
      }
    };
  };
})();
