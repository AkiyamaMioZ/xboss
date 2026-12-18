/* 人力驾驶舱：组织 · 干部 · 员工 × HRBP · 业务主管（对应 HRBP 与业务主管协同关注说明图）。
 *   左列 HRBP：看系统、看趋势、促机制与能力建设；右列业务主管：看目标、看交付、带团队拿结果；
 *   中列共同结果：双方共同负责的结果，用 0–100 的健康分 + 分项表示；
 *   底部协同闭环：系统自动发现的问题，按 共同诊断 → 对齐问题 → 分工行动 → 复盘调整 推进（阶段保存在服务端）。 */
(async function () {
  const { esc } = XF;
  const U = HRUI;
  const metaP = HR.getMeta();
  XF.renderNav("hr-cockpit.html", { app: "hr", meta: metaP });
  const sp = new URLSearchParams(location.search);
  let bg = sp.getAll("bg");
  let data = null;

  const msBg = XF.multiSelect(document.getElementById("f-bg"), { label: "事业群", options: ["运营商BG", "政企BG", "互联网BG", "渠道与生态BG"], value: bg,
    onChange: v => { bg = v; load(); } });
  const q = () => (bg.length ? { bg } : {});
  const link = l => (l ? `${l.page}?${XF.toQuery(l.params || {})}` : null);

  // ---------- KPI ----------
  const kpiBox = document.getElementById("kpis");
  function renderKpis(ks) { kpiBox.innerHTML = ks.map(U.kpiCard).join(""); }

  // ---------- 矩阵 ----------
  const ROWS = [["org", "组", "组织"], ["cadre", "干", "干部"], ["staff", "员", "员工"]];
  const mx = document.getElementById("mx");
  function metricTile(m) {
    const href = link(m.link);
    const tagName = href ? "a" : "div";
    const st = m.status || "neutral";
    const bar = m.bar ? U.bullet(m.bar.value, m.bar.target, st === "neutral" ? "" : st) : "";
    return `<${tagName} class="mx-m"${href ? ` href="${esc(href)}"` : ""} title="${esc(m.label + "：" + m.value + (m.unit || "") + (m.note ? "，" + m.note : ""))}">
      <div class="l"><span class="dot ${st}" aria-hidden="true"></span><span>${esc(m.label)}</span></div>
      <div class="v">${esc(m.value)}${m.unit ? `<small>${esc(m.unit)}</small>` : ""}</div>
      <div class="n">${esc(m.note || "")}</div>${bar}</${tagName}>`;
  }
  const wordStatus = v => (v >= 75 ? "good" : v >= 60 ? "watch" : "risk");
  function sharedCell(key, label, s) {
    const ws = Object.entries(s.scores).map(([w, v]) => `<div class="w"><span>${esc(w)}</span><span class="bullet"><i class="${wordStatus(v)}" style="width:${v}%"></i></span><em>${v}</em></div>`).join("");
    return `<article class="card mx-cell mx-shared" data-module-id="hr_mx_${key}_shared">
      <div class="mx-t"><b>${esc(label)}｜${esc(s.title)}</b></div>
      <div class="sh"><div class="sc"><b class="${wordStatus(s.score)}">${s.score}</b><span>健康分</span></div><div class="ws">${ws}</div>
        <div class="ws-line">${Object.entries(s.scores).map(([w, v]) => `<span>${esc(w)}<em class="${wordStatus(v)}">${v}</em></span>`).join("")}</div></div>
      <div class="ins" title="${esc(s.insight)}">${esc(s.insight)}</div></article>`;
  }
  function renderMatrix(m) {
    let h = `<div></div>
      <div class="mx-h"><b>HRBP｜组织与人才伙伴</b><span>看系统、看趋势、促机制与能力建设</span></div>
      <div class="mx-h center"><b>共同结果</b><span>双向对齐信息与行动</span></div>
      <div class="mx-h"><b>业务主管｜团队经营者</b><span>看目标、看交付、带团队拿结果</span></div>`;
    ROWS.forEach(([key, ch, label], i) => {
      const r = m[key];   // --o：手机上逐行堆叠，每行“共同结果”在前
      h += `<div class="mx-row" aria-hidden="true"><i>${ch}</i><span>${label}</span></div>`;
      h += `<article class="card mx-cell" style="--o:${i * 3 + 1}" data-module-id="hr_mx_${key}_hrbp"><div class="mx-t"><b>${label}｜${esc(r.hrbp.title)}</b><span>${esc(r.hrbp.lens)}</span></div>
        <div class="mx-ms">${r.hrbp.metrics.map(metricTile).join("")}</div></article>`;
      h += sharedCell(key, label, r.shared).replace('<article class="card mx-cell mx-shared"', `<article class="card mx-cell mx-shared" style="--o:${i * 3}"`);
      h += `<article class="card mx-cell" style="--o:${i * 3 + 2}" data-module-id="hr_mx_${key}_mgr"><div class="mx-t"><b>${label}｜${esc(r.mgr.title)}</b><span>${esc(r.mgr.lens)}</span></div>
        <div class="mx-ms">${r.mgr.metrics.map(metricTile).join("")}</div></article>`;
    });
    mx.innerHTML = h;
  }

  // ---------- 协同闭环 ----------
  const loopBox = document.getElementById("loop");
  const STAGE_TIP = { 共同诊断: "主管讲业务事实，HRBP 补组织与人才信号", 对齐问题: "区分目标、机制、干部或能力根因",
    分工行动: "主管牵引业务动作，HRBP 提供方案并推动", 复盘调整: "看结果、团队状态与能力变化" };
  function renderLoop(d) {
    const issues = d.issues.filter(i => i.stage !== d.closed);
    const closed = d.issues.length - issues.length;
    const per = window.innerHeight < 860 ? 1 : 2;
    loopBox.innerHTML = `<div class="loop-h"><b>协同闭环</b><span>系统发现 ${d.issues.length} 个问题${closed ? `，已闭环 ${closed} 个` : ""}；点“推进”记录进展</span></div>` +
      d.stages.map((stg, i) => {
        const list = issues.filter(x => x.stage === stg);
        const nxt = d.stages[i + 1] || d.closed;
        const cards = list.slice(0, per).map(x => `<div class="iss">
            <a class="t" href="${esc(link(x.link) || "#")}" title="${esc(x.title)}">${esc(x.title)}</a>
            <button type="button" class="btn go" data-iss="${esc(x.id)}" data-next="${esc(nxt)}" title="推进到「${esc(nxt)}」">${i === d.stages.length - 1 ? "闭环" : "推进 →"}</button>
            <div class="d" title="${esc(x.detail + " · " + x.owner)}">${esc(x.detail)} · ${esc(x.owner)}</div></div>`).join("");
        return `<section class="loop-col" aria-label="${esc(stg)}"><header><b>${["①", "②", "③", "④"][i]} ${esc(stg)}</b><span>${esc(STAGE_TIP[stg])}</span><em>${list.length}</em></header>
          ${cards || `<div class="loop-empty">暂无</div>`}${list.length > per ? `<div class="loop-more">还有 ${list.length - per} 项</div>` : ""}</section>`;
      }).join("");
  }
  loopBox.addEventListener("click", async e => {
    const b = e.target.closest("[data-iss]"); if (!b) return;
    b.disabled = true;
    try { await XF.post("hr/edit", { scope: "issue", key: b.dataset.iss, field: "stage", value: b.dataset.next }); await load(); }
    catch (err) { b.disabled = false; b.textContent = "重试"; }
  });

  // ---------- 全屏 / 加载 ----------
  const fsBtn = document.getElementById("fullscreen");
  fsBtn.addEventListener("click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}));
  document.addEventListener("fullscreenchange", () => { fsBtn.textContent = document.fullscreenElement ? "退出全屏" : "⛶ 全屏"; });

  async function load() {
    history.replaceState(null, "", "hr-cockpit.html" + (bg.length ? "?" + XF.toQuery({ bg }) : ""));
    document.getElementById("to-plan").href = "hr-plan.html" + (bg.length ? "?" + XF.toQuery({ bg }) : "");
    if (!data) { kpiBox.innerHTML = Array(6).fill(`<div class="card k2">${U.skeleton(64)}</div>`).join(""); mx.innerHTML = ""; }
    try {
      data = await HR.api("cockpit", q());
    } catch (err) {
      mx.innerHTML = `<div style="grid-column:1/-1">${U.errorBox("驾驶舱数据暂时取不到", "retry")}</div>`;
      document.getElementById("retry")?.addEventListener("click", load);
      return;
    }
    document.getElementById("period").textContent = `${data.period} · 人员快照 ${data.snapshot || ""}`;
    document.getElementById("scope-text").textContent = `${bg.length ? bg.join("、") : "全部事业群"} · 组织 · 干部 · 员工 ｜ HRBP 与业务主管共同关注`;
    renderKpis(data.kpis); renderMatrix(data.matrix); renderLoop(data);
    document.dispatchEvent(new CustomEvent("xf:ready"));
  }
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => data && renderLoop(data), 200); });

  XF.agent.register("hr-cockpit.html", {
    getState: () => ({ bg }),
    async set_filters({ filters: f, mode }) {
      if (mode === "replace") bg = [];
      if (f.bg) bg = f.bg;
      msBg.value = bg; await load();
      return bg.length ? bg.join("、") : "全部事业群";
    },
  });
  load();
})();
