/* 启动台的经营摘要、推荐轮换和沉浸控制。 */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const S = LP.stage, esc = XF.esc;
  const welcome = document.querySelector(".welcome");
  const nav = document.querySelector(".nav-right");
  nav.insertBefore($("prefs-toggle"), $("nav-agent"));
  const svg = path => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  const chartPaths = {
    good: "M3 17l6-6 4 4 8-9m-6 0h6v6",
    risk: "M3 6l6 6 4-4 8 9m-6 0h6v-6",
    chance: "M10 3a9 9 0 1 0 11 11H10ZM14 2v8h8a9 9 0 0 0-8-8Z"
  };

  function greet() {
    const d = new Date(), h = d.getHours();
    $("lp-hello").textContent = h < 5 ? "夜深了" : h < 9 ? "早上好" : h < 12 ? "上午好" : h < 14 ? "中午好" : h < 18 ? "下午好" : "晚上好";
    $("local-time").textContent = d.toLocaleTimeString("zh-CN", {hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
    $("lp-date").textContent = (d.getMonth()+1) + "月" + d.getDate() + "日　星期" + "日一二三四五六"[d.getDay()];
  }
  greet(); setInterval(greet, 10000);

  // 同时展现累计口径和最近一个会计期；直接带条件打开图表。
  function figure(label, value, change, basis, key, missing=[]) {
    if (value==null) {
      const names=missing.map(m=>Number(m.slice(-2))+" 月");
      const reason=names.length ? "缺少 "+names.join("、") : "未取得完整会计期";
      const note=names.length===1 ? reason : names.length ? "缺少 "+names.length+" 个会计月" : reason;
      return '<button disabled data-period="'+key+'" title="'+esc(reason)+'"><span class="m-label">'+esc(label)+
        '</span><span class="m-value missing">数据缺期</span><span class="m-rate">'+esc(note)+'</span></button>';
    }
    const unit = Math.abs(value) >= 1e8 ? "亿" : Math.abs(value) >= 1e4 ? "万" : "元";
    const amount = (value / (unit === "亿" ? 1e8 : unit === "万" ? 1e4 : 1)).toFixed(2);
    const rate = change == null ? "" : '<span class="delta '+(change < 0 ? 'down':'up')+'">'+
      svg(change < 0 ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6") + XF.fmt.pct(Math.abs(change)) + '</span>';
    return '<button data-period="'+key+'" title="展开'+esc(label)+'的产品分析"><span class="m-label">'+esc(label)+'</span>'+
      '<span class="m-value">'+amount+'<small>'+unit+'</small></span><span class="m-rate">'+(rate ? basis+rate : "暂无可比基数")+'</span></button>';
  }
  S.on("summary", sm => {
    const p = sm.latest_period;
    if (!p) return;
    $("figures").innerHTML = figure("年累计报告金额",sm.ytd_complete===false ? null : sm.ytd,sm.ytd_yoy,"同比","ytd",sm.ytd_missing) +
      figure(+p.slice(-2)+" 月报告金额",sm.month,sm.month_mom,"环比","month");
    const stamp = $("nav-source");
    const source = document.createElement("span");
    source.className = "measure-source";
    source.textContent = XF.salesSourceLabel(sm.source) + " · " + p.slice(0,4) + "." + p.slice(4);
    $("figures").prepend(source);
    if (stamp) { stamp.dataset.period=p; stamp.textContent=source.textContent; }
  });
  S.on("summaryerror",()=>{
    $("figures").innerHTML='<button type="button" id="retry-ideas"><span class="m-label">暂时无法读取经营摘要</span><b>重新读取 ↻</b></button>';
    $("retry-ideas").onclick=LP.ideas.reload;
  });
  $("figures").addEventListener("click", e => {
    const button = e.target.closest("[data-period]"); if (!button || button.disabled) return;
    const ytd = button.dataset.period === "ytd", p = LP.summary.latest_period;
    const title = ytd ? "今年累计报告金额同比如何？" : +p.slice(-2) + " 月报告金额环比如何？";
    const subject = {id:button.dataset.period,type:"sales",group:"product_name",title,from:"经营摘要",revision:LP.summary.revision,
      compare:ytd ? "yoy" : "mom",filters:{period_from:ytd ? p.slice(0,4)+"01" : p, period_to:p}};
    XF.track({kind:"click", item:subject.id, dim:subject.group, text:title});
    XF.drill.open(subject, {question:title});
  });

  let questions = [], start = 0;
  function showQuestions() {
    const list = $("lp-asks");
    $("shuffle").disabled = questions.length < 4;
    if (!questions.length && location.protocol === "file:") {
      list.innerHTML = '<a style="color:var(--gold)" href="http://127.0.0.1:8765/">打开本机驾驶舱 ↗</a><span>查询数据需要先运行项目中的 run.sh。</span>';
      return;
    }
    if (!questions.length) {
      list.innerHTML = '<button id="retry-home">暂时没有可用问题，点击重新读取</button>';
      $("retry-home").onclick = LP.ideas.reload;
      return;
    }
    const top = [];
    list.innerHTML = Array.from({length: Math.min(3,questions.length)}, (_, rank) => {
      const ix = (start + rank) % questions.length, q = questions[ix];
      top.push(q);
      const kind = q.rule?.includes("share") ? "chance" : q.type;
      return '<button class="suggestion" data-ix="'+ix+'" title="'+esc(q.why)+'"><i class="'+esc(kind)+'">'+
        svg(chartPaths[kind] || chartPaths.chance)+'</i><span>'+esc(q.text)+'</span>'+svg("M6 18 18 6M7 6h11v11")+'</button>';
    }).join("");
    LP.ideas.exposeAsks(top,"greet");
  }
  S.on("asks", items => { questions = items || []; start = 0; showQuestions(); });
  $("shuffle").onclick = () => { start = (start + 3) % questions.length; showQuestions(); };
  $("lp-asks").onclick = e => {
    const b = e.target.closest("[data-ix]"); if (b) LP.ideas.openAsk(+b.dataset.ix, "greet");
  };
  // Android 可缩小布局视口。只缩小可视区域的键盘则在原布局内留出可滚动空间。
  const viewport=window.visualViewport;
  let layoutFrame;
  function revealTopic() {
    cancelAnimationFrame(layoutFrame);
    layoutFrame=requestAnimationFrame(()=>{
      const editing=document.activeElement===$("topic") && innerWidth<=930;
      const inset=editing && viewport?.scale===1 ? innerHeight-viewport.height-viewport.offsetTop : 0;
      welcome.classList.toggle("keyboard",inset>110);
      welcome.style.setProperty("--keyboard",Math.ceil(inset)+"px");
      if (!editing) return;
      const field=$("askbar").getBoundingClientRect(), bounds=welcome.getBoundingClientRect();
      const bottom=Math.min(document.querySelector(".lp-hud").getBoundingClientRect().top-8,
        innerHeight-inset-8, bounds.bottom);
      if (field.bottom>bottom || field.top<Math.max(0,bounds.top)) {
        $("askbar").scrollIntoView({block:"end",behavior:"instant"});
      }
    });
  }
  $("topic").addEventListener("focus",revealTopic);
  $("topic").addEventListener("blur",revealTopic);
  window.addEventListener("resize",revealTopic);
  viewport?.addEventListener("resize",revealTopic);
  $("askbar").onsubmit = async e => {
    e.preventDefault();
    const text = $("topic").value.trim(), button = e.target.querySelector("button");
    if (!text || button.disabled) { $("topic").focus(); return; }
    const note = $("query-note"); note.textContent = ""; button.disabled = true;
    try {
      if (document.body.classList.contains("dispatch") || /人力|员工|人才|在岗|伙伴|黑黄名单|编制|岗位|战核|作战地图|HR/i.test(text)) {
        await LP.dispatch.ask(text); $("topic").value=""; return;
      }
      // 销售入口只把明确的选景指令送给导航，带「公路」等字样的客户查询仍查合同。
      const command=text.normalize("NFKC").replace(/\s/g,"")
        .replace(/^(?:请|帮我|麻烦|我想|想|给我|带我|先|再)*(?:打开|看看|进入|切到|切换到?|回到|前往|去看?|跳到|查看|看下|看一看|看)?(?:一下)?/,"")
        .replace(/(?:页面|模块|板块|部分)?[吗吧呢。?!]*$/,"");
      if (/^(?:西部公路|公路|开车|湖边夜钓|夜钓|钓鱼|星际(?:航行|驾驶舱|巡航)?)$/.test(command)) {
        const answer=await XF.ops.ask(text,{sales:true});
        if (answer.type==="navigate") { $("topic").value=""; return; }
      }
      const r = await XF.post("analysis/follow", {text});
      if (r.subject) {
        XF.track({kind:"ask",dim:r.subject.group,item:r.subject.id,text});
        XF.drill.open(r.subject,{question:r.question});
      } else LP.toast(r.message);
      $("topic").value = "";
    } catch (err) { note.textContent = err.message; }
    finally { button.disabled = false; }
  };

  const pop = $("prefs"), toggle = $("prefs-toggle");
  let prefRequest=0;
  async function prefs(show, angle) {
    const request=++prefRequest;
    toggle.setAttribute("aria-expanded", String(show)); pop.hidden = !show;
    if (!show) return;
    const hint = $("pref-state");
    const initial=pop.querySelector('button[aria-pressed="true"]') || pop.querySelector("button");
    if (angle==null) initial.focus({preventScroll:true});
    try {
      const pref = angle == null ? await XF.api("analysis/preference", {uid:XF.uid()}) : await XF.post("analysis/preference",{angle});
      if (request!==prefRequest) return;
      if (angle!=null && document.body.classList.contains("dispatch")) LP.dispatch.load();
      pop.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.angle === (pref.source === "explicit" ? pref.angle : ""))));
      if (angle==null && document.activeElement===initial) pop.querySelector('button[aria-pressed="true"]')?.focus({preventScroll:true});
      hint.textContent = pref.source === "explicit" ? "已保存，下次分析生效。" : (pref.angle ? "根据历史反馈，当前优先展示"+(pref.angle === "growth" ? "增长" : "风险")+"。" : "将根据问题和你的选择调整顺序。");
    } catch (err) { if (request===prefRequest) hint.textContent = err.message; }
  }
  toggle.onclick = () => prefs(pop.hidden);
  pop.onclick = e => { if (e.target.dataset.angle !== undefined) prefs(true, e.target.dataset.angle); };
  pop.addEventListener("focusout",e=>{
    if (e.relatedTarget && e.relatedTarget!==toggle && !pop.contains(e.relatedTarget)) prefs(false);
  });
  document.addEventListener("click", e => { if (!pop.hidden && !toggle.contains(e.target) && !pop.contains(e.target)) prefs(false); });

  // 隐去业务信息时暂停推送，不改变用户的场景或点子节奏。
  function zen(on) {
    if (on) {
      if ($("lp-rail").classList.contains("open")) document.querySelector(".rail-close").click();
      if (!pop.hidden) prefs(false);
      if(document.querySelector(".chat-panel:not(.hidden)")) XF.chat?.close?.();
    }
    if (!on && location.protocol!=="file:") {
      const url=new URL(location.href);
      if (url.searchParams.has("play")) {
        url.searchParams.delete("play");
        history.replaceState(null,"",url);
      }
    }
    document.body.classList.toggle("zen", on);
    S.emit("zen",on);
    S.reframe();
    for (const el of [welcome, nav.parentElement, $("lp-rail-tab"), document.querySelector(".chat-panel")]) {
      if (el) el.inert=on;
    }
    $("zen").setAttribute("aria-pressed", String(on));
    $("zen").title = on ? "退出沉浸模式（Esc）" : $("drive-title").textContent+"（F）";
    $("zen").setAttribute("aria-label", $("zen").title);
  }
  $("zen").onclick = () => zen(!document.body.classList.contains("zen"));
  if(new URLSearchParams(location.search).get("play")==="1") zen(true);
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (!pop.hidden) { prefs(false); toggle.focus(); }
    if (document.body.classList.contains("zen") && $("hud-pop").hidden) zen(false);
  });
})();
