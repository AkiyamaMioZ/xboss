/* 经营分析。每一级保存自己的 DOM（含未提交的文字、已选答案及图表滚动位置）。
 * 返回时不重复生成一对分析，也不将同一次反馈重复计入样本。 */
(function () {
  "use strict";
  const { esc, fmt } = XF;
  let root, trigger, stack = [];
  const current = () => stack[stack.length - 1];
  const paths = {
    x: "M5 5l14 14M19 5 5 19", back: "M20 12H4m7-7-7 7 7 7",
    out: "M6 18 18 6M7 6h11v11", next: "m9 6 6 6-6 6",
    send: "M12 20V4m-7 7 7-7 7 7", check: "M4 12l5 5L20 6",
    book: "M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2zm0 14a2 2 0 0 1 2-2h13M8 7h7M8 11h5",
    write: "m14 5 5 5M4 20l5-1L21 7l-4-4L5 15z", ask: "M4 16a9 9 0 1 1 4 4l-5 1zM9 12h6m-3-3v6"
  };
  const icon = key => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[key] + '"/></svg>';
  const sign = value => (value > 0 ? "+" : "") + fmt.money(value);
  const periodLabel = p => (p || "").replace(/^(\d{4})(\d{2})$/, "$1 年 $2 月");
  const pageURL = url => /^\/?[\w-]+\.html(?:\?|$)/.test(url) ? url : "#";
  const href = url => esc(pageURL(url));
  const err = (msg, retry) => `<div class="drill-err" role="alert">${esc(msg)} <button data-a="${retry}">重试</button></div>`;

  function mount() {
    if (root) return;
    root = document.createElement("dialog");
    root.className = "drill";
    root.setAttribute("aria-labelledby", "drill-title");
    document.body.appendChild(root);
    root.addEventListener("cancel", e => { e.preventDefault(); close(); });
    root.addEventListener("keydown", e => {
      e.stopPropagation(); // “/”和 Esc 不再触发背景的助手和点子栏。
      // 长合同列表仅占一个 Tab 停靠位。方向键逐条查看，Home / End 直达首末项。
      if (e.target.matches(".dc-row, .dc-point")) {
        const row = e.target.matches(".dc-row");
        const keys = row ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
        const group = e.target.parentElement;
        const target = e.key === "Home" ? group.querySelector("[data-i]") :
          e.key === "End" ? group.lastElementChild :
          e.key === keys[0] ? e.target.previousElementSibling :
          e.key === keys[1] ? e.target.nextElementSibling : null;
        if (target?.matches("[data-i]")) { e.preventDefault(); target.focus(); return; }
      }
      if (e.key !== "Tab") return;
      const focusable = [...root.querySelectorAll(":is(a[href],button,select,input,textarea):not([tabindex='-1'])")]
        .filter(el => !el.disabled && el.offsetParent);
      const first = focusable[0], last = focusable.at(-1);
      if (e.shiftKey && (e.target === first || e.target === current().el)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && e.target === last) { e.preventDefault(); first?.focus(); }
    });
    root.addEventListener("focusin", e => {
      if (!e.target.matches(".dc-row, .dc-point")) return;
      const prev = e.target.parentElement.querySelector('[tabindex="0"]');
      if (prev) prev.tabIndex = -1;
      e.target.tabIndex = 0;
    });
    root.addEventListener("click", e => {
      if (e.target === root) return close();
      const a = e.target.closest("[data-a]");
      if (a) onClick(a);
    });
    root.addEventListener("change", e => {
      if (e.target.name === "group") regroup({ group: e.target.value });
    });
    root.addEventListener("submit", e => {
      e.preventDefault();
      if (e.target.classList.contains("ai-follow")) follow(current());
      if (e.target.classList.contains("ai-custom")) choose(current(), "c");
    });
  }

  function track(s, kind, extra = {}) {
    const d = s.data, sub = d?.subject || s.subject;
    XF.track({ kind, item: s.item || sub.id, rule: sub.rule, dim: sub.group || sub.dim,
      value: sub.value, segment: sub.segment, domain: sub.domain || "经营",
      text: d?.title || sub.title, ...extra });
  }
  function pause(s) {
    if (!s) return;
    if (s.data) track(s, "dwell", { dwell_ms: Date.now() - s.since });
    s.focus = document.activeElement;
    s.scroll = s.el.querySelector(".drill-body").scrollTop;
    s.chartScroll = s.el.querySelector(".dc-rows")?.scrollTop || 0;
  }
  function close() {
    if (!root?.open) return;
    pause(current());
    stack = [];
    root.close();
    root.replaceChildren();
    document.documentElement.classList.remove("drill-lock");
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }
  function display(s) {
    root.replaceChildren(s.el);
    s.since = Date.now();
    const back = s.el.querySelector('[data-a="back"]');
    back.hidden = stack.length < 2;
    s.el.querySelector(".drill-body").scrollTop = s.scroll || 0;
    const rows = s.el.querySelector(".dc-rows");
    if (rows) rows.scrollTop = s.chartScroll || 0;
    if (!root.open) root.showModal();
    (s.focus?.isConnected ? s.focus : s.el).focus({ preventScroll: true });
  }
  function open(subject, opts = {}) {
    mount();
    if (root.open) close();
    trigger = document.activeElement;
    document.documentElement.classList.add("drill-lock");
    return push(subject, opts.question || subject.title || "");
  }
  function push(subject, question) {
    const prev = current();
    pause(prev);
    const el = document.createElement("section");
    el.className = "drill-panel";
    el.tabIndex = -1;
    el.innerHTML = `
      <header class="drill-head">
        <div class="drill-tools">
          <button data-a="back" aria-label="返回上一级">${icon("back")}返回</button>
          <span class="drill-tag">销售结果</span>
          <button data-a="facts" class="drill-sources" aria-expanded="false" aria-controls="drill-facts" hidden>${icon("book")}数据出处</button>
          <a class="drill-open" target="_blank" rel="noopener" hidden data-a="detail">合同明细${icon("out")}</a>
          <button data-a="close" aria-label="关闭分析" title="关闭（Esc）">${icon("x")}</button>
        </div>
        <h2 id="drill-title">${esc(question || "经营分析")}</h2>
        <div class="drill-sub">正在核算…</div>
      </header>
      <div class="drill-body">
        <div class="drill-content"><div class="drill-skel" role="status" aria-label="正在加载图表"></div></div>
        <section class="drill-ai" aria-live="polite"></section>
      </div>
      <footer class="drill-foot" hidden>
        <div class="df-status" role="status"></div>
        <form class="ai-follow">
          ${icon("ask")}
          <input aria-label="追问或设置分析偏好" maxlength="200" required autocomplete="off" placeholder="继续追问，或输入「以后先看风险」">
          <button data-a="customers" type="button">哪些客户采购减少了？</button>
          <button type="submit" aria-label="发送" title="发送">${icon("send")}</button>
        </form>
      </footer>`;
    const s = { subject, question, el, item: prev?.item || subject.qid || subject.id };
    stack.push(s);
    if (stack.length > 15) stack.shift();
    display(s);
    return load(s);
  }
  async function load(s) {
    const { el, question, subject } = s;
    const content = el.querySelector(".drill-content");
    content.innerHTML = '<div class="drill-skel" role="status" aria-label="正在加载图表"></div>';
    try {
      const d = await XF.post("drill", { subject, question });
      if (!stack.includes(s)) return;
      s.data = d;
      el.querySelector("h2").textContent = d.title || question;
      el.querySelector(".drill-sub").textContent = [d.period, d.scope === "全部经营数据" ? "" : d.scope, XF.salesSourceLabel(d.source)].filter(Boolean).join("  ·  ");
      const link = el.querySelector(".drill-open");
      if (d.detail_url) {
        link.setAttribute("href", pageURL(d.detail_url));
        link.hidden = false;
      }
      el.querySelector(".drill-sources").hidden = !d.facts.length;
      content.innerHTML = `
        <div class="drill-facts" id="drill-facts" hidden>
          <header>数据与出处<button data-a="facts">收起</button></header>
          <ol>${d.facts.map(f => `<li id="fact-${esc(f.id)}"><em>${esc(f.id)}</em><span>${esc(f.label)}<small>${esc(f.note)}</small></span>
            <b>${esc(f.text)}</b><a href="${href(f.source.url)}" target="_blank" rel="noopener" title="${esc(f.note || "")}" data-a="detail">${esc(f.source.page)} ↗</a></li>`).join("")}</ol>
        </div>
        <div class="drill-kpis">${d.kpis.map(k => `<div><span>${esc(k.label)}</span><b class="${/^[+-]/.test(k.text) ? (k.text.startsWith("-") ? "loss" : "gain") : ""}">${esc(k.text)}</b></div>`).join("")}</div>
        <div class="drill-charts">${trendChart(d)}${contributions(d)}</div>`;
      el.querySelector(".drill-sub").title = el.querySelector(".drill-sub").textContent;
      const hint = el.querySelector('[data-a="customers"]');
      if (d.subject.filters?.customer_name || d.subject.filters?.customer_code) {
        hint.textContent = d.subject.filters.project_name ? "逐笔查看合同明细" : "哪些项目的报告金额变化最大？";
      }
      const rows = el.querySelector(".dc-rows"), pager = el.querySelector(".dc-page");
      // 一次滚动整数行，当前视口内看不完的客户、合同也可用鼠标翻页。
      function updatePager() {
        const end = rows.scrollHeight - rows.clientHeight;
        pager.hidden = end <= 1;
        pager.firstElementChild.disabled = rows.scrollTop < 1;
        pager.lastElementChild.disabled = rows.scrollTop >= end - 1;
      }
      rows.addEventListener("scroll", updatePager, { passive: true });
      s.updatePager = updatePager;
      updatePager();
      await explain(s);
    } catch (e) {
      el.querySelector(".drill-sub").textContent = "数据暂时取不到";
      content.innerHTML = err(e.message, "reload");
    }
  }

  // 等宽可聚焦的月份入口覆盖在 SVG 上，折线和填色保持同一坐标系。缺失值不连线。
  function trendChart(d) {
    const t = d.chart.trend || [];
    if (!t.length) return "";
    const values = t.flatMap(x => [x.cur, x.ly]).filter(Number.isFinite);
    const top = Math.max(1, ...values), min = Math.min(0, ...values);
    const step = 600 / t.length, x = i => step * (i + .5);
    const y = n => 10 + (top - n) / (top - min) * 140;
    function line(key, fill) {
      let pieces = [], path = "", start;
      for (let i = 0; i < t.length; i++) {
        const value = t[i][key];
        if (value == null) continue;
        if (!path) start = x(i);
        path += (path ? " L" : "M") + x(i) + " " + y(value);
        if (t[i + 1]?.[key] == null) {
          pieces.push(path + (fill ? " L" + x(i) + " " + y(0) + " H" + start + " Z" : ""));
          path = "";
        }
      }
      return pieces.join(" ");
    }
    const ticks = [top, (top + min) / 2, min];
    return `<section class="dc dc-trend">
      <header><h3>月度走势</h3><span class="dc-key">本期</span><span class="dc-key prior">去年同月</span></header>
      <div class="dc-line">
        <div class="dc-scale">${ticks.map(n => `<span style="top:${y(n)/1.6}%">${fmt.money(n)}</span>`).join("")}</div>
        <div class="dc-plot">
          <svg viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id="dc-tint" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".27"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs>
            ${ticks.map(n => `<path d="M0 ${y(n)} H600" class="dc-grid"/>`).join("")}
            <path d="${line("cur", true)}" fill="url(#dc-tint)"/>
            <path d="${line("ly")}" class="dc-previous"/>
            <path d="${line("cur")}" class="dc-current"/>
          </svg>
          ${t.map((r, i) => {
            const month = +r.period.slice(-2) + "月";
            const label = `${periodLabel(r.period)}，${fmt.money(r.cur)}，去年同月 ${fmt.money(r.ly)}`;
            return `<button class="dc-point ${r.period === d.subject.filters?.period_to ? "selected" : ""}" data-a="period" data-i="${i}" tabindex="${i ? -1 : 0}" aria-label="查看${esc(label)}">
              ${r.cur != null ? `<i style="top:${y(r.cur)/1.6}%"></i>` : ""}
              <span>${esc(month)}</span>
              <b class="${i < t.length/3 ? "left" : i >= t.length*2/3 ? "right" : ""}">${esc(periodLabel(r.period))}<br>报告金额　${fmt.money(r.cur)}<br>去年同月　${fmt.money(r.ly)}</b>
            </button>`;
          }).join("")}
        </div>
      </div>
    </section>`;
  }
  function contributions(d) {
    const rows = d.chart.composition || [], group = d.subject.group;
    const shareLevel = d.chart.metric === "share";
    const share = shareLevel || d.chart.metric === "share_change";
    const measure = r => shareLevel ? r.share : share ? r.share_change : r.delta;
    // 只有非负占比用从左向右的条形；有负数时保留居中零轴。
    const oneSided = shareLevel && !rows.some(r => r.share < 0);
    const points = v => v == null ? "—" : (v > 0 ? "+" : "") + (v * 100).toFixed(2);
    const options = Object.entries(d.groups || {}).map(([key, label]) =>
      `<option value="${esc(key)}" ${key === group ? "selected" : ""}>${esc(label)}</option>`).join("");
    const base = rows.reduce((max, r) => Math.max(max, Math.abs(measure(r) || 0)), 0) || 1;
    return `<section class="dc dc-groups${oneSided ? " dc-positive" : ""}">
      <header><h3>${shareLevel ? "本期占比" : share ? "占比变化" : "变动贡献"}</h3>
        <select name="group" aria-label="分析维度">${options}</select>
        <div class="dc-page" hidden>
          <button data-a="up" aria-label="上一组" title="上一组">${icon("next")}</button>
          <button data-a="down" aria-label="下一组" title="下一组">${icon("next")}</button>
        </div>
        <div class="dc-compare">${[["mom", "环比"], ["yoy", "同比"]].map(([key, label]) =>
          `<button data-a="compare" data-key="${key}" aria-pressed="${key === d.subject.compare}">${label}</button>`).join("")}</div>
      </header>
      <div class="dc-labels"><span>${esc(d.group_label)} · ${rows.length} 项</span><span>${shareLevel ? "占比" : share ? "百分点" : "变动额"}</span><span>${share ? "本期占比" : "本期"}</span><span>${esc(d.compare_label)}${share ? "/百分点" : "增减"}</span></div>
      <div class="dc-rows">${rows.length ? rows.map((r, i) => {
        const delta = share ? r.share_change : r.delta, value = measure(r);
        const width = Math.abs(value || 0) / base * (oneSided ? 100 : 50);
        const info = `${r.name} · 本期 ${fmt.money(r.cur)}，对比期 ${fmt.money(r.ly)}，占比 ${fmt.pct(r.share, 2)}，变动 ${points(r.share_change)} 个百分点`;
        const attrs = `class="dc-row${r.name === d.subject.share_target ? " dc-target" : ""}" data-i="${i}" tabindex="${i ? -1 : 0}" title="${esc(info)}" aria-label="${r.subject ? "继续下钻" : "查看合同"} ${esc(info)}"`;
        const html = `<span>${esc(r.name)}</span><span class="dc-bar"><i class="${value < 0 ? "loss" : "gain"}" style="width:${width}%"></i></span>
          <span>${share ? fmt.pct(r.share, 2) : fmt.money(r.cur)}</span><span class="${delta < 0 ? "loss" : delta > 0 ? "gain" : ""}">${share ? points(delta) : sign(delta)}</span>${icon(r.subject ? "next" : "out")}`;
        return r.subject ? `<button data-a="row" ${attrs}>${html}</button>` :
          `<a href="${href(r.detail_url)}" target="_blank" rel="noopener" data-a="detail" ${attrs}>${html}</a>`;
      }).join("") : '<div class="dc-empty">当前范围暂无明细</div>'}</div>
    </section>`;
  }

  // 仅在纯文本节点上加事实引用和核验提醒，避免用户内容或数字落入属性。
  function renderText(answer, facts) {
    const bad = (answer.unverified || []).map(String).filter(Boolean);
    return String(answer.text).split(/(\[F\d+\])/g).map(part => {
      const id = part.slice(1, -1);
      if (part === "[" + id + "]" && facts.some(f => f.id === id)) {
        return `<button class="cite" data-a="facts" data-id="${esc(id)}" aria-label="查看 ${esc(id)} 的出处">${esc(id)}</button>`;
      }
      if (!bad.length) return esc(part);
      return part.split(/([+\-]?\d[\d,.]*%?)/g).map(s => bad.includes(s) ? `<mark>${esc(s)}</mark>` : esc(s)).join("");
    }).join("");
  }
  async function explain(s) {
    const box = s.el.querySelector(".drill-ai");
    box.innerHTML = '<div class="drill-skel" role="status" aria-label="正在生成解读"></div>';
    try {
      const r = await XF.post("drill/explain", { subject: s.data.subject, question: s.question });
      if (!stack.includes(s)) return;
      s.result = r;
      box.innerHTML = `
        <div class="ai-meta"><h3>两种解读</h3><span>${esc(r.provider)}</span>${r.personalized && r.pref_hint ? `<span class="ai-pref">${esc(r.pref_hint)}</span>` : ""}
          ${r.notes_used ? `<span>已参考 ${esc(r.notes_used)} 条核验观点</span>` : ""}</div>
        <div class="ai-pair">${r.answers.map((a, i) => {
          const k = i ? "b" : "a";
          return `<article class="ai-ans" data-k="${k}">
            <header><em>${k.toUpperCase()}</em><b>${esc(a.title || a.angle_label)}</b>
            <button class="ai-pick" data-a="choose" data-k="${k}">${icon("check")}更认同 ${k.toUpperCase()}</button></header>
            <p>${renderText(a, s.data.facts)}</p>
            ${a.unverified?.length ? '<span class="ai-warn">部分数字未核实，请核对数据出处。</span>' : ""}
          </article>`;
        }).join("")}</div>
        <div class="ai-actions">
          <span>可跳过反馈，直接追问</span>
          <button data-a="choose" data-k="none">两版都不喜欢</button>
          <button data-a="custom" aria-expanded="false">${icon("write")}写下我的答案</button>
        </div>
        <form hidden class="ai-custom">
          <label>我的答案 C<textarea rows="3" required minlength="6" maxlength="2000" placeholder="写下你的完整判断（6～2000 字），核验通过后用于偏好学习"></textarea></label>
          <button type="submit">提交核验</button>
        </form>
        <div class="ai-done" role="status"></div>`;
      s.el.querySelector(".drill-foot").hidden = false;
    } catch (e) {
      box.innerHTML = err("暂时无法生成解读。" + e.message, "explain");
    }
  }

  async function choose(s, choice) {
    const box = s.el.querySelector(".drill-ai");
    const done = box.querySelector(".ai-done");
    const custom = choice === "c" ? box.querySelector("textarea").value.trim() : "";
    if (choice === "c" && custom.length < 6) { done.textContent = "请填写完整答案（6～2000 字）"; return; }
    const buttons = box.querySelectorAll("button:not(.cite), textarea");
    buttons.forEach(b => b.disabled = true);
    done.textContent = "正在保存…";
    try {
      const saved = await XF.post("analysis/choose", { id: s.result.id, choice, custom });
      box.querySelector(".ai-actions").hidden = true;
      box.querySelector(".ai-custom").hidden = true;
      for (const b of box.querySelectorAll(".ai-pick")) {
        if (choice === b.dataset.k) {
          b.closest("article").classList.add("chosen");
          b.innerHTML = icon("check") + "已选择";
        } else b.hidden = true;
      }
      done.textContent = choice === "none" ? "已记录两版都不喜欢，不参与偏好训练。" :
        choice === "c" ? "答案 C 已提交核验。" + (saved.custom?.note || "") :
        `已选择 ${choice.toUpperCase()}，下次解读会参考你的偏好。`;
    } catch (e) {
      done.textContent = "保存失败，请重试。" + e.message;
      buttons.forEach(b => b.disabled = false);
    }
  }

  async function follow(s) {
    const input = s.el.querySelector(".ai-follow input");
    const text = input.value.trim();
    if (!text || input.disabled) return input.focus();
    const status = s.el.querySelector(".df-status");
    const buttons = s.el.querySelectorAll(".ai-follow button, .ai-follow input");
    buttons.forEach(b => b.disabled = true);
    status.textContent = "正在处理…";
    try {
      const r = await XF.post("analysis/follow", { id: s.result.id, text });
      if (!stack.includes(s)) return;
      status.textContent = r.message || "";
      input.value = "";
      if (r.subject && current() === s) {
        track(s, "ask", { text, dim: r.subject.group || s.data.subject.group });
        push(r.subject, r.question || text);
      }
    } catch (e) {
      status.textContent = "提交失败，请重试。" + e.message;
    } finally {
      buttons.forEach(b => b.disabled = false);
    }
  }

  function regroup(overrides) {
    const s = current(), d = s.data;
    const sub = { ...d.subject, ...overrides };
    delete sub.share_target;
    const metric = d.chart.metric === "share" ? "本期占比最高" :
      `${d.chart.metric === "share_change" ? "占比" : "金额"}${sub.compare === "mom" ? "环比" : "同比"}变动最大`;
    const title = (overrides.filters ? periodLabel(overrides.filters.period_to) + "，" : "") +
      `哪些${d.groups[sub.group] || "项目"}的${metric}？`;
    track(s, "drill", { text: title, dim: overrides.filters ? "period" : sub.group });
    push({ ...sub, title }, title);
  }
  function onClick(button) {
    const s = current(), { data: d, el } = s, { a, id, i, k, key } = button.dataset;
    if (a === "close") close();
    if (a === "back" && stack.length > 1) { pause(stack.pop()); display(current()); current().updatePager?.(); }
    if (a === "reload") load(s);
    if (a === "explain") explain(s);
    if (a === "detail") track(s, "drill", { dim: "contract_no", text: button.title || "合同明细" });
    if (a === "up" || a === "down") {
      const rows = el.querySelector(".dc-rows");
      const h = rows.firstElementChild.getBoundingClientRect().height;
      rows.scrollTop += (a === "up" ? -1 : 1) * h * Math.max(1, Math.floor(rows.clientHeight / h));
    }
    if (a === "period") {
      const period = d.chart.trend[i].period;
      regroup({ filters: { ...d.subject.filters, period_from: period, period_to: period } });
    }
    if (a === "compare" && key !== d.subject.compare) regroup({ compare: key });
    if (a === "row") {
      const row = d.chart.composition[i];
      track(s, "drill", { text: row.name, value: row.name });
      push(row.subject, row.subject.title);
    }
    if (a === "facts") {
      const facts = el.querySelector(".drill-facts");
      facts.hidden = !id && !facts.hidden;
      el.querySelector(".drill-sources").setAttribute("aria-expanded", String(!facts.hidden));
      if (!facts.hidden) {
        const li = id && el.querySelector("#fact-" + CSS.escape(id));
        if (li) { li.classList.add("flash"); setTimeout(() => li.classList.remove("flash"), 1800); }
        (li || facts).scrollIntoView({ block: "nearest" });
      }
    }
    if (a === "choose") choose(s, k);
    if (a === "custom") {
      const form = el.querySelector(".ai-custom");
      form.hidden = !form.hidden;
      button.setAttribute("aria-expanded", String(!form.hidden));
      if (!form.hidden) {
        form.querySelector("textarea").focus({ preventScroll: true });
        form.scrollIntoView({ block: "nearest" });
      }
    }
    if (a === "customers") {
      el.querySelector(".ai-follow input").value = button.textContent;
      follow(s);
    }
  }
  window.addEventListener("resize", () => current()?.updatePager?.());
  XF.drill = { open, close };
})();
