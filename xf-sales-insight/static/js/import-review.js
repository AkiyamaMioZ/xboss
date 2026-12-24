/* 三类台账共用同一份服务端预览。切换文件或重新核对时销毁全部勾选。 */
(() => {
  "use strict";
  const {esc} = XF;
  const n = value => Number(value).toLocaleString("zh-CN");
  const captions = {added:"新增", changed:"修改", removed:"不再保留", unchanged:"未变", duplicates:"合并重复"};
  function history(v) {
    const audit = v.review;
    if (!audit) return "";
    const counts = Object.entries(captions).filter(([k]) => audit.counts[k])
      .map(([k,text]) => text + " " + n(audit.counts[k])).join(" · ");
    const confirmed = Object.entries(audit.confirmed).map(([k,c]) => esc(k) + " " + n(c)).join("、");
    return `<details class="rev-saved"><summary>导入记录</summary><p>${counts}</p>
      ${confirmed ? `<p>已确认 ${confirmed}</p><p>原因　${esc(audit.reason)}</p>` : ""}</details>`;
  }
  function mount(host, preview, domain) {
    const review = preview.review;
    if (!review) return;
    const {groups, counts, totals} = review;
    const required = groups.filter(g => g.check);
    const scope = domain === "hr" ? "按人员、业务线、岗位和附表业务键统计" :
      domain === "partner" ? "按伙伴及各附表业务分组统计" : "按会计期和业务键统计，含沿用月份";
    host.innerHTML = `<section class="rev-box" aria-label="导入差异">
      <div class="in-row"><h3>导入差异</h3><span class="in-muted">${scope}</span></div>
      <div class="rev-counts">${Object.entries(captions).map(([k,text]) =>
        `<div><span>${text}</span><b class="${counts[k] && ["removed","duplicates"].includes(k) ? "in-warn" : ""}">${n(counts[k])}</b></div>`).join("")}</div>
      ${counts.removed ? '<p class="in-warn">未保留的记录将从当前台账移出，可在旧版本中找回。</p>' : ""}
      ${counts.duplicates ? '<p class="in-warn">按本次选用的字段比较，完全重复的记录只保留首行。同一业务键的字段有冲突时须先修正。</p>' : ""}
      ${totals.length ? `<details class="rev-totals" open><summary>经营表发生额合计 · 全部月份</summary>
        <div class="rev-line"><span>指标</span><span>当前版本</span><span>采用后</span></div>
        ${totals.map(row => `<div class="rev-line">${row.map(x => `<span>${esc(x)}</span>`).join("")}</div>`).join("")}
        <small>括号内为有值的行数。对比金额前请核对覆盖月份和代表处。</small></details>` : ""}
      ${groups.length ? `<div class="rev-options" aria-label="按类别查看差异">${groups.map((g,i) =>
        `<button type="button" data-group="${i}" aria-pressed="${i===0}">${esc(g.label)} · ${n(g.count)}</button>`).join("")}</div>
        <div class="rev-details" tabindex="0"></div><div class="rev-pages"></div><p class="rev-error" role="alert"></p>` :
        '<p class="in-muted">与当前台账的业务记录一致。</p>'}
      ${required.length ? `<fieldset class="rev-gate">
        <legend>关键变更确认</legend><p>请核对上方明细，逐类确认并填写原因。</p>
        ${required.map(g => `<label><input type="checkbox" autocomplete="off" value="${esc(g.check)}">确认${esc(g.label)}（${n(g.count)} 项）</label>`).join("")}
        <label class="rev-reason">确认原因<input type="text" autocomplete="off" maxlength="200" placeholder="请填写本次变更依据，将保存在版本记录中"></label>
        <p class="rev-state" role="status"></p></fieldset>` : ""}
    </section>`;
    const find = selector => host.querySelector(selector);
    function render(page) {
      const group = groups.find(g => g.label === page.group);
      host.querySelectorAll("[data-group]").forEach((b,i) => b.setAttribute("aria-pressed", String(groups[i]===group)));
      const area = find(".rev-details");
      area.innerHTML = page.rows.map(([table,key,changes,source]) =>
        `<article><div class="rev-key"><strong>${esc(table)}　${esc(key)}</strong><small>${esc(source)}</small></div>
          ${changes.map(([label,a,b]) => `<div class="rev-line"><span>${esc(label)}</span><span>${esc(a)}</span><span><i aria-hidden="true">→ </i>${esc(b)}</span></div>`).join("")}</article>`).join("");
      area.scrollTop = 0;
      const end = page.offset + page.rows.length;
      find(".rev-pages").innerHTML = group.count > review.page_size ?
        `<button type="button" class="in-link" data-offset="${page.offset-review.page_size}" ${page.offset ? "" : "disabled"}>上一页</button>
        <span>${page.offset+1}–${end} / ${n(group.count)}</span>
        <button type="button" class="in-link" data-offset="${end}" ${end<group.count ? "" : "disabled"}>下一页</button>` : "";
    }
    if (review.page) render(review.page);
    let seq=0;
    host.onclick = async e => {
      const b = e.target.closest("[data-group],[data-offset]");
      if (!b) return;
      const group = groups[b.dataset.group] || groups[find('[aria-pressed="true"]').dataset.group];
      const request = ++seq;
      find(".rev-error").textContent = "";
      try {
        const page = await XF.ops.post("differences", {domain, token:preview.token, base:preview.base,
          group:group.label, offset:Number(b.dataset.offset || 0)});
        if (request === seq && host.isConnected) render(page);
      } catch (err) {
        if (request === seq) find(".rev-error").textContent = err.message;
      }
    };
    host.oninput = () => sync(host);
    sync(host);
  }
  function payload(host) {
    return {checks:[...host.querySelectorAll(".rev-gate input:checked")].map(c => c.value),
      reason:host.querySelector(".rev-reason input")?.value.trim() || ""};
  }
  function sync(host) {
    const gate = host?.querySelector(".rev-gate");
    if (!gate || host.hidden) return;
    const remaining = gate.querySelectorAll("input[type=checkbox]:not(:checked)").length;
    const reason = payload(host).reason;
    gate.querySelector(".rev-state").textContent = remaining ? "还有 "+remaining+" 类待确认" :
      reason ? "已完成核对，可提交本批。" : "还需填写确认原因";
    const button = host.parentElement.querySelector('[data-do="commit"],[data-part="publish"]');
    if (button) button.disabled = !!remaining || !reason;
    const jump = host.parentElement.querySelector('[data-do="review-changes"]');
    if (jump) jump.textContent = remaining ? "去核对 "+remaining+" 类关键变更" : reason ? "查看已确认变更" : "去填写确认原因";
  }
  XF.importReview = {mount, payload, sync, history};
})();
