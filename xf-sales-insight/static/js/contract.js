/* 合同详情页：全部 14 个字段 + 同客户其他合同 + 同项目其他合同。 */
(async function () {
  const { api, fmt, esc } = XF;
  const source = document.referrer ? new URL(document.referrer) : null;
  const parent = source?.origin === location.origin && ["/customer.html", "/detail.html"].includes(source.pathname)
    ? source : new URL(XF.salesURL("detail.html"), location.href);
  XF.renderNav(parent.pathname.slice(1));
  const back = document.getElementById("contract-back");
  back.href = parent.href;
  if (parent.pathname === "/customer.html") back.textContent = "← 返回客户洞察";
  const meta = await XF.getMeta();
  const L = Object.fromEntries(meta.fields.map(f => [f.key, f.label]));
  const no = new URLSearchParams(location.search).get("no") || "";
  const body = document.getElementById("body");
  document.getElementById("jump").addEventListener("submit", e => {
    e.preventDefault();
    const v = new FormData(e.target).get("no").trim();
    if (v) location.href = XF.salesURL(`contract.html?no=${encodeURIComponent(v)}`);
  });
  if (!no) { body.innerHTML = `<div class="card empty">请在右上角输入合同号</div>`; return; }

  const d = await api("contract", { no });
  if (!d.record) { body.innerHTML = `<div class="card empty">未找到合同 <b>${esc(no)}</b></div>`; return; }
  const r = d.record;
  document.getElementById("title").textContent = `合同 ${r.contract_no}`;
  document.title = `${r.contract_no} · 合同详情`;

  const link = (k, v) => {
    if (k === "customer_name" || k === "customer_code") return `<a href="${esc(XF.salesURL(`customer.html?code=${encodeURIComponent(r.customer_code)}`))}">${esc(v)}</a>`;
    if (k === "project_name") return `<a href="${XF.detailURL({ project_name: v })}">${esc(v)}</a>`;
    if (k === "period") return fmt.period(v);
    if (k === "amount_cny") return `${fmt.yuan(v)} 元`;
    if (["rep_office", "bu_lv1", "bu_lv2", "product_seg", "product_name", "sub_industry", "sub_industry_detail", "report_item_l2"].includes(k))
      return `<a href="${XF.detailURL({ [k]: [v] })}">${esc(v)}</a>`;
    return esc(v);
  };
  const ORDER = ["contract_no", "period", "rep_office", "bu_lv1", "bu_lv2", "sub_industry", "sub_industry_detail",
    "customer_code", "customer_name", "project_name", "product_seg", "product_name", "report_item_l2", "amount_cny"];
  const table = (rows, empty) => rows.length ? `<div class="table-wrap" style="max-height:360px"><table class="data">
      <thead><tr><th>会计期</th><th>合同号</th><th>销售项目名称</th><th>产品名称</th><th>报表项</th><th class="r">报告金额</th></tr></thead>
      <tbody>${rows.map(x => `<tr><td class="num">${fmt.period(x.period)}</td>
        <td class="num"><a href="${esc(XF.salesURL(`contract.html?no=${encodeURIComponent(x.contract_no)}`))}">${esc(x.contract_no)}</a></td>
        <td>${esc(x.project_name)}</td><td>${esc(x.product_name)}</td><td>${esc(x.report_item_l2)}</td>
        <td class="r">${fmt.yuan(x.amount_cny)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">${empty}</div>`;

  const ct = d.customer_totals;
  body.innerHTML = `
    <section class="card" style="margin-bottom:16px" data-module-id="contract_info">
      <div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:14px">
        <div>
          <div class="muted" style="font-size:13px">${esc(r.project_name)}</div>
          <div class="hero-amount num">${fmt.yuan(r.amount_cny)} <span style="font-size:16px" class="muted">元</span></div>
          <div class="muted" style="font-size:13px">≈ ${fmt.money(r.amount_cny)} · ${fmt.period(r.period)} · ${esc(r.report_item_l2)}</div>
        </div>
        <div style="text-align:right">
          <div class="muted" style="font-size:13px">占该客户累计金额</div>
          <div style="font-size:24px;font-weight:600" class="num">${fmt.pct(r.amount_cny / ct.amount)}</div>
          <div class="muted" style="font-size:12px">客户累计 ${fmt.money(ct.amount)} · ${fmt.int(ct.contracts)} 个合同</div>
        </div>
      </div>
      <div class="kv">${ORDER.map(k => `<div><div class="k">${L[k]}</div><div class="v">${link(k, r[k])}</div></div>`).join("")}</div>
    </section>
    <section class="grid">
      <div class="card span-6" data-module-id="contract_same_project">
        <div class="card-head"><h3>同项目其他合同</h3><span class="hint">${d.same_project.length} 条</span></div>
        ${table(d.same_project, "该项目下没有其他合同")}
      </div>
      <div class="card span-6" data-module-id="contract_same_customer">
        <div class="card-head"><h3>同客户其他合同</h3><span class="hint">最近 ${d.same_customer.length} 条</span></div>
        ${table(d.same_customer, "该客户没有其他合同")}
      </div>
    </section>`;
  document.dispatchEvent(new CustomEvent("xf:ready"));
})().catch(XF.salesError);
