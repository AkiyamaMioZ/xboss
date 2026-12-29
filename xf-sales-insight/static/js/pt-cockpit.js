/* 同一版台账的伙伴分布、六个经营维度与跟进提醒。条目及图中节点均可查看原始记录。 */
(async function () {
  if (XF.compact) return XF.compactTables.partners();
  const { esc } = XF;
  XF.renderNav("pt-cockpit.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const room = document.getElementById("room"), kpiBox = document.getElementById("kpis");
  let data = null;

  // ---------------------------------------------------------------- 小工具
  const pad2 = n => String(n).padStart(2, "0");
  const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  const hash2 = s => hash(s + "#y");
  const frame = (cls, code, title, en, href, body, hot) => `<article class="fx ${cls}${hot ? " hot" : ""}">
    <header class="fx-h"><b>${esc(title)}</b><span class="en">${esc(en)}</span>${href ? `<a class="go" href="${esc(href)}">查看</a>` : ""}</header>
    <div class="fx-b">${body}</div></article>`;

  // ---------------------------------------------------------------- 头部元信息 + KPI
  function renderMeta() {
    const scope = data.dims.business;
    document.getElementById("meta").innerHTML = `<div><span class="k">伙伴地图</span><span class="v">${data.row_count.toLocaleString("zh-CN")} 行 · 合并为 ${data.radar.total.toLocaleString("zh-CN")} 家</span></div>
      <div><span class="k">合同会计期</span><span class="v">${esc(scope.period)}</span></div>`;
  }
  function renderKpis() {
    const path = { partners:"map.html", relation:"relation.html?single=1", actions:"relation.html?view=actions",
      business:"business.html?tab=business", resources: "business.html?tab=resources" +
        (data.dims.resources.points.length ? "&quad=待转化" : ""), watch:"watch.html?tab=lists" };
    kpiBox.innerHTML = data.kpis.map(k => {
      const st = k.status && k.status !== "neutral" ? `<span class="led ${k.status}">${{ good: "良好", watch: "关注", risk: "优先" }[k.status]}</span>` : "";
      const dl = k.delta != null ? `<span class="delta ${k.delta >= 0 ? "up" : "down"}" title="与去年同期相比">${k.delta >= 0 ? "▲ +" : "▼ −"}${Math.abs(k.delta * 100).toFixed(0)}%</span>` : "";
      const value = typeof k.value === "number" ? k.value.toLocaleString("zh-CN") : k.value;
      return `<a class="kc" href="pt-${esc(path[k.key])}" data-kpi="${esc(k.key)}"><div class="l"><b>${esc(k.label)}</b></div>${st}
        <div class="n"><span class="numv">${esc(value)}</span>${k.unit ? `<small>${esc(k.unit)}</small>` : ""}</div>
        <div class="s">${dl}<span title="${esc(k.sub || "")}">${esc(k.sub || "")}</span></div></a>`;
    }).join("");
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
    const visibleRings = R0.rings.map((r,i) => ({i, weight:r.count ? Math.pow(r.count,.72) : 0}));
    const ringMass = visibleRings.reduce((sum,r) => sum + r.weight, 0);
    let radius = .10;
    const bands = visibleRings.map(({weight}) => {
      const inner = radius;
      radius = Math.sqrt(radius * radius + (.8 * .8 - .1 * .1) * weight / ringMass);
      return [inner * R, radius * R];
    });
    // 扇区：按伙伴数分角度（每个扇区至少 7 家的份额），从正上方顺时针
    const wts = R0.sectors.map(s => Math.max(s.count, 7)), tot = wts.reduce((a, b) => a + b, 0);
    let acc = -Math.PI / 2;
    const secs = R0.sectors.map((s, i) => { const a0 = acc, a1 = acc + (wts[i] / tot) * Math.PI * 2; acc = a1; return { ...s, a0, a1 }; });
    const maxY = Math.max(1, ...R0.nodes.map(n => n.ytd));
    const densities = new Map();
    const bucket = n => n.ring + "." + n.sector;
    for (const n of R0.nodes) densities.set(bucket(n), (densities.get(bucket(n)) || 0) + 1);
    const k = R / 190;   // 点的大小随图的大小缩放
    const pts = R0.nodes.map(n => {
      const sec = secs[n.sector], [r0, r1] = bands[n.ring];
      const pa = Math.min(0.06, (sec.a1 - sec.a0) * 0.12), u = hash(n.pid), v = hash2(n.pid);
      const a = sec.a0 + pa + u * (sec.a1 - sec.a0 - 2 * pa), rr = Math.sqrt(r0 * r0 + v * (r1 * r1 - r0 * r0));
      const space = .5 * (sec.a1 - sec.a0) * (r1 * r1 - r0 * r0) / densities.get(bucket(n));
      const radius = (n.ytd > 0 ? 2.2 + 6.5 * Math.sqrt(n.ytd / maxY) : 2.0) * Math.max(.82, Math.min(1.35,k));
      const size = Math.max(1.35, Math.min(radius, Math.sqrt(space / Math.PI) * .68));
      return { n, a, rr, size, x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr, r0, r1, sec };
    });
    // 同一扇区、同一环里互相推开，避免重叠
    const groups = new Map();
    for (const p of pts) {
      const id = bucket(p.n);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(p);
    }
    for (let it = 0; it < 32; it++) {
      for (const pts of groups.values()) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const p = pts[i], q = pts[j];
          const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 0.01, need = p.size + q.size + 1.8;
          if (d < need) { const m = (need - d) / 2 / d; p.x -= dx * m; p.y -= dy * m; q.x += dx * m; q.y += dy * m; }
        }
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
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="伙伴态势图，${R0.nodes.length} 家按伙伴池和行业分布，红圈为名单命中。方向键可切换伙伴，回车查看档案。">`;
    svg += `<defs><radialGradient id="rgf" class="rg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-opacity=".10"/><stop offset=".72" stop-opacity=".025"/><stop offset="1" stop-opacity="0"/></radialGradient></defs>`;
    svg += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(R)}" fill="url(#rgf)"/>`;
    svg += `<circle class="ring outer" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(R)}"/>`;
    bands.forEach(([r0,r1]) => {
      if (r0 === r1) return;
      svg += `<circle class="ring" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r1)}"/>`;
    });
    svg += `<circle class="ring dash" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(bands[0][0])}"/>`;
    secs.forEach(s => {   // 扇区边界 + 扇区名（写在最外圈的空带里）
      const [x1, y1] = P(s.a0, bands[0][0]), [x2, y2] = P(s.a0, R);
      svg += `<line class="spoke" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`;
      if (s.a1 - s.a0 < 0.16) return;
      const am = (s.a0 + s.a1) / 2, [lx, ly] = P(am, .915 * R);
      const limit = Math.max(2,Math.min(5,Math.floor((s.a1-s.a0)*R/15)-1));
      const label = s.name.length > limit ? s.name.slice(0,limit) + "…" : s.name;
      svg += `<text x="${f1(lx)}" y="${f1(ly + 4)}" text-anchor="middle"><title>${esc(s.name)} · ${s.count} 家</title><tspan class="sec-c">${esc(label)}</tspan>${R > 124 ? `<tspan class="sec-n" dx="3">${s.count}</tspan>` : ""}</text>`;
    });
    svg += `<circle class="core-d" cx="${f1(cx)}" cy="${f1(cy)}" r="2.6"/>`;
    const order = pts.slice().sort((a, b) => (a.n.idx != null) - (b.n.idx != null) || a.size - b.size);
    for (const p of order) {   // 暗点在下，彩色点在上
      const n = p.n, st = n.idx != null ? (PT.STATUSES.includes(n.hi) ? n.hi : "空白") : null, lit = st && st !== "空白";
      const cls = st ? `node s-${st}${lit ? " glow" : ""}` : n.ytd > 0 ? "node rev" : "node dim";
      svg += `<circle class="${cls}" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(p.size)}" tabindex="${p === order[0] ? 0 : -1}" role="button" aria-label="${esc(n.name)}，高层${esc(n.hi)}，归属金额${esc(PT.money(n.ytd))}" data-pid="${esc(n.pid)}"/>`;
      if (n.hit) svg += `<circle class="halo" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(p.size + 3)}"/>`;
    }
    // 锁定目标：四角框 + 折线引到面板四角的标签
    const byPid = new Map(pts.map(p => [p.n.pid, p]));
    const corners = [{ x: 22, y: 26, ax: "start" }, { x: W - 14, y: 26, ax: "end" }, { x: W - 14, y: H - 26, ax: "end" }, { x: 22, y: H - 26, ax: "start" }];
    const used = new Set();
    R0.targets.forEach(t => {
      const p = byPid.get(t.pid); if (!p) return;
      let best = -1, bd = 1e9;
      corners.forEach((c, kk) => { if (used.has(kk)) return; const dd = Math.hypot(c.x - p.x, c.y - p.y); if (dd < bd) { bd = dd; best = kk; } });
      if (best < 0) return;
      used.add(best);
      const c = corners[best], s = p.size + 7, lv = t.level === "高" ? "hi" : "mid", L = 5;
      const bx = p.x - s, by = p.y - s;
      const brk = [[bx, by, 1, 1], [bx + 2 * s, by, -1, 1], [bx, by + 2 * s, 1, -1], [bx + 2 * s, by + 2 * s, -1, -1]]
        .map(([x, y, dx, dy]) => `M${f1(x + dx * L)} ${f1(y)}H${f1(x)}V${f1(y + dy * L)}`).join("");
      const idl = t.kind.length > 9 ? t.kind.slice(0,9) + "…" : t.kind;
      const bw = Math.max(t.name.length * 12.8, idl.length * 11.5) + 12, bh = 32;
      const left = c.ax === "start", tx = c.x, ty = c.y, rx = left ? tx - 6 : tx - bw + 6;
      const sx = p.x + (left ? -s : s), sy = p.y + (ty < cy ? -s : s);
      const ex = left ? rx + bw : rx, ey = ty + 6;
      const mx = left ? Math.max(ex + 10, Math.min(sx - 10, ex + 60)) : Math.min(ex - 10, Math.max(sx + 10, ex - 60));
      svg += `<g class="tgt ${lv} tgt-hit" role="button" tabindex="0" aria-label="${esc(t.name)}，${esc(t.text)}" data-tab="watch" data-pid="${esc(t.pid)}"><path class="tgt-box" d="${brk}"/>
        <path class="tgt-line" d="M${f1(sx)} ${f1(sy)}L${f1(mx)} ${f1(ey)}L${f1(ex)} ${f1(ey)}"/>
        <rect class="tgt-bg" rx="4" x="${f1(rx)}" y="${f1(ty - 12)}" width="${f1(bw)}" height="${bh}"/>
        <text class="tgt-id" x="${tx}" y="${ty}" text-anchor="${c.ax}">${esc(idl)}</text>
        <text class="tgt-n" x="${tx}" y="${ty + 17}" text-anchor="${c.ax}">${esc(t.name)}</text><title>${esc(t.name)}：${esc(t.text)}</title></g>`;
    });
    svg += `</svg>`;
    box.innerHTML = svg;
    const dots = Array.from(box.querySelectorAll(".node"));
    dots.forEach((el,i) => {
      const n = byPid.get(el.dataset.pid).n;
      const tooltip = `<b>${esc(n.name)}</b><div class="g"><span>伙伴池</span><span>${esc(n.pool)}</span><span>认证</span><span>${esc(PT.TIER_LABEL[n.tier] || "未标注")}</span>
        <span>归属金额</span><span>${esc(PT.money(n.ytd))}</span><span>关系指数</span><span>${n.idx} · 高层${esc(n.hi)}</span>${n.hit ? '<span>名单</span><span style="color:var(--sig)">待核对</span>' : ""}</div>`;
      el.addEventListener("mousemove", e => showTip(e, tooltip));
      el.addEventListener("mouseleave", hideTip);
      el.addEventListener("focus", () => {
        const pos = el.getBoundingClientRect(); showTip({clientX:pos.right,clientY:pos.bottom}, tooltip);
      });
      el.addEventListener("blur", hideTip);
      el.addEventListener("keydown", e => {
        if (!["ArrowRight","ArrowLeft","ArrowUp","ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        const next = dots[(i + (["ArrowLeft","ArrowUp"].includes(e.key) ? -1 : 1) + dots.length) % dots.length];
        el.tabIndex = -1; next.tabIndex = 0; next.focus();
      });
    });
    box.onkeydown = e => {
      const target = e.target.closest("[data-pid]");
      if (target && ["Enter"," "].includes(e.key)) {
        e.preventDefault(); target.dispatchEvent(new MouseEvent("click",{bubbles:true}));
      }
    };
    box.onclick = hideTip;
  }

  // ---------------------------------------------------------------- 六个维度
  function relFrame() {
    if (!data.available.relation) return frame("r-rel","D1","组织型关系","","pt-relation.html", PT.empty("请补充高层联系记录", "可在伙伴档案登记人物和拜访日期。"));
    const strips = data.strips, d = data.dims.relation, LV = ["高层", "中层", "接口人"];
    const rows = LV.map((L, i) => {
      const on = strips.filter(s => s.s[i] === "活跃" || s.s[i] === "在册").length;
      const marks = strips.length <= 75 ? strips.map(s => `<i class="bg-${esc(s.s[i])}" data-pid="${esc(s.pid)}" title="${esc(s.name)} · ${L}${esc(s.s[i])}"></i>`).join("")
        : PT.statusSeg(Object.fromEntries(PT.STATUSES.map(status => [status,strips.filter(s=>s.s[i]===status).length])));
      return `<div class="row"><span>${L}</span><div class="dots" role="img" aria-label="${L}：${on} 家在线">${marks}</div><em>${on}<small>/${strips.length}</small></em></div>`;
    }).join("");
    const weak = d.gaps.slice(0, 6).map((g, i) => `<div class="it"><span class="no">${pad2(i + 1)}</span><span>${PT.pname(g.pid, g.name)}<span class="muted" style="font-size:11px;margin-left:6px">${esc(g.tier ? PT.TIER_LABEL[g.tier] : "未标注")}</span></span>${PT.rs(g.hi)}</div>`).join("");
    return frame("r-rel", "D1", "组织型关系", d.scope + " " + strips.length + " 家", "pt-relation.html?gap=1",
      `<div class="dstrip">${rows}</div><div class="leg">${PT.STATUSES.map(s => `<span><i class="bg-${s}"></i>${s}</span>`).join("")}</div>
       <div class="weak" data-fit>${weak}</div>`);
  }
  function actFrame() {
    if (!data.available.actions) return frame("r-act","D2","关键拓展动作","","pt-relation.html?view=actions", PT.empty("还没有拓展动作记录", "可在快捷录入中补充。"));
    const m = data.matrix, a = data.dims.actions;
    const lv = n => (n >= 3 ? "v3" : n === 2 ? "v2" : n === 1 ? "v1" : "");
    const mo = Array.from({ length: m.weeks }, (_, w) => { const k = m.months.indexOf(w); return `<span>${k >= 0 ? k + 1 : ""}</span>`; }).join("");
    const rows = m.rows.map((r, i) => `${i === 5 ? `<span class="sep"></span>` : ""}<span class="lb${r.five ? "" : " act"}">${esc(r.label)}</span>
      <div class="cells${r.five ? "" : " act"}">${r.cells.map((n, w) => `<i class="${lv(n)}" title="第 ${w + 1} 周 · ${esc(r.label)} ${n} 次"></i>`).join("")}</div>`).join("");
    const total = m.rows.reduce((s, r) => s + r.cells.reduce((x, y) => x + y, 0), 0);
    const d90 = data.kpis.find(k => k.key === "actions");
    return frame("r-act", "D2", "关键拓展动作", data.as_of.slice(0, 4) + " 年 · 按周", "pt-relation.html?view=actions",
      `<div class="dmx"><span></span><div class="mo">${mo}</div>${rows}</div>
       <div class="stat-line"><span><b>${total}</b>今年</span><span><b>${d90 ? d90.value : "—"}</b>近 90 天</span><span><b class="r">${a.overdue_partners}</b>家待补核</span></div>`);
  }
  function briefFrame() {
    const dg = data.digest, items = dg.items;
    if (!items.length) return frame("r-brief","","跟进提醒","","pt-watch.html?tab=digest", PT.empty("暂无对应提醒", "按已有名单、联系和拓展记录核对。"));
    const list = items.map((x, i) => `<div class="bi ${esc(x.level)}"><span class="id">${pad2(i + 1)}</span><span class="k">${esc(x.kind)}${x.partner ? `<em>${x.pid ? PT.pname(x.pid, x.partner) : esc(x.partner)}</em>` : ""}</span><span class="x">${XF.tailNW(x.text)}</span></div>`).join("");
    return `<article class="fx r-brief${dg.high ? " hot" : ""}" data-module-id="pt_digest"><header class="fx-h"><b>跟进提醒</b><a class="go" href="pt-watch.html?tab=digest">查看</a></header>
      <div class="brief-top"><span class="big">${dg.total}</span><span class="sub">条待核对，<b>${dg.high}</b> 条优先处理<br><span class="muted">截至 ${esc(data.as_of)}</span></span></div>
      <div class="brief-list">${list || PT.empty("暂无对应提醒")}</div>
      <div class="brief-foot"><a class="btn" href="pt-watch.html?tab=digest">按负责人查看</a><span class="en">${dg.total > items.length ? "仅列前 " + items.length + " 条" : ""}</span></div></article>`;
  }
  function peopleFrame() {
    if (!data.dims.people.total) return frame("inst","D3","关键人物画像","","pt-people.html", PT.empty("待补在任人物台账"));
    const p = data.dims.people, lv = p.by_level, mx = Math.max(1, ...Object.values(lv));
    const rows = ["高层", "中层", "接口人", "未标注"].map(L => `<div class="row"><span>${L}</span><span class="bar"><i class="${L === "未标注" ? "u" : ""}" style="width:${(lv[L] / mx) * 100}%"></i></span><em>${lv[L]}</em></div>`).join("");
    return frame("inst", "D3", "关键人物画像", "在任 " + p.total + " 人", "pt-people.html",
      `<div class="pyr">${rows}</div><div class="stat-line"><span><b>${PT.pct(p.complete)}</b>画像完整度</span><span>${data.available.people ? `<b class="r">${p.stale}</b>位高层待跟进` : "待补高层台账"}</span></div>`);
  }
  function resFrame() {
    const r = data.dims.resources, pts = r.points || [];
    if (!pts.length) return frame("inst", "D4", "资源投入排名", "", "pt-business.html?tab=resources", PT.empty("投入或合同资料不足", "补齐后可查看转化情况。"));
    const ys = pts.map(p => p.ytd), lo = Math.min(0,...ys), hi = Math.max(1,...ys);
    const W = 100, H = 100, mx = r.median_x, my = r.median_y;
    const X = v => 4 + (v / 100) * (W - 8), Y = v => H - 4 - ((v - lo) / (hi - lo)) * (H - 8);
    // 用百分比定位的 HTML 点：框是扁的，SVG 拉伸会把圆点压成椭圆
    const dots = pts.map(p => `<i class="d q-${esc(p.quad)}" data-tab="resources" data-pid="${esc(p.pid)}" style="left:${X(p.index).toFixed(1)}%;top:${Y(p.ytd).toFixed(1)}%" title="${esc(p.name)} · 投入 ${p.index} · ${esc(PT.money(p.ytd))}"></i>`).join("");
    const q = r.quads;
    const plot = `<span class="ax v" style="left:${X(mx).toFixed(1)}%"></span><span class="ax h" style="top:${Y(my).toFixed(1)}%"></span>${dots}`;
    return frame("inst", "D4", "资源投入排名", pts.length + " 家", "pt-business.html?tab=resources",
      `<div class="quad-mini">${plot}${[["需绑定", "c-tl"], ["双高", "c-tr"], ["观察", "c-bl"], ["待转化", "c-br"]].map(([k, at]) => `<a href="pt-business.html?tab=resources&quad=${encodeURIComponent(k)}" class="qc ${at} q-${k}">${k}<b>${q[k] || 0}</b></a>`).join("")}
</div>`);
  }
  function bizFrame() {
    const b = data.dims.business, mx = Math.max(1, ...b.tiers.map(t => t.ytd));
    if (!b.linked) return frame("inst", "D5", "合同归属金额", "", "pt-business.html?tab=business", PT.empty("未匹配到销售合同", "请核对合同号与会计期。"));
    const SHORT = { 总代: "总代", 铂金: "铂金", 金牌: "金牌", 银牌: "银牌", 注册二级: "注册二级", 方案伙伴: "ISV 方案" };
    const rows = b.tiers.map(t => `<a href="pt-business.html?tab=business&tier=${encodeURIComponent(t.tier)}" class="lb" title="${esc(t.label)} · ${t.partners} 家">${esc(SHORT[t.tier] || t.label)}<small>${t.partners}</small></a><span class="bar"><i style="width:${Math.max(0, t.ytd / mx) * 100}%"></i></span>
      <span class="v">${esc(PT.money(t.ytd).replace(" ", ""))}</span><span class="delta ${t.yoy >= 0 ? "up" : "down"}">${t.yoy == null ? "—" : (t.yoy >= 0 ? "▲+" : "▼−") + Math.abs(t.yoy * 100).toFixed(0) + "%"}</span>`).join("");
    return frame("inst", "D5", "合同归属金额", "按认证", "pt-business.html?tab=business", `<div class="tierx">${rows}</div>`);
  }
  function watchFrame() {
    const w = data.dims.watch;
    const hits = w.hits.slice(0, 2).map(h => `<div data-tab="watch" class="hit2 ${h.severity === "高" ? "" : "mid"}">${PT.flag(h.level, h.scope)}<span class="t">${PT.pname(h.pid, h.partner)} · ${esc(h.kind)}</span><span class="d" title="${esc(h.text)}">${esc(h.text)}</span></div>`).join("");
    const more = w.total > 2 ? `<div class="cnote">另有 ${w.total - 2} 项命中 · 生效名单 ${w.lists} 条</div>` : "";
    return frame("inst", "D6", "动态与黑黄名单", "", "pt-watch.html", `<div class="hits">${hits || `<div class="cnote">${w.supplied ? "当前没有名单命中" : "未提供风险名单"}</div>`}</div>${more}`, w.high > 0);
  }

  function renderTicker() {
    const t = document.getElementById("ticker"), evs = data.ticker;
    t.hidden = !evs.length;
    const item = e => `<span class="tk"><span class="d">${esc((e.date || "").slice(5).replace("-", "."))}</span><span class="m ${e.polarity > 0 ? "p" : e.polarity < 0 ? "n" : "z"}">${e.polarity > 0 ? "▲" : e.polarity < 0 ? "▼" : "●"}</span><b>${esc(e.partner)}</b>${esc(e.title)}</span>`;
    const run = evs.map(item).join("");
    t.innerHTML = `<a class="tag" href="pt-watch.html?tab=events">伙伴动态 ↗</a><div class="lane"><div class="track">${run}${reduce ? "" : run}</div></div>`;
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

  let ro = null, redrawTimer;
  function render() {
    renderMeta(); renderKpis();
    room.innerHTML = relFrame() + actFrame() + `<article class="fx r-map" data-module-id="pt_radar"><header class="fx-h"><b>伙伴态势图</b><span class="en">${data.radar.nodes.length < data.radar.total ? "展示 " + data.radar.nodes.length + " / " + data.radar.total + " 家" : "环为伙伴池，颜色看高层联系"}</span><a class="go" href="pt-relation.html">查看</a></header>
      <div class="fx-b"><div class="constel" id="radar"></div><div class="radar-foot"><span class="leg">${["活跃", "在册", "需重建", "断档"].map(x => `<span><i class="bg-${x}"></i>${x}</span>`).join("")}<span><i class="k-blank"></i>空白</span><span><i class="k-hit"></i>名单命中</span></span>
        <span class="en rings">${data.radar.rings.filter(g=>g.count).map(g => `<a href="pt-relation.html?pool=${encodeURIComponent(g.name)}" title="${esc(g.name)} ${g.count} 家">${esc(g.name)} ${g.count}</a>`).join("")}</span></div></div></article>`
      + briefFrame() + `<div class="r-inst">${peopleFrame()}${resFrame()}${bizFrame()}${watchFrame()}</div>`;
    const box = document.getElementById("radar");
    drawRadar(box);
    fit();
    ro?.disconnect();
    clearTimeout(redrawTimer);
    let size = [box.clientWidth,box.clientHeight].join(",");
    ro = new ResizeObserver(() => {
      const next = [box.clientWidth,box.clientHeight].join(",");
      if (next === size) return;
      size = next; clearTimeout(redrawTimer);
      redrawTimer = setTimeout(() => { drawRadar(box); fit(); }, 120);
    });
    ro.observe(box);
    renderTicker();
  }

  async function load() {
    if (!data) {
      kpiBox.innerHTML = Array(6).fill(`<div class="kc">${HRUI.skeleton(70)}</div>`).join("");
      room.innerHTML = `<div class="fx r-map"><div class="fx-b">${HRUI.skeleton(420)}</div></div>`;
    }
    try {
      data = await PT.api("cockpit");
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
  fsBtn.hidden = !document.fullscreenEnabled;
  fsBtn.addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => PT.toast("当前浏览器未允许全屏")));
  document.addEventListener("fullscreenchange", () => { fsBtn.textContent = document.fullscreenElement ? "退出全屏" : "全屏"; });
  XF.agent.register("pt-cockpit.html", { getState: () => ({}) });
  load();
})();
