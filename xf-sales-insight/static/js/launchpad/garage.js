/* 座舱偏好与经营偏好分开存放，每种车型保留自己上次使用的车漆。 */
(() => {
  "use strict";
  const S = LP.stage, road = LP.scenes.road;
  const popup = document.getElementById("hud-pop");
  const anchor = popup?.querySelector("#hud-pace")?.closest(".pop-sec");
  const toggle = document.getElementById("garage-open"), dial = document.getElementById("hud-scene");
  if (!road || !anchor || !toggle || !dial) return;

  const models = {
    open: { name: "敞篷跑车", paint: "cherry", line: "M4 19 7 14 23 11 28 6h4l-3 6h11l5-3 9 2 3 7h-5M40 19H20m-12 0H3" },
    trail: { name: "硬派越野", paint: "jade", line: "M3 19V9h12l5-6h31v16h-1M20 19h18M9 19H3m48-13h5v10h-5M17 9h30M31 4v5" },
    gt: { name: "复古 GT", paint: "ivory", line: "M4 19V14c6-4 11-4 18-5l9-6h7l12 6 7 3v7h-5M40 19H20M8 19H4m19-9h23M34 4v5" },
  };
  const key = "xf-launchpad:garage:v1";
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch (_) { /* 隐私模式 */ }
  const palette = road.finishes;
  const paints = {};
  for (const [id, m] of Object.entries(models)) {
    const color = saved?.paints?.[id];
    paints[id] = typeof color === "string" && Object.hasOwn(palette, color) ? color : m.paint;
  }
  let model = typeof saved?.model === "string" && Object.hasOwn(models, saved.model) ? saved.model : "open";
  LP.garage = { get current() { return { model, color: paints[model] }; } };

  const box = document.createElement("section");
  box.id = "road-garage";
  box.className = "pop-sec";
  box.hidden = true;
  box.innerHTML = `<div class="pop-row"><h3 id="garage-label">公路座舱</h3>
      <span id="paint-name" aria-live="polite"></span></div>
    <div class="garage-models" role="radiogroup" aria-labelledby="garage-label">
      ${Object.entries(models).map(([id, m]) => `<button type="button" role="radio" data-car="${id}">
        <svg viewBox="0 0 60 27" aria-hidden="true"><path d="${m.line}"/><circle cx="14" cy="19" r="5"/><circle cx="46" cy="19" r="5"/></svg>${m.name}</button>`).join("")}
    </div>
    <div class="garage-finishes" role="radiogroup" aria-label="车漆">
      ${Object.entries(palette).map(([id, p]) => `<button type="button" role="radio" data-paint="${id}" aria-label="${p.name}" title="${p.name}"
        style="--paint-high:${p.high};--paint-base:${p.base};--paint-low:${p.low}"><i></i></button>`).join("")}
    </div>`;
  anchor.before(box);
  const paintName = box.querySelector("#paint-name");
  function paintUI() {
    paintName.textContent = "车漆 · " + palette[paints[model]].name;
    for (const b of box.querySelectorAll("button")) {
      const on = b.dataset.car === model || b.dataset.paint === paints[model];
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }
  function select(b) {
    if (!b || S.scene !== road || b.getAttribute("aria-checked") === "true") return;
    if (b.dataset.car) model = b.dataset.car;
    else paints[model] = b.dataset.paint;
    road.fitVehicle(S);
    S.dirty = true;
    paintUI();
    try { localStorage.setItem(key, JSON.stringify({ model, paints })); } catch (_) { /* 本页仍可切换 */ }
  }
  box.addEventListener("click", e => select(e.target.closest("button")));
  box.addEventListener("keydown", e => {
    const group = e.target.closest('[role="radiogroup"]');
    if (!group) return;
    const items = [...group.children], i = items.indexOf(e.target);
    const keys = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 };
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const next = items[(keys[e.key] + items.length) % items.length];
    next.focus();
    select(next);
  });
  // 两个入口复用一组控件。快捷入口只展开车型与车漆，小屏无需滚过场景缩略图。
  const heading = document.getElementById("hud-scenes-h"), title = heading.textContent;
  const close = document.getElementById("close-gallery");
  function quick(on) {
    popup.classList.toggle("garage-only", on);
    toggle.setAttribute("aria-expanded", String(on));
    dial.setAttribute("aria-expanded", String(!on && !popup.hidden));
    popup.setAttribute("aria-label", on ? "换车与车漆" : "场景与设置");
    close.setAttribute("aria-label", on ? "关闭车库" : "关闭场景设置");
    heading.textContent = on ? "公路座舱" : title;
    if (on) heading.after(paintName);
    else box.querySelector(".pop-row").append(paintName);
  }
  // 在快捷车库里按场景拨盘时，直接切到场景选择。
  dial.addEventListener("click", () => {
    if (!popup.classList.contains("garage-only")) return;
    popup.hidden = true;
    quick(false);
  }, true);
  toggle.addEventListener("pointerdown", e => {
    if (!popup.hidden) e.preventDefault();
  });
  toggle.addEventListener("click", e => {
    e.stopPropagation();
    if (!popup.hidden && popup.classList.contains("garage-only")) {
      close.click();
      return;
    }
    quick(true);
    popup.hidden = false;
    popup.scrollTop = 0;
    box.querySelector('[data-car][aria-checked="true"]').focus({preventScroll:true});
  });
  new MutationObserver(() => {
    if (!popup.hidden || !popup.classList.contains("garage-only")) return;
    quick(false);
    if (!toggle.hidden && document.activeElement === dial) toggle.focus({preventScroll:true});
  }).observe(popup, {attributes:true, attributeFilter:["hidden"]});
  function sync(scene) {
    toggle.hidden = box.hidden = scene !== road;
    if (toggle.hidden && popup.classList.contains("garage-only")) quick(false);
    if (!box.hidden) paintUI();
  }
  S.on("scene", sync);
  sync(S.scene);
})();
