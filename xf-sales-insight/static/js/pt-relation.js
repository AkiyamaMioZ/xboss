/* 关系与动作：维度 ① 组织型关系 + ② 关键拓展动作。
 *   左：每家伙伴的关系指数、三层对等状态、七项动作（实心 = 今年做过，红框 = 超期）；点行打开伙伴画像。
 *   右上：伙伴经理（人力库里的人），名下伙伴、单点关系、近 90 天动作；点名字打开人力画像。
 *   右下：每月关键动作（按七项堆叠）。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-relation.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const sp = new URLSearchParams(location.search);
  let pool = sp.get("pool") || "focus", owner = sp.getAll("owner"), q = sp.get("q") || "", view = sp.get("view") || "";
  const openPid = sp.get("pid");
  let data = null, chart = null;
  const meta = await PT.getMeta().catch(() => null);
  if (!meta) return PT.failure();
  const extra = Object.fromEntries(["gap", "hi", "late", "action", "unlinked", "single"].filter(k => sp.has(k)).map(k => [k, sp.get(k)]));
  const applied = [
    extra.gap && "高层联系待核", extra.hi, extra.late && "动作到期或未登记",
    PT.KINDS.find(([k]) => k === extra.action)?.[1], extra.single && "仅接口人在线",
    extra.unlinked === "1" && "负责人工号待核对", extra.unlinked === "0" && "负责人工号已匹配"
  ].filter(Boolean);
  if (applied.length) PT.filterNote(applied.join(" · "), "pt-relation.html");
  const ownerLabels = new Map(meta.owners.map(o => [o.emp_id, meta.owners.some(v => v.name === o.name && v.emp_id !== o.emp_id) ? o.name + " · " + o.emp_id : o.name]));
  const ownerMs = XF.multiSelect(document.getElementById("f-owner"), { label: "负责人", options: [...ownerLabels.values()],
    value: owner.map(id => ownerLabels.get(id)).filter(Boolean),
    onChange: v => { owner = [...ownerLabels].filter(([, label]) => v.includes(label)).map(([id]) => id); load(); } });
  document.getElementById("f-owner").hidden = !ownerLabels.size;
  const segPool = document.getElementById("pool");
  const paintSeg = () => segPool.querySelectorAll("button").forEach(b => { b.classList.toggle("on", b.dataset.v === pool); b.setAttribute("aria-checked", String(b.dataset.v === pool)); });
  segPool.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; pool = b.dataset.v; paintSeg(); load(); });
  paintSeg();
  const qIn = document.getElementById("q");
  qIn.value = q;
  let timer;
  qIn.addEventListener("input", () => {
    q = qIn.value.trim(); syncURL(); clearTimeout(timer); timer = setTimeout(load, 140);
  });

  function syncURL() {
    const p = {...extra};
    if (pool !== "focus") p.pool = pool;
    if (owner.length) p.owner = owner;
    if (q) p.q = q;
    if (view) p.view = view;
    XF.ops.replaceDetail("pt-relation.html" + (Object.keys(p).length ? "?" + XF.toQuery(p) : ""));
  }

  function renderTable() {
    const rows = data.rows;
    const late = r => r.overdue.map(o => o.label);
    const th = `<thead><tr><th>伙伴</th><th>负责人</th><th>关系指数</th><th>高层</th><th>中层</th><th>接口人</th><th title="业务对标 · 高层拜访 · 组织对接 · 赋能培训 · 联合拜访 ｜ 政策解读 · 圈子活动">七项动作</th><th class="r">待核</th><th>最近动作</th></tr></thead>`;
    const lastOf = r => Object.values(r.last).sort().pop();
    const body = rows.map(r => `<tr class="click" data-pid="${esc(r.pid)}" data-tab="${view === "actions" ? "actions" : "relation"}">
      <td><b>${PT.pname(r.pid, r.name)}</b> ${r.core ? `<span class="tag2 hi" style="height:18px">${r.pool === "战核" ? "战核" : "前五"}</span>` : ""}${r.flags.map(f => " " + PT.flag(f, "")).join("")}<div class="muted" style="font-size:11.5px">${esc(r.tier ? PT.TIER_LABEL[r.tier] : "未标注")} · ${esc(r.industry || "")}${r.rank ? ` · 排名 ${r.rank}` : ""}</div></td>
      <td>${PT.who(r.owner)}</td><td>${PT.idx(r.index)}</td>${r.levels.map(l => `<td>${PT.rs(l.status)}</td>`).join("")}
      <td>${PT.dot7(Object.keys(r.ytd), late(r))}</td><td class="r">${r.overdue.length ? `<b style="color:var(--risk)">${r.overdue.length}</b>` : "0"}</td>
      <td class="muted">${lastOf(r) ? PT.mdShort(lastOf(r)) : "—"}</td></tr>`).join("");
    document.getElementById("tbl").innerHTML = th + `<tbody>${body || `<tr><td colspan="9" class="muted">没有符合条件的伙伴</td></tr>`}</tbody>`;
    PT.table(document.getElementById("tbl"),"relations",rows,[[24,r=>r.name,true],[9,r=>r.owner?.name,true],[13,r=>r.index],
      [9,r=>r.levels[0].last],[9,r=>r.levels[1].last],[9,r=>r.levels[2].last],[12,r=>Object.keys(r.ytd).length],[6,r=>r.overdue.length],[9,lastOf]]);
    const single = rows.filter(r => r.single).length;
    document.getElementById("t-hint").textContent = `${rows.length} 家 · 单点关系 ${single} 家 · 关系指数 = 高层 40% + 中层 35% + 接口人 25%`;
  }
  function renderOwners() {
    const th = `<thead><tr><th>伙伴经理</th><th class="r">名下</th><th class="r">单点</th><th class="r">近 90 天</th><th>今年做过</th><th class="r">待核</th></tr></thead>`;
    document.getElementById("owners").innerHTML = th + `<tbody>${data.owners.map(o => `<tr><td>${PT.who(o.owner)}<div class="muted" style="font-size:11.5px">${esc(o.owner.team || "")}</div></td>
      <td class="r">${o.partners}<span class="muted" style="font-size:11px">（战核 ${o.core}）</span></td><td class="r">${o.single ? `<b style="color:var(--watch)">${o.single}</b>` : 0}</td>
      <td class="r">${o.actions_90}</td><td>${PT.dot7(o.kinds, [])}</td><td class="r">${o.overdue}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">还没有匹配的负责人工号</td></tr>`}</tbody>`;
    PT.table(document.getElementById("owners"),"owners",data.owners,[[26,o=>o.owner.name,true],[21,o=>o.partners],
      [11,o=>o.single],[12,o=>o.actions_90],[19,o=>o.kinds.length],[11,o=>o.overdue]]);
  }
  function renderTrend() {
    const el = document.getElementById("trend");
    if (!data.has_dated_actions) {
      if (chart) { chart.dispose(); chart = null; }
      el.innerHTML = PT.empty("暂无可统计的动作日期", "可在快捷录入中补记，或导入动作明细。");
      document.getElementById("rules").textContent = "";
      return;
    }
    if (!chart) el.replaceChildren();
    const T = XF.readTheme();
    chart = chart || echarts.init(el);
    const kinds = data.kinds;
    const shades = XF.shades(PT.tone("ice"), 5);
    const grey = XF.shades(T.dark ? "#a3a5ac" : "#55575e", 2);
    const base = XF.baseOption(T);
    chart.setOption(Object.assign(base, {
      grid: { left: 4, right: 8, top: el.clientWidth < 470 ? 59 : 36, bottom: 2, containLabel: true },
      legend: Object.assign(base.legend, { top: 0, right: 0, itemWidth: 9, itemHeight: 9, textStyle: { color: T.text2, fontSize: 11 } }),
      tooltip: Object.assign(base.tooltip, { trigger: "axis" }),
      xAxis: XF.catAxis(T, { data: data.monthly.map(m => m.month + "月") }),
      yAxis: XF.valAxis(T, { splitNumber: 3, axisLabel: { color: T.text3, fontSize: 10, formatter: v => v } }),
      series: kinds.map((k, i) => ({ name: k.label, type: "bar", stack: "a", barMaxWidth: 22, data: data.monthly.map(m => m[k.key]),
        itemStyle: { color: k.five ? shades[i] : grey[i - 5] } })),
    }), true);
    const r = data.rules;
    document.getElementById("rules").textContent = `活跃 ≤ ${r.active} 天，断档 > ${r.keep} 天`;
  }
  new ResizeObserver(() => chart && chart.resize()).observe(document.getElementById("trend"));
  window.addEventListener("xf:theme", () => data && renderTrend());

  let request = 0;
  async function load() {
    const id = ++request;
    syncURL();
    if (!data) document.getElementById("tbl").innerHTML = `<tbody><tr><td>${HRUI.skeleton(360)}</td></tr></tbody>`;
    try { const result = await PT.api("relations", { pool, owner, q, ...extra }); if (id !== request) return; data = result; }
    catch (err) {
      if (id !== request) return;
      document.getElementById("tbl").innerHTML = `<tbody><tr><td>${HRUI.errorBox("数据暂时取不到", "retry")}</td></tr></tbody>`;
      document.getElementById("retry")?.addEventListener("click", load);
      return;
    }
    document.getElementById("period").textContent = `${data.rows.length} 家伙伴 · ${data.owners.length} 位负责人`;
    renderTable(); renderOwners(); renderTrend();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  PT.bind(document.querySelector("main"), load);
  document.getElementById("quick").addEventListener("click", () => PT.openInput({ onSaved: load }));
  XF.agent.register("pt-relation.html", { getState: () => ({ pool, owner, q }) });
  await load();
  if (openPid) PT.openPartner(openPid, { tab: view === "actions" ? "actions" : "relation", onChange: load });
})();
