/* 人力资源 2.0 公共组件，挂在 window.HRUI：
 *   格式化（万元 / 亿元 / 百分比）、状态标签、KPI 卡（迷你趋势 + 虚线目标）、子弹图、
 *   可编辑数字（带来源标记，点开改值 / 恢复系统值）、六维雷达图（SVG）、人员全貌、人员画像抽屉。
 * 任何人力页面里带 data-emp 的元素，点一下都会打开这个人的画像抽屉（HRUI.bindWho）。
 */
(function () {
  "use strict";
  const { esc } = XF;

  // ---------------------------------------------------------------- 格式化
  const wan = (v, d) => {   // 输入单位：万元
    if (v == null || isNaN(v)) return "—";
    const a = Math.abs(v);
    if (a >= 1e4) return (v / 1e4).toFixed(d ?? (a >= 1e5 ? 1 : 2)) + " 亿";
    return Math.round(v).toLocaleString("zh-CN") + " 万";
  };
  const wanNum = v => (v == null || isNaN(v) ? "—" : Math.round(v).toLocaleString("zh-CN"));
  const pct = (v, d = 0) => (v == null || !isFinite(v) ? "—" : (v * 100).toFixed(d) + "%");
  const int = v => (v == null ? "—" : Math.round(v).toLocaleString("zh-CN"));
  const one = (v, d = 1) => (v == null ? "—" : (+v).toFixed(d));
  /** 相对目标的偏差：▲ +5% / ▼ −11%（不只靠颜色） */
  const dev = (r, d = 0) => (r == null || !isFinite(r) ? "" : `${r >= 0 ? "▲ +" : "▼ −"}${Math.abs(r * 100).toFixed(d)}%`);
  const statusOf = (att, good = 1, watch = 0.9) => {
    if (att == null) return "neutral";
    const a = Math.round(att * 100) / 100;
    return a >= good ? "good" : a >= watch ? "watch" : "risk";
  };
  const STATUS_TEXT = { good: "达成", watch: "关注", risk: "落后", neutral: "—" };
  const chip = (status, text) => `<span class="st st-${status || "neutral"}">${text}</span>`;
  const attChip = att => (att == null ? `<span class="muted">—</span>` : chip(statusOf(att), `${pct(att)} ${att >= 0.995 ? "▲" : "▼"}`));

  // ---------------------------------------------------------------- 迷你图
  function spark(values, { status = "", target = null, w = 88, h = 26 } = {}) {
    const vs = (values || []).map(v => (v == null ? null : +v));
    const real = vs.filter(v => v != null);
    if (real.length < 2) return "";
    let lo = Math.min(...real, target ?? Infinity), hi = Math.max(...real, target ?? -Infinity);
    if (hi === lo) { hi += 1; lo -= 1; }
    const x = i => (i / (vs.length - 1)) * (w - 4) + 2, y = v => h - 3 - ((v - lo) / (hi - lo)) * (h - 6);
    const pts = vs.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(" ");
    const li = vs.length - 1 - [...vs].reverse().findIndex(v => v != null);
    const tg = target != null ? `<line class="tg" x1="2" x2="${w - 2}" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}"/>` : "";
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true">${tg}<polyline class="ln ${status}" points="${pts}"/>
      <circle class="end" cx="${x(li).toFixed(1)}" cy="${y(vs[li]).toFixed(1)}" r="2.6" fill="currentColor" style="color:var(--${status === "good" ? "ok" : status === "watch" ? "watch" : status === "risk" ? "risk" : "ink-2"})"/></svg>`;
  }
  function bullet(value, target, status = "") {
    if (value == null || !target) return "";
    const max = Math.max(value, target) * 1.12;
    return `<span class="bullet" aria-hidden="true"><i class="${status}" style="width:${Math.min(100, (value / max) * 100).toFixed(1)}%"></i><b style="left:${((target / max) * 100).toFixed(1)}%"></b></span>`;
  }
  function kpiCard(k) {
    const st = k.status || "neutral";
    const d = k.delta != null ? chip(st, dev(k.delta)) : (st !== "neutral" ? chip(st, STATUS_TEXT[st]) : "");
    return `<div class="card k2" data-kpi="${esc(k.key)}">
      <div class="k-label"><span title="${esc(k.label)}">${esc(k.label)}</span>${d}</div>
      <div class="k-num">${esc(k.value)}${k.unit ? `<small>${esc(k.unit)}</small>` : ""}</div>
      <div class="k-foot"><span class="k-sub" title="${esc(k.sub || "")}">${esc(k.sub || "")}</span>${spark(k.spark, { status: st === "neutral" ? "" : st, target: k.target })}</div></div>`;
  }

  // ---------------------------------------------------------------- 来源标记
  const SRC = { system: "系统", manual: "手工", import: "表格导入", crawl: "系统采集", revert: "撤销", mixed: "含人工调整", person: "含个人调整", team: "团队口径" };
  const srcBadge = s => (s && s !== "system" ? `<span class="src-badge ${esc(s)}">${esc(SRC[s] || s)}</span>` : "");
  const legend = () => `<span class="src-legend"><span class="src-badge">系统值</span><span class="src-badge import">表格 / 采集</span><span class="src-badge manual">手工调整</span></span>`;

  /** 可编辑数字。opts：{scope, key | position+lines, field, src, unit, label, text, hint} */
  function ev(text, o) {
    const data = Object.entries({ scope: o.scope, key: o.key, field: o.field, position: o.position, lines: o.lines ? o.lines.join("|") : null,
      unit: o.unit, label: o.label, value: o.value, src: o.src || "system", hint: o.hint })
      .filter(([, v]) => v != null && v !== "").map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ");
    return `<button type="button" class="ev src-${esc(o.src || "system")}" ${data} aria-label="${esc(`${o.label || "数值"} ${text}，来源：${SRC[o.src] || "系统"}，点击修改`)}">${text}</button>`;
  }

  let pop = null, popTrigger = null, off = null;
  function closePop() { if (pop) { document.removeEventListener("click", off); pop.remove(); pop = null; document.removeEventListener("keydown", popKey, true); if (popTrigger && document.contains(popTrigger)) popTrigger.focus(); } }
  function popKey(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePop(); } }
  /** 绑定一个区域里所有可编辑数字；onSaved(body) 在保存后调用（页面据此重新取数） */
  function bindEditors(root, onSaved) {
    root.addEventListener("click", e => {
      const b = e.target.closest(".ev");
      if (!b || !root.contains(b)) return;
      e.stopPropagation();
      openEditor(b, onSaved);
    });
  }
  async function openEditor(b, onSaved) {
    closePop();
    popTrigger = b;
    const ds = b.dataset;
    const lines = ds.lines ? ds.lines.split("|") : null;
    pop = document.createElement("div");
    pop.className = "ev-pop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", `修改${ds.label || ""}`);
    const activeEditor = pop;
    const multi = lines && lines.length > 1;
    pop.innerHTML = `<h4>${esc(ds.label || "修改")}</h4>
      <div class="ev-now">当前 <b>${esc(b.textContent.trim())}</b> · 来源 <b>${esc(SRC[ds.src] || "系统")}</b><span class="ev-who"></span></div>
      <label for="ev-v">新的值${ds.unit ? `（${esc(ds.unit)}）` : ""}</label>
      <div class="ev-in"><input class="input" id="ev-v" inputmode="decimal" autocomplete="off" value="${esc(ds.value ?? "")}"><span>${esc(ds.unit || "")}</span></div>
      <label for="ev-n">说明（可选）</label><textarea id="ev-n" maxlength="200" placeholder="例如：按 12 月经营会调整"></textarea>
      ${multi ? `<div class="ev-hint">当前视图包含 ${lines.length} 条 BP 线：按各线现有值的比例分摊，可在修订记录里整批撤销。</div>` : ""}
      ${ds.hint ? `<div class="ev-hint">${esc(ds.hint)}</div>` : ""}
      <div class="ev-err" role="alert"></div>
      <div class="ev-act"><button type="button" class="btn primary" data-a="save">保存</button>
        ${ds.src && !["system", "person"].includes(ds.src) ? `<button type="button" class="btn ghost" data-a="reset">恢复系统值</button>` : ""}
        <span class="spacer"></span><a class="btn ghost" href="hr-data.html?tab=history${ds.key ? "&key=" + encodeURIComponent(ds.key) : ""}">修订记录</a></div>`;
    document.body.appendChild(pop);
    const r = b.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + "px";
    pop.style.top = (r.bottom + ph + 12 < window.innerHeight ? r.bottom + 8 : Math.max(8, r.top - ph - 8)) + "px";
    const input = pop.querySelector("#ev-v"); input.focus(); input.select();
    document.addEventListener("keydown", popKey, true);
    if (ds.key && ds.src && ds.src !== "system") {   // 谁、什么时候改的、原值
      HR.api("edits", { scope: ds.scope, key: ds.key, field: ds.field, limit: 1 }).then(h => {
        const x = h.rows[0]; if (!x || pop !== activeEditor) return;
        const t = new Date(x.ts * 1000), p = n => String(n).padStart(2, "0");
        pop.querySelector(".ev-who").textContent = ` · ${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}` + (x.prev != null ? ` · 原值 ${(+x.prev).toLocaleString("zh-CN")}` : "") + (x.note ? ` · ${x.note}` : "");
      }).catch(() => {});
    }
    const save = async value => {
      const body = { scope: ds.scope, field: ds.field, value, note: pop.querySelector("#ev-n").value.trim() };
      if (ds.position) { body.position = ds.position; body.lines = lines || []; } else body.key = ds.key;
      pop.querySelectorAll("button").forEach(x => { x.disabled = true; });
      try {
        await HR.post("edit", body);
        const key = ds.key || ds.position; if (pop === activeEditor) closePop();
        await onSaved?.(body);
        const again = document.querySelector(`.ev[data-key="${CSS.escape(key)}"][data-field="${ds.field}"], .ev[data-position="${CSS.escape(key)}"][data-field="${ds.field}"]`);
        again?.classList.add("flash");
      } catch (err) {
        if (pop !== activeEditor) return;
        pop.querySelector(".ev-err").textContent = err.message || "保存没有成功，请重试";
        pop.querySelectorAll("button").forEach(x => { x.disabled = false; });
      }
    };
    pop.addEventListener("click", e => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a === "save") {
        const raw = input.value.trim().replace(/，/g, ",");
        const v = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,6})?$/.test(raw) ? raw.replace(/,/g, "") : "";
        if (v === "" || isNaN(+v) || +v < 0) { pop.querySelector(".ev-err").textContent = "请输入非负数，最多保留六位小数"; input.focus(); return; }
        save(+v);
      }
      if (a === "reset") save(null);
    });
    input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); pop.querySelector('[data-a="save"]').click(); } });
    off = e => { if (pop === activeEditor && !e.composedPath().includes(pop)) closePop(); };
    setTimeout(() => { if (pop === activeEditor) document.addEventListener("click", off); }, 0);
  }

  // ---------------------------------------------------------------- 六维雷达（SVG）
  // 相关的维度放相邻：业绩—客户，费用—投入，文化—成长
  const AXES = ["results", "customer", "efficiency", "diligence", "culture", "growth"];
  const AXIS_LABEL = { results: "业绩达成", customer: "客户经营", growth: "成长发展", diligence: "出勤记录", efficiency: "费用效率", culture: "团队协作" };
  let hatchId = 0;
  function radar(scores, { size = 300, mini = false, selected = null } = {}) {
    const n = AXES.length, c = size / 2, R = mini ? size / 2 - 2 : size / 2 - 46;
    const ang = i => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (i, v) => [c + Math.cos(ang(i)) * R * v / 100, c + Math.sin(ang(i)) * R * v / 100];
    const poly = vals => vals.map((v, i) => pt(i, v).map(x => x.toFixed(1)).join(",")).join(" ");
    const hid = `hatch${++hatchId}`;
    let s = `<svg class="radar${mini ? " mini" : ""}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(mini ? "六维画像缩略图" : "六维画像：" + AXES.map(k => `${AXIS_LABEL[k]} ${scores[k] ?? "数据不足"}`).join("，"))}">`;
    s += `<defs><pattern id="${hid}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="none"/><line x1="0" y1="0" x2="0" y2="6" stroke="var(--ink-3)" stroke-width="2"/></pattern></defs>`;
    if (!mini) [25, 50, 75, 100].forEach(v => { s += `<polygon class="ring${v === 50 ? " mid" : ""}" points="${poly(AXES.map(() => v))}"/>`; });
    else s += `<polygon class="ring" points="${poly(AXES.map(() => 100))}"/>`;
    AXES.forEach((k, i) => { const [x, y] = pt(i, 100); s += `<line class="spoke" x1="${c}" y1="${c}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; });
    // 数据不足的维度：画一个斜纹扇区，不按 0 分画
    AXES.forEach((k, i) => {
      if (scores[k] != null) return;
      const [x1, y1] = pt(i - 0.5, 100), [x2, y2] = pt(i + 0.5, 100);
      s += `<polygon class="na" style="fill:url(#${hid})" points="${c},${c} ${x1.toFixed(1)},${y1.toFixed(1)} ${pt(i, 100).map(v => v.toFixed(1)).join(",")} ${x2.toFixed(1)},${y2.toFixed(1)}" opacity=".7"/>`;
    });
    const vals = AXES.map(k => scores[k]);
    if (vals.some(v => v != null)) s += `<polygon class="peer" points="${poly(AXES.map(() => 50))}"/>`;
    if (vals.every(v => v != null)) s += `<polygon class="me" points="${poly(vals)}"/>`;
    if (!mini) {
      AXES.forEach((k, i) => {
        if (scores[k] == null) return;
        const [x, y] = pt(i, vals[i]); s += `<circle class="pt" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4"/>`;
      });
      AXES.forEach((k, i) => {
        const [x, y] = pt(i, 118), anchor = Math.abs(x - c) < 4 ? "middle" : x > c ? "start" : "end";
        const dy = y < c - 4 ? -4 : y > c + 4 ? 12 : 4;
        s += `<text class="lab${selected === k ? " on" : ""}" data-dim="${k}" x="${x.toFixed(1)}" y="${(y + dy - 7).toFixed(1)}" text-anchor="${anchor}">${AXIS_LABEL[k]}</text>`;
        s += scores[k] != null ? `<text class="val" x="${x.toFixed(1)}" y="${(y + dy + 8).toFixed(1)}" text-anchor="${anchor}">${scores[k]}</text>`
          : `<text class="na-t" x="${x.toFixed(1)}" y="${(y + dy + 8).toFixed(1)}" text-anchor="${anchor}">数据不足</text>`;
      });
    }
    return s + `</svg>`;
  }

  // ---------------------------------------------------------------- 头像
  const initials = name => esc((name || "?").slice(-2));
  function ava(name, scores, big) {
    return `<span class="ava${big ? " lg" : ""}" aria-hidden="true">${initials(name)}</span>`;
  }
  const topPct = p => (p == null ? "" : p >= 50 ? `同岗位前 ${Math.max(1, Math.round(100 - p))}%` : `同岗位后 ${Math.max(1, Math.round(p))}%`);

  // ---------------------------------------------------------------- 人员全貌（页面与抽屉共用）
  const charts = new WeakMap();
  function disposeCharts(el) { (charts.get(el) || []).forEach(c => c.dispose()); charts.set(el, []); }
  const BOX_TIER = { top: "hi", mid: "", low: "warn" };

  function renderProfile(el, p, opts = {}) {
    disposeCharts(el);
    const title = el.closest(".pd") ? "pd-title" : "pf-title";
    if (p.partner) {
      el.innerHTML = `<div class="pf"><div class="pf-head">${ava(p.name, {}, true)}<div><h2 id="${title}">${esc(p.name)}</h2>
        <div class="meta">${esc(p.dept)} · ${esc(p.position)} · 合作人员</div></div><div class="acts">${opts.actions || ""}</div></div>
        <div class="empty-pane">${esc(p.note)}</div></div>`;
      return;
    }
    const scores = Object.fromEntries(p.dims.map(d => [d.key, d.score]));
    const valid = p.dims.filter(d => d.score != null).length;
    const radarLegend = valid ? `${valid === AXES.length ? "实线" : "圆点"} 本人 · 虚线 同${p.peer.kind}第 50 分位` : "缺少记录或同组有效样本不足八人";
    const sel = opts.selected || null;
    const tags = [
      p.role === "干部" ? `<span class="tag2">${esc(p.cadre_title || "干部")}</span>` : "",
      p.box ? `<span class="tag2 ${BOX_TIER[p.box.tier]}">#${p.box.no} ${esc(p.box.name)}</span>` : "",
      ...p.tags.map(t => `<span class="tag2">${esc(t)}</span>`),
    ].join("");
    const meta = [p.emp_id, p.team && p.team !== p.dept ? `${p.dept} / ${p.team}` : p.dept,
      p.position, p.grade != null ? `${p.grade} 级` : null, p.tenure != null ? `司龄 ${one(p.tenure)} 年` : null,
      p.edu, p.manager ? `上级 ${p.manager.name}` : null].filter(Boolean);
    const measure = n => (+n).toLocaleString("zh-CN", {maximumFractionDigits: Math.abs(n) < 1 ? 3 : 1});
    const dimHtml = p.dims.map(d => `<button type="button" class="dim${sel === d.key ? " on" : ""}" data-dim="${d.key}" aria-pressed="${sel === d.key}">
      <div class="h"><b>${esc(d.label)}</b><span>${esc(d.source)}</span></div>
      <div class="s">${d.score != null ? `<strong>${d.score}</strong><em>同${esc(p.peer.kind)}分位</em>` : `<span class="na">数据不足</span>`}</div>
      <ul>${d.subs.slice(0, 3).map(sb => {
        const v = sb.display ?? (sb.value == null ? "—" : sb.unit && sb.unit.startsWith("/") ? `${(+sb.value).toFixed(1)} ${sb.unit}` : `${measure(sb.value)} ${sb.unit || ""}`.trim());
        const peer = sb.peer != null ? `<i>中位 ${measure(sb.peer)}</i>` : "";
        return `<li title="${esc(sb.label + " " + v + (sb.peer == null ? "" : " · 中位 " + sb.peer))}"><span>${esc(sb.label)}</span><b>${esc(v)}${peer}</b></li>`;
      }).join("")}</ul><div class="f">${esc(d.formula)}</div></button>`).join("");
    const g = p.goal;
    const tabs = [["goal", "目标与关键动作"], ["career", "履历与参培"], ["trend", "月度趋势"], ["culture", "考勤与文化"]];
    if (p.team_info) tabs.push(["team", "团队与继任"]);
    if (p.partner_work) tabs.push(["partner", "伙伴拓展"]);
    tabs.push(["source", "数据口径"]);
    const cur = opts.tab && tabs.some(t => t[0] === opts.tab) ? opts.tab : "goal";
    el.innerHTML = `<div class="pf">
      <div class="pf-head">${ava(p.name, scores, true)}
        <div style="min-width:0"><h2 id="${title}">${esc(p.name)}</h2><div class="meta" title="${esc(meta.join(" · "))}">${esc(meta.join(" · "))}</div>
          <div class="tags">${tags}</div></div>
        <div class="acts">${opts.actions || ""}</div></div>

      <div class="pf-top">
        <div class="radar-box">${radar(scores, { size: 300, selected: sel })}
          <div class="peer" title="${esc(`同${p.peer.kind} · ${p.peer.name} · 共 ${p.peer.n} 人。各项按有效记录计算。`)}">${esc(radarLegend)}</div>
          <div class="comp">综合 <b>${p.composite == null ? "待补" : p.composite + " 分"}</b> · 九宫格 ${p.box ? `#${p.box.no}` : "未入格"}（绩效 ${p.perf_score ?? "—"} · 潜力 ${p.potential ?? "—"}）</div></div>
        <div class="dims">${dimHtml}</div>
      </div>
      <div class="pf-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === cur}">${l}</button>`).join("")}</div>
      <div class="pf-panel" role="tabpanel"></div></div>`;
    const panel = el.querySelector(".pf-panel");
    const paint = tab => {
      disposeCharts(el);
      el.querySelectorAll(".pf-tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
      panel.innerHTML = PANELS[tab](p);
      panel.scrollTop = 0;
      if (tab === "trend") drawTrends(el, panel, p);
      if (opts.onEdit) bindPanelEditors(panel, opts.onEdit);
      opts.onTab?.(tab);
    };
    el.querySelector(".pf-tabs").addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) paint(b.dataset.tab); });
    el.querySelector(".pf-tabs").addEventListener("keydown", e => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      const bs = [...el.querySelectorAll(".pf-tabs button")], i = bs.indexOf(document.activeElement);
      if (i < 0) return;
      const nx = bs[(i + (e.key === "ArrowRight" ? 1 : bs.length - 1)) % bs.length]; nx.focus(); paint(nx.dataset.tab);
    });
    const pick = k => {
      const on = el.querySelector(`.dim[data-dim="${k}"]`)?.classList.contains("on") ? null : k;
      el.querySelectorAll(".dim").forEach(x => { x.classList.toggle("on", x.dataset.dim === on); x.setAttribute("aria-pressed", String(x.dataset.dim === on)); });
      el.querySelectorAll("svg.radar .lab").forEach(x => x.classList.toggle("on", x.dataset.dim === on));
      opts.onSelect?.(on);
    };
    el.querySelector(".dims").addEventListener("click", e => { const b = e.target.closest(".dim"); if (b) pick(b.dataset.dim); });
    el.querySelector("svg.radar").addEventListener("click", e => { const t = e.target.closest(".lab"); if (t) pick(t.dataset.dim); });
    paint(cur);
  }
  function bindPanelEditors(panel, onEdit) {
    if (panel.dataset.bound) return; panel.dataset.bound = "1";
    bindEditors(panel, onEdit);
  }
  const PANELS = {
    source(p) {
      const origin = p.origin || {};
      const line = [p.source === "demo" ? "虚构人员" : "自有台账", origin.file, origin.sheet !== origin.file ? origin.sheet : "", origin.row ? `第 ${origin.row} 行` : ""].filter(Boolean).join(" · ");
      return `<div class="hr-profile-note"><b>${esc(line)}</b>
        <p>当前人员信息来自在岗主表。月度记录、履历、参培和关键动作按工号关联。个人修订可在<a href="hr-data.html?tab=history&key=${encodeURIComponent(p.emp_id)}">修订记录</a>核对。</p>
        <p>六个维度按同岗位的有效分项计算百分位，岗位人数不足八人时改用同职位族。组内同值取平均位次，虚线为第 50 分位。任一分项有效样本不足八人、本人缺记录或入职未满三个月时，对应维度留空。全部维度完整才计算等权平均。</p>
        <p>潜力只取台账中的已确认评分。缺项不估算，九宫格用于复核，接替人由组织指定。</p></div>`;
    },
    goal(p) {
      const g = p.goal;
      let head;
      if (g.cadre) head = `<div class="goal"><div><div class="l">个人产出</div><div class="v">团队口径</div></div><div><div class="l">团队达成</div><div class="v">${p.team_info && p.team_info.attain != null ? attChip(p.team_info.attain) : "—"}</div></div><div><div class="l">${esc(p.team_info?.scope_label || "团队")}人数</div><div class="v">${p.team_info ? p.team_info.scope : "—"}</div></div><div><div class="l">关键动作</div><div class="v">${p.actions.length} 项</div></div></div>`;
      else if (g.support) head = `<div class="goal"><div><div class="l">岗位类型</div><div class="v">支撑岗位</div></div><div><div class="l">考核方式</div><div class="v" style="font-size:14px">计入团队人效</div></div><div><div class="l">关键动作</div><div class="v">${p.actions.length} 项</div></div><div><div class="l">已完成</div><div class="v">${p.actions.filter(a => a.status === "已完成").length} 项</div></div></div>`;
      else head = `<div class="goal">
          <div><div class="l">年度目标（${esc(p.metric || "产出")}）</div><div class="v">${ev(wan(g.target), { scope: "person", key: p.emp_id, field: "target", src: g.target_src, unit: "万元", label: `${p.name} · 年度目标`, value: g.target })}</div></div>
          <div><div class="l">进度目标（${esc(p.period.replace(/^\d+ 年 /, ""))}）</div><div class="v">${wan(g.progress_target)}</div></div>
          <div><div class="l">实际产出</div><div class="v">${ev(wan(g.output), { scope: "person", key: p.emp_id, field: "output_ytd", src: g.output_src, unit: "万元", label: `${p.name} · 实际产出（年初至今）`, value: g.output })}</div></div>
          <div><div class="l">进度达成</div><div class="v">${attChip(g.attain)}</div></div></div>`;
      const icon = { 已完成: "✓", 进行中: "◔", 延期: "!", 未开始: "○" };
      const cls = { 已完成: "good", 进行中: "neutral", 延期: "risk", 未开始: "neutral" };
      return head + `<div class="acts-list">${p.actions.map(a => `<div class="act"><span aria-hidden="true">${icon[a.status] || "·"}</span><span>${XF.tailNW(a.action)}${a.source ? ` <a class="tag2 hi" href="pt-relation.html?owner=${encodeURIComponent(p.emp_id)}" title="伙伴经营 · ${esc(p.partner_work?.as_of || "")}">${esc(a.source)}</a>` : ""}</span>
        <span class="due">${a.due ? "截止 " + esc(a.due.slice(5).replace("-", "/")) : "联动进度"}</span>${chip(cls[a.status] || "neutral", esc(a.status))}</div>`).join("") || `<div class="muted">暂无关键动作</div>`}</div>`;
    },
    career(p) {
      const evs = p.career.map(e => `<div class="tl ${esc(e.event)}"><div class="dt">${esc(e.date.slice(0, 7))}</div><div class="ev2">${esc(e.event)}</div><div class="dd">${esc(e.detail || "")}</div></div>`).join("");
      const t = p.training;
      return `<div class="timeline">${evs || `<div class="muted">暂无履历记录</div>`}</div>
        <div class="goal" style="margin-top:10px"><div><div class="l">${p.period.slice(0,4)} 年学时</div><div class="v">${one(t.hours, 0)}</div></div>
          <div><div class="l">参训课程</div><div class="v">${t.courses ?? "—"}</div></div><div><div class="l">认证</div><div class="v" style="font-size:14px">${esc(t.certs.join("、") || "暂无")}</div></div>
          <div><div class="l">司龄 / 工龄</div><div class="v">${one(p.tenure)} / ${one(p.work_years)} 年</div></div></div>
        <div class="acts-list">${t.recent.map(r => `<div class="act"><span aria-hidden="true">${r.passed ? "✓" : "○"}</span><span>${esc(r.course)}</span><span class="due">${esc(r.category)} · ${one(r.hours, 0)} 学时</span><span class="due">${esc(r.date)}</span></div>`).join("")}</div>`;
    },
    trend(p) {
      const blocks = [["output", `月度产出（万元）`], ["visits", "客户拜访（次）"], ["overtime", "加班（小时）"], ["expense", "报销（万元）"]];
      if (!blocks.some(([key]) => p.series[key]?.some(v => v != null))) return '<p class="muted">暂无月度记录。导入人员快照时可一并提供月度记录表。</p>';
      return `<div class="trend-grid">${blocks.map(([k, l]) => `<div><div class="muted" style="font-size:12px;margin-bottom:2px">${l}</div><div class="chart" data-series="${k}"></div></div>`).join("")}</div>`;
    },
    culture(p) {
      const a = p.attendance, rows = p.culture;
      return `<div class="goal"><div><div class="l">出勤率</div><div class="v">${a.rate != null ? pct(a.rate, 1) : "—"}</div></div>
          <div><div class="l">请假（天）</div><div class="v">${one(a.leave, 1)}</div></div><div><div class="l">月均加班（小时）</div><div class="v">${one(a.overtime, 0)}</div></div>
          <div><div class="l">月均出差（天）</div><div class="v">${one(a.trip, 1)}</div></div></div>
        <table class="data" style="margin-top:4px"><thead><tr><th>期间</th><th class="r">价值观评价</th><th class="r">敬业度</th><th class="r">360 协作</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${esc(r.period)}</td><td class="r">${one(r.values_score)}</td><td class="r">${one(r.engagement, 0)}</td><td class="r">${one(r.collab_360)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">暂无调研数据</td></tr>`}</tbody></table>`;
    },
    team(p) {
      const t = p.team_info;
      const succ = (list, title) => `<div><h5>${title}</h5>${list.length ? list.map(m => `<button type="button" data-emp="${esc(m.emp_id)}">${esc(m.name)}<span>${esc(m.position)} · ${m.grade == null ? "" : m.grade + " 级"}${m.box ? ` · #${({ 22: 9, 21: 8, 12: 7, 20: 6, 11: 5, "02": 4, 10: 3, "01": 2, "00": 1 })[m.box]}` : ""}</span></button>`).join("") : `<div class="muted" style="font-size:12px">暂无</div>`}</div>`;
      return `<div class="team-grid"><div class="goal" style="display:contents">
          <div><div class="l">直接下属</div><div class="v">${t.direct}</div></div><div><div class="l">${esc(t.scope_label)}目标达成</div><div class="v">${attChip(t.attain)}</div></div>
          <div><div class="l">${esc(t.scope_label)}敬业度</div><div class="v">${one(t.engagement, 0)}</div></div><div><div class="l">待补盘点</div><div class="v">${t.pending} 人</div></div></div></div>
        <div class="muted" style="font-size:12px;margin:-2px 0 8px">已入格　7–9 格 ${t.tiers.top} 人 · 4–6 格 ${t.tiers.mid} 人 · 1–3 格 ${t.tiers.low} 人</div>
        <div class="succ">${succ(t.successors.ready, "已登记接替人")}${succ(t.successors.soon, "已登记储备人")}</div>`;
    },
  };
  // 伙伴拓展（伙伴看板联动）：名下伙伴、对等关系、七项动作、名单命中
  const KINDS7 = ["业务对标", "高层拜访", "组织对接", "赋能培训", "联合拜访", "政策解读", "圈子活动"];
  const REL_CLS = { 活跃: "good", 在册: "neutral", 需重建: "watch", 断档: "risk", 空白: "neutral" };
  PANELS.partner = function (p) {
    const w = p.partner_work, a = w.actions;
    const kinds = KINDS7.map(k => `<div><div class="l">${k}</div><div class="v">${a.by_kind[k] || 0}</div></div>`).join("");
    const rows = w.owned.map(x => `<tr><td><a href="pt-relation.html?pid=${encodeURIComponent(x.pid)}">${esc(x.name)}</a>${x.core ? ' <span class="tag2 hi">战核</span>' : ""}</td>
      <td>${esc(x.tier || "未签约")}</td><td class="r">${x.index}</td><td>${chip(REL_CLS[x.hi] || "neutral", "高层" + esc(x.hi))}${x.single ? ' <span class="tag2 warn">单点</span>' : ""}</td>
      <td>${x.overdue.length ? `<span style="color:var(--risk)">${esc(x.overdue.slice(0, 3).join("、"))}${x.overdue.length > 3 ? " 等" : ""}</span>` : "—"}</td></tr>`).join("");
    const hits = w.hits.map(h => `<div class="act"><span aria-hidden="true">!</span><span>${esc(h.partner)}：${esc(h.scope + h.level)}名单，${esc(h.text)}</span><span></span>${chip(h.severity === "高" ? "risk" : "watch", h.severity === "高" ? "高" : "中")}</div>`).join("");
    const recent = a.recent.map(x => `<div class="act"><span aria-hidden="true">·</span><span>${esc(x.partner)} · ${esc(x.label)}：${XF.tailNW(x.text)}</span><span class="due">${esc((x.date || "").slice(5).replace("-", "/"))}</span><span></span></div>`).join("");
    return `<div class="goal"><div><div class="l">名下伙伴</div><div class="v">${w.owned.length} 家</div></div><div><div class="l">单点关系</div><div class="v">${w.single} 家</div></div>
        <div><div class="l">今年关键动作</div><div class="v">${a.ytd} 次</div></div><div><div class="l">近 90 天</div><div class="v">${a.d90} 次</div></div></div>
      <div class="goal" style="grid-template-columns:repeat(7,minmax(0,1fr))">${kinds}</div>
      ${hits ? `<div class="acts-list" style="margin-bottom:10px">${hits}</div>` : ""}
      ${rows ? `<table class="data dense"><thead><tr><th>名下伙伴</th><th>认证</th><th class="r">关系指数</th><th>高层关系</th><th>超期动作</th></tr></thead><tbody>${rows}</tbody></table>` : ""}
      <div class="acts-list" style="margin-top:10px">${recent || `<div class="muted">今年还没有伙伴拓展动作</div>`}</div>
      <p class="muted" style="font-size:12px;margin:8px 0 0">伙伴动作统计至 ${esc(w.as_of)}，单独展示。<a href="pt-relation.html?owner=${encodeURIComponent(p.emp_id)}">在伙伴看板里查看 ↗</a></p>`;
  };

  function drawTrends(el, panel, p) {
    const T = XF.readTheme(), list = [];
    panel.querySelectorAll("[data-series]").forEach(box => {
      const k = box.dataset.series, data = p.series[k] || [];
      if (!data.some(v => v != null)) {
        box.classList.add("hr-incomplete");
        box.textContent = "本期未提供月度记录";
        return;
      }
      const inst = echarts.init(box, null, { renderer: "canvas" });
      const base = XF.baseOption(T);
      inst.setOption(Object.assign(base, {
        grid: { left: 2, right: 6, top: 8, bottom: 2, containLabel: true },
        tooltip: Object.assign(base.tooltip, { trigger: "axis" }),
        xAxis: XF.catAxis(T, { data: p.months.map(m => +m.slice(4) + "月"), axisLabel: { color: T.text3, fontSize: 10, interval: 2 } }),
        yAxis: XF.valAxis(T, { splitNumber: 2, axisLabel: { color: T.text3, fontSize: 10, formatter: v => (+v).toLocaleString("zh-CN"), hideOverlap: true } }),
        series: [{ type: k === "output" || k === "expense" ? "bar" : "line", data, barMaxWidth: 10, smooth: true, symbol: "none",
          itemStyle: { color: T.dark ? "#cedcd1" : "#456255", borderRadius: [2, 2, 0, 0] }, lineStyle: { width: 2, color: T.dark ? "#a9d5c1" : "#1e594f" } }],
      }));
      list.push(inst);
    });
    charts.set(el, list);
  }

  // ---------------------------------------------------------------- 人员画像抽屉
  let drawerSequence = 0, drawer = null, dTrigger = null, dList = [], dIdx = -1, dOpts = {};
  function mountDrawer() {
    if (drawer) return;
    drawer = document.createElement("div");
    drawer.className = "pd hidden";
    drawer.innerHTML = `<div class="pd-mask" data-a="close"></div><section class="pd-panel" role="dialog" aria-modal="true" aria-labelledby="pd-title" tabindex="-1"><div class="pd-body" style="flex:1;min-height:0"></div></section>`;
    document.body.appendChild(drawer);
    drawer.addEventListener("click", e => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a === "close") closeDrawer();
      if (a === "prev" || a === "next") step(a === "next" ? 1 : -1);
      const who = e.target.closest("[data-emp]");
      if (who && drawer.contains(who) && !e.target.closest(".ev")) { e.preventDefault(); load(who.dataset.emp); }
    });
    document.addEventListener("keydown", e => {
      if (drawer.classList.contains("hidden") || pop) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeDrawer(); }
      if (e.key === "Tab") {
        const f = [...drawer.querySelectorAll('a[href], button:not([disabled]), input, textarea, [tabindex="0"]')].filter(x => x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === drawer.querySelector(".pd-panel"))) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
  }
  async function load(emp) {
    const body = drawer.querySelector(".pd-body");
    const ticket = ++drawerSequence;
    disposeCharts(body);
    body.innerHTML = `<div class="skel" style="height:56px;margin-bottom:12px"></div><div class="skel" style="height:300px"></div>`;
    try {
      const p = await HR.api("portrait", { emp });
      if (ticket !== drawerSequence) return;
      const nav = dList.length > 1 ? `<button type="button" class="btn" data-a="prev" aria-label="上一位" ${dIdx <= 0 ? "disabled" : ""}>←</button>
        <span class="muted" style="font-size:12px">${dIdx + 1} / ${dList.length}</span><button type="button" class="btn" data-a="next" aria-label="下一位" ${dIdx >= dList.length - 1 ? "disabled" : ""}>→</button>` : "";
      renderProfile(body, p, { actions: `${nav}<a class="btn" href="hr-people.html?emp=${encodeURIComponent(emp)}">完整画像</a><button type="button" class="pd-x" data-a="close" aria-label="关闭（Esc）" title="关闭（Esc）">×</button>`,
        onEdit: async () => { await load(emp); dOpts.onChange?.(); } });
      drawer.querySelector(".pd-panel").focus();
    } catch (err) {
      if (ticket !== drawerSequence) return;
      body.innerHTML = `<div class="err-box">画像暂时取不到<button type="button" class="btn" data-a="retry">重试</button><button type="button" class="pd-x" data-a="close" aria-label="关闭">×</button></div>`;
      body.querySelector('[data-a="retry"]').addEventListener("click", () => load(emp));
    }
  }
  function step(k) { if (dIdx + k < 0 || dIdx + k >= dList.length) return; dIdx += k; load(dList[dIdx]); }
  function openDrawer(emp, opts = {}) {
    mountDrawer();
    dTrigger = opts.trigger || document.activeElement; dOpts = opts;   // 关闭后焦点回到触发的那个名字
    dList = opts.list || [emp]; dIdx = Math.max(0, dList.indexOf(emp));
    drawer.classList.remove("hidden");
    document.documentElement.classList.add("pd-lock");
    load(emp);
  }
  function closeDrawer() {
    if (!drawer) return;
    drawerSequence++;
    disposeCharts(drawer.querySelector(".pd-body"));
    drawer.classList.add("hidden");
    document.documentElement.classList.remove("pd-lock");
    if (dTrigger && document.contains(dTrigger)) dTrigger.focus();
  }
  /** 任何带 data-emp 的元素点击后打开画像；listFn() 返回当前名单（用于抽屉里的上一位 / 下一位） */
  function bindWho(root, listFn, onChange) {
    root.addEventListener("click", e => {
      const w = e.target.closest("[data-emp]");
      if (!w || !root.contains(w) || e.target.closest(".ev")) return;
      e.preventDefault();
      openDrawer(w.dataset.emp, { list: listFn ? listFn() : null, onChange, trigger: w });
    });
  }
  const who = (emp, name) => `<button type="button" class="who" data-emp="${esc(emp)}">${esc(name)}</button>`;

  // ---------------------------------------------------------------- 状态块
  const skeleton = (h = 220) => `<div class="skel" style="height:${h}px"></div>`;
  const errorBox = (msg, id) => `<div class="err-box">${esc(msg || "数据暂时取不到")}<button type="button" class="btn" ${id ? `id="${id}"` : 'data-a="retry"'}>重试</button></div>`;

  window.HRUI = { wan, wanNum, pct, int, one, dev, statusOf, chip, attChip, spark, bullet, kpiCard, SRC, srcBadge, legend, ev, bindEditors,
    radar, ava, renderProfile, disposeCharts, openDrawer, closeDrawer, bindWho, who, skeleton, errorBox, topPct, AXES, AXIS_LABEL, STATUS_TEXT };
})();
