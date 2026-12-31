/* 站内 Agent 运行时：按顺序执行服务端校验过的页面动作。
 *
 *  - 每个页面通过 XF.agent.register(page, adapter) 注册“页面适配器”，声明本页能做什么
 *    （set_filters / set_view / sort_table / paginate / export_data）以及 getState()；
 *  - 动作的目标页面不是当前页时：把连续的、能用 URL 表达的步骤合并成一次跳转，
 *    剩余步骤存入 sessionStorage，到新页面渲染完成（xf:ready）后自动续跑；
 *  - 每一步都会派发 xf:agent-step 事件（running / done / failed / skipped），全部结束派发 xf:agent-done，
 *    其中带上 observations（执行结果），供模型多轮循环使用；
 *  - 改变页面状态前先把当前 URL 压入撤销栈（页面状态都同步在 URL 里，所以恢复 URL 即恢复状态）。
 */
(function () {
  "use strict";
  const RUN_KEY = "xf-agent-run", UNDO_KEY = "xf-agent-undo", SEL_KEY = "xf-agent-selected";
  const MAX_UNDO = 20, RUN_TTL = 30000, NAV_DELAY = 450;
  const PAGE_NAMES = { "index.html": "驾驶舱", "insights.html": "经营发现", "sources.html": "数据接入", "overview.html": "销售结果", "analysis.html": "多维分析", "detail.html": "明细查询", "customer.html": "客户洞察", "contract.html": "合同详情", "module.html": "专题详情",
    "sales.html": "销售分析", "hr-cockpit.html": "人力驾驶舱", "hr-plan.html": "战略到人", "hr-efficiency.html": "人均效益",
    "hr-people.html": "人员画像", "hr-data.html": "人效录入", "hr.html": "人才结构", "hr-review.html": "人才盘点", "hr-roster.html": "人员盘点表", "hr-module.html": "人力专题详情",
    "pt-cockpit.html": "伙伴经营面板", "pt-relation.html": "关系与动作", "pt-people.html": "关键人物", "pt-business.html": "投入与经营",
    "pt-watch.html": "动态与名单", "pt-map.html": "伙伴作战地图" };

  const ss = {
    get(k, d) { try { const v = JSON.parse(sessionStorage.getItem(k)); return v ?? d; } catch (e) { return d; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 隐私模式等 */ } },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) { /* 忽略 */ } },
  };
  const currentPage = () => location.pathname.split("/").pop() || "index.html";
  const pageOf = url => new URL(url, location.href).pathname.split("/").pop() || "index.html";
  const emit = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));

  // ---------- 页面适配器 & 就绪 ----------
  const adapters = {};
  let markReady;
  const ready = new Promise(r => { markReady = r; });
  document.addEventListener("xf:ready", () => markReady(), { once: true });
  setTimeout(() => markReady(), 4000);  // 没有 xf:ready 的页面兜底

  function register(page, adapter) { adapters[page] = adapter; }

  // 用户点击某个模块时记为“选中”，便于“这个图……”之类的指代
  document.addEventListener("click", e => {
    const m = e.target.closest && e.target.closest("[data-module-id]");
    if (m && !e.target.closest(".chat-panel")) ss.set(SEL_KEY, m.dataset.moduleId);
  }, true);

  function context() {
    const filters = XF.filtersFromURL();
    const ad = adapters[currentPage()];
    let pageState = {};
    try { pageState = (ad && ad.getState && ad.getState()) || {}; } catch (e) { /* 忽略 */ }
    return {
      page: currentPage(),
      revision: XF.salesRevision,
      filters,
      page_state: pageState,
      capabilities: ad ? Object.keys(ad).filter(k => k !== "getState") : [],
      visible_modules: [...document.querySelectorAll("[data-module-id]")].map(e => e.dataset.moduleId),
      selected_module: ss.get(SEL_KEY, null),
    };
  }

  // ---------- 定位高亮 ----------
  let live;
  function announce(text) {
    if (!live) { live = document.createElement("div"); live.className = "sr-only"; live.setAttribute("aria-live", "polite"); document.body.appendChild(live); }
    live.textContent = ""; setTimeout(() => { live.textContent = text; }, 50);
  }
  function focusModule(id) {
    const el = document.querySelector(`[data-module-id="${CSS.escape(id)}"]`);
    if (!el) return null;
    if (window.innerWidth < 760) emit("xf:agent-request-close");  // 手机上面板会遮挡页面
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
    document.querySelectorAll(".is-focused").forEach(x => x.classList.remove("is-focused"));
    el.classList.add("is-focused");
    setTimeout(() => el.classList.remove("is-focused"), 2600);
    ss.set(SEL_KEY, id);
    const title = el.querySelector("h3")?.textContent || id;
    announce(`已定位到 ${title}`);
    return title;
  }

  // ---------- URL 表达 ----------
  /** 能用 URL 参数表达的动作返回参数对象；不能的返回 null（到页面后再在页内执行） */
  // 人力资源页面之间跳转时沿用当前筛选（与页面上的“人才盘点 →”等链接行为一致），去掉页面专属参数
  const HR_PAGES = ["hr.html", "hr-review.html", "hr-roster.html", "hr-module.html"];
  const PAGE_ONLY = ["id", "box", "tier", "q", "theme", "seg"];
  function carriedHRFilters(target) {
    if (!HR_PAGES.includes(target) || !HR_PAGES.includes(currentPage())) return {};
    const out = {}, sp = new URLSearchParams(location.search);
    for (const k of new Set(sp.keys())) if (!PAGE_ONLY.includes(k)) out[k] = sp.getAll(k);
    return out;
  }

  function urlParams(a) {
    if (a.type === "set_filters") return a.filters;
    if (a.type === "navigate") return Object.assign(carriedHRFilters(a.page), a.params || {});
    if (a.type === "sort_table") return { sort: a.sort, dir: a.dir };
    if (a.type === "set_view" && a.page === "overview.html") return { seg: a.product_seg_mode };
    if (a.type === "set_view") {
      const v = {};
      ["dim", "ctype", "measure", "top"].forEach(k => { if (a[k] != null) v[k] = a[k]; });
      if (a.split != null) v.split = a.split || "-";  // “-” 表示不拆分
      return v;
    }
    return null;
  }
  const urlFor = (page, params) => { const qs = XF.toQuery(params || {}); return page + (qs ? "?" + qs : ""); };

  function pushUndo() {
    const st = ss.get(UNDO_KEY, []);
    if (st[st.length - 1] !== location.href) st.push(location.href);
    ss.set(UNDO_KEY, st.slice(-MAX_UNDO));
  }

  // ---------- 执行器 ----------
  function report(run, step, status, detail) {
    if (status !== "running") {
      run.obs.push({ label: step.action.label || step.action.type, status, detail: detail || "" });
      run.steps.shift();
    }
    emit("xf:agent-step", { runId: run.id, index: step.index, status, detail: detail || "" });
  }

  function navigate(run, url) {
    run.page = pageOf(url);
    run.ts = Date.now();
    ss.set(RUN_KEY, run);  // 剩余步骤（可能为空）带到新页面，由 resume() 续跑并收尾
    setTimeout(() => { location.href = XF.salesURL(url); }, NAV_DELAY);
  }

  function finish(run) {
    ss.del(RUN_KEY);
    emit("xf:agent-done", { runId: run.id, observations: run.obs, cont: run.cont, round: run.round });
  }

  async function execute(run) {
    while (run.steps.length) {
      const step = run.steps[0], a = step.action, here = currentPage();

      if (a.type === "set_theme") { XF.setTheme(a.theme); report(run, step, "done", "已切换"); continue; }

      if (a.type === "undo") {
        const st = ss.get(UNDO_KEY, []);
        const prev = st.pop();
        ss.set(UNDO_KEY, st);
        if (!prev) { report(run, step, "failed", "没有可撤销的操作"); continue; }
        report(run, step, "done", "已恢复到上一步");
        return navigate(run, prev);
      }

      const target = a.page || here;
      if (target !== here) {
        // 把连续指向同一新页面、且能用 URL 表达的步骤合并为一次跳转
        const params = {}, merged = [];
        for (const s of run.steps) {
          const p = s.action.page === target ? urlParams(s.action) : null;
          if (!p) break;
          Object.assign(params, p); merged.push(s);
        }
        pushUndo();
        merged.forEach(s => report(run, s, "done", `已随「${PAGE_NAMES[target] || target}」页面打开生效`));
        return navigate(run, urlFor(target, params));
      }

      if (a.type === "focus_module") {
        await ready;
        const title = focusModule(a.module_id);
        title ? report(run, step, "done", `已定位到 ${title}`) : report(run, step, "failed", "当前页面没有该模块");
        continue;
      }
      if (a.type === "navigate") {  // 同页面换参数（如换一个客户）也走跳转
        pushUndo();
        report(run, step, "done", "页面已打开");
        return navigate(run, urlFor(a.page, a.params));
      }

      const ad = adapters[here], fn = ad && ad[a.type];
      if (!fn) { report(run, step, "failed", "当前页面不支持该操作"); continue; }
      await ready;
      if (a.type !== "export_data") pushUndo();
      report(run, step, "running");
      try {
        report(run, step, "done", (await fn(a)) || "完成");
      } catch (e) {
        report(run, step, "failed", e.message || String(e));
      }
    }
    finish(run);
  }

  /** 执行一批动作：meta = {runId, round, cont} */
  function run(actions, meta) {
    const r = {
      id: meta.runId, round: meta.round || 0, cont: !!meta.cont, obs: [],
      steps: (actions || []).map((action, index) => ({ action, index })),
    };
    return execute(r);
  }

  /** 页面加载后续跑上一页留下的步骤 */
  function resume() {
    const r = ss.get(RUN_KEY, null);
    if (!r) return;
    ss.del(RUN_KEY);
    if (r.page !== currentPage() || Date.now() - r.ts > RUN_TTL) {  // 用户中途去了别的页面，或已过期
      r.steps.slice().forEach(s => report(r, s, "skipped", "页面已变化，已取消"));
      return finish(r);
    }
    ready.then(() => setTimeout(() => execute(r), 120));
  }

  window.XF = window.XF || {};
  window.XF.agent = { register, run, context, focusModule, canUndo: () => ss.get(UNDO_KEY, []).length > 0 };
  // 延后一拍：保证 chat.js 已挂好 xf:agent-step 监听，再续跑
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(resume, 0));
  else setTimeout(resume, 0);
})();
