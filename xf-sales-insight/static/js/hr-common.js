/* HR 子系统公共层：API、筛选状态 <-> URL、筛选条、口径文案。
 * 复用 common.js 的主题 / 图表注册 / 多选组件 / 格式化，只补 HR 自己的部分，挂在 window.HR 上。 */
(function () {
  "use strict";
  const { esc } = XF;

  let base = null, metaPromise = null;
  function conflict() {
    if (document.querySelector(".hr-stale")) return;
    const alert = document.createElement("div");
    alert.className = "hr-stale";
    alert.setAttribute("role", "alert");
    alert.innerHTML = '人员台账已更新，请刷新后再核对。 <button class="btn" type="button">刷新</button>';
    alert.querySelector("button").onclick = () => location.reload();
    document.body.append(alert);
  }
  async function api(path, params) {
    const result = await XF.api("hr/" + path, params);
    if (result.base) {
      if (base && result.base !== base) {
        conflict();
        throw new Error("人员数据已变更，请刷新后再核对");
      }
      base = result.base;
    }
    return result;
  }
  async function post(path, body) {
    if (!base) await getMeta();
    try {
      const result = await XF.post("hr/" + path, {base, ...body});
      if (result.base) base = result.base;
      return result;
    } catch (err) {
      if (err.message.includes("已变更")) conflict();
      throw err;
    }
  }
  const getMeta = () => metaPromise || (metaPromise = api("meta").then(meta => {
    const title = document.querySelector("body.hr-workspace .screen-head .title-block");
    if (title && !title.querySelector(".hr-source")) {
      const mark = document.createElement("a");
      mark.className = "hr-source";
      mark.href = "sources.html#hr";
      mark.title = meta.name + " · 查看数据来源";
      mark.textContent = (meta.source === "demo" ? "虚构人员" : "在岗快照") + " · " + meta.as_of;
      title.append(mark);
    }
    return meta;
  }));

  // 工具条上常驻的四个筛选；其余维度（年龄段、学历……）只通过图表下钻带入，以标签形式展示、可移除
  const BAR_DIMS = [["dept", "部门"], ["division", "分工"], ["position", "岗位"], ["emp_type", "人员类型"]];

  function filtersFromURL(meta, search) {
    const sp = new URLSearchParams(search ?? location.search);
    const f = {};
    meta.groupable.forEach(k => { const v = sp.getAll(k); if (v.length) f[k] = v; });
    return f;   // q（关键字）由人才盘点页自己管理，只在页内过滤
  }
  const label = (meta, k) => (meta.fields.find(x => x.key === k) || {}).label || k;

  /** 渲染常驻筛选条，返回 {get(), set(f)}；onChange(filters) 在任何筛选变化时触发 */
  function filterBar(container, meta, init, onChange) {
    let extra = {};   // 非常驻维度（下钻带入）
    let cur = {};
    container.innerHTML = BAR_DIMS.map(([k]) => `<div data-f="${k}"></div>`).join("") + `<div class="chips" data-extra></div>`;
    const ms = {};
    BAR_DIMS.forEach(([k, lab]) => {
      ms[k] = XF.multiSelect(container.querySelector(`[data-f="${k}"]`), {
        label: lab, options: meta.options[k] || [], value: init[k] || [],
        onChange: v => { cur[k] = v; onChange(get()); },
      });
    });
    const chipBox = container.querySelector("[data-extra]");
    function paintChips() {
      chipBox.innerHTML = Object.entries(extra).map(([k, vs]) =>
        `<span class="chip">${esc(label(meta, k))}：${esc(vs.join("、"))}<button type="button" data-k="${esc(k)}" aria-label="移除">×</button></span>`).join("");
    }
    chipBox.addEventListener("click", e => {
      const k = e.target.dataset.k; if (!k) return;
      delete extra[k]; paintChips(); onChange(get());
    });
    function set(f) {
      cur = {}; extra = {};
      Object.entries(f || {}).forEach(([k, v]) => {
        if (k === "q") return;
        if (BAR_DIMS.some(d => d[0] === k)) cur[k] = v; else extra[k] = v;
      });
      BAR_DIMS.forEach(([k]) => { ms[k].value = cur[k] || []; });
      paintChips();
    }
    function get() {
      const out = {};
      Object.entries(Object.assign({}, cur, extra)).forEach(([k, v]) => { if (v && v.length) out[k] = v; });
      return out;
    }
    set(init);
    return { get, set };
  }

  function scopeText(meta, f) {
    const parts = BAR_DIMS.map(([k]) => f[k]?.join("、")).filter(Boolean);
    Object.keys(f).filter(k => k !== "q" && !BAR_DIMS.some(d => d[0] === k))
      .forEach(k => parts.push(`${label(meta, k)}：${f[k].join("、")}`));
    return parts.join(" · ") || "全部部门与岗位";
  }

  // 在第一屏标明从分析页带来的范围。明细表中选中的行可能在多个屏幕之后。
  function showScope(name, result, row) {
    const el = document.getElementById("scope-text");
    el.replaceChildren();
    el.classList.toggle("hr-focus", !!result);
    el.setAttribute("aria-live", "polite");
    const content = document.createElement(row ? "button" : "span");
    if (row) {
      content.type = "button";
      content.title = "定位到选中行";
      content.addEventListener("click", () => {
        row.parentElement.closest(".table-wrap").scrollLeft = 0;
        row.tabIndex = -1;
        row.focus({preventScroll:true});
        row.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
      });
    }
    content.textContent = name;
    if (result) {
      const number = document.createElement("b");
      number.textContent = result;
      content.append(" · ", number);
    }
    if (row) {
      const arrow = document.createElement("i");
      arrow.textContent = "定位";
      content.append(arrow);
    }
    el.append(content);
  }

  const reviewURL = f => "hr-review.html?" + XF.toQuery(f);
  const ratio = (a, b) => (b ? a / b : null);
  const num1 = v => (v == null ? "-" : (+v).toFixed(1));

  window.HR = { api, post, getMeta, filtersFromURL, filterBar, scopeText, showScope, reviewURL, label, ratio, num1, BAR_DIMS };
})();
