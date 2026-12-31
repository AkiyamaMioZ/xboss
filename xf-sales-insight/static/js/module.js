/* 二级专题页：一个模块的大图 + 关键数字 + 可排序数据表 + 导出。
 * 筛选与首页一致并同步到 URL；←/→ 切换专题，Esc 返回总览。 */
(async function () {
  const { fmt, esc, Charts } = XF;
  const MOD = XF.modules;
  XF.renderNav("overview.html");
  const meta = await XF.getMeta();
  const O = meta.options;

  const sp = new URLSearchParams(location.search);
  const id = MOD.get(sp.get("id")) ? sp.get("id") : "trend_monthly";
  const m = MOD.get(id);

  // ---------- 筛选 ----------
  const u = XF.filtersFromURL();
  const st = { from: null, to: null, bu_lv1: u.bu_lv1 || [], rep_office: u.rep_office || [] };
  const state = { segMode: sp.get("seg") === "pct" ? "pct" : "abs" };
  const pc = XF.periodControl(document.getElementById("period-ctl"), meta.periods,
    u.period_from && u.period_to ? { from: u.period_from, to: u.period_to } : null,
    r => { st.from = r.from; st.to = r.to; load(); });
  st.from = pc.from; st.to = pc.to;
  const msBu = XF.multiSelect(document.getElementById("f-bu"), { label: "经营单元", options: O.bu_lv1, value: st.bu_lv1, onChange: v => { st.bu_lv1 = v; load(); } });
  const msOffice = XF.multiSelect(document.getElementById("f-office"), { label: "代表处", options: O.rep_office, value: st.rep_office, onChange: v => { st.rep_office = v; load(); } });
  const filters = () => ({ period_from: st.from, period_to: st.to, bu_lv1: st.bu_lv1, rep_office: st.rep_office });
  const ctx = () => MOD.context({ filters: filters(), O, compact: false, state });

  // ---------- 标题 / 前后切换 ----------
  document.title = `${m.title} · xFusion 经营分析`;
  document.getElementById("title").textContent = m.title;
  document.getElementById("crumb-eng").textContent = m.eng || "";
  document.getElementById("chart-title").textContent = m.title;
  document.getElementById("chart-hint").textContent = m.hint || "";
  const order = MOD.order, i = order.indexOf(id);
  const prevId = order[(i - 1 + order.length) % order.length], nextId = order[(i + 1) % order.length];
  document.getElementById("prev-name").textContent = MOD.get(prevId).title;
  document.getElementById("next-name").textContent = MOD.get(nextId).title;
  const go = target => { location.href = MOD.url(target, filters()); };
  const home = () => { location.href = document.getElementById("back").href; };
  document.getElementById("prev").addEventListener("click", () => go(prevId));
  document.getElementById("next").addEventListener("click", () => go(nextId));
  document.addEventListener("keydown", e => {
    if (e.target.closest("input, textarea, select, .chat-panel, .ms-pop, .nav, .section-nav")) return;
    if (e.key === "ArrowLeft") go(prevId);
    else if (e.key === "ArrowRight") go(nextId);
    else if (e.key === "Escape" && !document.querySelector(".chat-panel:not(.hidden)")) home();
  });

  // 产品段构成：金额 / 占比
  if (m.toggle) {
    const box = document.getElementById("extra-tools");
    box.innerHTML = `<span class="label">展示</span><div class="seg" id="seg"><button type="button" data-m="abs">金额</button><button type="button" data-m="pct">占比</button></div>`;
    box.querySelector("#seg").addEventListener("click", e => { if (e.target.dataset.m) setSegMode(e.target.dataset.m); });
  }
  function setSegMode(mode) {
    state.segMode = mode;
    document.querySelectorAll("#seg button").forEach(b => b.classList.toggle("on", b.dataset.m === mode));
    if (chart.data) chart.set(chart.data);
    syncURL();
  }

  // ---------- 大图 ----------
  const chart = Charts.mount(document.getElementById("c-main"), (T, d) => m.chart(T, d, ctx()), (p, d) => m.click && m.click(p, d, ctx()));

  // ---------- 表格（点击表头排序） ----------
  let table = null;
  const sortState = { sort: null, dir: "desc" };
  const tbl = document.getElementById("tbl");
  const cellFmt = { money: v => (v == null ? "-" : fmt.yuan(v)), int: v => (v == null ? "-" : fmt.int(v)), pct: v => (v == null ? "-" : fmt.pct(v)), text: v => esc(v) };
  function renderTable() {
    if (!table) return;
    const { head, types } = table;
    let rows = table.rows;
    if (sortState.sort != null) {
      const k = +sortState.sort, s = sortState.dir === "asc" ? 1 : -1;
      rows = rows.slice().sort((a, b) => ((a[k] ?? -Infinity) > (b[k] ?? -Infinity) ? 1 : (a[k] ?? -Infinity) < (b[k] ?? -Infinity) ? -1 : 0) * s);
    }
    tbl.innerHTML = `<thead><tr>${head.map((h, j) => `<th data-sort="${j}" class="${types[j] !== "text" ? "r" : ""}">${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map((v, j) => `<td class="${types[j] !== "text" ? "r" : ""}">${cellFmt[types[j]](v)}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${head.length}" class="empty">当前筛选下没有数据</td></tr>`}</tbody>`;
    XF.bindSort(tbl.tHead, sortState, renderTable);
    document.getElementById("tbl-count").textContent = `${rows.length} 行`;
  }
  document.getElementById("export").addEventListener("click", () => {
    if (table) XF.downloadCSV(`${m.title}_${fmt.periodRange(st.from, st.to)}.csv`, table.head, table.rows);
  });

  function renderStats(list) {
    document.getElementById("stats").innerHTML = (list || []).map(s =>
      `<div class="stat"><div class="s-label">${esc(s.label)}</div><div class="s-value num">${esc(s.value)}</div>${s.sub ? `<div class="s-sub">${esc(s.sub)}</div>` : ""}</div>`).join("")
      || `<div class="stat"><div class="s-label">暂无</div></div>`;
  }

  // ---------- 加载 ----------
  function syncURL() {
    XF.replaceSalesURL(MOD.url(id, Object.assign(filters(), m.toggle && state.segMode === "pct" ? { seg: "pct" } : {})));
    document.getElementById("back").href = document.getElementById("crumb-home").href = XF.salesURL("overview.html?" + XF.toQuery(filters()));
    document.getElementById("to-detail").href = XF.detailURL(filters());
    const a = m.analysis;
    const toA = document.getElementById("to-analysis");
    toA.classList.toggle("hidden", !a);
    if (a) toA.href = XF.salesURL("analysis.html?" + XF.toQuery(Object.assign(filters(), { dim: a.dim, split: a.split || "-" })));
  }
  let request = 0;
  async function load() {
    const ticket = ++request;
    table = null;
    document.getElementById("export").disabled = true;
    document.getElementById("scope-text").textContent =
      `${fmt.periodRange(st.from, st.to)} · ${st.bu_lv1.length ? st.bu_lv1.join("、") : "全部经营单元"} · ${st.rep_office.length ? st.rep_office.join("、") : "全部代表处"}`;
    syncURL();
    chart.loading(true);
    const c = ctx();
    try {
      const data = await m.load(c);
      if (ticket !== request) return;
      chart.set(data);
      table = m.table ? m.table(data, c) : null;
      renderTable();
      renderStats(m.stats ? m.stats(data, c) : []);
      document.getElementById("export").disabled = !table;
      document.dispatchEvent(new CustomEvent("xf:ready"));
    } catch (error) {
      if (ticket === request) XF.salesError(error);
    } finally {
      if (ticket === request) chart.loading(false);
    }
  }

  // ---------- Agent 页面适配器 ----------
  XF.agent.register("module.html", {
    getState: () => Object.assign({ id, title: m.title }, filters(), m.toggle ? { product_seg_mode: state.segMode } : {}),
    async set_filters({ filters: f, mode }) {
      if (mode === "replace") { const d = pc.presets[0]; st.from = d.from; st.to = d.to; st.bu_lv1 = []; st.rep_office = []; }
      if (f.period_from) st.from = f.period_from;
      if (f.period_to) st.to = f.period_to;
      if (f.bu_lv1) st.bu_lv1 = f.bu_lv1;
      if (f.rep_office) st.rep_office = f.rep_office;
      pc.set(st.from, st.to); msBu.value = st.bu_lv1; msOffice.value = st.rep_office;
      await load();
      return document.getElementById("scope-text").textContent;
    },
    async export_data() {
      if (!table) throw new Error("请先等待查询完成再导出");
      document.getElementById("export").click();
      return `已导出「${m.title}」数据`;
    },
  });

  if (m.toggle) setSegMode(state.segMode);
  await load();
})().catch(XF.salesError);
