/* 动态与名单：维度 ⑥。
 *   名单与命中：政府采购 / 军队采购 / 公司 / 部门四类黑黄名单，和在途机会点、名单生效后的签约、拓展动作交叉检查；
 *   伙伴动态：伙伴经理录入、公开信息、经营数据联动（大单、订单骤降）；
 *   每日提醒：按伙伴经理生成，预览飞书卡片；配置了飞书机器人就能一键推送（scripts/send_partner_digest.py 可定时发）。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-watch.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const sp = new URLSearchParams(location.search);
  let tab = ["lists", "events", "digest"].includes(sp.get("tab")) ? sp.get("tab") : "lists", emp = sp.get("emp") || "";
  const openPid = sp.get("pid");
  if (emp && !sp.get("tab")) tab = "digest";
  let data = null, kind = "", scope = "";
  const main = document.getElementById("pt-body"), tabsEl = document.getElementById("tabs");
  tabsEl.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; tab = b.dataset.v; render(); sync(); });
  function sync() {
    const p = { tab };
    if (emp && tab === "digest") p.emp = emp;
    history.replaceState(null, "", "pt-watch.html?" + XF.toQuery(p));
  }

  function renderLists() {
    const lists = data.lists.filter(l => !scope || l.scope === scope);
    const hits = data.hits.filter(h => !scope || h.scope === scope);
    const scopes = data.scopes.map(s => `<button type="button" data-scope="${esc(s)}" class="${s === scope ? "on" : ""}" role="radio" aria-checked="${s === scope}">${esc(s)}</button>`).join("");
    main.innerHTML = `<article class="card grow" data-module-id="pt_lists"><div class="card-head"><h3>黑黄名单</h3>
        <span class="tools"><span class="seg" role="radiogroup" aria-label="名单范围"><button type="button" data-scope="" class="${!scope ? "on" : ""}" role="radio" aria-checked="${!scope}">全部</button>${scopes}</span></span></div>
        <div class="grow-body table-wrap"><table class="data dense"><thead><tr><th>范围</th><th>级别</th><th>伙伴</th><th>原因</th><th>生效</th><th>到期</th><th>owner</th><th>来源</th></tr></thead>
        <tbody>${lists.map(l => `<tr${l.active ? "" : ' style="opacity:.55"'}><td>${esc(l.scope)}</td><td>${PT.flag(l.level, "")}${l.active ? "" : ' <span class="muted">已失效</span>'}</td>
          <td>${l.pid ? PT.pname(l.pid, l.partner) : esc(l.partner)}<div class="muted" style="font-size:11px">${esc(l.pool || "")}${l.tier ? " · " + esc(PT.TIER_LABEL[l.tier]) : ""}</div></td>
          <td class="wrap">${XF.tailNW(l.reason)}</td><td>${esc(l.start || "—")}</td><td>${esc(l.end || "长期")}</td><td>${PT.who(l.owner)}</td><td class="muted"><span class="clip1" title="${esc(l.source)}">${esc(l.source)}</span></td></tr>`).join("")
          || `<tr><td colspan="8" class="muted">没有名单</td></tr>`}</tbody></table></div></article>
      <article class="card grow" data-module-id="pt_hits"><div class="card-head"><h3>交叉命中</h3><span class="hint">名单 × 在途机会点 / 生效后的签约 / 生效后的拓展</span></div>
        <div class="grow-body" style="display:grid;gap:6px;align-content:start">${hits.map(h => `<div class="hit ${h.severity === "高" ? "" : "mid"}">${PT.flag(h.level, h.scope)}
          <span class="t">${PT.pname(h.pid, h.partner)} · ${esc(h.kind)}</span><span class="d" style="white-space:normal">${XF.tailNW(h.text)}${h.owner ? ` · owner ${PT.who(h.owner)}` : ""}</span></div>`).join("")
          || PT.empty("没有命中", "生效名单上的伙伴没有在途机会点、新签约或拓展动作")}
          <p class="cnote">政府采购、军队采购名单来自公开的失信名单（接入后每天比对）；公司、部门名单由渠道合规部和部门维护。黑名单命中在途业务时，首页启动台会冒“留意”点子，飞书每日提醒排在最前。</p></div></article>`;
    main.querySelectorAll("[data-scope]").forEach(b => b.addEventListener("click", () => { scope = b.dataset.scope; renderLists(); }));
  }

  function renderEvents() {
    const kinds = [...new Set(data.events.map(e => e.kind))];
    const evs = data.events.filter(e => !kind || e.kind === kind);
    const byKind = {};
    data.events.forEach(e => { byKind[e.kind] = (byKind[e.kind] || 0) + 1; });
    main.innerHTML = `<article class="card grow" data-module-id="pt_events"><div class="card-head"><h3>伙伴动态</h3><span class="hint">${evs.length} 条 · 从近到远</span>
        <span class="tools"><select class="select" id="kind" style="height:28px;font-size:12px"><option value="">全部类型</option>${kinds.map(k => `<option${k === kind ? " selected" : ""}>${esc(k)}</option>`).join("")}</select></span></div>
        <div class="grow-body"><div class="evl" style="overflow:visible">${evs.map(e => `<div class="e"><span class="m ${e.polarity > 0 ? "p" : e.polarity < 0 ? "n" : "z"}">${e.polarity > 0 ? "▲" : e.polarity < 0 ? "▼" : "•"}</span>
          <span class="t" style="white-space:normal"><b>${PT.pname(e.pid, e.partner)}</b> · ${esc(e.kind)} · ${esc(e.title)}<span class="muted" style="margin-left:6px">${esc(e.detail || "")}</span></span>
          <span class="d">${esc(e.date || "")} · ${esc(e.source)}</span></div>`).join("") || PT.empty("没有动态")}</div></div></article>
      <article class="card grow" data-module-id="pt_event_kinds"><div class="card-head"><h3>动态从哪来</h3></div><div class="grow-body cnote" style="display:grid;gap:8px">
        <div class="mini-list">${Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<div class="it"><span>${esc(k)}</span><span class="num-r">${n}</span></div>`).join("")}</div>
        <div><b>经营数据联动</b>：近三个月单笔 400 万以上的签约、今年签约同比腰斩，按经营库自动算，经营数据更新后跟着变。</div>
        <div><b>伙伴经理录入</b>：拜访时听到的高层变动、审计、停滞等，用“快捷录入”或在作战地图里写进动作格子。</div>
        <div><b>公开信息</b>：融资、上市退市、中标入围、认证资质，接入舆情或企业信息服务后每天抓取。</div>
        <div><b>产业伙伴</b>：GPU / CPU / 大模型厂商的供货周期、渠道政策、新品，影响报价和交付。</div></div></article>`;
    main.querySelector("#kind").addEventListener("change", e => { kind = e.target.value; renderEvents(); });
  }

  let dg = null;
  async function renderDigest() {
    const opts = `<option value="">全部门（汇总）</option>` + data.recipients.map(r => `<option value="${esc(r.emp_id)}"${r.emp_id === emp ? " selected" : ""}>${esc(r.name)} · ${esc(r.team || "")}</option>`).join("");
    main.innerHTML = `<article class="card grow" data-module-id="pt_digest_items"><div class="card-head"><h3>今日提醒</h3>
        <span class="tools"><label class="muted" for="emp" style="font-size:12px">发给</label> <select class="select" id="emp" style="height:28px;font-size:12px">${opts}</select></span></div>
        <div class="grow-body" id="dg-items">${HRUI.skeleton(240)}</div></article>
      <article class="card grow" data-module-id="pt_digest_feishu"><div class="card-head"><h3>飞书卡片预览</h3><span class="hint">销售业务小助理 · 每天 8:30</span></div>
        <div class="grow-body" style="display:grid;gap:10px;align-content:start"><div class="fs-phone" id="fs">${HRUI.skeleton(260)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn primary" id="send">推送到飞书</button><button type="button" class="btn" id="copy">复制卡片 JSON</button></div>
          <div class="cnote" id="fs-note">没有配置飞书机器人时只预览，不会发送。配置方法：在 config.local.json 里填 feishu.webhook（群机器人地址，可选 secret 签名）和 public_url（卡片按钮打开的看板地址）；定时推送用 scripts/send_partner_digest.py，每个工作日 8:30 跑一次。</div></div></article>`;
    main.querySelector("#emp").addEventListener("change", e => { emp = e.target.value; sync(); paintDigest(); });
    main.querySelector("#copy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(JSON.stringify(dg.card, null, 2)); PT.toast("卡片 JSON 已复制"); } catch (err) { PT.toast("复制失败，请手动选择"); }
    });
    main.querySelector("#send").addEventListener("click", async e => {
      const b = e.currentTarget; b.disabled = true;
      try { await PT.post("feishu", { emp: emp || null }); PT.toast("已推送到飞书"); }
      catch (err) { PT.toast(err.message || "推送失败"); }
      b.disabled = false;
    });
    await paintDigest();
  }
  async function paintDigest() {
    const box = document.getElementById("dg-items"), fs = document.getElementById("fs");
    try { dg = await PT.api("digest", emp ? { emp } : {}); }
    catch (err) { box.innerHTML = HRUI.errorBox("提醒暂时生成不了", "dg-retry"); document.getElementById("dg-retry")?.addEventListener("click", paintDigest); return; }
    const grp = { 高: [], 中: [], 低: [] };
    dg.items.forEach(x => grp[x.level].push(x));
    const label = { 高: "需要立刻处理", 中: "这周内跟进", 低: "排进计划" };
    box.innerHTML = dg.items.length ? Object.entries(grp).filter(([, v]) => v.length).map(([lvv, v]) => `<h4 style="margin:6px 0">${label[lvv]} <span class="muted" style="font-weight:400">${v.length} 条</span></h4>
      <div style="display:grid;gap:4px">${v.map(x => `<div class="dgi"><span class="lv-dot ${esc(x.level)}"></span><span class="k">${esc(x.kind)}${x.partner ? `<em>${x.pid ? PT.pname(x.pid, x.partner) : esc(x.partner)}</em>` : ""}</span><span class="x">${XF.tailNW(x.text)}</span></div>`).join("")}</div>`).join("")
      : PT.empty("今天没有要提醒的事", "名下伙伴关系、动作、名单都正常");
    const c = dg.card.card;
    const els = c.elements.filter(e2 => e2.tag === "div").map(e2 => `<p>${esc(e2.text.content).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</p>`).join("");
    fs.innerHTML = `<div class="fs-meta">飞书 · 销售业务小助理</div><div class="fs-card"><div class="fh">${esc(c.header.title.content)}</div><div class="fb">${els}
      <span><span class="fbtn">打开伙伴看板</span></span><span class="fn">${esc((c.elements.find(e2 => e2.tag === "note") || { elements: [{ content: "" }] }).elements[0].content)}</span></div></div>`;
  }

  function render() {
    tabsEl.querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.v === tab)));
    if (!data) return;
    if (tab === "lists") renderLists(); else if (tab === "events") renderEvents(); else renderDigest();
  }
  async function load() {
    try { data = await PT.api("watch"); }
    catch (err) {
      main.innerHTML = `<div class="card" style="grid-column:1/-1">${HRUI.errorBox("数据暂时取不到", "retry")}</div>`;
      document.getElementById("retry")?.addEventListener("click", load);
      return;
    }
    document.getElementById("period").textContent = `数据截至 ${data.as_of}`;
    render();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  PT.bind(document.querySelector("main"), load);
  XF.agent.register("pt-watch.html", { getState: () => ({ tab, emp }) });
  sync();
  await load();
  if (openPid) PT.openPartner(openPid, { tab: "watch", onChange: load });
})();
