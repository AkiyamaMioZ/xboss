/* 人才结构大屏：KPI + 11 个模块卡片（定义见 hr-modules.js）。
 * 与经营总览 home.js 同构：点卡片标题 / 空白处进入二级专题页，点图元下钻到人才盘点。 */
(async function () {
  const { fmt, esc, Charts } = XF;
  const MOD = HR.modules;
  const metaP = HR.getMeta();
  XF.renderNav("hr.html", { app: "hr", meta: metaP });
  const meta = await metaP;

  let filters = HR.filtersFromURL(meta);
  const bar = HR.filterBar(document.getElementById("filters"), meta, filters, f => { filters = f; load(); });
  const ctx = () => MOD.context({ filters, meta, compact: true });
  const open = id => { location.href = MOD.url(id, filters); };

  // ---------- KPI ----------
  const sm = s => `<small>${s}</small>`;
  const KPI_DEF = [
    ["总人数", "Headcount", k => fmt.int(k.cnt) + sm("人"), k => `正式 ${k.formal} · 合作 ${k.partners}`, true],
    ["平均年龄", "Avg. Age", k => HR.num1(k.avg_age) + sm("岁"), k => k.n_age ? `35 岁以下 ${fmt.pct(HR.ratio(k.under35, k.n_age))}` : "未填年龄"],
    ["平均司龄", "Avg. Tenure", k => HR.num1(k.avg_tenure) + sm("年"), k => k.avg_tenure == null ? "未填入职日期或司龄" : "入职日期或台账司龄"],
    ["硕士及以上", "Master+", k => fmt.pct(HR.ratio(k.master_plus, k.n_edu)), k => k.n_edu ? `${k.master_plus} 人 / ${k.n_edu} 人已填学历` : "未填学历"],
    [`高职级（≥${meta.senior_grade}级）`, "Senior", k => fmt.pct(HR.ratio(k.senior, k.n_grade)), k => k.n_grade ? `平均职级 ${HR.num1(k.avg_grade)}` : "未填职级"],
  ];
  const kpiBox = document.getElementById("kpis");
  const renderKpis = k => {
    kpiBox.innerHTML = KPI_DEF.map(([label, eng, v, sub, primary]) =>
      `<div class="card kpi mod ${primary ? "primary" : ""}" title="查看部门画像">
        <div class="k-top"><span class="k-label">${label}</span><span class="eyebrow">${eng}</span></div>
        <div class="k-value num">${v(k)}</div><div class="k-delta">${esc(sub(k))}</div></div>`).join("");
  };
  kpiBox.addEventListener("click", e => { if (e.target.closest(".kpi")) open("kpi_overview"); });

  // ---------- 模块卡片 ----------
  const ICON_EXPAND = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M13.5 2.5 8.5 7.5M6.5 13.5h-4v-4M2.5 13.5l5-5"/></svg>`;
  const board = document.getElementById("board");
  const cards = MOD.layout.map(([id, span]) => {
    const m = MOD.get(id);
    const card = document.createElement("article");
    card.className = `card mod span-${span}`;
    card.dataset.moduleId = "hr_" + id;  // 与经营看板的模块 ID 区分（助手定位用）
    card.title = `点击打开「${m.title}」专题`;
    card.innerHTML = `<header class="card-head"><h3>${esc(m.title)}</h3><div class="tools"><span class="hint">${esc(m.hint)}</span>
      <button class="expand" type="button" aria-label="展开「${esc(m.title)}」">${ICON_EXPAND}</button></div></header>
      <div class="chart"></div>`;
    board.appendChild(card);
    const item = Charts.mount(card.querySelector(".chart"), (T, d) => m.chart(T, d, ctx()), (p, d) => m.click && m.click(p, d, ctx()));
    item.inst.getZr().on("click", e => { if (!e.target) open(id); });
    card.querySelector(".card-head").addEventListener("click", () => open(id));
    return { id, m, item, el:card.querySelector(".chart") };
  });

  const fsBtn = document.getElementById("fullscreen");
  fsBtn.addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener("fullscreenchange", () => { fsBtn.textContent = document.fullscreenElement ? "退出全屏" : "全屏"; });

  // ---------- 加载 ----------
  let requestNumber = 0;
  async function load() {
    const current = ++requestNumber;
    document.getElementById("scope-text").textContent = HR.scopeText(meta, filters);
    document.getElementById("to-review").href = HR.reviewURL(filters);
    XF.ops.replaceDetail("hr.html?" + XF.toQuery(filters));
    cards.forEach(c => c.item.loading(true));
    const c = ctx();
    const [k, ...data] = await Promise.all([HR.api("kpi", filters), ...cards.map(x => x.m.load(c))]);
    if (current !== requestNumber) return;
    renderKpis(k);
    cards.forEach((x, i) => { MOD.describe(x.el,x.id,data[i]); x.item.set(data[i]); x.item.loading(false); });
  }
  window.addEventListener("popstate", () => { filters = HR.filtersFromURL(meta); bar.set(filters); load(); });

  // ---------- Agent 页面适配器（人力资源） ----------
  XF.agent.register("hr.html", {
    getState: () => Object.assign({}, filters),
    async set_filters({ filters: f, mode }) {
      filters = mode === "replace" ? Object.assign({}, f) : Object.assign({}, filters, f);
      bar.set(filters);
      await load();
      return HR.scopeText(meta, filters);
    },
  });

  load().then(() => document.dispatchEvent(new CustomEvent("xf:ready")));
})();
