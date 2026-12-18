/* 启动台入口：顶栏、问候与“猜你想问”、场景与设置（收在一个按钮里）、接入智能助手。
 *
 * 交互原则（v2.3）：首页是“看风景 + 等点子”的地方，画面要安静——
 *   - 低频的设置（场景、节奏、提示音）收进左下角一个“场景与设置”按钮，不常驻占屏；
 *   - 重复的信息不重复放（今年累计只在问候语里出现一次）；
 *   - 新功能放在看得见的地方：“猜你想问”的前三个问题直接摆在问候语下面。 */
(function () {
  "use strict";
  const LP = window.LP, S = LP.stage, state = LP.state;
  const ORDER = ["moon", "road", "lantern", "space", "forest", "lake"];
  /** “自动”：按时段换景——清晨森林、白天驾驶舱、傍晚公路、入夜提灯、深夜夜钓 */
  const autoScene = (h = new Date().getHours()) => (h >= 5 && h < 10 ? "forest" : h < 16 && h >= 10 ? "space" : h >= 16 && h < 19 ? "road" : h >= 19 && h < 22 ? "lantern" : "lake");
  const ICON_AUTO = `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.6V8l2.4 1.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  const ICON_CARET = `<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 7.5 6 4.5 9 7.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const ICON_CHECK = `<svg class="check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  XF.renderNav("index.html", { overlay: true, theme: false });
  S.init(document.getElementById("lp-stage"));

  // ---------------- 场景 ----------------
  // 网址里的 ?scene=lake 只决定这一次打开哪个场景（演示用），不改用户保存的偏好
  let forced = (q => (LP.scenes[q] ? q : null))(new URLSearchParams(location.search).get("scene"));
  const isAuto = () => !forced && (state.scene === "auto" || !LP.scenes[state.scene]);
  // 某个场景文件没加载成功时，退回到第一个可用的场景，启动台不至于整页报错
  const firstScene = () => ORDER.find(id => LP.scenes[id]);
  const current = () => { const id = forced || (isAuto() ? autoScene() : state.scene); return LP.scenes[id] ? id : firstScene(); };
  const sceneBtn = document.getElementById("hud-scene"), pop = document.getElementById("hud-pop"), sceneBox = document.getElementById("hud-scenes");

  const sceneHint = document.getElementById("hud-scene-hint");
  const sceneDesc = id => (id === "auto" ? `按时段自动换景，现在是${(LP.scenes[autoScene()] || {}).name || "默认场景"}` : (LP.scenes[id] || {}).tagline || "");
  const checkedId = () => (isAuto() ? "auto" : current());

  function paintScenes() {
    const sc = LP.scenes[current()];
    sceneBtn.innerHTML = `${sc ? sc.icon : ""}<span class="nm">${esc(sc ? sc.name : "场景")}</span>${isAuto() ? `<span class="auto">自动</span>` : ""}${ICON_CARET}`;
    // 自动切换和六个场景卡片：图标 + 场景代表色，选中的描金边打勾；说明文字只在下方显示一行（悬停 / 键盘聚焦时切换）
    const opt = (id, icon, name) => {
      const on = checkedId() === id;
      return `<button type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-s="${id}" class="${on ? "on" : ""}" aria-describedby="hud-scene-hint">
        <span class="sw sw-${id}">${icon}${on ? ICON_CHECK : ""}</span><b>${esc(name)}</b></button>`;
    };
    const had = sceneBox.contains(document.activeElement) && document.activeElement.dataset.s;  // 重绘后把焦点放回原来的选项
    sceneBox.innerHTML = opt("auto", ICON_AUTO, "自动") + ORDER.filter(id => LP.scenes[id]).map(id => opt(id, LP.scenes[id].icon || "", LP.scenes[id].name)).join("");
    sceneHint.textContent = sceneDesc(had || checkedId());
    const nb = had && sceneBox.querySelector(`[data-s="${had}"]`);
    if (nb) { sceneBox.querySelectorAll("[role=radio]").forEach(x => x.tabIndex = x === nb ? 0 : -1); nb.focus(); }
  }
  const hintFor = e => { const b = e.target.closest && e.target.closest("button[data-s]"); sceneHint.textContent = sceneDesc(b ? b.dataset.s : checkedId()); };
  sceneBox.addEventListener("pointerover", hintFor);
  sceneBox.addEventListener("focusin", hintFor);
  sceneBox.addEventListener("pointerleave", () => { sceneHint.textContent = sceneDesc(checkedId()); });
  sceneBox.addEventListener("click", e => {
    const b = e.target.closest("button[data-s]"); if (!b) return;
    forced = null; state.scene = b.dataset.s; LP.save();
    S.setScene(LP.scenes[current()]);
    paintScenes();
  });
  /** 单选组的键盘操作：方向键在选项间移动（Tab 只停一次），回车 / 空格选中 */
  function radioKeys(box, cols) {
    box.addEventListener("keydown", e => {
      const items = [...box.querySelectorAll("[role=radio]")], i = items.indexOf(document.activeElement);
      if (i < 0) return;
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols, Home: -i, End: items.length - 1 - i }[e.key];
      if (step === undefined) return;
      e.preventDefault();
      const next = items[Math.min(items.length - 1, Math.max(0, i + step))];
      items.forEach(x => x.tabIndex = x === next ? 0 : -1);
      next.focus();
    });
  }
  radioKeys(sceneBox, 3);

  // 自动模式下跨时段时换景
  setInterval(() => { if (isAuto() && S.scene && S.scene.id !== autoScene()) { S.setScene(LP.scenes[autoScene()]); paintScenes(); } }, 60e3);

  // ---------------- “场景与设置”弹层：点外面、按 Esc 关闭，焦点进出有序 ----------------
  function setPop(open) {
    pop.hidden = !open; sceneBtn.setAttribute("aria-expanded", String(open));
    if (open) { paintScenes(); paintPace(); (sceneBox.querySelector("[aria-checked='true']") || pop.querySelector("button")).focus(); }
  }
  sceneBtn.addEventListener("click", e => { e.stopPropagation(); setPop(pop.hidden); });
  // 用事件路径判断“点在外面”：弹层里的按钮点完会重绘，e.target 已经不在文档里了，不能用 contains 判断
  document.addEventListener("click", e => { const path = e.composedPath(); if (!pop.hidden && !path.includes(pop) && !path.includes(sceneBtn)) setPop(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !pop.hidden) { setPop(false); sceneBtn.focus(); } });
  // 非模态弹层：键盘 Tab 离开弹层（且不是回到按钮）时自动收起
  pop.addEventListener("focusout", e => { const to = e.relatedTarget; if (to && !pop.contains(to) && to !== sceneBtn) setPop(false); });

  // ---------------- 节奏 / 提示音 ----------------
  const paceBox = document.getElementById("hud-pace"), paceHint = document.getElementById("hud-pace-hint");
  function paintPace() {
    const had = paceBox.contains(document.activeElement) && document.activeElement.dataset.p;
    paceBox.innerHTML = Object.entries(LP.PACES).map(([k, p]) =>
      `<button type="button" role="radio" data-p="${k}" class="${state.pace === k ? "on" : ""}" aria-checked="${state.pace === k}" tabindex="${state.pace === k ? 0 : -1}">${p.label}</button>`).join("");
    paceHint.textContent = (LP.PACES[state.pace] || {}).hint || "";
    const nb = had && paceBox.querySelector(`[data-p="${had}"]`); if (nb) nb.focus();
  }
  paceBox.addEventListener("click", e => {
    const b = e.target.closest("button[data-p]"); if (!b) return;
    LP.ideas.setPace(b.dataset.p); paintPace();
  });
  radioKeys(paceBox, 1);
  const soundBtn = document.getElementById("hud-sound");
  function paintSound() { soundBtn.setAttribute("aria-checked", String(!!state.sound)); }
  soundBtn.addEventListener("click", () => { LP.ideas.setSound(!state.sound); paintSound(); });

  // ---------------- 智能助手：启动台也能用（“打开经营总览”“今年金额多少”） ----------------
  XF.chatOffsetRight = () => (document.body.classList.contains("rail-open") && innerWidth >= 760 ? document.getElementById("lp-rail").offsetWidth + 24 : 0);
  XF.agent.register("index.html", { getState: () => ({ scene: S.scene && S.scene.id, ideas_today: LP.ideas.count }) });

  // ---------------- 启动 ----------------

  paintScenes(); paintPace(); paintSound();
  S.on("scene", paintScenes);
  LP.ideas.init();
  S.setScene(LP.scenes[current()], true);
  document.dispatchEvent(new Event("xf:ready"));
})();
