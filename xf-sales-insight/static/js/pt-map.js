/* 伙伴作战地图：伙伴经理维护的原表，表头原样（两行表头：“关键动作-改善伙伴满意度 建立组织型关系”下分七列）。
 * 每个动作格子显示原文，下面标出系统解析出的次数、最近日期、对方人员；快捷录入的动作以蓝色追加。
 * 另外两张：项目机会点（渠道命中名单的标红）、商业市场业务设计。导出的 Excel 和原表结构一致。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-map.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const sp = new URLSearchParams(location.search);
  let sheet = sp.get("sheet") || "", tab = sp.get("tab") || "map", q = sp.get("q") || "";
  const openPid = sp.get("pid");
  let data = null;
  const wrap = document.getElementById("wrap"), tabsEl = document.getElementById("tabs"), qIn = document.getElementById("q");
  qIn.value = q;
  qIn.addEventListener("input", () => { q = qIn.value.trim(); render(); sync(); });
  function sync() {
    const p = {};
    if (tab !== "map") p.tab = tab; else if (sheet && data && sheet !== data.sheets[0]) p.sheet = sheet;
    if (q) p.q = q;
    history.replaceState(null, "", "pt-map.html" + (Object.keys(p).length ? "?" + XF.toQuery(p) : ""));
  }
  tabsEl.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.sheet != null) { tab = "map"; sheet = b.dataset.sheet; await load(); }
    else { tab = b.dataset.v; render(); }
    sync();
  });

  function paintTabs() {
    const tpl = new Set(data.templates);
    tabsEl.innerHTML = data.sheets.map(s => `<button type="button" role="tab" data-sheet="${esc(s)}" aria-selected="${tab === "map" && s === data.sheet}">${esc(s)}</button>`).join("")
      + [...tpl].map(s => `<button type="button" role="tab" data-v="tpl" aria-selected="${tab === "tpl"}" title="表头齐全、还没有内容的模板">${esc(s)}</button>`).join("")
      + `<button type="button" role="tab" data-v="opps" aria-selected="${tab === "opps"}">项目机会点</button><button type="button" role="tab" data-v="design" aria-selected="${tab === "design"}">业务设计</button>`;
  }
  const hit = (r, kw) => !kw || [r.name, r.category, r.owner, r.history, r.rep_office].some(x => (x || "").includes(kw));

  function renderMap(template) {
    const h = data.head, rows = template ? [] : data.rows.filter(r => hit(r, q));
    const catHead = template || h.rep_office ? "代表处" : "类别";
    const top = `<tr><th rowspan="2" class="fz" style="left:0">序号</th><th rowspan="2">${catHead}</th><th rowspan="2">合作历史备注</th><th>&nbsp;</th><th rowspan="2">排名</th><th rowspan="2">伙伴名称</th>
      <th colspan="7" class="grp">${esc(h.group)}<small>五大行为（前五列）+ 两类赋能活动</small></th>${h.profile.map(p => `<th rowspan="2">${esc(p.label)}</th>`).join("")}</tr>
      <tr><th>owner</th>${h.actions.map(a => `<th>${esc(a.label)}</th>`).join("")}</tr>`;
    let prevGroup = null;
    const body = rows.map(r => {
      const gstart = r.group !== prevGroup && prevGroup !== null;
      prevGroup = r.group;
      const cells = h.actions.map(a => {
        const c = r.actions[a.key];
        if (!c.text && !c.quick) return `<td class="ac"></td>`;
        const fresh = c.last && c.last >= data.meta.as_of.slice(0, 8) + "01" ? "" : "old";
        return `<td class="ac">${c.n ? `<div class="m"><b class="${c.last && (new Date(data.meta.as_of) - new Date(c.last)) / 864e5 > 180 ? "old" : ""}">✓ ${c.n} 次</b>${c.last ? `<span>${PT.mdShort(c.last)}</span>` : ""}${c.who.length ? `<span title="${esc(c.who.join("、"))}">${esc(c.who.join("、"))}</span>` : ""}</div>` : ""}
          <div class="clip" title="${esc(c.text)}">${esc(c.text)}</div>${(c.quick || []).map(x => `<div class="q" title="${esc(x.text)}">+ ${esc(PT.mdShort(x.date))} ${esc(x.text.slice(0, 28))}（快捷录入）</div>`).join("")}</td>`;
      }).join("");
      const prof = h.profile.map(p => {
        const v = r.profile[p.key] || "";
        return p.key === "phone" || p.key === "email" || p.key === "title" || p.key === "contact" ? `<td class="num-c">${esc(v)}</td>` : `<td class="txt"><div class="clip" title="${esc(v)}">${esc(v)}</div></td>`;
      }).join("");
      return `<tr class="${gstart ? "grpstart" : ""}"><td class="fz num-c" style="left:0" title="${esc(r.group || "")}">${esc(r.seq || (r.group ? r.group.slice(0, 6) : ""))}</td><td class="nw">${esc(r.rep_office || r.category || "")}</td>
        <td class="txt"><div class="clip" title="${esc(r.history || "")}">${esc(r.history || "")}</div></td><td>${r.owner_emp ? `<button type="button" class="who" data-emp="${esc(r.owner_emp)}">${esc(r.owner)}</button>` : esc(r.owner || "")}</td>
        <td class="num-c">${r.rank ?? ""}</td><td class="nm"><button type="button" class="lnk n" data-pid="${esc(r.pid)}">${esc(r.name)}</button><div class="t">${PT.pool(r.pool)}${PT.tier(r.tier)}${r.flags.map(f => PT.flag(f[0], "")).join("")}</div></td>
        ${cells}${prof}</tr>`;
    }).join("");
    wrap.innerHTML = `<table class="maptbl"><thead>${top}</thead><tbody>${body || `<tr><td colspan="25" class="muted" style="padding:24px">${template ? "这是模板：表头与作战地图一致（“类别”换成“代表处”），填好后导入即可" : "没有符合条件的行"}</td></tr>`}</tbody></table>`;
    document.getElementById("sub").textContent = template ? "模板：按代表处填写的作战地图，表头与主表一致" : `「${data.sheet}」${rows.length} 行 · 原表表头一列不改；动作格子下面标出解析出的次数和最近日期`;
  }
  function renderOpps() {
    const os = data.opps.filter(o => !q || [o.customer, o.channel, o.owner, o.product].some(x => (x || "").includes(q)));
    wrap.innerHTML = `<table class="maptbl"><thead><tr>${data.opp_head.map(x => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${os.map(o => `<tr${o.lists.length ? ' style="box-shadow:inset 3px 0 0 var(--risk)"' : ""}>
      <td class="num-c">${esc(o.seq || "")}</td><td>${o.owner_card ? PT.who(o.owner_card) : esc(o.owner || "")}</td><td>${esc(o.customer)}</td>
      <td class="txt">${o.pid ? PT.pname(o.pid, o.channel) : esc(o.channel || "")}${o.lists.map(l => `<div style="margin-top:3px">${PT.flag(l.level, l.scope)} <span class="muted" style="font-size:11.5px">${esc(l.reason)}</span></div>`).join("")}</td>
      <td class="txt">${esc(o.product || "")}</td><td class="num-c">${esc(o.qty || "")}</td><td class="num-c">${esc(o.amount_text || "")}</td><td>${esc(o.bid_text || "")}</td><td>${esc(o.stage || "")}</td>
      <td class="txt"><div class="clip" title="${esc(o.next_step || "")}">${esc(o.next_step || "")}</div></td><td class="txt"><div class="clip" title="${esc(o.remark || "")}">${esc(o.remark || "")}</div></td></tr>`).join("")}</tbody></table>`;
    document.getElementById("sub").textContent = "商业市场项目机会点：渠道已对上伙伴库，命中黑黄名单的行左侧标红";
  }
  function renderDesign() {
    const D = data.design, title = (D.find(x => x.section === "标题") || {}).text || "业务设计";
    const heads = [...new Map(D.filter(x => x.head).map(x => [x.col, x.head])).entries()].sort((a, b) => a[0] - b[0]);
    const secs = [...new Set(D.filter(x => x.section !== "标题").map(x => x.section))];
    wrap.innerHTML = `<div style="padding:12px"><div class="design"><div class="ttl">${XF.tailNW(title)}</div><div class="h"></div>${heads.map(([, hd]) => `<div class="h">${esc(hd)}</div>`).join("")}
      ${secs.map(s => `<div class="s">${esc(s)}</div>${heads.map(([c]) => `<div>${D.filter(x => x.section === s && x.col === c).map(x => `<p style="margin:0 0 6px">${XF.tailNW(x.text)}</p>`).join("")}</div>`).join("")}`).join("")}</div></div>`;
    document.getElementById("sub").textContent = "商业市场业务设计：客户选择、价值主张、价值获取、战略控制点、盈利模式、活动范围";
  }
  function render() {
    if (!data) return;
    paintTabs();
    if (tab === "opps") renderOpps(); else if (tab === "design") renderDesign(); else renderMap(tab === "tpl");
  }
  async function load() {
    try { data = await PT.api("map", sheet ? { sheet } : {}); }
    catch (err) { wrap.innerHTML = HRUI.errorBox("作战地图暂时取不到", "retry"); document.getElementById("retry")?.addEventListener("click", load); return; }
    sheet = data.sheet;
    const m = data.meta;
    document.getElementById("meta").textContent = `${m.workbook || ""} · 导入 ${m.imported_at ? m.imported_at.slice(0, 16) : "—"}`;
    render();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  PT.bind(document.querySelector("main"), load);
  document.getElementById("quick").addEventListener("click", () => PT.openInput({ onSaved: load }));
  XF.agent.register("pt-map.html", { getState: () => ({ sheet, tab, q }) });
  await load();
  if (openPid) PT.openPartner(openPid, { onChange: load });
})();
