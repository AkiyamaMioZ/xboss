/* 岗位人效：投入（人数、人力成本）→ 产出 → 费用 → 结果是否符合预期。
 * 预期人均产出、产出都可以直接点数字修改：只选了一条 BP 线时直接改这条线；
 * 视图里有多条 BP 线时，按各条线现有值的比例分摊（一次修改记为一个批次，可整批撤销）。 */
(async function () {
  const { esc } = XF;
  const U = HRUI;
  const metaP = HR.getMeta();
  XF.renderNav("hr-efficiency.html", { app: "hr", meta: metaP });
  const sp = new URLSearchParams(location.search);
  const view=["dept","person"].includes(sp.get("view"))?sp.get("view"):"job";
  const tabs=document.querySelectorAll(".eff-tabs a");
  const updateTabs=(bg,line,dept="")=>{
    for(const tab of tabs){
      const target=tab.dataset.scope, query=XF.toQuery({view:target==="job"?"":target,bg,line,dept:target==="job"?"":dept});
      tab.href="hr-efficiency.html"+(query?"?"+query:"");
      if(target===view)tab.setAttribute("aria-current","page");
    }
  };
  if(view!=="job")return HR.productivity(view,sp,metaP,updateTabs);
  let bg = sp.getAll("bg"), line = sp.getAll("line"), pos = sp.get("pos"), data = null;
  const msBg = XF.multiSelect(document.getElementById("f-bg"), { label: "事业群", options: (await metaP).options.bg, value: bg,
    onChange: v => { bg = v; line = []; if (msLine) msLine.value = []; load(); } });
  let msLine = null;
  document.getElementById("legend").innerHTML = U.legend();

  const fte = r => r.heads + r.partners;
  function renderKpis(k) {
    document.getElementById("kpis").innerHTML = [
      { key: "heads", label: "各岗位总人数", value: U.int(k.heads + k.partners), unit: "人", sub: `正式 ${k.heads} · 合作 ${k.partners}` },
      { key: "labor", label: "人力成本", value: U.wan(k.labor), unit: "", sub: "不足 5 人的分组隐藏成本" },
      { key: "expense", label: "费用", value: U.wan(k.expense), unit: "", sub: "按在岗月份汇总报销" },
      { key: "revenue", label: "年化人均收入", value: U.wanNum(k.per_head_rev), unit: "万元/人", sub: k.per_head_rev != null ? `业务线累计收入 ${U.wan(k.revenue)}` : "未填写完整" },
      { key: "roi", label: "投入产出比", value: k.roi != null ? `1 : ${Math.round(k.roi)}` : "—", unit: "", sub: "收入 ÷ 人力与费用合计" },
      { key: "attain", label: "人效达成", value: U.pct(k.attain), unit: "", sub: "按可比较岗位人数加权", status: U.statusOf(k.attain), delta: k.attain != null ? k.attain - 1 : null },
    ].map(U.kpiCard).join("");
  }
  // ---------- 表 ----------
  const tbl = document.getElementById("tbl");
  function renderTable(d) {
    const scope = d.scope_lines;
    const one = d.single_line;
    tbl.innerHTML = `<thead><tr><th>岗位</th><th class="r">人数</th><th class="r">人力成本</th><th class="r">费用</th><th class="r">累计产出</th>
      <th class="r">人均产出</th><th class="r">预期人均</th><th class="r">达成</th><th class="r">投入产出比</th></tr></thead><tbody>${d.rows.map(r => {
      const lines = r.lines.map(l => l.line);
      const outCell = r.mixed ? "分线核对" : r.cadre ? `<span class="muted" title="团队业绩，不计入合计">团队口径</span>`
        : r.support ? `<span class="muted">支撑岗位</span>`
        : U.ev(U.wan(r.output), { scope: "output", position: r.position, lines, field: "output_ytd", src: r.output_src, unit: "万元",
            label: `${r.position} · 产出（年初至今）${one ? " · " + one : ""}`, value: r.output });
      const expCell = r.mixed || r.cadre || r.support ? `<span class="muted">—</span>`
        : U.ev(U.wanNum(r.expected), { scope: "expect", position: r.position, lines, field: "expected_per_head", src: r.expected_src, unit: "万元/人·年",
            label: `${r.position} · 预期人均产出${one ? " · " + one : ""}`, value: r.expected });
      return `<tr data-pos="${esc(r.position)}" class="${r.position === pos ? "on" : ""}">
        <td class="pos"><b>${esc(r.position)}</b><span>${esc(r.metric || (r.support ? "支撑岗位，计入团队人效" : ""))}</span></td>
        <td class="r tnum">${r.heads}${r.partners ? `<span class="muted"> +${r.partners}</span>` : ""}</td>
        <td class="r tnum">${r.labor_hidden ? `<span class="muted" title="不足 ${d.min_group} 人的分组不显示成本">—</span>` : U.wanNum(r.labor)}</td>
        <td class="r tnum">${U.wanNum(r.expense)}</td>
        <td class="r">${outCell}</td>
        <td class="r tnum">${r.per_head != null ? U.wanNum(r.per_head) : '<span class="muted">—</span>'}</td>
        <td class="r">${expCell}</td>
        <td class="r">${r.attain != null ? `<div class="att">${U.attChip(r.attain)}${U.bullet(r.per_head, r.expected, U.statusOf(r.attain))}</div>` : `<span class="muted">${r.cadre ? "团队口径" : "—"}</span>`}</td>
        <td class="r tnum">${r.roi != null ? `1 : ${Math.round(r.roi)}` : '<span class="muted">—</span>'}</td></tr>`;
    }).join("")}</tbody>
    <tfoot><tr><td>合计</td><td class="r">${d.kpis.heads}${d.kpis.partners ? ` +${d.kpis.partners}` : ""}</td><td class="r">${U.wanNum(d.kpis.labor)}</td><td class="r">${U.wanNum(d.kpis.expense)}</td>
      <td class="r"><span class="muted" title="签单、中标、验收、回款口径不同，不直接相加">口径不同，不加总</span></td><td class="r" colspan="2"><span class="muted">金额单位：万元</span></td><td class="r">${U.attChip(d.kpis.attain)}</td><td class="r">${d.kpis.roi != null ? `1 : ${Math.round(d.kpis.roi)}` : "—"}</td></tr></tfoot>`;
    const range = one ? one : `${scope.length} 条业务线`;
    const action = one ? "点产出和预期可调整" : "汇总修改按比例分摊，点行查看";
    document.getElementById("tbl-hint").textContent = `${range} · FTE ${U.one(d.kpis.fte)} · ${action}`;
  }
  tbl.addEventListener("click", e => {
    if (e.target.closest(".ev")) return;
    const tr = e.target.closest("tr[data-pos]"); if (!tr) return;
    pos = tr.dataset.pos === pos ? null : tr.dataset.pos;
    tbl.querySelectorAll("tr[data-pos]").forEach(x => x.classList.toggle("on", x.dataset.pos === pos));
    renderBreakdown(); syncURL(); scatter.set(data);
  });
  U.bindEditors(tbl, () => load(true));

  // ---------- 散点 ----------
  const scatter = XF.Charts.mount(document.getElementById("c-scatter"), (T, d) => {
    const rows = d.rows.filter(r => r.per_head != null && r.per_head >= 0 && !r.cadre && r.fte && r.labor != null && r.expense != null);
    const col = { good: T.dark ? "#a9d5c1" : "#266454", watch: T.dark ? "#efbf7f" : "#9e661e", risk: T.dark ? "#ff9b80" : "#b9402c", neutral: T.text3 };
    const maxH = Math.max(...rows.map(r => r.heads), 1), maxOutput=Math.max(1,...rows.map(r=>r.per_head)), b = XF.baseOption(T);
    const compact = document.getElementById("c-scatter").clientWidth < 390;
    const step = v => 10 ** Math.floor(Math.log10(Math.max(v.max - v.min, v.max * .1, 1))) / 5;
    const lower = v => Math.max(0, (Math.floor(v.min / step(v)) - 1) * step(v));
    const upper = v => (Math.ceil(v.max / step(v)) + 1) * step(v);
    return Object.assign(b, {
      grid: { left: 8, right: compact ? 24 : 32, top: 30, bottom: 24, containLabel: true },
      tooltip: Object.assign(b.tooltip, { formatter: p => { const r = p.data.r; return `<b>${esc(r.position)}</b>（${r.heads} 人）<br>人均成本 ${U.one(p.value[0])} 万<br>人均产出 ${U.wanNum(r.per_head)} 万 · 预期 ${U.wanNum(r.expected)} 万<br>达成 ${U.pct(r.attain)}`; } }),
      xAxis: XF.valAxis(T, { scale: true, min: lower, max: upper, splitNumber: 4, name: "人均成本（万元/年）", nameLocation: "middle", nameGap: 22, nameTextStyle: { color: T.text3, fontSize: 11 },
        axisLabel: { color: T.text3, fontSize: 11, formatter: v => +v.toFixed(1), hideOverlap: true }, splitLine: { show: false } }),
      yAxis: XF.valAxis(T, { type: "value", scale: true, min: lower, max: upper, splitNumber: 4, name: "人均产出（万元/年）", nameTextStyle: { color: T.text3, fontSize: 11 }, axisLabel: { color: T.text3, fontSize: 11, hideOverlap:true, formatter: v => U.wanNum(v) } }),
      series: [{ type: "scatter", data: rows.map(r => ({ value: [(r.labor ?? 0) + r.expense > 0 ? ((r.labor || 0) + r.expense) / r.fte / d.progress : 0, r.per_head], r, name: r.position,
          symbolSize: 8 + (compact ? 13 : 18) * Math.sqrt(r.heads / maxH),
          label:{show:!compact || r.position === pos, position:r.per_head > 0.89 * maxOutput ? "bottom" : "top",
            distance: !compact && r.position.length > 4 ? 13 : 3},
          itemStyle: { color: col[U.statusOf(r.attain)] || col.neutral, opacity: pos && r.position !== pos ? 0.58 : 0.95, borderColor: r.position === pos ? T.text : "transparent", borderWidth: 2 } })),
        label: { show: true, formatter: p => p.name, position: "right", color: T.text, fontSize: 11, distance: 3, backgroundColor: T.surface, borderRadius: 2, padding: [1,2] },
        labelLayout: { hideOverlap: true, moveOverlap: "shiftY" } }],
    });
  }, p => { if (p.data && p.data.r) { pos = p.data.r.position === pos ? null : p.data.r.position; renderTable(data); renderBreakdown(); syncURL(); scatter.set(data); } });

  // ---------- 某岗位在各 BP 线 ----------
  const bd = document.getElementById("breakdown");
  function renderBreakdown() {
    const r = data && pos ? data.rows.find(x => x.position === pos) : null;
    if (!r) {
      HR.showScope(line.length ? line.join("、") : bg.length ? bg.join("、") : "全部 BP 线", "年化人均产出与预期对照");
      bd.innerHTML = `<div class="empty-pane">选择岗位，查看各条业务线的人效和预期。</div>`;
      return;
    }
    const rate = r.attain != null ? " · 人效达成 " + U.pct(r.attain, 1) : "";
    HR.showScope(r.position, `在岗 ${r.heads + r.partners} 人${rate}`, tbl.querySelector("tr.on"));
    const rows = r.lines.map(l => `<tr><td>${esc(l.line)}</td><td class="r">${l.heads}${l.partners ? `<span class="muted"> +${l.partners}</span>` : ""}</td>
      <td class="r tnum">${l.per_head != null ? U.wanNum(l.per_head) : "—"}</td>
      <td class="r">${!l.accountable || l.mixed ? '<span class="muted">—</span>' : U.ev(U.wanNum(l.expected), { scope: "expect", key: `${r.position}@${l.line}`, field: "expected_per_head", src: l.expected_src, unit: "万元/人·年", label: `${r.position} · ${l.line} · 预期人均产出`, value: l.expected })}</td>
      <td class="r">${l.attain != null ? U.attChip(l.attain) : '<span class="muted">—</span>'}</td>
      <td class="r"><a href="hr-efficiency.html?${XF.toQuery({ pos:r.position, line: [l.line] })}">看该线 →</a></td></tr>`).join("");
    bd.innerHTML = `<div class="card-head"><h3>${esc(r.position)} · 各 BP 线</h3><span class="hint">${esc(r.metric || "支撑岗位")} · 人均为年化</span></div>
      <div class="table-wrap"><table class="data eff"><thead><tr><th>BP 线</th><th class="r">人数</th><th class="r">人均产出</th><th class="r">预期人均</th><th class="r">达成</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  U.bindEditors(bd, () => load(true));

  document.getElementById("export").addEventListener("click", () => {
    if (!data) return;
    XF.downloadCSV(`岗位人效_${data.period}.csv`, ["岗位", "产出口径", "正式", "合作", "人力成本（万元）", "费用（万元）", "产出（万元）", "人均产出（万元/年）", "预期人均（万元/年）", "达成", "投入产出比"],
      data.rows.map(r => [r.position, r.metric || "支撑岗位", r.heads, r.partners, r.labor ?? "", r.expense, r.output ?? "", r.per_head ?? "", r.expected ?? "", r.attain != null ? (r.attain * 100).toFixed(1) + "%" : "", r.roi != null ? Math.round(r.roi) : ""]));
  });
  function syncURL() {
    updateTabs(bg,line);
    const q = Object.assign(bg.length ? { bg } : {}, line.length ? { line } : {}, pos ? { pos } : {});
    XF.ops.replaceDetail("hr-efficiency.html" + (Object.keys(q).length ? "?" + XF.toQuery(q) : ""));
  }
  let requestNumber = 0;
  async function load(keep) {
    const current = ++requestNumber;
    syncURL();
    try {
      const next = await HR.api("efficiency", Object.assign(bg.length ? { bg } : {}, line.length ? { line } : {}));
      if (current !== requestNumber) return;
      data = next;
    }
    catch (err) {
      if (current !== requestNumber) return;
      tbl.innerHTML = `<tbody><tr><td>${U.errorBox("人效数据暂时取不到", "retry")}</td></tr></tbody>`; document.getElementById("retry")?.addEventListener("click", () => load()); return; }
    const opts = data.lines.filter(l => !bg.length || bg.includes(l.bg)).map(l => l.line);
    if (!msLine) msLine = XF.multiSelect(document.getElementById("f-line"), { label: "BP 线", options: opts, value: line, onChange: v => { line = v; load(); } });
    else msLine.setOptions(opts);
    line = line.filter(l => opts.includes(l));
    document.getElementById("period").textContent = data.period;
    if (!pos || !data.rows.some(r => r.position === pos)) {   // 默认展开人效最弱的岗位
      const worst = data.rows.filter(r => r.attain != null).sort((a, b) => a.attain - b.attain)[0];
      pos = worst?.position || data.rows[0]?.position || null; syncURL();
    }
    const noCosts = !data.rows.some(r => r.per_head != null && r.per_head >= 0 && !r.cadre && r.labor != null && r.expense != null);
    const chart = document.getElementById("c-scatter");
    chart.classList.toggle("hr-incomplete", noCosts);
    chart.dataset.note = "需补齐可比较岗位的人力成本、费用和产出。少于五人的分组不展示成本。";
    renderKpis(data.kpis); renderTable(data); scatter.set(data); renderBreakdown();
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  XF.agent.register("hr-efficiency.html", {
    getState: () => ({ bg, line, pos }),
    async set_filters({ filters: f, mode }) {
      if (mode === "replace") { bg = []; line = []; }
      if (f.bg) bg = f.bg;
      if (f.bp_line) line = f.bp_line;
      msBg.value = bg; if (msLine) msLine.value = line; await load();
      return line.length ? line.join("、") : bg.length ? bg.join("、") : "全部 BP 线";
    },
    async export_data() { document.getElementById("export").click(); return "已导出岗位人效表"; },
  });
  load();
})();
