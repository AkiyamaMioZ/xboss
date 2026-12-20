/* 地图按工作表分组展示规范化字段，保留表内行序。补充动作仅在首条对应行展示。 */
(async function () {
  const { esc } = XF;
  XF.renderNav("pt-map.html", { app: "partner", meta: PT.getMeta().then(m => ({ updated_at: m.as_of, source: m.source })) });
  const sp = new URLSearchParams(location.search);
  let sheet = sp.get("sheet") || "", tab = sp.get("tab") || "map", q = sp.get("q") || "";
  const openPid = sp.get("pid");
  let sourceRow = Number(sp.get("line")) || 0;
  if (!["map","opps","design","tpl"].includes(tab)) tab = "map";
  let data = null, serial = 0, matched = ["1","0"].includes(sp.get("matched")) ? sp.get("matched") : "";
  const wrap = document.getElementById("wrap"), tabsEl = document.getElementById("tabs"), qIn = document.getElementById("q");
  qIn.value = q;
  qIn.addEventListener("input", () => { sourceRow = 0; q = qIn.value.trim(); render(); sync(); });
  function sync() {
    const p = {};
    if (tab !== "map") p.tab = tab; else if (sheet && data && sheet !== data.sheets[0]) p.sheet = sheet;
    if (sourceRow && tab === "map") p.line = sourceRow;
    if (q && tab !== "design" && tab !== "tpl") p.q = q;
    if (tab === "opps" && matched) p.matched = matched;
    XF.ops.replaceDetail("pt-map.html" + (Object.keys(p).length ? "?" + XF.toQuery(p) : ""));
  }
  tabsEl.addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b) return;
    matched = ""; sourceRow = 0; q = qIn.value = ""; wrap.scrollTo(0,0);
    if (b.dataset.sheet != null) { tab = "map"; sheet = b.dataset.sheet; await load(); }
    else { tab = b.dataset.v; render(); }
    sync();
  });

  function paintTabs() {
    const tpl = new Set(data.templates);
    tabsEl.innerHTML = data.sheets.map(s => `<button type="button" role="tab" data-sheet="${esc(s)}" aria-selected="${tab === "map" && s === data.sheet}">${esc(s)}</button>`).join("")
      + [...tpl].map(s => `<button type="button" role="tab" data-v="tpl" aria-selected="${tab === "tpl"}" title="表头齐全、还没有内容的模板">${esc(s)}</button>`).join("")
      + `<button type="button" role="tab" data-v="opps" aria-selected="${tab === "opps"}">项目机会点</button>`
      + (data.design.length || tab === "design" ? `<button type="button" role="tab" data-v="design" aria-selected="${tab === "design"}">业务设计</button>` : "");
  }
  const matchText = (values, kw) => !kw || values.some(v => String(v || "").toLowerCase().includes(kw.toLowerCase()));
  const hit = (r, kw) => matchText([r.name, r.category, r.owner, r.history, r.rep_office, r.code, r.owner_emp, r.tier, ...Object.values(r.profile)], kw);

  function renderMap(template) {
    const h = data.head, rows = template ? [] : data.rows.filter(r => hit(r, q));
    const catHead = template || h.rep_office ? "代表处" : "类别";
    const top = `<tr><th rowspan="2" class="fz">伙伴名称</th><th rowspan="2">${catHead}</th><th rowspan="2">负责人</th><th rowspan="2">排名</th><th rowspan="2">合作历史备注</th>
      <th colspan="7" class="grp">${esc(h.group)}<small>五项关键动作 · 两类活动</small></th>${h.profile.map(p => `<th rowspan="2">${esc(p.label)}</th>`).join("")}
      <th rowspan="2">伙伴编码</th><th rowspan="2">序号</th><th rowspan="2">原表行</th></tr>
      <tr>${h.actions.map(a => `<th>${esc(a.label)}</th>`).join("")}</tr>`;
    let prevGroup = null;
    const body = rows.map(r => {
      const gstart = r.group !== prevGroup && prevGroup !== null;
      prevGroup = r.group;
      const cells = h.actions.map(a => {
        const c = r.actions[a.key];
        if (!c.text && !c.quick?.length) return `<td class="ac"></td>`;
        return `<td class="ac">${c.n ? `<div class="m"><b class="${c.last && (new Date(data.meta.as_of) - new Date(c.last)) / 864e5 > 180 ? "old" : ""}">✓ ${c.n} 次</b>${c.last ? `<span>${PT.mdShort(c.last)}</span>` : ""}${c.who.length ? `<span title="${esc(c.who.join("、"))}">${esc(c.who.join("、"))}</span>` : ""}</div>` : ""}
          <div class="clip" title="${esc(c.text)}">${esc(c.text)}</div>${(c.quick || []).map(x => `<div class="q" title="${esc(x.text)}">+ ${esc(PT.mdShort(x.date))} ${esc(x.text.slice(0, 28))}（${esc(x.source)}）</div>`).join("")}</td>`;
      }).join("");
      const prof = h.profile.map(p => {
        const v = r.profile[p.key] || "";
        return p.key === "phone" || p.key === "email" || p.key === "title" || p.key === "contact" ? `<td class="num-c">${esc(v)}</td>` : `<td class="txt"><div class="clip" title="${esc(v)}">${esc(v)}</div></td>`;
      }).join("");
      return `<tr class="${gstart ? "grpstart" : ""}${sourceRow === r.line ? " is-source" : ""}" data-line="${r.line}"><td class="fz nm"><button type="button" class="lnk n" data-pid="${esc(r.pid)}">${esc(r.name)}</button>
        <div class="t">${PT.pool(r.pool)}${PT.tier(r.tier)}${r.flags.map(f => PT.flag(f[0], "")).join("")}</div></td>
        <td class="nw">${esc(r.rep_office || r.category || "")}</td>
        <td>${r.owner_emp ? `<button type="button" class="who" data-emp="${esc(r.owner_emp)}">${esc(r.owner)}</button>` : esc(r.owner || "—")}</td>
        <td class="num-c">${r.rank ?? "—"}</td><td class="txt"><div class="clip" title="${esc(r.history || "")}">${esc(r.history || "")}</div></td>
        ${cells}${prof}<td class="num-c">${esc(r.code || "—")}</td><td class="num-c" title="${esc(r.group || "")}">${esc(r.seq || "—")}</td><td class="num-c">${r.line}</td></tr>`;
    }).join("");
    wrap.innerHTML = `<table class="maptbl"><thead>${top}</thead><tbody>${body || `<tr><td colspan="${15 + h.profile.length}" class="muted" style="padding:24px">${template ? "这是模板：表头与作战地图一致（“类别”换成“代表处”），填好后导入即可" : "没有符合条件的行"}</td></tr>`}</tbody></table>`;
    const active = wrap.querySelector("tr.is-source");
    if (active) wrap.scrollTop = Math.max(0,active.offsetTop - wrap.querySelector("thead").offsetHeight - 8);
    document.getElementById("sub").textContent = template ? "模板：按代表处填写的作战地图，表头与主表一致" : `「${data.sheet}」${rows.length} 行 · 点伙伴名查看档案，动作栏显示记录数和最近日期`;
  }
  function renderOpps() {
    const os = data.opps.filter(o => (!matched || !!o.pid === (matched === "1")) &&
      matchText([o.customer, o.channel, o.owner, o.product, o.stage],q));
    wrap.innerHTML = `<table class="maptbl opportunities"><thead><tr>${data.opp_head.map(x => `<th scope="col">${esc(x)}</th>`).join("")}</tr></thead><tbody>${os.map(o => `<tr${o.lists.length ? ' style="box-shadow:inset 3px 0 0 var(--risk)"' : ""}>
      <td class="num-c">${esc(o.seq || "")}</td><td>${o.owner_card ? PT.who(o.owner_card) : esc(o.owner || "")}</td><td>${esc(o.customer)}</td>
      <td class="txt">${o.pid ? PT.pname(o.pid, o.channel) : esc(o.channel || "—") + ' <small class="tag2 warn">待核对</small>'}${o.lists.map(l => `<div style="margin-top:3px">${PT.flag(l.level, l.scope)} <span class="muted" style="font-size:11.5px">${esc(l.reason)}</span></div>`).join("")}</td>
      <td class="txt">${esc(o.product || "")}</td><td class="num-c">${esc(o.qty || "")}</td><td class="num-c">${esc(o.amount_text || "")}</td><td>${esc(o.bid_text || "")}</td><td>${esc(o.stage || "")}</td>
      <td class="txt"><div class="clip" title="${esc(o.next_step || "")}">${esc(o.next_step || "")}</div></td><td class="txt"><div class="clip" title="${esc(o.remark || "")}">${esc(o.remark || "")}</div></td></tr>`).join("")}</tbody></table>`;
    const labels = data.opp_head.map(x => x === "商业owner" ? "负责人" : x);
    for (const row of wrap.querySelector("tbody").rows) {
      [...row.cells].forEach((cell,i) => { cell.dataset.label = labels[i]; });
    }
    if (!os.length) wrap.innerHTML = PT.empty("暂无符合条件的项目机会点", data.opps.length ? "请试试其他筛选条件。" : "在伙伴数据中补充项目机会点表。");
    document.getElementById("sub").textContent = `项目机会点 ${os.length} 条 · ${os.filter(o=>!o.pid).length} 条渠道待核对 · 红线标出有效名单`;
  }
  function renderDesign() {
    const D = data.design, title = (D.find(x => x.section === "标题") || {}).text || "业务设计";
    const heads = [...new Map(D.filter(x => x.head).map(x => [x.col, x.head])).entries()].sort((a, b) => a[0] - b[0]);
    const secs = [...new Set(D.filter(x => x.section !== "标题").map(x => x.section))];
    wrap.innerHTML = `<div style="padding:12px"><div class="design" style="--pt-cols:${heads.length || 1}"><div class="ttl">${XF.tailNW(title)}</div><div class="h"></div>${heads.map(([, hd]) => `<div class="h">${esc(hd)}</div>`).join("")}
      ${secs.map(s => `<div class="s">${esc(s)}</div>${heads.map(([c,hd]) => `<div data-section="${esc(hd)}">${D.filter(x => x.section === s && x.col === c).map(x => `<p style="margin:0 0 6px">${XF.tailNW(x.text)}</p>`).join("")}</div>`).join("")}`).join("")}</div></div>`;
    if (!D.length) wrap.innerHTML = PT.empty("当前台账未提供业务设计");
    document.getElementById("sub").textContent = title;
  }
  function render() {
    if (!data) return;
    if (!data.templates.length && tab === "tpl") tab = "map";
    paintTabs();
    PT.revealSelection(tabsEl);
    PT.filterNote(tab === "opps" && matched ? "项目渠道 · " + (matched === "1" ? "已匹配" : "待核对") : "", "pt-map.html?tab=opps");
    qIn.hidden = tab === "tpl" || tab === "design";
    qIn.placeholder = tab === "opps" ? "查客户、渠道、产品" : "查伙伴、类别、负责人";
    if (tab === "opps") renderOpps(); else if (tab === "design") renderDesign(); else renderMap(tab === "tpl");
  }
  async function load() {
    const request = ++serial;
    try {
      const result = await PT.api("map", sheet ? { sheet } : {});
      if (serial !== request) return;
      data = result;
    }
    catch (err) {
      if (serial !== request) return;
      wrap.innerHTML = HRUI.errorBox("作战地图暂时取不到", "retry");
      document.getElementById("retry")?.addEventListener("click", () => { sheet = ""; load(); });
      return;
    }
    sheet = data.sheet;
    const m = data.meta;
    document.getElementById("meta").textContent = m.workbook || "";
    render();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  PT.bind(document.querySelector("main"), load);
  document.getElementById("quick").addEventListener("click", () => PT.openInput({ onSaved: load }));
  XF.agent.register("pt-map.html", { getState: () => ({ sheet, tab, q }) });
  await load();
  if (openPid) PT.openPartner(openPid, { onChange: load });
})();
