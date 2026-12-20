/* 人员盘点表：全部字段的完整名单。服务端筛选（部门/分工/岗位/人员类型 + 下钻维度）+ 页内九宫格/关键字过滤、排序、导出。
 * URL 额外参数：box=九宫格键（如 22）、tier=top|mid|low|none、q=关键字。 */
(async function () {
  const { esc } = XF;
  const TL = HR.talent, V = TL.view;
  const metaP = HR.getMeta();
  XF.renderNav("hr-roster.html", { app: "hr", meta: metaP });
  const meta = await metaP;
  const periods = meta.perf_periods.slice().sort((a, b) => a.order - b.order);
  const sp = new URLSearchParams(location.search);

  let filters = HR.filtersFromURL(meta);
  const bar = HR.filterBar(document.getElementById("filters"), meta, filters, f => { filters = f; load(); });

  // 九宫格选择：全部 / 三个梯队 / 九个格子 / 未入格
  const sel = document.getElementById("box-sel");
  const boxes = Object.entries(TL.BOXES).sort((a, b) => b[1].no - a[1].no);
  sel.innerHTML = `<option value="">九宫格：全部</option>`
    + `<option value="tier:rated">已入格</option>`
    + Object.entries(TL.TIERS).map(([k, n]) => `<option value="tier:${k}">${n}</option>`).join("")
    + boxes.map(([k, b]) => `<option value="box:${k}">#${b.no} ${b.name}</option>`).join("")
    + `<option value="tier:none">未入格</option>`;
  sel.value = sp.get("box") ? `box:${sp.get("box")}` : sp.get("tier") ? `tier:${sp.get("tier")}` : "";
  if (sel.selectedIndex < 0) sel.value = "";
  const qInput = document.getElementById("q");
  qInput.value = sp.get("q") || "";

  // [表头, 取值, 渲染, 右对齐, 排序键]
  const COLS = [
    ["工号", r => r.emp_id], ["姓名", r => r.name, null, false, null, r => HRUI.who(r.emp_id, r.name)], ["部门", r => r.dept], ["最小部门", r => r.min_dept], ["岗位", r => r.position],
    ["类型", r => r.emp_type], ["职级", r => r.grade, null, true], ["年龄", r => r.age, null, true],
    ["司龄", r => r.tenure, v => (v == null ? "-" : v.toFixed(1)), true], ["学历", r => r.edu],
    ...periods.map(p => [p.label.replace("绩效结果", ""), r => r[p.key], V.grade, false, V.gradeKey]),
    ["中长期评价", r => r.mlt_eval], ["3年评估", r => r.eval_3y],
    ["绩效分", r => r._perf, V.score, true], ["潜力分", r => r._pot, V.score, true],
    ["九宫格", r => r._box, V.box, false, V.boxKey],
    ["说明", r => (r._box ? TL.BOXES[r._box].act : r._why)],
  ];
  const sortState = { sort: String(COLS.findIndex(c => c[0] === "九宫格")), dir: "desc" };
  const tbl = document.getElementById("tbl");
  let data = { rows: [] };

  function visible() {
    const q = qInput.value.trim(), [kind, val] = sel.value.split(":");
    return data.rows.filter(r => (!kind
      || (kind === "box" && r._box === val)
      || (kind === "tier" && (val === "rated" ? !!r._box : val === "none" ? r.emp_type === "正式" && !r._box : r._box && TL.BOXES[r._box].tier === val)))
      && (!q || [r.name, r.emp_id, r.min_dept].some(v => v && v.includes(q))));
  }
  const more = document.createElement("button");
  more.type = "button";
  more.className = "btn";
  more.hidden = true;
  tbl.parentElement.after(more);
  let limit = 500, sorted = [];
  more.onclick = () => { limit += 500; render(true); };

  function render(append) {
    if (append !== true) limit = 500;
    const j = +sortState.sort, [, get, , , keyFn] = COLS[j], s = sortState.dir === "asc" ? 1 : -1;
    const key = r => { const v = get(r); return keyFn ? keyFn(v) : v == null ? -Infinity : v; };
    const rows = visible().sort((a, b) => { const ka = key(a), kb = key(b); return (ka > kb ? 1 : ka < kb ? -1 : 0) * s || (b._perf ?? -1) - (a._perf ?? -1); });
    sorted = rows;
    tbl.innerHTML = `<thead><tr>${COLS.map((c, i) => `<th data-sort="${i}" class="${c[3] ? "r" : ""}">${esc(c[0])}</th>`).join("")}</tr></thead>
      <tbody>${rows.slice(0,limit).map(r => `<tr>${COLS.map(([, g, rd, right, , cell]) => { const v = g(r); return `<td class="${right ? "r" : ""}">${cell ? cell(r) : rd ? rd(v) : esc(v ?? "-")}</td>`; }).join("")}</tr>`).join("")
        || `<tr><td colspan="${COLS.length}" class="empty">没有符合条件的人员</td></tr>`}</tbody>`;
    XF.bindSort(tbl.tHead, sortState, render);
    more.classList.toggle("hidden", rows.length <= limit);
    more.hidden = rows.length <= limit;
    more.textContent = `已展示 ${limit} 人，继续加载 ${Math.min(500,rows.length-limit)} 人`;
    document.getElementById("tbl-count").textContent = `${rows.length} 人`;
    const group = sel.value ? sel.selectedOptions[0].textContent + " " : "";
    HR.showScope(HR.scopeText(meta, filters), group + rows.length + " 人");
    syncURL();
    return rows;
  }
  document.getElementById("export").addEventListener("click", () => {
    const rows = render();
    const plain = (c, r) => { const v = c[1](r); return c[0] === "九宫格" ? V.boxText(v) : typeof v === "number" ? +v.toFixed(1) : v ?? ""; };
    XF.downloadCSV(`人员盘点表_${meta.snapshot || ""}.csv`, COLS.map(c => c[0]), rows.map(r => COLS.map(c => plain(c, r))));
  });
  sel.addEventListener("change", render);
  qInput.addEventListener("input", render);

  function syncURL() {
    const [kind, val] = sel.value.split(":");
    XF.ops.replaceDetail("hr-roster.html?" + XF.toQuery(Object.assign({}, filters,
      kind === "box" ? { box: val } : {}, kind === "tier" ? { tier: val } : {})));
  }
  let requestNumber = 0;
  async function load() {
    const current = ++requestNumber;
    document.getElementById("scope-text").textContent = HR.scopeText(meta, filters);
    document.getElementById("to-review").href = "hr-review.html?" + XF.toQuery(filters);
    const res = await HR.api("people", filters);
    if (current !== requestNumber) return;
    data = TL.assess(res.rows, meta);
    render();
  }

  // ---------- Agent 页面适配器（人力资源） ----------
  XF.agent.register("hr-roster.html", {
    getState: () => Object.assign({}, filters, { nine_box: sel.value }),
    async set_filters({ filters: f, mode }) {
      filters = mode === "replace" ? Object.assign({}, f) : Object.assign({}, filters, f);
      bar.set(filters);
      await load();
      return HR.scopeText(meta, filters);
    },
    async export_data() { document.getElementById("export").click(); return "已导出人员盘点表"; },
  });

  load().then(() => document.dispatchEvent(new CustomEvent("xf:ready")));
  HRUI.bindWho(tbl, () => sorted.map(r => r.emp_id));   // 点姓名 → 人员画像
})();
