/* 明细查询页：组合筛选 + 可排序分页表 + 导出。筛选条件与 URL 双向同步，首页下钻直接带参进入。 */
(async function () {
  const { api, fmt, esc } = XF;
  XF.renderNav("detail.html");
  const meta = await XF.getMeta();
  const L = Object.fromEntries(meta.fields.map(f => [f.key, f.label]));
  const H = meta.hierarchy; // {child: {parent, map}}

  // ---------- 筛选控件 ----------
  const init = XF.filtersFromURL();
  const panel = document.getElementById("filters");
  const ms = {};
  // 多选维度按业务层级排列，父级变化时收窄子级选项
  const ORDER = ["bu_lv1", "bu_lv2", "rep_office", "sub_industry", "sub_industry_detail", "product_seg", "product_name", "report_item_l2"];
  const anchor = panel.children[2]; // 放在“会计期”之后、“关键字”之前
  ORDER.forEach(dim => {
    const wrap = document.createElement("div");
    wrap.className = "f";
    wrap.innerHTML = `<span>${L[dim]}</span><div></div>`;
    panel.insertBefore(wrap, anchor);
    ms[dim] = XF.multiSelect(wrap.lastElementChild, {
      label: L[dim], options: meta.options[dim], value: init[dim] || [], bare: true,
      onChange: () => cascade(dim),
    });
  });
  function cascade(changed) {
    Object.entries(H).forEach(([child, { parent, map }]) => {
      if (parent !== changed) return;
      const ps = ms[parent].value;
      const opts = ps.length ? meta.options[child].filter(c => ps.some(p => (map[p] || []).includes(c))) : meta.options[child];
      ms[child].setOptions(opts);
    });
  }
  Object.values(H).forEach(h => cascade(h.parent));

  const pf = document.getElementById("p-from"), pt = document.getElementById("p-to");
  const popts = `<option value="">不限</option>` + meta.periods.map(p => `<option value="${p}">${fmt.period(p)}</option>`).join("");
  pf.innerHTML = popts; pt.innerHTML = popts;
  pf.value = init.period_from || ""; pt.value = init.period_to || "";
  const q = document.getElementById("q"), amin = document.getElementById("a-min"), amax = document.getElementById("a-max");
  q.value = init.q || "";
  amin.value = init.amount_min ? +init.amount_min / 1e4 : "";
  amax.value = init.amount_max ? +init.amount_max / 1e4 : "";
  // 首页下钻可能带上客户编码 / 项目名，作为隐藏条件保留
  const hidden = { contract_no: init.contract_no, customer_code: init.customer_code, project_name: init.project_name, customer_name: init.customer_name };

  function collect() {
    const f = {};
    ORDER.forEach(d => { if (ms[d].value.length) f[d] = ms[d].value; });
    if (pf.value) f.period_from = pf.value;
    if (pt.value) f.period_to = pt.value;
    if (q.value.trim()) f.q = q.value.trim();
    if (amin.value) f.amount_min = (Number(amin.value) * 1e4).toFixed(2);
    if (amax.value) f.amount_max = (Number(amax.value) * 1e4).toFixed(2);
    Object.entries(hidden).forEach(([k, v]) => { if (v && v.length) f[k] = v; });
    return f;
  }

  function renderChips(f) {
    const chips = [];
    ORDER.forEach(d => (f[d] || []).forEach(v => chips.push([d, v, `${L[d]}：${v}`])));
    if (f.period_from || f.period_to) chips.push(["period", "", `会计期：${fmt.period(f.period_from) || "不限"} ~ ${fmt.period(f.period_to) || "不限"}`]);
    if (f.q) chips.push(["q", "", `关键字：${f.q}`]);
    if (f.amount_min || f.amount_max) chips.push(["amount", "", `金额（元）：${f.amount_min ? fmt.yuan(+f.amount_min) : "不限"} ~ ${f.amount_max ? fmt.yuan(+f.amount_max) : "不限"}`]);
    if (f.contract_no) chips.push(["contract_no", "", "合同号：" + f.contract_no]);
    if (f.customer_code) chips.push(["customer_code", "", `客户编码：${f.customer_code}`]);
    if (f.project_name) chips.push(["project_name", "", `项目：${f.project_name}`]);
    (f.customer_name || []).forEach(v => chips.push(["customer_name", v, `客户：${v}`]));
    document.getElementById("chips").innerHTML = chips.map(([k, v, t]) =>
      `<span class="chip">${esc(t)}<button type="button" data-k="${k}" data-v="${esc(v)}" aria-label="移除">×</button></span>`).join("");
  }
  document.getElementById("chips").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    const { k, v } = b.dataset;
    if (ms[k]) { ms[k].value = ms[k].value.filter(x => x !== v); cascade(k); }
    else if (k === "period") { pf.value = ""; pt.value = ""; }
    else if (k === "q") q.value = "";
    else if (k === "amount") { amin.value = ""; amax.value = ""; }
    else if (k === "customer_name") hidden.customer_name = (hidden.customer_name || []).filter(x => x !== v);
    else hidden[k] = "";
    run(1);
  });

  // ---------- 表格 ----------
  const COLS = ["period", "contract_no", "rep_office", "bu_lv1", "bu_lv2", "product_seg", "product_name",
    "sub_industry", "sub_industry_detail", "customer_code", "customer_name", "project_name", "report_item_l2", "amount_cny"];
  const usp = new URLSearchParams(location.search);
  const sortState = { sort: usp.get("sort") || "period", dir: usp.get("dir") === "asc" ? "asc" : "desc" };
  let page = 1, size = 20, pages = 1, lastTotal = null;
  const tbl = document.getElementById("tbl");
  tbl.tHead.innerHTML = `<tr>${COLS.map(c => `<th data-sort="${c}" class="${c === "amount_cny" ? "r" : ""}">${L[c]}</th>`).join("")}</tr>`;
  const sorter = XF.bindSort(tbl.tHead, sortState, () => run(1));

  function cell(c, r) {
    const v = r[c];
    if (c === "amount_cny") return `<td class="r">${fmt.yuan(v)}</td>`;
    if (c === "period") return `<td class="num">${fmt.period(v)}</td>`;
    if (c === "contract_no") return `<td class="num"><a href="${esc(XF.salesURL(`contract.html?no=${encodeURIComponent(v)}`))}">${esc(v)}</a></td>`;
    if (c === "customer_name") return `<td><a href="${esc(XF.salesURL(`customer.html?code=${encodeURIComponent(r.customer_code)}`))}">${esc(v)}</a></td>`;
    return `<td>${esc(v)}</td>`;
  }

  const errorMessage=document.getElementById("filter-error");
  let request=0, exportURL="";
  async function downloadRecords() {
    if (!exportURL) throw new Error("请先查询要导出的合同明细");
    const url = exportURL;
    const res = await fetch(url);
    if (!res.ok) throw new Error((await res.json()).error || "导出失败");
    const file = await res.blob();
    if (url !== exportURL) throw new Error("查询范围已变化，请重新核对后导出");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = "sales.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  document.getElementById("summary").addEventListener("click", async e => {
    if (!e.target.closest("a[data-export]")) return;
    e.preventDefault();
    try { await downloadRecords(); }
    catch (error) {
      errorMessage.textContent = error.message;
      if (error.message.includes("数据已更新")) XF.salesError(error);
    }
  });
  function checkFilters() {
    for (const input of [pf,pt,amin,amax]) input.removeAttribute("aria-invalid");
    errorMessage.textContent="";
    let invalid;
    if (pf.value && pt.value && pf.value>pt.value) {
      invalid=pt;
      errorMessage.textContent="结束会计期早于开始会计期，请调整月份后查询。";
    } else if (amin.validity.badInput || amax.validity.badInput) {
      invalid=amin.validity.badInput ? amin : amax;
      errorMessage.textContent="请填写有效的金额。";
    } else if (amin.value && amax.value && Number(amin.value)>Number(amax.value)) {
      invalid=amax;
      errorMessage.textContent="金额上限低于下限，请调整金额范围后查询。";
    }
    if (invalid) {
      invalid.setAttribute("aria-invalid","true");
      invalid.setAttribute("aria-describedby","filter-error");
      invalid.focus();
      return false;
    }
    return true;
  }
  async function run(p) {
    const ticket=++request;
    exportURL = "";
    document.querySelector("#summary [data-export]")?.remove();
    if (!checkFilters()) {
      tbl.classList.remove("loading");
      return null;
    }
    page = p || page;
    const f = collect();
    renderChips(f);
    XF.replaceSalesURL("detail.html?" + XF.toQuery(Object.assign({}, f, sortState.sort !== "period" || sortState.dir !== "desc" ? sortState : {})));
    tbl.classList.add("loading");
    let res;
    try {
      res=await api("records", Object.assign({}, f, sortState, { page, size }));
    } catch (error) {
      if (request===ticket) errorMessage.textContent=error.message || "暂时无法查询，请稍后重试。";
      return null;
    } finally {
      if (request===ticket) tbl.classList.remove("loading");
    }
    if (ticket!==request) return null;
    const t = res.total;
    exportURL = "/api/export?" + XF.toQuery({...f, ...sortState, revision:res.revision});
    document.getElementById("summary").innerHTML = `
      <span>共 <b class="num">${fmt.int(t.contracts)}</b> 条合同</span>
      <span>报告金额合计 <b class="num">${fmt.money(t.amount)}</b> <span class="muted num">（${fmt.yuan(t.amount)} 元）</span></span>
      <span>客户 <b class="num">${fmt.int(t.customers)}</b> 家</span>
      <span>项目 <b class="num">${fmt.int(t.projects)}</b> 个</span>
      <span style="margin-left:auto"><a class="btn" data-export href="${esc(exportURL)}">导出 CSV</a></span>`;
    tbl.tBodies[0].innerHTML = res.rows.length
      ? res.rows.map(r => `<tr>${COLS.map(c => cell(c, r)).join("")}</tr>`).join("")
      : `<tr><td colspan="${COLS.length}" class="empty">没有符合条件的记录</td></tr>`;
    pages = Math.max(1, Math.ceil(t.contracts / size)); lastTotal = t;
    document.getElementById("pager").innerHTML = `
      <span>每页 <select class="select" id="size">${[20, 50, 100, 200].map(n => `<option ${n === size ? "selected" : ""}>${n}</option>`).join("")}</select></span>
      <button class="btn" data-p="1" ${page <= 1 ? "disabled" : ""}>«</button>
      <button class="btn" data-p="${page - 1}" ${page <= 1 ? "disabled" : ""}>上一页</button>
      <span class="num">第 ${page} / ${pages} 页</span>
      <button class="btn" data-p="${page + 1}" ${page >= pages ? "disabled" : ""}>下一页</button>
      <button class="btn" data-p="${pages}" ${page >= pages ? "disabled" : ""}>»</button>`;
    return t;
  }
  document.getElementById("pager").addEventListener("click", e => { const p = e.target.dataset.p; if (p) run(+p); });
  document.getElementById("pager").addEventListener("change", e => { if (e.target.id === "size") { size = +e.target.value; run(1); } });
  document.getElementById("search").addEventListener("click", () => run(1));
  q.addEventListener("keydown", e => { if (e.key === "Enter") run(1); });
  document.getElementById("reset").addEventListener("click", () => {
    ORDER.forEach(d => { ms[d].value = []; }); Object.values(H).forEach(h => cascade(h.parent));
    pf.value = pt.value = q.value = amin.value = amax.value = "";
    Object.keys(hidden).forEach(k => { hidden[k] = ""; });
    run(1);
  });

  // ---------- Agent 页面适配器 ----------
  const summary = t => t ? `共 ${fmt.int(t.contracts)} 条，金额合计 ${fmt.money(t.amount)}` : errorMessage.textContent || "请重新查询";
  XF.agent.register("detail.html", {
    getState: () => Object.assign(collect(), { sort: sortState.sort, dir: sortState.dir, page, pages }),
    async set_filters({ filters, mode }) {
      if (mode === "replace") {
        ORDER.forEach(d => { ms[d].value = []; });
        pf.value = pt.value = q.value = amin.value = amax.value = "";
        Object.keys(hidden).forEach(k => { hidden[k] = ""; });
      }
      for (const [k, v] of Object.entries(filters)) {
        if (ms[k]) ms[k].value = v;
        else if (k === "period_from") pf.value = v;
        else if (k === "period_to") pt.value = v;
        else if (k === "q") q.value = v;
        else if (k === "amount_min") amin.value = +v / 1e4;
        else if (k === "amount_max") amax.value = +v / 1e4;
        else hidden[k] = v;  // customer_code / project_name / customer_name
      }
      Object.values(H).forEach(h => cascade(h.parent));
      return summary(await run(1));
    },
    async sort_table({ sort, dir }) {
      sortState.sort = sort; sortState.dir = dir; sorter.paint();
      await run(1);
      return `已按${L[sort]}${dir === "desc" ? "降序" : "升序"}`;
    },
    async paginate({ to }) {
      const target = { next: page + 1, prev: page - 1, first: 1, last: pages }[to] ?? +to;
      if (target < 1 || target > pages) throw new Error(`页码超出范围（共 ${pages} 页）`);
      await run(target);
      return `第 ${page} / ${pages} 页`;
    },
    async export_data() {
      if (!checkFilters()) throw new Error(errorMessage.textContent);
      await downloadRecords();
      return `已开始下载（${lastTotal ? fmt.int(lastTotal.contracts) : "-"} 条）`;
    },
  });

  run(1).then(() => document.dispatchEvent(new CustomEvent("xf:ready")));
})().catch(XF.salesError);
