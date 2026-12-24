/* 人才结构二级专题页：大图 + 关键数字 + 可排序数据表 + 导出（与经营看板 module.js 同构）。 */
(async function () {
  const { fmt, esc, Charts } = XF;
  const MOD = HR.modules;
  const metaP = HR.getMeta();
  XF.renderNav("hr.html", { app: "hr", meta: metaP });
  const meta = await metaP;

  const sp = new URLSearchParams(location.search);
  const id = MOD.get(sp.get("id")) ? sp.get("id") : "dept_headcount";
  const m = MOD.get(id);

  let filters = HR.filtersFromURL(meta);
  const bar = HR.filterBar(document.getElementById("filters"), meta, filters, f => { filters = f; load(); });
  const ctx = () => MOD.context({ filters, meta, compact: false });

  // ---------- 标题 / 前后切换 ----------
  document.title = `${m.title} · xBoss 人力资源`;
  document.getElementById("title").textContent = m.title;
  document.getElementById("crumb-eng").textContent = m.eng || "";
  document.getElementById("chart-title").textContent = m.title;
  document.getElementById("chart-hint").textContent = m.hint || "";
  const order = MOD.order, i = order.indexOf(id);
  const prevId = order[(i - 1 + order.length) % order.length], nextId = order[(i + 1) % order.length];
  document.getElementById("prev-name").textContent = MOD.get(prevId).title;
  document.getElementById("next-name").textContent = MOD.get(nextId).title;
  const go = target => { location.href = MOD.url(target, filters); };
  const home = () => { location.href = "hr.html?" + XF.toQuery(filters); };
  document.getElementById("prev").addEventListener("click", () => go(prevId));
  document.getElementById("next").addEventListener("click", () => go(nextId));
  document.getElementById("back").addEventListener("click", e => { e.preventDefault(); home(); });
  document.getElementById("crumb-home").addEventListener("click", e => { e.preventDefault(); home(); });
  document.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.target.closest("input, textarea, select, .ms-pop, .nav, .section-nav, .chat-panel") ||
        document.querySelector(".chat-panel:not(.hidden), .ms-pop, .nav [aria-expanded=true]")) return;
    if (e.key === "ArrowLeft") go(prevId);
    else if (e.key === "ArrowRight") go(nextId);
    else if (e.key === "Escape") home();
  }, true);

  document.getElementById("c-main").classList.toggle("hr-departments", id === "kpi_overview");
  const chart = Charts.mount(document.getElementById("c-main"), (T, d) => m.chart(T, d, ctx()), (p, d) => m.click && m.click(p, d, ctx()));

  // ---------- 表格 ----------
  let table = null, visibleRows = [];
  const tableTitle = document.querySelector(".m-table h3");
  const toPeople = document.getElementById("to-review");
  const sortState = { sort: null, dir: "desc" };
  const tbl = document.getElementById("tbl");
  const cellFmt = { int: v => (v == null ? "-" : fmt.int(v)), pct: v => (v == null ? "-" : fmt.pct(v)), text: v => esc(v ?? "-") };
  function renderTable() {
    if (!table) return;
    const { head, types } = table;
    let rows = table.rows;
    if (sortState.sort != null) {
      const k = +sortState.sort, s = sortState.dir === "asc" ? 1 : -1;
      const key = v => (v == null || v === "-" ? -Infinity : isNaN(+v) ? v : +v);
      rows = rows.slice().sort((a, b) => (key(a[k]) > key(b[k]) ? 1 : key(a[k]) < key(b[k]) ? -1 : 0) * s);
    }
    visibleRows = rows;
    const cell = (row, j) => {
      const text = cellFmt[types[j]](row[j]), url = table.link?.(row,j);
      if (!url) return text;
      const type = ["正式","合作"].includes(head[j]) ? head[j] : "";
      return `<a class="hr-roster-link" href="${esc(url)}" title="${esc(row[0])} · 查看${type}人员名单">${text}</a>`;
    };
    tbl.innerHTML = `<thead><tr>${head.map((h, j) => `<th data-sort="${j}" class="${types[j] !== "text" ? "r" : ""}">${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map((v, j) => `<td class="${types[j] !== "text" ? "r" : ""}">${cell(r,j)}</td>`).join("")}</tr>`).join("")
        || `<tr><td colspan="${head.length}" class="empty">当前筛选下没有数据</td></tr>`}</tbody>`;
    XF.bindSort(tbl.tHead, sortState, renderTable);
    document.getElementById("tbl-count").textContent = `${rows.length} 行`;
  }
  document.getElementById("export").addEventListener("click", () => {
    if (!table) return;
    const prefix = table.csvPrefix || [];
    const labels = prefix.map(([k])=>k), values = prefix.map(([,v])=>v);
    XF.downloadCSV(`${m.title}_${meta.snapshot || ""}.csv`, [...labels,...table.head],
      visibleRows.map(row=>[...values,...row]));
  });
  function renderStats(list) {
    document.getElementById("stats").innerHTML = (list || []).map(s =>
      `<div class="stat"><div class="s-label">${esc(s.label)}</div><div class="s-value num">${esc(s.value)}</div>${s.sub ? `<div class="s-sub">${esc(s.sub)}</div>` : ""}</div>`).join("")
      || `<div class="stat"><div class="s-label">暂无</div></div>`;
  }

  let requestNumber = 0;
  async function load() {
    const current = ++requestNumber;
    document.getElementById("scope-text").textContent = HR.scopeText(meta, filters);
    document.getElementById("to-review").href = HR.reviewURL(filters);
    XF.ops.replaceDetail(MOD.url(id, filters));
    chart.loading(true);
    const c = ctx();
    const data = await m.load(c);
    if (current !== requestNumber) return;
    if (id === "dept_headcount") {
      const count = data.department ? data.total : data.reduce((n, r) => n + r.cnt, 0);
      HR.showScope(HR.scopeText(meta, filters), `在岗 ${count} 人`);
    }
    MOD.describe(document.getElementById("c-main"),id,data);
    if (id === "dept_headcount") {
      const focus = Boolean(data.department);
      document.getElementById("chart-title").textContent = focus ? data.title : m.title;
      document.getElementById("chart-hint").textContent = focus ? "点击色块查看人员" : m.hint;
      tableTitle.textContent = focus ? data.unit + "明细" : "数据明细";
      document.querySelector(".module-screen").classList.toggle("hr-by-position",focus);
      document.querySelector("#c-main").classList.toggle("hr-single-group",Boolean(data.single));
      if (focus) toPeople.href = data.roster();
      toPeople.textContent = focus ? "人员名单 →" : "查看人员 →";
    }
    chart.set(data); chart.loading(false);
    const nextTable = m.table ? m.table(data, c) : null;
    if (table?.head.join() !== nextTable?.head.join()) sortState.sort = null;
    table = nextTable;
    renderTable();
    renderStats(m.stats ? m.stats(data, c) : []);
  }

  // ---------- Agent 页面适配器（人力资源） ----------
  XF.agent.register("hr-module.html", {
    getState: () => Object.assign({}, filters, { id, title: m.title }),
    async set_filters({ filters: f, mode }) {
      filters = mode === "replace" ? Object.assign({}, f) : Object.assign({}, filters, f);
      bar.set(filters);
      await load();
      return HR.scopeText(meta, filters);
    },
    async export_data() { document.getElementById("export").click(); return "已导出当前专题数据"; },
  });

  load().then(() => document.dispatchEvent(new CustomEvent("xf:ready")));
})();
