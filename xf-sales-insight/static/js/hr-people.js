/* 人员画像：左侧名单（搜索、筛选、排序，按需渲染，千人万人都不卡），右侧一个人的全貌（六维图 + 分项 + 目标与关键动作 + 履历 + 趋势）。
 * URL 参数：emp（打开谁）、q、tag、line，以及 dept / position / role / bg 等可分组维度。 */
(async function () {
  const { esc } = XF;
  const U = HRUI;
  const metaP = HR.getMeta();
  XF.renderNav("hr-people.html", { app: "hr", meta: metaP });
  const sp = new URLSearchParams(location.search);
  const st = { dept: sp.getAll("dept"), position: sp.getAll("position"), role: sp.getAll("role"), bg: sp.getAll("bg"),
    line: sp.getAll("line"), tag: sp.getAll("tag"), q: sp.get("q") || "", emp: sp.get("emp"), sort: "composite" };
  let dir = null, view = [], start = 0, shown = 0, selDim = null, tab = sp.get("tab");
  const PAGE = 120;

  const qInput = document.getElementById("q"); qInput.value = st.q;
  const sortSel = document.getElementById("sort");
  sortSel.innerHTML += U.AXES.map(k => `<option value="${k}">${U.AXIS_LABEL[k]}</option>`).join("") + `<option value="attain">目标达成</option>`;
  const ms = {};
  async function boot() {
    try { dir = await HR.api("directory", {}); }
    catch (err) { document.getElementById("items").innerHTML = U.errorBox("名单暂时取不到", "retry"); document.getElementById("retry")?.addEventListener("click", boot); return; }
    [["dept", "部门"], ["position", "岗位"], ["role", "角色"]].forEach(([k, l]) => {
      ms[k] = XF.multiSelect(document.getElementById("f-" + k), { label: l, options: dir.options[k] || [], value: st[k], onChange: v => { st[k] = v; apply(); } });
    });
    document.getElementById("tags").innerHTML = dir.tags.map(t => `<button type="button" class="btn${st.tag.includes(t) ? " primary" : ""}" data-tag="${esc(t)}" aria-pressed="${st.tag.includes(t)}" style="height:28px;font-size:12px">${esc(t)}</button>`).join("");
    document.getElementById("period").textContent = `${dir.period} · 正式员工 ${dir.total} 人`;
    apply(true); document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  document.getElementById("tags").addEventListener("click", e => {
    const b = e.target.closest("[data-tag]"); if (!b) return;
    const t = b.dataset.tag; st.tag = st.tag.includes(t) ? st.tag.filter(x => x !== t) : [...st.tag, t];
    b.classList.toggle("primary", st.tag.includes(t)); b.setAttribute("aria-pressed", String(st.tag.includes(t)));
    apply();
  });
  let qt; qInput.addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => { st.q = qInput.value.trim(); apply(); }, 160); });
  sortSel.addEventListener("change", () => { st.sort = sortSel.value; apply(); });

  // ---------- 名单 ----------
  const items = document.getElementById("items");
  function match(r) {
    if (st.bg.length && !st.bg.includes(r.bg)) return false;
    if (st.dept.length && !st.dept.includes(r.dept)) return false;
    if (st.position.length && !st.position.includes(r.position)) return false;
    if (st.role.length && !st.role.includes(r.role)) return false;
    if (st.line.length && !st.line.includes(r.line)) return false;
    if (st.tag.length && !st.tag.every(t => r.tags.includes(t))) return false;
    if (st.q && ![r.name, r.emp_id, r.team, r.position, r.dept].some(v => (v || "").includes(st.q))) return false;
    return true;
  }
  function sortKey(r) {
    if (st.sort === "composite") return r.composite ?? -1;
    if (st.sort === "attain") return r.attain ?? -1;
    return r.dims[st.sort] ?? -1;
  }
  function apply(first) {
    view = dir.rows.filter(match).sort((a, b) => sortKey(b) - sortKey(a));
    document.getElementById("count").textContent = `${view.length} 人`;
    document.getElementById("line-chip").innerHTML = ["bg", "line"].filter(k => st[k].length)
      .map(k => `<button type="button" class="tag2" data-clear="${k}">${esc(st[k].join("、"))} ×</button>`).join("");
    // 主动定位到名单中部时，从当前人员附近开始渲染，向上或向下滚动时再补入相邻页。
    const index = st.emp ? view.findIndex(r => r.emp_id === st.emp) : -1;
    start = shown = Math.max(0, index - Math.floor(PAGE / 2));
    items.innerHTML = ""; more();
    items.querySelector(".on")?.scrollIntoView({ block: "nearest" });
    syncURL();
    if (first && st.emp && index < 0) paneEmpty("当前台账或筛选中没有这位正式员工");
    else if (first && st.emp) open(st.emp);
    else if (index < 0) { if (view[0]) open(view[0].emp_id); else paneEmpty(); }
    else markSel();
  }
  document.getElementById("line-chip").addEventListener("click", e => {
    const key = e.target.closest("[data-clear]")?.dataset.clear;
    if (key) { st[key] = []; apply(); }
  });
  function itemHtml(r) {
    const v = st.sort === "composite" ? r.composite : st.sort === "attain" ? (r.attain != null ? Math.round(r.attain * 100) : null) : r.dims[st.sort];
    const lab = st.sort === "composite" ? "综合" : st.sort === "attain" ? "达成%" : U.AXIS_LABEL[st.sort].slice(0, 2);
    const tags = r.tags.filter(t => t !== "新人").map(t => `<em class="${t === "风险" ? "risk" : ""}">${esc(t)}</em>`).join("");
    return `<button type="button" class="pl-item${r.emp_id === st.emp ? " on" : ""}" role="option" aria-selected="${r.emp_id === st.emp}" data-id="${esc(r.emp_id)}">
      <span class="ava">${U.radar(r.dims, { size: 40, mini: true })}<span style="position:relative">${esc(r.name.slice(-1))}</span></span>
      <span style="min-width:0"><span class="nm">${esc(r.name)}${r.role === "干部" ? `<em>${esc(r.cadre_title || "干部")}</em>` : ""}${tags}</span>
        <span class="ds" title="${esc(r.position)} · ${esc(r.team || r.dept)}">${esc(r.position)} · ${esc(r.team || r.dept)}</span></span>
      <span class="sc">${v ?? "—"}<small>${esc(lab)}</small></span></button>`;
  }
  function more() {
    const next = view.slice(shown, shown + PAGE);
    items.insertAdjacentHTML("beforeend", next.map(itemHtml).join(""));
    shown += next.length;
  }
  function previous() {
    const earlier = Math.max(0, start - PAGE);
    const height = items.scrollHeight, top = items.scrollTop;
    items.insertAdjacentHTML("afterbegin", view.slice(earlier, start).map(itemHtml).join(""));
    start = earlier;
    items.scrollTop = top + items.scrollHeight - height;
  }
  function prepareRow(index) {
    if (index < start) previous();
    else if (index >= shown) more();
  }
  items.addEventListener("scroll", () => {
    if (items.scrollTop < 160 && start) previous();
    else if (items.scrollTop + items.clientHeight > items.scrollHeight - 200 && shown < view.length) more();
  });
  items.addEventListener("click", e => { const b = e.target.closest(".pl-item"); if (b) open(b.dataset.id); });
  items.addEventListener("keydown", e => {
    if (!view.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    const i = view.findIndex(r => r.emp_id === st.emp), j = Math.max(0, Math.min(view.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
    prepareRow(j);
    open(view[j].emp_id); items.querySelector(`[data-id="${CSS.escape(view[j].emp_id)}"]`)?.focus();
  });
  function markSel() {
    items.querySelectorAll(".pl-item").forEach(b => { const on = b.dataset.id === st.emp; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
  }

  // ---------- 全貌 ----------
  const pane = document.getElementById("pane");
  const paneEmpty = (message = dir.total ? "没有符合条件的人" : "本批没有正式员工，合作人员仅计入人员结构和岗位分析") => { seq++; st.emp = ""; syncURL(); U.disposeCharts(pane); pane.innerHTML = `<div class="empty-pane">${esc(message)}<br><button type="button" class="btn" id="clear" style="margin-top:10px">清除筛选</button></div>`;
    document.getElementById("clear")?.addEventListener("click", () => { Object.assign(st, { dept: [], position: [], role: [], bg: [], line: [], tag: [], q: "" }); qInput.value = "";
      Object.values(ms).forEach(m => { m.value = []; }); document.querySelectorAll("#tags .btn").forEach(b => { b.classList.remove("primary"); b.setAttribute("aria-pressed", "false"); }); apply(); }); };
  let seq = 0;
  async function open(emp) {
    st.emp = emp; markSel(); syncURL();
    const my = ++seq;
    U.disposeCharts(pane);
    pane.innerHTML = `${U.skeleton(56)}<div style="height:12px"></div>${U.skeleton(300)}`;
    try {
      const p = await HR.api("portrait", { emp });
      if (my !== seq) return;
      const i = view.findIndex(r => r.emp_id === emp);
      U.renderProfile(pane, p, { selected: selDim, tab,
        actions: `<span class="muted" style="font-size:12px">${i >= 0 ? `${i + 1} / ${view.length}` : ""}</span>
          <button type="button" class="btn" data-a="prev" aria-label="上一位（↑）" ${i <= 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="btn" data-a="next" aria-label="下一位（↓）" ${i < 0 || i >= view.length - 1 ? "disabled" : ""}>↓</button>
          <a class="btn" href="hr-roster.html?q=${encodeURIComponent(p.emp_id)}">盘点表</a>`,
        onSelect: k => { selDim = k; }, onTab: t => { tab = t; syncURL(); },
        onEdit: async () => { dir = await HR.api("directory", {}); apply(); open(emp); } });
    } catch (err) {
      if (my !== seq) return;
      pane.innerHTML = U.errorBox("画像暂时取不到", "retry2"); document.getElementById("retry2")?.addEventListener("click", () => open(emp));
    }
  }
  pane.addEventListener("click", e => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "prev" || a === "next") {
      const i = view.findIndex(r => r.emp_id === st.emp), j = i + (a === "next" ? 1 : -1);
      if (j >= 0 && j < view.length) { prepareRow(j); open(view[j].emp_id); items.querySelector(`[data-id="${CSS.escape(view[j].emp_id)}"]`)?.scrollIntoView({ block: "nearest" }); }
    }
  });
  U.bindWho(pane, () => view.map(r => r.emp_id));   // 团队与继任里的人名 → 画像抽屉

  document.getElementById("export").addEventListener("click", () => {
    XF.downloadCSV("人员画像名单.csv", ["工号", "姓名", "部门", "团队", "岗位", "职级", "角色", "BP 线", "综合", ...U.AXES.map(k => U.AXIS_LABEL[k]), "标签"],
      view.map(r => [r.emp_id, r.name, r.dept, r.team, r.position, r.grade, r.role, r.line, r.composite ?? "", ...U.AXES.map(k => r.dims[k] ?? ""), r.tags.join("、")]));
  });
  function syncURL() {
    const q = {}; ["dept", "position", "role", "bg", "line", "tag"].forEach(k => { if (st[k].length) q[k] = st[k]; });
    if (tab && tab !== "goal") q.tab = tab;
    if (st.emp) q.emp = st.emp;
    XF.ops.replaceDetail("hr-people.html" + (Object.keys(q).length ? "?" + XF.toQuery(q) : ""));
    const scope = [st.bg, st.line, st.dept, st.position, st.role, st.tag].map(v => v.join("、")).filter(Boolean).join(" · ");
    HR.showScope(scope || "正式员工", `${view.length} 人`);
  }
  XF.agent.register("hr-people.html", {
    getState: () => ({ dept: st.dept, position: st.position, role: st.role, tab }),
    async set_filters({ filters: f, mode }) {
      if (mode === "replace") Object.assign(st, { dept: [], position: [], role: [], bg: [], line: [], tag: [] });
      ["dept", "position", "role", "bg"].forEach(k => { if (f[k]) st[k] = f[k]; });
      if (f.bp_line) st.line = f.bp_line;
      Object.entries(ms).forEach(([k, m]) => { m.value = st[k]; });
      apply(); return `${view.length} 人`;
    },
    async export_data() { document.getElementById("export").click(); return "已导出人员画像名单"; },
  });
  boot();
})();
