/* 关键人物：维度 ③。伙伴侧每个人的职务、层级、见过几次、我方谁见过、画像完整度；右侧是快捷录入入口和最近录入（可撤销）。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-people.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const sp = new URLSearchParams(location.search);
  let level = sp.get("level") || "", q = sp.get("q") || "";
  const openPid = sp.get("pid"), autoInput = sp.get("input");
  let data = null;
  const seg = document.getElementById("level");
  const paint = () => seg.querySelectorAll("button").forEach(b => { b.classList.toggle("on", b.dataset.v === level); b.setAttribute("aria-checked", String(b.dataset.v === level)); });
  seg.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; level = b.dataset.v; paint(); render(); sync(); });
  paint();
  const qIn = document.getElementById("q");
  qIn.value = q;
  qIn.addEventListener("input", () => { q = qIn.value.trim(); render(); sync(); });
  function sync() {
    const p = {};
    if (level) p.level = level;
    if (q) p.q = q;
    history.replaceState(null, "", "pt-people.html" + (Object.keys(p).length ? "?" + XF.toQuery(p) : ""));
  }

  function render() {
    const rows = data.rows.filter(c => (!level || c.level === level) && (!q || [c.name, c.partner, c.title].some(x => (x || "").includes(q))));
    const th = `<thead><tr><th>姓名</th><th>伙伴</th><th>职务</th><th>层级</th><th class="r">见过</th><th>最近</th><th>我方见过的人</th><th>关注 / 备注</th><th class="r">完整度</th></tr></thead>`;
    const body = rows.slice(0, 400).map(c => `<tr><td><b${c.status === "已离任" ? ' style="text-decoration:line-through;color:var(--text-3)"' : ""}>${esc(c.name)}</b>${c.status === "已离任" ? ' <span class="tag2 warn">已离任</span>' : c.note === "新任" ? ' <span class="tag2 hi">新任</span>' : ""}${c.source === "快捷录入" ? ' <span class="tag2 hi">新录入</span>' : ""}</td>
      <td>${PT.pname(c.pid, c.partner)}</td><td>${esc(c.title || "—")}</td><td>${PT.lv(c.level)}</td><td class="r">${c.meets}</td>
      <td>${c.last ? `${PT.mdShort(c.last)}<span class="muted" style="font-size:11px"> · ${PT.ago(c.days)}</span>` : `<span class="muted">没见过</span>`}</td>
      <td>${c.ours.map(o => PT.who(o)).join("、") || `<span class="muted">—</span>`}</td>
      <td><span class="clip1" title="${esc(c.note || c.focus || "")}">${esc(c.note || c.focus || "—")}</span></td>
      <td class="r">${HRUI.bullet(c.complete * 100 || 0.1, 80, c.complete >= .8 ? "good" : c.complete >= .5 ? "watch" : "risk")}</td></tr>`).join("");
    document.getElementById("tbl").innerHTML = th + `<tbody>${body || `<tr><td colspan="9" class="muted">没有符合条件的人物</td></tr>`}</tbody>`;
    const n = l => data.rows.filter(c => c.level === l).length;
    document.getElementById("t-hint").textContent = `${rows.length} 人 · 高层 ${n("高层")} · 中层 ${n("中层")} · 接口人 ${n("接口人")} · 未标注 ${n("未标注")}`;
    document.getElementById("recent").innerHTML = data.recent_inputs.length ? `<div class="mini-list">${data.recent_inputs.map(x => `<div class="it">
        <span title="${esc(x.text)}">${x.partner ? `${PT.pname(x.pid, x.partner)} · ` : ""}${esc(x.text)}</span>
        <button type="button" class="btn ghost" data-revoke="${x.id}" style="height:26px;font-size:12px">撤销</button></div>`).join("")}</div>`
      : PT.empty("还没有快捷录入", "用右上角“快捷录入”记一次拜访，或补一位关键人物");
  }
  document.getElementById("howto").innerHTML = `<div class="cnote" style="display:grid;gap:8px">
      <p style="margin:0">像发微信一样写一句话：<b>谁、哪天、见了哪家伙伴的谁、聊了什么、对方关注什么</b>。系统会认出伙伴、日期、动作类型、我方人员（人力库）和对方人物（职务、层级），先给你确认。</p>
      <p style="margin:0">保存后：伙伴画像、组织型关系、关键动作立刻更新；我方人员的人力画像“客户经营”计入这次伙伴动作；作战地图导出时追加到对应的格子里。</p>
      <div class="qi-eg">${["10月28日 王辉涵拜访凯峰总经理林振华，沟通安平项目，对方关注返点和授权", "补充：澜华系统集成 销售总监 魏峰，负责政府行业"].map(x => `<button type="button" data-eg="${esc(x)}">${esc(x)}</button>`).join("")}</div>
      <button type="button" class="btn" id="open-quick" style="justify-self:start">打开快捷录入</button></div>`;
  document.getElementById("howto").addEventListener("click", e => {
    const eg = e.target.closest("[data-eg]");
    if (eg) PT.openInput({ text: eg.dataset.eg, onSaved: load });
    if (e.target.closest("#open-quick")) PT.openInput({ onSaved: load });
  });
  document.getElementById("recent").addEventListener("click", async e => {
    const b = e.target.closest("[data-revoke]"); if (!b) return;
    b.disabled = true;
    try { await PT.post("revoke", { id: +b.dataset.revoke }); PT.toast("已撤销"); await load(); } catch (err) { b.disabled = false; PT.toast(err.message || "撤销失败"); }
  });

  async function load() {
    try { data = await PT.api("people"); }
    catch (err) {
      document.getElementById("tbl").innerHTML = `<tbody><tr><td>${HRUI.errorBox("数据暂时取不到", "retry")}</td></tr></tbody>`;
      document.getElementById("retry")?.addEventListener("click", load);
      return;
    }
    document.getElementById("period").textContent = `数据截至 ${data.as_of}`;
    render();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  PT.bind(document.querySelector("main"), load);
  document.getElementById("quick").addEventListener("click", () => PT.openInput({ onSaved: load }));
  XF.agent.register("pt-people.html", { getState: () => ({ level, q }) });
  await load();
  if (openPid) PT.openPartner(openPid, { tab: "people", onChange: load });
  if (autoInput) PT.openInput({ onSaved: load });
})();
