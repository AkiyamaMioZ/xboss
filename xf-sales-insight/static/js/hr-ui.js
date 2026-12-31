/* 人效台账录入、来源标记和行内编辑。 */
(function () {
  "use strict";
  const { esc } = XF;

  // ---------------------------------------------------------------- 来源标记
  const SRC = { system: "系统", manual: "手工", import: "表格导入", crawl: "系统采集", revert: "撤销", mixed: "含人工调整", person: "含个人调整", team: "团队口径" };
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

  // ---------------------------------------------------------------- 状态块
  const skeleton = (h = 220) => `<div class="skel" style="height:${h}px"></div>`;
  const errorBox = (msg, id) => `<div class="err-box">${esc(msg || "数据暂时取不到")}<button type="button" class="btn" ${id ? `id="${id}"` : 'data-a="retry"'}>重试</button></div>`;

  window.HRUI = { SRC, legend, ev, bindEditors, skeleton, errorBox };
})();
