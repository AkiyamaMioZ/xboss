/* 人才盘点（一屏）：KPI + 九宫格 + 各部门人才梯队 + 选中范围的名单。
 * 完整名单（全部字段、搜索、导出）在「人员盘点表」页；这里只放大屏上要一眼看到的东西。
 * 服务端只按筛选返回人员清单，打分分格在前端（hr-talent.js）。 */
(async function () {
  const { fmt, esc, Charts, baseOption, catAxis, valAxis } = XF;
  const TL = HR.talent, V = TL.view;
  const metaP = HR.getMeta();
  XF.renderNav("hr-review.html", { app: "hr", meta: metaP });
  const meta = await metaP;
  const periods = meta.perf_periods.slice().sort((a, b) => a.order - b.order);

  let filters = HR.filtersFromURL(meta);
  const bar = HR.filterBar(document.getElementById("filters"), meta, filters, f => { filters = f; load(); });

  let data = { rows: [], potReady: false };
  const initial = new URLSearchParams(location.search);
  const focus = { box: Object.hasOwn(TL.BOXES, initial.get("box")) ? initial.get("box") : null,
                  tier: Object.hasOwn(TL.TIERS, initial.get("tier")) ? initial.get("tier") : null, dept: null };   // 页内聚焦：决定右下名单显示谁

  // ---------------- KPI ----------------
  function renderKpis() {
    const formal = data.rows.filter(r => r.emp_type === "正式"), boxed = formal.filter(r => r._box);
    const tierN = t => boxed.filter(r => TL.BOXES[r._box].tier === t).length;
    const notRated = {}; formal.filter(r => !r._box).forEach(r => { notRated[r._why] = (notRated[r._why] || 0) + 1; });
    const cards = [
      ["盘点人数", "Reviewed", `${boxed.length}<small>人</small>`, `正式员工 ${formal.length} 人，入格 ${fmt.pct(HR.ratio(boxed.length, formal.length))}`, "", true],
      [TL.TIERS.top, "7–9", `${tierN("top")}<small>人</small>`, `占入格 ${fmt.pct(HR.ratio(tierN("top"), boxed.length))} · 7/8/9 格`, "top"],
      [TL.TIERS.mid, "4–6", `${tierN("mid")}<small>人</small>`, `占入格 ${fmt.pct(HR.ratio(tierN("mid"), boxed.length))} · 4/5/6 格`, "mid"],
      [TL.TIERS.low, "1–3", `${tierN("low")}<small>人</small>`, `占入格 ${fmt.pct(HR.ratio(tierN("low"), boxed.length))} · 1/2/3 格`, "low"],
      ["未入格", "Not Rated", `${formal.length - boxed.length}<small>人</small>`, Object.entries(notRated).map(([k, v]) => `${k} ${v}`).join(" · ") || (formal.length ? "全部入格" : "暂无正式员工"), "none"],
    ];
    document.getElementById("kpis").innerHTML = cards.map(([l, e, v, s, tier, primary]) =>
      `<div class="card kpi ${primary ? "primary" : ""} ${tier ? "mod" : ""}" ${tier ? `data-tier="${tier}" title="查看${l}名单"` : ""}>
        <div class="k-top"><span class="k-label">${l}</span><span class="eyebrow">${e}</span></div>
        <div class="k-value num">${v}</div><div class="k-delta">${esc(s)}</div></div>`).join("");
  }
  document.getElementById("kpis").addEventListener("click", e => {
    const k = e.target.closest("[data-tier]"); if (!k) return;
    if (k.dataset.tier === "none") { location.href = "hr-roster.html?" + XF.toQuery({...filters, tier:"none"}); return; }
    setFocus({ tier: focus.tier === k.dataset.tier && !focus.dept ? null : k.dataset.tier });
  });

  // ---------------- 九宫格 ----------------
  const nbBox = document.getElementById("ninebox");
  const lv = ["低", "中", "高"];
  function renderNineBox() {
    const boxed = data.rows.filter(r => r._box);
    let cells = "";
    if (!boxed.length) {
      cells = `<div class="nb-empty"><div>${!data.rows.some(r => r.emp_type === "正式") ? "当前范围没有正式员工。" : data.potReady ? "还没有绩效与潜力分同时齐全的记录。" : "当前范围没有已确认的潜力分。"}<br>
        <a href="hr-roster.html?${XF.toQuery({...filters,tier:"none"})}">查看未入格人员</a> · <a href="sources.html#hr">接入人员台账</a></div></div>`;
    } else {
      for (const pot of [2, 1, 0]) for (const perf of [0, 1, 2]) {
        const key = `${pot}${perf}`, b = TL.BOXES[key];
        const list = boxed.filter(r => r._box === key).sort((x, y) => (y._perf + y._pot) - (x._perf + x._pot));
        const dim = (focus.box && focus.box !== key) || (focus.tier && focus.tier !== b.tier);
        cells += `<button type="button" aria-pressed="${focus.box === key}" class="nb-cell ${b.tier} ${focus.box === key ? "on" : ""} ${dim ? "dim" : ""}" data-box="${key}"
            title="${esc(`#${b.no} ${b.name}：潜力${lv[pot]} · 绩效${lv[perf]}\n建议：${b.act}`)}">
          <div class="nb-top"><span class="nb-no">#${b.no}</span><span class="nb-name">${b.name}</span>
            <span class="nb-cnt">${list.length}<small>${fmt.pct(HR.ratio(list.length, boxed.length), 0)}</small></span></div>
          <div class="nb-act">${esc(b.act)}</div>
          <div class="nb-people" data-total="${list.length}">${list.slice(0, 48).map(r => `<span title="${esc(r.dept)} · ${esc(r.position || "")}">${esc(r.name)}</span>`).join("")}</div></button>`;
      }
    }
    nbBox.innerHTML = `<div class="nb">
      <div class="nb-axis-y">潜力 →</div>
      <div class="nb-ylab"><span>高</span><span>中</span><span>低</span></div>
      <div class="nb-grid">${cells}</div>
      <div class="nb-xlab"><span>低</span><span>中</span><span>高</span></div>
      <div class="nb-axis-x">绩效 →</div></div>`;
    fitNames();
  }
  /** 人名标签按格子实际大小显示：放不下的收进“+N”，大屏多显示、小屏少显示 */
  function fitNames() {
    nbBox.querySelectorAll(".nb-people").forEach(box => {
      const total = +box.dataset.total;
      if (!box.clientHeight || (box.scrollHeight <= box.clientHeight + 1 && box.children.length === total)) return;
      const more = document.createElement("span"); more.className = "more"; box.appendChild(more);
      const chips = [...box.children].filter(c => c !== more); more.textContent = "+" + (total - chips.length);
      let shown = chips.length;
      while (shown > 0 && box.scrollHeight > box.clientHeight + 1) { chips[--shown].remove(); more.textContent = `+${total - shown}`; }
      more.textContent = `+${total - shown}`;
    });
  }
  let fitTimer;
  new ResizeObserver(() => { clearTimeout(fitTimer); fitTimer = setTimeout(renderNineBox, 120); }).observe(nbBox);
  nbBox.addEventListener("click", e => {
    const c = e.target.closest("[data-box]"); if (!c) return;
    setFocus({ box: focus.box === c.dataset.box ? null : c.dataset.box });
  });

  // ---------------- 各部门人才梯队（100% 堆叠条） ----------------
  const tierKeys = Object.keys(TL.TIERS);
  const tierChart = Charts.mount(document.getElementById("c-tier"), (T, rows) => {
    const depts = meta.options.dept.filter(d => rows.some(r => r.dept === d && r._box)).reverse();
    const color = { top: T.palette[2], mid: T.palette[1], low: T.palette[3] };
    const n = (d, t) => rows.filter(r => r.dept === d && r._box && (!t || TL.BOXES[r._box].tier === t)).length;
    const b = baseOption(T);
    return Object.assign(b, {
      grid: { left: 4, right: 21, top: 26, bottom: 0, containLabel: true },
      legend: Object.assign(b.legend, { top: 0, left: 0, itemWidth: 8, itemHeight: 8, textStyle: { color: T.text2, fontSize: 11 } }),
      tooltip: Object.assign(b.tooltip, { trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(127,127,127,.08)" } },
        formatter: ps => `<b>${esc(ps[0].axisValue)}</b>　入格 ${n(ps[0].axisValue)} 人<br>` +
          ps.map(p => `${p.marker}${p.seriesName}：${n(p.axisValue, tierKeys[p.seriesIndex])} 人（${fmt.pct(p.value)}）`).join("<br>") }),
      xAxis: valAxis(T, { max: 1, splitNumber: 2, axisLabel: { color: T.text3, fontSize: 11, formatter: v => fmt.pct(v, 0) } }),
      yAxis: catAxis(T, { data: depts, axisLabel: { color: T.text2, fontSize: 12 } }),
      series: tierKeys.map(t => ({ name: TL.TIERS[t], type: "bar", stack: "t", barMaxWidth: 22,
        data: depts.map(d => ({ value: HR.ratio(n(d, t), n(d)) || 0,
          itemStyle: { opacity: !focus.dept || (focus.dept === d && (!focus.tier || focus.tier === t)) ? 1 : 0.3 } })),
        itemStyle: { color: color[t], borderColor: T.surface, borderWidth: 1 },
        label: { show: true, color: "#fff", fontSize: 11, formatter: p => (p.value >= 0.1 ? fmt.pct(p.value, 0) : "") } })),
    });
  }, p => {
    const t = tierKeys[p.seriesIndex], same = focus.tier === t && focus.dept === p.name;
    setFocus(same ? {} : { tier: t, dept: p.name });
  });

  // ---------------- 名单（右下） ----------------
  function focusRows() {
    const f = focus;
    return data.rows.filter(r => r._box && (!f.box || r._box === f.box)
      && (!f.tier || TL.BOXES[r._box].tier === f.tier) && (!f.dept || r.dept === f.dept))
      .sort((a, b) => TL.BOXES[b._box].no - TL.BOXES[a._box].no || (b._perf + b._pot) - (a._perf + a._pot));
  }
  function focusLabel() {
    const parts = [];
    if (focus.dept) parts.push(focus.dept);
    if (focus.box) parts.push(`#${TL.BOXES[focus.box].no} ${TL.BOXES[focus.box].name}`);
    if (focus.tier) parts.push(TL.TIERS[focus.tier]);
    return parts.length ? parts.join(" · ") : "已入格";
  }
  function renderList() {
    const rows = focusRows(), active = !!(focus.box || focus.tier || focus.dept);
    document.getElementById("list-title").textContent = `${focusLabel()}名单`;
    document.getElementById("list-count").textContent = `${rows.length} 人${rows.length > 200 ? " · 列出前 200" : ""}`;
    document.getElementById("list-clear").classList.toggle("hidden", !active);
    document.getElementById("list").innerHTML = `<thead><tr><th>姓名</th><th>部门</th><th>岗位</th><th class="r">职级</th><th class="r">绩效</th><th class="r">潜力</th><th>九宫格</th></tr></thead>
      <tbody>${rows.slice(0,200).map(r => `<tr title="${esc(TL.BOXES[r._box].act)}"><td>${HRUI.who(r.emp_id, r.name)}</td><td>${esc(r.dept)}</td><td>${esc(r.position || "-")}</td>
        <td class="r">${esc(r.grade ?? "-")}</td><td class="r">${r._perf.toFixed(0)}</td><td class="r">${r._pot.toFixed(0)}</td><td>${V.box(r._box)}</td></tr>`).join("")
        || `<tr><td colspan="7" class="empty">当前没有符合条件的入格记录</td></tr>`}</tbody>`;
    const q = Object.assign({}, filters, focus.box ? { box: focus.box } : {}, focus.tier ? { tier: focus.tier } : {},
      focus.dept ? { dept: [focus.dept] } : {}, active ? {} : { tier: rows.length ? "rated" : "none" });
    document.getElementById("list-more").href = "hr-roster.html?" + XF.toQuery(q);
  }
  document.getElementById("list-clear").addEventListener("click", () => setFocus({}));

  function setFocus(f) {
    focus.box = f.box || null; focus.tier = f.tier || null; focus.dept = f.dept || null;
    XF.ops.replaceDetail("hr-review.html?" + XF.toQuery({...filters, box: focus.box, tier: focus.tier}));
    renderNineBox(); renderList();
    if (tierChart.data) tierChart.set(tierChart.data);
  }

  // ---------------- 口径说明（弹出层） ----------------
  const note = document.getElementById("note");
  function renderNote() {
    const g = Object.entries(TL.GRADE_POINTS).map(([k, v]) => `${k}=${v}`).join(" / ");
    note.innerHTML = `
      <p><b>绩效（横轴）</b>　${g}。从近到远，每期权重乘 ${TL.DECAY}，跳过未填期。低于 ${TL.PERF_CUTS[0]} 为低档，达到 ${TL.PERF_CUTS[1]} 为高档。</p>
      <p><b>潜力（纵轴）</b>　只使用台账已确认的潜力分。低于 ${TL.POT_CUTS[0]} 为低档，达到 ${TL.POT_CUTS[1]} 为高档。</p>
      <p>盘点仅包含正式员工，缺少绩效或潜力分会列入“未入格”。建议结合工作事实和本人意愿复核。</p>`;
  }
  document.getElementById("note-btn").addEventListener("click", e => { e.stopPropagation(); note.classList.toggle("hidden"); });
  document.addEventListener("click", e => { if (!note.contains(e.target)) note.classList.add("hidden"); });

  // ---------------- 全屏 / 加载 ----------------
  const fsBtn = document.getElementById("fullscreen");
  fsBtn.addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener("fullscreenchange", () => { fsBtn.textContent = document.fullscreenElement ? "退出全屏" : "全屏"; });

  let requestNumber = 0;
  async function load() {
    const current = ++requestNumber;
    document.getElementById("scope-text").textContent = HR.scopeText(meta, filters);
    document.getElementById("to-structure").href = "hr.html?" + XF.toQuery(filters);
    document.getElementById("to-roster").href = "hr-roster.html?" + XF.toQuery(filters);

    tierChart.loading(true);
    const res = await HR.api("people", filters);
    if (current !== requestNumber) return;
    data = TL.assess(res.rows, meta);
    renderKpis(); renderNote();
    const plot = document.getElementById("c-tier");
    plot.classList.toggle("hr-incomplete", !data.rows.some(r => r._box));
    plot.dataset.note = "绩效和潜力分都已填报的人员会计入梯队。";
    tierChart.set(data.rows); tierChart.loading(false);
    setFocus(focus);
  }
  window.addEventListener("popstate", () => { filters = HR.filtersFromURL(meta); bar.set(filters); load(); });

  // ---------- Agent 页面适配器（人力资源） ----------
  XF.agent.register("hr-review.html", {
    getState: () => Object.assign({}, filters, { focus }),
    async set_filters({ filters: f, mode }) {
      filters = mode === "replace" ? Object.assign({}, f) : Object.assign({}, filters, f);
      bar.set(filters);
      await load();
      return HR.scopeText(meta, filters);
    },
  });

  load().then(() => document.dispatchEvent(new CustomEvent("xf:ready")));
  HRUI.bindWho(document.getElementById("list"), () => focusRows().map(r => r.emp_id));   // 名单里点名字 → 人员画像
})();
