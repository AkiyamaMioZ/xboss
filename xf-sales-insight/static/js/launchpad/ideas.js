/* 启动台 · 点子：取数、节奏、推荐、点子栏、反馈。
 *
 * 流程：/api/ideas 给出全部点子和基础分 → 节拍器到点后挑一条（pick）→ 当前场景生成载体（spawn）
 * → 场景在最好看的一刻揭晓（S.reveal）→ 一颗光点从载体飞进右侧点子栏，变成一张小卡片。
 * 点子栏只占画面一侧；点开卡片才展开详情、出处和操作。
 *
 * 推荐（前端这一半）：
 *   - 冷却：推过的点子，日常节奏 2 小时内、演示节奏 3 分钟内不再推；“不感兴趣”的当天不再出现；
 *   - 多样性：和最近两条同类的打 7 折，同一条规则的打 6 折（避免连着两条“某客户在快速加单”）；
 *   - 新鲜：今天还没推过的加 15%；
 *   - 在前三名里按分数的四次方加权抽一条：大概率是最值得说的，偶尔给点惊喜。
 * 反馈（去看看 / 问助手 / 收藏 / 不感兴趣 / 点开）用 sendBeacon 发给 /api/ideas/feedback，服务端按规则学习偏好。
 */
(function () {
  "use strict";
  const LP = window.LP, S = LP.stage, U = LP.u;

  const TYPES = (LP.TYPES = {
    good: { label: "喜讯", color: "#ffc53d" },
    risk: { label: "留意", color: "#ff5d52" },
    chance: { label: "机会", color: "#43d3ff" },
    people: { label: "人才", color: "#b89cff" },
  });
  const PACES = {
    demo: { label: "演示", hint: "约 12 秒一个", sec: 12, cooldown: 3 * 60e3 },
    daily: { label: "日常", hint: "约 3 分钟一个", sec: 180, cooldown: 2 * 3600e3 },
    quiet: { label: "安静", hint: "不主动冒，点“来一个”才出", sec: 0, cooldown: 2 * 3600e3 },
  };
  LP.PACES = PACES;
  const STORE = "xf-launchpad", MAX_KEPT = 40, FIRST_DELAY = 3.2;

  // 浏览器仅保存选项与点子编号。金额、客户名和明细随当前数据版本重新读取。
  const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const fresh = () => ({ day:dayKey(), shown:{}, muted:{}, basket:[], kept:[] });
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  }
  const prefKeys = ["pace","scene","rail","sound","tab","volume","still"];
  const prefs = src => Object.fromEntries(prefKeys.filter(k=>Object.hasOwn(src,k)).map(k=>[k,src[k]]));
  const cacheKey = revision => STORE + ":ideas:" + revision;
  const refs = arr => Array.isArray(arr) ? arr.filter(b=>b && typeof b.id==="string")
    .map(({id,ts,read})=>({id,ts,read:!!read})) : [];
  const stored=read(STORE);
  const state = { ...fresh(), pace:"daily", scene:"auto", rail:false, sound:false, tab:"today", ...prefs(stored) };
  if (!Object.hasOwn(PACES,state.pace)) state.pace="daily";
  if (!["today","kept","ask"].includes(state.tab)) state.tab="today";
  // 迁移旧版的收藏、冷却和已读标记。无法确认来源的旧卡片不得跟随另一张表显示。
  function migrate() {
    const old = key => Array.isArray(stored[key]) ? stored[key] : [];
    const revisionOf=b=>b?.idea?.subject?.revision;
    const versions=new Set([...old("basket"),...old("kept")].map(revisionOf).filter(Boolean));
    for (const rev of versions) {
      if (localStorage.getItem(cacheKey(rev))) continue;
      const select=key=>refs(old(key).filter(b=>revisionOf(b)===rev));
      const single=versions.size===1;
      localStorage.setItem(cacheKey(rev),JSON.stringify({day:stored.day,basket:select("basket"),kept:select("kept"),
        shown:single?stored.shown:{},muted:single?stored.muted:{}}));
    }
    if (stored.basket || stored.kept) localStorage.setItem(STORE, JSON.stringify(prefs(state)));
  }
  try { migrate(); } catch { /* 存储被禁用时只保留当前页面状态 */ }
  let revision="";
  function save() {
    try {
      localStorage.setItem(STORE,JSON.stringify(prefs(state)));
      if (revision) localStorage.setItem(cacheKey(revision),JSON.stringify({
        day:state.day, shown:state.shown, muted:state.muted, basket:refs(state.basket), kept:refs(state.kept)
      }));
    } catch { /* 浏览器隐私模式 */ }
  }
  function restore(rev) {
    if (!rev || revision===rev) return;
    cancelDelivery(); hidePeek(); openId=null;
    if (S.scene) S.scene.carriers.length=0;
    revision=rev;
    const saved=read(cacheKey(rev)), active=saved.day===dayKey();
    const available=new Map(ideas.map(i=>[i.id,i]));
    const resolve=arr=>refs(arr).filter(b=>available.has(b.id)).map(b=>({
      ...b,idea:snapshot(available.get(b.id)),why:whyText(available.get(b.id))
    }));
    Object.assign(state,fresh());
    if (active) {
      state.shown=saved.shown || {}; state.muted=saved.muted || {}; state.basket=resolve(saved.basket);
    }
    state.kept=resolve(saved.kept);
    paintCount();
  }
  LP.state = state; LP.save = save;

  let ideas = [], summary = {}, ideaError = false, loading=false;
  let nextAt = 0, pending = null, pendingTimer = 0, openId = null;

  // ---------------------------------------------------------------- 文本工具
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  /** 中文排版：最后 4 个字不拆行，保证换行后末行不会只剩一两个字 */
  const noOrphan = s => XF.tailNW(s);  // 中文排版：段尾几个字不断开（见 common.js）
  const hhmm = ts => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const linkURL = l => { if (!l) return null; const q = XF.toQuery(l.params || {}); return l.page + (q ? "?" + q : ""); };

  // ---------------------------------------------------------------- 推荐
  function pick() {
    const now = Date.now(), cool = PACES[state.pace].cooldown;
    const recent = state.basket.slice(0, 2).map(b => b.idea);
    const scored = ideas.filter(i => !state.muted[i.id] && !(state.shown[i.id] && now - state.shown[i.id] < cool)).map(i => {
      let s = i.score;
      if (!state.shown[i.id]) s *= 1.15;
      if (recent.some(r => r.type === i.type)) s *= 0.7;
      if (recent.some(r => r.rule === i.rule)) s *= 0.6;
      return [i, s];
    }).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (!scored.length) return null;
    let r = Math.random() * scored.reduce((a, x) => a + x[1] ** 4, 0);
    for (const [i, s] of scored) { r -= s ** 4; if (r <= 0) return i; }
    return scored[0][0];
  }
  /** 推送理由：最多三项，保证点子栏里一行放得下 */
  function whyText(i) {
    const parts = [`关联「${i.kpi}」`];
    parts.push(i.anomaly >= 0.8 ? "变化大" : i.anomaly >= 0.6 ? "变化明显" : "值得留意");
    if (i.personal_why) parts.push(i.personal_why);
    else if (i.learned >= 1.05) parts.push("你常点开这类");
    else if (i.learned <= 0.9) parts.push("已按反馈少推");
    else parts.push(state.shown[i.id] ? "再次提醒" : "首次出现");
    return parts.join(" · ");
  }

  // ---------------------------------------------------------------- 节拍器
  const paceSec = () => PACES[state.pace].sec;
  function schedule(sec) { nextAt = sec > 0 ? performance.now() + sec * 1000 : Infinity; paintFoot(); }
  function emitOne(manual) {
    if (pending || !S.scene || document.body.classList.contains("zen")) return;
    if (!manual && S.scene.playing) { schedule(12); return; }
    if (ideaError) { if (manual) reload(); return; }
    if (!summary.revision) { if (manual) LP.toast("正在读取点子…"); return; }
    const idea = pick();
    if (!idea) {
      if (manual) LP.toast("今天的点子都推过了，过一会儿再来");
      schedule(state.pace === "quiet" ? 0 : 60); paintFoot(); return;
    }
    if (manual && state.tab !== "today") {
      state.tab="today"; openId=null; save(); renderList();
    }
    if (S.reduceMotion || S.view.parked || S.scene.playing) {
      pending={idea,why:whyText(idea)};
      deliver(null); return;
    }
    const carrier = S.scene.spawn(idea, S);
    carrier.color = TYPES[idea.type].color;
    pending = { idea, carrier, why: whyText(idea) };
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => { if (pending && pending.idea === idea) deliver(null); }, 16000);  // 兜底：场景没来得及揭晓
    paintFoot();
  }
  function deliver(carrier) {
    if (!pending) return;
    const { idea, why } = pending;
    clearTimeout(pendingTimer); pending = null;
    state.shown[idea.id] = Date.now();
    const item = { id: idea.id, ts: Date.now(), read: false, why, idea: snapshot(idea) };
    state.basket = [item, ...state.basket.filter(b => b.id !== idea.id)].slice(0, 60);
    save();
    chime(idea.type);
    renderList(item.id);
    const chip = list.querySelector(`[data-id="${CSS.escape(item.id)}"]`);
    if (carrier && !S.reduceMotion) {
      chip && chip.classList.add("arriving");
      flySpark(carrier.x, carrier.y, TYPES[idea.type].color, () => { chip && chip.classList.remove("arriving"); landed(item); });
    } else landed(item);
    schedule(paceSec() * U.rand(0.75, 1.25));
  }
  function landed(item) {
    if (item.idea.subject?.revision!==revision || !state.basket.includes(item)) return;
    XF.track({ kind: "exposure", item: item.id, rule: item.idea.rule, text: item.idea.title, dim: item.idea.dim, value: item.idea.value,
      segment: item.idea.segment, domain: item.idea.domain, rank: 0 });
    const chip = list.querySelector(`[data-id="${CSS.escape(item.id)}"]`);
    if (chip) { chip.classList.add("is-new"); setTimeout(() => chip.classList.remove("is-new"), 2600); }
    if (!railOpen() && !document.querySelector("dialog[open]") && !document.body.classList.contains("zen")) peek(item);
    paintCount();
  }
  const snapshot = i => ({ subject:i.subject, id: i.id, rule: i.rule, type: i.type, domain: i.domain, kpi: i.kpi, title: i.title, num: i.num, note: i.note,
    detail: i.detail, evidence: i.evidence, link: i.link, ask: i.ask, period: i.period, dim: i.dim, value: i.value, segment: i.segment });

  // 场景切换时，还没揭晓的载体随旧场景一起消失：稍后重新冒
  function cancelDelivery() {
    if (!pending) return;
    clearTimeout(pendingTimer);
    pending = null;
    schedule(state.pace === "quiet" ? 0 : 2.4);
  }
  S.on("scene", cancelDelivery);
  function finishPending() {
    if (pending) deliver(null);
    if (S.scene) S.scene.carriers.length=0;
  }
  S.on("motion",enabled=>{if(!enabled)finishPending();});
  S.on("park",finishPending);
  S.on("zen", on => {
    if (!on) return;
    hidePeek();
    cancelDelivery();
    S.fx.length=0;
    if (S.scene) S.scene.carriers.length=0;
  });
  S.on("reveal", carrier => { if (pending && carrier.idea === pending.idea) deliver(carrier); });
  S.on("carrierclick", carrier => {
    if (!carrier.revealed) { S.reveal(carrier); return; }
    const b = state.basket.find(x => x.id === carrier.idea.id);
    if (b) openIdea(b.id, true);
  });

  // ---------------------------------------------------------------- 光点飞行（载体 → 点子栏）
  function flySpark(x0, y0, color, done) {
    const target = (railOpen() ? list.querySelector(".arriving") : tabBtn) || tabBtn;
    const r = target.getBoundingClientRect();
    const x1 = r.left + (railOpen() ? 22 : r.width / 2), y1 = r.top + (railOpen() ? 26 : r.height / 2);
    const cx = (x0 + x1) / 2 + (y1 - y0) * 0.25, cy = Math.min(y0, y1) - 120;
    const el = document.createElement("div");
    el.className = "lp-spark"; el.style.setProperty("--c", color);
    document.body.appendChild(el);
    const pts = [];
    for (let k = 0; k <= 24; k++) {
      const t = k / 24, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      pts.push({ transform: `translate(${a * x0 + b * cx + c * x1}px, ${a * y0 + b * cy + c * y1}px) scale(${1.4 - t * 0.9})`, opacity: k === 24 ? 0.2 : 1 });
    }
    const anim = el.animate(pts, { duration: 950, easing: "cubic-bezier(.45,.05,.35,1)" });
    anim.onfinish = () => { el.remove(); done(); };
  }

  // ---------------------------------------------------------------- 声音（默认关闭）：一声轻柔的铃
  let actx = null;
  function chime(type) {
    if (!state.sound || document.hidden || document.body.classList.contains("zen")) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const base = { good: 784, chance: 659.3, people: 587.3, risk: 493.9 }[type] || 659.3, t0 = actx.currentTime + 0.02;
      [[1, 0.16], [1.5, 0.08], [2.01, 0.05]].forEach(([m, v], i) => {
        const o = actx.createOscillator(), gn = actx.createGain();
        o.type = "sine"; o.frequency.value = base * m;
        gn.gain.setValueAtTime(0.0001, t0 + i * 0.07);
        gn.gain.exponentialRampToValueAtTime(v, t0 + i * 0.07 + 0.012);
        gn.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.07 + 1.8);
        o.connect(gn).connect(actx.destination); o.start(t0 + i * 0.07); o.stop(t0 + i * 0.07 + 1.9);
      });
    } catch (e) { /* 浏览器不支持就静音 */ }
  }

  // ---------------------------------------------------------------- 反馈
  function feedback(item, action) {
    const i = item.idea, rank = state.basket.findIndex(b => b.id === item.id);
    const body = JSON.stringify({ uid: XF.uid(), ctx: XF.ctx(), id: item.id, rule: i.rule, action, text: i.title, dim: i.dim, value: i.value,
      segment: i.segment, domain: i.domain, rank: rank < 0 ? null : rank });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon("/api/ideas/feedback", new Blob([body], { type: "application/json" }))) return;
    } catch (e) { /* 退回 fetch */ }
    fetch("/api/ideas/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  }

  // ---------------------------------------------------------------- 点子栏
  let rail, list, foot, tabBtn, countEl, peekEl, tabsEl;
  const railOpen = () => rail && rail.classList.contains("open");
  const mobile = () => window.innerWidth <= 760;
  function setRail(open, remember) {
    rail.inert = !open;
    rail.classList.toggle("open", open);
    document.body.classList.toggle("rail-open", open);
    tabBtn.setAttribute("aria-expanded", String(open));
    if (remember) { state.rail = open; save(); }
    S.setSafeRight(open && !mobile() ? rail.offsetWidth + 24 : 0);
    if (open) {
      hidePeek(); paintCount(); if (state.tab === "ask") renderAsks();
      if (mobile() || document.activeElement===tabBtn) rail.querySelector(".rail-close").focus({preventScroll:true});
    } else if (remember && (mobile() || rail.contains(document.activeElement))) tabBtn.focus({preventScroll:true});
  }
  const items = () => (state.tab === "kept" ? state.kept : state.basket);

  function chipHTML(b, isOpen) {
    const i = b.idea, t = TYPES[i.type] || TYPES.chance, url = linkURL(i.link);
    const kept = state.kept.some(k => k.id === b.id);
    return `<article class="idea${isOpen ? " open" : ""}${b.read ? "" : " unread"}" data-id="${esc(b.id)}" data-type="${esc(i.type)}" style="--c:${t.color}" role="listitem">
      <button class="idea-head" type="button" aria-expanded="${isOpen}">
        <span class="idea-meta"><i></i><em>${t.label}</em>${esc(i.domain)} · ${hhmm(b.ts)}${kept ? '<span class="star" title="已收藏">★</span>' : ""}</span>
        <span class="idea-line"><b class="idea-title">${esc(i.title)}</b><span class="idea-num">${esc(i.num)}</span></span>
      </button>
      <div class="idea-body"${isOpen ? "" : " hidden"}>
        <div class="idea-big"><b>${esc(i.num)}</b><small>${esc(i.note)}</small></div>
        <p class="idea-detail">${noOrphan(i.detail)}</p>
        ${i.evidence && i.evidence.length ? `<dl class="idea-ev">${i.evidence.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
        ${b.why ? `<div class="idea-why">${noOrphan(b.why)}</div>` : ""}
        <div class="idea-act">
          <button type="button" class="primary-act" data-a="drill"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 13.5h11M4 11V7M7 11V4.5M10 11V6.5M13 11V3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
            <b>下钻分析</b><span>看数字和 AI 解读</span></button>
          <div class="row">
            ${url ? `<a class="sec" href="${esc(url)}" data-a="go" title="打开${esc(i.link.label)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3H3.5v9.5H13V10M9 2.5h4.5V7M13.5 2.5 7.5 8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>打开页面</a>` : ""}
            ${i.ask ? `<button type="button" class="sec" data-a="ask"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 0 1-8 4.9L2.5 14l.9-3A5.5 5.5 0 1 1 13.5 8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>问助手</button>` : ""}
            <button type="button" class="sec" data-a="keep" aria-pressed="${kept}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill="${kept ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>${kept ? "已收藏" : "收藏"}</button>
            ${state.tab === "today" ? `<button type="button" data-a="skip" class="sec quiet" title="以后少推这类">不感兴趣</button>` : `<button type="button" data-a="unkeep" class="sec quiet">移出收藏</button>`}
          </div>
        </div>
      </div>
    </article>`;
  }
  function renderList(newId) {
    tabsEl.querySelectorAll("button").forEach(b => {
      b.classList.toggle("on", b.dataset.tab === state.tab);
      b.setAttribute("aria-selected", String(b.dataset.tab === state.tab));
      b.querySelector("span").textContent = b.dataset.tab === "kept" ? state.kept.length : b.dataset.tab === "ask" ? (asks.length || "") : state.basket.length;
    });
    if (state.tab === "ask") { renderAsks(); return; }
    if (ideaError) {
      list.innerHTML='<div class="rail-empty"><b>点子暂时无法读取</b><span>检查本机服务后，点击下方重试。</span></div>';
      return;
    }
    const arr = items();
    if (!arr.length) {
      list.innerHTML = state.tab === "kept"
        ? `<div class="rail-empty"><b>还没有收藏</b><span>点开点子，觉得有用就收藏</span></div>`
        : `<div class="rail-empty"><b>点子马上就来</b><span>${ideas.length ? "看看画面里冒出来的东西" : "正在读取数据…"}</span></div>`;
      return;
    }
    list.innerHTML = arr.map(b => chipHTML(b, b.id === openId && b.id !== newId)).join("");
  }
  function paintCount() {
    const unread = state.basket.filter(b => !b.read).length;
    countEl.textContent = state.basket.length;
    tabBtn.classList.toggle("has-unread", unread > 0);
    tabBtn.querySelector(".n").textContent = unread || state.basket.length || "";
  }
  function paintFoot(msg) {
    if (!foot) return;
    const manual=foot.querySelector(".now");
    manual.textContent=ideaError?"重试":"来一个";
    manual.disabled=loading && (ideaError || !summary.revision);
    let text = msg;
    if (!text) {
      if (ideaError) text = loading ? "正在重试…" : "未能读取经营数据";
      else if (!ideas.length) text = summary.revision ? "本期没有可用点子" : "正在读取点子…";
      else if (pending) text = "有个点子正在路上…";
      else if (state.pace === "quiet") text = "安静模式：点“来一个”才会冒";
      else if (nextAt === Infinity) text = "暂停中";
      else {
        const s = Math.max(0, Math.round((nextAt - performance.now()) / 1000));
        text = s < 60 ? `下一个点子大约 ${s} 秒后` : `下一个点子大约 ${Math.round(s / 60)} 分钟后`;
      }
    }
    foot.querySelector(".msg").textContent = text;
  }

  function openIdea(id, scroll) {
    if (state.tab !== "today" && !(state.tab === "kept" && state.kept.some(k => k.id === id))) {
      state.tab = "today"; save();
    }
    if (!railOpen()) setRail(true);
    openId = openId === id && !scroll ? null : id;
    const b = state.basket.find(x => x.id === id);
    if (b && openId === id && !b.read) { b.read = true; save(); feedback(b, "open"); }
    renderList(); paintCount();
    if (scroll) list.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest", behavior: S.reduceMotion ? "instant" : "smooth" });
  }

  function onListClick(e) {
    const art = e.target.closest(".idea"); if (!art) return;
    const id = art.dataset.id, a = e.target.closest("[data-a]");
    const b = state.basket.find(x => x.id === id) || state.kept.find(x => x.id === id);
    if (!a) { if (e.target.closest(".idea-head")) openIdea(id); return; }
    const act = a.dataset.a;
    if (act === "go") { feedback(b, "go"); return; }  // 让链接正常跳转
    e.preventDefault();
    if (act === "drill") { feedback(b, "drill"); XF.drill.open({ ...(b.idea.subject || { type: "idea", id: b.id, title: b.idea.title }), from: "今日点子" },{question:b.idea.ask}); return; }
    if (act === "ask") {
      feedback(b, "ask");
      if (XF.chat && XF.chat.ask) XF.chat.ask(b.idea.ask); else LP.toast("智能助手还没准备好");
    } else if (act === "keep") {
      const kept = state.kept.some(k => k.id === id);
      if (kept) state.kept = state.kept.filter(k => k.id !== id);
      else { state.kept = [{ id, ts: Date.now(), read: true, why: b.why, idea: b.idea }, ...state.kept].slice(0, MAX_KEPT); feedback(b, "keep"); LP.toast("已收藏，在“收藏”里能找到"); }
      save(); renderList();
    } else if (act === "unkeep") {
      state.kept = state.kept.filter(k => k.id !== id); save(); renderList();
    } else if (act === "skip") {
      feedback(b, "skip");
      state.muted[id] = 1;
      state.basket = state.basket.filter(x => x.id !== id);
      save(); openId = null;
      art.classList.add("leaving");
      setTimeout(() => { renderList(); paintCount(); }, 260);
      LP.toast("好的，以后少推这类");
    }
  }

  // 收起状态下新点子的提示条
  let peekTimer = 0;
  function peek(item) {
    const t = TYPES[item.idea.type];
    peekEl.style.setProperty("--c", t.color);
    peekEl.innerHTML = `<i></i><em>${t.label}</em><b>${esc(item.idea.title)}</b>`;
    peekEl.dataset.id = item.id;
    peekEl.tabIndex = 0; peekEl.classList.add("show");
    clearTimeout(peekTimer); peekTimer = setTimeout(hidePeek, 7000);
  }
  function hidePeek() { if (peekEl) { peekEl.tabIndex = -1; peekEl.classList.remove("show"); } }

  // ---------------------------------------------------------------- 猜你想问（模型根据增长、下滑、占比变化生成，按你的行为个性化排序）
  let asks = [], asksMeta = null, retryTimer = null, generation = 0;
  function setAsks(result) {
    const rev=result?.revision || result?.questions?.[0]?.subject?.revision;
    asksMeta=revision && rev && rev!==revision ? null : result;
    asks=asksMeta?.questions || [];
    if (state.tab==="ask") renderList(); else renderTabsOnly();
    S.emit("asks", asks, asksMeta);
    clearTimeout(retryTimer);
    if (asksMeta?.ready === false) retryTimer=setTimeout(pollQuestions,4000);
  }
  // 模型异步拟题时先展示统计候选，不替换正在操作的按钮。
  async function pollQuestions() {
    const token=generation;
    const busy=()=>document.hidden || railOpen() || document.querySelector("dialog[open],.suggest:hover,.suggest:focus-within");
    if (!busy()) {
      try {
        const result=await XF.api("questions",{uid:XF.uid()});
        if (token!==generation) return;
        if (result.revision && revision && result.revision!==revision) { reload(); return; }
        if (!busy()) { setAsks(result); return; }
      } catch { return; } // 保留本次已能使用的候选，等待下一次完整刷新。
    }
    retryTimer=setTimeout(pollQuestions,4000);
  }
  function renderTabsOnly() { const b = tabsEl.querySelector('[data-tab="ask"] span'); if (b) b.textContent = asks.length || ""; }
  function renderAsks() {
    if (!asks.length) {
      list.innerHTML=loading ? '<div class="rail-empty"><b>正在读取推荐问题…</b></div>' :
        '<div class="rail-empty"><b>暂时没有可用问题</b><button type="button" class="ask-retry">重新读取</button></div>';
      return;
    }
    list.innerHTML = `<div class="ask-head">${asksMeta && asksMeta.personalized ? "按你最近的关注和习惯排过序" : "根据今年的增长、下滑和占比变化生成"}</div>` +
      asks.map((q, i) => `<button type="button" class="ask" data-i="${i}"><b>${noOrphan(q.text)}</b><span>${esc(Object.entries(q.evidence || {}).slice(0, 2).map(([k, v]) => k + " " + v).join(" · "))}</span>${q.why ? `<em>${noOrphan(q.why)}</em>` : ""}</button>`).join("");
    if (railOpen()) exposeAsks(asks, "rail");
  }
  /** 曝光只记一次（同一会话、同一位置） */
  function exposeAsks(listQ, where) {
    if (document.hidden) return;
    let seen; try { seen = JSON.parse(sessionStorage.getItem("xf-ask-seen")) || {}; } catch (e) { seen = {}; }
    listQ.forEach((q, i) => {
      const k = (asksMeta?.day || dayKey()) + ":" + (q.subject?.revision || revision) + ":" + where + ":" + q.qid;
      if (seen[k]) return;
      seen[k] = 1;
      XF.track({ kind: "exposure", item: q.qid, rule: q.rule, dim: q.dim, value: q.value, segment: q.segment, domain: q.domain, text: q.text, rank: i, meta: { where } });
    });
    try { sessionStorage.setItem("xf-ask-seen", JSON.stringify(seen)); } catch (e) { /* 忽略 */ }
  }
  function openAsk(i, where) {
    const q = asks[i]; if (!q) return;
    XF.track({ kind: "click", item: q.qid, rule: q.rule, dim: q.dim, value: q.value, segment: q.segment, domain: q.domain, text: q.text, rank: i, meta: { where } });
    XF.drill.open({ ...(q.subject || { type: "sales", dim: q.dim, value: q.value }), title: q.text, rule: q.rule, from: "猜你想问" }, { question: q.text });
  }
  function onAskClick(e) {
    if (e.target.closest(".ask-retry")) { reload(); return; }
    const b = e.target.closest(".ask"); if (b) openAsk(+b.dataset.i, "rail");
  }

  // ---------------------------------------------------------------- 提示
  let toastEl, toastTimer;
  LP.toast = msg => {
    toastEl.textContent = msg; toastEl.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  };

  // ---------------------------------------------------------------- 取数
  async function reload() {
    const token=++generation;
    clearTimeout(retryTimer);
    loading=true; paintFoot();
    const params={uid:XF.uid()};
    const [data,result]=await Promise.allSettled([XF.api("ideas",params),XF.api("questions",params)]);
    if (token!==generation) return;
    loading=false;
    ideaError=!data.value?.summary?.revision;
    if (!ideaError) {
      ideas=data.value.ideas || [];
      LP.summary=summary=data.value.summary;
      restore(summary.revision);
      S.emit("summary", summary);
      foot.querySelector(".src").textContent = `${ideas.length} 条洞察 · 数据截至 ${summary.latest_label || "-"}`;
    } else {
      cancelDelivery(); hidePeek(); openId=null;
      if (S.scene) S.scene.carriers.length=0;
      revision=""; ideas=[]; LP.summary=summary={};
      Object.assign(state,fresh()); paintCount();
      foot.querySelector(".src").textContent="";
      S.emit("summaryerror");
    }
    setAsks(result.value || null);
    if (state.tab!=="ask") renderList();
    paintFoot();
  }

  LP.ideas = {
    init(dispatch) {
      rail = document.getElementById("lp-rail"); list = rail.querySelector(".rail-list"); foot = rail.querySelector(".rail-foot");
      tabsEl = rail.querySelector(".rail-tabs"); countEl = rail.querySelector(".rail-count");
      tabBtn = document.getElementById("lp-rail-tab"); peekEl = document.getElementById("lp-peek"); toastEl = document.getElementById("lp-toast");
      if (dispatch) return;
      list.addEventListener("click", e => (state.tab === "ask" ? onAskClick(e) : onListClick(e)));
      tabsEl.addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (!b) return; state.tab = b.dataset.tab; openId = null; save(); renderList(); });
      rail.querySelector(".rail-close").addEventListener("click", () => setRail(false, true));
      rail.addEventListener("keydown", e => {
        if (e.key!=="Tab" || !mobile() || !railOpen()) return;
        const buttons=[...rail.querySelectorAll("a[href],button:not(:disabled)")].filter(b=>b.offsetParent);
        const first=buttons[0], last=buttons.at(-1);
        if (e.shiftKey && e.target===first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && e.target===last) { e.preventDefault(); first?.focus(); }
      });
      tabBtn.addEventListener("click", () => setRail(!railOpen(), true));
      peekEl.addEventListener("click", () => { hidePeek(); openIdea(peekEl.dataset.id, true); });
      foot.querySelector(".now").addEventListener("click", () => LP.ideas.now());
      document.addEventListener("keydown", e => {
        if (!e.defaultPrevented && e.key === "Escape" && railOpen() && !document.querySelector("dialog[open],.chat-panel:not(.hidden)")) { openId = null; setRail(false,true); tabBtn.focus(); }
      });
      setRail(Boolean(state.rail) && !mobile());
      window.addEventListener("resize", () => S.setSafeRight(railOpen() && !mobile() ? rail.offsetWidth + 24 : 0));
      renderList(); paintCount();
      schedule(state.pace === "quiet" ? 0 : FIRST_DELAY);
      setInterval(() => {
        paintFoot();
        if (!document.hidden && !document.body.classList.contains("zen") && !document.querySelector("dialog[open]") && !pending && ideas.length && performance.now() >= nextAt) emitOne(false);
      }, 500);
      // horizon.js 在本脚本之后注册事件，等待其就绪再发起首批查询。
      if (document.readyState==="loading") document.addEventListener("DOMContentLoaded",reload,{once:true});
      else reload();
      setInterval(reload,15 * 60e3);
      let lastDay = dayKey();
      const refreshDay = () => {
        if (dayKey() === lastDay) return;
        lastDay = dayKey();
        cancelDelivery(); hidePeek(); openId=null;
        if (S.scene) S.scene.carriers.length=0;
        Object.assign(state, {day:lastDay, shown:{}, muted:{}, basket:[]});
        save(); paintCount(); renderList(); reload();
      };
      setInterval(refreshDay, 30000);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        if (dayKey() !== lastDay) refreshDay();
        else if (railOpen() && state.tab === "ask") exposeAsks(asks, "rail");
        else exposeAsks([...document.querySelectorAll(".suggestion[data-ix]")].map(b => asks[b.dataset.ix]).filter(Boolean), "greet");
      });  // 数据更新后点子随之更新
    },
    now() { if (pending) { LP.toast("有个点子正在路上"); return; } emitOne(true); },
    setPace(p) {
      if (!PACES[p]) return;
      state.pace = p;
      if (p==="quiet" && pending) {
        cancelDelivery();
        S.scene.carriers.length=0;
      }
      save(); schedule(p === "quiet" ? 0 : Math.min(PACES[p].sec, 6));
    },
    setSound(on) { state.sound = !!on; save(); if (on) chime("good"); },
    exposeAsks, openAsk, reload, chime,
    showTab(tab) { state.tab = tab; openId = null; save(); if (!railOpen()) setRail(true); renderList(); },
    get summary() { return summary; },
    get count() { return state.basket.length; },
  };
})();
