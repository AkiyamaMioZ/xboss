/* HR 子系统公共层：API、筛选状态 <-> URL、筛选条、口径文案。
 * 复用 common.js 的主题 / 图表注册 / 多选组件 / 格式化，只补 HR 自己的部分，挂在 window.HR 上。 */
(function () {
  "use strict";
  const { esc } = XF;

  const api = (path, params) => XF.api("hr/" + path, params);
  let metaPromise = null;
  const getMeta = () => metaPromise || (metaPromise = api("meta"));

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
    const parts = BAR_DIMS.map(([k, lab]) => (f[k] && f[k].length ? f[k].join("、") : `全部${lab}`));
    Object.keys(f).filter(k => k !== "q" && !BAR_DIMS.some(d => d[0] === k))
      .forEach(k => parts.push(`${label(meta, k)}：${f[k].join("、")}`));
    return `基准日 ${meta.snapshot || "-"} · ` + parts.join(" · ");
  }

  const reviewURL = f => "hr-review.html?" + XF.toQuery(f);
  const ratio = (a, b) => (b ? a / b : null);
  const num1 = v => (v == null ? "-" : (+v).toFixed(1));

  window.HR = { api, getMeta, filtersFromURL, filterBar, scopeText, reviewURL, label, ratio, num1, BAR_DIMS };
})();
