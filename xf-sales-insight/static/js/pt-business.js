/* 同一台账的资源投入与合同归属。图表分界使用整表的可比伙伴中位数，筛选不重算分界。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-business.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const sp = new URLSearchParams(location.search);
  const LABEL = { ...PT.TIER_LABEL, 未标注: "未标注" };
  const openPid = sp.get("pid");
  let tab = sp.get("tab") === "business" ? "business" : "resources";
  let tiers = sp.getAll("tier").filter(t => Object.hasOwn(LABEL,t));
  let q = sp.get("q") || "", quad = tab === "resources" ? sp.get("quad") || "" : "";
  let data = null, charts = [];
  const tierMs = XF.multiSelect(document.getElementById("f-tier"), { label: "认证级别", options: Object.values(LABEL), value: tiers.map(t => LABEL[t]),
    onChange: v => { tiers = Object.keys(LABEL).filter(k => v.includes(LABEL[k])); render(); sync(); } });
  const tabsEl = document.getElementById("tabs");
  tabsEl.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || b.dataset.v === tab) return;
    tab = b.dataset.v; quad = ""; render(); sync();
  });
  const qIn = document.getElementById("q");
  qIn.value = q;
  qIn.addEventListener("input", () => { q = qIn.value.trim(); render(); sync(); });
  function sync() {
    XF.ops.replaceDetail("pt-business.html?" + XF.toQuery({ tab, tier: tiers, quad, q }));
  }
  const keep = r => (!tiers.length || tiers.includes(r.tier || "未标注")) &&
    (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!quad || quad === r.quad);
  const kpiBox = document.getElementById("kpis"), main = document.getElementById("pt-body");
  function disposeCharts() {
    charts.forEach(({ chart, observer }) => { observer.disconnect(); chart.dispose(); });
    charts = [];
  }
  function mountChart(el) {
    const chart = echarts.init(el);
    const observer = new ResizeObserver(() => { if (!chart.isDisposed()) chart.resize(); });
    observer.observe(el); charts.push({ chart, observer });
    return chart;
  }
  function wireCards() {
    const byQuad = { conv: "待转化", bind: "需绑定" };
    kpiBox.querySelectorAll("[data-kpi]").forEach(card => {
      const key = card.dataset.kpi;
      if (tab === "resources" && !(key in byQuad)) return;
      card.tabIndex = 0; card.role = "button";
      const selected = tab === "resources" ? quad === byQuad[key] : tiers.includes(key);
      card.setAttribute("aria-pressed", String(selected));
      card.title = selected ? "取消筛选" : "筛选下方明细";
      card.addEventListener("click", () => {
        if (tab === "resources") quad = selected ? "" : byQuad[key];
        else { tiers = selected ? [] : [key]; tierMs.value = tiers.map(k=>LABEL[k]); }
        sync(); render();
        [...kpiBox.querySelectorAll("[data-kpi]")].find(x => x.dataset.kpi === key)?.focus({preventScroll:true});
      });
      card.addEventListener("keydown", e => {
        if (["Enter"," "].includes(e.key)) { e.preventDefault(); card.click(); }
      });
    });
  }
  const moneyExact = v => v == null ? "—" : v.toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2}) + " 元";
  const plain = v => v == null ? "—" : v.toLocaleString("zh-CN");
  const noRows = (cols, title) => `<tr><td colspan="${cols}">${PT.empty(title)}</td></tr>`;

  // ---------------------------------------------------------------- ④ 资源投入
  function renderResources() {
    const rows = data.resources.filter(keep);
    const sum = k => rows.some(r => r[k] != null) ? rows.reduce((a, r) => a + (r[k] || 0), 0) : null;
    const quads = Object.create(null);
    data.resources.forEach(r => { quads[r.quad] = (quads[r.quad] || 0) + 1; });
    const count = k => data.median_x == null ? "—" : plain(quads[k] || 0);
    kpiBox.innerHTML = [
      { key: "staff", label: "伙伴专职对接", value: plain(sum("p_staff")), unit: "人", sub: `认证工程师 ${plain(sum("p_certified"))} 人` },
      { key: "stock", label: "备货与垫资", value: HRUI.wan(sum("p_stock_wan")), sub: `联合市场投入 ${HRUI.wan(sum("p_mkt_wan"))}` },
      { key: "demo", label: "样机与测试环境", value: plain(sum("p_demo")), unit: "台", sub: `联合实验室 / 展厅 ${plain(sum("p_lab"))} 个` },
      { key: "ours", label: "我方市场基金与返点", value: HRUI.wan(sum("o_mdf_wan")), sub: `借测样机 ${plain(sum("o_demo"))} 台` },
      { key: "conv", label: "待转化伙伴", value: count("待转化"), unit: "家", sub: "全表 · 投入较高、签约较少", status: quads["待转化"] ? "watch" : "neutral" },
      { key: "bind", label: "需绑定伙伴", value: count("需绑定"), unit: "家", sub: "全表 · 签约较多、投入较少" },
    ].map(HRUI.kpiCard).join("");
    const th = `<thead><tr><th>伙伴</th><th class="r">投入指数</th><th class="r">归属金额</th>
      <th class="r" title="专职对接 / 认证工程师人数">专职 / 认证</th><th class="r" title="备货垫资 / 联合市场，单位万元">垫资 / 市场</th>
      <th class="r" title="样机台数 / 联合实验室数">样机 / 实验室</th><th class="r" title="市场基金返点，近一年参与拓展人数和借测样机台数">我方投入</th></tr></thead>`;
    const body = rows.map(r => `<tr class="click" data-pid="${esc(r.pid)}" data-tab="resources">
      <td>${PT.pname(r.pid,r.name)}<div class="pt-secondary">${PT.tier(r.tier)} ${PT.who(r.owner)}</div></td>
      <td class="r"><b>${r.index ?? "—"}</b><div class="pt-secondary">${r.rank_no ? "第 " + r.rank_no + " 名" : "待补资料"}</div></td>
      <td class="r" title="${moneyExact(r.ytd)}"><b>${PT.money(r.ytd)}</b><div class="quads pt-secondary"><span class="q-${esc(r.quad)}">${esc(r.quad)}</span></div></td>
      <td class="r">${plain(r.p_staff)} / ${plain(r.p_certified)}</td><td class="r">${plain(r.p_stock_wan)} / ${plain(r.p_mkt_wan)}<div class="pt-secondary">万元</div></td>
      <td class="r">${plain(r.p_demo)} / ${plain(r.p_lab)}</td>
      <td class="r">${HRUI.wan(r.o_mdf_wan)}<div class="pt-secondary">${plain(r.o_people)} 人 · ${plain(r.o_demo)} 台</div></td></tr>`).join("");
    main.innerHTML = `<article class="card grow" data-module-id="pt_resource_rank"><div class="card-head"><h3>伙伴投入排名</h3><span class="hint">${rows.length} 家 · 指数取人、财、物归一后的平均</span></div>
        <div class="grow-body table-wrap"><table class="data dense">${th}<tbody>${body || noRows(7, data.resources.length ? "没有匹配的伙伴" : "当前台账还没有资源投入记录")}</tbody></table></div></article>
      <div class="ptstack"><article class="card grow" data-module-id="pt_resource_quad"><div class="card-head"><h3>投入 × 产出</h3><span class="hint">横轴投入指数，纵轴归属金额</span></div><div class="chart grow-body" id="quad"></div></article>
        <article class="card grow"><div class="card-head"><h3>下一步跟进</h3></div><div class="grow-body cnote pt-suggestions">
          ${Object.entries({待转化:"查在途项目，确认客户测试和下一次拜访。",双高:"核对交付进度，保持多层联系。",需绑定:"核对备货、样机和联合市场计划。",观察:"下次复盘再看投入和签约变化。"}).map(([k,note]) =>
          `<div><a class="quads" href="pt-business.html?tab=resources&quad=${encodeURIComponent(k)}"><span class="q-${k}">${k} · ${count(k)}</span></a> ${note}</div>`).join("")}
          <div class="muted">${data.median_x == null ? "需要至少两家资料完整、合同已核对的伙伴，且会计月齐全。" :
            `按全表可比伙伴的中位数分组。投入指数 ${data.median_x}，归属合同金额 ${PT.money(data.median_y)}。`}
            ${data.demo ? "投入为演示数据。" : ""} <a href="sources.html#partner">管理台账 ↗</a></div></div></article></div>`;
    PT.table(main.querySelector("table"),"resource",rows,[[26,r=>r.name,true],[10,r=>r.index],[13,r=>r.ytd],
      [11,r=>r.p_staff],[13,r=>r.p_stock_wan],[13,r=>r.p_demo],[14,r=>r.o_mdf_wan]]);
    drawQuad(rows);
  }
  function drawQuad(rows) {
    const el = document.getElementById("quad"), T = XF.readTheme();
    rows = rows.filter(r => r.quad !== "待补资料");
    if (!rows.length) { el.innerHTML = PT.empty("暂无可比较的投入与合同数据"); return; }
    const c = mountChart(el);
    const color = { 双高: PT.tone("mint"), 待转化: PT.tone("amb"), 需绑定: PT.tone("ice"), 观察: T.dark ? "#7d828c" : "#a3a19a" };
    const mx = data.median_x, my = data.median_y;
    const base = XF.baseOption(T);
    c.setOption(Object.assign(base, {
      grid: { left: 8, right: 16, top: 24, bottom: 24, containLabel: true },  // containLabel 不含轴名，底部给“投入指数”留位置
      tooltip: Object.assign(base.tooltip, { trigger: "item", formatter: p => `${esc(p.data.name)}<br>投入指数 ${p.data.value[0]} · 归属金额 ${PT.money(p.data.value[1])}<br>${esc(p.data.quad)}` }),
      xAxis: { type: "value", min: 0, max: 100, name: "投入指数", nameLocation: "middle", nameGap: 22, nameTextStyle: { color: T.text3, fontSize: 11 }, axisLabel: { color: T.text3, fontSize: 10 }, splitLine: { lineStyle: { color: T.grid } } },
      yAxis: { type: "value", min: axis => Math.min(0, axis.min, my), max: axis => Math.max(1, axis.max, my) * 1.05, splitNumber: 4,  axisLabel: { color: T.text3, fontSize: 10, formatter: v => PT.money(v).replace(" ", "") }, splitLine: { lineStyle: { color: T.grid } } },
      series: [{ type: "scatter", symbolSize: 9, data: rows.map(r => ({ name: r.name, pid: r.pid, quad: r.quad, value: [r.index, r.ytd], itemStyle: { color: color[r.quad], opacity: .85 } })),
        markLine: { silent: true, symbol: "none", lineStyle: { color: T.text3, type: "dashed", width: 1 }, label: { show: false }, data: [{ xAxis: mx }, { yAxis: my }] } }],
    }));
    c.on("click", p => p.data && p.data.pid && PT.openPartner(p.data.pid, { tab: "resources", onChange: load }));
  }

  // ---------------------------------------------------------------- ⑤ 经营数据
  function renderBusiness() {
    const s = data.sync;
    kpiBox.innerHTML = data.tiers.map(t => HRUI.kpiCard({ key: t.tier, label: t.label, value: PT.money(t.ytd), unit: "",
      delta: t.yoy, status: t.yoy == null ? "neutral" : t.yoy >= 0 ? "good" : "risk",
      sub: `${t.partners} 家 · ` + (!data.linked ? "待核对归属" : t.tier === "总代"
        ? `供货 ${PT.money(t.supply_ytd)}（另计）` : `活跃 ${t.active} 家 · 占 ${PT.pct(t.share)}`), spark: t.monthly })).join("");
    const rows = data.rows.filter(keep);
    const th = `<thead><tr><th>伙伴</th><th>负责人</th><th class="r">本年归属</th><th class="r">去年同期</th><th class="r">同比</th><th>主要客户</th><th class="r">最近入账</th></tr></thead>`;
    const body = rows.map(r => `<tr class="click" data-pid="${esc(r.pid)}" data-tab="business">
      <td>${PT.pname(r.pid,r.name)}<div class="pt-secondary">${PT.tier(r.tier)} ${PT.pool(r.pool)}</div></td>
      <td>${PT.who(r.owner)}</td><td class="r" title="${moneyExact(r.ytd)}"><b>${PT.money(r.ytd)}</b>${r.supply_ytd != null ? `<div class="pt-secondary">供货 ${PT.money(r.supply_ytd)}</div>` : ""}</td>
      <td class="r" title="${moneyExact(r.ly_ytd)}">${PT.money(r.ly_ytd)}</td><td class="r">${PT.yoy(r.yoy)}</td>
      <td><span class="clip1" title="${esc(r.top_customers.join("、"))}">${esc(r.top_customers[0] || "—")}</span>
        <div class="pt-secondary">${r.ytd == null ? "待匹配" : "共 " + r.customers + " 家"}</div></td>
      <td class="r muted">${r.last ? r.last.slice(0, 4) + "-" + r.last.slice(4) : "—"}</td></tr>`).join("");
    main.innerHTML = `<article class="card grow" data-module-id="pt_business_table"><div class="card-head"><h3>伙伴经营数据</h3><span class="hint">${rows.length} 家 · ${esc(data.period)} · 按合同号归属销售报告金额</span></div>
        <div class="grow-body table-wrap"><table class="data dense">${th}<tbody>${body || noRows(7, "没有匹配的伙伴")}</tbody></table></div></article>
      <div class="ptstack"><article class="card grow" data-module-id="pt_business_trend"><div class="card-head"><h3>合同归属趋势</h3><span class="hint">全表 · 近 12 个月</span></div><div class="chart grow-body" id="trend"></div></article>
        <article class="card grow" data-module-id="pt_business_sync"><div class="card-head"><h3>与经营分析对账</h3></div><div class="grow-body cnote" style="display:grid;gap:8px">
          ${data.linked ? `<div class="sync">${esc(s.bg)}报告金额 <b>${moneyExact(s.bg_ytd)}</b>　同比 ${PT.yoy(s.bg_yoy)}<br>
            已归属伙伴 ${s.partner_n.toLocaleString("zh-CN")} 笔 · <b>${moneyExact(s.partner_ytd)}</b>（${PT.pct(s.share)}）<br>
            未归属 ${s.direct_n.toLocaleString("zh-CN")} 笔 · ${moneyExact(s.direct_ytd)}</div>
          <div>${esc(data.period)}，按会计月核对。每笔合同只归属一家伙伴，总代供货金额不重复计入。${data.demo ? "演示归属来自政企 BG 和渠道与生态 BG。" : ""}</div>
          <div><a href="${esc(s.link.overview)}">经营总览 ↗</a>　<a href="${esc(s.link.detail)}">同范围合同明细 ↗</a></div>` :
            PT.empty("待关联销售合同", "在合同渠道表补充伙伴编码和合同号，再接入对应的销售明细。")}
          ${s.missing ? `<details class="pt-missing"><summary>渠道表有 ${s.missing} 笔未匹配到截止月内的合同</summary>
            <input id="missing-search" type="search" class="input" placeholder="查合同号、伙伴" aria-label="查未匹配合同">
            <div class="mini-list" id="missing-contracts"></div></details>` : ""}
          <div><a href="sources.html#partner">核对数据接入 ↗</a></div></div></article></div>`;
    PT.table(main.querySelector("table"),"contracts",rows,[[25,r=>r.name,true],[10,r=>r.owner?.name,true],
      [13,r=>r.ytd],[12,r=>r.ly_ytd],[11,r=>r.yoy],[17,r=>r.top_customers[0],true],[12,r=>r.last]]);
    if (s.missing) {
      const search = main.querySelector("#missing-search"), list = main.querySelector("#missing-contracts");
      const draw = () => {
        const q = search.value.toLowerCase().trim();
        const rows = data.unmatched.filter(r => !q || (r.contract+" "+r.partner).toLowerCase().includes(q));
        list.innerHTML = rows.slice(0,60).map(r=>`<div class="it" data-tab="business"><span>${esc(r.contract)}
          <small>${r.line ? " · " + esc(r.sheet) + " 第 " + r.line+" 行" : ""}</small></span>${PT.pname(r.pid,r.partner)}</div>`).join("") +
          (rows.length>60 ? "只列前 60 条，请搜索缩小范围。" : rows.length ? "" : "没有匹配结果。");
      };
      search.addEventListener("input",draw); draw();
    }
    if (data.linked) drawTrend();
    else document.getElementById("trend").innerHTML = PT.empty("当前没有可核对的归属金额");
  }
  function drawTrend() {
    const el = document.getElementById("trend"), T = XF.readTheme(), s = data.sync;
    const c = mountChart(el);
    const base = XF.baseOption(T);
    c.setOption(Object.assign(base, {
      grid: { left: 4, right: 8, top: 30, bottom: 2, containLabel: true },
      legend: Object.assign(base.legend, { top: 0, right: 0, textStyle: { color: T.text2, fontSize: 11 } }),
      tooltip: Object.assign(base.tooltip, { trigger: "axis", valueFormatter: moneyExact }),
      xAxis: XF.catAxis(T, { data: data.months.map(m => +m.slice(4) + "月"),
        axisLabel: { color: T.text2, fontSize: 11, interval: 0, hideOverlap: true, showMaxLabel: true } }),
      yAxis: [XF.valAxis(T, { splitNumber: 3, axisLabel: { color: T.text3, fontSize: 10, formatter: v => PT.money(v).replace(" ", ""), hideOverlap: true } }),
        { type: "value", min: axis => Math.min(0,axis.min), max: axis => Math.max(1,axis.max), splitLine: { show: false }, axisLabel: { color: T.text3, fontSize: 10, formatter: v => Math.round(v * 100) + "%" } }],
      series: [{ name: s.bg, type: "bar", data: s.monthly_bg, barGap: "-100%", barMaxWidth: 20, itemStyle: { color: T.dark ? "#3b3e45" : "#dddbd3", borderRadius: [2, 2, 0, 0] } },
        { name: "已归属伙伴", type: "bar", data: s.monthly_partner, barMaxWidth: 20, itemStyle: { color: PT.tone("ice"), borderRadius: [2, 2, 0, 0] } },
        { name: "伙伴占比", type: "line", tooltip: { valueFormatter: v => PT.pct(v) }, yAxisIndex: 1, data: s.monthly_partner.map((v, i) => (s.monthly_bg[i] && v != null ? v / s.monthly_bg[i] : null)), smooth: false, symbolSize: 4,
          lineStyle: { color: T.text2, width: 1.5 }, itemStyle: { color: T.text2 } }],
    }));
  }

  function render() {
    disposeCharts();
    tabsEl.querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.v === tab)));
    if (!data) return;
    PT.filterNote(quad ? "投入与签约 · " + quad : "", "pt-business.html?tab=resources");
    tab === "resources" ? renderResources() : renderBusiness();
    kpiBox.querySelectorAll(".k-num").forEach(el => { if (!el.querySelector("small")) el.innerHTML = el.textContent.replace(/ (亿|万|元)$/, "<small>$1</small>"); });
    wireCards();
  }
  async function load() {
    try { data = await PT.api("business"); }
    catch (err) {
      main.innerHTML = `<div class="card" style="grid-column:1/-1">${HRUI.errorBox("数据暂时取不到", "retry")}</div>`;
      document.getElementById("retry")?.addEventListener("click", load);
      return;
    }
    document.getElementById("period").textContent = data.period;
    tierMs.setOptions(data.tiers.map(t => LABEL[t.tier]));
    render();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  PT.bind(document.querySelector("main"), load);
  window.addEventListener("xf:theme", render);
  XF.agent.register("pt-business.html", { getState: () => ({ tab, tiers }) });
  sync();
  await load();
  if (openPid) PT.openPartner(openPid, { tab: tab === "business" ? "business" : "resources", onChange: load });
})();
