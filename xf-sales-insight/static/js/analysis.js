/* 多维分析页：任意维度 × 可选拆分维度，自动折叠长尾为“其他”，图表 + 透视表 + 导出。 */
(async function () {
  const { api, fmt, esc, Charts, baseOption, catAxis, valAxis } = XF;
  XF.renderNav("analysis.html");
  const meta = await XF.getMeta();
  const L = Object.fromEntries(meta.fields.map(f => [f.key, f.label]));
  const DIMS = meta.fields.filter(f => f.role === "dim").map(f => f.key);
  const MAX_SERIES = 7; // 分类色只有 7 个，多出的系列并入“其他”
  const OTHER = "其他";

  // 全部视图状态都从 URL 读取、并同步回 URL：Agent 跨页跳转和撤销都依赖这一点
  const sp = new URLSearchParams(location.search);
  const uf = XF.filtersFromURL();
  const FILTER_DIMS = ["bu_lv1", "rep_office", "product_seg", "sub_industry", "report_item_l2"];
  const st = {
    dim: DIMS.includes(sp.get("dim")) ? sp.get("dim") : "rep_office",
    split: sp.has("split") ? (sp.get("split") === "-" ? "" : sp.get("split")) : "product_seg",
    measure: sp.get("measure") === "cnt" ? "cnt" : "amount",
    ctype: ["bar", "hbar", "line", "pie"].includes(sp.get("ctype")) ? sp.get("ctype") : "bar",
    top: ["0", "10", "15", "20"].includes(sp.get("top")) ? +sp.get("top") : 15,
    from: null, to: null,
    filters: Object.fromEntries(FILTER_DIMS.filter(d => uf[d]).map(d => [d, uf[d]])),
  };
  if (st.split === st.dim || (st.split && !DIMS.includes(st.split))) st.split = "";

  // ---------- 控件 ----------
  const pc = XF.periodControl(document.getElementById("period-ctl"), meta.periods,
    uf.period_from && uf.period_to ? { from: uf.period_from, to: uf.period_to } : null,
    r => { st.from = r.from; st.to = r.to; load(); });
  st.from = pc.from; st.to = pc.to;
  const dimSel = document.getElementById("dim"), splitSel = document.getElementById("split"), topSel = document.getElementById("top");
  dimSel.innerHTML = DIMS.map(d => `<option value="${d}">${L[d]}</option>`).join("");
  splitSel.innerHTML = `<option value="">不拆分</option>` + DIMS.map(d => `<option value="${d}">${L[d]}</option>`).join("");
  dimSel.addEventListener("change", () => { st.dim = dimSel.value; if (st.split === st.dim) st.split = ""; paintControls(); load(); });
  splitSel.addEventListener("change", () => { st.split = splitSel.value === st.dim ? "" : splitSel.value; paintControls(); load(); });
  function seg(id, key) {
    document.getElementById(id).addEventListener("click", e => {
      const v = e.target.dataset.v; if (!v) return;
      st[key] = v; paintControls(); render();
    });
  }
  seg("measure", "measure"); seg("ctype", "ctype");
  topSel.addEventListener("change", e => { st.top = +e.target.value; render(); });

  const fbar = document.getElementById("fbar"), msF = {};
  FILTER_DIMS.forEach(d => {
    const div = document.createElement("div"); fbar.appendChild(div);
    msF[d] = XF.multiSelect(div, { label: L[d], options: meta.options[d], value: st.filters[d] || [], onChange: v => { st.filters[d] = v; load(); } });
  });

  /** 把 st 画回所有控件（用户操作和 Agent 操作共用） */
  function paintControls() {
    dimSel.value = st.dim; splitSel.value = st.split; topSel.value = String(st.top);
    ["measure", "ctype"].forEach(k => document.querySelectorAll(`#${k} button`).forEach(b => b.classList.toggle("on", b.dataset.v === st[k])));
    pc.set(st.from, st.to);
    FILTER_DIMS.forEach(d => { msF[d].value = st.filters[d] || []; });
  }
  function syncURL() {
    const q = Object.assign({ period_from: st.from, period_to: st.to }, st.filters,
      { dim: st.dim, split: st.split || "-", ctype: st.ctype, measure: st.measure, top: String(st.top) });
    history.replaceState(null, "", "analysis.html?" + XF.toQuery(q));
  }
  paintControls();

  // ---------- 数据整形 ----------
  let raw = [];
  /** 把 agg 行整形为 {rows:[行值], cols:[系列值], cell(r,c), rowTotal(r)}，并折叠长尾 */
  function shape() {
    const m = st.measure;
    const rowTot = new Map(), colTot = new Map();
    raw.forEach(r => {
      rowTot.set(r[st.dim], (rowTot.get(r[st.dim]) || 0) + r[m]);
      if (st.split) colTot.set(r[st.split], (colTot.get(r[st.split]) || 0) + r[m]);
    });
    const pie = st.ctype === "pie";
    const timeAxis = st.dim === "period" && !pie;   // 时间轴保持时间顺序、不折叠
    const topN = pie ? MAX_SERIES - 1 : st.top;     // 饼图最多 6 块 + “其他”
    let rows = [...rowTot.keys()];
    if (timeAxis) rows.sort();
    else rows.sort((a, b) => rowTot.get(b) - rowTot.get(a));
    let rowFold = false;
    if (!timeAxis && topN && rows.length > topN) { rows = rows.slice(0, topN); rowFold = true; }
    const keepRow = new Set(rows);
    if (rowFold) rows.push(OTHER);

    let cols = st.split ? [...colTot.keys()].sort((a, b) => colTot.get(b) - colTot.get(a)) : ["_"];
    let colFold = false;
    if (st.split && cols.length > MAX_SERIES) { cols = cols.slice(0, MAX_SERIES - 1); colFold = true; }
    const keepCol = new Set(cols);
    if (colFold) cols.push(OTHER);

    const cells = new Map();
    raw.forEach(r => {
      const rk = keepRow.has(r[st.dim]) ? r[st.dim] : OTHER;
      const ck = st.split ? (keepCol.has(r[st.split]) ? r[st.split] : OTHER) : "_";
      const key = rk + "\u0001" + ck;
      cells.set(key, (cells.get(key) || 0) + r[m]);
    });
    const cell = (r, c) => cells.get(r + "\u0001" + c) || 0;
    const rowTotal = r => cols.reduce((s, c) => s + cell(r, c), 0);
    const grand = rows.reduce((s, r) => s + rowTotal(r), 0);
    return { rows, cols, cell, rowTotal, grand };
  }

  // 颜色跟随实体：按 meta 中的全量排序分配；“其他”固定灰色
  function seriesColor(T, c, i) {
    if (c === OTHER) return T.other;
    if (!st.split) return T.palette[0];
    const order = meta.options[st.split];
    const idx = order ? order.indexOf(c) : i;
    return idx >= 0 && idx < T.palette.length ? T.palette[idx] : T.palette[i % T.palette.length];
  }

  const vfmt = v => st.measure === "amount" ? fmt.money(v) : fmt.int(v);
  const chart = Charts.mount(document.getElementById("c-main"), (T, S) => {
    const base = baseOption(T);
    const label = r => st.dim === "period" && r !== OTHER ? fmt.period(r) : r;
    const vAx = valAxis(T, { axisLabel: { color: T.text3, fontSize: 11, formatter: vfmt } });
    if (st.ctype === "pie") {
      return Object.assign(base, {
        tooltip: Object.assign(base.tooltip, { formatter: p => `${esc(p.name)}<br><b>${vfmt(p.value)}</b>（${p.percent}%）` }),
        legend: Object.assign(base.legend, { type: "scroll", orient: "vertical", right: 0, top: "middle" }),
        series: [{ type: "pie", radius: ["40%", "72%"], center: ["42%", "52%"], padAngle: 1, itemStyle: { borderRadius: 4 },
          data: S.rows.map((r, i) => ({ name: label(r), value: S.rowTotal(r),
            itemStyle: { color: r === OTHER ? T.other : (i < T.palette.length ? T.palette[i] : T.other) } })),
          label: { color: T.text2, formatter: p => `${p.name} ${p.percent}%` }, labelLine: { lineStyle: { color: T.axis } } }],
      });
    }
    const horizontal = st.ctype === "hbar";
    const cats = S.rows.map(label);
    const series = S.cols.map((c, i) => ({
      name: c === "_" ? L[st.measure === "amount" ? "amount_cny" : "contract_no"] : c,
      type: st.ctype === "line" ? "line" : "bar",
      stack: st.split && st.ctype !== "line" ? "s" : undefined,
      data: S.rows.map(r => S.cell(r, c)),
      barMaxWidth: horizontal ? 16 : 28, smooth: true, showSymbol: false, symbolSize: 8, lineStyle: { width: 2 },
      itemStyle: { color: seriesColor(T, c, i), borderColor: st.split ? T.surface : undefined, borderWidth: st.split ? 1 : 0,
        borderRadius: st.split ? 0 : (horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]) },
      emphasis: { focus: "series" },
    }));
    const cAx = catAxis(T, { data: horizontal ? cats.slice().reverse() : cats,
      axisLabel: { color: T.text2, fontSize: 11, interval: horizontal ? 0 : "auto", rotate: !horizontal && cats.length > 12 && st.dim !== "period" ? 30 : 0, width: 120, overflow: "truncate" } });
    if (horizontal) series.forEach(s => s.data.reverse());
    return Object.assign(base, {
      legend: Object.assign(base.legend, { show: !!st.split, type: "scroll", top: 0, left: 0, right: 0 }),
      grid: { left: 8, right: 24, top: st.split ? 40 : 16, bottom: 8, containLabel: true },
      tooltip: Object.assign(base.tooltip, { trigger: "axis", valueFormatter: vfmt, axisPointer: { type: st.ctype === "line" ? "line" : "shadow", shadowStyle: { color: "rgba(127,127,127,.08)" } } }),
      xAxis: horizontal ? vAx : cAx,
      yAxis: horizontal ? cAx : vAx,
      series,
    });
  }, p => {
    // 点击下钻到明细（“其他”不下钻）
    const S = shape();
    const row = st.ctype === "hbar" ? S.rows.slice().reverse()[p.dataIndex] : S.rows[p.dataIndex];
    if (row === OTHER || p.seriesName === OTHER) return;
    const f = currentFilters();
    function narrow(dim, value) {
      if (dim === "period") { f.period_from = value; f.period_to = value; }
      else f[dim] = [value];
    }
    narrow(st.dim, row);
    if (st.split && st.ctype !== "pie") narrow(st.split, p.seriesName);
    location.href = XF.detailURL(f);
  });

  function currentFilters() {
    const f = { period_from: st.from, period_to: st.to };
    Object.entries(st.filters).forEach(([k, v]) => { if (v && v.length) f[k] = v.slice(); });
    return f;
  }

  // ---------- 透视表 ----------
  let lastTable = null;
  function renderPivot(S) {
    const tbl = document.getElementById("pivot");
    const lab = r => st.dim === "period" && r !== OTHER ? fmt.period(r) : r;
    const colsH = st.split ? S.cols : [];
    const head = [L[st.dim], ...colsH, "合计", "占比"];
    const body = S.rows.map(r => [lab(r), ...colsH.map(c => S.cell(r, c)), S.rowTotal(r), S.grand ? S.rowTotal(r) / S.grand : 0]);
    const foot = ["合计", ...colsH.map(c => S.rows.reduce((s, r) => s + S.cell(r, c), 0)), S.grand, 1];
    lastTable = { head, body, foot };
    const td = (v, i, n) => i === 0 ? `<td>${esc(v)}</td>` : i === n - 1 ? `<td class="r">${fmt.pct(v)}</td>` : `<td class="r">${st.measure === "amount" ? fmt.yuan(v) : fmt.int(v)}</td>`;
    tbl.innerHTML = `<thead><tr>${head.map((h, i) => `<th class="${i ? "r" : ""}">${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${body.map(row => `<tr>${row.map((v, i) => td(v, i, row.length)).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr>${foot.map((v, i) => td(v, i, foot.length)).join("")}</tr></tfoot>`;
  }
  document.getElementById("export").addEventListener("click", () => {
    if (!lastTable) return;
    const { head, body, foot } = lastTable;
    XF.downloadCSV(`多维分析_${L[st.dim]}${st.split ? "_" + L[st.split] : ""}.csv`, head, [...body, foot]);
  });

  function render() {
    // 饼图不支持拆分：自动忽略拆分维度
    const S = shape();
    if (st.ctype === "pie" && st.split) { const s = st.split; st.split = ""; const S2 = shape(); st.split = s; chart.set(S2); }
    else chart.set(S);
    renderPivot(S);
    document.getElementById("chart-title").textContent =
      `${L[st.dim]}${st.split ? " × " + L[st.split] : ""} · ${st.measure === "amount" ? "报告金额" : "合同数"}`;
    document.getElementById("chart-hint").textContent =
      `${fmt.periodRange(st.from, st.to)}${st.ctype === "pie" && st.split ? " · 饼图不展示拆分维度" : ""} · 点击图元查看明细`;
    syncURL();
  }

  async function load() {
    chart.loading(true);
    const dims = [st.dim, st.split].filter(Boolean).join(",");
    raw = (await api("agg", Object.assign({ dims }, currentFilters()))).rows;
    chart.loading(false);
    render();
  }

  // ---------- Agent 页面适配器 ----------
  const title = () => document.getElementById("chart-title").textContent;
  XF.agent.register("analysis.html", {
    getState: () => Object.assign({ period_from: st.from, period_to: st.to }, st.filters,
      { dim: st.dim, split: st.split, ctype: st.ctype, measure: st.measure, top: st.top }),
    async set_filters({ filters, mode }) {
      if (mode === "replace") { st.filters = {}; const d = pc.presets[0]; st.from = d.from; st.to = d.to; }
      for (const [k, v] of Object.entries(filters)) {
        if (k === "period_from") st.from = v; else if (k === "period_to") st.to = v; else st.filters[k] = v;
      }
      paintControls(); await load();
      return `${title()}（${fmt.periodRange(st.from, st.to)}）`;
    },
    async set_view(v) {
      const reload = (v.dim && v.dim !== st.dim) || (v.split != null && v.split !== st.split);
      if (v.dim) st.dim = v.dim;
      if (v.split != null) st.split = v.split;
      if (st.split === st.dim) st.split = "";
      if (v.ctype) st.ctype = v.ctype;
      if (v.measure) st.measure = v.measure;
      if (v.top != null) st.top = +v.top;
      paintControls();
      reload ? await load() : render();
      return title();
    },
    async export_data() {
      document.getElementById("export").click();
      return "已导出透视表 CSV";
    },
  });

  load().then(() => document.dispatchEvent(new CustomEvent("xf:ready")));
})();
