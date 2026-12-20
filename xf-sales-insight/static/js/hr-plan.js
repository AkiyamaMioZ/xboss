/* 战略到人：SP（洞察 / 预测 / 定位 / 目标）→ BP（按行业）→ 组织配置（HC）→ 个人目标与关键动作。
 * BP 线的年度目标、实际收入、HC 预算都可以直接点数字修改（保存为手工值，带来源标记，可在修订记录里撤销）。 */
(async function () {
  const { esc } = XF;
  const U = HRUI;
  const metaP = HR.getMeta();
  XF.renderNav("hr-plan.html", { app: "hr", meta: metaP });
  const sp = new URLSearchParams(location.search);
  let bg = sp.getAll("bg"), sel = sp.get("sel"), data = null;
  const msBg = XF.multiSelect(document.getElementById("f-bg"), { label: "事业群", options: (await metaP).options.bg, value: bg,
    onChange: v => { bg = v; sel = null; load(); } });
  document.getElementById("legend").innerHTML = U.legend();

  // ---------- 级联 ----------
  function renderCascade(flow) {
    document.getElementById("cascade").innerHTML = flow.map((f, i) => `<div class="cs grp-${f.step === "SP" ? "sp" : "bp"}">
      <div class="stp"><span>0${i + 1}</span><b>${esc(f.title)}</b></div>
      <div class="val" title="${esc(f.value)}">${esc(f.value)}</div>
      <div class="lab">${esc(i === 6 && f.sub ? "完成" : f.label)}<em>${esc(f.sub || "")}</em></div></div>`).join("");
  }

  // ---------- BP 线表 ----------
  const tbl = document.getElementById("tbl");
  /** “满编但落后 18%：先看打法和人效” → 结论 + 建议（笔记本屏只显示结论，悬停看全文） */
  const verdictHtml = t => { const i = t.indexOf("："); return i < 0 ? esc(t) : `<b class="vt">${esc(t.slice(0, i))}</b><span class="vd">：${esc(t.slice(i + 1))}</span>`; };
  function renderTable(lines) {
    tbl.innerHTML = `<thead><tr><th>业务线</th><th class="r">年度目标</th><th class="r">累计收入</th><th class="r">进度达成</th>
      <th class="r">编制预算</th><th class="r">在岗</th><th class="r">人均产出 / 预期</th><th>判断</th></tr></thead><tbody>${lines.map(s => {
      const gap = s.hc_gap;
      const gapChip = gap == null ? "" : gap > 0 ? `<span class="st st-watch">超 ${gap}</span>` : gap < 0 ? `<span class="st st-neutral">缺 ${-gap}</span>` : `<span class="st st-good">满编</span>`;
      const ph = s.per_head != null ? `${U.wanNum(s.per_head)} <span class="muted">/ ${U.wanNum(s.expected_per_head)}</span>` : `<span class="muted">—</span>`;
      return `<tr data-line="${esc(s.line)}" class="${s.line === sel ? "on" : sel ? "dim" : ""}">
        <td class="ln"><b>${esc(s.line)}</b><span>${esc(s.bg)}</span></td>
        <td class="r">${s.support ? '<span class="muted">—</span>' : U.ev(U.wan(s.target_rev), { scope: "line", key: s.line, field: "target_rev", src: s.target_src, unit: "万元", label: `${s.line} · 年度收入目标`, value: s.target_rev })}</td>
        <td class="r">${s.support ? '<span class="muted">—</span>' : U.ev(U.wan(s.actual_rev), { scope: "line", key: s.line, field: "actual_rev", src: s.actual_src, unit: "万元", label: `${s.line} · 实际收入（年初至今）`, value: s.actual_rev, hint: "演示版按同名经营单元汇总，自有台账只使用已确认的收入。" })}</td>
        <td class="r">${s.support ? '<span class="muted">—</span>' : `<div class="att">${U.attChip(s.attain)}${U.bullet(s.actual_rev, s.progress_target, U.statusOf(s.attain))}</div>`}</td>
        <td class="r">${U.ev(String(s.hc_plan ?? "—"), { scope: "line", key: s.line, field: "hc_plan", src: s.hc_src, unit: "人", label: `${s.line} · HC 预算（正式员工）`, value: s.hc_plan })}</td>
        <td class="r">${s.formal}${s.partners ? `<span class="muted"> +${s.partners}</span>` : ""} ${gapChip}</td>
        <td class="r tnum">${ph}</td>
        <td><span class="verdict" title="${esc(s.verdict.text)}"><span class="dot ${s.verdict.status}"></span>${verdictHtml(s.verdict.text)}</span></td></tr>`;
    }).join("")}</tbody>`;
  }
  tbl.addEventListener("click", e => {
    if (e.target.closest(".ev")) return;
    const tr = e.target.closest("tr[data-line]"); if (!tr) return;
    sel = tr.dataset.line === sel ? null : tr.dataset.line; load(true);
  });
  U.bindEditors(tbl, () => load(true));

  // ---------- 象限图 ----------
  const quad = XF.Charts.mount(document.getElementById("c-quad"), (T, lines) => {
    const pts = lines.filter(s => !s.support && s.attain != null && s.hc_plan);
    const col = { good: T.dark ? "#a9d5c1" : "#266454", watch: T.dark ? "#efbf7f" : "#9e661e", risk: T.dark ? "#ff9b80" : "#b9402c", neutral: T.text3 };
    const maxT = Math.max(1, ...pts.map(s => s.target_rev || 1));
    const b = XF.baseOption(T);
    const chart = document.getElementById("c-quad");
    const compact = chart.clientWidth < 390;
    const radius = Math.min(22, Math.max(12, Math.min(chart.clientWidth / 16, chart.clientHeight / 8)));
    return Object.assign(b, {
      grid: { left: 5, right: 38, top: 27, bottom: 6, containLabel: true },
      tooltip: Object.assign(b.tooltip, { formatter: p => { const s = p.data.s; return `<b>${esc(s.line)}</b><br>进度达成 ${U.pct(s.attain)}<br>在岗 ${s.formal} / HC ${s.hc_plan}<br>年度目标 ${U.wan(s.target_rev)}<br>${esc(s.verdict.text)}`; } }),
      xAxis: XF.valAxis(T, { min: v => Math.min(0.75, Math.floor(v.min * 20 - 1) / 20), max: v => Math.max(1.2, Math.ceil(v.max * 20 + 1) / 20), name: "达成", splitNumber: compact ? 3 : 5, nameLocation: "end", nameTextStyle: { color: T.text3, fontSize: 11 },
        axisLabel: { color: T.text3, fontSize: 11, hideOverlap: true, formatter: v => Math.round(v * 100) + "%" }, splitLine: { show: false } }),
      yAxis: XF.valAxis(T, { min: v => Math.min(0.8, Math.floor(v.min * 20 - 1) / 20), max: v => Math.max(1.15, Math.ceil(v.max * 20 + 1) / 20), name: "编制满足", splitNumber: 4, nameTextStyle: { color: T.text3, fontSize: 11 },
        axisLabel: { color: T.text3, fontSize: 11, hideOverlap: true, formatter: v => Math.round(v * 100) + "%" }, splitLine: { show: false } }),
      series: [{ type: "scatter", data: pts.map(s => ({ value: [s.attain, s.formal / s.hc_plan], s, name: s.line,
          symbolSize: 5 + radius * Math.sqrt((s.target_rev || 0) / maxT),
          label: {show: !compact || s.line === sel, position:s.formal > s.hc_plan ? "top" : "bottom"},
          itemStyle: { color: col[s.verdict.status] || col.neutral, opacity: sel && s.line !== sel ? 0.58 : 0.95, borderColor: s.line === sel ? T.text : "transparent", borderWidth: 2 } })),
        label: { show: true, formatter: p => p.name.replace(/系统部|业务部|与公共事业部|服务商部|合作部|部$/g, ""), position: "right", color: T.text, fontSize: 11, distance: 3, backgroundColor: T.surface, borderRadius: 2, padding: [1,2] },
        labelLayout: { hideOverlap: true, moveOverlap: "shiftY" },
        markLine: { z: 1, silent: true, symbol: "none", lineStyle: { color: T.text3, type: "dashed", width: 1 }, label: { show: false }, data: [{ xAxis: 1 }, { yAxis: 1 }] },
      }],
    });
  }, p => { if (p.data && p.data.s) { sel = p.data.s.line === sel ? null : p.data.s.line; load(true); } });

  // ---------- 详情 ----------
  const detail = document.getElementById("detail"), follow = document.getElementById("follow");
  let trend, trendObserver;
  function renderDetail(dt) {
    trendObserver?.disconnect();
    trend?.dispose();
    trend = null;
    follow.innerHTML = "";
    if (!dt) { detail.innerHTML = `<div class="empty-pane">点左侧任一 BP 线，看它的洞察、人员配置和关键动作</div>`; return; }
    const s = dt.stats, maxF = Math.max(...dt.positions.map(p => p.heads + p.partners), 1);
    const alloc = dt.positions.map(p => `<span>${esc(p.position)}</span>
      <span class="bar" title="正式 ${p.heads} · 合作 ${p.partners}"><i style="width:${(p.heads / maxF) * 100}%"></i><i class="pt" style="width:${(p.partners / maxF) * 100}%"></i></span>
      <span class="tnum" style="text-align:right">${p.heads}${p.partners ? `+${p.partners}` : ""} ${p.attain != null ? `<span class="dot ${U.statusOf(p.attain)}" title="人效达成 ${U.pct(p.attain)}"></span>` : ""}</span>`).join("");
    const late = dt.late_actions.map(a => `<div class="act"><span aria-hidden="true">!</span><span>${esc(a.action)}</span><span class="due">${U.who(a.emp_id, a.name)} · ${esc(a.position)}</span><span class="due">${esc((a.due || "").slice(5))}</span></div>`).join("");
    follow.innerHTML = `<div class="card-head"><h3>${esc(s.line)} · 延期动作 ${dt.late_actions.length} 项</h3>
      <span class="hint">个人目标填报率 ${U.pct(s.cascade)} · 动作完成 ${s.actions.total ? U.pct(s.actions.done / s.actions.total) : "—"}</span></div>
      <div class="acts-list">${late || '<div class="muted">暂无延期记录</div>'}</div>`;
    const query = XF.toQuery({line:[s.line]});
    detail.innerHTML = `<div class="card-head"><h3>${esc(s.line)}</h3>
        <span class="tools"><a href="hr-efficiency.html?${query}">岗位人效 →</a><a href="hr-people.html?${query}">人员画像 →</a></span></div>
      <div class="grow-body" style="overflow:auto">
        <div class="sp"><div><b>进度</b>${XF.tailNW(s.insight || "—")}</div><div><b>年度目标</b>${XF.tailNW((s.forecast || "—") + (s.market_size ? `（市场 ${s.market_size} 亿，${s.market_growth >= 0 ? "+" : "−"}${Math.abs(Math.round(s.market_growth * 100))}%）` : ""))}</div><div><b>人员配置</b>${XF.tailNW(s.rationale || "—")}</div></div>
        <div class="plan-breakdown">
          <div><div class="muted" style="font-size:12px;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">正式 + 合作人数 · 圆点表示人效</div><div class="alloc">${alloc}</div></div>
          <div><div class="muted" style="font-size:12px;margin-bottom:2px;white-space:nowrap">累计收入与计划</div><div class="chart" id="c-trend" style="height:150px"></div></div>
        </div>
      </div>`;
    const T = XF.readTheme(), el = document.getElementById("c-trend");
    if (!dt.trend.some(t => t.cum != null || t.plan != null)) {
      el.classList.add("hr-incomplete");
      el.textContent = "商业计划表可补充年度目标和收入";
      return;
    }
    const inst = trend = echarts.init(el); const b = XF.baseOption(T);
    inst.setOption(Object.assign(b, { grid: { left: 2, right: 8, top: 18, bottom: 0, containLabel: true },
      legend: Object.assign(b.legend, { top: 0, right: 0, itemWidth: 10, itemHeight: 2, textStyle: { color: T.text3, fontSize: 11 } }),
      tooltip: Object.assign(b.tooltip, { trigger: "axis", valueFormatter: v => U.wan(v) }),
      xAxis: XF.catAxis(T, { data: dt.trend.map(t => +t.month.slice(4) + "月"), axisLabel: { color: T.text3, fontSize: 10, interval: 1 } }),
      yAxis: XF.valAxis(T, { splitNumber: 2, axisLabel: { color: T.text3, fontSize: 10, formatter: v => v === 0 ? "0" : U.wan(v), hideOverlap: true } }),
      series: [{ name: "累计收入", type: "line", data: dt.trend.map(t => t.cum), symbol: "circle", symbolSize: 5, lineStyle: { width: 2, color: T.dark ? "#a9d5c1" : "#1e594f" }, itemStyle: { color: T.dark ? "#a9d5c1" : "#1e594f" } },
               { name: "计划", type: "line", data: dt.trend.map(t => t.plan), symbol: "none", lineStyle: { width: 1.5, type: "dashed", color: T.text3 }, itemStyle: { color: T.text3 } }] }));
    trendObserver = new ResizeObserver(() => !inst.isDisposed() && inst.resize()); trendObserver.observe(el);
  }
  U.bindWho(follow);

  let requestNumber = 0;
  async function load(keep) {
    const current = ++requestNumber;
    const q = Object.assign(bg.length ? { bg } : {}, sel ? { sel } : {});
    XF.ops.replaceDetail("hr-plan.html" + (Object.keys(q).length ? "?" + XF.toQuery(q) : ""));
    document.getElementById("to-eff").href = "hr-efficiency.html" + (bg.length ? "?" + XF.toQuery({ bg }) : "");
    if (!keep) { tbl.innerHTML = `<tbody><tr><td>${U.skeleton(300)}</td></tr></tbody>`; }
    try {
      const next = await HR.api("plan", q);
      if (current !== requestNumber) return;
      data = next;
    }
    catch (err) {
      if (current !== requestNumber) return;
      tbl.innerHTML = `<tbody><tr><td>${U.errorBox("计划数据暂时取不到", "retry")}</td></tr></tbody>`; document.getElementById("retry")?.addEventListener("click", () => load()); return; }
    if (!sel && !keep) {   // 默认选中最需要关注的那条线
      const worst = data.lines.filter(s => !s.support && s.attain != null).sort((a, b) => a.attain - b.attain)[0] || data.lines[0];
      if (worst) { sel = worst.line; return load(true); }
    }
    document.getElementById("period").textContent = data.period;
    const chart = document.getElementById("c-quad");
    chart.classList.toggle("hr-incomplete", !data.lines.some(s => !s.support && s.attain != null && s.hc_plan));
    chart.dataset.note = "填写年度收入目标、累计收入和编制预算后，可比较各条业务线的进度与编制。";
    renderCascade(data.flow); renderTable(data.lines); quad.set(data.lines); renderDetail(data.detail);
    const currentLine = data.lines.find(s => s.line === sel);
    if (currentLine) {
      const rate = currentLine.attain == null ? "进度待补" : "收入进度 " + U.pct(currentLine.attain, 1);
      HR.showScope(currentLine.line, `在岗 ${currentLine.formal + currentLine.partners} 人 · ${rate}`, tbl.querySelector("tr.on"));
    } else HR.showScope(bg.length ? bg.join("、") : "全部事业群", "年度目标、在岗配置和关键动作");
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  XF.agent.register("hr-plan.html", {
    getState: () => ({ bg, sel }),
    async set_filters({ filters: f, mode }) {
      if (mode === "replace") bg = [];
      if (f.bg) bg = f.bg;
      msBg.value = bg; sel = null; await load();
      return bg.length ? bg.join("、") : "全部事业群";
    },
  });
  load();
})();
