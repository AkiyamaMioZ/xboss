/* 公共模块：导航、主题、API、格式化、图表注册、筛选状态、多选组件。
 * 无构建步骤、无框架，所有页面通过 <script src> 引入，挂在 window.XF 上。 */
(function () {
  "use strict";

  // ---------------- 主题 ----------------
  const THEME_KEY = "xf-theme";
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  // 工作区共用同一主题。场景明暗由驾驶舱控制。
  let systemTheme = false;
  if (!/^(?:|index\.html)$/.test(location.pathname.split("/").pop())) {
    try {
      const initial = new URLSearchParams(location.search).get("theme") || localStorage.getItem(THEME_KEY);
      if (["light", "dark"].includes(initial)) document.documentElement.dataset.theme = initial;
      else systemTheme = true;
    } catch { systemTheme = true; }
    if (systemTheme) document.documentElement.dataset.theme = mql.matches ? "dark" : "light";
  }
  function effectiveTheme() {
    const t = document.documentElement.getAttribute("data-theme");
    return t || (mql.matches ? "dark" : "light");
  }
  function setTheme(t) {
    systemTheme = false;
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* 隐私模式等场景忽略 */ }
    themeChanged();
  }
  function toggleTheme() { setTheme(effectiveTheme() === "dark" ? "light" : "dark"); }
  mql.addEventListener("change", () => {
    if (systemTheme) {
      document.documentElement.dataset.theme = mql.matches ? "dark" : "light";
      themeChanged();
    }
  });
  function themeChanged() {
    paintThemeIcon();
    Charts.rerenderAll();
    window.dispatchEvent(new CustomEvent("xf:theme", { detail: { theme: effectiveTheme() } }));   // 自己画图（不走 Charts 注册）的页面靠它重画
  }

  // ---------------- 导航 ----------------
  const LOGO = `<svg viewBox="80 170 1700 230" aria-label="xFusion" role="img">
    <g fill="var(--logo-ink)">
      <path d="M1090,267.1c-16.2-2.2-58.2-7.1-86.2-11.9-15.2-2.6-27.3-7.1-26.3-18,1.4-15.1,32.2-21.1,64.3-20,31.4,1.1,53.3,7.7,66.5,21.4l39.9-21.2c-19.1-27.5-55.8-39.9-104.9-41.6-56.9-2-94.4,12.7-107.6,36.6-17,31-1.4,69.9,54.6,80,9.5,1.7,60.5,7.5,88.5,12.4,15.2,2.6,32.6,8.9,26.4,24.8-4.8,12.4-27.5,21.4-68.1,20-37.3-1.3-62.8-8.4-74.7-33.6l-39,20.7c10.8,22.4,29.4,37,51.6,44.1,18.4,5.9,39,9.6,60.6,10.4,18,.6,36.8-1.2,55.6-4.7,18.5-3.5,43.3-15.2,54.1-33.6,23.5-40.2-4.2-78.7-55.3-85.7Z"/>
      <path d="M1515.6,258c-6.7-40.9-31.2-67.6-71.2-76.3-18.5-4-34.5-5.8-53.3-5.8h0s0,0,0,0h0s0,0,0,0c-18.8,0-34.8,1.7-53.3,5.8-40.1,8.7-64.5,35.4-71.2,76.3-2.8,16.8-2.6,34.9.2,51.7,6.7,39.9,30.8,65.9,69.6,75.1,18.6,4.4,39.2,6.5,54.7,6.5h0s0,0,0,0c15.5,0,36.1-2.1,54.7-6.5,38.8-9.2,62.9-35.2,69.6-75.1,2.8-16.8,3-34.9.2-51.7ZM1391.1,349.7c-70.9,0-82.4-28.8-82.7-66.1-.3-37.1,13.2-66.4,82.7-66.4s83,29.3,82.7,66.4c-.3,37.3-11.8,66.1-82.7,66.1Z"/>
      <polygon points="1763 385.2 1720.7 385.2 1592 242.7 1592 385.2 1549.6 385.2 1549.6 182.2 1597.2 182.2 1718.8 316.8 1718.8 182.2 1763 182.2 1763 385.2"/>
      <polygon points="623.8 270 623.8 311.6 473.9 311.6 473.9 385.3 429 385.3 429 385.3 429 182.3 623.8 182.3 623.8 222.8 473.9 222.8 473.9 270 623.8 270"/>
      <rect x="1186.2" y="182.2" width="44.1" height="203"/>
      <path d="M893.4,182.3h-44.9s0,63.5,0,93.5c0,50.6-20.8,72.7-70.9,72.7s-70.9-22.1-70.9-72.7c0-30,0-93.5,0-93.5h-44.9s-.1,72.6,0,107.3c0,70.6,53,100.4,115.8,100.4s115.8-29.9,115.8-100.4c.1-34.7,0-107.3,0-107.3Z"/>
    </g>
    <g fill="var(--brand)">
      <path d="M382.2,182.3c-3.2,0-32.7.7-64.7,24.2-10.7,7.8-23,20.7-34.7,36.3-10.9-15-23.2-27.7-36.6-37.7-28.8-21.4-59.5-22.8-65.4-22.8-55.9,0-101.3,45.6-101.3,101.5s45.4,101.6,101.2,101.6h.2c3.5,0,35.5-.7,65.8-23.2,26.6-19.8,42-45,56.8-69.4,11.2-18.5,21.8-35.9,36.3-48.4,11.7-10.1,26.8-16.7,42.5-18.6h.9v-43.5h-1ZM257.7,283.8c-10.7,18.6-23.3,33.4-37.4,43.8-18.3,13.6-38.7,14.2-39.5,14.2-32,0-57.9-26.1-57.9-58.1s26-58.1,58-58.1c.2,0,20.6.3,39.4,14.2,14.1,10.4,26.6,25.2,37.4,43.8Z"/>
      <path d="M343.1,326.1c-7.5-5.5-17.9-16.8-27.2-29.5-7.8,12.7-15.9,25.5-25.8,37.5,9.5,11.5,18.9,20.9,27.4,27.1,32.1,23.5,61.4,24.1,64.7,24.1h1v-43.5h-1c-.2,0-18.3-.6-39.1-15.8Z"/>
    </g></svg>`;
  const ICON_SUN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
  const ICON_MOON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`;
  // 经营、合同、人力和伙伴使用独立的资料版本。
  // 只记住浏览器里的版式偏好，两个版本始终读取同一份台账。
  const pageName = location.pathname.split("/").pop();
  const layoutKey = "xboss-layout";
  const layoutURL = new URL(location.href);
  const requested = layoutURL.searchParams.get("layout");
  const explicit = ["compact","full"].includes(requested);
  let compact = requested !== "full";
  try {
    if (explicit) {
      localStorage.setItem(layoutKey,requested);
      layoutURL.searchParams.delete("layout");
      history.replaceState(history.state, "", layoutURL);
    } else compact = localStorage.getItem(layoutKey) !== "full";
  } catch { /* 禁用存储时仍能在当前页切换 */ }
  if (pageName && pageName !== "index.html") document.documentElement.dataset.layout = compact ? "compact" : "full";
  function switchLayout() {
    const pending = pageName === "sources.html" && (document.querySelector("#batch:not([hidden]), [data-part=publish], [data-part=files]:not(:empty), #note-file-info:not([hidden])") ||
        [...document.querySelectorAll("main textarea,main input[type=file],#note-title")].some(el=>el.value));
    const edits = pageName === "hr-data.html" && (document.querySelector("#imp-text")?.value || document.querySelector("#save:not(.hidden), .cell.dirty"));
    if ((pending || edits) && !confirm("切换版式会清空未提交的内容，确定切换吗？")) return;
    let target = new URL(location.href);
    if (compact && pageName === "pt-cockpit.html") target.searchParams.delete("view");
    if (!compact) {
      const mode = target.searchParams.get("mode");
      if (pageName.startsWith("pt-") || mode === "partner") target = new URL("pt-cockpit.html",location.href);
      else if ((pageName.startsWith("hr") && pageName !== "hr-data.html" && pageName !== "hr-efficiency.html") || mode === "hr")
        target = new URL("hr-efficiency.html",location.href);
      else if (pageName === "insights.html" && mode) target = new URL("insights.html",location.href);
      else if (salesPages.has(pageName) && pageName !== "overview.html") target = new URL("overview.html",location.href);
    }
    if (compact && target.searchParams.get("mode")==="forecast") target.searchParams.delete("mode");
    if (compact && pageName==="sales.html" && ["poc","discovery"].includes(target.searchParams.get("view"))) target.searchParams.set("view","visits");
    if (compact && pageName==="sources.html" && target.hash==="#poc") target.hash="#tables";
    target.searchParams.set("layout", compact ? "full" : "compact");
    location.assign(target);
  }
  const fullMenu = [
    {key:"home", name:"驾驶舱", href:"index.html"},
    {key:"ops", name:"经营发现", items:[
      ["insights.html", "经营发现", "经营月报、风险、个人提醒与跟进"],
      ["overview.html", "销售结果", "销售合同金额、收入趋势与客户排行"],
      ["analysis.html", "多维分析", "按产品、行业和客户交叉对比"],
      ["detail.html", "明细查询", "按条件查每一笔合同"],
      ["customer.html", "客户洞察", "客户排行与客户画像"],
      ["review.html", "反馈核验", "核验销售结果解读反馈"]]},
    {key:"sales", name:"销售分析", items:[
      ["sales.html", "过程总览", "拜访进度、交流趋势与伙伴运营概况"],
      ["sales.html?view=plans", "拜访提醒", "查看逾期和近期计划，安排下次拜访"],
      ["sales.html?view=visits", "拜访记录", "按客户查拜访次数、交流纪要和下一步"],
      ["sales.html?view=customers", "客户名录", "查看客户档案和历次跟进"]]},
    {key:"hr", name:"人力资源", items:[
      ["hr-efficiency.html", "人均效益", "按岗位、部门和个人查看产出与达成率"],
      ["insights.html?mode=hr", "人效分析", "核对岗位人效达成差距"]]},
    {key:"partner", name:"伙伴经营", items:[
      ["pt-cockpit.html", "伙伴经营面板", "伙伴分布、近期变化与提醒"],
      ["insights.html?mode=partner", "伙伴问题", "关系缺口、投入回报与在途商机"],
      ["pt-relation.html", "关系与动作", "三层关系与七项拓展动作"],
      ["pt-people.html", "关键人物", "联系记录与关注事项"],
      ["pt-business.html", "投入与经营", "资源投入、签约和渠道归属"],
      ["pt-watch.html", "动态与名单", "交叉核对名单、商机与最新动态"],
      ["pt-map.html", "伙伴作战地图", "原表、业务设计与机会点"]]},
    {key:"sources", name:"数据接入", href:"sources.html"}
  ];
  const compactItems = {
    ops: [["overview.html","销售结果","合同金额、趋势、代表处及客户排名"],
          ["insights.html","问题发现","经营异常、核查建议及原始依据"],
          ["insights.html?mode=forecast","经营预测","未来三个月的收入、订货、回款与费用"]],
    sales: [["sales.html","过程总览","拜访计划、交流纪要和跟进趋势"],
            ...fullMenu.find(m=>m.key==="sales").items.slice(1),
            ["sales.html?view=poc","POC 管理","验证目标、资源投入、客户验收与商业转化"],
            ["sales.html?view=discovery","交流关联发现","成交前拜访、纪要关键词和商机成交概率"]],
    hr: [["hr-efficiency.html","人均效益","年化人均收入与各岗位人均产出"],
         ["hr-efficiency.html?view=dept","部门平均效益","按部门核对人均收入和产出分项"],
         ["hr-efficiency.html?view=person","个人效益","销售额、目标、客户拜访与报销明细"]],
    partner: [["pt-cockpit.html","伙伴信息","按名称、编码和行业查找伙伴"],
              ["pt-cockpit.html?view=owners","负责人对应","按负责人核对所负责的伙伴和未匹配记录"]]
  };
  const MENU = compact ? fullMenu.map(m=>compactItems[m.key] ? {...m,items:compactItems[m.key]} : m) : fullMenu;
  // 保留原始路由集合，让合同明细、问题库及驾驶舱深链接继续可用。
  const salesItems = fullMenu.find(m => m.key === "ops").items.slice(1);
  const salesTab = ([href, name]) => [null, name, href];
  const allOpsTabs = [
    ["", "今日推荐"], ["links", "关联发现"], ["library", "问题库"], salesTab(salesItems[0]),
    ["alerts", "个人提醒"], ["tasks", "跟进清单"], ["data", "经营台账"], ...salesItems.slice(1).map(salesTab)
  ];
  const opsTabs = compact ? [salesTab(salesItems[0]), ["", "问题发现"], ["forecast","经营预测"]] : allOpsTabs;
  const domainTabs = {
    hr: compact ? compactItems.hr : [["hr-efficiency.html", "岗位人效"], ["hr-efficiency.html?view=dept", "部门人效"],
         ["hr-efficiency.html?view=person", "个人人效"], ["insights.html?mode=hr", "人效分析"]],
    partner: MENU.find(m => m.key === "partner").items,
    sources: [["#tables", "经营表"], ["#hr", "人员台账"], ["hr-data.html", "人效录入"],
              ["#partner", "伙伴台账"], ...(compact?[["#poc","POC 台账"]]:[]), ["#meetings", "会议纪要"], ["#history", "版本记录"]]
  };
  const salesPages = new Set([...salesItems.map(([href]) => href), "module.html", "contract.html"]);
  const salesPage = salesPages.has(pageName);
  let salesRevision = salesPage ? new URLSearchParams(location.search).get("revision") : null;
  let externalSales = !!salesRevision;
  function insightURL(fields) {
    const sp = new URLSearchParams();
    for (const key of ["mode","period","office","id","revision","source","metric","window","basis","rule","op","value","key","also","topic","q","view"]) {
      if (fields[key]) sp.set(key,fields[key]);
    }
    return "insights.html" + (sp.size ? "?" + sp : "");
  }
  // 月报参数只用于返回。禁止把客户、搜索词或整条来源 URL 带到其他页。
  const originKeys = ["period", "office", "revision", "mode", "id"];
  function reportOrigin() {
    if (!salesPages.has(pageName)) return {};
    let params = new URLSearchParams(location.search);
    if (!params.has("from_period") && document.referrer) {
      const ref = new URL(document.referrer);
      if (ref.origin === location.origin && salesPages.has(ref.pathname.slice(1))) params = ref.searchParams;
    }
    const fields = {};
    for (const key of originKeys) {
      const value = params.get("from_" + key);
      if (value && value.length <= 180) fields[key] = value;
    }
    if (![...allOpsTabs,...opsTabs].some(([mode]) => mode === fields.mode)) delete fields.mode;
    return fields;
  }
  const origin = reportOrigin();
  function salesURL(url, from = origin) {
    const dest = new URL(url, location.href);
    if (dest.origin !== location.origin || !salesPages.has(dest.pathname.slice(1))) return url;
    if (externalSales && salesRevision && !dest.searchParams.has("revision")) dest.searchParams.set("revision", salesRevision);
    for (const k of originKeys) if (from[k]) dest.searchParams.set("from_" + k, from[k]);
    return dest.pathname.slice(1) + dest.search + dest.hash;
  }
  const sharedFilters = ["period_from", "period_to", "bu_lv1", "rep_office"];
  const breakdownFilters = [...sharedFilters, "product_seg", "sub_industry", "report_item_l2"];
  const salesFilters = {"overview.html": sharedFilters, "analysis.html": breakdownFilters, "detail.html": breakdownFilters};
  function routeSales(from = origin) {
    const filters = salesPages.has(pageName) ? filtersFromURL() : {};
    for (const a of document.querySelectorAll('.nav-group[data-group="ops"] a, .section-tabs a[data-sales]')) {
      const href = a.dataset.sales || a.getAttribute("href").split("?")[0];
      if (!salesPages.has(href)) continue;
      // 只传递目标页能展示、也能清除的合同筛选。
      const query = toQuery(Object.fromEntries((salesFilters[href] || []).map(k => [k, filters[k]])));
      a.setAttribute("href", salesURL(href + (query ? "?" + query : ""), from));
    }
  }
  function replaceSalesURL(url) {
    history.replaceState(history.state, "", salesURL(url));
    routeSales();
  }
  // 复用各业务页已绑定事件的页签节点。导航高度、展开、键盘和滚动行为只维护一份。
  function sectionNav(head, label, back, tabs) {
    const strip = tabs instanceof Element ? tabs : document.createElement("nav");
    if (Array.isArray(tabs)) {
      strip.innerHTML = tabs.map(([href, name, current]) =>
        `<a href="${esc(href)}"${current ? ' aria-current="page"' : ""}${salesPages.has(href) ? ` data-sales="${href}"` : ""}>${esc(name)}</a>`).join("");
      strip.setAttribute("aria-label", label);
    }
    strip.id ||= "section-tabs";
    strip.classList.add("section-tabs");
    const bar = strip.closest("#op-nav, #crm-bar") || document.createElement("div");
    bar.className = "section-nav";
    bar.innerHTML = `<div class="section-inner">
      <a class="section-back" href="${esc(back[0])}"><span aria-hidden="true">←</span>返回${esc(back[1])}</a>
      <button type="button" class="section-more" aria-label="展开全部页签" aria-controls="${strip.id}" aria-expanded="false">${ICON_CARET}</button>
      <button type="button" class="layout-switch" aria-label="切换到${compact?"完整版":"精简版"}" title="切换到${compact?"完整版":"精简版"}">
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M2 8h16M8 8v9"/></svg>
        <span>${compact?"完整版":"精简版"}</span></button>
    </div>`;
    const more = bar.querySelector(".section-more");
    const toggle = bar.querySelector(".layout-switch");
    toggle.onclick = switchLayout;
    more.before(strip);
    head.after(bar);
    const selected = () => strip.querySelector('[aria-current="page"]');
    const reveal = () => {
      const current = selected();
      if (bar.classList.contains("expanded") || !current) return;
      if (current.offsetLeft < strip.scrollLeft || current.offsetLeft + current.offsetWidth > strip.scrollLeft + strip.clientWidth)
        strip.scrollLeft = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
    };
    const expand = open => {
      bar.classList.toggle("expanded", open);
      more.setAttribute("aria-expanded", String(open));
      more.setAttribute("aria-label", open ? "收起页签" : "展开全部页签");
      if (open) selected()?.focus({preventScroll:true});
      else reveal();
    };
    more.onclick = () => expand(!bar.classList.contains("expanded"));
    strip.addEventListener("click", e => {
      if (bar.classList.contains("expanded") && e.target.closest("a,button")) expand(false);
    });
    bar.addEventListener("keydown", e => {
      if (e.key === "Escape" && bar.classList.contains("expanded")) {
        e.stopPropagation();
        expand(false);
        more.focus();
      }
    });
    for (const type of ["pointerdown", "focusin"]) document.addEventListener(type, e => {
      if (bar.classList.contains("expanded") && !bar.contains(e.target)) expand(false);
    });
    // 经营、CRM 和接入页在原页切换，当前标签可能在加载后才产生。
    const refresh = () => {
      if (!bar.clientWidth || bar.classList.contains("expanded")) return;
      const inner = bar.firstElementChild;
      const room = inner.clientWidth - inner.firstElementChild.offsetWidth - toggle.offsetWidth - 2*parseFloat(getComputedStyle(inner).columnGap);
      bar.classList.toggle("has-more", strip.scrollWidth > room + 1);
      reveal();
    };
    new MutationObserver(refresh).observe(strip, {childList:true, subtree:true, attributes:true, attributeFilter:["aria-current"]});
    new ResizeObserver(refresh).observe(bar);
    window.addEventListener("resize", () => {
      if (bar.classList.contains("expanded")) { expand(false); refresh(); }
    });
  }
  function salesNav(head, active) {
    const { period, office, revision } = origin;
    const back = insightURL(origin);
    document.querySelector('.nav [href="insights.html"]').setAttribute("href", back);
    const tabs = opsTabs.map(([mode, name, href]) => href ? [href, name, href === active]
      : [insightURL({ period, office, revision, mode }), name]);
    const parent = !compact || Object.keys(origin).length ? [back, "经营发现"] :
      pageName==="overview.html" ? ["index.html","首页"] : ["overview.html","销售结果"];
    sectionNav(head, "经营发现", parent, tabs);
    routeSales();
  }
  function workspace(group, active) {
    const main = document.querySelector("main");
    const head = main?.querySelector(":scope > :is(.screen-head,.page-head,.op-header,.wr-head,.crm-head,.in-head)");
    if (!head) return;
    main.classList.add("workspace");
    head.classList.add("workspace-head");
    if (salesPages.has(pageName)) return salesNav(head, active);
    const home = ["index.html", "首页"];
    const native = main.querySelector("#op-tabs, #crm-tabs, .eff-tabs");
    if (native) {
      const back = active === "insights.html?mode=hr" ? ["hr-efficiency.html", "人力资源"]
        : active === "insights.html?mode=partner" ? ["pt-cockpit.html", "伙伴经营"] : home;
      return sectionNav(head, group, back, native);
    }
    if (group === "sources") {
      const entry = pageName === "hr-data.html";
      const links = domainTabs.sources.map(([href, title]) =>
        [entry && href.startsWith("#") ? "sources.html" + href : href, title, href === pageName]);
      sectionNav(head, "接入方式", entry ? ["sources.html#hr", "数据接入"] : home, links);
      main.querySelector(".section-tabs").classList.add("in-tabs");
      return;
    }
    const tabs = domainTabs[group].map(([href, title]) => [href, title, href === (compact ? active : pageName)]);
    if (group === "partner") {
      const back = new URLSearchParams(location.search).has("from_id") ? ["insights.html?mode=partner", "伙伴问题"]
        : pageName === "pt-cockpit.html" ? home : ["pt-cockpit.html", "伙伴经营"];
      sectionNav(head, "伙伴经营", back, tabs);
    } else {
      // 旧的人才专题仍可从深链接进入，主菜单只保留人效。
      tabs.push([pageName + location.search, document.querySelector("main h1").textContent, true]);
      sectionNav(head, "人力资源", ["hr-efficiency.html", "人力资源"], tabs);
    }
  }
  function salesSourceLabel(source) {
    return source === "mock" ? "销售合同 · 演示数据" : source === "csv" ? "销售合同 · 外部 CSV" : "销售合同";
  }
  const ICON_CARET = `<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const ICON_CHAT = `<svg class="spark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 17a3 3 0 0 1-1-2V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H9l-5 3ZM8 9h8m-8 5h5"/></svg>`;

  /** renderNav(active, {app, meta, overlay, theme})
   *  active：当前页面文件名；app：sales | hr | partner（专题等不在菜单里的页面用来决定高亮哪个分组）；
   *  overlay：启动台用的透明顶栏；theme=false 时不显示主题切换；meta 为返回 {updated_at, source} 的 Promise */
  function renderNav(active, opts = {}) {
    const activeGroup = (MENU.find(m => m.href === active || m.items?.some(([h]) => h === active)) ||
      fullMenu.find(m => m.items?.some(([h]) => h === active)) || {key:opts.app || "ops"}).key;
    const label = m => {
      const short = {ops:"发现",sales:"销售",hr:"人力",partner:"伙伴",sources:"数据"}[m.key];
      return short ? `<span class="nav-full">${m.name}</span><span aria-hidden="true" class="nav-short">${short}</span>` : `<span>${m.name}</span>`;
    };
    const sales = opts.salesHome || salesPages.has(pageName);
    const nav = document.createElement("header");
    nav.className = "nav" + (opts.overlay ? " nav-overlay" : "") + (sales ? " sales-nav" : "");
    nav.dataset.section = activeGroup;
    nav.innerHTML = `
      <a class="nav-brand" href="index.html" title="返回经营驾驶舱" aria-label="返回经营驾驶舱">${LOGO}<span class="sep"></span><span class="title">xBoss</span>${opts.salesHome ? '<span class="sales-back">驾驶舱</span>' : ""}</a>
      <nav class="nav-menu" aria-label="主菜单">${MENU.map(m => {
        if (!m.items) return `<a aria-label="${m.name}" class="nav-item${activeGroup === m.key ? " active" : ""}" href="${m.href}"${activeGroup === m.key ? ' aria-current="page"' : ""}>${label(m)}</a>`;
        const cur = m.items.find(([h]) => h === active);
        return `<div class="nav-group${activeGroup === m.key ? " active" : ""}" data-group="${m.key}">
          <button class="nav-item" type="button" aria-label="${m.name}" aria-haspopup="true" aria-expanded="false">${label(m)}${cur ? `<span class="nav-cur">${cur[1]}</span>` : ""}${ICON_CARET}</button>
          <div class="nav-drop" role="menu" aria-label="${m.name}">${m.items.map(([h, name, desc]) =>
            `<a role="menuitem" href="${h}" class="${h === active ? "on" : ""}"${h === active ? ' aria-current="page"' : ""}><b>${name}</b><span>${desc}</span></a>`).join("")}</div>
        </div>`;
      }).join("")}</nav>
      <div class="nav-right">
        <span class="badge" id="nav-source">${sales ? "销售合同" : "演示数据"}</span>
        <span class="updated" id="nav-updated"></span>
        <span class="nav-clock" id="nav-clock"></span>
        <button class="nav-agent" id="nav-agent" type="button" aria-label="打开智能助手（快捷键 /）" title="智能助手（快捷键 /）">${ICON_CHAT}<span>提问</span><kbd>/</kbd></button>
        ${opts.theme === false ? "" : `<button class="icon-btn" id="theme-btn" type="button" aria-label="切换浅色/深色模式" title="切换浅色/深色模式"></button>`}
      </div>`;
    document.body.prepend(nav);
    if (!opts.overlay) workspace(activeGroup, active);
    // 手机导航放不下来源标识。把它放在销售页标题旁，合同号等动态标题仍独立更新。
    const heading = sales && !opts.overlay && document.querySelector("main :is(.page-head,.screen-head) h1");
    let pageSource;
    if (heading) {
      const row = document.createElement("div");
      row.className = "sales-heading";
      heading.before(row);
      pageSource = document.createElement("small");
      pageSource.className = "sales-source";
      pageSource.textContent = "销售合同";
      row.append(heading, pageSource);
    }
    // 无障碍：键盘用户第一下 Tab 可以直接跳过导航进入正文
    const main = document.querySelector("main") || document.querySelector(".lp-greet");
    if (main) {
      if (!main.id) main.id = "main";
      if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
      const skip = document.createElement("a");
      skip.className = "skip-link"; skip.href = "#" + main.id; skip.textContent = "跳到主要内容";
      document.body.prepend(skip);
    }
    nav.querySelector("#theme-btn")?.addEventListener("click", toggleTheme);
    bindNavMenus(nav);
    // 大屏时钟：每 15 秒刷新
    const clock = nav.querySelector("#nav-clock");
    const tick = () => {  // 日期部分在窄屏下隐藏，只留时间
      const d = new Date(), p = n => String(n).padStart(2, "0");
      clock.innerHTML = `<span class="c-date">${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 周${"日一二三四五六"[d.getDay()]} </span>${p(d.getHours())}:${p(d.getMinutes())}`;
    };
    tick(); setInterval(tick, 15000);
    paintThemeIcon();
    (opts.meta || getMeta()).then(m => {
      const badge = nav.querySelector("#nav-source");
      if (!badge) return;
      if (m.updated_at) nav.querySelector("#nav-updated").textContent = `数据更新 ${m.updated_at}`;
      if (activeGroup === "sales") {
        badge.textContent = m.workspace === "demo" ? "客户 · 演示数据" : "客户 · 本机台账";
        badge.classList.toggle("live-source", m.workspace === "local");
        return;
      }
      if (sales) {
        const label = salesSourceLabel(m.source);
        nav.classList.toggle("external-sales", m.source === "csv");
        for (const mark of [badge, pageSource]) {
          if (!mark) continue;
          if (!mark.dataset.period) mark.textContent = label;
          mark.title = label + "。销售合同与数据接入中的经营表分别计算。";
        }
        return;
      }
      if (activeGroup === "hr" || activeGroup === "partner" || active === "hr-data.html") {
        const source = m.source === "demo" || m.source === "mock" ? "演示数据" : m.source === "empty" ? "未接入" : m.source === "import" ? "已导入" : "核对来源";
        badge.textContent = (activeGroup === "partner" ? "伙伴" : "人力") + " · " + source;
        badge.title = (m.as_of || m.updated_at || m.snapshot || "") + " " + source;
        badge.classList.toggle("live-source", m.source === "import");
        return;
      }
      if (m.source === "demo" || m.source === "mock" || m.revision?.startsWith("example-")) {
        badge.title = m.name || "当前为虚拟演示数据" + (m.updated_at ? ` · 数据更新 ${m.updated_at}` : "");
      } else if (m.source) badge.remove();
    }).catch(() => {});
    return nav;
  }

  /** 二级菜单：鼠标悬停展开（离开后稍等再收，便于斜着移到菜单上）；点击、键盘（Enter / ↓ / Esc）同样可用 */
  function bindNavMenus(nav) {
    const groups = [...nav.querySelectorAll(".nav-group")];
    const hoverable = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const setOpen = (g, open) => {
      g.classList.toggle("open", open);
      g.querySelector(".nav-item").setAttribute("aria-expanded", String(open));
    };
    const closeAll = except => groups.forEach(g => { if (g !== except) setOpen(g, false); });
    groups.forEach(g => {
      const btn = g.querySelector(".nav-item");
      let t = null;
      // 鼠标设备上悬停已经展开，点击只负责“保持展开”，避免悬停展开后一点击反而收起
      btn.addEventListener("click", e => { e.stopPropagation(); const open = hoverable || !g.classList.contains("open"); closeAll(g); setOpen(g, open); });
      btn.addEventListener("keydown", e => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault(); e.stopPropagation();
          closeAll(g); setOpen(g,true);
          g.querySelector(e.key==="ArrowDown" ? ".nav-drop a" : ".nav-drop a:last-child")?.focus();
        }
      });
      g.addEventListener("keydown", e => {
        const links = [...g.querySelectorAll(".nav-drop a")], i = links.indexOf(document.activeElement);
        if (e.key === "Escape") { setOpen(g, false); btn.focus(); }
        if (i >= 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          e.preventDefault(); links[(i + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length].focus();
        }
      });
      g.addEventListener("focusout", () => setTimeout(() => { if (!g.contains(document.activeElement)) setOpen(g, false); }, 0));
      if (hoverable) {
        // 退出沉浸会让菜单出现在静止的鼠标下，启动台只响应真正的移动。
        g.addEventListener(document.body.classList.contains("lp") ? "pointermove" : "pointerenter", e => {
          if (e.pointerType==="touch") return;
          clearTimeout(t);
          if (!g.classList.contains("open")) {closeAll(g); setOpen(g, true);}
        });
        g.addEventListener("pointerleave", () => { clearTimeout(t); t = setTimeout(() => setOpen(g, false), 160); });
      }
    });
    document.addEventListener("click", e => { if (!nav.contains(e.target)) closeAll(); });
  }

  function paintThemeIcon() {
    const b = document.getElementById("theme-btn");
    if (b) b.innerHTML = effectiveTheme() === "dark" ? ICON_SUN : ICON_MOON;
  }

  // ---------------- API ----------------
  function toQuery(obj) {
    const sp = new URLSearchParams();
    Object.entries(obj || {}).forEach(([k, v]) => {
      if (v === undefined || v === null || v === "") return;
      if (Array.isArray(v)) v.forEach(x => sp.append(k, x));
      else sp.append(k, v);
    });
    return sp.toString();
  }
  function salesError(error) {
    if (!salesPage || !error.message.includes("数据已更新")) throw error;
    if (document.getElementById("sales-stale")) return;
    const warning = document.createElement("div");
    warning.id = "sales-stale";
    warning.className = "card";
    warning.setAttribute("role", "alert");
    const latest = new URL(location.href);
    latest.searchParams.delete("revision");
    warning.innerHTML = `销售数据已更新，当前分析已过期。请重新核对筛选条件和金额。 <a class="btn" href="${esc(latest.href)}">打开最新数据</a>`;
    document.querySelector("main").prepend(warning);
    warning.scrollIntoView({block:"center"});
  }
  async function api(path, params) {
    const qs = toQuery(salesRevision ? {...params, revision:salesRevision} : params);
    const res = await fetch(`/api/${path}${qs ? "?" + qs : ""}`);
    const data = await res.json();
    if (!res.ok) {
      const error = new Error(data.error || res.statusText);
      if (salesPage && error.message.includes("数据已更新")) salesError(error);
      throw error;
    }
    return data;
  }
  let metaPromise = null;
  function getMeta() {
    return metaPromise ||= api("meta").then(meta => {
      if (salesPage) {
        salesRevision = meta.revision;
        externalSales = meta.source === "csv";
        routeSales();
      }
      return meta;
    });
  }

  // ---------------- 筛选状态 <-> URL ----------------
  const SCALAR_KEYS = ["period_from", "period_to", "q", "amount_min", "amount_max", "customer_code", "project_name", "contract_no"];
  const MULTI_KEYS = ["rep_office", "bu_lv1", "bu_lv2", "product_seg", "product_name",
    "sub_industry", "sub_industry_detail", "report_item_l2", "customer_name"];
  function filtersFromURL(search) {
    const sp = new URLSearchParams(search ?? location.search);
    const f = {};
    MULTI_KEYS.forEach(k => { const v = sp.getAll(k); if (v.length) f[k] = v; });
    SCALAR_KEYS.forEach(k => { const v = sp.get(k); if (v) f[k] = v; });
    return f;
  }
  function detailURL(filters) { return salesURL("detail.html?" + toQuery(filters)); }

  // ---------------- 格式化 ----------------
  const fmt = {
    money(v) {  // 紧凑：亿/万
      if (v == null || isNaN(v)) return "-";
      const a = Math.abs(v);
      if (a >= 1e8) return (v / 1e8).toFixed(2) + "亿";
      if (a >= 1e4) return (v / 1e4).toFixed(a >= 1e6 ? 0 : 1) + "万";
      return v.toFixed(0) + "元";
    },
    yuan(v) { return v == null ? "-" : v.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },
    int(v) { return v == null ? "-" : Math.round(v).toLocaleString("zh-CN"); },
    pct(v, d = 1) { return v == null || !isFinite(v) ? "-" : (v * 100).toFixed(d) + "%"; },
    period(p) { return p ? `${p.slice(0, 4)}-${p.slice(4)}` : ""; },
    periodRange(a, b) { return a && b ? (a === b ? fmt.period(a) : `${fmt.period(a)} ~ ${fmt.period(b)}`) : "全部期间"; },
  };
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function shiftPeriod(p, months) {
    const idx = +p.slice(0, 4) * 12 + (+p.slice(4) - 1) + months;
    return `${Math.floor(idx / 12)}${String(idx % 12 + 1).padStart(2, "0")}`;
  }
  /** 同比变化：返回 {ratio, text, cls}；上期为 0 或缺失时 ratio 为 null */
  function delta(cur, prev) {
    if (prev == null || !prev) return { ratio: null, text: "无同期", cls: "" };
    const r = (cur - prev) / Math.abs(prev);
    return { ratio: r, text: `${r >= 0 ? "▲" : "▼"} ${fmt.pct(Math.abs(r))}`, cls: r >= 0 ? "delta-up" : "delta-down" };
  }

  // ---------------- 图表主题 & 注册 ----------------
  function readTheme() {
    const cs = getComputedStyle(document.body || document.documentElement);
    const v = n => cs.getPropertyValue(n).trim();
    return {
      dark: effectiveTheme() === "dark",
      palette: ["--c1", "--c2", "--c3", "--c4", "--c5", "--c6", "--c7"].map(v),
      other: v("--c-other"),
      seq: ["--seq-0", "--seq-1", "--seq-2", "--seq-3", "--seq-4"].map(v),
      div: [v("--div-neg"), v("--div-mid"), v("--div-pos")],
      brand: v("--brand"), text: v("--text"), text2: v("--text-2"), text3: v("--text-3"),
      surface: v("--surface"), surface2: v("--surface-2"), grid: v("--grid"), axis: v("--axis"),
      border: v("--border-strong"), up: v("--up"), down: v("--down"),
    };
  }
  /** 公共图表骨架：发丝网格、次级文字色、统一 tooltip */
  function baseOption(T) {
    return {
      backgroundColor: "transparent",
      color: T.palette,
      textStyle: { color: T.text2, fontFamily: "system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif" },
      tooltip: {
        backgroundColor: T.surface, borderColor: T.border, borderWidth: 1, padding: [8, 12],
        textStyle: { color: T.text, fontSize: 12 }, extraCssText: "box-shadow:0 6px 20px rgba(0,0,0,.15);border-radius:8px;",
      },
      legend: { textStyle: { color: T.text2 }, icon: "roundRect", itemWidth: 10, itemHeight: 10, itemGap: 14 },
      grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
      animationDuration: 500,
    };
  }
  function catAxis(T, extra) {
    return Object.assign({
      type: "category", axisLine: { lineStyle: { color: T.axis } }, axisTick: { show: false },
      axisLabel: { color: T.text2, fontSize: 11 },
    }, extra);
  }
  function valAxis(T, extra) {
    return Object.assign({
      type: "value", splitLine: { lineStyle: { color: T.grid, type: "solid" } },
      axisLabel: { color: T.text3, fontSize: 11, formatter: v => fmt.money(v) },
    }, extra);
  }

  const Charts = {
    items: [],
    /** build(T, data) 返回 ECharts option；数据变化调用 item.set(data)；主题变化自动重绘 */
    mount(el, build, onClick) {
      const inst = echarts.init(el, null, { renderer: "canvas" });
      const item = {
        el, inst, build, data: null,
        set(data) { item.data = data; item.h = el.clientHeight; inst.setOption(build(readTheme(), data, el), true); },
        loading(on) { el.classList.toggle("loading", !!on); },
      };
      if (onClick) inst.on("click", p => onClick(p, item.data));
      // 尺寸变化：先缩放；高度变化较大时按新高度重绘（例如排名条数随卡片高度增减）
      new ResizeObserver(() => { inst.resize(); if (item.data && Math.abs(el.clientHeight - (item.h || 0)) > 24) item.set(item.data); }).observe(el);
      this.items.push(item);
      return item;
    },
    rerenderAll() { this.items.forEach(i => { if (i.data) i.set(i.data); }); },
  };

  /** 固定的"实体→颜色"映射：颜色跟随实体而不是排名，筛选后幸存者不换色 */
  function colorMap(keys, T) {
    const m = {};
    keys.forEach((k, i) => { m[k] = i < T.palette.length ? T.palette[i] : T.other; });
    return m;
  }

  // ---------------- 同色系深浅（内外环图：外环继承内环色系） ----------------
  const hexRgb = h => { const x = h.replace("#", ""); const f = x.length === 3 ? x.split("").map(c => c + c).join("") : x; return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16)); };
  const rgbHex = c => "#" + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
  /** a 与 b 按 t（0~1）混合 */
  function mixColor(a, b, t) { const x = hexRgb(a), y = hexRgb(b); return rgbHex(x.map((v, i) => v + (y[i] - v) * t)); }
  /** 由同一个基色生成 n 个由深到浅的色阶（先给金额大的），深色端略加黑、浅色端加白 */
  function shades(base, n) {
    if (n <= 1) return [mixColor(base, "#ffffff", 0.28)];
    return Array.from({ length: n }, (_, i) => {
      const t = -0.22 + 0.7 * (i / (n - 1));  // -0.22（加深）→ 0.48（变浅）
      return t < 0 ? mixColor(base, "#000000", -t) : mixColor(base, "#ffffff", t);
    });
  }
  /** 在该底色上可读的文字颜色 */
  function inkOn(bg) {
    const [r, g, b] = hexRgb(bg).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? "#141416" : "#ffffff";
  }
  /** 内外环数据：内环各类用不同色系，外环子项继承父色系、按值由深到浅 */
  function nestedRing(parents, cm) {
    return parents.map(p => {
      const kids = p.children.slice().sort((a, b) => b.value - a.value), cs = shades(cm[p.name], kids.length);
      return Object.assign({}, p, {
        itemStyle: { color: cm[p.name] }, label: { color: inkOn(cm[p.name]) },
        children: kids.map((k, i) => Object.assign({}, k, { itemStyle: { color: cs[i] }, label: { color: inkOn(cs[i]) } })),
      });
    });
  }

  // ---------------- 期间选择 ----------------
  function periodPresets(periods) {
    const last = periods[periods.length - 1], first = periods[0];
    const y = last.slice(0, 4);
    return [
      { key: "ytd", label: `${y}年累计`, from: `${y}01`, to: last },
      { key: "r12", label: "近12个月", from: shiftPeriod(last, -11), to: last },
      { key: "ly", label: `${+y - 1}年全年`, from: `${+y - 1}01`, to: `${+y - 1}12` },
      { key: "all", label: "全部", from: first, to: last },
    ];
  }
  /** 渲染"预设 + 自定义起止"期间控件；onChange({from,to}) */
  function periodControl(container, periods, init, onChange) {
    const presets = periodPresets(periods);
    const opts = periods.map(p => `<option value="${p}">${fmt.period(p)}</option>`).join("");
    container.innerHTML = `
      <span class="label">会计期</span>
      <div class="seg">${presets.map(p => `<button type="button" data-k="${p.key}">${p.label}</button>`).join("")}</div>
      <select class="select" data-r="from" aria-label="起始会计期">${opts}</select><span class="muted">至</span>
      <select class="select" data-r="to" aria-label="结束会计期">${opts}</select>`;
    const sf = container.querySelector('[data-r="from"]'), st = container.querySelector('[data-r="to"]');
    function paint(from, to) {
      sf.value = from; st.value = to;
      container.querySelectorAll(".seg button").forEach(b => {
        const p = presets.find(x => x.key === b.dataset.k);
        b.classList.toggle("on", p.from === from && p.to === to);
      });
    }
    function emit(from, to) {
      if (from > to) [from, to] = [to, from];
      paint(from, to); onChange({ from, to });
    }
    container.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => {
      const p = presets.find(x => x.key === b.dataset.k); emit(p.from, p.to);
    }));
    sf.addEventListener("change", () => emit(sf.value, st.value));
    st.addEventListener("change", () => emit(sf.value, st.value));
    const def = init && init.from ? init : presets[0];
    paint(def.from, def.to);
    // set：供 Agent 以编程方式设置期间（只更新控件，不触发 onChange）
    return { from: def.from, to: def.to, presets, set: paint };
  }

  // ---------------- 多选下拉 ----------------
  let openPop = null;
  document.addEventListener("click", e => {
    if (openPop && !openPop.root.contains(e.target)) { openPop.close(); }
  });
  function multiSelect(root, { label, options, value = [], onChange, bare = false }) {
    root.classList.add("ms");
    let selected = new Set(value);
    let opts = options.slice();
    root.innerHTML = `<button type="button" class="ms-btn"></button>`;
    const btn = root.querySelector(".ms-btn");
    let pop = null;
    function paintBtn() {
      const n = selected.size;
      const pre = bare ? "" : `${label}：`;  // bare：外部已有字段标签时不重复显示
      btn.textContent = n === 0 ? `${pre}全部` : n === 1 ? `${pre}${[...selected][0]}` : `${pre}已选 ${n} 项`;
      btn.classList.toggle("has", n > 0);
      btn.title = n ? [...selected].join("、") : "";
    }
    function close() { if (pop) { pop.remove(); pop = null; openPop = null; onChange && onChange([...selected]); } }
    function open() {
      if (openPop) openPop.close();
      pop = document.createElement("div");
      pop.className = "ms-pop";
      pop.innerHTML = `<input class="input ms-search" placeholder="搜索${esc(label)}…">
        <div class="ms-list"></div>
        <div class="ms-foot"><button type="button" class="btn ghost" data-a="all">全选</button>
        <button type="button" class="btn ghost" data-a="none">清空</button>
        <button type="button" class="btn primary" data-a="ok">确定</button></div>`;
      root.appendChild(pop);
      const list = pop.querySelector(".ms-list"), search = pop.querySelector(".ms-search");
      function paintList() {
        const kw = search.value.trim();
        list.innerHTML = opts.filter(o => !kw || o.includes(kw)).map(o =>
          `<label><input type="checkbox" value="${esc(o)}" ${selected.has(o) ? "checked" : ""}>${esc(o)}</label>`).join("")
          || `<div class="muted" style="padding:8px">无匹配项</div>`;
      }
      list.addEventListener("change", e => {
        const cb = e.target; cb.checked ? selected.add(cb.value) : selected.delete(cb.value); paintBtn();
      });
      search.addEventListener("input", paintList);
      pop.querySelector(".ms-foot").addEventListener("click", e => {
        const a = e.target.dataset.a;
        if (a === "all") { list.querySelectorAll("input").forEach(cb => selected.add(cb.value)); paintList(); paintBtn(); }
        if (a === "none") { selected.clear(); paintList(); paintBtn(); }
        if (a === "ok") close();
      });
      paintList(); search.focus();
      openPop = { root, close };
    }
    btn.addEventListener("click", e => { e.stopPropagation(); pop ? close() : open(); });
    paintBtn();
    return {
      get value() { return [...selected]; },
      set value(v) { selected = new Set(v || []); paintBtn(); },
      setOptions(o) { opts = o.slice(); selected = new Set([...selected].filter(x => opts.includes(x))); paintBtn(); },
    };
  }

  // ---------------- 表格排序 ----------------
  /** 为 thead 中带 data-sort 的列挂上点击排序，state = {sort, dir} */
  function bindSort(thead, state, onSort) {
    function paint() {
      thead.querySelectorAll("th[data-sort]").forEach(th => {
        th.classList.add("sortable");
        th.querySelector(".arrow")?.remove();
        if (th.dataset.sort === state.sort) th.insertAdjacentHTML("beforeend", `<span class="arrow">${state.dir === "asc" ? "↑" : "↓"}</span>`);
      });
    }
    thead.addEventListener("click", e => {
      const th = e.target.closest("th[data-sort]"); if (!th) return;
      const k = th.dataset.sort;
      state.dir = state.sort === k && state.dir === "desc" ? "asc" : "desc";
      state.sort = k; paint(); onSort();
    });
    paint();
    return { paint };  // Agent 改排序后用来刷新箭头
  }

  function downloadCSV(filename, header, rows) {
    const line = arr => arr.map(v => {
      let s = String(v ?? "");
      if (typeof v === "string" && /^(?:[\t\r\n]|[\s\uFEFF]*[=+@\-＝＋－＠])/.test(s)) s = "'" + s;
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(",");
    const blob = new Blob(["﻿" + [line(header), ...rows.map(line)].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** 匿名用户 id（暂无登录）：用于行为埋点和个性化，接入统一认证后换成工号 */
  function uid() {
    try {
      let v = localStorage.getItem("xf-uid");
      if (!v) { v = "u-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); localStorage.setItem("xf-uid", v); }
      return v;
    } catch (e) { return "anon"; }
  }
  /** 行为埋点：曝光 / 点击 / 提问 / 下钻，批量用 sendBeacon 发送 */
  /** 用户本地的时间与环境：用于学习“周一上午常看什么、月末常看什么”这类周期规律 */
  function ctx() {
    const d = new Date(), p = n => String(n).padStart(2, "0");
    return { day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, hour: d.getHours(), tz: -d.getTimezoneOffset(),
      page: location.pathname.split("/").pop() || "index.html", device: window.innerWidth < 760 ? "mobile" : "desktop",
      scene: (window.LP && LP.stage && LP.stage.scene && LP.stage.scene.id) || undefined };
  }
  let evq = [], evt = 0;
  function track(item) {
    evq.push(item); clearTimeout(evt);
    evt = setTimeout(flushTrack, 800);
  }
  function flushTrack() {
    if (!evq.length) return;
    const body = JSON.stringify({ uid: uid(), ctx: ctx(), items: evq.splice(0) });
    try { if (navigator.sendBeacon && navigator.sendBeacon("/api/events", new Blob([body], { type: "application/json" }))) return; } catch (e) { /* 退回 fetch */ }
    fetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  }
  function finishPage() {
    // Page lifecycle listeners can run in registration order. Close active reads
    // before sending the final queue, including on mobile backgrounding.
    document.dispatchEvent(new Event("xf:finish-reading"));
    clearTimeout(evt);flushTrack();
  }
  window.addEventListener("pagehide",finishPage);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)finishPage();});
  async function post(path, body) {
    const res = await fetch("/api/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ uid: uid(), ctx: ctx() }, body)) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  }

  /** 中文排版：段落最后一行不能只剩一两个字（启泽的排版规则）。
   *  把段尾 n 个字（标点不计，行内元素如引用标签算一个）包进不换行的 span，换行时一起走，最后一行至少 n 个字。
   *  用于 AI 回答、助手回复这类动态文本；固定文案仍然人工调字。 */
  const WORD = /[\p{L}\p{N}]/u;
  function noOrphan(el, n = 4) {
    if (!el || el.querySelector(":scope > .nw-tail") || el.textContent.trim().length <= n * 3) return;
    let count = 0, start = null;
    for (let c = el.lastChild; c && !start; c = c.previousSibling) {
      if (c.nodeType === 3) {
        for (let i = c.data.length - 1; i >= 0; i--) {
          if (c.data[i] === "\n") return;                 // 不跨段落
          if (WORD.test(c.data[i]) && ++count >= n) { start = [c, i]; break; }
        }
      } else if (c.nodeType === 1 && ++count >= n) start = [c, -1];
    }
    if (!start) return;
    const r = document.createRange();
    if (start[1] < 0) r.setStartBefore(start[0]); else r.setStart(start[0], start[1]);
    r.setEnd(el, el.childNodes.length);
    const span = document.createElement("span"); span.className = "nw nw-tail";
    span.appendChild(r.extractContents()); el.appendChild(span);
  }
  /** 纯文本版：返回转义后的 HTML，段尾 n 个字不断开 */
  function tailNW(text, n = 4) {
    const s = String(text ?? "");
    if (s.length <= n * 3) return esc(s);
    let count = 0;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === "\n") break;
      if (WORD.test(s[i]) && ++count >= n) return esc(s.slice(0, i)) + `<span class="nw">${esc(s.slice(i))}</span>`;
    }
    return esc(s);
  }

  window.XF = {
    uid, track, post, ctx, noOrphan, tailNW,
    renderNav, MENU, compact, opsTabs, allOpsTabs, domainTabs, insightURL, salesURL, routeSales, replaceSalesURL, salesSourceLabel,
    api, getMeta, toQuery, filtersFromURL, detailURL, fmt, esc, shiftPeriod, delta,
    salesError, get salesRevision() { return salesRevision; },
    readTheme, baseOption, catAxis, valAxis, Charts, colorMap, shades, mixColor, inkOn, nestedRing, periodControl, periodPresets,
    multiSelect, bindSort, downloadCSV, effectiveTheme, setTheme, MULTI_KEYS,
  };
})();
