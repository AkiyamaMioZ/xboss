/* 销售结果页。精简版展示四张图，完整版展示 modules.js 中的全部卡片。
 * 横屏宽屏下一屏铺满；点击卡片标题、空白处或 ↗ 进入二级专题页；点击图元下钻到明细。 */
(async function () {
  const { api, fmt, esc, Charts, delta } = XF;
  const MOD = XF.modules;
  XF.renderNav("overview.html");
  const meta = await XF.getMeta();
  const O = meta.options;

  // ---------- 筛选状态（URL 带入 / 同步回 URL） ----------
  const u = XF.filtersFromURL();
  const st = { from: null, to: null, bu_lv1: u.bu_lv1 || [], rep_office: u.rep_office || [] };
  const state = { segMode: new URLSearchParams(location.search).get("seg") === "pct" ? "pct" : "abs" };
  const pc = XF.periodControl(document.getElementById("period-ctl"), meta.periods,
    u.period_from && u.period_to ? { from: u.period_from, to: u.period_to } : null,
    r => { st.from = r.from; st.to = r.to; load(); });
  st.from = pc.from; st.to = pc.to;
  const msBu = XF.multiSelect(document.getElementById("f-bu"), { label: "经营单元", options: O.bu_lv1, value: st.bu_lv1, onChange: v => { st.bu_lv1 = v; load(); } });
  const msOffice = XF.multiSelect(document.getElementById("f-office"), { label: "代表处", options: O.rep_office, value: st.rep_office, onChange: v => { st.rep_office = v; load(); } });

  const filters = () => ({ period_from: st.from, period_to: st.to, bu_lv1: st.bu_lv1, rep_office: st.rep_office });
  const ctx = () => MOD.context({ filters: filters(), O, compact: true, state });
  const open = id => { location.href = MOD.url(id, Object.assign(filters(), id === "product_seg_stack" && state.segMode === "pct" ? { seg: "pct" } : {})); };

  // ---------- KPI ----------
  const unit = s => s.replace(/(亿|万|元)$/, "<small>$1</small>");
  const KPI_DEF = [
    ["amount", "报告金额合计", "Reported Amount", v => unit(fmt.money(v)), true],
    ["contracts", "合同数", "Contracts", v => fmt.int(v) + "<small>个</small>"],
    ["customers", "最终客户数", "Customers", v => fmt.int(v) + "<small>家</small>"],
    ["avg", "平均合同金额", "Avg. Deal", v => unit(fmt.money(v))],
    ["projects", "销售项目数", "Projects", v => fmt.int(v) + "<small>个</small>"],
  ];
  const kpiBox = document.getElementById("kpis");
  function renderKpis(k) {
    kpiBox.innerHTML = KPI_DEF.map(([key, label, eng, f, primary]) => {
      const d = delta(k.current[key], k.previous && k.previous[key]);
      return `<div class="card kpi mod ${primary ? "primary" : ""}" data-kpi="${key}" title="查看核心指标专题">
        <div class="k-top"><span class="k-label">${label}</span><span class="eyebrow">${eng}</span></div>
        <div class="k-value num">${f(k.current[key])}</div>
        <div class="k-delta">同比 <span class="${d.cls}">${d.text}</span></div></div>`;
    }).join("");
  }
  kpiBox.addEventListener("click", e => { if (e.target.closest(".kpi")) open("kpi_overview"); });

  // ---------- 模块卡片 ----------
  const ICON_EXPAND = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M13.5 2.5 8.5 7.5M6.5 13.5h-4v-4M2.5 13.5l5-5"/></svg>`;
  const board = document.getElementById("board");
  const layout = XF.compact ? [["trend_monthly",7],["office_ranking",5],["product_seg_stack",7],["customer_top10",5]] : MOD.layout;
  const cards = layout.map(([id, span]) => {
    const m = MOD.get(id);
    const card = document.createElement("article");
    card.className = `card mod span-${span}`;
    card.dataset.moduleId = id;
    card.title = `点击打开「${m.title}」专题`;
    const tools = m.toggle
      ? `<div class="seg" data-seg><button type="button" data-m="abs">金额</button><button type="button" data-m="pct">占比</button></div>`
      : `<span class="hint">${esc(m.hint)}</span>`;
    card.innerHTML = `<header class="card-head"><h3>${esc(m.title)}</h3><div class="tools">${tools}
      <button class="expand" type="button" aria-label="展开「${esc(m.title)}」">${ICON_EXPAND}</button></div></header>
      <div class="chart"></div>`;
    board.appendChild(card);
    const el = card.querySelector(".chart");
    // rows：卡片能舒适显示的行数（每行约 17px，5~10 行），排名、热力图等据此截取，避免标签重叠
    const fit = () => Object.assign(ctx(), { rows: Math.max(5, Math.min(10, Math.floor((el.clientHeight - 28) / 17))) });
    const item = Charts.mount(el, (T, d) => m.chart(T, d, fit()), (p, d) => m.click && m.click(p, d, fit()));
    // 点击图表空白处 → 二级页（点在图元上则走下钻）
    item.inst.getZr().on("click", e => { if (!e.target) open(id); });
    card.querySelector(".card-head").addEventListener("click", e => { if (!e.target.closest("[data-seg]")) open(id); });
    return { id, m, card, item };
  });

  // 产品段构成：金额 / 占比 切换
  const segCard = cards.find(c => c.id === "product_seg_stack");
  function setSegMode(mode) {
    state.segMode = mode;
    segCard.card.querySelectorAll("[data-seg] button").forEach(b => b.classList.toggle("on", b.dataset.m === mode));
    if (segCard.item.data) segCard.item.set(segCard.item.data);
    syncURL();
  }
  segCard.card.querySelector("[data-seg]").addEventListener("click", e => { if (e.target.dataset.m) setSegMode(e.target.dataset.m); });

  // ---------- 全屏 ----------
  const fsBtn = document.getElementById("fullscreen");
  fsBtn.addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener("fullscreenchange", () => { fsBtn.innerHTML = document.fullscreenElement ? "⛶<span class=\"lbl\"> 退出全屏</span>" : "⛶<span class=\"lbl\"> 全屏</span>"; });

  // ---------- 加载 ----------
  function syncURL() {  // URL 即页面状态：Agent 上下文、撤销、分享都依赖它
    XF.replaceSalesURL("overview.html?" + XF.toQuery(Object.assign(filters(), { seg: state.segMode === "pct" ? "pct" : "" })));
  }
  let request = 0;
  async function load() {
    const ticket = ++request;
    document.getElementById("scope-text").textContent =
      `${fmt.periodRange(st.from, st.to)} · ${st.bu_lv1.length ? st.bu_lv1.join("、") : "全部经营单元"} · ${st.rep_office.length ? st.rep_office.join("、") : "全部代表处"}`;
    document.getElementById("to-detail").href = XF.detailURL(filters());
    syncURL();
    cards.forEach(c => c.item.loading(true));
    const c = ctx();
    try {
      const [k, ...data] = await Promise.all([api("kpi", filters()), ...cards.map(x => x.m.load(c))]);
      if (ticket !== request) return;
      renderKpis(k);
      cards.forEach((x, i) => x.item.set(data[i]));
      document.dispatchEvent(new CustomEvent("xf:ready"));
    } catch (error) {
      if (ticket === request) XF.salesError(error);
    } finally {
      if (ticket === request) cards.forEach(x => x.item.loading(false));
    }
  }

  // ---------- Agent 页面适配器 ----------
  XF.agent.register("overview.html", {
    getState: () => Object.assign(filters(), { product_seg_mode: state.segMode }),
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
    async set_view({ product_seg_mode }) {
      if (product_seg_mode) setSegMode(product_seg_mode);
      return `产品段构成：${state.segMode === "pct" ? "占比" : "金额"}`;
    },
  });

  setSegMode(state.segMode);
  await load();
})().catch(XF.salesError);
