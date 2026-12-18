/* 伙伴经营面板：中央是伙伴态势图，四周是六个考察维度，右侧是今日提醒（飞书每天推送的同一份），底部是动态滚动条。
 *   态势图：环 = 伙伴池（内圈战核 → 作战地图 → 储备与渠道 → 外圈产业伙伴），扇区 = 行业，
 *           点 = 伙伴（大小按今年签约，颜色按高层关系：活跃 / 在册 / 需重建 / 断档 / 空白），红圈脉冲 = 名单命中，
 *           四角框 + TGT 编号 = 今天最该盯的目标（名单命中、订单骤降、供货政策……），点开即伙伴画像。
 *   ① 组织型关系：三层各一条点阵，一格一家战核伙伴；② 关键动作：七行 × 今年每周的点阵；
 *   ③ 关键人物、④ 资源投入、⑤ 经营数据、⑥ 名单命中：底部四个仪表。
 *   颜色全部走 pt.css 的令牌（节点用 s-活跃 这样的类），切换深浅主题不用重画。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-cockpit.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const room = document.getElementById("room"), kpiBox = document.getElementById("kpis");
  let data = null, digest = [];

  // ---------------------------------------------------------------- 小工具
  const pad2 = n => String(n).padStart(2, "0");
  const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  const hash2 = s => hash(s + "#y");
  /** 数字计数动画：保留原来的小数位与千分位 */
  function countUp(el) {
    const raw = el.dataset.n, target = parseFloat(raw);
    if (reduce || !isFinite(target)) return;
    const dec = (raw.split(".")[1] || "").length, comma = raw.includes(",");
    const t0 = performance.now(), dur = 900;
    const fmt = v => (comma ? v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec));
    const step = t => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.firstChild.nodeValue = fmt(target * e);
      if (k < 1) requestAnimationFrame(step);
    };
    el.firstChild.nodeValue = fmt(0);
    requestAnimationFrame(step);
  }
  const frame = (cls, code, title, en, href, body, hot) => `<article class="fx ${cls}${hot ? " hot" : ""}">
    <header class="fx-h"><span class="code">${code}</span><b>${esc(title)}</b><span class="en">${esc(en)}</span>${href ? `<a class="go" href="${esc(href)}">OPEN</a>` : ""}</header>
    <div class="fx-b">${body}</div></article>`;

  // ---------------------------------------------------------------- 头部元信息 + KPI
  function renderMeta() {
    const nodes = data.radar.nodes.length, core = data.radar.rings[0].count;
    const cells = [["DATA AS OF", data.as_of.replace(/-/g, ".")], ["SCOPE", "渠道与生态 BG"], ["PARTNERS", `${nodes} · 战核 ${core}`], ["LOCAL", `<span id="clock">--:--:--</span>`]];
    document.getElementById("meta").innerHTML = cells.map(([k, v]) => `<div><span class="k">${k}</span><span class="v">${v}</span></div>`).join("");
    const tick = () => { const d = new Date(), c = document.getElementById("clock"); if (c) c.textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
    tick(); clearInterval(renderMeta.t); renderMeta.t = setInterval(tick, 1000);
  }
  const CODES = ["K1 · PARTNERS", "K2 · RELATION", "K3 · ACTIONS 90D", "K4 · REVENUE YTD", "K5 · INVESTMENT", "K6 · WATCHLIST"];
  function renderKpis() {
    kpiBox.innerHTML = data.kpis.map((k, i) => {
      const st = k.status && k.status !== "neutral" ? `<span class="led ${k.status}">${{ good: "OK", watch: "WATCH", risk: "ALERT" }[k.status]}</span>` : "";
      const dl = k.delta != null ? `<span class="delta ${k.delta >= 0 ? "up" : "down"}">${k.delta >= 0 ? "▲ +" : "▼ −"}${Math.abs(k.delta * 100).toFixed(0)}%</span>` : "";
      const val = String(k.value), num = val.match(/^[\d.,]+/), unit = k.unit ? `<small>${esc(k.unit)}</small>` : "";
      const n = num ? `<span class="numv" data-n="${esc(num[0])}">${esc(num[0])}</span>${esc(val.slice(num[0].length))}` : esc(val);
      return `<div class="kc" data-kpi="${esc(k.key)}"><div class="l"><span class="code">${(CODES[i] || "").split(" · ")[0]}</span><b title="${esc(k.label)}">${esc(k.label)}</b></div>${st}
        <div class="n">${n}${unit}</div><div class="s">${dl}<span title="${esc(k.sub || "")}">${esc(k.sub || "")}</span>${k.spark ? HRUI.spark(k.spark, { w: 72, h: 22 }) : ""}</div></div>`;
    }).join("");
    kpiBox.querySelectorAll(".numv").forEach(countUp);
  }

  // ---------------------------------------------------------------- 态势图
  let tip = null;
  function showTip(e, html) {
    if (!tip) { tip = document.createElement("div"); tip.className = "rtip"; document.body.appendChild(tip); }
    tip.innerHTML = html; tip.style.display = "block";
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(innerWidth - w - 10, e.clientX + 14) + "px";
    tip.style.top = Math.min(innerHeight - h - 10, e.clientY + 14) + "px";
  }
  const hideTip = () => { if (tip) tip.style.display = "none"; };

  function drawRadar(box) {
    const R0 = data.radar, W = box.clientWidth, H = box.clientHeight;
    if (W < 60 || H < 60) return;
    const cx = W / 2, cy = H / 2;
    const R = Math.max(80, Math.min(H / 2 - 16, W / 2 - 24));
    const bands = [[0.13, 0.36], [0.36, 0.56], [0.56, 0.87], [0.87, 1.0]].map(([a, b]) => [a * R, b * R]);
    // 扇区：按伙伴数分角度（每个扇区至少 7 家的份额），从正上方顺时针
    const wts = R0.sectors.map(s => Math.max(s.count, 7)), tot = wts.reduce((a, b) => a + b, 0);
    let acc = -Math.PI / 2;
    const secs = R0.sectors.map((s, i) => { const a0 = acc, a1 = acc + (wts[i] / tot) * Math.PI * 2; acc = a1; return { ...s, a0, a1 }; });
    const maxY = Math.max(1, ...R0.nodes.map(n => n.ytd));
    const k = R / 190;   // 点的大小随图的大小缩放
    const pts = R0.nodes.map(n => {
      const sec = secs[n.sector], [r0, r1] = bands[n.ring];
      const pa = Math.min(0.06, (sec.a1 - sec.a0) * 0.12), u = hash(n.pid), v = hash2(n.pid);
      const a = sec.a0 + pa + u * (sec.a1 - sec.a0 - 2 * pa), rr = Math.sqrt(r0 * r0 + v * (r1 * r1 - r0 * r0));
      const size = (n.ytd > 0 ? 2.4 + 7.6 * Math.sqrt(n.ytd / maxY) : 1.7) * Math.max(.8, Math.min(1.25, k));
      return { n, a, rr, size, x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr, r0, r1, sec };
    });
    // 同一扇区、同一环里互相推开，避免重叠
    for (let it = 0; it < 60; it++) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const p = pts[i], q = pts[j];
          if (p.n.sector !== q.n.sector || p.n.ring !== q.n.ring) continue;
          const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 0.01, need = p.size + q.size + 1.8;
          if (d < need) { const m = (need - d) / 2 / d; p.x -= dx * m; p.y -= dy * m; q.x += dx * m; q.y += dy * m; }
        }
      }
      for (const p of pts) {   // 夹回扇区和环带
        let a = Math.atan2(p.y - cy, p.x - cx), r = Math.hypot(p.x - cx, p.y - cy);
        while (a < p.sec.a0 - Math.PI) a += Math.PI * 2;
        while (a > p.sec.a1 + Math.PI) a -= Math.PI * 2;
        a = Math.max(p.sec.a0 + 0.02, Math.min(p.sec.a1 - 0.02, a));
        r = Math.max(p.r0 + p.size + 1, Math.min(p.r1 - p.size - 1, r));
        p.x = cx + Math.cos(a) * r; p.y = cy + Math.sin(a) * r;
      }
    }
    const P = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    const f1 = v => v.toFixed(1);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="伙伴态势图：${R0.nodes.length} 家伙伴按伙伴池和行业分布，红圈为名单命中，四角为今天锁定的目标">`;
    svg += `<defs><filter id="glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <radialGradient id="rgf" class="rg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-opacity=".08"/><stop offset=".72" stop-opacity=".02"/><stop offset="1" stop-opacity="0"/></radialGradient></defs>`;
    // 地图坐标：穿过中心的十字轴 + 边缘的 A–H / 1–6 网格编号
    svg += `<line class="axis" x1="0" y1="${f1(cy)}" x2="${W}" y2="${f1(cy)}"/><line class="axis" x1="${f1(cx)}" y1="0" x2="${f1(cx)}" y2="${H}"/>`;
    const cols = 8, rows = 6;
    for (let i = 0; i < cols; i++) svg += `<text class="grid-l" x="${f1((i + .5) * W / cols)}" y="10" text-anchor="middle">${"ABCDEFGH"[i]}</text>`;
    for (let j = 0; j < rows; j++) svg += `<text class="grid-l" x="4" y="${f1((j + .5) * H / rows + 3)}">${j + 1}</text>`;
    svg += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(R)}" fill="url(#rgf)"/>`;
    bands.forEach(([, r1], i) => { svg += `<circle class="ring${i === 3 ? " outer" : ""}${i === 2 ? " dash" : ""}" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r1)}"/>`; });
    svg += `<circle class="ring dash" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(bands[0][0])}"/>`;
    for (let d = 0; d < 360; d += 5) {   // 外圈刻度（每 5°，每 30° 长刻度）
      const a = d / 180 * Math.PI - Math.PI / 2, major = d % 30 === 0, [x1, y1] = P(a, R + 2), [x2, y2] = P(a, R + (major ? 9 : 5));
      svg += `<line class="tick${major ? " major" : ""}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`;
    }
    secs.forEach(s => {   // 扇区边界 + 扇区名（写在最外圈的空带里）
      const [x1, y1] = P(s.a0, bands[0][0]), [x2, y2] = P(s.a0, R);
      svg += `<line class="spoke" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`;
      if (s.a1 - s.a0 < 0.16) return;
      const am = (s.a0 + s.a1) / 2, rl = s.name === "产业" ? (bands[2][0] + bands[2][1]) / 2 : (bands[3][0] + bands[3][1]) / 2, [lx, ly] = P(am, rl);
      svg += `<text x="${f1(lx)}" y="${f1(ly + 4)}" text-anchor="middle"><tspan class="sec-c">${esc(s.name)}</tspan><tspan class="sec-n" dx="4">${s.count}</tspan></text>`;
    });
    bands.forEach(([r0, r1], i) => {   // 环号：标在 12 点方向的纵轴上（全称在图例里）
      const [x, y] = P(-Math.PI / 2, r1 - 7);
      svg += `<text class="ring-l" x="${f1(x)}" y="${f1(y + 3)}" text-anchor="middle">R${i + 1}</text>`;
    });
    svg += `<line class="core-x" x1="${f1(cx - 9)}" y1="${f1(cy)}" x2="${f1(cx + 9)}" y2="${f1(cy)}"/><line class="core-x" x1="${f1(cx)}" y1="${f1(cy - 9)}" x2="${f1(cx)}" y2="${f1(cy + 9)}"/>
      <circle class="core-d" cx="${f1(cx)}" cy="${f1(cy)}" r="3"/><text class="core-t" x="${f1(cx)}" y="${f1(cy + 21)}" text-anchor="middle">ECO · 生态合作部</text>`;
    const order = pts.slice().sort((a, b) => (a.n.idx != null) - (b.n.idx != null) || a.size - b.size);
    for (const p of order) {   // 暗点在下，彩色点在上
      const n = p.n, st = n.idx != null ? (PT.STATUSES.includes(n.hi) ? n.hi : "空白") : null, lit = st && st !== "空白";
      const cls = st ? `node s-${st}${lit ? " glow" : ""}` : n.ytd > 0 ? "node rev" : "node dim";
      svg += `<circle class="${cls}" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(p.size)}"${lit ? ' filter="url(#glow)"' : ""} data-pid="${esc(n.pid)}"/>`;
      if (n.hit) svg += `<circle class="halo pulse" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(p.size + 3)}"/><circle class="halo" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(p.size + 3)}"/>`;
    }
    // 锁定目标：四角框 + 折线引到面板四角的标签
    const byPid = new Map(pts.map(p => [p.n.pid, p]));
    const corners = [{ x: 22, y: 26, ax: "start" }, { x: W - 14, y: 26, ax: "end" }, { x: W - 14, y: H - 26, ax: "end" }, { x: 22, y: H - 26, ax: "start" }];
    const used = new Set();
    R0.targets.forEach((t, i) => {
      const p = byPid.get(t.pid); if (!p) return;
      let best = -1, bd = 1e9;
      corners.forEach((c, kk) => { if (used.has(kk)) return; const dd = Math.hypot(c.x - p.x, c.y - p.y); if (dd < bd) { bd = dd; best = kk; } });
      if (best < 0) return;
      used.add(best);
      const c = corners[best], s = p.size + 7, lv = t.level === "高" ? "hi" : "mid", L = 5;
      const bx = p.x - s, by = p.y - s;
      const brk = [[bx, by, 1, 1], [bx + 2 * s, by, -1, 1], [bx, by + 2 * s, 1, -1], [bx + 2 * s, by + 2 * s, -1, -1]]
        .map(([x, y, dx, dy]) => `M${f1(x + dx * L)} ${f1(y)}H${f1(x)}V${f1(y + dy * L)}`).join("");
      const idl = `TGT-${pad2(i + 1)} · ${t.kind}`;
      const bw = Math.max(t.name.length * 12.8, idl.length * 7.2) + 12, bh = 32;
      const left = c.ax === "start", tx = c.x, ty = c.y, rx = left ? tx - 6 : tx - bw + 6;
      const sx = p.x + (left ? -s : s), sy = p.y + (ty < cy ? -s : s);
      const ex = left ? rx + bw : rx, ey = ty + 6;
      const mx = left ? Math.max(ex + 10, Math.min(sx - 10, ex + 60)) : Math.min(ex - 10, Math.max(sx + 10, ex - 60));
      svg += `<g class="tgt ${lv} tgt-hit" data-pid="${esc(t.pid)}"><path class="tgt-box" d="${brk}"/>
        <path class="tgt-line" d="M${f1(sx)} ${f1(sy)}L${f1(mx)} ${f1(ey)}L${f1(ex)} ${f1(ey)}"/>
        <rect class="tgt-bg" x="${f1(rx)}" y="${f1(ty - 12)}" width="${f1(bw)}" height="${bh}"/>
        <text class="tgt-id" x="${tx}" y="${ty}" text-anchor="${c.ax}">${esc(idl)}</text>
        <text class="tgt-n" x="${tx}" y="${ty + 17}" text-anchor="${c.ax}">${esc(t.name)}</text><title>${esc(t.name)}：${esc(t.text)}</title></g>`;
    });
    svg += `</svg>`;
    box.innerHTML = svg + `<div class="sweep" style="left:${f1(cx - R)}px;top:${f1(cy - R)}px;width:${f1(2 * R)}px;height:${f1(2 * R)}px"></div>`;
    box.querySelectorAll(".node").forEach(el => {
      const n = R0.nodes.find(x => x.pid === el.dataset.pid);
      el.addEventListener("mousemove", e => showTip(e, `<b>${esc(n.name)}</b><div class="g"><span>POOL</span><span>${esc(n.pool)}</span><span>TIER</span><span>${esc(n.tier ? PT.TIER_LABEL[n.tier] : "未签约")}</span>
        <span>YTD</span><span>${esc(PT.money(n.ytd))}</span>${n.idx != null ? `<span>REL</span><span>${n.idx} · 高层${esc(n.hi)}</span>` : ""}${n.hit ? `<span>LIST</span><span style="color:var(--sig)">名单命中</span>` : ""}</div>`));
      el.addEventListener("mouseleave", hideTip);
    });
  }

  // ---------------------------------------------------------------- 六个维度
  function relFrame() {
    const strips = data.strips, d = data.dims.relation, LV = ["高层", "中层", "接口人"];
    const rows = LV.map((L, i) => {
      const on = strips.filter(s => s.s[i] === "活跃" || s.s[i] === "在册").length;
      return `<div class="row"><span>${L}</span><div class="dots" role="img" aria-label="${L}：${on} 家在线">${strips.map(s => `<i class="bg-${esc(s.s[i])}" data-pid="${esc(s.pid)}" title="${esc(s.name)} · ${L}${esc(s.s[i])}"></i>`).join("")}</div><em>${on}<small>/${strips.length}</small></em></div>`;
    }).join("");
    const weak = d.gaps.slice(0, 6).map((g, i) => `<div class="it"><span class="no">${pad2(i + 1)}</span><span>${PT.pname(g.pid, g.name)}<span class="muted" style="font-size:11px;margin-left:6px">${esc(g.tier ? PT.TIER_LABEL[g.tier] : "未签约")}</span></span>${PT.rs(g.hi)}</div>`).join("");
    return frame("r-rel", "D1", "组织型关系", "ORG RELATION · 战核 " + strips.length, "pt-relation.html?pool=战核",
      `<div class="dstrip">${rows}</div><div class="leg">${PT.STATUSES.map(s => `<span><i class="bg-${s}"></i>${s}</span>`).join("")}</div>
       <div class="weak" data-fit>${weak}</div>`);
  }
  function actFrame() {
    const m = data.matrix, a = data.dims.actions;
    const lv = n => (n >= 3 ? "v3" : n === 2 ? "v2" : n === 1 ? "v1" : "");
    const mo = Array.from({ length: m.weeks }, (_, w) => { const k = m.months.indexOf(w); return `<span>${k >= 0 ? k + 1 : ""}</span>`; }).join("");
    const rows = m.rows.map((r, i) => `${i === 5 ? `<span class="sep"></span>` : ""}<span class="lb${r.five ? "" : " act"}">${esc(r.label)}</span>
      <div class="cells${r.five ? "" : " act"}">${r.cells.map((n, w) => `<i class="${lv(n)}" title="第 ${w + 1} 周 · ${esc(r.label)} ${n} 次"></i>`).join("")}</div>`).join("");
    const total = m.rows.reduce((s, r) => s + r.cells.reduce((x, y) => x + y, 0), 0);
    const d90 = data.kpis.find(k => k.key === "actions");
    return frame("r-act", "D2", "关键拓展动作", "ACTIONS · WEEKLY · " + data.as_of.slice(0, 4), "pt-relation.html?view=actions",
      `<div class="dmx"><span></span><div class="mo">${mo}</div>${rows}</div>
       <div class="stat-line"><span><b>${total}</b>今年</span><span><b>${d90 ? d90.value : "—"}</b>近 90 天</span><span><b class="r">${a.overdue_partners}</b>家有动作超期</span></div>`);
  }
  function briefFrame() {
    const dg = data.digest, items = digest;
    const list = items.map((x, i) => `<div class="bi ${esc(x.level)}"><span class="id">A-${pad2(i + 1)}</span><span class="k">${esc(x.kind)}${x.partner ? `<em>${x.pid ? PT.pname(x.pid, x.partner) : esc(x.partner)}</em>` : ""}</span><span class="x">${XF.tailNW(x.text)}</span></div>`).join("");
    return `<article class="fx r-brief${dg.high ? " hot" : ""}" data-module-id="pt_digest"><header class="fx-h"><span class="code">B0</span><b>今日提醒</b><span class="en">DAILY BRIEF</span><a class="go" href="pt-watch.html?tab=digest">OPEN</a></header>
      <div class="brief-top"><span class="big">${dg.total}</span><span class="sub">条提醒，<b>${dg.high}</b> 条需要立刻处理<br><span class="mono" style="font-size:10.5px;letter-spacing:.1em">AS OF ${esc(data.as_of)} · 飞书 08:30</span></span></div>
      <div class="brief-list">${list}</div>
      <div class="brief-foot"><a class="btn" href="pt-watch.html?tab=digest">按伙伴经理预览</a><span class="en">FEISHU · SALES ASSISTANT</span></div></article>`;
  }
  function peopleFrame() {
    const p = data.dims.people, lv = p.by_level, mx = Math.max(1, ...Object.values(lv));
    const rows = ["高层", "中层", "接口人", "未标注"].map(L => `<div class="row"><span>${L}</span><span class="bar"><i class="${L === "未标注" ? "u" : ""}" style="width:${(lv[L] / mx) * 100}%"></i></span><em>${lv[L]}</em></div>`).join("");
    return frame("inst", "D3", "关键人物画像", "KEY PEOPLE · " + p.total, "pt-people.html",
      `<div class="pyr">${rows}</div><div class="stat-line"><span><b>${PT.pct(p.complete)}</b>画像完整度</span><span><b class="r">${p.stale}</b>位高层半年没见</span></div>`);
  }
  function resFrame() {
    const r = data.dims.resources, pts = r.points || [];
    const ys = pts.map(p => p.ytd).filter(v => v > 0), ymax = Math.max(1, ...ys), lg = v => Math.log10(Math.max(v, 1e5));
    const lo = lg(1e5), hi = lg(ymax);
    const W = 100, H = 100;
    const xs = pts.map(p => p.index).sort((a, b) => a - b), mx = xs[Math.floor(xs.length / 2)] || 50;
    const yv = ys.sort((a, b) => a - b), my = yv[Math.floor(yv.length / 2)] || 1e6;
    const X = v => 4 + (v / 100) * (W - 8), Y = v => H - 4 - ((lg(v) - lo) / Math.max(.01, hi - lo)) * (H - 8);
    // 用百分比定位的 HTML 点：框是扁的，SVG 拉伸会把圆点压成椭圆
    const dots = pts.map(p => `<i class="d q-${esc(p.quad)}" style="left:${X(p.index).toFixed(1)}%;top:${Y(p.ytd).toFixed(1)}%" title="${esc(p.name)} · 投入 ${p.index} · ${esc(PT.money(p.ytd))}"></i>`).join("");
    const q = r.quads;
    const plot = `<span class="ax v" style="left:${X(mx).toFixed(1)}%"></span><span class="ax h" style="top:${Y(my).toFixed(1)}%"></span>${dots}`;
    return frame("inst", "D4", "资源投入排名", "INVEST × OUTPUT", "pt-business.html?tab=resources",
      `<div class="quad-mini">${plot}${[["需绑定", "c-tl"], ["双高", "c-tr"], ["观察", "c-bl"], ["待转化", "c-br"]].map(([k, at]) => `<span class="qc ${at} q-${k}">${k}<b>${q[k] || 0}</b></span>`).join("")}
</div>`);
  }
  function bizFrame() {
    const b = data.dims.business, mx = Math.max(1, ...b.tiers.map(t => t.ytd));
    const SHORT = { 总代: "总代", 铂金: "铂金", 金牌: "金牌", 银牌: "银牌", 注册二级: "注册二级", 方案伙伴: "ISV 方案" };
    const rows = b.tiers.map(t => `<span class="lb" title="${esc(t.label)} · ${t.partners} 家">${esc(SHORT[t.tier])}<small>${t.partners}</small></span><span class="bar"><i style="width:${(t.ytd / mx) * 100}%"></i></span>
      <span class="v">${esc(PT.money(t.ytd).replace(" ", ""))}</span><span class="delta ${t.yoy >= 0 ? "up" : "down"}">${t.yoy == null ? "—" : (t.yoy >= 0 ? "▲+" : "▼−") + Math.abs(t.yoy * 100).toFixed(0) + "%"}</span>`).join("");
    return frame("inst", "D5", "经营数据", "REVENUE BY TIER · 与经营同源", "pt-business.html?tab=business", `<div class="tierx">${rows}</div>`);
  }
  function watchFrame() {
    const w = data.dims.watch;
    const hits = w.hits.slice(0, 2).map(h => `<div class="hit2 ${h.severity === "高" ? "" : "mid"}">${PT.flag(h.level, h.scope)}<span class="t">${PT.pname(h.pid, h.partner)} · ${esc(h.kind)}</span><span class="d" title="${esc(h.text)}">${esc(h.text)}</span></div>`).join("");
    const more = w.hits.length > 2 ? `<div class="cnote">另有 ${w.hits.length - 2} 项命中 · 生效名单 ${w.lists} 条</div>` : "";
    return frame("inst", "D6", "动态与黑黄名单", "WATCHLIST", "pt-watch.html", `<div class="hits">${hits || `<div class="cnote">没有名单命中</div>`}</div>${more}`, w.hits.some(h => h.severity === "高"));
  }

  function renderTicker() {
    const t = document.getElementById("ticker"), evs = data.ticker;
    const item = e => `<span class="tk"><span class="d">${esc((e.date || "").slice(5).replace("-", "."))}</span><span class="m ${e.polarity > 0 ? "p" : e.polarity < 0 ? "n" : "z"}">${e.polarity > 0 ? "▲" : e.polarity < 0 ? "▼" : "●"}</span><b>${esc(e.partner)}</b>${esc(e.title)}</span>`;
    const run = evs.map(item).join("");
    t.innerHTML = `<span class="tag"><i aria-hidden="true"></i>LIVE<span>&nbsp;· 伙伴动态</span></span><div class="lane"><div class="track">${run}${reduce ? "" : run}</div></div>`;
  }

  // 满屏时列表能放几条放几条：放不下的整条藏起来，不露半截
  function fit() {
    room.querySelectorAll("[data-fit]").forEach(list => {
      const its = [...list.children];
      its.forEach(x => x.classList.remove("fit-out"));
      const bottom = list.closest(".fx-b").getBoundingClientRect().bottom - 3;   // 可以压进框底的留白，离边框至少 3px
      its.forEach((x, i) => { if (i > 0 && x.getBoundingClientRect().bottom > bottom) x.classList.add("fit-out"); });
    });
  }

  let ro = null;
  function render() {
    renderMeta(); renderKpis();
    room.innerHTML = relFrame() + actFrame() + `<article class="fx r-map" data-module-id="pt_radar"><header class="fx-h"><span class="code">M0</span><b>伙伴态势图</b><span class="en">PARTNER CONSTELLATION · ${data.radar.nodes.length} NODES</span><a class="go" href="pt-relation.html">OPEN</a></header>
      <div class="fx-b"><div class="constel" id="radar"></div><div class="radar-foot"><span class="leg">${["活跃", "在册", "需重建", "断档"].map(x => `<span><i class="bg-${x}"></i>${x}</span>`).join("")}<span><i class="k-blank"></i>空白</span><span><i class="k-hit"></i>名单命中</span></span>
        <span class="en rings">${data.radar.rings.map((g, i) => `<span title="${esc(g.name)} ${g.count} 家">R${i + 1} ${esc(g.name.replace(/ · /g, "/"))}<small> ${g.count}</small></span>`).join("")}</span></div></div></article>`
      + briefFrame() + `<div class="r-inst">${peopleFrame()}${resFrame()}${bizFrame()}${watchFrame()}</div>`;
    const box = document.getElementById("radar");
    drawRadar(box);
    fit();
    ro?.disconnect();
    let t;
    ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { drawRadar(box); fit(); }, 120); });
    ro.observe(box);
    renderTicker();
  }

  async function load() {
    if (!data) {
      kpiBox.innerHTML = Array(6).fill(`<div class="kc">${HRUI.skeleton(70)}</div>`).join("");
      room.innerHTML = `<div class="fx r-map"><div class="fx-b">${HRUI.skeleton(420)}</div></div>`;
    }
    try {
      [data, digest] = await Promise.all([PT.api("cockpit"), PT.api("digest").then(d => d.items)]);
    } catch (err) {
      room.innerHTML = `<div class="fx" style="grid-column:1/-1">${HRUI.errorBox("经营面板数据暂时取不到", "retry")}</div>`;
      document.getElementById("retry")?.addEventListener("click", load);
      return;
    }
    render();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  PT.bind(document.querySelector("main"), load);
  document.getElementById("quick").addEventListener("click", () => PT.openInput({ onSaved: load }));
  const fsBtn = document.getElementById("fullscreen");
  fsBtn.addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener("fullscreenchange", () => { fsBtn.textContent = document.fullscreenElement ? "退出全屏" : "全屏"; });
  XF.agent.register("pt-cockpit.html", { getState: () => ({}) });
  load();
})();
