/* 多维分析页：任意维度 × 可选拆分维度，自动折叠长尾为“其他”，图表 + 透视表 + 导出。 */
(async function () {
  const { api, fmt, esc, Charts, baseOption, catAxis, valAxis } = XF;
  XF.renderNav("analysis.html");
  const meta = await XF.getMeta();
  const L = Object.fromEntries(meta.fields.map(f => [f.key, f.label]));
  const DIMS = meta.fields.filter(f => f.role === "dim").map(f => f.key);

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
    XF.replaceSalesURL("analysis.html?" + XF.toQuery(q));
  }
  paintControls();

  // ---------- 数据整形 ----------
  let raw = [], request = 0;
  function seriesColor(T, c, i, other) {
    if (c === other) return T.other;
    if (!st.split) return T.palette[0];
    const idx = meta.options[st.split]?.indexOf(c) ?? i;
    return idx >= 0 && idx < T.palette.length ? T.palette[idx] : T.palette[i % T.palette.length];
  }
  const rowLabel = (s,r) => st.dim === "period" && r !== s.other ? fmt.period(r) : s.label(r);

  const vfmt = v => st.measure === "amount" ? fmt.money(v) : fmt.int(v);
  const chart = Charts.mount(document.getElementById("c-main"), (T, S) => {
    const base = baseOption(T);
    const label = r => rowLabel(S,r);
    const vAx = valAxis(T, { axisLabel: { color: T.text3, fontSize: 11, formatter: vfmt } });
    if (st.ctype === "pie") {
      return Object.assign(base, {
        tooltip: Object.assign(base.tooltip, { formatter: p => `${esc(p.name)}<br><b>${vfmt(p.value)}</b>（${p.percent}%）` }),
        legend: Object.assign(base.legend, { type: "scroll", orient: "vertical", right: 0, top: "middle" }),
        series: [{ type: "pie", radius: ["40%", "72%"], center: ["42%", "52%"], padAngle: 1, itemStyle: { borderRadius: 4 },
          data: S.rows.map((r, i) => ({ name: label(r), value: S.rowTotal(r),
            itemStyle: { color: r === S.other ? T.other : (i < T.palette.length ? T.palette[i] : T.other) } })),
          label: { color: T.text2, formatter: p => `${p.name} ${p.percent}%` }, labelLine: { lineStyle: { color: T.axis } } }],
      });
    }
    const horizontal = st.ctype === "hbar";
    const cats = S.rows.map(label);
    const series = S.cols.map((c, i) => ({
      name: st.split ? S.label(c) : L[st.measure === "amount" ? "amount_cny" : "contract_no"],
      type: st.ctype === "line" ? "line" : "bar",
      stack: st.split && st.ctype !== "line" ? "s" : undefined,
      data: S.rows.map(r => S.cell(r, c)),
      barMaxWidth: horizontal ? 16 : 28, smooth: true, showSymbol: false, symbolSize: 8, lineStyle: { width: 2 },
      itemStyle: { color: seriesColor(T, c, i, S.other), borderColor: st.split ? T.surface : undefined, borderWidth: st.split ? 1 : 0,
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
  }, (p, S) => {
    if (!lastTable) return;
    const row = st.ctype === "hbar" ? S.rows.slice().reverse()[p.dataIndex] : S.rows[p.dataIndex];
    const col = st.split && st.ctype !== "pie" ? S.cols[p.seriesIndex] : null;
    if (row === S.other || col === S.other) return;
    const f = currentFilters();
    function narrow(dim, value) {
      if (dim === "period") { f.period_from = value; f.period_to = value; }
      else if (dim === "customer_name") f.customer_code = raw.find(r => r.customer_name === value).customer_code;
      else f[dim] = [value];
    }
    narrow(st.dim, row);
    if (col != null) narrow(st.split, col);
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
    const colsH = st.split ? S.cols : [];
    const head = [L[st.dim], ...colsH.map(S.label), "合计", "占比"];
    const body = S.rows.map(r => [rowLabel(S,r), ...colsH.map(c => S.cell(r, c)), S.rowTotal(r), S.grand ? S.rowTotal(r) / S.grand : null]);
    const foot = ["合计", ...colsH.map(S.colTotal), S.grand, S.grand ? 1 : null];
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
    if (!raw) return;
    const S = XF.salesPivot(raw, st);
    chart.set(S);
    renderPivot(S);
    document.getElementById("chart-title").textContent =
      `${L[st.dim]}${st.split ? " × " + L[st.split] : ""} · ${st.measure === "amount" ? "报告金额" : "合同数"}`;
    document.getElementById("chart-hint").textContent =
      `${fmt.periodRange(st.from, st.to)}${st.ctype === "pie" && st.split ? " · 饼图不展示拆分维度" : ""} · 点击图元查看明细`;
    syncURL();
  }

  async function load() {
    const ticket = ++request;
    raw = lastTable = null;
    document.getElementById("export").disabled = true;
    chart.loading(true);
    const dims = [st.dim, st.split].filter(Boolean).join(",");
    try {
      const res = await api("agg", Object.assign({ dims }, currentFilters()));
      if (ticket !== request) return;
      raw = res.rows;
      render();
      document.getElementById("export").disabled = false;
    } catch (error) {
      if (ticket === request) XF.salesError(error);
    } finally {
      if (ticket === request) chart.loading(false);
    }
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
      if (!lastTable) throw new Error("请先等待查询完成再导出");
      document.getElementById("export").click();
      return "已导出透视表 CSV";
    },
  });

  await load();
  if (lastTable) document.dispatchEvent(new CustomEvent("xf:ready"));
})().catch(XF.salesError);
