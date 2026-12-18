/* 投入与经营：维度 ④ 资源投入排名、⑤ 经营数据。
 *   资源投入：伙伴在部门投入的人（专职对接、认证工程师）、财（备货垫资、联合市场）、物（样机、联合实验室）→ 0~100 指数排名；
 *             与今年签约放在一张散点图上分四个象限：双高 / 待转化 / 需绑定 / 观察；我方投入（人、市场基金、借测样机）同列。
 *   经营数据：总代、铂金、金银认证、注册二级、ISV 方案伙伴的签约，全部来自经营库合同的渠道归属，和经营分析对得上；
 *             总代另有“供货口径”（二级经销商的合同），不与签约口径相加。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-business.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const sp = new URLSearchParams(location.search);
  let tab = sp.get("tab") === "business" ? "business" : "resources", tiers = sp.get("tier") ? [sp.get("tier")] : [], q = "";
  const openPid = sp.get("pid");
  let data = null, charts = [];
  const LABEL = PT.TIER_LABEL;
  const tierMs = XF.multiSelect(document.getElementById("f-tier"), { label: "认证级别", options: Object.values(LABEL), value: tiers.map(t => LABEL[t]),
    onChange: v => { tiers = Object.keys(LABEL).filter(k => v.includes(LABEL[k])); render(); sync(); } });
  const tabsEl = document.getElementById("tabs");
  tabsEl.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; tab = b.dataset.v; render(); sync(); });
  const qIn = document.getElementById("q");
  qIn.addEventListener("input", () => { q = qIn.value.trim(); render(); });
  function sync() {
    const p = { tab };
    if (tiers.length === 1) p.tier = tiers[0];
    history.replaceState(null, "", "pt-business.html?" + XF.toQuery(p));
  }
  const keep = r => (!tiers.length || tiers.includes(r.tier)) && (!q || r.name.includes(q));
  const kpiBox = document.getElementById("kpis"), main = document.getElementById("pt-body");
  function disposeCharts() { charts.forEach(c => c.dispose()); charts = []; }

  // ---------------------------------------------------------------- ④ 资源投入
  function renderResources() {
    const rows = data.resources.filter(keep);
    const sum = k => rows.reduce((a, r) => a + (r[k] || 0), 0);
    const quads = {};
    rows.forEach(r => { quads[r.quad] = (quads[r.quad] || 0) + 1; });
    kpiBox.innerHTML = [
      { key: "staff", label: "伙伴专职对接", value: String(sum("p_staff")), unit: "人", sub: `认证工程师 ${sum("p_certified")} 人` },
      { key: "stock", label: "备货与垫资", value: (sum("p_stock_wan") / 1e4).toFixed(2), unit: "亿", sub: `联合市场投入 ${HRUI.wan(sum("p_mkt_wan"))}` },
      { key: "demo", label: "样机与测试环境", value: String(sum("p_demo")), unit: "台", sub: `联合实验室 / 展厅 ${sum("p_lab")} 家` },
      { key: "ours", label: "我方市场基金与返点", value: HRUI.wanNum(sum("o_mdf_wan")), unit: "万", sub: `借测样机 ${sum("o_demo")} 台` },
      { key: "conv", label: "待转化伙伴", value: String(quads["待转化"] || 0), unit: "家", sub: "投入高、今年签约少", status: (quads["待转化"] || 0) ? "watch" : "neutral" },
      { key: "bind", label: "需绑定伙伴", value: String(quads["需绑定"] || 0), unit: "家", sub: "签约多、投入少" },
    ].map(HRUI.kpiCard).join("");
    const th = `<thead><tr><th class="r">#</th><th>伙伴</th><th>级别</th><th class="r" title="专职对接 / 认证工程师">人</th><th class="r" title="备货垫资 / 联合市场（万元）">财</th><th class="r" title="样机测试环境（台）/ 联合实验室">物</th>
      <th class="r">投入指数</th><th class="r">今年签约</th><th>象限</th><th class="r" title="近一年参与拓展的人 / 市场基金返点 / 借测样机">我方投入</th></tr></thead>`;
    const body = rows.map(r => `<tr class="click" data-pid="${esc(r.pid)}" data-tab="resources"><td class="r muted">${r.rank_no}</td><td><b>${esc(r.name)}</b><div class="muted" style="font-size:11.5px">${esc(r.pool)}${r.owner ? " · " + esc(r.owner.name) : ""}</div></td>
      <td>${PT.tier(r.tier)}</td><td class="r">${r.p_staff} / ${r.p_certified}</td><td class="r">${HRUI.wanNum(r.p_stock_wan)} / ${HRUI.wanNum(r.p_mkt_wan)}</td>
      <td class="r">${r.p_demo}${r.p_lab ? " · 实验室" : ""}</td><td class="r"><b>${r.index}</b></td><td class="r">${PT.money(r.ytd)}</td>
      <td><span class="quads"><span class="q-${esc(r.quad)}">${esc(r.quad)}</span></span></td><td class="r muted">${r.o_people} 人 · ${HRUI.wanNum(r.o_mdf_wan)} 万 · ${r.o_demo} 台</td></tr>`).join("");
    main.innerHTML = `<article class="card grow" data-module-id="pt_resource_rank"><div class="card-head"><h3>伙伴在部门的人财物投入排名</h3><span class="hint">${rows.length} 家 · 指数 = 人、财、物各自归一后的平均</span></div>
        <div class="grow-body table-wrap"><table class="data dense">${th}<tbody>${body}</tbody></table></div></article>
      <div class="ptstack"><article class="card grow" data-module-id="pt_resource_quad"><div class="card-head"><h3>投入 × 产出</h3><span class="hint">横轴投入指数，纵轴今年签约</span></div><div class="chart grow-body" id="quad" style="min-height:240px"></div></article>
        <article class="card grow"><div class="card-head"><h3>四个象限怎么用</h3></div><div class="grow-body cnote" style="display:grid;gap:6px">
          <div><span class="quads"><span class="q-双高">双高</span></span> 投入和签约都高：核心伙伴，保持高层关系，优先授权。</div>
          <div><span class="quads"><span class="q-待转化">待转化</span></span> 投入高、签约少：一起梳理在途项目，安排联合拜访客户，把投入转成商机。</div>
          <div><span class="quads"><span>需绑定</span></span> 签约多、投入少：用备货、样机、联合市场换取更深的绑定，降低被友商挖走的风险。</div>
          <div><span class="quads"><span>观察</span></span> 都不高：控制资源，看季度表现再定。</div>
          <div class="muted">伙伴侧投入目前为演示数据，接入伙伴月报和 MDF 台账后自动替换。</div></div></article></div>`;
    drawQuad(rows);
  }
  function drawQuad(rows) {
    const el = document.getElementById("quad"), T = XF.readTheme();
    const c = echarts.init(el); charts.push(c);
    const color = { 双高: PT.tone("mint"), 待转化: PT.tone("amb"), 需绑定: PT.tone("ice"), 观察: T.dark ? "#7d828c" : "#a3a19a" };
    const xs = rows.map(r => r.index), mx = xs.length ? xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 50;
    const ys = rows.filter(r => r.ytd > 0).map(r => r.ytd).sort((a, b) => a - b), my = ys.length ? ys[Math.floor(ys.length / 2)] : 0;
    const base = XF.baseOption(T);
    c.setOption(Object.assign(base, {
      grid: { left: 8, right: 16, top: 16, bottom: 24, containLabel: true },  // containLabel 不含轴名，底部给“投入指数”留位置
      tooltip: Object.assign(base.tooltip, { trigger: "item", formatter: p => `${esc(p.data.name)}<br>投入指数 ${p.data.value[0]} · 今年签约 ${PT.money(p.data.value[1])}<br>${esc(p.data.quad)}` }),
      xAxis: { type: "value", min: 0, max: 100, name: "投入指数", nameLocation: "middle", nameGap: 22, nameTextStyle: { color: T.text3, fontSize: 11 }, axisLabel: { color: T.text3, fontSize: 10 }, splitLine: { lineStyle: { color: T.grid } } },
      yAxis: { type: "log", logBase: 10, min: 1e5, name: "今年签约", nameTextStyle: { color: T.text3, fontSize: 11 }, axisLabel: { color: T.text3, fontSize: 10, formatter: v => PT.money(v).replace(" ", "") }, splitLine: { lineStyle: { color: T.grid } } },
      series: [{ type: "scatter", symbolSize: 9, data: rows.map(r => ({ name: r.name, pid: r.pid, quad: r.quad, value: [r.index, Math.max(r.ytd, 1.2e5)], itemStyle: { color: color[r.quad], opacity: .85 } })),
        markLine: { silent: true, symbol: "none", lineStyle: { color: T.text3, type: "dashed", width: 1 }, label: { show: false }, data: [{ xAxis: mx }, ...(my ? [{ yAxis: my }] : [])] } }],
    }));
    c.on("click", p => p.data && p.data.pid && PT.openPartner(p.data.pid, { tab: "resources" }));
    new ResizeObserver(() => c.resize()).observe(el);
  }

  // ---------------------------------------------------------------- ⑤ 经营数据
  function renderBusiness() {
    const s = data.sync;
    kpiBox.innerHTML = data.tiers.map(t => HRUI.kpiCard({ key: t.tier, label: `${t.label} · ${t.partners} 家`, value: PT.money(t.ytd).replace(" ", " "), unit: "",
      delta: t.yoy, status: t.yoy == null ? "neutral" : t.yoy >= 0 ? "good" : "risk",
      sub: t.tier === "总代" ? `供货口径 ${PT.money(t.supply_ytd)}（不相加）` : `活跃 ${t.active} 家 · 占 ${PT.pct(t.share)}`, spark: t.monthly })).join("");
    kpiBox.querySelectorAll(".k-num").forEach(el => { el.innerHTML = el.textContent.replace(/ (亿|万|元)$/, "<small>$1</small>"); });
    const rows = data.rows.filter(keep);
    const th = `<thead><tr><th>伙伴</th><th>级别</th><th>owner</th><th class="r">今年签约</th><th class="r">去年同期</th><th class="r">同比</th><th class="r">客户</th><th>主要客户</th><th>最近签约</th></tr></thead>`;
    const body = rows.map(r => `<tr class="click" data-pid="${esc(r.pid)}" data-tab="business"><td><b>${esc(r.name)}</b><div class="muted" style="font-size:11.5px">${esc(r.pool)}${r.sales_code ? " · 渠道客户" : ""}</div></td>
      <td>${PT.tier(r.tier)}</td><td>${PT.who(r.owner)}</td><td class="r"><b>${PT.money(r.ytd)}</b>${r.supply_ytd ? `<div class="muted" style="font-size:11px">供货 ${PT.money(r.supply_ytd)}</div>` : ""}</td>
      <td class="r">${PT.money(r.ly_ytd)}</td><td class="r">${PT.yoy(r.yoy)}</td><td class="r">${r.customers}</td><td><span class="clip1" title="${esc(r.top_customers.join("、"))}">${esc(r.top_customers.join("、") || "—")}</span></td>
      <td class="muted">${r.last ? r.last.slice(0, 4) + "-" + r.last.slice(4) : "—"}</td></tr>`).join("");
    main.innerHTML = `<article class="card grow" data-module-id="pt_business_table"><div class="card-head"><h3>伙伴经营数据</h3><span class="hint">${rows.length} 家 · ${esc(data.period)} · 金额来自经营库合同的渠道归属</span></div>
        <div class="grow-body table-wrap"><table class="data dense">${th}<tbody>${body}</tbody></table></div></article>
      <div class="ptstack"><article class="card grow" data-module-id="pt_business_trend"><div class="card-head"><h3>伙伴签约 vs 政企与渠道收入</h3><span class="hint">近 12 个月</span></div><div class="chart grow-body" id="trend" style="min-height:220px"></div></article>
        <article class="card grow" data-module-id="pt_business_sync"><div class="card-head"><h3>与经营分析对账</h3></div><div class="grow-body cnote" style="display:grid;gap:8px">
          <div class="sync">${esc(s.bg)}今年报告金额 <b>${PT.money(s.bg_ytd)}</b>（同比 ${PT.yoy(s.bg_yoy)}）<br>其中渠道归属到伙伴 <b>${PT.money(s.partner_ytd)}</b>（${PT.pct(s.share)}，同比 ${PT.yoy(s.partner_yoy)}），直签 ${PT.money(s.direct_ytd)}（${s.direct_n} 笔）</div>
          <div>口径：签约口径按“签约渠道 / 渠道客户”归属，每笔合同只算一次，各级别相加 = 伙伴合计；总代的“供货口径”是它供货给二级经销商的合同，和签约口径重叠，不能相加。</div>
          <div>经营库更新后这里自动重算。合同的渠道归属在真实环境里来自订单系统的“渠道”字段；演示数据按伙伴覆盖的行业和 Top5 客户生成。</div>
          <div><a href="${esc(s.link.overview)}">在经营总览里看政企 BG ↗</a>　<a href="${esc(s.link.detail)}">查看今年合同明细 ↗</a></div></div></article></div>`;
    drawTrend();
  }
  function drawTrend() {
    const el = document.getElementById("trend"), T = XF.readTheme(), s = data.sync;
    const c = echarts.init(el); charts.push(c);
    const base = XF.baseOption(T);
    c.setOption(Object.assign(base, {
      grid: { left: 4, right: 8, top: 30, bottom: 2, containLabel: true },
      legend: Object.assign(base.legend, { top: 0, right: 0, textStyle: { color: T.text2, fontSize: 11 } }),
      tooltip: Object.assign(base.tooltip, { trigger: "axis", valueFormatter: v => (v > 1.5 ? PT.money(v) : PT.pct(v)) }),
      xAxis: XF.catAxis(T, { data: data.months.map(m => +m.slice(4) + "月") }),
      yAxis: [XF.valAxis(T, { splitNumber: 3, axisLabel: { color: T.text3, fontSize: 10, formatter: v => PT.money(v).replace(" ", ""), hideOverlap: true } }),
        { type: "value", min: 0, max: 1, splitLine: { show: false }, axisLabel: { color: T.text3, fontSize: 10, formatter: v => Math.round(v * 100) + "%" } }],
      series: [{ name: "政企与渠道", type: "bar", data: s.monthly_bg, barGap: "-100%", barMaxWidth: 20, itemStyle: { color: T.dark ? "#3b3e45" : "#dddbd3", borderRadius: [2, 2, 0, 0] } },
        { name: "伙伴签约", type: "bar", data: s.monthly_partner, barMaxWidth: 20, itemStyle: { color: PT.tone("ice"), borderRadius: [2, 2, 0, 0] } },
        { name: "伙伴占比", type: "line", yAxisIndex: 1, data: s.monthly_partner.map((v, i) => (s.monthly_bg[i] ? v / s.monthly_bg[i] : null)), smooth: true, symbolSize: 4,
          lineStyle: { color: T.text2, width: 1.5 }, itemStyle: { color: T.text2 } }],
    }));
    new ResizeObserver(() => c.resize()).observe(el);
  }

  function render() {
    disposeCharts();
    tabsEl.querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.v === tab)));
    if (!data) return;
    tab === "resources" ? renderResources() : renderBusiness();
  }
  async function load() {
    try { data = await PT.api("business"); }
    catch (err) {
      main.innerHTML = `<div class="card" style="grid-column:1/-1">${HRUI.errorBox("数据暂时取不到", "retry")}</div>`;
      document.getElementById("retry")?.addEventListener("click", load);
      return;
    }
    document.getElementById("period").textContent = `${data.period} · 数据截至 ${data.as_of}`;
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
