/* 客户洞察页：客户排行（可搜索/排序）+ 客户画像（KPI、月度趋势、产品构成、报表项、项目、合同）。 */
(async function () {
  const { api, fmt, esc, Charts, baseOption, catAxis, valAxis, colorMap } = XF;
  XF.renderNav("customer.html");
  const meta = await XF.getMeta();

  const filters = XF.filtersFromURL();
  const scope = Object.fromEntries(["period_from", "period_to", "bu_lv1", "rep_office"]
    .filter(k => filters[k]).map(k => [k, filters[k]]));
  const scoped = Object.keys(scope).length > 0;
  const indSel = document.getElementById("cind"), search = document.getElementById("cq");
  indSel.innerHTML += meta.options.sub_industry.map(s => `<option>${esc(s)}</option>`).join("");
  const sortState = { sort: "amount", dir: "desc" };
  let current = new URLSearchParams(location.search).get("code");
  let page = 1, listRequest = 0, profileRequest = 0;
  const size = 50, pager = document.getElementById("customer-pages");
  if (scoped) {
    const label = [fmt.periodRange(scope.period_from, scope.period_to), ...(scope.bu_lv1 || []), ...(scope.rep_office || [])];
    document.querySelector(".page-head .sub").innerHTML = esc(label.join(" · ")) +
      ` · <a href="${esc(XF.salesURL("customer.html?" + XF.toQuery({code:current})))}">查看全部期间和组织</a>`;
  }

  async function renderList(next = 1) {
    const ticket = ++listRequest;
    const {rows, total} = await api("customers", {...scope, search:search.value.trim(), industry:indSel.value,
      ...sortState, page:next, size});
    if (ticket !== listRequest) return;
    page = next;
    current ||= rows[0]?.customer_code;
    document.getElementById("cust-count").textContent = `${total} 家`;
    document.querySelector("#clist tbody").innerHTML = rows.map(r => `
      <tr data-code="${esc(r.customer_code)}" class="${r.customer_code === current ? "sel" : ""}" style="cursor:pointer">
        <td class="muted num">${r.rank}</td>
        <td><div>${esc(r.customer_name)}</div><div class="muted" style="font-size:12px">${esc(r.customer_code)} · ${esc(r.sub_industry)}</div></td>
        <td class="r">${fmt.money(r.amount)}</td><td class="r">${fmt.int(r.cnt)}</td></tr>`).join("")
      || `<tr><td colspan="4" class="empty">无匹配客户</td></tr>`;
    pager.innerHTML = total > size ? `<button class="btn" data-next="-1" ${page === 1 ? "disabled" : ""}>上一页</button>
      <span class="num">${page} / ${Math.ceil(total / size)}</span>
      <button class="btn" data-next="1" ${page*size >= total ? "disabled" : ""}>下一页</button>` : "";
    document.getElementById("clist").parentElement.scrollTop = 0;
  }
  const resetList = () => renderList().catch(XF.salesError);
  XF.bindSort(document.querySelector("#clist thead"), sortState, resetList);
  search.addEventListener("input", resetList);
  indSel.addEventListener("change", resetList);
  pager.addEventListener("click", e => {
    if (e.target.dataset.next) renderList(page + Number(e.target.dataset.next)).catch(XF.salesError);
  });
  document.querySelector("#clist tbody").addEventListener("click", e => {
    const tr = e.target.closest("tr[data-code]"); if (!tr) return;
    current = tr.dataset.code;
    XF.replaceSalesURL("customer.html?" + XF.toQuery({...scope, code:current}));
    document.querySelectorAll("#clist tbody tr").forEach(row => row.classList.toggle("sel", row === tr));
    loadProfile().catch(XF.salesError);
  });

  // ---------- 画像 ----------
  const prof = document.getElementById("profile");
  prof.innerHTML = `
    <div class="card" style="margin-bottom:16px" id="p-head"></div>
    <div class="grid">
      <div class="card span-12" data-module-id="customer_trend"><div class="card-head"><h3>月度报告金额</h3><span class="hint">点击柱子查看当月合同</span></div><div class="chart short" id="p-trend"></div></div>
      <div class="card span-6" data-module-id="customer_product"><div class="card-head"><h3>产品段构成</h3></div><div class="chart short" id="p-seg"></div></div>
      <div class="card span-6" data-module-id="customer_item"><div class="card-head"><h3>报表项构成</h3></div><div class="chart short" id="p-item"></div></div>
      <div class="card span-12" data-module-id="customer_contracts">
        <div class="card-head"><h3>合同清单</h3><a class="hint" id="p-more" href="#">在明细查询中打开 →</a></div>
        <div class="table-wrap" style="max-height:420px"><table class="data" id="p-tbl"></table></div>
      </div>
    </div>`;

  const cTrend = Charts.mount(document.getElementById("p-trend"), (T, rows) => Object.assign(baseOption(T), {
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    tooltip: Object.assign(baseOption(T).tooltip, { trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(127,127,127,.08)" } },
      formatter: ps => { const r = rows[ps[0].dataIndex]; return `<b>${fmt.period(r.k)}</b><br>${fmt.money(r.amount)} · ${r.cnt} 个合同`; } }),
    xAxis: catAxis(T, { data: rows.map(r => r.k), axisLabel: { color: T.text2, formatter: p => `${p.slice(2, 4)}/${p.slice(4)}` } }),
    yAxis: valAxis(T),
    series: [{ type: "bar", data: rows.map(r => r.amount), barMaxWidth: 22, itemStyle: { color: T.palette[0], borderRadius: [4, 4, 0, 0] } }],
  }), p => { location.href = XF.detailURL({ ...scope, customer_code: current, period_from: p.name, period_to: p.name }); });

  const donut = (el, dim) => Charts.mount(el, (T, rows) => {
    const cm = colorMap(meta.options[dim], T);
    const total = rows.reduce((s, r) => s + r.amount, 0);
    return Object.assign(baseOption(T), {
      legend: Object.assign(baseOption(T).legend, { orient: "vertical", right: 8, top: "middle", formatter: n => { const r = rows.find(x => x.k === n); return `${n}  ${fmt.pct(r.amount / total)}`; } }),
      tooltip: Object.assign(baseOption(T).tooltip, { formatter: p => `${esc(p.name)}<br><b>${fmt.money(p.value)}</b>（${p.percent}%）` }),
      series: [{ type: "pie", radius: ["50%", "78%"], center: ["32%", "50%"], padAngle: 1.5, itemStyle: { borderRadius: 4 }, label: { show: false },
        data: rows.map(r => ({ name: r.k, value: r.amount, itemStyle: { color: cm[r.k] } })) }],
    });
  }, p => { location.href = XF.detailURL({ ...scope, customer_code: current, [dim]: [p.name] }); });
  const cSeg = donut(document.getElementById("p-seg"), "product_seg");
  const cItem = donut(document.getElementById("p-item"), "report_item_l2");

  async function loadProfile() {
    if (!current) { prof.innerHTML = `<div class="card empty">暂无客户</div>`; return; }
    const ticket = ++profileRequest;
    const d = await api("customer", { ...scope, code: current });
    if (ticket !== profileRequest) return;
    if (!d.info) { document.getElementById("p-head").innerHTML = `<div class="empty">未找到客户 ${esc(current)}</div>`; return; }
    const i = d.info, t = d.totals;
    document.getElementById("p-head").innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:flex-start">
        <div>
          <div style="font-size:20px;font-weight:600">${esc(i.customer_name)}</div>
          <div class="muted" style="margin-top:4px">${esc(i.customer_code)} · <span class="tag">${esc(i.sub_industry)}</span> <span class="tag">${esc(i.sub_industry_detail)}</span></div>
          <div class="muted" style="margin-top:6px;font-size:13px">经营单元LV2：${esc((i.bu_lv2s || "").replace(/,/g, "、"))}　代表处：${(() => { const o = (i.rep_offices || "").split(","); return esc(o.slice(0, 4).join("、")) + (o.length > 4 ? ` 等 ${o.length} 个` : ""); })()}</div>
        </div>
        <div style="text-align:right">
          <div class="muted" style="font-size:13px">累计报告金额</div>
          <div class="hero-amount num">${fmt.money(t.amount)}</div>
          <div class="muted" style="font-size:12px">${scoped ? "占筛选范围" : "占全部客户"} ${fmt.pct(d.share, 2)}</div>
        </div>
      </div>
      <div class="kv" style="margin-top:14px">
        <div><div class="k">合同数</div><div class="v num">${fmt.int(t.contracts)}</div></div>
        <div><div class="k">销售项目数</div><div class="v num">${fmt.int(t.projects)}</div></div>
        <div><div class="k">平均合同金额</div><div class="v num">${fmt.money(t.amount / t.contracts)}</div></div>
        <div><div class="k">合作期间</div><div class="v num">${fmt.periodRange(i.first_period, i.last_period)}</div></div>
      </div>`;
    cTrend.set(d.trend); cSeg.set(d.product_seg); cItem.set(d.report_item);
    document.getElementById("p-more").href = XF.detailURL({ ...scope, customer_code: current });
    document.getElementById("p-tbl").innerHTML = `
      <thead><tr><th>会计期</th><th>合同号</th><th>销售项目名称</th><th>产品段</th><th>产品名称</th><th>报表项</th><th>代表处</th><th class="r">报告金额</th></tr></thead>
      <tbody>${d.contracts.map(r => `<tr><td class="num">${fmt.period(r.period)}</td>
        <td class="num"><a href="${esc(XF.salesURL(`contract.html?no=${encodeURIComponent(r.contract_no)}`))}">${esc(r.contract_no)}</a></td>
        <td>${esc(r.project_name)}</td><td>${esc(r.product_seg)}</td><td>${esc(r.product_name)}</td>
        <td>${esc(r.report_item_l2)}</td><td>${esc(r.rep_office)}</td><td class="r">${fmt.yuan(r.amount_cny)}</td></tr>`).join("")}</tbody>`;
  }

  XF.agent.register("customer.html", { getState: () => ({ code: current }) });
  await renderList();
  await loadProfile();
  document.dispatchEvent(new CustomEvent("xf:ready"));
})().catch(XF.salesError);
