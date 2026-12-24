/* 伙伴看板公共层，挂在 window.PT：接口、格式化、状态标签、伙伴画像抽屉（六个维度分页）、快捷录入对话框。
 * 依赖 common.js（XF）和 hr-ui.js（HRUI：KPI 卡、子弹图、人员画像抽屉——伙伴 owner 是人力库里的人，点名字看他的人力画像）。
 * 页面里带 data-pid 的元素点一下打开伙伴画像；带 data-emp 的打开人员画像（HRUI.bindWho）。 */
(function () {
  "use strict";
  const { esc } = XF;
  const api = (path, params) => XF.api("partner/" + path, params);
  const post = (path, body) => XF.post("partner/" + path, body);
  let metaP = null;
  const getMeta = () => metaP || (metaP = api("meta").catch(e => { metaP = null; throw e; }));
  function filterNote(label, reset, clear = "清除筛选") {
    document.querySelector(".pt-filter-note")?.remove();
    if (!label) return;
    const note = document.createElement("div");
    note.className = "pt-filter-note";
    note.innerHTML = `<span>${esc(label)}</span><a href="${esc(reset)}">${esc(clear)} ×</a>`;
    document.querySelector(".section-nav")?.after(note);
  }
  function failure(err) {
    const target = document.querySelector(".pt-error") || document.createElement("section");
    target.className = "pt-error err-box"; target.role = "alert";
    target.innerHTML = `<span>${esc(err?.message || "暂时读不到伙伴台账")}</span> <button type="button" class="btn">重新加载</button>`;
    target.querySelector("button").onclick = () => location.reload();
    document.querySelector(".section-nav")?.after(target);
  }
  document.addEventListener("DOMContentLoaded", async () => {
    const crumb = document.querySelector(".wr-eyebrow");
    if (!crumb) return;
    crumb.innerHTML = '<a href="insights.html?mode=partner">伙伴问题</a><span>/</span><a href="sources.html#partner">伙伴数据</a>';
    try {
      const m = await getMeta(), link = crumb.querySelector("a:last-child");
      link.title = m.name + " · 管理伙伴台账";
      link.textContent = (m.source === "demo" ? "演示数据" : "伙伴台账") + " · " + m.as_of;
      const period = document.querySelector("#period");
      if (period && !period.textContent.trim()) period.textContent = "截至 " + m.as_of;
    } catch (e) { failure(e); }
  });

  // 钻取链接直接打开后段标签时，只移动标签栏，不能把整页带到中段。
  function revealSelection(rail) {
    if (!rail || rail.scrollWidth <= rail.clientWidth) return;
    const active = rail.querySelector('[aria-selected="true"],[aria-checked="true"]');
    if (!active) return;
    const r = rail.getBoundingClientRect(), b = active.getBoundingClientRect();
    if (b.left < r.left + 2 || b.right > r.right - 2) {
      rail.scrollLeft += (b.left + b.right - r.left - r.right) / 2;
    }
  }
  const revealControls = () => document.querySelectorAll("main .tabs2,main .seg").forEach(revealSelection);
  document.addEventListener("xf:ready", revealControls);
  window.addEventListener("resize", revealControls);
  document.addEventListener("click", e => {
    if (e.target.closest("main .tabs2,main .seg")) requestAnimationFrame(revealControls);
  });

  // ---------------------------------------------------------------- 格式化
  const money = v => {   // 元 → 亿 / 万
    if (v == null || isNaN(v)) return "—";
    const a = Math.abs(v);
    if (a >= 1e8) return (v / 1e8).toFixed(2) + " 亿";
    if (a >= 1e4) return Math.round(v / 1e4).toLocaleString("zh-CN") + " 万";
    return v ? Math.round(v).toLocaleString("zh-CN") + " 元" : "0";
  };
  const yoy = r => (r == null || !isFinite(r) ? `<span class="yoy">—</span>` : `<span class="yoy ${r >= 0 ? "up" : "down"}">${r >= 0 ? "▲ +" : "▼ −"}${Math.abs(r * 100).toFixed(Math.abs(r) < 0.1 ? 1 : 0)}%</span>`);
  const md = s => (s ? `${+s.slice(5, 7)} 月 ${+s.slice(8, 10)} 日` : "—");
  const mdShort = s => s?.length === 7 ? `${+s.slice(5, 7)}月` : (s ? `${+s.slice(5, 7)}.${+s.slice(8, 10)}` : "—");
  const ago = days => (days == null ? "从未" : days <= 0 ? "今天" : days < 31 ? `${days} 天前` : days < 365 ? `${Math.round(days / 30)} 个月前` : "一年以上");
  const pct = (v, d = 0) => (v == null || !isFinite(v) ? "—" : (v * 100).toFixed(d) + "%");

  // ---------------------------------------------------------------- 标签
  const STATUSES = ["活跃", "在册", "需重建", "断档", "空白"];
  /** 读 pt.css 里的主题色（mint / ice / amb / sig …），ECharts 用；深浅主题各一套 */
  const tone = name => getComputedStyle(document.documentElement).getPropertyValue("--" + name).trim();
  const STATUS_TIP = { 活跃: "90 天内接触过", 在册: "180 天内接触过，或已登记接口人", 需重建: "原高层离任，新任还没见过", 断档: "超过 180 天没有接触", 空白: "还没有建立这一层关系" };
  const rs = s => `<span class="rs rs-${esc(s)}" title="${esc(STATUS_TIP[s] || "")}">${esc(s)}</span>`;
  const TIER_LABEL = { 总代: "总代", 铂金: "铂金", 金牌: "金牌认证", 银牌: "银牌认证", 注册二级: "注册二级", 方案伙伴: "ISV 方案伙伴" };
  const tier = t => (t ? `<span class="tier t-${esc(t)}">${esc(TIER_LABEL[t] || t)}</span>` : `<span class="tier" title="尚未填写认证级别">未标注</span>`);
  const pool = p => (p ? `<span class="pool p-${esc(p)}">${esc(p)}</span>` : "");
  const lv = l => `<span class="lv l-${esc(l)}">${esc(l)}</span>`;
  const flag = (level, scope) => `<span class="flag ${esc(level)}" title="${esc(scope || "")}${esc(level)}名单">${esc(scope ? scope.slice(0, 2) : "")}${esc(level)}</span>`;
  const KINDS = [["benchmark", "业务对标"], ["exec_visit", "高层拜访"], ["org_link", "组织对接"], ["training", "赋能培训"], ["joint_visit", "联合拜访"], ["policy", "政策解读"], ["circle", "圈子活动"]];
  const FIVE = ["benchmark", "exec_visit", "org_link", "training", "joint_visit"];
  /** 七格：实心 = 今年做过；红框 = 超期；五大行为与两类活动之间留空隙 */
  function dot7(done, overdueKeys) {
    const late = new Set(overdueKeys || []);
    return `<span class="dot7" aria-label="今年做过：${esc(KINDS.filter(([k]) => done.includes(k)).map(x => x[1]).join("、") || "无")}">${KINDS.map(([k, l], i) =>
      `<i class="${done.includes(k) ? "on" : ""}${late.has(l) ? " late" : ""}${i === 5 ? " gap" : ""}" title="${esc(l)}${done.includes(k) ? " · 今年做过" : ""}${late.has(l) ? " · 待核" : ""}"></i>`).join("")}</span>`;
  }
  const idx = (v, st) => `<span class="idx"><span>${v ?? "—"}</span>${HRUI.bullet(v || 0.001, 60, v >= 60 ? "good" : v >= 35 ? "watch" : "risk")}</span>`;
  const who = c => c && !c.emp_id ? `<span class="muted" title="暂无对应人力记录">${esc(c.name || "未指定")}</span>` : (c ? `<button type="button" class="who" data-emp="${esc(c.emp_id)}" title="${esc((c.team || "") + " · " + (c.title || ""))}">${esc(c.name)}</button>` : `<span class="muted">未指定</span>`);
  const pname = (pid, name) => `<button type="button" class="lnk" data-pid="${esc(pid)}">${esc(name)}</button>`;
  const statusSeg = counts => {
    const tot = STATUSES.reduce((a, s) => a + (counts[s] || 0), 0) || 1;
    return `<span class="stbar" role="img" aria-label="${esc(STATUSES.map(s => `${s} ${counts[s] || 0}`).join("，"))}">${STATUSES.map(s => counts[s] ? `<i class="sw-${s}" style="width:${(counts[s] / tot) * 100}%" title="${s} ${counts[s]} 家"></i>` : "").join("")}</span>`;
  };
  const legend = () => `<span class="legend">${STATUSES.map(s => `<span><i class="sw-${s}"></i>${s}</span>`).join("")}</span>`;
  const empty = (title, text) => `<div class="empty-pane" style="padding:24px 8px"><b style="display:block;color:var(--text-2);margin-bottom:4px">${esc(title)}</b>${esc(text || "")}</div>`;

  // Header sort keys always read the source value, never an abbreviated amount or rendered label.
  const orders = new Map(), byName = new Intl.Collator("zh-CN", { numeric:true });
  function table(el, id, rows, columns) {
    if (!el?.tHead || !el.tBodies[0]) return;
    el.dataset.ptTable = id;
    const head = [...el.tHead.rows[0].cells], body = el.tBodies[0];
    const entries = rows.map((r,i)=>({r, tr:body.rows[i]}));
    const showSort = () => {
      const order = orders.get(id);
      head.forEach((th,i) => {
        if (i === order?.index) th.setAttribute("aria-sort",order.desc ? "descending" : "ascending");
        else th.removeAttribute("aria-sort");
      });
      if (!order || !entries.length) return;
      const value = columns[order.index][1], step = order.desc ? -1 : 1;
      const list = entries.slice().sort((a,b) => {
        const x = value(a.r), y = value(b.r);
        const blank = v => v == null || v === "";
        if (blank(x) || blank(y)) return Number(blank(x))-Number(blank(y));
        return (typeof x === "number" ? x-y : byName.compare(x,y)) * step;
      });
      const fragment = document.createDocumentFragment();
      list.forEach(e=>fragment.appendChild(e.tr)); body.appendChild(fragment);
    };
    head.forEach((th,i) => {
      const [width, value, asc] = columns[i], label = th.textContent;
      th.style.width = width+"%"; th.scope = "col";
      entries.forEach(({tr})=>{ tr.cells[i].dataset.label = label; });
      if (!value) return;
      const b = document.createElement("button");
      b.className = "pt-sort"; b.type = "button"; b.textContent = label;
      b.title = (th.title ? th.title + " · " : "") + "点击排序";
      b.setAttribute("aria-label","按" + label + "排序");
      b.addEventListener("click", () => {
        const old = orders.get(id);
        orders.set(id, {index:i, desc:old?.index === i ? !old.desc : !asc});
        showSort();
        el.parentElement.scrollTop = 0;
      });
      th.replaceChildren(b);
    });
    showSort();
  }

  function toast(msg, undo) {
    document.querySelector(".toast")?.remove();
    const t = document.createElement("div");
    t.className = "toast"; t.setAttribute("role", "status");
    t.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button type="button">撤销</button>` : ""}`;
    document.body.appendChild(t);
    if (undo) t.querySelector("button").addEventListener("click", async () => { t.remove(); try { await undo(); } catch (e) { toast(e.message || "撤销失败，请核对记录"); } });
    setTimeout(() => t.remove(), 6000);
  }

  // ---------------------------------------------------------------- 伙伴画像抽屉
  let drawer = null, dTrigger = null, dPid = null, dTab = "relation", onChanged = null;
  const TABS = [["relation", "1", "组织型关系"], ["actions", "2", "关键动作"], ["people", "3", "关键人物"], ["resources", "4", "资源投入"],
    ["business", "5", "经营数据"], ["watch", "6", "动态与名单"], ["table", "", "原表信息"]];
  function mountDrawer() {
    if (drawer) return;
    drawer = document.createElement("div");
    drawer.className = "pd ptd hidden";
    drawer.innerHTML = `<div class="pd-mask" data-a="close"></div><section class="pd-panel" role="dialog" aria-modal="true" aria-labelledby="pp-title" tabindex="-1"><div class="pd-body" style="flex:1;min-height:0"></div></section>`;
    document.body.appendChild(drawer);
    drawer.addEventListener("click", e => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a === "close") close();
      if (a === "input") {
        const refresh = onChanged;
        openInput({ pid: dPid, onSaved: () => {
          if (!drawer.classList.contains("hidden")) loadPartner(dPid);
          refresh?.();
        } });
      }
      const tb = e.target.closest("[data-tab]");
      if (tb && drawer.contains(tb)) { dTab = tb.dataset.tab; paintTab(); }
      const p = e.target.closest("[data-pid]");
      if (p && drawer.contains(p) && p.dataset.pid !== dPid) { e.preventDefault(); loadPartner(p.dataset.pid); }
    });
    HRUI.bindWho(drawer);
    document.addEventListener("keydown", e => {
      if (e.defaultPrevented || drawer.classList.contains("hidden") || document.querySelector(".pd:not(.ptd):not(.hidden)") || (qi && !qi.classList.contains("hidden"))) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if (e.key === "Tab") {
        const f = [...drawer.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex="0"]')].filter(x => x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === drawer.querySelector(".pd-panel"))) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
  }
  const mapLink = (r) => "pt-map.html?" + XF.toQuery({sheet:r.sheet, line:r.line, q:r.name});
  let pdata = null, profileSerial = 0, profileChart, profileObserver;
  function disposeChart() {
    profileObserver?.disconnect(); profileObserver = null;
    profileChart?.dispose(); profileChart = null;
  }
  async function loadPartner(pid) {
    const serial = ++profileSerial;
    dPid = pid; pdata = null; disposeChart();
    const body = drawer.querySelector(".pd-body");
    body.innerHTML = `<div class="skel" style="height:64px;margin-bottom:12px"></div><div class="skel" style="height:56px;margin-bottom:12px"></div><div class="skel" style="height:320px"></div>`;
    try {
      const data = await api("profile", { pid });
      if (serial !== profileSerial) return;
      pdata = data;
    } catch (err) {
      if (serial !== profileSerial) return;
      body.innerHTML = `<div class="err-box">伙伴画像暂时取不到<button type="button" class="btn" data-retry>重试</button><button type="button" class="pd-x" data-a="close" aria-label="关闭">×</button></div>`;
      body.querySelector("[data-retry]").addEventListener("click", () => loadPartner(pid));
      return;
    }
    const p = pdata;
    const lists = p.watch.lists.filter(l => l.active);
    const own = p.owners[0];
    body.innerHTML = `<div class="pp">
      <div class="pp-head"><div style="min-width:0">
        <div class="dos">伙伴档案 · ${p.code ? `<b>${esc(p.code)}</b> · ` : ""} ${esc(p.pool)}${p.rank ? ` · 行业第 ${p.rank}` : ""}</div>
        <h2 id="pp-title" title="${esc(p.name)}">${esc(p.name)}</h2>
        <div class="meta">${tier(p.tier)}${lists.map(l => flag(l.level, l.scope)).join("")}<span>${esc([p.industry, p.role].filter(Boolean).join(" · "))}</span>
          <span>负责人 ${own ? p.owners.map(who).join("、") : `<span class="muted">未指定</span>`}</span>
          ${p.supplier ? `<span>供货总代 ${pname(p.supplier.pid, p.supplier.name)}</span>` : ""}
          ${p.aliases.length ? `<span class="muted" title="${esc(p.aliases.join("、"))}">别名 ${esc(p.aliases[0])}${p.aliases.length > 1 ? " 等" : ""}</span>` : ""}</div></div>
        <div class="acts"><button type="button" class="btn primary" data-a="input">快捷录入</button><a class="btn" href="${esc(mapLink(p.rows[0]))}">作战地图 ↗</a>
          <button type="button" class="pd-x" data-a="close" aria-label="关闭（Esc）" title="关闭（Esc）">×</button></div></div>
      <div class="pp-sum" role="tablist" aria-label="六个考察维度">${summaryTiles(p)}</div>
      <div class="pp-panel" role="tabpanel"></div></div>`;
    paintTab();
    drawer.querySelector(".pd-panel").focus();
  }
  function summaryTiles(p) {
    const hi = p.relation.levels[0];
    const n = Object.values(p.actions.ytd).reduce((a, b) => a + b, 0);
    const tiles = {
      relation: [`${p.relation.index}<small>/ 100</small>`, `高层${hi.status}${p.relation.single ? " · 单点" : ""}`],
      actions: [`${n}<small>次</small>`, `待核 ${p.actions.overdue.length} 项`],
      people: [`${p.people.filter(x => x.status !== "已离任").length}<small>人</small>`, `高层 ${p.people.filter(x => x.level === "高层" && x.status !== "已离任").length} 人`],
      resources: p.resources ? [`${p.resources.index ?? "—"}<small>${p.resources.rank_no ? "第 " + p.resources.rank_no : ""}</small>`, p.resources.quad] : ["—", "暂无台账"],
      business: [esc(money(p.business.ytd)).replace(/ (亿|万|元)$/, "<small>$1</small>"), p.business.yoy == null ? "无同期" : `同比 ${p.business.yoy >= 0 ? "+" : "−"}${Math.abs(p.business.yoy * 100).toFixed(0)}%`],
      watch: [`${p.watch.lists.filter(l => l.active).length}<small>条名单</small>`, `动态 ${p.watch.events.length} 条`],
    };
    return TABS.slice(0, 6).map(([k, num, l]) => `<button type="button" role="tab" data-tab="${k}" aria-pressed="${dTab === k}"><div class="l"><i>0${num}</i>${l}</div>
      <div class="v">${tiles[k][0]}</div><div class="w">${esc(tiles[k][1])}</div></button>`).join("");
  }
  function paintTab() {
    const panel = drawer.querySelector(".pp-panel"), p = pdata;
    if (!panel || !p) return;
    disposeChart();
    drawer.querySelectorAll(".pp-sum [data-tab]").forEach(b => {
      b.setAttribute("aria-pressed", String(b.dataset.tab === dTab));
      b.setAttribute("aria-selected", String(b.dataset.tab === dTab));
    });
    panel.innerHTML = (PANELS[dTab] || PANELS.relation)(p) + (dTab !== "table" ? `<p class="cnote" style="margin-top:12px"><button type="button" class="lnk" data-tab="table">查看原表信息</button>：合作历史备注、营收、覆盖行业、Top5 客户、厂商身份、关注重点</p>` : "");
    drawChart(panel, p);
  }
  const PANELS = {
    relation(p) {
      const r = p.relation, cp = r.counterparts;
      const curve = `<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 20 C 30 20, 34 8, 50 8 S 70 20, 100 20" vector-effect="non-scaling-stroke"/></svg>`;
      const rows = r.levels.map(x => {
        const ours = (x.ours.length ? x.ours : cp[x.level] ? [cp[x.level]] : []);
        const assigned = !x.ours.length && cp[x.level];
        return `<div class="side"><div class="top">${lv(x.level)}${x.n180 ? `<span class="code">近半年 ${x.n180} 次</span>` : ""}</div>
            <div class="ppl">${x.contacts.length ? x.contacts.map(c => `<span class="${c.status === "已离任" ? "gone" : ""}" title="${esc(c.status)}">${esc(c.name)}<em>${esc(c.title || "")}</em></span>`).join("") : `<span class="none">还没有这一层的联系人</span>`}</div></div>
          <div class="link s-${esc(x.status)}">${curve}<div class="lab">${rs(x.status)}<small>${x.last ? `${mdShort(x.last)} · ${ago(x.days)}` : "暂无记录"}</small></div></div>
          <div class="side r"><div class="top">${assigned ? `<span class="code">拟对口人</span>` : ""}${lv(x.level)}</div>
            <div class="ppl">${ours.length ? ours.map(c => `<span>${who(c)}<em>${esc(c.title || "")}</em></span>`).join("") : `<span class="none">未安排</span>`}</div></div>`;
      }).join("");
      return `<div class="idx-big"><b>${r.index}</b><span>组织型关系指数 · 高层 40% + 中层 35% + 接口人 25%${r.single ? "<br><b style='font:600 12px var(--f-cn);color:var(--amb)'>只有接口人一层在线，属于单点关系</b>" : ""}</span></div>
        <h4>对等关系<span>伙伴侧与我方按层级对接，线的颜色和虚实表示关系状态</span></h4>
        <div class="bridge2"><div class="hd">伙伴侧</div><div class="hd c">联系状态</div><div class="hd r">我方</div>${rows}</div>
        <p class="cnote" style="margin-top:10px">${legend()}　未记实际接触人时，依次展示负责人、团队主管和部门负责人。</p>`;
    },
    actions(p) {
      const a = p.actions, late = new Map(a.overdue.map(o => [o.kind, o]));
      const grid = KINDS.map(([k, l]) => {
        const o = late.get(k), n = a.ytd[k] || 0, last = a.last[k];
        return `<div class="${o ? "late" : ""}${k === "policy" ? " gap" : ""}"><div class="l">${esc(l)}${FIVE.includes(k) ? "" : " · 活动"}</div><div class="v">${n}<small style="font-size:11px;color:var(--text-3);margin-left:2px">次</small></div>
          <div class="d${o ? " late" : ""}">${last ? `最近 ${mdShort(last)}` : "未记日期"}${o ? ` · 待核` : ""}</div></div>`;
      }).join("");
      const tl = a.timeline.map(x => `<div class="a"><span class="dt">${x.date ? mdShort(x.date) : "日期未写"}</span><span class="k">${esc(x.label)}</span>
        <span class="x">${XF.tailNW(x.text)}${x.ours.length ? `<span class="w">我方 ${x.ours.map(c => esc(c.name)).join("、")}${x.implied ? "（按负责人记）" : ""}</span>` : ""}${x.unmatched ? `<span class="w">${x.unmatched} 个我方工号未匹配</span>` : ""}${x.theirs.length ? `<span class="w">对方 ${x.theirs.map(c => esc(c.name + (c.title ? " " + c.title : ""))).join("、")}</span>` : ""}${x.source === "快捷录入" ? `<span class="src">快捷录入</span>` : ""}</span></div>`).join("");
      return `<h4>七项关键动作 <span>本年累计，红框提醒补核日期或超过跟进间隔（${p.pool === "战核" || (p.rank || 99) <= 5 ? "战核 / Top 5：高层拜访 180 天、业务对标 120 天、赋能培训和联合拜访 180 天、组织对接和政策解读 365 天" : "业务对标 180 天、高层拜访 365 天"}）</span></h4>
        <div class="kgrid">${grid}</div><h4>动作记录 <span>${a.total} 次，从近到远</span></h4><div class="tl2">${tl || `<div class="muted">还没有动作记录，点右上角“快捷录入”记一笔</div>`}</div>`;
    },
    people(p) {
      const rows = p.people.sort((a, b) => (a.status === "已离任") - (b.status === "已离任") || ["高层", "中层", "接口人", "未标注"].indexOf(a.level) - ["高层", "中层", "接口人", "未标注"].indexOf(b.level));
      return `<h4>关键人物 <span>${rows.length} 人；职务和层级从动作记录、接口人列、快捷录入里整理</span></h4>
        <div class="table-wrap"><table class="data dense"><thead><tr><th>姓名</th><th>职务</th><th>层级</th><th class="r">见过</th><th>最近</th><th>我方见过的人</th><th>电话</th><th>来源</th></tr></thead>
        <tbody>${rows.map(c => `<tr><td><b${c.status === "已离任" ? ' style="text-decoration:line-through;color:var(--text-3)"' : ""}>${esc(c.name)}</b>${c.status === "已离任" ? ' <span class="tag2 warn">已离任</span>' : c.note === "新任" ? ' <span class="tag2 hi">新任</span>' : ""}</td>
          <td>${esc(c.title || "—")}</td><td>${lv(c.level)}</td><td class="r">${c.meets}</td><td>${c.last ? mdShort(c.last) : "—"}</td>
          <td>${c.ours.map(o => who(o)).join("、") || "—"}</td><td class="num-r">${esc(c.phone || "—")}</td><td class="muted">${esc(c.source)}</td></tr>`).join("") || `<tr><td colspan="8" class="muted">还没有关键人物，点“快捷录入”补一位</td></tr>`}</tbody></table></div>
        ${p.table.focus ? `<h4>伙伴关注的合作重点</h4><p class="cnote" style="white-space:pre-wrap">${esc(p.table.focus)}</p>` : ""}`;
    },
    resources(p) {
      const r = p.resources;
      if (!r) return empty("暂无人财物台账", "这家伙伴还没有投入数据（伙伴月报 / MDF 台账接入后自动出现）");
      return `<h4>伙伴在我部门的投入 <span>投入指数 ${r.index ?? "—"} · ${esc(r.quad)}${r.rank_no ? " · 第 " + r.rank_no + " 名" : ""}</span></h4>
        <div class="tiles" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div><div class="l">人 · 专职对接 / 认证工程师</div><div class="v">${r.p_staff ?? "—"}<small>人</small> / ${r.p_certified ?? "—"}<small>人</small></div></div>
          <div><div class="l">财 · 备货垫资 / 联合市场</div><div class="v">${r.p_stock_wan == null ? "—" : HRUI.wan(r.p_stock_wan)} / ${r.p_mkt_wan == null ? "—" : HRUI.wan(r.p_mkt_wan)}</div></div>
          <div><div class="l">物 · 样机测试环境 / 联合实验室</div><div class="v">${r.p_demo ?? "—"}<small>台</small> / ${r.p_lab == null ? "—" : r.p_lab ? "有" : "无"}</div></div></div>
        <h4>我方投入</h4>
        <div class="tiles" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div><div class="l">近一年参与拓展的人</div><div class="v">${r.o_people ?? "—"}<small>人</small></div></div>
          <div><div class="l">市场基金与返点</div><div class="v">${r.o_mdf_wan == null ? "—" : HRUI.wan(r.o_mdf_wan)}</div></div>
          <div><div class="l">借测样机</div><div class="v">${r.o_demo ?? "—"}<small>台</small></div></div></div>
        <p class="cnote" style="margin-top:8px">今年签约 ${money(r.ytd)}${r.roi == null ? "" : " · 签约金额与市场基金之比 " + r.roi + " 倍"}　${esc(r.source || "")}</p>`;
    },
    business(p) {
      const b = p.business;
      if (b.ytd == null && b.supply_ytd == null) return empty("尚未匹配销售合同", "请在数据接入中补充合同渠道表，按合同号关联到销售明细。");
      return `<h4>经营数据 <span>${esc(b.period)}，渠道归属到这家伙伴的合同（与经营分析同源）</span></h4>
        <div class="tiles"><div><div class="l">今年签约</div><div class="v">${money(b.ytd)}</div></div><div><div class="l">去年同期</div><div class="v">${money(b.ly_ytd)}</div></div>
          <div><div class="l">同比</div><div class="v" style="font-size:16px">${yoy(b.yoy)}</div></div><div><div class="l">${b.supply_ytd ? "供货口径（总代）" : "认证级别"}</div><div class="v" style="font-size:16px">${b.supply_ytd ? money(b.supply_ytd) : esc(p.tier_label)}</div></div></div>
        <div class="chart" data-chart="monthly" style="height:180px;margin-top:8px"></div>
        <h4>主要最终客户 <span>今年</span></h4><div class="mini-list">${b.customers.map(c => `<div class="it"><span>${esc(c.name)}</span><span class="num-r">${money(c.amount)}</span></div>`).join("") || `<div class="muted">今年还没有签约</div>`}</div>
        <h4>最近合同 ${b.customer_url ? `<span><a href="${esc(b.customer_url)}">在客户洞察里看这家伙伴 ↗</a></span>` : ""}</h4>
        <div class="table-wrap"><table class="data dense"><thead><tr><th>会计期</th><th>项目</th><th>最终客户</th><th>产品段</th><th class="r">报告金额</th></tr></thead>
        <tbody>${b.contracts.map(c => `<tr><td>${c.period.slice(0, 4)}-${c.period.slice(4)}</td><td><a href="${esc(c.url)}">${esc(c.project_name || c.contract_no)}</a> <small>${esc(c.contract_no)}</small></td><td>${esc(c.customer_name)}</td><td>${esc(c.product_seg)}</td><td class="r">${money(c.amount)}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">暂无合同</td></tr>`}</tbody></table></div>`;
    },
    watch(p) {
      const w = p.watch;
      return `<h4>黑黄名单</h4>${w.lists.map(l => `<div class="hit ${l.level === "黑" ? "" : "mid"}" style="margin-bottom:4px">${flag(l.level, l.scope)}<span class="t">${esc(l.scope)}${esc(l.level)}名单 · ${esc(l.start || "")} 起${l.end ? ` 至 ${esc(l.end)}` : ""}${l.active ? "" : "（已失效）"}</span><span class="d">${esc(l.reason)} · ${esc(l.source)}</span></div>`).join("") || `<p class="cnote">未提供相关名单记录。</p>`}
        ${w.hits.length ? `<h4>交叉命中</h4>${w.hits.map(h => `<div class="hit ${h.severity === "高" ? "" : "mid"}" style="margin-bottom:4px"><span class="tag2 ${h.severity === "高" ? "risk" : "warn"}">${esc(h.kind)}</span><span class="t">${esc(h.text)}</span></div>`).join("")}` : ""}
        <h4>动态</h4><div class="evl">${w.events.map(e => `<div class="e"><span class="m ${e.polarity > 0 ? "p" : e.polarity < 0 ? "n" : "z"}">${e.polarity > 0 ? "▲" : e.polarity < 0 ? "▼" : "•"}</span><span class="t"><b>${esc(e.kind)}</b> ${esc(e.title)}<span class="muted" style="margin-left:6px">${esc(e.detail || "")}</span></span><span class="d">${mdShort(e.date)} · ${esc(e.source)}</span></div>`).join("") || `<div class="muted">暂无动态</div>`}</div>
        ${p.opps.length ? `<h4>项目机会点</h4>${p.opps.map(o => `<div class="mini-list"><div class="it"><span>${esc(o.customer)} · ${esc(o.product || "")} · ${esc(o.stage || "")}</span><span class="num-r">${esc(o.amount_text || "")} · ${esc(o.bid_text || "")}</span></div></div>`).join("")}` : ""}`;
    },
    table(p) {
      const t = p.table;
      const F = [["合作历史备注", t.history], ["企业年营收/亿", t.revenue], ["业务覆盖区域", t.regions], ["业务覆盖行业", t.industries], ["Top5客户", t.top5],
        ["服务器年销售规模/亿", t.server_scale], ["主要合作厂商身份及合作规模情况", t.vendors], ["ISV软件解决方案能力", t.isv], ["关注合作重点", t.focus]];
      const source = p.rows.map(r => `<a class="pt-source" href="${esc(mapLink(r))}">${esc(r.sheet)} · 第 ${r.line} 行${r.category ? " · " + esc(r.category) : ""} ↗</a>`).join("");
      return `<h4>原表信息 <span>共 ${p.rows.length} 行，点击行号可核对原表</span></h4>
        <div class="pt-source-list">${source}</div>
        <div class="ftable">${F.map(([k, v]) => `<div>${esc(k)}</div><div class="${v ? "" : "empty-v"}">${esc(v || "未填")}</div>`).join("")}</div>`;
    },
  };
  function drawChart(panel, p) {
    const el = panel.querySelector('[data-chart="monthly"]');
    if (!el || !window.echarts) return;
    const T = XF.readTheme(), b = p.business;
    const c = profileChart = echarts.init(el);
    const base = XF.baseOption(T);
    c.setOption(Object.assign(base, {
      grid: { left: 4, right: 8, top: 10, bottom: 2, containLabel: true }, tooltip: Object.assign(base.tooltip, { trigger: "axis", valueFormatter: v => money(v) }),
      xAxis: XF.catAxis(T, { data: b.months.map(m => +m.slice(4) + "月"), axisLabel: { color: T.text3, fontSize: 10 } }),
      yAxis: XF.valAxis(T, { splitNumber: 3, axisLabel: { color: T.text3, fontSize: 10, formatter: v => money(v).replace(" ", ""), hideOverlap: true } }),
      series: [{ type: "bar", data: b.monthly, barMaxWidth: 16, itemStyle: { color: tone("ice"), borderRadius: [2, 2, 0, 0] } }],
    }));
    profileObserver = new ResizeObserver(() => { if (!c.isDisposed()) c.resize(); }); profileObserver.observe(el);
  }
  function openPartner(pid, opts = {}) {
    mountDrawer();
    dTrigger = opts.trigger || document.activeElement;
    onChanged = opts.onChange || null;
    dTab = opts.tab || "relation";
    drawer.classList.remove("hidden");
    document.documentElement.classList.add("pd-lock");
    loadPartner(pid);
  }
  window.addEventListener("xf:theme", () => { if (drawer && !drawer.classList.contains("hidden")) paintTab(); });
  function close() {
    if (!drawer) return;
    profileSerial++; disposeChart(); pdata = null;
    drawer.classList.add("hidden");
    if (!document.querySelector(".pd:not(.ptd):not(.hidden)")) document.documentElement.classList.remove("pd-lock");
    if (dTrigger && document.contains(dTrigger)) dTrigger.focus();
  }
  /** 区域里所有 data-pid 的元素点一下打开伙伴画像；data-emp 的打开人员画像 */
  function bind(root, onChange) {
    root.addEventListener("click", e => {
      const t = e.target.closest("[data-pid]");
      if (!t || !root.contains(t) || t.closest(".pd") || e.target.closest("[data-emp]")) return;
      e.preventDefault();
      openPartner(t.dataset.pid, { trigger: t, tab: t.closest("[data-tab]")?.dataset.tab, onChange });
    });
    HRUI.bindWho(root);
  }

  // ---------------------------------------------------------------- 快捷录入：一句话 → 预览 → 保存
  let qi = null, qState = null, qSerial = 0, saving = false;
  const EXAMPLES = ["10月28日 王辉涵拜访凯峰总经理林振华，沟通安平项目，对方关注返点和授权", "11月3日 和旻华系统集成一起联合拜访峻达市大数据局，推动 AI 服务器测试",
    "补充：澜华系统集成 销售总监 魏峰，负责政府行业，电话 138****0001"];
  function mountInput() {
    if (qi) return;
    qi = document.createElement("div");
    qi.className = "qi hidden";
    qi.innerHTML = `<div class="qi-mask" data-q="close"></div><section class="qi-dlg" role="dialog" aria-modal="true" aria-labelledby="qi-t">
      <h3 id="qi-t">快捷录入</h3>
      <div class="hint">写下时间、伙伴和见面聊了什么。整理后可修改，确认才会保存到当前台账。</div>
      <textarea id="qi-text" maxlength="500" aria-label="动作或人物原文" placeholder="例如，11月3日，与某公司一起拜访客户，讨论下月测试安排"></textarea>
      <div class="qi-eg" aria-label="示例">${EXAMPLES.map((x, i) => `<button type="button" data-eg="${i}">${esc(x.length > 26 ? x.slice(0, 26) + "…" : x)}</button>`).join("")}</div>
      <div class="qi-body" aria-live="polite"></div>
      <div class="qi-err" role="alert"></div>
      <div class="qi-act"><button type="button" class="btn" data-q="parse">整理</button><span class="spacer"></span>
        <button type="button" class="btn ghost" data-q="close">取消</button><button type="button" class="btn primary" data-q="save" disabled>确认保存</button></div></section>`;
    document.body.appendChild(qi);
    qi.querySelector("#qi-text").addEventListener("input", invalidate);
    qi.addEventListener("click", e => {
      if (saving) return;
      if (qState && e.target.closest("[data-add]")) {
        qState.theirs.push({name:"", title:"", level:"未标注"});
        paintPreview();
        qi.querySelector(`[data-t="${qState.theirs.length - 1}"][data-f="name"]`).focus();
        return;
      }
      const a = e.target.closest("[data-q]")?.dataset.q;
      if (a === "close") closeInput();
      if (a === "parse") parse();
      if (a === "save") save();
      const eg = e.target.closest("[data-eg]");
      if (eg) { qi.querySelector("#qi-text").value = EXAMPLES[+eg.dataset.eg]; parse(); }
      const rm = e.target.closest("[data-rm]");
      if (rm) { qState.ours.splice(+rm.dataset.rm, 1); paintPreview(); }
      const rt = e.target.closest("[data-rmt]");
      if (rt) { qState.theirs.splice(+rt.dataset.rmt, 1); paintPreview(); }
    });
    qi.addEventListener("keydown", e => {
      if (e.key === "Tab") {
        const items = [...qi.querySelectorAll("button:not([disabled]), input, textarea, select")].filter(x => x.offsetParent !== null);
        const first = items[0], last = items[items.length-1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeInput(); }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); qState ? save() : parse(); }
    });
  }
  let qOpts = {}, qTrigger = null;
  function openInput(opts = {}) {
    mountInput();
    qOpts = opts; invalidate(); qTrigger = document.activeElement;
    const examples = qi.querySelector(".qi-eg");
    examples.hidden = true;
    getMeta().then(m => { examples.hidden = m.source !== "demo" || !!qOpts.pid; }).catch(failure);
    qi.classList.remove("hidden");
    qi.querySelector(".qi-body").innerHTML = "";
    qi.querySelector(".qi-err").textContent = "";
    qi.querySelector('[data-q="save"]').disabled = true;
    const ta = qi.querySelector("#qi-text");
    ta.value = opts.text || "";
    ta.focus();
  }
  function invalidate() {
    qSerial++; qState = null;
    qi.querySelector('[data-q="save"]').disabled = true;
    qi.querySelector(".qi-body").replaceChildren();
    qi.querySelector(".qi-err").textContent = "";
  }
  function closeInput() { if (saving) return; invalidate(); qi.classList.add("hidden"); if (qTrigger && document.contains(qTrigger)) qTrigger.focus(); }
  async function parse() {
    if (saving) return;
    invalidate();
    const serial = qSerial;
    const text = qi.querySelector("#qi-text").value.trim();
    const err = qi.querySelector(".qi-err");
    err.textContent = "";
    if (text.length < 4) { err.textContent = "请写一句完整的话"; return; }
    qi.querySelector(".qi-body").innerHTML = `<div class="skel" style="height:150px"></div>`;
    try {
      const r = await post("parse", { text, pid: qOpts.pid || undefined });
      const meta = await getMeta();
      if (serial !== qSerial) return;
      if (r.revision !== meta.revision) throw new Error("伙伴台账已切换，请刷新后再试");
      const contact = /^补充|^新增|电话|手机/.test(text) && !/拜访|对标|培训|活动|对接|解读/.test(text);
      qState = Object.assign(r, { mode: contact ? "contact" : "action", meta });
      paintPreview();
    } catch (e2) { if (serial !== qSerial) return; qi.querySelector(".qi-body").innerHTML = ""; err.textContent = e2.message || "整理失败，请重试"; }
  }
  function paintPreview() {
    const s = qState, m = s.meta;
    const opts = m.partners.map(p => `<option value="${esc(p.pid)}"${p.pid === s.pid ? " selected" : ""}>${esc(p.name)}${p.code ? " · " + esc(p.code) : ""}${p.pool === "战核" ? "（战核）" : ""}</option>`).join("");
    const cands = s.candidates.length > 1 ? `<span class="muted" style="font-size:12px">也可能是：${s.candidates.slice(1, 3).map(c => `<button type="button" class="lnk" data-cand="${esc(c.pid)}">${esc(c.name)}</button>`).join("、")}</span>` : "";
    const otherOwners = m.owners.filter(owner => !s.ours.some(p => p.emp_id === owner.emp_id));
    const ourOptions = otherOwners.length && s.ours.length < 20 ? `<select class="select" id="qi-add-owner" aria-label="添加我方参与人">
      <option value="">＋ 选择我方参与人</option>${otherOwners.map(o=>`<option value="${esc(o.emp_id)}">${esc(o.name)} · ${esc(o.emp_id)}</option>`).join("")}</select>` : "";
    const theirRows = s.theirs.map((t, i) => `<div class="their"><input class="input" data-t="${i}" data-f="name" value="${esc(t.name)}" aria-label="姓名">
        <input class="input" data-t="${i}" data-f="title" value="${esc(t.title || "")}" placeholder="职务" aria-label="职务">
        <select class="select" data-t="${i}" data-f="level" aria-label="层级">${["高层", "中层", "接口人", "未标注"].map(l => `<option${l === t.level ? " selected" : ""}>${l}</option>`).join("")}</select>
        <span>${t.known ? `<span class="muted" style="font-size:11px">已有</span>` : `<span class="new">新人物</span>`} <button type="button" class="lnk" data-rmt="${i}" aria-label="移除">移除</button></span></div>`).join("");
    qi.querySelector(".qi-body").innerHTML = `<div class="qi-prev">
      <label>记成</label><div class="row"><div class="seg" role="radiogroup" aria-label="记成"><button type="button" class="${s.mode === "action" ? "on" : ""}" data-mode="action" role="radio" aria-checked="${s.mode === "action"}">一次关键动作</button><button type="button" class="${s.mode === "contact" ? "on" : ""}" data-mode="contact" role="radio" aria-checked="${s.mode === "contact"}">补充关键人物</button></div></div>
      <label for="qi-pid">伙伴</label><div class="row"><select class="select" id="qi-pid" style="max-width:280px">${s.pid ? "" : `<option value="">请选择伙伴</option>`}${opts}</select>${cands}</div>
      ${s.mode === "action" ? `<label for="qi-kind">动作</label><div class="row"><select class="select" id="qi-kind">${s.kinds.map(k => `<option value="${k.key}"${k.key === s.kind ? " selected" : ""}>${esc(k.label)}</option>`).join("")}</select>
        <input class="input" id="qi-date" type="date" value="${esc(s.date)}" style="width:150px" aria-label="日期"></div>
      <label>我方</label><div class="row">${s.ours.map((o, i) => `<span class="who-chip">${esc(o.name)}<span class="muted" style="font-size:11px">${esc(o.team || "")}</span><button type="button" data-rm="${i}" aria-label="移除">×</button></span>`).join("") || `<span class="muted" style="font-size:12px">${s.explicit_ours ? "文中指定了工号，未确认人员时只记录伙伴动作" : m.owners.length ? "未指定时，按该伙伴的负责人记" : "暂未关联负责人，可在人员台账补齐工号"}</span>`}${ourOptions}</div>` : ""}
      <label>${s.mode === "action" ? "对方" : "人物"}</label><div style="display:grid;gap:6px">${theirRows}
        ${s.theirs.length < (s.mode === "contact" ? 1 : 20) ? '<button type="button" class="lnk" style="justify-self:start" data-add>＋ 添加人物</button>' : ""}</div>
      <label for="qi-note">关注点</label><div class="row" style="width:100%"><input class="input" id="qi-note" value="${esc(s.note || "")}" placeholder="对方关注什么（可选）" style="flex:1;min-width:0">${s.tags.map(t => `<span class="tag2">${esc(t)}</span>`).join("")}</div>
      </div>${s.warnings.length ? `<div class="qi-warn">${s.warnings.map(esc).join("；")}</div>` : ""}`;
    const b = qi.querySelector(".qi-body");
    b.querySelector("#qi-add-owner")?.addEventListener("change", e => {
      const added = otherOwners.find(o=>o.emp_id === e.target.value);
      if (added) { s.ours.push(added); paintPreview(); qi.querySelector("#qi-add-owner")?.focus(); }
    });
    b.querySelector("#qi-pid").addEventListener("change", e => { s.pid = e.target.value; });
    b.querySelector("#qi-kind")?.addEventListener("change", e => { s.kind = e.target.value; });
    b.querySelector("#qi-date")?.addEventListener("change", e => { s.date = e.target.value; });
    b.querySelector("#qi-note").addEventListener("input", e => { s.note = e.target.value; });
    b.querySelectorAll("[data-t]").forEach(inp => inp.addEventListener("input", e => { s.theirs[+e.target.dataset.t][e.target.dataset.f] = e.target.value; }));
    b.querySelectorAll("[data-mode]").forEach(x => x.addEventListener("click", () => { s.mode = x.dataset.mode; paintPreview(); }));
    b.querySelectorAll("[data-cand]").forEach(x => x.addEventListener("click", () => { s.pid = x.dataset.cand; paintPreview(); }));
    qi.querySelector('[data-q="save"]').disabled = false;
  }
  async function save() {
    const s = qState, err = qi.querySelector(".qi-err");
    if (!s || saving) return;
    err.textContent = "";
    if (!s.pid) { err.textContent = "请先选一家伙伴"; return; }
    const btn = qi.querySelector('[data-q="save"]');
    if (s.mode === "contact" && s.theirs.length !== 1) { err.textContent = "请保留一位需要补充的关键人物"; return; }
    saving = true; btn.disabled = true; qi.querySelector("#qi-text").readOnly = true;
    try {
      let r;
      if (s.mode === "contact") {
        const t = s.theirs[0];
        const phone = (s.text.match(/1\d{2}[*\d]{4}\d{4}/) || [""])[0];
        r = await post("save", { base: s.base, kind: "contact", pid: s.pid, name: t.name, title: t.title, level: t.level, phone, note: s.note, text: s.text });
      } else {
        r = await post("save", { base: s.base, kind: s.kind, pid: s.pid, date: s.date, ours: s.ours.map(o => o.emp_id), theirs: s.theirs, note: s.note, text: s.text });
      }
      const refresh = qOpts.onSaved;
      saving = false; closeInput();
      toast("已保存到当前伙伴台账", async () => { await post("revoke", { id: r.id }); toast("已撤销"); refresh?.(); });
      refresh?.();
    } catch (e2) { err.textContent = e2.message || "保存失败，请重试"; btn.disabled = false; }
    finally { saving = false; qi.querySelector("#qi-text").readOnly = false; }
  }

  window.PT = { api, post, getMeta, money, yoy, md, mdShort, ago, pct, rs, tier, pool, lv, flag, dot7, idx, who, pname, statusSeg, legend, empty, toast, failure, filterNote, table,
    KINDS, FIVE, STATUSES, TIER_LABEL, tone, openPartner, closePartner: close, bind, openInput, revealSelection };
})();
