/* 智能助手面板：文字 / 语音输入 → POST /api/chat → 把返回的动作交给 XF.agent 逐步执行，并实时展示每一步状态。
 * 所有文本一律用 textContent 渲染，模型输出不会被当作 HTML 执行。
 * 对话记录存 sessionStorage：跨页面保留（Agent 跨页续跑时，步骤状态继续更新），关闭标签页即清空。 */
(function () {
  "use strict";
  const STORE = "xf-chat", PREF = "xf-voice-autosend";
  const MAX_SEND = 10, MAX_KEEP = 40, MAX_ROUNDS = 3;
  const SUGGEST = {
    "index.html": ["哪些代表处超预算？", "看看逾期应收", "最近要拜访哪些客户？", "打开销售结果"],
    "sales.html": ["最近要拜访哪些客户？", "打开拜访记录", "打开客户名录", "打开伙伴经营", "打开销售结果"],
    "insights.html": ["为什么？下一步怎么查", "上月呢？", "看看投入产出", "本月回款达标了吗？", "打开跟进清单"],
    "sources.html": ["打开经营发现", "打开问题库", "打开销售分析"],
    "overview.html": ["北京代表处 2025 年金额是多少", "只看政企BG 2025年", "产品段看占比", "看一下代表处排名"],
    "analysis.html": ["按代表处和产品段看", "换成条形图", "看合同数，前10", "只看互联网BG"],
    "detail.html": ["只看北京代表处今年的 AI服务器", "按金额从高到低", "下一页", "导出"],
    "hr-cockpit.html": ["正式员工和合作人员各有多少？", "哪些团队还缺上级工号？", "打开岗位人效"],
    "hr-plan.html": ["哪条业务线的收入进度最慢？","打开人员画像"],
    "hr-efficiency.html": ["打开部门人效","打开个人人效","哪个岗位的人效达成率最低？","打开人效分析"],
    "hr-people.html": ["打开人力问题","打开人员盘点表"],
    "hr-data.html": ["打开人员台账","打开数据接入"],
    "hr.html": ["看看学历结构", "展开招聘来源", "打开人才盘点"],
    "hr-review.html": ["还缺多少员工盘点评价？", "打开人员盘点表", "回到人才结构"],
    "hr-roster.html": ["打开人才盘点", "打开人员画像"],
    "hr-module.html": ["看看司龄分布","回到人才结构"],
    "pt-cockpit.html": ["哪些伙伴关键动作已超期？","有多少家伙伴？","打开伙伴作战地图"],
    "pt-watch.html": ["哪些伙伴在途业务命中名单？","打开伙伴经营面板"],
    "pt-relation.html": ["哪些伙伴还没匹配负责人？","打开关键人物"],
    "pt-people.html": ["哪些伙伴联系人需要跟进？","打开关系与动作"],
    "pt-business.html": ["哪些伙伴投入多但签约少？","哪些合同能核对到伙伴？"],
    "pt-map.html": ["哪些伙伴有机会点？","打开伙伴问题"],
  };
  const DEFAULT_SUGGEST = ["打开多维分析", "北京代表处今年的合同明细，按金额从高到低", "哪些客户收入同比下滑？"];

  // ---------- 状态 ----------
  const load = () => { try { return JSON.parse(sessionStorage.getItem(STORE)) || {}; } catch (e) { return {}; } };
  const state = Object.assign({ open: false, messages: [], provider: "" }, load());
  const save = () => { try { sessionStorage.setItem(STORE, JSON.stringify({ ...state, messages: state.messages.slice(-MAX_KEEP) })); } catch (e) { /* 忽略 */ } };
  const page = () => location.pathname.split("/").pop() || "index.html";
  let busy = false;
  const analyzing = new WeakSet();

  // ---------- DOM 工具 ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const ICON_CHAT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01" stroke-width="2.6"/></svg>`;
  const ICON_SEND = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
  const ICON_MIC = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;
  const STEP_ICON = { pending: "○", running: "◌", done: "✓", failed: "✗", skipped: "–" };

  let fab, panel, list, input, sendBtn, micBtn, statusLine;

  // ---------- 渲染 ----------
  function renderMessages() {
    list.textContent = "";
    if (!state.messages.length) {
      const empty = el("div", "chat-empty");
      const mode=page()==="insights.html"?new URLSearchParams(location.search).get("mode"):page()==="sources.html"?location.hash.slice(1):"";
      const hr=mode==="hr" || /^hr[.-]/.test(page()), partner=mode==="partner" || page().startsWith("pt-");
      const operations = page() === "insights.html" || page() === "sources.html" || document.body.classList.contains("dispatch");
      const entry=page()==="hr-data.html" || (page()==="sources.html" && mode==="hr");
      const welcome=entry ? "完整人员名单在人员台账导入。调整目标、产出或查看修订记录，请到人效录入。"
        :hr ? "可以核对岗位人均产出和人效达成率。"
        :page()==="sales.html" ? "可以打开拜访提醒、交流纪要和客户名录。收入与合同可在经营发现中查看。"
        :partner ? "可以从伙伴关系、签约归属或到期动作着手，按当前台账核对。"
        :operations ? "可以查预算、项目和应收，也可以核对人力与伙伴。接着问“为什么”查看核查方向。"
        :"可以查询报告金额、筛选合同明细，或打开经营页面。";
      empty.appendChild(el("p", null, welcome));
      const chips = el("div", "chat-suggest");
      const scoped=["hr","partner"].includes(mode);
      const recommended=scoped && page()==="insights.html" ? ["下一步怎么查？","打开明细"] : scoped ? [] : SUGGEST[page()] || [];
      const extra=entry ? ["打开人员台账","打开人效录入"]
        :hr ? ["打开人均效益","哪个岗位人效达成率最低？"]
        :page()==="sales.html" ? []
        :partner ? [...SUGGEST["pt-cockpit.html"],"哪些伙伴需要核对名单？","打开伙伴问题","打开伙伴数据接入"]
        :DEFAULT_SUGGEST;
      [...new Set(recommended.concat(extra))].slice(0, 6).forEach(s => {
        const b = el("button", "chip", s); b.type = "button";
        b.addEventListener("click", () => send(s));
        chips.appendChild(b);
      });
      empty.appendChild(chips);
      list.appendChild(empty);
      return;
    }
    for (const m of state.messages) {
      const wrap = el("div", `chat-msg ${m.role}${m.hidden ? " hidden" : ""}`);
      if (m.via === "voice") wrap.appendChild(el("div", "chat-via", "🎙 语音"));
      const bub = el("div", "bubble", m.content);
      if (m.role === "assistant") XF.noOrphan(bub);   // 中文排版：最后一行不只剩一两个字
      wrap.appendChild(bub);
      if (analyzing.has(m) || m.analysis) {
        const hint = el("div", "chat-analysis");
        const a = m.analysis;
        hint.appendChild(el("b", null, a?.label || "本机模型正在核对关联事实…"));
        if (a?.hypothesis) hint.appendChild(el("p", null, a.hypothesis));
        if (a?.verify) hint.appendChild(el("p", null, a.verify));
        wrap.appendChild(hint);
      }
      if (m.steps && m.steps.length) {
        const ol = el("ol", "chat-steps");
        m.steps.forEach(s => {
          const li = el("li", `step ${s.status}`);
          li.appendChild(el("span", "step-icon", STEP_ICON[s.status] || "○"));
          const body = el("span", "step-body");
          body.appendChild(el("span", "step-label", s.label));
          if (s.detail && s.status !== "running") body.appendChild(el("span", "step-detail", s.detail));
          li.appendChild(body);
          ol.appendChild(li);
        });
        wrap.appendChild(ol);
      }
      if (m.sources && m.sources.length) {  // 数据出处：服务端按查询自动生成，只接受站内页面链接
        const box = el("div", "chat-sources");
        box.appendChild(el("span", "src-title", "数据出处"));
        m.sources.filter(x => /^[a-z-]+\.html([?#]|$)/.test(x.url)).forEach(x => {
          const a = el("a", "src-link", "↗ " + x.label);
          a.href = x.url; a.title = `${x.system} · 打开该页面核对数字`;
          box.appendChild(a);
        });
        wrap.appendChild(box);
      }
      (m.rejected || []).forEach(r => wrap.appendChild(el("div", "chat-rejected", "⚠ 已拦截：" + r)));
      list.appendChild(wrap);
    }
    if (busy) {
      const w = el("div", "chat-msg assistant");
      w.appendChild(el("div", "bubble typing", "思考中…"));
      list.appendChild(w);
    }
    list.scrollTop = list.scrollHeight;
  }

  function setOpen(open) {
    if (open && document.body.classList.contains("zen")) open = false;
    if (!open) cancelVoice();
    state.open = open; save();
    panel.classList.toggle("hidden", !open);
    fab.classList.toggle("hidden", open);  // 打开时隐藏悬浮球，收起时显示
    fab.setAttribute("aria-expanded", String(open));
    document.getElementById("nav-agent")?.classList.toggle("on", open);
    if (open) {
      placeWindow(); renderMessages();
      setTimeout(() => {
        if (state.open && !document.body.classList.contains("zen")) input.focus({ preventScroll: true });
      }, 50);
    }
  }
  function setStatus(text, kind) {
    statusLine.textContent = text || "";
    statusLine.className = "chat-status" + (kind ? " " + kind : "");
    statusLine.classList.toggle("hidden", !text);
  }

  // ---------- 发送 & Agent 循环 ----------
  /** 发给服务端的历史：把每轮的执行结果附在助手消息后，模型能看到“上一步做了什么” */
  function history() {
    return state.messages.filter(m => m.role === "user" || m.role === "assistant").slice(-MAX_SEND).map(m => {
      let content = m.content;
      if (m.steps && m.steps.length) content += "\n[执行结果] " + m.steps.map(s => `${s.label}:${s.status}${s.detail ? "(" + s.detail + ")" : ""}`).join("；");
      return { role: m.role, content };
    });
  }

  async function request(extra) {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ uid: XF.uid(), messages: history(), context: XF.agent.context(), previous: state.messages.at(-2)?.opsContext }, extra)),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  }

  async function send(text, opts = {}) {
    text = (text || "").trim();
    if (!text || busy) return;
    state.messages.push({ role: "user", content: text, via: opts.via });
    input.value = ""; setStatus("");
    await ask({});
  }

  function analyze(message) {
    if (!XF.ops || !message.opsContext?.id) return;
    const {id, period, office, revision, mode} = message.opsContext;
    const specialist=["hr","partner"].includes(mode);
    const params=specialist?{id,domain:mode,revision}:{id,period,office,revision};
    analyzing.add(message);
    XF.ops.ai(specialist?"domain/explain":"explain", params, () => state.messages.includes(message), result => {
      if (result.state === "pending") return;
      analyzing.delete(message);
      const path = result.paths?.[0];
      message.analysis = path ? {
        label: XF.ops.modelName(result.provider) + " · 待验证的假设",
        hypothesis: path.hypothesis, verify: path.verify
      } : { label: result.state === "offline" ? "模型离线，保留台账和核查建议。" :
          result.message || "未取得可核验的模型建议，可在详情重试。" };
      save();
      // Don't pull the reader away from a later reply.
      if (state.open && state.messages.at(-1) === message) renderMessages();
    });
  }

  async function ask(extra) {
    busy = true; sendBtn.disabled = true; save(); renderMessages();
    try {
      const data = await request(extra);
      state.provider = data.provider;
      const runId = data.trace_id;
      state.messages.push({
        role: "assistant", content: data.reply, runId, rejected: data.rejected, round: data.round, sources: data.sources, opsContext: data.ops_context,
        steps: (data.actions || []).map(a => ({ label: a.label || a.type, status: "pending" })),
      });
      if (data.analysis) analyze(state.messages.at(-1));
      if (data.refresh) document.dispatchEvent(new Event("xf:preference-changed"));
      save(); paintProvider();
      if (data.actions && data.actions.length) {
        renderMessages();
        XF.agent.run(data.actions, { runId, round: data.round, cont: data.continue });  // 结束时触发 xf:agent-done
        return;
      }
    } catch (e) {
      state.messages.push({ role: "assistant", content: `请求失败：${e.message}。看板其他功能不受影响。` });
      save();
    }
    busy = false; sendBtn.disabled = false; renderMessages();
  }

  document.addEventListener("xf:agent-step", e => {
    const { runId, index, status, detail } = e.detail;
    const m = state.messages.find(x => x.runId === runId);
    if (!m || !m.steps || !m.steps[index]) return;
    Object.assign(m.steps[index], { status, detail });
    save(); if (list) renderMessages();
  });
  document.addEventListener("xf:agent-done", e => {
    const { observations, cont, round } = e.detail;
    busy = false; if (sendBtn) sendBtn.disabled = false;
    if (list) renderMessages();
    // 模型要求“看到执行结果后继续”：自动回传 observations 发起下一轮
    if (cont && round + 1 <= MAX_ROUNDS) ask({ observations, round: round + 1 });
  });
  document.addEventListener("xf:agent-request-close", () => setOpen(false));

  function paintProvider() {
    const b = panel.querySelector(".chat-provider");
    const p = state.provider || "";
    b.textContent = p.startsWith("deepseek") ? "DeepSeek" : p.includes("降级") ? "规则引擎 · 已降级" : p === "rule" ? "规则引擎" : p;
    b.title = p;
    b.classList.toggle("hidden", !state.provider);
  }

  // ---------- 语音输入 ----------
  // 优先级：服务端转写（已配置 XF_STT_PROVIDER）> 浏览器内置识别 > 不可用
  const voice = { mode: "none", active: false, session: null };
  function cancelVoice() {
    const session = voice.session;
    if (!session) return;
    // 先让所有回调失效，再释放录音设备。关窗后迟到的授权和转写不得继续发送。
    voice.session = null;
    session.request?.abort();
    try { session.rec?.abort(); } catch (_) { /* 识别可能已经结束 */ }
    try { if (session.media?.state === "recording") session.media.stop(); } catch (_) { /* 已停止 */ }
    session.stream?.getTracks().forEach(track => track.stop());
    if (session.partial != null && input.value === session.partial) input.value = session.draft;
    stopUI();
    setStatus("");
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) cancelVoice(); });
  window.addEventListener("pagehide", cancelVoice);
  const autoSend = () => { try { return localStorage.getItem(PREF) === "1"; } catch (e) { return false; } };

  async function detectVoice() {
    let serverStt = false;
    try { serverStt = !!(await (await fetch("/api/chat/catalog")).json()).voice?.server_stt; } catch (e) { /* 忽略 */ }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    voice.mode = serverStt && window.MediaRecorder && navigator.mediaDevices ? "server" : SR ? "browser" : "none";
    micBtn.disabled = voice.mode === "none";
    if (voice.mode === "browser") {
      const option=panel.querySelector(".chat-opt");
      if (option) option.title="浏览器可能使用在线语音识别。涉及敏感数据请使用文字。";
    }
    micBtn.title = { server: "语音输入（服务端转写）", browser: "语音由浏览器识别，可能使用在线服务。敏感内容请改用文字。", none: "当前浏览器不支持语音识别，且服务端未配置转写" }[voice.mode];
  }

  function finishVoice(session, text) {
    if (voice.session !== session) return;
    if (!state.open || document.hidden || document.body.classList.contains("zen")) { cancelVoice(); return; }
    voice.session = null;
    stopUI();
    text = (text || "").trim();
    if (!text) { setStatus("没有识别到内容，请重试", "warn"); return; }
    input.value = text;
    if (autoSend()) { send(text, { via: "voice" }); return; }
    input.dataset.via = "voice";
    setStatus("识别完成：确认或修改后按 Enter 执行", "ok");
    input.focus();
  }

  function startBrowserSR(session) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = "zh-CN"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = ev => {
      if (voice.session !== session) return;
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        r.isFinal ? (finalText += r[0].transcript) : (interim += r[0].transcript);
      }
      session.partial = finalText + interim;
      input.value = session.partial;  // 实时显示临时结果
    };
    rec.onerror = ev => {
      if (voice.session !== session) return;
      cancelVoice();
      const msg = { "not-allowed": "麦克风权限被拒绝", "service-not-allowed": "浏览器禁止了语音识别服务",
        "no-speech": "没有听到声音", "audio-capture": "没有找到麦克风",
        network: "浏览器语音识别需要连接浏览器厂商的云服务，当前网络不可用；可在服务端配置转写（XF_STT_PROVIDER）" }[ev.error] || `识别出错：${ev.error}`;
      setStatus(msg, "warn");
    };
    rec.onend = () => finishVoice(session, finalText || session.partial);
    session.rec = rec;
    rec.start();
  }

  async function startServerRec(session) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (voice.session !== session) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    session.stream = stream;
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(t => MediaRecorder.isTypeSupported(t)) || "";
    const media = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    media.ondataavailable = ev => { if (voice.session === session && ev.data.size) chunks.push(ev.data); };
    media.onstop = async () => {
      if (voice.session !== session) return;
      stream.getTracks().forEach(t => t.stop());
      session.stream = null;
      stopUI();
      const blob = new Blob(chunks, { type: media.mimeType || "audio/webm" });
      setStatus("正在转写…");
      session.request = new AbortController();
      try {
        const res = await fetch("/api/voice/transcribe", { method: "POST", headers: { "Content-Type": blob.type.split(";")[0] }, body: blob, signal: session.request.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || res.statusText);
        finishVoice(session, data.text);
      } catch (e) {
        if (voice.session !== session) return;
        cancelVoice();
        setStatus("转写失败：" + e.message, "warn");
      }
    };
    session.media = media;
    media.start();
  }

  async function toggleVoice() {
    if (!state.open || document.hidden || document.body.classList.contains("zen")) return;
    let session = voice.session;
    try {
      if (voice.active) {  // 再按一次结束，授权尚未返回则放弃录音
        if (session.rec) session.rec.stop();
        else if (session.media?.state === "recording") session.media.stop();
        else cancelVoice();
        return;
      }
      cancelVoice();
      session = voice.session = { draft: input.value };
      voice.active = true;
      micBtn.classList.add("recording"); micBtn.setAttribute("aria-pressed", "true");
      setStatus("正在聆听…说完后再点一次麦克风结束", "rec");
      voice.mode === "server" ? await startServerRec(session) : startBrowserSR(session);
    } catch (e) {
      if (voice.session !== session) return;
      cancelVoice();
      setStatus(e.name === "NotAllowedError" ? "麦克风权限被拒绝" : "无法开始录音：" + e.message, "warn");
    }
  }
  function stopUI() {
    voice.active = false;
    micBtn.classList.remove("recording"); micBtn.setAttribute("aria-pressed", "false");
    if (statusLine.classList.contains("rec")) setStatus("");
  }

  // ---------- 浮窗：拖动、缩放、记住位置；悬浮球可拖到任意边 ----------
  const WIN_KEY = "xf-chat-win", BALL_KEY = "xf-chat-ball";
  const store = {
    get: k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 忽略 */ } },
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mobile = () => window.innerWidth <= 760;
  const topLimit = () => (document.querySelector(".nav")?.offsetHeight || 0)
    + (document.querySelector(".section-nav")?.offsetHeight || 0) + 8;

  // 软键盘可能只改变可视视口，双指缩放时则保留原来的布局尺寸。
  function availableArea() {
    const v = window.visualViewport;
    const useVisual = v && v.scale === 1;
    const top = useVisual ? Math.max(0, v.offsetTop) : 0;
    const bottom = useVisual ? Math.min(innerHeight, top + v.height) : innerHeight;
    const y = bottom - top < 280 ? top : Math.max(top + 8, topLimit());
    return { y, bottom };
  }
  function resizeLimits(x, y, bottom) {
    const maxH = Math.max(1, bottom - y);
    panel.classList.toggle("short", maxH < 220);
    panel.style.setProperty("--chat-height-limit", maxH + "px");
    panel.style.setProperty("--chat-width-limit", innerWidth - x - 8 + "px");
  }
  let placedW, placedH;
  function placeWindow() {
    const area = availableArea();
    if (mobile()) {
      panel.removeAttribute("style");
      panel.style.setProperty("--chat-bottom", innerHeight - area.bottom + "px");
      resizeLimits(0, area.y, area.bottom);
      return;
    }
    const w = store.get(WIN_KEY);
    const W = clamp(w.w || 400, 320, innerWidth - 16);
    const H = Math.min(Math.max(w.h || 580, 360), Math.max(1, area.bottom - area.y - 8));
    // 页面可以声明右侧有常驻面板（如启动台的点子栏），默认位置就避开它
    const offR = typeof XF.chatOffsetRight === "function" ? XF.chatOffsetRight() : 0;
    const x = clamp(w.x ?? window.innerWidth - W - 24 - offR, 8, window.innerWidth - W - 8);
    const y = clamp(w.y ?? area.bottom - H - 24, area.y, area.bottom - H - 8);
    resizeLimits(x, y, area.bottom - 8);
    placedW = Math.round(W); placedH = Math.round(H);
    Object.assign(panel.style, { left: x + "px", top: y + "px", width: W + "px", height: H + "px" });
  }
  function placeBall() {
    if (mobile()) { fab.removeAttribute("style"); return; }
    const b = store.get(BALL_KEY), S = fab.offsetWidth || 52;
    const x = clamp(b.x ?? window.innerWidth - S - 24, 8, window.innerWidth - S - 8);
    const y = clamp(b.y ?? window.innerHeight - S - 24, topLimit(), window.innerHeight - S - 8);
    Object.assign(fab.style, { left: x + "px", top: y + "px" });
  }

  /** 让 el 可拖动（handle 为抓手）；移动超过 4px 才算拖动，返回 true 表示刚刚拖过（用于屏蔽 click） */
  function draggable(el, handle, onEnd) {
    let start = null, moved = false;
    handle.addEventListener("pointerdown", e => {
      if (mobile() || e.button !== 0 || e.target.closest("button:not(.chat-fab), input, textarea, select, a")) return;
      const r = el.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, w: r.width, h: r.height };
      moved = false;
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener("pointermove", e => {
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true; el.classList.add("dragging");
      el.style.left = clamp(start.left + dx, 8, window.innerWidth - start.w - 8) + "px";
      const area = availableArea();
      el.style.top = clamp(start.top + dy, area.y, area.bottom - start.h - 8) + "px";
    });
    const end = () => {
      if (!start) return;
      start = null; el.classList.remove("dragging");
      if (moved) onEnd(el.getBoundingClientRect());
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    return () => moved;
  }

  function setupFloating() {
    const head = panel.querySelector(".chat-head");
    draggable(panel, head, r => {
      store.set(WIN_KEY, { ...store.get(WIN_KEY), x: Math.round(r.left), y: Math.round(r.top) });
      resizeLimits(r.left, r.top, availableArea().bottom - 8);
    });
    head.addEventListener("dblclick", e => {  // 双击标题栏：复位到右下角默认大小
      if (e.target.closest("button")) return;
      store.set(WIN_KEY, {}); placeWindow();
    });
    // 只记录用户手动缩放后的尺寸。旋屏或键盘挤压时不覆盖个人设置。
    let t;
    new ResizeObserver(() => {
      if (mobile() || panel.classList.contains("hidden")) return;
      const w = panel.offsetWidth, h = panel.offsetHeight;
      if (w === placedW && h === placedH) return;
      placedW = w; placedH = h;
      clearTimeout(t);
      t = setTimeout(() => store.set(WIN_KEY, { ...store.get(WIN_KEY), w, h }), 150);
    }).observe(panel);
    const wasDragged = draggable(fab, fab, r => store.set(BALL_KEY, { x: Math.round(r.left), y: Math.round(r.top) }));
    fab.addEventListener("click", e => { if (wasDragged()) e.stopImmediatePropagation(); }, true);  // 拖完松手不触发打开
    window.addEventListener("resize", () => { placeWindow(); placeBall(); });
    for (const event of ["resize", "scroll"]) {
      window.visualViewport?.addEventListener(event, () => { if (state.open) placeWindow(); });
    }
    placeWindow(); placeBall();
  }

  // ---------- 挂载 ----------
  function mount() {
    fab = el("button", "chat-fab"); fab.type = "button";
    fab.innerHTML = ICON_CHAT;  // 静态图标，非模型输出
    fab.setAttribute("aria-label", "打开智能助手"); fab.title = "智能助手";
    fab.addEventListener("click", () => setOpen(!state.open));

    panel = el("section", "chat-panel hidden");
    panel.setAttribute("aria-label", "智能助手");
    panel.innerHTML = `
      <header class="chat-head">
        <div class="chat-title" title="拖动标题栏移动窗口；双击复位"><span class="grip" aria-hidden="true">⠿</span><b>智能助手</b> <span class="badge chat-provider hidden"></span></div>
        <div class="chat-head-tools">
          <button type="button" class="btn ghost" data-a="undo" title="撤销 Agent 的上一步页面操作">↶ 撤销</button>
          <button type="button" class="btn ghost" data-a="clear" title="清空对话">清空</button>
          <button type="button" class="icon-btn" data-a="close" aria-label="收起为悬浮球" title="收起">—</button>
        </div>
      </header>
      <div class="chat-list" role="log"></div>
      <div class="chat-status hidden" aria-live="polite"></div>
      <form class="chat-input">
        <button class="icon-btn chat-mic" type="button" aria-label="语音输入" aria-pressed="false">${ICON_MIC}</button>
        <textarea rows="1" placeholder="输入指令或提问…（Enter 发送）"></textarea>
        <button class="btn primary" type="submit" aria-label="发送">${ICON_SEND}</button>
      </form>
      <label class="chat-opt"><input type="checkbox" data-a="autosend"> 语音识别后自动执行</label>`;
    list = panel.querySelector(".chat-list");
    input = panel.querySelector("textarea");
    sendBtn = panel.querySelector("button[type=submit]");
    micBtn = panel.querySelector(".chat-mic");
    statusLine = panel.querySelector(".chat-status");

    panel.querySelector("form").addEventListener("submit", e => {
      e.preventDefault();
      const via = input.dataset.via; delete input.dataset.via;
      send(input.value, { via });
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); panel.querySelector("form").requestSubmit(); }
    });
    micBtn.addEventListener("click", toggleVoice);
    const auto = panel.querySelector('[data-a="autosend"]');
    auto.checked = autoSend();
    auto.addEventListener("change", () => { try { localStorage.setItem(PREF, auto.checked ? "1" : "0"); } catch (e) { /* 忽略 */ } });
    panel.querySelector('[data-a="close"]').addEventListener("click", () => setOpen(false));
    panel.querySelector('[data-a="clear"]').addEventListener("click", () => { state.messages = []; save(); renderMessages(); });
    panel.querySelector('[data-a="undo"]').addEventListener("click", () => {
      if (busy) return;
      const runId = "local-" + Date.now();
      state.messages.push({ role: "assistant", content: "撤销上一步页面操作。", runId, steps: [{ label: "撤销上一步页面操作", status: "pending" }], local: true });
      busy = true; save(); renderMessages();
      XF.agent.run([{ type: "undo", label: "撤销上一步页面操作" }], { runId });
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && state.open) setOpen(false); });

    panel.classList.add("float");
    document.body.append(fab, panel);
    document.getElementById("nav-agent")?.addEventListener("click", () => setOpen(!state.open));
    setupFloating();
    document.addEventListener("keydown", e => {
      if (e.key === "/" && !e.defaultPrevented && !state.open && !document.body.classList.contains("zen") &&
          !document.querySelector("dialog[open]") && !e.target.closest("input, textarea, select, [contenteditable]")) {
        e.preventDefault(); setOpen(true);
      }
    });
    paintProvider();
    setOpen(state.open);
    detectVoice();
    // 供其他页面模块调用（如启动台点子上的“问助手”）：打开浮窗并直接提问
    window.XF.chat = {
      open: () => setOpen(true),
      close: () => setOpen(false),
      ask(text) {
        setOpen(true);
        if (!state.open) return;
        if (busy) { input.value = text; return; }
        send(text);
      },
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
