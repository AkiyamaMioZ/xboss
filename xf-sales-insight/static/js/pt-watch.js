/* 按台账截止日核对名单与业务。提醒、卡片均在本机生成和导出。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-watch.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const sp = new URLSearchParams(location.search);
  let tab = ["lists", "events", "digest"].includes(sp.get("tab")) ? sp.get("tab") : "lists", emp = sp.get("emp") || "";
  const openPid = sp.get("pid");
  if (emp && !sp.get("tab")) tab = "digest";
  let data = null, kind = sp.get("kind") || "", scope = sp.get("scope") || "", hit = sp.get("hit") || "";
  const main = document.getElementById("pt-body"), tabsEl = document.getElementById("tabs");
  tabsEl.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; tab = b.dataset.v; hit = ""; render(); sync(); });
  function sync() {
    const p = { tab };
    if (emp && tab === "digest") p.emp = emp;
    if (tab === "lists" && hit) p.hit = hit;
    if (tab === "lists" && scope) p.scope = scope;
    if (tab === "events" && kind) p.kind = kind;
    XF.ops.replaceDetail("pt-watch.html?" + XF.toQuery(p));
  }

  function renderLists() {
    const hits = data.hits.filter(h => (!scope || h.scope === scope) && (!hit || h.kind === hit));
    const lists = data.lists.filter(l => (!scope || l.scope === scope) && (!hit ||
      l.active && hits.some(h => l.pid === h.pid && l.scope === h.scope && h.level === l.level && h.start === l.start)));
    const scopes = data.scopes.map(s => `<button type="button" data-scope="${esc(s)}" class="${s === scope ? "on" : ""}" role="radio" aria-checked="${s === scope}">${esc(s)}</button>`).join("");
    main.innerHTML = `<article class="card grow" data-module-id="pt_lists"><div class="card-head"><h3>黑黄名单${data.lists.length ? " · " + lists.length : ""}</h3>
        <span class="tools"><span class="seg" role="radiogroup" aria-label="名单范围"><button type="button" data-scope="" class="${!scope ? "on" : ""}" role="radio" aria-checked="${!scope}">全部</button>${scopes}</span></span></div>
        <div class="grow-body table-wrap"><table class="data dense"><thead><tr><th>伙伴</th><th>范围</th><th>原因与来源</th><th>有效期</th><th>负责人</th></tr></thead>
        <tbody>${lists.map(l => `<tr class="click" data-pid="${esc(l.pid)}" data-tab="watch">
          <td>${PT.pname(l.pid,l.partner)}<div class="pt-secondary">${esc(l.pool || "")}${l.tier ? " · " + esc(PT.TIER_LABEL[l.tier] || l.tier) : ""}</div></td>
          <td>${esc(l.scope)}<div class="pt-secondary">${PT.flag(l.level,"")}${l.active ? "" : l.start > data.as_of ? " 未生效" : " 已失效"}</div></td>
          <td>${XF.tailNW(l.reason)}<div class="pt-secondary">${esc(l.source)}</div></td>
          <td>${esc(l.start || "—")}<div class="pt-secondary">${l.end ? "至 " + esc(l.end) : "长期"}</div></td>
          <td>${PT.who(l.owner)}</td></tr>`).join("")
          || `<tr><td colspan="5" class="muted">没有名单</td></tr>`}</tbody></table></div></article>
      <article class="card grow" data-module-id="pt_hits"><div class="card-head"><h3>交叉命中${data.lists.length ? " · " + hits.length : ""}</h3><span class="hint">生效名单与在途项目、合同入账、拓展记录核对</span></div>
        <div class="grow-body" style="display:grid;gap:6px;align-content:start">${hits.map(h => `<div class="hit ${h.severity === "高" ? "" : "mid"}">${PT.flag(h.level, h.scope)}
          <span class="t" data-tab="watch">${PT.pname(h.pid, h.partner)} · ${esc(h.kind)}</span><span class="d" style="white-space:normal">${XF.tailNW(h.text)}${h.owner ? ` · 负责人 ${PT.who(h.owner)}` : ""}</span></div>`).join("")
          || PT.empty("没有匹配的记录", data.lists.length ? "检查当前名单范围与生效日期。" : "请在伙伴台账中补充风险名单后再核对。")}
          <p class="cnote">仅核对导入的名单。${data.linked ? "合同按会计月入账，请另核对签约日。" : "未关联销售合同，本次不含合同核对。"}</p></div></article>`;
    PT.table(main.querySelector("table"),"risk",lists,[[31,l=>l.partner,true],[15,l=>l.scope,true],[26,l=>l.reason,true],[17,l=>l.start],[11,l=>l.owner?.name,true]]);
    main.querySelectorAll("[data-scope]").forEach(b => b.addEventListener("click", () => { scope = b.dataset.scope; sync(); renderLists(); }));
  }

  function renderEvents() {
    const kinds = [...new Set(data.events.map(e => e.kind))];
    const evs = data.events.filter(e => !kind || e.kind === kind);
    const byKind = Object.create(null);
    data.events.forEach(e => { byKind[e.kind] = (byKind[e.kind] || 0) + 1; });
    main.innerHTML = `<article class="card grow" data-module-id="pt_events"><div class="card-head"><h3>伙伴动态</h3><span class="hint">${evs.length} 条 · 从近到远</span>
        <span class="tools"><select class="select" id="kind" aria-label="动态类型" style="height:28px;font-size:12px"><option value="">全部类型</option>${kinds.map(k => `<option${k === kind ? " selected" : ""}>${esc(k)}</option>`).join("")}</select></span></div>
        <div class="grow-body"><div class="evl" style="overflow:visible">${evs.map(e => `<div class="e"><span class="m ${e.polarity > 0 ? "p" : e.polarity < 0 ? "n" : "z"}">${e.polarity > 0 ? "▲" : e.polarity < 0 ? "▼" : "•"}</span>
          <span class="t" style="white-space:normal"><b>${PT.pname(e.pid, e.partner)}</b> · ${esc(e.kind)} · ${esc(e.title)}<span class="muted" style="margin-left:6px">${esc(e.detail || "")}</span></span>
          <span class="d">${esc(e.date || "")} · ${esc(e.source)}</span></div>`).join("") || PT.empty("没有动态")}</div></div></article>
      <article class="card grow" data-module-id="pt_event_kinds"><div class="card-head"><h3>动态从哪来</h3></div><div class="grow-body cnote" style="display:grid;gap:8px">
        <div class="mini-list">${Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<div class="it"><span>${esc(k)}</span><span class="num-r">${n}</span></div>`).join("")}</div>
        <div>数据来自导入的伙伴动态。${data.linked ? "销售明细另列近三个月报告金额达到 400 万元的合同。" : "关联对应销售合同后，可同步查看大额合同入账。"}</div></div></article>`;
    main.querySelector("#kind").addEventListener("change", e => { kind = e.target.value; sync(); renderEvents(); });
  }

  let dg = null, digestSerial = 0;
  async function renderDigest() {
    const opts = `<option value="">全部门（汇总）</option>` + data.recipients.map(r => `<option value="${esc(r.emp_id)}"${r.emp_id === emp ? " selected" : ""}>${esc(r.name)} · ${esc(r.team || "")}</option>`).join("");
    main.innerHTML = `<article class="card grow" data-module-id="pt_digest_items"><div class="card-head"><h3>跟进提醒</h3>
        <span class="tools"><label class="muted" for="emp" style="font-size:12px">负责人</label> <select class="select" id="emp" style="height:28px;font-size:12px">${opts}</select></span></div>
        <div class="grow-body" id="dg-items">${HRUI.skeleton(240)}</div></article>
      <article class="card grow" data-module-id="pt_digest_feishu"><div class="card-head"><h3>飞书卡片预览</h3><span class="hint">本地预览</span></div>
        <div class="grow-body" style="display:grid;gap:10px;align-content:start"><div class="fs-phone" id="fs">${HRUI.skeleton(260)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn primary" id="download" disabled>下载卡片 JSON</button><button type="button" class="btn" id="copy" disabled>复制卡片</button></div>
          <div class="cnote">按优先级取前五条，仅供核对和导出，不自动发送。</div></div></article>`;
    main.querySelector("#emp").addEventListener("change", e => { emp = e.target.value; sync(); paintDigest(); });
    main.querySelector("#copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(JSON.stringify(dg.card, null, 2)); PT.toast("卡片 JSON 已复制"); }
      catch (err) { PT.toast("浏览器未允许复制，可直接下载卡片。"); }
    });
    main.querySelector("#download").addEventListener("click", () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(dg.card, null, 2)], { type:"application/json" }));
      a.download = "伙伴提醒-" + dg.as_of + ".json"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    });
    await paintDigest();
  }
  async function paintDigest() {
    const box = document.getElementById("dg-items"), fs = document.getElementById("fs");
    const serial = ++digestSerial;
    box.innerHTML = HRUI.skeleton(200); fs.innerHTML = HRUI.skeleton(180);
    main.querySelectorAll("#copy, #download").forEach(b => { b.disabled = true; });
    try {
      const result = await PT.api("digest", emp ? { emp } : {});
      if (serial !== digestSerial || !box.isConnected) return;
      dg = result;
      main.querySelectorAll("#copy, #download").forEach(b => { b.disabled = false; });
    } catch (err) {
      if (serial !== digestSerial || !box.isConnected) return;
      box.innerHTML = HRUI.errorBox("提醒暂时生成不了", "dg-retry"); fs.innerHTML = "";
      document.getElementById("dg-retry")?.addEventListener("click", paintDigest); return;
    }
    const grp = { 高: [], 中: [], 低: [] };
    dg.items.forEach(x => grp[x.level].push(x));
    const label = { 高: "需要立刻处理", 中: "这周内跟进", 低: "排进计划" };
    box.innerHTML = dg.items.length ? Object.entries(grp).filter(([, v]) => v.length).map(([lvv, v]) => `<h4 style="margin:6px 0">${label[lvv]} <span class="muted" style="font-weight:400">${v.length} 条</span></h4>
      <div style="display:grid;gap:4px">${v.map(x => `<div class="dgi"><span class="lv-dot ${esc(x.level)}"></span><span class="k">${esc(x.kind)}${x.partner ? `<em>${x.pid ? PT.pname(x.pid, x.partner) : esc(x.partner)}</em>` : ""}</span><span class="x">${XF.tailNW(x.text)}</span></div>`).join("")}</div>`).join("")
      : PT.empty("当前台账没有对应提醒");
    const c = dg.card.card;
    const els = c.elements.filter(e2 => e2.tag === "div").map(e2 => `<p>${esc(e2.text.content).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</p>`).join("");
    fs.innerHTML = `<div class="fs-meta">飞书 · 伙伴经营</div><div class="fs-card"><div class="fh">${esc(c.header.title.content)}</div><div class="fb">${els}
      <span class="fn">${esc((c.elements.find(e2 => e2.tag === "note") || { elements: [{ content: "" }] }).elements[0].content)}</span></div></div>`;
  }

  function render() {
    tabsEl.querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.v === tab)));
    if (!data) return;
    PT.filterNote(hit && tab === "lists" ? "命中类型 · " + hit : "", "pt-watch.html?tab=lists");
    if (tab === "lists") renderLists(); else if (tab === "events") renderEvents(); else renderDigest();
  }
  async function load() {
    try { data = await PT.api("watch"); }
    catch (err) {
      main.innerHTML = `<div class="card" style="grid-column:1/-1">${HRUI.errorBox("数据暂时取不到", "retry")}</div>`;
      document.getElementById("retry")?.addEventListener("click", load);
      return;
    }
    if (!data.recipients.some(r => r.emp_id === emp)) emp = "";
    if (!data.scopes.includes(scope)) scope = "";
    if (!data.events.some(e => e.kind === kind)) kind = "";
    sync();
    document.getElementById("period").textContent = !data.lists.length ? "未提供风险名单" : `${data.lists.filter(l => l.active).length} 条生效名单 · ${data.hits.length} 项待核实`;
    render();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  PT.bind(document.querySelector("main"), load);
  XF.agent.register("pt-watch.html", { getState: () => ({ tab, emp }) });
  sync();
  await load();
  if (openPid) PT.openPartner(openPid, { tab: "watch", onChange: load });
})();
