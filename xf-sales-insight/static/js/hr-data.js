/* 数据维护：四类可调整的值（BP 线目标 / 岗位预期 / 岗位产出 / 个人目标与产出）+ 修订记录。
 *   左侧表格：直接改（支持从 Excel 复制一块粘到任一单元格，自动铺开），点“保存”一次写入，记为一个“手工”批次；
 *   右侧导入：粘贴或上传 → 预览差异（原值 → 新值、校验结果）→ 确认写入；来源记为“表格导入”或“爬取数据”；
 *   修订记录：只追加不改写，可以撤销单条或整批（撤销本身也是一条记录）。 */
(async function () {
  const { esc } = XF;
  const U = HRUI;
  const metaP = HR.getMeta();
  XF.renderNav("hr-data.html", { app: "hr", meta: metaP });
  const sp = new URLSearchParams(location.search);
  let tab = ["line", "expect", "output", "person", "history"].includes(sp.get("tab")) ? sp.get("tab") : "line";
  const keyFilter = sp.get("key") || "";
  document.getElementById("legend").innerHTML = U.legend();

  // 每个范围：表格列 + 导入时认的表头
  const SCOPES = {
    line: { title: "BP 线目标", keyCols: [["key", "BP 线"]], group: "事业群",
      fields: [["target_rev", "年度收入目标（万元）"], ["hc_plan", "HC 预算"], ["actual_rev", "实际收入（万元）"], ["cost_budget", "人力与费用预算（万元）"]],
      keyHeads: ["BP线"] },
    expect: { title: "岗位预期（万元/人·年）", keyCols: [["group", "BP 线"], ["label", "岗位"]], fields: [["expected_per_head", "预期人均产出（万元）"]], keyHeads: ["岗位", "BP线"], extra: "heads" },
    output: { title: "岗位产出（年初至今，万元）", keyCols: [["group", "BP 线"], ["label", "岗位"]], fields: [["output_ytd", "产出（万元）"]], keyHeads: ["岗位", "BP线"], extra: "heads" },
    person: { title: "个人目标与产出（万元）", keyCols: [["key", "工号"], ["label", "姓名"], ["group", "BP 线"], ["position", "岗位"]],
      fields: [["target", "年度目标（万元）"], ["output_ytd", "实际产出（万元）"]], keyHeads: ["工号"], search: true },
  };
  const norm = h => String(h || "").replace(/[\s　]|（.*?）|\(.*?\)/g, "").replace("BP 线", "BP线");

  // ---------------------------------------------------------------- 标签页
  const tabs = document.getElementById("tabs");
  function paintTabs() { tabs.querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === tab))); }
  tabs.addEventListener("click", e => {
    const b = e.target.closest("[data-tab]"); if (!b || b.dataset.tab === tab) return;
    if (dirty.size && !confirm(`还有 ${dirty.size} 处修改没有保存，确定离开吗？`)) return;
    tab = b.dataset.tab; dirty.clear(); paintTabs(); loadLeft();
    if (tab !== "history") document.getElementById("imp-scope").value = tab;
    history.replaceState(null, "", "hr-data.html?tab=" + tab);
  });

  // ---------------------------------------------------------------- 左侧：可编辑表格
  const grid = document.getElementById("grid"), saveBtn = document.getElementById("save"), discardBtn = document.getElementById("discard");
  const gq = document.getElementById("grid-q");
  const dirty = new Map();   // "key|field" → 新值
  let rows = [];
  async function loadLeft() {
    saveBtn.classList.add("hidden"); discardBtn.classList.add("hidden");
    if (tab === "history") return loadHistory();
    const S = SCOPES[tab];
    document.getElementById("grid-title").textContent = S.title;
    gq.classList.toggle("hidden", !S.search);
    grid.innerHTML = `<tbody><tr><td>${U.skeleton(300)}</td></tr></tbody>`;
    let d;
    try { d = await HR.api("editable", { scope: tab }); }
    catch (err) { grid.innerHTML = `<tbody><tr><td>${U.errorBox("表格暂时取不到", "retry")}</td></tr></tbody>`; document.getElementById("retry")?.addEventListener("click", loadLeft); return; }
    rows = d.rows; paintGrid();
  }
  function paintGrid() {
    const S = SCOPES[tab], kw = gq.value.trim();
    const vis = rows.filter(r => !kw || [r.key, r.label, r.group, r.position].some(v => (v || "").includes(kw)));
    document.getElementById("grid-hint").textContent = `${vis.length} 行 · 可从 Excel 复制一块粘到任一单元格`;
    grid.innerHTML = `<thead><tr>${S.keyCols.map(([, h]) => `<th>${h}</th>`).join("")}${S.extra ? `<th class="r">人数</th>` : ""}${S.group ? `<th>${S.group}</th>` : ""}
      ${S.fields.map(([, h]) => `<th class="r">${h}</th>`).join("")}</tr></thead><tbody>${vis.slice(0, 1500).map((r, i) => `<tr data-key="${esc(r.key)}">
      ${S.keyCols.map(([k]) => `<td>${esc(r[k] ?? "")}</td>`).join("")}${S.extra ? `<td class="r">${r.heads ?? ""}</td>` : ""}${S.group ? `<td>${esc(r.group || "")}</td>` : ""}
      ${S.fields.map(([f], j) => { const c = r.values[f] || {}; const dk = `${r.key}|${f}`; const v = dirty.has(dk) ? dirty.get(dk) : c.value;
        return `<td class="ed"><input class="cell src-${esc(c.source || "system")}${dirty.has(dk) ? " dirty" : ""}" data-key="${esc(r.key)}" data-field="${f}" data-row="${i}" data-col="${j}"
          value="${v == null ? "" : esc(v)}" inputmode="decimal" aria-label="${esc((r.label || r.key) + " " + S.fields[j][1])}" title="来源：${esc(U.SRC[c.source] || "系统")}${c.sys != null && c.source !== "system" ? ` · 系统值 ${(+c.sys).toLocaleString("zh-CN")}` : ""}"></td>`; }).join("")}</tr>`).join("")}</tbody>`;
    paintDirty();
  }
  gq.addEventListener("input", () => paintGrid());
  const orig = (key, field) => { const r = rows.find(x => x.key === key); const v = r && r.values[field] ? r.values[field].value : null; return v == null ? "" : String(v); };
  grid.addEventListener("input", e => {
    const c = e.target.closest("input.cell"); if (!c) return;
    const dk = `${c.dataset.key}|${c.dataset.field}`;
    const v = c.value.replace(/[,，\s]/g, "");
    if (v === orig(c.dataset.key, c.dataset.field)) dirty.delete(dk); else dirty.set(dk, v);
    c.classList.toggle("dirty", dirty.has(dk)); paintDirty();
  });
  // 从 Excel 粘贴一块：按行列铺开到当前单元格右下方
  grid.addEventListener("paste", e => {
    const c = e.target.closest("input.cell"); if (!c) return;
    const text = (e.clipboardData || window.clipboardData).getData("text");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const block = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map(l => l.split("\t"));
    const r0 = +c.dataset.row, c0 = +c.dataset.col;
    block.forEach((line, i) => line.forEach((v, j) => {
      const t = grid.querySelector(`input.cell[data-row="${r0 + i}"][data-col="${c0 + j}"]`);
      if (!t) return;
      t.value = v.trim(); t.dispatchEvent(new Event("input", { bubbles: true }));
    }));
  });
  grid.addEventListener("keydown", e => {   // 回车 / 上下键在列内移动，像表格软件一样
    const c = e.target.closest("input.cell"); if (!c || !["Enter", "ArrowDown", "ArrowUp"].includes(e.key)) return;
    const t = grid.querySelector(`input.cell[data-row="${+c.dataset.row + (e.key === "ArrowUp" ? -1 : 1)}"][data-col="${c.dataset.col}"]`);
    if (t) { e.preventDefault(); t.focus(); t.select(); }
  });
  function paintDirty() {
    const n = dirty.size;
    saveBtn.classList.toggle("hidden", !n); discardBtn.classList.toggle("hidden", !n);
    saveBtn.textContent = `保存 ${n} 处修改`;
  }
  discardBtn.addEventListener("click", () => { dirty.clear(); paintGrid(); });
  saveBtn.addEventListener("click", async () => {
    const bad = [...dirty.entries()].filter(([, v]) => v !== "" && (isNaN(+v) || +v < 0));
    if (bad.length) { alert(`有 ${bad.length} 处不是有效数字，请检查标黄的单元格`); return; }
    saveBtn.disabled = true;
    try {
      const body = { scope: tab, source: "manual", note: "数据维护页批量修改",
        rows: [...dirty.entries()].map(([k, v]) => { const [key, field] = k.split("|"); return { key, field, value: v === "" ? null : +v }; }) };
      const r = await XF.post("hr/import", body);
      const errs = r.rows.filter(x => x.status === "error");
      dirty.clear(); await loadLeft();
      toast(`已保存 ${r.counts.changed} 处${errs.length ? `，${errs.length} 处未通过：${errs[0].error}` : ""}`, r.batch);
    } catch (err) { alert(err.message || "保存没有成功，请重试"); }
    finally { saveBtn.disabled = false; }
  });
  window.addEventListener("beforeunload", e => { if (dirty.size) { e.preventDefault(); e.returnValue = ""; } });

  // ---------------------------------------------------------------- 修订记录
  async function loadHistory() {
    document.getElementById("grid-title").textContent = "修订记录";
    gq.classList.remove("hidden"); gq.value = gq.value || keyFilter;
    grid.innerHTML = `<tbody><tr><td>${U.skeleton(300)}</td></tr></tbody>`;
    let d;
    try { d = await HR.api("edits", { limit: 800 }); }
    catch (err) { grid.innerHTML = `<tbody><tr><td>${U.errorBox("记录暂时取不到", "retry")}</td></tr></tbody>`; document.getElementById("retry")?.addEventListener("click", loadHistory); return; }
    const paint = () => {
      const kw = gq.value.trim();
      const list = d.rows.filter(r => !kw || [r.key, r.label, r.scope_label, r.note].some(v => (v || "").includes(kw)));
      document.getElementById("grid-hint").textContent = `${list.length} 条 · 最新在上`;
      const fmtV = v => (v == null ? "系统值" : isNaN(+v) ? esc(v) : (+v).toLocaleString("zh-CN"));
      grid.innerHTML = `<thead><tr><th>时间</th><th>范围</th><th>对象</th><th>字段</th><th class="r">原值 → 新值</th><th>来源</th><th>说明</th><th></th></tr></thead><tbody class="hist">${list.map(r => {
        const t = new Date(r.ts * 1000), p = n => String(n).padStart(2, "0");
        return `<tr><td class="tnum">${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}</td><td>${esc(r.scope_label)}</td>
          <td>${esc(r.key.replace("@", " · "))}</td><td>${esc(r.label)}</td>
          <td class="r tnum"><span class="diff-old">${fmtV(r.prev)}</span><span class="diff-new">${fmtV(r.value)}</span></td>
          <td><span class="src-badge ${esc(r.source)}">${esc(r.source_label)}</span></td><td class="muted">${esc(r.note || "")}</td>
          <td class="r rv">${r.is_current && r.source !== "revert" ? `<button type="button" class="btn ghost" data-undo="${r.id}">撤销</button>` : ""}
            ${r.batch ? `<button type="button" class="btn ghost" data-batch="${esc(r.batch)}" title="撤销这一批的全部修改">整批</button>` : ""}</td></tr>`;
      }).join("") || `<tr><td colspan="8" class="empty">还没有任何修改记录</td></tr>`}</tbody>`;
    };
    gq.oninput = paint; paint();
  }
  grid.addEventListener("click", async e => {
    const u = e.target.closest("[data-undo],[data-batch]"); if (!u) return;
    if (!confirm(u.dataset.batch ? "撤销这一批里仍然生效的修改？" : "撤销这条修改，恢复到修改前的值？")) return;
    try { const r = await XF.post("hr/undo", u.dataset.batch ? { batch: u.dataset.batch } : { id: +u.dataset.undo }); toast(`已撤销 ${r.count} 处`); loadHistory(); }
    catch (err) { alert(err.message); }
  });

  // ---------------------------------------------------------------- 右侧：批量导入
  const impScope = document.getElementById("imp-scope"), impText = document.getElementById("imp-text"), result = document.getElementById("imp-result");
  let impSrc = "import", parsed = null;
  impScope.value = tab === "history" ? "line" : tab;
  document.getElementById("imp-src").addEventListener("click", e => {
    const b = e.target.closest("[data-src]"); if (!b) return;
    impSrc = b.dataset.src;
    document.querySelectorAll("#imp-src button").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); });
  });
  document.getElementById("imp-file").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return;
    impText.value = (await f.text()).replace(/^\uFEFF/, "");
    document.getElementById("imp-fname").textContent = f.name;
    step(2);
  });
  impText.addEventListener("input", () => step(impText.value.trim() ? 2 : 1));
  function step(n) {
    document.getElementById("steps").innerHTML = ["① 选范围和来源", "② 粘贴或上传", "③ 预览差异", "④ 确认写入"].map((s, i) => (i + 1 === n ? `<b>${s}</b>` : `<span>${s}</span>`)).join("<i>›</i>");
  }
  /** 粘贴文本 → [{key, field, value}]；自动识别制表符（Excel）或逗号（CSV） */
  function parse(text, scope) {
    const S = SCOPES[scope];
    const lines = text.replace(/\r/g, "").split("\n").filter(l => l.trim());
    if (lines.length < 2) throw new Error("至少需要一行表头和一行数据");
    const sep = lines[0].includes("\t") ? "\t" : ",";
    const split = l => (sep === "," ? l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).slice(0, -1).map(x => x.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')) : l.split("\t"));
    const head = split(lines[0]).map(norm);
    const idx = h => head.indexOf(norm(h));
    const keyIdx = S.keyHeads.map(h => idx(h));
    if (keyIdx.some(i => i < 0)) throw new Error(`表头里缺少：${S.keyHeads.filter((h, j) => keyIdx[j] < 0).join("、")}`);
    const fIdx = S.fields.map(([f, h]) => [f, idx(h) >= 0 ? idx(h) : head.indexOf(f)]).filter(([, i]) => i >= 0);
    if (!fIdx.length) throw new Error(`没有可导入的列，应包含：${S.fields.map(f => f[1]).join("、")}`);
    const out = [];
    lines.slice(1).forEach(l => {
      const cells = split(l);
      const key = scope === "expect" || scope === "output" ? `${(cells[keyIdx[0]] || "").trim()}@${(cells[keyIdx[1]] || "").trim()}` : (cells[keyIdx[0]] || "").trim();
      fIdx.forEach(([f, i]) => { const v = (cells[i] || "").replace(/[,，\s]/g, ""); if (v !== "") out.push({ key, field: f, value: v }); });
    });
    return out;
  }
  document.getElementById("preview").addEventListener("click", async () => {
    try { parsed = parse(impText.value, impScope.value); }
    catch (err) { result.innerHTML = `<p class="ev-err" style="color:var(--risk);font-size:13px">${esc(err.message)}</p>`; return; }
    result.innerHTML = U.skeleton(120);
    try {
      const r = await XF.post("hr/import", { scope: impScope.value, source: impSrc, rows: parsed, dry_run: true });
      step(3); paintPreview(r);
    } catch (err) { result.innerHTML = `<p style="color:var(--risk);font-size:13px">${esc(err.message)}</p>`; }
  });
  function paintPreview(r) {
    const f = Object.fromEntries(Object.values(SCOPES).flatMap(S => S.fields));
    const lab = { changed: "有变化", unchanged: "无变化", error: "有问题" };
    const fmtV = v => (v == null ? "—" : (+v).toLocaleString("zh-CN"));
    const list = r.rows.slice().sort((a, b) => ({ error: 0, changed: 1, unchanged: 2 }[a.status] - { error: 0, changed: 1, unchanged: 2 }[b.status]));
    result.innerHTML = `<div class="chips2" style="margin:8px 0">${["changed", "unchanged", "error"].map(k => `<span class="st st-${k === "changed" ? "good" : k === "error" ? "risk" : "neutral"}">${lab[k]} ${r.counts[k]}</span>`).join("")}</div>
      <div class="table-wrap" style="max-height:260px"><table class="data"><thead><tr><th>对象</th><th>字段</th><th class="r">原值 → 新值</th><th>结果</th></tr></thead><tbody>${list.slice(0, 300).map(x =>
        `<tr class="${x.status === "error" ? "st-err" : ""}"><td>${esc((x.key || "").replace("@", " · "))}</td><td>${esc(f[x.field] || x.field)}</td>
         <td class="r tnum">${x.status === "error" ? esc(x.raw ?? "") : `<span class="diff-old">${fmtV(x.old)}</span><span class="diff-new">${fmtV(x.new)}</span>`}</td>
         <td>${x.status === "error" ? `<span style="color:var(--risk)">${esc(x.error)}</span>` : lab[x.status]}</td></tr>`).join("")}</tbody></table></div>
      <div class="row" style="justify-content:flex-end">${r.counts.changed ? `<button class="btn primary" id="commit" type="button">确认写入 ${r.counts.changed} 处（${impSrc === "crawl" ? "爬取数据" : "表格导入"}）</button>` : `<span class="muted" style="font-size:12px">没有需要写入的变化</span>`}</div>`;
    document.getElementById("commit")?.addEventListener("click", async e => {
      e.target.disabled = true;
      try {
        const res = await XF.post("hr/import", { scope: impScope.value, source: impSrc, rows: parsed, note: impSrc === "crawl" ? "爬取数据导入" : "表格导入" });
        step(4); result.innerHTML = `<p style="font-size:13px">已写入 ${res.counts.changed} 处。<button type="button" class="btn ghost" data-batch="${esc(res.batch)}" id="undo-batch">撤销这一批</button></p>`;
        document.getElementById("undo-batch").addEventListener("click", async () => { await XF.post("hr/undo", { batch: res.batch }); toast("已撤销这一批"); loadLeft(); result.innerHTML = ""; step(1); });
        if (tab === impScope.value || tab === "history") loadLeft();
      } catch (err) { e.target.disabled = false; alert(err.message); }
    });
  }
  // 模板：当前值的 CSV（改完再粘回来）
  document.getElementById("tpl").addEventListener("click", async () => {
    const scope = impScope.value, S = SCOPES[scope];
    const d = await HR.api("editable", { scope });
    const head = scope === "expect" || scope === "output" ? ["岗位", "BP线"] : scope === "person" ? ["工号", "姓名", "BP线", "岗位"] : ["BP线"];
    XF.downloadCSV(`${S.title.replace(/（.*/, "")}_模板.csv`, [...head, ...S.fields.map(f => f[1])],
      d.rows.map(r => [...(scope === "expect" || scope === "output" ? [r.label, r.group] : scope === "person" ? [r.key, r.label, r.group, r.position] : [r.key]),
        ...S.fields.map(([f]) => (r.values[f] && r.values[f].value != null ? r.values[f].value : ""))]));
  });
  HR.api("sheets", {}).then(d => {
    document.getElementById("sheets").innerHTML = d.sheets.map(s => `<button type="button" class="btn" data-sheet="${esc(s.name)}" title="${esc(s.note)}" style="height:28px;font-size:12px">${esc(s.name)}</button>`).join("");
    document.getElementById("sheets").addEventListener("click", e => {
      const b = e.target.closest("[data-sheet]"); if (!b) return;
      const s = d.sheets.find(x => x.name === b.dataset.sheet);
      XF.downloadCSV(`${s.name}_模板.csv`, s.columns, []);
    });
  }).catch(() => {});

  function toast(text, batch) {
    const t = document.createElement("div");
    t.className = "ev-pop"; t.style.cssText = "left:50%;transform:translateX(-50%);bottom:24px;top:auto;width:auto;max-width:520px;padding:10px 14px";
    t.setAttribute("role", "status"); t.innerHTML = `<span style="font-size:13px">${esc(text)}</span>`;
    document.body.appendChild(t); setTimeout(() => t.remove(), 3600);
  }
  paintTabs(); step(1); loadLeft();
})();
