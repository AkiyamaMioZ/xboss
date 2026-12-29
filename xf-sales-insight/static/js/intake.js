/* 数据接入只在内存中保留草稿。业务数据与纪要分开预览，各自使用服务端签发的令牌确认。 */
(function () {
  "use strict";
  const { esc, fmt } = XF;
  const byId = id => document.getElementById(id);
  const marks = {
    arrow: "M4 12h16m-7-7 7 7-7 7",
    back: "M20 12H4m7-7-7 7 7 7",
    table: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM3 10h18M3 15h18M9 10v10",
    notes: "M5 3h10l4 4v14H5ZM14 3v5h5M8 12h8m-8 4h5",
    clock: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l4 2",
    shield: "M12 2c2 2 6 3 8 3v6q0 6-8 11-8-5-8-11V5q5-1 8-3Zm-3.5 10 2 2 5-5",
    download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    upload: "M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5",
    paste: "M8 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M8 3h8v4H8ZM8 11h8m-8 4h8",
    info: "M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 1 1 0-19ZM12 7v.6m0 3.7V17",
    clip: "m10 13 6-6a2 2 0 0 1 3 3l-9 9a4 4 0 0 1-6-6l10-10a5 5 0 0 1 7 7l-9 9",
    stars: "m10 4 2.3 6.7L19 13l-6.7 2.3L10 22l-2.3-6.7L1 13l6.7-2.3L10 4Zm9-2 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z",
    ledger: "M3 20h18M5 16v-5h3v5Zm6 0V4h3v12Zm6 0V8h3v8Z",
    projects: "M2 7V4h7l2 3h11v13H2ZM2 11h20m-8 4h5",
    receivables: "M5 21V3h14v18l-3.5-2-3.5 2-3.5-2L5 21ZM9 7l3 4 3-4m-6 4h6m-6 3h6m-3-3v5",
    down: "m6 9 6 6 6-6",
    check: "m4 12 5 5L20 6",
    cross: "m6 6 12 12M6 18 18 6",
    alert: "m12 3 10 17H2ZM12 9v4m0 3v.3",
    trash: "M3 6h18m-12 0V3h6v3M6 6l1 15h10l1-15m-7.5 4v7m3-7v7",
    plus: "M12 4v16M4 12h16",
    refresh: "M20 11a8 8 0 1 0-1 6M20 4v7h-7",
    database: "M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0Zm0 0v12a9 3 0 1 0 18 0V6M3 12a9 3 0 1 0 18 0",
  };
  const icon = key => `<svg class="in-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${marks[key]}"/></svg>`;
  document.querySelectorAll("[data-icon]").forEach(el => { el.outerHTML = icon(el.dataset.icon); });
  XF.renderNav("sources.html", { meta: XF.ops.get("current") });

  const tables = ["ledger", "projects", "receivables"];
  const guides = {
    ledger: ["每个代表处每月一行，填当月发生额", "预算、费用、订货、收入、回款及目标等金额至少填一项。请将累计数拆成每月发生额。"],
    projects: ["每个固定码每月一行，记录月末进展", "同一项目跨月沿用同一固定码，方便比较阶段、进度和计划日期。"],
    receivables: ["每张单据每月一行，记录月末余额", "填写应收原值和累计已收，系统计算剩余应收。到期日用于判断逾期。"],
  };
  const sourceName = v => v.demo ? (v.source === "demo" ? "演示数据" : "导入示例") : v.source === "empty" ? "暂无经营表" : "本地导入";
  let overview, activeYear, draft, dataBusy = false;
  let noteFile, note, noteBusy = false, savedBusy = false;
  let gaps = new Map();
  const sections = ["tables", "hr", "partner", ...(XF.compact?["poc"]:[]), "meetings", "history"];
  const tab = () => sections.includes(location.hash.slice(1)) ? location.hash.slice(1) : "tables";
  const busy = message => `<span class="in-progress" role="status"><i></i>${esc(message)}</span>`;
  const opt = (value, label, match) => `<option value="${esc(value)}"${value === match ? " selected" : ""}>${esc(label)}</option>`;
  const titleOf = t => overview.schema[t].label;
  const range = v => v.periods.length ? fmt.periodRange(v.periods[0], v.periods.at(-1)) : "暂无会计期";
  const size = file => file.size < 1024 * 1024 ? Math.ceil(file.size / 1024) + " KB" : (file.size / 1048576).toFixed(1) + " MB";
  const entry = item => `insights.html?id=${encodeURIComponent(item.question_id)}`;
  const reveal = el => {
    if (el.getClientRects().length) {
      el.focus({ preventScroll: true });
      if (el.getBoundingClientRect().top < 60 || el.getBoundingClientRect().top > innerHeight * .65)
        el.scrollIntoView({ block: "start" });
    }
  };
  function error(id, e, retry) {
    const box = byId(id);
    const message = e instanceof TypeError ? "无法连接本地服务，请检查服务后重试。" : e?.message || e;
    box.innerHTML = message ? `<div class="in-error">${icon("alert")}<span>${esc(message)}</span>${retry ? `<button class="in-link" data-do="${retry}">重试</button>` : ""}</div>` : "";
    if (message && box.getClientRects().length) box.scrollIntoView({ block: "nearest" });
  }
  function notice(text, action = "") {
    const box = byId("in-notice");
    box.innerHTML = text ? `<div class="in-success">${icon("check")}<span>${esc(text)}</span>${action}
      <button data-do="dismiss" class="in-link" aria-label="关闭消息">${icon("cross")}</button></div>` : "";
    if (text) box.scrollIntoView({ block: "nearest" });
  }
  function confirmAction(title, message, action, info = "", danger = false) {
    const dialog = byId("in-dialog");
    byId("dialog-title").textContent = title;
    byId("dialog-copy").textContent = message;
    byId("dialog-info").innerHTML = info;
    byId("proceed").textContent = action;
    byId("proceed").classList.toggle("in-danger", danger);
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise(resolve => dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true }));
  }
  function route() {
    const here = tab();
    if (here !== "tables" && pasteDialog.open) pasteDialog.close();
    for (const id of sections) {
      byId(id).hidden = id !== here;
      document.querySelector(`.in-tabs a[href="#${id}"]`).setAttribute("aria-current", id === here ? "page" : "false");
    }
    notice();
    byId("data-error").hidden = !["history", "tables"].includes(here);
    if (here==="poc") XF.pocIntake(byId(here));
    if (["hr", "partner"].includes(here)) {
      XF.domainIntake(byId(here), {confirmAction, readFile, fileInput, pasteKind, jsonRows, markdownRows, icon, size});
    }
    window.scrollTo(0, 0);
  }
  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, base64: reader.result.split(",")[1] });
      reader.onerror = () => reject(new Error(`无法读取“${file.name}”，请重新选择。`));
      reader.readAsDataURL(file);
    });
  }
  function fileInput(input, drop, receive) {
    input.onchange = () => { receive([...input.files]); input.value = ""; };
    drop.ondragover = e => { e.preventDefault(); drop.classList.add("in-over"); };
    drop.ondragleave = e => { if (!drop.contains(e.relatedTarget)) drop.classList.remove("in-over"); };
    drop.ondrop = e => {
      e.preventDefault();
      drop.classList.remove("in-over");
      receive([...e.dataTransfer.files]);
    };
  }

  // 经营表、月份缺口与历史版本
  function schemaInfo() {
    return tables.map(t => {
      const table = overview.schema[t];
      return `<details class="in-schema">
        <summary>${icon(t)}<strong>${esc(table.label)}</strong><span>${guides[t][0]}</span>${icon("down")}</summary>
        <div class="in-fields">
          <p>${guides[t][1]}</p>
          <dl>${table.fields.map(f => `<dt>${esc(f.label)}${f.required ? "<em>必填</em>" : ""}</dt><dd>${esc(f.hint || f.key)}</dd>`).join("")}</dl>
        </div>
      </details>`;
    }).join("") + `<details class="in-format"><summary>${icon("info")}金额单位与文件格式${icon("down")}</summary>
      <p>金额默认用元，支持千元、万元、亿元或分。表头和单元格的单位优先。空白值视为缺数，实际为零请填 0。</p>
      <p>Excel 每个工作表放一张表，CSV 或 TSV 每个文件放一张表。JSON 可用行对象数组，或用中英文表名分组。请保留第一行表头。</p>
      <p>每批最多 ${fmt.int(overview.limits.rows)} 行。系统自动匹配列名，预览时可以手动调整。</p>
    </details>`;
  }
  function coverage(v) {
    const first = v.periods[0], last = v.periods.at(-1);
    if (!first) return `<p class="in-muted">导入经营表后，这里会展示各表覆盖的月份和缺口。</p>`;
    const start = Number(first.slice(0, 4)), end = Number(last.slice(0, 4));
    const years = Array.from({ length: end - start + 1 }, (_, i) => String(end - i));
    if (!years.includes(activeYear)) activeYear = years[0];
    const months = Array.from({ length: 12 }, (_, i) => activeYear + String(i + 1).padStart(2, "0"));
    const missing = [], absent = [];
    const rows = tables.map(t => {
      const available = new Set(v.periods_by_table[t]);
      const gaps = months.filter(m => m >= first && m <= last && !available.has(m));
      if (!available.size) absent.push(titleOf(t));
      else if (gaps.length) missing.push(`${titleOf(t)}缺 ${gaps.map(m => Number(m.slice(4))).join("、")} 月`);
      return `<div class="in-coverage">
        <div class="in-row"><strong>${esc(titleOf(t))}</strong><span class="in-muted">${v.counts[t] ? fmt.int(v.counts[t]) + " 行" : "未接入"}</span></div>
        <div class="in-months">${months.map((m, i) => {
          const state = available.has(m) ? "on" : gaps.includes(m) && available.size ? "gap" : "off";
          const hint = `${activeYear} 年 ${i + 1} 月 · ${{on:"有数据", gap:"缺少数据", off:"无数据"}[state]}`;
          return `<span class="in-${state}" title="${hint}" aria-label="${hint}">${i + 1}</span>`;
        }).join("")}</div>
      </div>`;
    }).join("");
    if (absent.length) missing.unshift(absent.join("、") + "未接入");
    return `<div class="in-row in-cal-head"><h3>月份覆盖</h3>
      <select id="in-year" aria-label="查看年份">${years.map(y => opt(y, y + " 年", activeYear)).join("")}</select></div>
      ${rows}${missing.length ? `<p class="in-warn">${esc(missing.join("。"))}。</p>` : ""}
      <p class="in-legend"><span>有数据</span><span>缺月</span><span>未覆盖</span><small>行数按全部期间统计</small></p>`;
  }
  function warnings(v) {
    if (!v.warnings?.length) return "";
    return `<details class="in-format"><summary>${icon("alert")}${v.warnings.length} 条数据提示${icon("down")}</summary>
      ${v.warnings.map(w => `<p>${esc(w)}</p>`).join("")}</details>`;
  }
  function currentInfo(v) {
    return `<div class="in-row"><h2>当前使用</h2><span class="in-status ${v.demo ? "in-demo" : ""}">${sourceName(v)}</span></div>
      <h3 class="in-name">${esc(v.name)}</h3><span class="in-muted">${esc(range(v))}${v.created ? " · " + esc(v.created) + " 导入" : ""}</span>
      <div class="in-totals"><div><b>${fmt.int(v.periods.length)}</b>个月</div><div><b>${fmt.int(v.offices.length)}</b>个代表处</div></div>
      <div id="calendar">${coverage(v)}</div><div id="availability"></div>${warnings(v)}
      <a class="in-link in-history" href="#history">${icon("clock")}查看版本记录${icon("arrow")}</a>`;
  }
  function markGaps() {
    byId("meetings").querySelectorAll("[data-gap]").forEach(el => {
      const reason = gaps.get(el.dataset.gap);
      el.textContent = reason ? "当期缺数 · " + reason : "";
      el.hidden = !reason;
    });
  }
  async function availability(v) {
    gaps = new Map();
    markGaps();
    const box = byId("availability");
    try {
      const f = await XF.api("ops/feed", { uid: XF.uid(), revision: v.revision });
      if (!box.isConnected || f.current.revision !== v.revision) return;
      const missing = f.questions.filter(q => !q.available);
      gaps = new Map(missing.map(q => [q.id, q.reason]));
      const label = f.period ? fmt.period(f.period) : "当前";
      box.innerHTML = `<a class="in-link" href="insights.html?mode=library">${icon("ledger")}${esc(label)} 可分析 ${f.available} / ${f.size} 题${icon("arrow")}</a>`;
      if (missing.length) box.insertAdjacentHTML("beforeend", `<details class="in-format">
        <summary>${icon("info")}查看 ${missing.length} 个问题的缺数原因${icon("down")}</summary>
        <div class="in-reasons">${missing.map(q => `<a href="insights.html?id=${encodeURIComponent(q.id)}">${esc(q.title)}<span>${esc(q.reason)}</span></a>`).join("")}</div>
      </details>`);
      markGaps();
    } catch (_) {
      if (box.isConnected) box.innerHTML = '<a class="in-link" href="insights.html?mode=library">查看问题库 →</a>';
    }
  }
  function historyInfo() {
    return overview.versions.map((v, i) => {
      const active = v.revision === overview.current.revision;
      return `<article class="in-version">
        <div><strong>${esc(v.name)}</strong><p>${sourceName(v)}${v.created ? " · " + esc(v.created) : ""}</p>${warnings(v)}${monthSummary(v, true)}${XF.importReview.history(v)}</div>
        <div>${esc(range(v))}<p>${v.offices.length} 个代表处</p></div>
        <div class="in-counts">${tables.map(t => `<div><b>${fmt.int(v.counts[t])}</b>${esc(titleOf(t))}</div>`).join("")}</div>
        ${active ? '<span class="in-status">使用中</span>' : `<button class="in-btn" data-do="restore" data-version="${i}">${icon("clock")}恢复</button>`}
      </article>`;
    }).join("");
  }
  function renderOverview(data) {
    overview = data;
    activeYear = data.current.latest.slice(0, 4);
    byId("current").innerHTML = currentInfo(data.current);
    availability(data.current);
    byId("schema").innerHTML = schemaInfo();
    byId("versions").innerHTML = historyInfo();
    byId("data-limit").textContent = `每批最多 ${data.limits.files} 份，合计不超过 ${data.limits.bytes / 1048576} MB、${fmt.int(data.limits.rows)} 行。`;
    byId("data-drop").disabled = false;
    byId("paste-open").disabled = false;
    if (draft?.preview && !dataBusy && draft.preview.base !== data.current.revision) {
      draft.dirty = true;
      renderBatch();
    }
  }
  async function loadSources() {
    error("data-error");
    byId("current").innerHTML = byId("versions").innerHTML = busy("读取数据来源…");
    try { renderOverview(await XF.api("ops/sources")); }
    catch (e) {
      byId("current").textContent = byId("versions").textContent = "暂时无法读取版本。";
      error("data-error", e, "reload");
    }
  }

  // 同一批可以有多份文件。改字段、改单位或改名都会让上次预览失效。
  const currentSheet = () => draft.preview.sheets[draft.index];
  function issueList(issues, total, type) {
    if (!total) return "";
    return `<details class="in-issues ${type}"${type === "invalid" ? " open" : ""}>
      <summary>${icon(type === "invalid" ? "alert" : "info")}${total} 条${type === "invalid" ? "待修正" : "提示"}${icon("down")}</summary>
      <ul>${issues.map(i => `<li>${i.row ? "第 " + esc(i.row) + " 行 · " : ""}${i.field ? esc(i.field) + " · " : ""}${esc(i.message)}</li>`).join("")}
      ${total > issues.length ? `<li>仅显示前 ${issues.length} 条。</li>` : ""}</ul></details>`;
  }
  function rawPreview(sheet) {
    const cell = (row, h) => Object.hasOwn(row, h) ? esc(row[h]) : "";
    return `<div class="in-table" tabindex="0" role="region" aria-label="原表样例">
      <table><thead><tr>${sheet.headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${sheet.sample.map(row => `<tr>${sheet.headers.map(h => `<td>${cell(row, h) || "—"}</td>`).join("")}</tr>`).join("")}</tbody></table>
    </div>`;
  }
  function fieldValue(s, header) {
    const first = s.sample[0];
    return header && first && Object.hasOwn(first, header) ? first[header] || "—" : "—";
  }
  // 保留已识别的列和明确选过“不导入”的字段。模型只能补充空位。
  function selectedFields(s) {
    const found = Object.entries(s.fields).filter(([, header]) => header);
    return { ...Object.fromEntries(found), ...draft.mapping[s.id]?.fields };
  }
  function suggestionPanel(s) {
    if (s.table === "skip" || !s.headers.length || !s.rows) return "";
    const fields = selectedFields(s), used = new Set(Object.values(fields));
    const canSuggest = s.headers.some(h => !used.has(h)) &&
      (!s.table || overview.schema[s.table].fields.some(f => !Object.hasOwn(fields, f.key)));
    if (!canSuggest && !s.suggestion) return "";
    return `<div class="in-suggest">
      ${canSuggest ? `<button class="in-btn" id="suggest-fields" data-do="suggest-fields" aria-describedby="suggest-hint">
        ${icon("stars")}让本机模型识别列名</button>` : ""}
      <div>${canSuggest ? '<span id="suggest-hint">只看表名与列名，保留已有匹配。请核对金额单位。</span>' : ""}
        <span id="suggest-result" role="status" tabindex="-1">${esc(s.suggestion || "")}</span>
      </div>
    </div>`;
  }
  async function suggestFields(button) {
    const s = currentSheet(), fields = selectedFields(s), pending = draft.preview;
    const result = byId("suggest-result");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    result.innerHTML = busy("本机模型正在核对列名…");
    finishBatch();
    try {
      const reply = await XF.post("ops/suggest", { name: s.name, headers: s.headers, table: s.table, fields });
      // 请求期间若已切换表、替换文件或更改手工选择，不能把旧建议套到新内容上。
      if (!button.isConnected || draft?.preview !== pending) return;
      if (JSON.stringify(fields) !== JSON.stringify(selectedFields(s))) {
        result.textContent = "你已修改匹配，保留手动选择。需要时可再次识别。";
        return;
      }
      if (!tables.includes(reply.table) || !Object.keys(reply.fields).length) {
        result.textContent = reply.message;
        return;
      }
      const map = draft.mapping[s.id] ||= {};
      map.table = s.table = reply.table;
      map.fields = { ...map.fields, ...reply.fields };
      const used = new Set(Object.values(selectedFields(s)));
      s.ignored = s.headers.filter(h => !used.has(h));
      s.suggested = new Set([...(s.suggested || []), ...Object.keys(reply.fields)]);
      s.suggestion = reply.message;
      s.normalized = {};
      draft.dirty = true;
      byId("sheet-info").innerHTML = sheetInfo();
      const badge = byId("batch").querySelector(".in-sheets [aria-pressed=true] span");
      badge.className = "in-warn";
      badge.textContent = "待核对";
      byId("suggest-result").focus({ preventScroll: true });
    } catch (e) {
      if (button.isConnected) result.textContent = e?.message || "模型暂时不可用，可继续手动选择。";
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      if (draft?.preview === pending && byId("batch-finish")) finishBatch();
    }
  }
  function fieldRows(s, map) {
    return `<div class="in-mapping">
      <div class="in-map-row"><span>经营字段</span><span>原表列名</span><span>首行样例</span><span>填写说明</span></div>
      ${overview.schema[s.table].fields.map(f => {
        const header = map.fields?.[f.key] ?? s.fields[f.key] ?? "";
        const suggested = s.suggested?.has(f.key);
        const normalized = s.normalized?.[f.key];
        return `<label class="in-map-row${suggested ? " in-proposed" : ""}">
          <span>${esc(f.label)}${f.required ? "<em>必填</em>" : ""}${suggested ? '<small>模型建议</small>' : ""}</span>
          <select aria-label="匹配${esc(f.label)}" data-field="${f.key}" class="${f.required && !header ? "in-required" : ""}">
            ${opt("", f.required ? "请选择" : "不导入", header)}${s.headers.map(h => opt(h, h, header)).join("")}
          </select><span class="in-sample">${esc(fieldValue(s, header))}
            ${normalized ? `<small class="in-normalized">换算值 · ${esc(normalized)}</small>` : ""}
          </span><span>${esc(f.hint)}</span>
        </label>`;
      }).join("")}
    </div>`;
  }
  function sheetInfo() {
    const s = currentSheet(), map = draft.mapping[s.id] || {};
    const type = s.table, matched = tables.includes(type);
    const global = list => list.filter(i => !i.sheet);
    const errors = [...global(draft.preview.errors), ...s.errors];
    const hints = [...global(draft.preview.warnings), ...s.warnings];
    const ignored = s.ignored.length ? `<p class="in-muted in-ignored">未匹配的列 · ${esc(s.ignored.join("、"))}</p>` : "";
    return `<div class="in-sheet-settings">
      <label>导入为<select id="sheet-type" aria-label="选择工作表类型">
        ${!type ? '<option value="" disabled selected>待选择</option>' : ""}
        ${tables.map(t => opt(t, titleOf(t), type)).join("")}${opt("skip", "跳过这张表", type)}
      </select></label>
      ${matched ? `<label>默认金额单位<select id="sheet-unit">
        ${overview.units.map(u => opt(u, u, map.unit || s.unit)).join("")}</select></label>
        <span class="in-muted">原表标注优先</span>` : ""}
      <button class="in-link" data-do="reset-sheet">${icon("refresh")}重新识别</button>
    </div>
    ${suggestionPanel(s)}
    <div class="in-sheet-issues" ${s.suggestion ? "hidden" : ""}>
      ${issueList(errors, s.error_count + global(draft.preview.errors).length, "invalid")}
      ${issueList(hints, s.warning_count + global(draft.preview.warnings).length, "warning")}
    </div>
    ${matched ? `<div class="in-row in-map-head">
      <h3>字段匹配</h3>
      <span class="in-muted">${fmt.int(s.rows)} 行 · ${esc(guides[type][0])}</span>
      </div>
      ${ignored}${fieldRows(s, map)}
      <details class="in-format"><summary>查看原表前 ${s.sample.length} 行${icon("down")}</summary>${rawPreview(s)}</details>`
      : `<p>${type === "skip" ? "本次将跳过这张表。" : "请先选择表类型，系统会重新匹配列名。"}</p>${rawPreview(s)}`}`;
  }
  const canUpdate = () => overview.current.source === "import" && !overview.current.demo;
  function monthSummary(p, compact = false) {
    const update = p.update;
    if (!update) return "";
    const entries = tables.flatMap(t => update.changes[t].map(change => ({ ...change, t })));
    const kept = tables.reduce((n, t) => n + update.kept[t], 0);
    const missing = entries.reduce((n, r) => n + r.omitted, 0);
    const labels = entries.map(r => `<li>
      <span>${esc(titleOf(r.t))} · ${esc(r.period)}</span>
      <strong class="${r.before ? "in-warn" : "in-ok"}">${r.before ? "重报 "+fmt.int(r.before)+" → " : "新增 "}${fmt.int(r.after)} 行</strong>
    </li>`).join("");
    const warning = missing ? `<p class="in-warn">${icon("alert")}重报的月份有 ${fmt.int(missing)} 条原记录未出现，采用后将不再计入。请确认每张重报表都包含当月全部记录。</p>` : "";
    return `<div class="in-roll-forward">${warning}
        <details ${compact ? "" : "open"}>
          <summary>沿用「${esc(update.from_name)}」${fmt.int(kept)} 行，查看本次更新范围 ${icon("down")}</summary>
          <ul>${labels}</ul>
        </details></div>`;
  }
  function importMode(p) {
    if (!canUpdate() || p.demo) return "";
    return `<div class="in-batch-mode">
      <label>导入方式<select id="batch-mode" aria-describedby="batch-hint">
        ${opt("replace", "整批替换", draft.mode)}
        ${opt("months", "按月更新", draft.mode)}
      </select></label>
      <span id="batch-hint">${draft.mode === "months"
        ? "按表更新本批所含的完整月份。其他表和月份沿用当前版本。"
        : "只用本批数据。补报新月份可选“按月更新”，保留原有历史。"}</span>
      ${!draft.dirty && p.ok ? monthSummary(p) : ""}
    </div>`;
  }
  function finishBatch() {
    const p = draft.preview;
    const review = byId("batch-review");
    if (byId("suggest-fields")?.getAttribute("aria-busy") === "true") {
      if (review) review.hidden = true;
      byId("batch-finish").innerHTML = '<span class="in-muted">列名识别中，你仍可手动选择或退出预览。</span>';
      return;
    }
    const dirty = draft.dirty || p.name !== draft.name;
    const ready = !dirty && p.ok && p.token;
    const plan = byId("batch").querySelector(".in-roll-forward");
    if (plan) plan.hidden = !ready;
    const total = tables.reduce((sum, t) => sum + p.counts[t], 0);
    const label = dirty ? "调整后请重新核对。" : ready ?
      `共 ${fmt.int(total)} 行 · ${p.offices.length} 个代表处 · ${range(p)}` :
      `请先修正 ${p.error_count} 处问题，再重新核对。`;
    const needsCheck = ready && p.review?.groups.some(g => g.check);
    byId("batch-finish").innerHTML = `<span class="${ready ? "in-ok" : "in-warn"}">${icon(ready ? "check" : "info")}${esc(label)}</span>
      ${needsCheck ? '<button class="in-link" type="button" data-do="review-changes">核对关键变更</button>' : ""}
      <button class="in-btn in-primary" data-do="${ready ? "commit" : "recheck"}">${ready ? "采用此版本" : "重新核对"}${icon(ready ? "arrow" : "refresh")}</button>`;
    if (review) {
      review.hidden = !ready;
      XF.importReview.sync(review);
    }
  }
  function renderBatch() {
    const box = byId("batch");
    box.hidden = !draft;
    byId("data-start").hidden = !!draft;
    box.innerHTML = "";
    if (!draft) return;
    const p = draft.preview;
    const files = draft.files.map((f, i) => `<span class="in-file">${icon("table")}<span>${esc(f.name)}</span>
      ${pasted.has(f) ? `<button class="in-link" data-do="paste" data-file="${i}" aria-label="编辑${esc(f.name)}" aria-haspopup="dialog">编辑</button>` : ""}
      <button class="in-link" data-do="remove-file" data-file="${i}" aria-label="移除${esc(f.name)}">${icon("cross")}</button></span>`).join("");
    box.innerHTML = `<div class="in-row"><h2>核对经营表</h2>
      <button class="in-link" data-do="cancel">${icon("back")}退出预览</button>
      </div><div class="in-files">${files}<span class="in-actions">
      <button class="in-link" data-do="pick">${icon("plus")}添加文件</button>
      <button class="in-link" data-do="paste" aria-haspopup="dialog">${icon("paste")}粘贴表格</button></span></div>`;
    if (!p) {
      box.insertAdjacentHTML("beforeend", '<button class="in-btn" data-do="recheck">重新核对</button>');
      return;
    }
    box.insertAdjacentHTML("beforeend", `<label class="in-batch-name">版本名称<input id="batch-name" type="text" maxlength="80" value="${esc(draft.name)}"></label>
      ${importMode(p)}
      <div class="in-sheets" aria-label="选择工作表">
        ${p.sheets.map((s, i) => `<button data-do="sheet" data-index="${i}" aria-pressed="${draft.index === i}" title="${esc(s.file)} · ${esc(s.name)}">
          ${esc(s.name)}<span class="${s.error_count ? "in-warn" : ""}">${s.table === "skip" ? "已跳过" : s.error_count ? s.error_count + " 处问题" : fmt.int(s.valid) + " 行"}</span></button>`).join("")}
      </div>
      <div id="sheet-info">${sheetInfo()}</div>
      <div id="batch-review"></div>
      <div class="in-finish" id="batch-finish"></div>`);
    XF.importReview.mount(byId("batch-review"), p, "operations");
    const selected = box.querySelector(".in-sheets [aria-pressed=true]");
    if (selected) selected.parentElement.scrollLeft = selected.offsetLeft - selected.parentElement.offsetLeft;
    finishBatch();
  }
  async function previewBatch() {
    if (!draft || dataBusy) return;
    dataBusy = true;
    notice();
    error("data-error");
    byId("data-start").hidden = true;
    const box = byId("batch");
    box.hidden = false;
    box.innerHTML = busy("正在识别工作表，核对字段和记录…");
    reveal(box);
    try {
      const files = await Promise.all(draft.files.map(readFile));
      if (!canUpdate()) draft.mode = "replace";
      const p = await XF.post("ops/preview", { files, name: draft.name, mapping: draft.mapping,
        mode: draft.mode, base: overview.current.revision, deduplicate:true });
      if (p.demo && draft.mode === "months") draft.mode = "replace";
      if (!p.sheets.length) throw new Error("没有找到工作表，请检查文件。");
      if (p.base !== overview.current.revision) {
        renderOverview(await XF.api("ops/sources"));
        if (tab() === "tables") notice("使用中的经营表已变化，请核对当前版本后再采用。");
      }
      draft.name = p.name;
      const firstError = p.sheets.findIndex(s => s.error_count);
      draft.index = firstError >= 0 ? firstError : Math.min(draft.index, p.sheets.length - 1);
      draft.preview = p;
      draft.dirty = p.base !== overview.current.revision;
      renderBatch();
    } catch (e) {
      draft.preview = null;
      if (e.message?.includes("版本已变更")) await loadSources();
      renderBatch();
      error("data-error", e);
    } finally { dataBusy = false; }
  }
  // 只响应输入框内的主动粘贴。原文随草稿文件释放，便于预览报错后修正。
  const pasted = new WeakMap();
  const pasteDialog = byId("paste-dialog"), pasteBox = byId("paste-table");
  let editIndex = -1;

  function pasteKind(text) {
    const content = text.trimStart();
    if (!content) return "";
    if (/^[\[{]/.test(content)) return "JSON";
    const [first, second = ""] = content.split("\n", 2);
    if (first.includes("\t")) return "TSV";
    if (first.startsWith("|") || (first.includes("|") && second.includes("|") && /^(\||:?-)/.test(second.trimStart()))) return "Markdown";
    return "CSV";
  }
  function jsonRows(text) {
    // 数组和分表对象原样提交。单行对象和 JSON Lines 只补外层分隔符，
    // 不重写原始键值，以免吞掉重复列或损失大整数精度。
    text = text.replace(/^\uFEFF/, "");
    if (!text.trimStart().startsWith("{")) return text;
    try {
      return Object.values(JSON.parse(text)).some(Array.isArray) ? text : "[" + text + "]";
    } catch {
      const rows = [];
      for (const [line] of text.matchAll(/[^\n]+/g)) {
        const value = line.trim();
        if (!value) continue;
        // 非逐行 JSON 时按原文提交，由文件解析器给出统一错误。
        if (!value.startsWith("{") || !value.endsWith("}")) return text;
        rows.push(value);
        if (rows.length > overview.limits.rows) throw new Error(`每批最多 ${fmt.int(overview.limits.rows)} 行，请减少粘贴内容。`);
      }
      return rows.length > 1 ? "[" + rows.join(",\n") + "]" : text;
    }
  }
  function markdownRows(text,limits=overview.limits) {
    const limit = limits.rows || 50000, columns = limits.columns || 128;
    const lines = text.trim().split("\n", limit + 3);
    if (lines.length > limit + 2) throw new Error(`每批最多 ${fmt.int(limit)} 行，请减少粘贴内容。`);
    const cells = line => line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/, columns + 1)
      .map(v => v.trim().replace(/\\\|/g, "|"));
    const width = cells(lines[0]).length, divider = cells(lines[1] || "");
    if (width > columns) throw new Error(`每张表最多 ${columns} 列，请减少粘贴内容。`);
    if (lines.length < 3 || width < 2 || divider.length !== width || !divider.every(v => /^:?-{3,}:?$/.test(v)))
      throw new Error("请粘贴一张完整的 Markdown 表格，保留表头、分隔行和数据行。");
    return lines.map((line, i) => {
      if (i === 1) return ""; // 保留原始行号，便于按预览提示定位。
      const fields = cells(line);
      if (fields.length !== width || fields.every(v => /^:?-{3,}:?$/.test(v)))
        throw new Error(`第 ${i + 1} 行与表头不符。每次请只粘贴一张表，单元格中的 | 写成 \\|。`);
      return fields.map(v => '"' + v.replace(/"/g, '""') + '"').join(",");
    }).join("\n");
  }
  function syncPaste() {
    const kind = pasteKind(pasteBox.value);
    byId("paste-next").disabled = !kind;
    byId("paste-format").textContent = kind ? `${kind === "TSV" ? "制表符" : kind} · 待核对` : "核对后再确认采用";
    error("paste-error");
  }
  function openPaste(index) {
    editIndex = index;
    byId("paste-name").textContent = index < 0 ? "粘贴表格" : "编辑粘贴内容";
    byId("paste-reset").hidden = index < 0;
    pasteBox.value = index < 0 ? "" : pasted.get(draft.files[index]);
    syncPaste();
    pasteDialog.showModal();
  }
  pasteBox.oninput = syncPaste;
  byId("paste-close").onclick = () => pasteDialog.close();
  pasteDialog.onclose = () => {
    if (!pasteDialog.open) { pasteBox.value = ""; editIndex = -1; }
  };
  byId("paste-form").onsubmit = event => {
    event.preventDefault();
    const raw = pasteBox.value, kind = pasteKind(raw);
    if (!kind || dataBusy) return;
    if (new Blob([raw]).size > overview.limits.bytes)
      return error("paste-error", `每批最多 ${overview.limits.bytes / 1048576} MB，请减少粘贴内容。`);
    const ext = kind === "Markdown" ? "csv" : kind.toLowerCase();
    let n = 1;
    while (draft?.files.some((f, i) => i !== editIndex && f.name.startsWith(`粘贴表 ${n}.`))) n++;
    try {
      const body = kind === "Markdown" ? markdownRows(raw) : kind === "JSON" ? jsonRows(raw) : raw;
      const file = new File([body], `粘贴表 ${n}.${ext}`);
      pasted.set(file, raw);
      addFiles([file], editIndex);
    } catch (err) { error("paste-error", err); }
  };

  function addFiles(files, replace = -1) {
    if (!overview || dataBusy || !files.length) return;
    const all = [...(draft?.files || [])], lim = overview.limits;
    if (replace < 0) all.push(...files);
    else all[replace] = files[0];
    if (all.some(f => !/\.(xlsx|csv|tsv|txt|json)$/i.test(f.name))) return error("data-error", "请选择 XLSX、CSV、TSV、TXT 或 JSON 文件。");
    if (all.length > lim.files || all.reduce((n, f) => n + f.size, 0) > lim.bytes)
      return error(pasteDialog.open ? "paste-error" : "data-error", `每批最多 ${lim.files} 份，合计不超过 ${lim.bytes / 1048576} MB。`);
    draft ||= { name: "", mapping: {}, index: 0, mode: "replace" };
    if (pasteDialog.open) {
      pasteDialog.close();
      if (!draft.named) draft.name = "";
      if (replace >= 0) {
        // 编辑可能改变列名或工作表数量，仅重识别被编辑的那份内容。
        for (const key of Object.keys(draft.mapping)) if (key.startsWith(replace + ":")) delete draft.mapping[key];
        draft.index = Math.max(0, draft.preview?.sheets.findIndex(s => s.id.startsWith(replace + ":")) ?? 0);
      } else draft.index = draft.preview?.sheets.length || 0;
    }
    draft.files = all;
    previewBatch();
  }
  function cancelBatch() {
    draft = null;
    error("data-error");
    renderBatch();
    if (tab() === "tables") byId("data-drop").focus();
  }
  function removeFile(index) {
    draft.files.splice(index, 1);
    if (!draft.files.length) return cancelBatch();
    // 工作表 ID 含原文件的下标，移除一份后保留其他文件的手动匹配。
    const mapping = {};
    for (const [id, map] of Object.entries(draft.mapping)) {
      const [file, sheet] = id.split(":").map(Number);
      if (file !== index) mapping[`${file > index ? file - 1 : file}:${sheet}`] = map;
    }
    draft.mapping = mapping;
    if (!draft.named) draft.name = "";
    draft.preview = null;
    previewBatch();
  }
  function changes(v) {
    const before = overview.current;
    return `<div class="in-change">
      <div><span>表内行数</span><span>当前</span><span>切换后</span></div>
      ${tables.map(t => `<div><span>${esc(titleOf(t))}</span><span>${fmt.int(before.counts[t])}</span>
        <strong class="${v.counts[t] ? "in-ok" : "in-warn"}">${v.counts[t] ? fmt.int(v.counts[t]) : "未接入"}</strong></div>`).join("")}</div>`;
  }
  async function switchVersion(v, restore) {
    const old = overview.current;
    const action = restore ? "恢复版本" : "确认采用";
    const update = !restore && !!v.update;
    const message = update ? "每张表只更新以下月份。带“重报”的月份将整月替换，其他月份和表会保留。"
      : `将整体替换“${old.name}”的经营表，未接入的表不会沿用旧数据。可从版本记录恢复。`;
    const plan = update ? monthSummary(v) : "";
    const choice = update && v.carry_count ? `<label class="in-task-choice"><input type="checkbox" id="carry-tasks">
      <span>在新版继续跟进我的 ${fmt.int(v.carry_count)} 条未结事项
        <small>仅复制最早更新月之前的记录。旧版全部保留。</small></span></label>` : "";
    if (!await confirmAction(`切换到“${v.name}”？`, message, action, plan + changes(v) + choice)) return;
    dataBusy = true;
    error("data-error");
    try {
      const next = restore ?
        await XF.post("ops/restore", { revision: v.revision, base: old.revision }) :
        await XF.post("ops/commit", { token: v.token, ...XF.importReview.payload(byId("batch-review")),
          carry: byId("carry-tasks")?.checked === true });
      if (!restore) draft = null;
      if (draft) draft.dirty = true;
      renderOverview(next);
      renderBatch();
      notice(`已使用“${next.current.name}”`, '<a class="in-link" href="insights.html">查看经营发现 →</a>');
      loadMeetings();
    } catch (e) {
      if (draft?.preview) {
        draft.dirty = true;
        finishBatch();
      }
      await loadSources();
      error("data-error", e);
    } finally { dataBusy = false; }
  }

  // 纪要的原文和上传文件只用于本次提取。所有候选都默认不勾选。
  const textBox = byId("note-text");
  function syncNoteForm() {
    const length = [...textBox.value].length;
    byId("note-file-info").hidden = !noteFile;
    byId("note-file-info").innerHTML = noteFile ? `${icon("notes")}<strong>${esc(noteFile.name)}</strong><span class="in-muted">${size(noteFile)}</span>` : "";
    textBox.hidden = !!noteFile;
    byId("note-size").textContent = length ? `${fmt.int(length)} / 80,000 字` : "DOCX、MD、TXT · 最多 6 MB";
    byId("note-size").classList.toggle("in-warn", length > 80000);
    byId("example").hidden = byId("attach").hidden = !!(noteFile || length);
    byId("clear-note").hidden = !noteFile && !length;
    byId("extract").disabled = noteBusy || length > 80000 || (!noteFile && !textBox.value.trim());
  }
  function attachNote(files) {
    if (noteBusy || !files.length) return;
    if (textBox.value || noteFile) return error("note-error", "请先清空已填的纪要，再选择新文件。");
    const [file] = files;
    if (files.length !== 1 || !/\.(docx|md|txt)$/i.test(file.name) || file.size > 6 * 1048576)
      return error("note-error", "请一次选择一份不超过 6 MB 的 DOCX、MD 或 TXT 纪要。");
    noteFile = file;
    error("note-error");
    syncNoteForm();
  }
  function editNote(reset = false) {
    if (reset) {
      noteFile = null;
      byId("note-form").reset();
    }
    note = null;
    error("note-error");
    byId("note-start").hidden = false;
    byId("note-preview").hidden = true;
    byId("note-preview").innerHTML = "";
    syncNoteForm();
  }
  function selectedItems() {
    return [...byId("note-preview").querySelectorAll("input:checked")].map(input => note.items[Number(input.value)]);
  }
  function syncSelection() {
    const n = selectedItems().length;
    byId("select-all").textContent = n === note.items.length ? "取消全选" : "全选";
    byId("save-note").disabled = !n || noteBusy;
    byId("save-note").textContent = n ? `加入推荐（${n}）` : "加入推荐";
  }
  function renderNote() {
    const box = byId("note-preview");
    box.innerHTML = `<div class="in-row"><h2>选择关注点</h2>
        <button class="in-link" data-do="edit">${icon("back")}返回编辑</button></div>
      <h3 class="in-name">${esc(note.title)}</h3>
      <span class="in-muted">${esc(note.date)} · ${esc(note.provider)} · 已读取 ${fmt.int(note.chars)} 字</span>
      ${note.message ? `<p class="in-muted">${esc(note.message)}</p>` : ""}
      ${note.items.length ? `<div class="in-options">${note.items.map((item, i) => `
          <label class="in-choice"><input type="checkbox" value="${i}">
            <span><small>${esc(item.topic)}</small><strong>${esc(item.question)}</strong>
            <span class="in-quote">${esc(item.quote)}</span><span data-gap="${esc(item.question_id)}" hidden></span></span>
          </label>`).join("")}</div>
        <div class="in-finish"><button class="in-link" id="select-all" data-do="select-all"></button>
          <button class="in-btn in-primary" id="save-note" data-do="save-note" disabled></button></div>`
        : '<button class="in-btn" data-do="edit">调整纪要后重试</button>'}`;
    if (note.items.length) syncSelection();
    markGaps();
  }
  async function extract(event) {
    event.preventDefault();
    if (noteBusy || byId("extract").disabled) return;
    noteBusy = true;
    notice();
    error("note-error");
    byId("note-start").hidden = true;
    const box = byId("note-preview");
    box.hidden = false;
    box.innerHTML = `${busy("正在提取经营议题…")}<p class="in-muted">本地分析需要一些时间，可以切换到经营表，稍后回来核对。</p>`;
    try {
      const data = noteFile ? { file: await readFile(noteFile) } : { text: textBox.value };
      data.title = byId("note-title").value.trim();
      data.date = byId("note-date").value;
      note = await XF.post("ops/meeting/preview", data);
      renderNote();
      reveal(box);
    } catch (e) {
      editNote();
      error("note-error", e);
    } finally {
      noteBusy = false;
      syncNoteForm();
    }
  }
  function savedInfo(m) {
    const guide = m.scope === "guide";
    return `<details class="in-saved">
      <summary><span><strong>${esc(m.title)}</strong><span class="in-muted">${guide ? "初始方向 · " : ""}${esc(m.date)} · ${m.items.length} 个关注点</span></span>${icon("down")}</summary>
      ${m.items.map(x => `<div class="in-question"><small>${esc(x.topic)}</small>
        <a href="${entry(x)}">${esc(x.question)} ${icon("arrow")}</a><div class="in-quote">${esc(x.quote)}</div>
        <span data-gap="${esc(x.question_id)}" hidden></span></div>`).join("")}
      <div class="in-row"><span class="in-muted">${esc(m.provider)}</span>
        <button class="in-link" data-do="${guide ? "hide" : "delete"}" data-note="${esc(m.id)}">${guide ? "隐藏" : icon("trash") + "删除"}</button></div>
    </details>`;
  }
  let requestId = 0;
  async function loadMeetings() {
    const id = ++requestId;
    error("list-error");
    const list = byId("saved");
    try {
      const data = await XF.api("ops/meetings", { uid: XF.uid() });
      if (id !== requestId) return;
      const { model, meetings } = data;
      byId("model").innerHTML = model.online ? `<span class="in-status">${esc(model.id)}</span>` : "模型离线 · 规则提取";
      byId("note-count").textContent = `${meetings.length} 份纪要`;
      list.innerHTML = (meetings.length ? meetings.map(savedInfo).join("") :
        `<div class="in-empty">${icon("notes")}<h3>还没有推荐来源</h3><p>从会议纪要中选出的关注点会显示在这里。</p></div>`)
        + (data.guide_hidden ? `<button class="in-link in-history" data-do="restore-guide">${icon("clock")}恢复初始方向</button>` : "")
        + '<p class="in-footnote">纪要影响本浏览器的推荐顺序。分析结果以当前经营表为准。</p>';
      markGaps();
    } catch (e) {
      if (id !== requestId) return;
      list.textContent = byId("model").textContent = byId("note-count").textContent = "";
      error("list-error", e, "reload-notes");
    }
  }
  async function saveNote() {
    const items = selectedItems();
    if (!items.length) return;
    noteBusy = true;
    syncSelection();
    error("note-error");
    try {
      const data = await XF.post("ops/meeting/save", { token: note.token, selected: items.map(x => x.id) });
      editNote(true);
      const first = items[0];
      if (tab() === "meetings") notice(data.duplicate ? `已合并同一份纪要，共 ${data.meeting.items.length} 个关注点` : `已加入 ${items.length} 个关注点`,
        `<a class="in-link" href="index.html">回到驾驶舱</a><a class="in-link" href="${entry(first)}">查看经营发现 →</a>`);
      await loadMeetings();
    } catch (e) { error("note-error", e); }
    finally {
      noteBusy = false;
      if (note) syncSelection();
    }
  }
  async function changeMeeting(action, id) {
    const restore = action === "restore-guide", hide = action === "hide";
    if (!restore && !await confirmAction(hide ? "隐藏初始方向？" : "删除这份纪要的关注点？",
      hide ? "初始方向将退出推荐，可以在这里恢复。" : "此来源下的问题和摘录将一并删除。经营表不会变化。",
      hide ? "隐藏" : "确认删除", "", !hide)) return;
    savedBusy = true;
    notice();
    try {
      if (restore) await XF.post("ops/meeting/restore", {});
      else await XF.post("ops/meeting/remove", { id });
      await loadMeetings();
      if (tab() === "meetings") notice(restore ? "已恢复初始方向" : hide ? "已隐藏初始方向" : "已删除所选纪要的关注点");
    } catch (e) { error("list-error", e); }
    finally { savedBusy = false; }
  }

  // 不通过 URL 或本地存储传递源文件、纪要或预览令牌。
  fileInput(byId("data-files"), byId("data-zone"), addFiles);
  byId("data-zone").onclick = e => {
    if (!e.target.closest("button")) byId("data-drop").click();
  };
  fileInput(byId("note-file"), byId("note-drop"), attachNote);
  byId("note-form").onsubmit = extract;
  textBox.oninput = () => { error("note-error"); syncNoteForm(); };
  byId("note-preview").onchange = syncSelection;
  byId("current").onchange = e => {
    if (e.target.id !== "in-year") return;
    activeYear = e.target.value;
    byId("calendar").innerHTML = coverage(overview.current);
    byId("in-year").focus();
  };
  byId("batch").oninput = e => {
    if (e.target.id !== "batch-name" || dataBusy) return;
    draft.name = e.target.value;
    draft.named = true;
    finishBatch();
  };
  byId("batch").onchange = e => {
    const el = e.target;
    if (!el.matches("select") || dataBusy) return;
    if (el.id === "batch-mode") {
      draft.mode = el.value;
      return previewBatch();
    }
    const s = currentSheet();
    const map = draft.mapping[s.id] ||= {};
    if (el.id === "sheet-type") {
      draft.mapping[s.id] = { table: el.value };
      return previewBatch();
    }
    // 源字段或金额单位变动后，必须重新核对才能展示新的换算值。
    s.normalized = {};
    byId("sheet-info").querySelectorAll(".in-normalized").forEach(node => node.remove());
    if (el.id === "sheet-unit") map.unit = el.value;
    if (el.dataset.field) {
      map.fields ||= {};
      map.fields[el.dataset.field] = el.value;
      if (s.suggested?.delete(el.dataset.field)) {
        el.closest("label").classList.remove("in-proposed");
        el.closest("label").querySelector("small")?.remove();
        s.suggestion = "已调整模型建议，请重新核对当前匹配和金额单位。";
        byId("suggest-result").textContent = s.suggestion;
      }
      el.closest("label").querySelector(".in-sample").textContent = fieldValue(s, el.value);
      if (el.value) el.classList.remove("in-required");
      const ignored = byId("sheet-info").querySelector(".in-ignored");
      if (ignored) ignored.hidden = true;
    }
    draft.dirty = true;
    finishBatch();
  };
  byId("main").addEventListener("click", e => {
    const button = e.target.closest("button[data-do]");
    if (!button || button.disabled) return;
    const { do: action, file, index, version } = button.dataset;
    if (action === "dismiss") return notice();
    if (button.closest("#saved") && !savedBusy) return changeMeeting(action, button.dataset.note);
    if (button.closest("#meetings")) {
      if (noteBusy) return;
      switch (action) {
        case "reload-notes": return loadMeetings();
        case "attach": return byId("note-file").click();
        case "clear-note":
          noteFile = null; textBox.value = ""; error("note-error"); syncNoteForm(); textBox.focus(); return;
        case "example":
          if (!byId("note-title").value) byId("note-title").value = "月度经营例会 · 示例";
          textBox.value = "会上要求关注各代表处的费用执行进度，重点核查差旅费是否超预算。\n应收账款要优先跟进大额逾期客户，明确回款安排。\n请逐项检查 AI 软件固定码项目的计划完成日，找出进度停滞的项目。";
          error("note-error"); syncNoteForm(); textBox.focus(); return;
        case "edit": editNote(); textBox.focus(); return;
        case "select-all": {
          const all = selectedItems().length === note.items.length;
          byId("note-preview").querySelectorAll("input").forEach(cb => { cb.checked = !all; });
          return syncSelection();
        }
        case "save-note": return saveNote();
      }
      return;
    }
    if (dataBusy) return;
    switch (action) {
      case "reload": return loadSources();
      case "pick": return byId("data-files").click();
      case "paste": return openPaste(file == null ? -1 : Number(file));
      case "remove-file": return removeFile(Number(file));
      case "cancel": return cancelBatch();
      case "sheet":
        draft.index = Number(index);
        byId("batch").querySelectorAll("[data-do=sheet]").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
        byId("sheet-info").innerHTML = sheetInfo();
        finishBatch();
        return;
      case "reset-sheet": delete draft.mapping[currentSheet().id]; return previewBatch();
      case "suggest-fields": return suggestFields(button);
      case "recheck": return previewBatch();
      case "review-changes": return byId("batch-review").scrollIntoView({block:"start"});
      case "commit": return switchVersion(draft.preview, false);
      case "restore": return switchVersion(overview.versions[Number(version)], true);
    }
  });
  XF.agent.register("sources.html",{getState:()=>["hr","partner"].includes(tab())?{mode:tab()}:{}});
  window.addEventListener("hashchange", route);
  route();
  syncNoteForm();
  loadSources();
  loadMeetings();
  document.dispatchEvent(new CustomEvent("xf:ready"));
})();
