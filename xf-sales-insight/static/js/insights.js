/* 经营发现。会计月、代表处和版本随链接传递，用户上下文留在本机。 */
(() => {
  "use strict";
  const O=XF.ops,R=O.records;
  const {esc,icon,month,scope,track}=O;
  const $=id=>document.getElementById(id);
  const params=()=>Object.fromEntries(new URLSearchParams(location.search));
  const section=$("op-section"), observe=O.onVisible();
  let feed, byId, page={}, question, related=[], briefing={}, detailAI={}, request=0;
  let discovered, disposePlot, toastTimer, activeTab="全部", libraryTopic="", libraryFilter="", libraryText="";
  const changeName={new:"本月新预警",ongoing:"同题连续预警",clear:"本月未再触发"};
  const topics={"预算费用":"budget","订收回":"flow","应收风险":"ar","投入产出":"roi","KPI达成":"kpi","固定码项目":"project"};
  O.art=topic=>{
    const scene=({"人力资源":"lake",hr:"lake",partner:"road","应收风险":"lake","固定码项目":"space","KPI达成":"space","订收回":"lake"})[topic]||"road";
    return `<figure aria-hidden="true" class="report-print"><img src="img/edition/${scene}.svg" width="360" height="190" alt=""></figure>`;
  };
  if(["hr","partner"].includes(params().mode)){
    O.readDomain(params());
    return;
  }
  if (XF.compact) {
    document.querySelector(".op-identity h1").textContent = "问题发现";
    document.title = "问题发现 · 经营发现 · xBoss";
  }
  const route=(fields={})=>O.link({...scope(feed),...fields});
  const btn=(action,text,ic,extra="")=>`<button type="button" class="op-button ${extra}" data-do="${action}">${ic?icon(ic):""}<span>${esc(text)}</span></button>`;
  const href=(data,html,cls="",key="")=>`<a href="${esc(route(data))}" class="${cls}" data-route="${esc(key)}">${html}</a>`;
  const fromFeed=id=>byId.get(id);
  const fmtTopic=q=>`<span class="topic tone-${q.tone}">${esc(q.topic)}</span>`;
  function toast(text) {
    clearTimeout(toastTimer);
    $("op-toast").hidden=false;$("op-toast").textContent=text;
    toastTimer=setTimeout(()=>$("op-toast").hidden=true,3500);
  }
  function visit(target,replace=false,refresh=false) {
    const url=typeof target==="string"?target:O.link({...scope(feed),...target});
    if ($("op-dialog").open) R.close();
    const same=new URL(url,location.href).href===location.href;
    if (!same) history[replace?"replaceState":"pushState"](null,"",url);
    return load({reset:!same,refresh});
  }
  // 即使月报尚未接入，也能返回首页或切到独立的合同页。
  function reportTabs(selected, financial, counts={}) {
    $("op-nav").hidden=false;
    $("op-tabs").innerHTML=XF.opsTabs.map(([mode,name,href])=>{
      if(href)return `<a href="${href}" data-sales="${href}">${name}</a>`;
      const count=counts[mode];
      return `<a ${financial?'data-route=""':""} href="${esc(O.link({...financial,mode}))}" ${mode===selected?'aria-current="page"':""}>${name}${count?`<small>${count}</small>`:""}</a>`;
    }).join("");
    XF.routeSales(financial?{...financial,mode:selected,id:!selected && byId.has(page.id)?page.id:""}:{});
  }
  function unavailable() {
    $("op-scope").hidden=$("op-ask").hidden=true;
    $("op-model").textContent="";
    reportTabs(params().mode||"");
  }
  function screenProblem(e) {
    unavailable();
    section.innerHTML=`<div class="op-empty problem">${icon("info")}<h2>${esc(e.message)}</h2>
      <p>当前页面没有替换您的筛选条件。</p>
      <div><a class="op-button primary" href="insights.html">查看当前版本</a>
      <a class="op-button" href="sources.html#history">核对版本</a></div></div>`;
  }
  function empty() {
    unavailable();
    section.innerHTML=`<div class="op-empty problem">${icon("table")}<h2>先接入经营数据</h2>
      <p>已接入的销售合同可在销售结果中查看。导入月度经营、应收或项目表后，这里会显示相应的发现。</p>
      <div><a class="op-button primary" href="sources.html">接入数据</a>
      <a class="op-button" href="overview.html">销售结果</a></div></div>`;
  }
  function header() {
    const {current,office,period,tasks}=feed;
    $("op-scope").hidden=$("op-ask").hidden=false;
    $("op-source").innerHTML=`<i></i>${O.demo(feed)?"演示数据":esc(current.name)}${icon("up")}`;
    $("op-source").title=current.name;
    const option=(v,label,chosen)=>`<option value="${esc(v)}" ${v===chosen?"selected":""}>${esc(label)}</option>`;
    $("op-period").innerHTML=[...current.periods].reverse().map(p=>option(p,month(p),period)).join("");
    $("op-office").innerHTML=option("","全部代表处",office)+current.offices.map(o=>option(o,o,office)).join("");
    const pending=tasks.filter(t=>t.state==="open").length;
    const hits=feed.alerts.filter(x=>x.matches).length;
    O.routeMenus(scope(feed));
    reportTabs(page.mode,scope(feed),{tasks:pending,library:feed.size,alerts:hits});
    $("op-feedback").innerHTML="";
    document.body.dataset.view=page.mode||"feed";
    $("ask-anchor").innerHTML=`<b>${esc(office || "全部代表处")}</b><small>${esc(period)}</small>`;
    $("op-text").placeholder=page.mode==="alerts"?"查逾期超过 30 天的应收":page.mode?"查经营问题、项目或单据":"问一问，或输入项目和单据编号";
  }
  function loading() {
    section.innerHTML='<div class="op-loading">正在核对经营数据…</div>';
  }
  async function load({reset=false,refresh=false}={}) {
    O.read();disposePlot?.();disposePlot=null;
    if(reset) window.scrollTo({top:0,behavior:"instant"});
    const id=++request;
    let view=params();
    if (![...XF.allOpsTabs,...XF.opsTabs].some(([mode])=>mode===(view.mode||""))) view.mode="";
    view.mode ||= "";
    question=null;related=[];detailAI={};discovered=null;
    $("ask-help").hidden=true;
    const next={revision:view.revision,period:view.period,office:view.office};
    const reuse=!refresh && feed && (view.revision===feed.current.revision) && feed.period===view.period && feed.office===(view.office||"");
    if(!reuse || !page.mode && view.mode)loading();
    try {
      const f=reuse?feed:await O.get("feed",next);
      if (id!==request)return;
      page=view;feed=f;
      if(XF.compact){
        const title=page.mode==="forecast"?"经营预测":"问题发现";
        document.querySelector(".op-identity h1").textContent=title;
        document.title=title+" · 经营发现 · xBoss";
        $("op-report").hidden=$("op-model").hidden=page.mode==="forecast";
        document.querySelector('.nav-group[data-group="ops"] .nav-cur').textContent=title;
      }
      if(!f.period) {empty();return;}
      byId=new Map(feed.questions.map(q=>[q.id,q]));
      if(!reuse)briefing={};
      header();
      if (page.mode==="forecast") {
        section.innerHTML='<div class="op-loading">正在按月回测…</div>';
        const forecast=await O.get("forecast",scope(feed));
        if(id===request){
          XF.drawForecast(section,forecast);
          if(XF.compact && forecast.period===forecast.latest)showPocSignals(f,forecast);
        }
        return;
      }
      if (page.mode==="library") {
        libraryTopic=page.topic||"";libraryText=page.q||"";libraryFilter=page.source||"";
        drawLibrary();
      } else if (page.mode==="links") O.compare.links(section,feed,page.source);
      else if (page.mode==="alerts") O.alerts.draw(section,feed,page,visit,toast);
      else if (page.mode==="tasks") drawTasks();
      else if (page.mode==="data") drawLedger();
      else {
        const current=page.id || feed.ordered[0] || feed.questions.find(q=>q.available)?.id;
        if(page.id && !byId.has(current)) throw Error("当前问题不在经营问题库内");
        if (!current) {
          section.innerHTML=`<div class="op-empty problem">${icon("table")}<h2>现有数据还不足以生成分析</h2>
            <p>在问题库可以看到每一题缺少的字段和月份，已有金额仍可查阅。</p>
            <div>${href({mode:"data"},"查看经营台账","op-button primary")} ${href({mode:"library"},"查看缺数原因","op-button")}</div></div>`;
        } else {
          page.id=current;
          section.innerHTML=`<div class="focus-layout"><aside id="op-queue" aria-label="推荐问题"></aside>
            <article class="op-reading" id="op-reading"><div class="op-loading">正在计算当前问题…</div></article></div>`;
          drawQueue();
          if(XF.compact && f.period===f.current.latest)showPocSignals(f);
        }
      }
      if(!reuse || !briefing.state || briefing.state==="pending") brief();
      else paintBrief(briefing);
      if(!page.mode && page.id) {
        const d=await O.get("detail",{...scope(feed),id:page.id,also:page.also});
        if(id!==request)return;
        question=d.question;related=d.related;discovered=d.discovery;
        drawReading(d);
        O.read(question);
        track(question,"open");
        if (question.available) {
          setTimeout(()=>{if (request===id && question?.available)explain();},180);
        }
      }
      if (page.key && page.source && Object.hasOwn(R.names,page.source)) R.entity(feed,page.source,page.key);
      if (page.view==="analysis" && question?.available && !page.key) {
        const panel=$("op-interpret");
        panel.tabIndex=-1;
        panel.focus({preventScroll:true});
        panel.scrollIntoView({block:"center",behavior:"instant"});
      } else if (innerWidth<=920 && page.id && !page.mode && (reset || view.id && location.search.includes("id=")))
        $("op-reading")?.scrollIntoView({block:"start"});
    } catch(e) {
      if (id!==request) return;
      disposePlot?.();O.read();question=null;feed=null;
      $("op-source").textContent="核对接入";
      screenProblem(e);
    }
  }
  function brief(retry=false) {
    const id=request;
    const valid=()=>id===request && !!feed;
    const run=()=>{if(valid())O.ai("brief",{...scope(feed),retry:retry?1:0},valid,paintBrief);};
    // Give the topic the user opened the first slot. Skip background editing
    // altogether if this was only an intermediate page on the way to a record.
    if(retry || page.mode)run();
    else setTimeout(run,420);
  }
  function paintBrief(r) {
    briefing=r;
    const el=$("op-model");
    const label=r.state==="ready"?O.modelName(r.provider)+" · 推荐已生成":O.engine(r);
    el.textContent=r.state==="ready"?"已拟题":r.state==="pending"?"整理问题中":"统计模式";
    el.setAttribute("aria-label",label+"，查看分析来源");
    el.title=label+(r.generated?" · "+r.generated:"")+"，查看分析来源";
    el.dataset.status=r.state;
    if(!page.mode) {
      if (page.also && question && r.state==="ready" && document.querySelector(".pair-panel")) {
        const updated=pairPanel(question);
        if(updated && !document.querySelector(".pair-panel :focus"))document.querySelector(".pair-panel").outerHTML=updated;
      }
      if ($("queue-title")) paintSpotlight();
      if ($("generated-question")) modelTitle();
      document.querySelectorAll("[data-variant]").forEach(n=>{
        const key=n.dataset.variant;
        if(r.questions?.[key])n.textContent=r.questions[key];
      });
    }
  }
  function selectedPair() {
    if(briefing.discovery)return briefing.discovery;
    const picked=briefing.pair;
    return feed.connections.find(a=>a.key===picked?.key && a.office===picked?.office) || feed.connections[0];
  }
  function pairText(pair,key="check") {
    const pick=briefing.pair;
    return pick?.key===pair.key && pick.office===pair.office && pick[key] || pair[key];
  }
  function paintSpotlight() {
    const pair=selectedPair(), slot=$("spotlight");
    if(!slot)return;
    if(!pair){slot.hidden=true;return;}
    slot.hidden=false;
    slot.innerHTML=href({id:pair.first,office:pair.office,also:pair.next},
      `<span>${icon("link")} ${pair.adaptive?"延伸提问":"同月联看"} · ${esc(pair.office)} ${icon("up")}</span>
       <strong>${esc(pairText(pair,"question"))}</strong><small>${esc(pairText(pair))}</small>`,"spotlight-link",pair.first);
  }
  function drawQueue() {
    if (!feed.topics.includes(activeTab)) activeTab="全部";
    const ids=feed.ordered.filter(k=>activeTab==="全部" || byId.get(k).topic===activeTab);
    const list=ids.slice(0,XF.compact?6:12);
    if (ids.includes(page.id)&&!list.includes(page.id))list.push(page.id);
    const queue=$("op-queue"), newly=feed.questions.filter(q=>q.transition==="new").length;
    queue.innerHTML=`<div class="queue-wrap">
      <header><h2 id="queue-title">今日发现</h2>
      ${newly?href({mode:"library",source:"new"},"新预警 "+newly,"new-alerts"):""}
      <label class="queue-filter"><span>${esc(activeTab)}${icon("down")}</span>
        <select id="queue-filter" aria-label="筛选推荐专题">${["全部",...feed.topics].map(x=>`<option ${activeTab===x?"selected":""}>${x}</option>`).join("")}</select></label></header>
      <div class="queue-list">${list.map(k=>{
        const q=byId.get(k);
        return href({id:k},`<div class="queue-meta">${fmtTopic(q)}<small>${esc(q.why[0]||O.toneName(q.tone))}</small>${q.focus==="watch"?icon("focus"):""}</div>
          <strong>${esc(q.headline)}</strong>
          <span data-variant="${k}">${esc(briefing.questions?.[k]||q.title)}</span>`,
          "queue-entry"+(k===page.id?" chosen":""),k);
      }).join("") || '<p class="quiet compact">这个范围暂时没有可推荐的问题。</p>'}</div>
      ${href({mode:"library",topic:activeTab==="全部"?"":activeTab},`查看问题库 · ${feed.available} 题可算 ${icon("arrow")}`,"queue-more")}
      </div>${XF.compact?"":'<div class="spotlight" id="spotlight"></div>'}`;
    $("queue-filter").onchange=e=>{activeTab=e.target.value;drawQueue();};
    for(const el of queue.querySelectorAll(".queue-entry")){
      XF.noOrphan(el.querySelector("strong"));
      el.dataset.seen=el.dataset.route;el.dataset.dim=byId.get(el.dataset.route).topic;
      if(el.classList.contains("chosen"))el.setAttribute("aria-current","true");
    }
    paintSpotlight();observe(queue);
    const chosen=queue.querySelector(".chosen"),box=queue.querySelector(".queue-list");
    if(chosen){
      box.scrollTop=chosen.offsetTop>box.clientHeight-chosen.clientHeight?chosen.offsetTop:0;
      box.scrollLeft=chosen.offsetLeft;
    }
  }
  async function showPocSignals(f,forecast){
    const slot=document.createElement("section");
    slot.className="card fc-section pc-signal";slot.hidden=true;
    if(forecast)$("fc-future")?.append(slot);
    else section.prepend(slot);
    const workspace=O.demo(f)?"demo":"local";
    try{
      const s=await XF.api("crm/poc/summary",{workspace,office:f.office});
      if(!slot.isConnected||!s.rows.length)return;
      const link="sales.html?view=poc&crm_space="+workspace;
      let text="";
      if(forecast){
        const live=s.rows.filter(r=>r.outcome==="open");
        if(!live.length)return;
        text=forecast.future.map(m=>{
          const eligible=live.filter(r=>r.weighted!=null&&r.sign.slice(0,7).replace("-","")===m);
          const v=eligible.reduce((sum,r)=>sum+r.weighted,0)/1e6;
          return `<span><b>${m.slice(0,4)}-${m.slice(4)}</b>　${eligible.length?v.toLocaleString("zh-CN",{maximumFractionDigits:4})+" 万元 · "+eligible.length+" 笔":"暂无符合条件的商机"}</span>`;
        }).join("");
        text=`<div class="pc-months">${text}</div><p>按预计签约月汇总商机金额乘以人工填写的验证后成交概率。每个机会点只计一次。未终止的相关项目须全部技术通过、获客户认可且未暂停，并满足预算、资金和采购窗口要求。暂停跟进的商机不计入。单独展示，不叠加到历史预测或保存的预测中。</p>`;
      }else{
        if(!s.alerts.length)return;
        const counts=new Map();
        for(const a of s.alerts)for(const k of a.flags)counts.set(k,(counts.get(k)||0)+1);
        text="<p>"+[...counts].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,n])=>esc(k)+" "+n+" 项").join("　·　")+"</p>";
      }
      slot.innerHTML=`<div class="fc-caption"><h3>${forecast?"POC 订货情景":"POC 待核查 · "+s.alerts.length+" 项"}</h3>
        <a href="${link}">查看 POC 管理 ↗</a></div>${text}`;
      slot.hidden=false;
    }catch{slot.remove();}
  }
  function focusButton(q) {
    return `<button class="op-button focus-button" data-do="watch" data-id="${q.id}" aria-pressed="${q.focus==="watch"}" title="关注后会提高推荐顺序">
      ${icon("focus")}<span>${q.focus==="watch"?"已关注":"关注"}</span></button>`;
  }
  function modelTitle() {
    const el=$("generated-question");
    if(!el || !question)return;
    const variant=briefing.questions?.[question.id];
    el.textContent=variant || question.title;
    el.title=variant?"本机模型拟题 · "+question.title:question.title;
    el.classList.toggle("generated",!!variant);
  }
  function pairPanel(q) {
    if(!page.also || !byId.has(page.also))return "";
    const both=discovered || feed.connections.find(a=>a.office===feed.office && [q.id,page.also].every(id=>[a.first,a.next].includes(id)));
    if (!both)return "";
    return `<section class="pair-panel">
      <div class="sub-heading"><h3>${icon("link")} ${both.adaptive?"延伸提问":"同月联看"} · ${esc(both.office)}</h3>${href({id:q.id},"结束联看","text-link")}</div>
      <b>${esc(pairText(both,"question"))}</b><div class="compare-tiles">${both.facts.map(item=>href(
        {id:item.id,also:item.id===q.id?page.also:q.id},
        `<small>${icon(topics[byId.get(item.id).topic])}${esc(byId.get(item.id).topic)}</small><strong>${O.emphasize(item.headline)}${icon("arrow")}</strong>`,
        item.id===q.id?"current":"",item.id)).join("")}</div><p>${esc(pairText(both))}</p>
    </section>`;
  }
  function metrics(q) {
    return `<dl class="metric-grid" style="--count:${Math.max(q.metrics.length,1)}">${q.metrics.map(m=>`<div title="${esc(m.hint)}">
      <dt>${esc(m.label)}</dt><dd>${esc(m.value)}</dd>${m.hint?`<small>${esc(m.hint)}</small>`:""}</div>`).join("")}</dl>`;
  }
  function why(q) {
    return `<details class="op-why"><summary>${icon("info")}为什么推荐 ${icon("down")}</summary>
      <div><p><b>数据触发</b>　${esc(q.reason)}</p>
        ${q.transition?`<p><b>${changeName[q.transition]}</b>　上月同一问题的结果为“${esc(q.prior)}”。</p>`:""}
        ${q.why.length?`<p><b>个人排序</b>　${esc(q.why.join(" · "))}</p>`:""}
        ${q.note?`<p><b>${q.note.scope==="guide"?"初次讨论":"会议摘录"}</b>　${esc(q.note.title)} · ${esc(q.note.date)}</p>
          <blockquote>${esc(q.note.quote)}</blockquote><p>关注问题　${esc(q.note.question)}　<a class="text-link" href="sources.html#meetings">管理纪要 ↗</a></p>`:""}
        <p class="quiet">关注与纪要立即影响排序，浏览和追问从次日计入。减少推荐后仍可从问题库查看。</p>
        ${btn("mute",q.focus==="mute"?"恢复推荐":"减少推荐","mute")}</div></details>`;
  }
  function noteAction(q) {
    const t=q.task;
    return `<section class="op-action">
      <div class="action-copy"><strong>${icon("task")}${!t?"建议核查":t.state==="open"?"跟进中":"已完成"}</strong>
        <p>${esc(t?.note||q.action)}</p>${t?.due?`<small>跟进日　${esc(t.due)}</small>`:""}</div>
      ${btn("task",t?"编辑跟进":"加入跟进",t?"edit":"plus","soft")}</section>`;
  }
  function recommendations() {
    if (XF.compact) return "";
    return `<section class="op-panel related-panel"><div class="sub-heading"><h3>接着看</h3>
      ${href({mode:"library",topic:question.topic},"同类问题 "+icon("arrow"),"text-link")}</div>
      <div class="related-links">${related.map(r=>href({id:r.id},
        `<span>${icon(topics[r.topic])}${esc(r.title)}</span><small>${esc(r.available?r.headline:r.reason)}</small>${icon("right")}`,"related-item",r.id)).join("")}</div>
    </section>`;
  }
  function drawReading(d) {
    const q=d.question, article=$("op-reading");
    const top=`<div class="reading-bar"><div>${fmtTopic(q)}<i></i><span>${esc(feed.office || "全部代表处")}</span></div>
      <div>${focusButton(q)}${btn("copy","复制","link","share-btn")}</div></div>`;
    const original=!!page.also && byId.has(page.also);
    if(!q.available){
      article.innerHTML=`<section class="op-panel article-head">${top}<h2>${esc(q.title)}</h2>
        <div class="no-result"><span>${icon("info")}暂无可用结论</span><p>${esc(q.reason)}</p>
        <a class="op-button primary" href="sources.html">检查接入表 ${icon("up")}</a>
        ${feed.office?href({id:q.id,office:""},"切回全部代表处","op-button"):""}</div></section>${recommendations()}`;
      return;
    }
    const n=q.table.count, old=d.previous[0];
    article.innerHTML=`${original?pairPanel(q):""}<section class="op-panel article-head tone-${q.tone}">
      ${top}
      <div class="reading-context">${month(feed.period)} · ${O.demo(feed)?"演示数据":esc(feed.current.name)}</div>
      <div class="reading-lead">
        <div><div id="generated-question"></div>
          <h2>${O.headline(q.headline)}</h2><p class="finding">${esc(q.summary)}</p></div>
        ${XF.compact?"":O.art(q.topic)}
      </div>
      ${q.transition && old?href({period:old.period,id:q.id},`<strong>${changeName[q.transition]}</strong><span>上月　${esc(q.prior)}</span>${icon("right")}`,"month-compare",q.id):""}
      <div class="reason-line">
        <span class="trigger">${esc(q.reason)}</span>${why(q)}</div>
      ${metrics(q)}
      <button class="insight-jump" id="op-quick" type="button" data-do="view-analysis" hidden></button>
      <div class="op-chart-block"><div class="sub-heading"><h3>${esc(q.chart.title)}</h3><span>单位 · ${esc(q.chart.unit)}</span></div>
        <div id="main-chart"></div>
        <div class="chart-caption"><button type="button" class="text-link" data-do="evidence">${icon("table")} 核对 ${q.evidence_count.toLocaleString()} 行依据</button>
          ${old&&!q.transition?href({period:old.period,id:q.id},`${icon("clock")} 上月　${esc(old.headline)} ${icon("right")}`,"older",q.id):""}</div>
      </div>
      ${O.compare.strip(d.changes)}
      ${noteAction(q)}</section>
      <section class="op-panel analysis-box" id="op-interpret"></section>
      <section class="op-panel evidence-panel">
        <div class="sub-heading"><h3>${esc(q.table.title)} <small>${n} 条</small></h3>
          ${btn("grid",n>6?"查看全部":"展开明细","up")}</div>
        ${n?R.resultTable({...q.table,rows:q.table.rows.slice(0,6)},feed):'<div class="op-empty">当前范围内没有符合筛查条件的记录。</div>'}
        <div class="formula"><h4>统计口径</h4><p>${esc(q.formula)}</p>
        <span>来源　${esc(feed.current.name)} · ${esc(feed.period)} · ${esc(feed.office||"全部代表处")}</span></div>
        <div class="evidence-chips">${Object.entries(q.sources).map(([key,n])=>`<button data-do="evidence" data-source="${key}" class="op-button">${icon("table")}${R.names[key]} · ${n} 行 ${icon("up")}</button>`).join("")}</div>
      </section>${recommendations()}`;
    modelTitle();
    R.jump(article.querySelector(".evidence-panel"),feed);
    disposePlot=O.chart($("main-chart"),q.chart,(p,test)=>{
      const label=p.label;
      let hint, open, recordsDrill=false;
      if(feed.current.offices.includes(label) && label!==feed.office) {
        hint="按此代表处重算";open=()=>visit({id:q.id,office:label});
      } else if (feed.current.periods.includes(label) && feed.period!==label) {
        hint="切到这个月份";open=()=>visit({id:q.id,period:label});
      } else if(q.table.columns.includes("固定码") && q.table.rows.some(r=>r[q.table.columns.indexOf("固定码")]===label)){
        hint="查项目履历";open=()=>R.entity(feed,"projects",label);
      } else if(q.table.columns.includes("单据号") && q.table.rows.some(r=>r[q.table.columns.indexOf("单据号")]===label)){
        hint="查单据履历";open=()=>R.entity(feed,"receivables",label);
      } else {
        const has=q.table.rows.some(r=>r.includes(label));
        recordsDrill=true;
        hint=has?"查对应明细":"查看计算依据";open=()=>R.evidence(feed,q,has?"result":Object.keys(q.sources)[0],has?label:"");
      }
      if(test) return hint;
      if(!recordsDrill)track(q,"drill");
      open();
    });
  }
  function explain(retry=false) {
    const token=request, k=question.id;
    O.ai("explain",{...scope(feed),id:k,retry:retry?1:0},()=>token===request,answer=>{
      detailAI=answer;
      const source=$("op-interpret");
      if(!source)return;
      const paths=answer.paths || [];
      const quick=$("op-quick");
      if(quick) {
        const ready=paths.length>0;
        quick.hidden=!ready && answer.state!=="pending";
        quick.innerHTML=`<b>${ready?"待验证":"本机解读"}</b><span>${esc(ready?paths[0].hypothesis:"正在对照关联信号…")}</span>${icon("down")}`;
        quick.title=O.engine(answer)+"，查看核查思路";
      }
      const intro=answer.waiting?"本机模型正处理其他请求，稍后自动继续。可先查看图表和明细。":
        answer.state==="busy"?"本机模型暂时忙碌。可先核对原始数据，稍后再试。":
        answer.state==="pending"?"正在对照本期数据…":
        answer.state==="offline"?"本机模型未连接。金额、图表和统计口径仍可核对。":
        answer.message || "本次没有取得符合口径的模型建议，保留上方的统计结论。";
      source.innerHTML=`<div class="sub-heading"><h3>${paths.length?"待验证的解释":"核查建议"}</h3>
        <span class="provider">${esc(O.engine(answer))}</span></div>
        ${paths.length?`<div class="analysis-list">${paths.map((x,j)=>`<div class="analysis-path">
          <span class="analysis-number">0${j+1}</span><div><h4>${esc(x.hypothesis)}</h4>
          <p>${esc(x.verify)}</p>
          <div class="analysis-actions">
          <button type="button" class="text-link work-on" data-do="investigate" data-direction="${j}">${icon("task")}${question.task?"补充到跟进":"按此方向跟进"}</button>
          ${x.related && byId.has(x.related)?href({id:x.related},`<small>关联事实</small> ${esc(byId.get(x.related).headline)} ${icon("right")}`,"text-link",x.related):""}
          </div></div></div>`).join("")}</div>
          <small class="analysis-caveat">以上为核查假设，未计入业绩或确认原因。${esc(answer.generated)} 在本机生成。</small>`:
          `<div class="fallback"><span>${esc(intro)}</span>${answer.state==="pending"?'<i class="loader"></i>':btn("retry","重试","refresh")}</div>`}`;
    });
  }
  function drawLibrary() {
    if(!feed.topics.includes(libraryTopic))libraryTopic="";
    if(!["watch","mute","note","missing","available","risk","new","ongoing","clear"].includes(libraryFilter))libraryFilter="";
    const choices=[["","全部状态"],["available","可计算"],["risk","有风险"],["new","本月新预警"],["ongoing","同题连续预警"],["clear","本月未再触发"],["note","会议关注"],["watch","我关注的"],["mute","减少推荐"],["missing","尚缺数据"]];
    section.innerHTML=`<section class="library-view"><div class="library-bar">
        <div class="topic-picks"><button data-subject="" aria-pressed="${!libraryTopic}">全部</button>
        ${feed.topics.map(t=>`<button data-subject="${t}" aria-pressed="${libraryTopic===t}">${icon(topics[t])}${t}</button>`).join("")}</div>
        <div class="library-inputs">
          <label class="text-filter">${icon("search")}<input type="search" id="library-search" placeholder="搜索问题、指标" aria-label="搜索问题和关键词" maxlength="80" value="${esc(libraryText)}"></label>
          <select id="library-filter" aria-label="问题状态">${choices.map(([v,label])=>`<option value="${v}" ${v===libraryFilter?"selected":""}>${label}</option>`).join("")}</select>
        </div>
      </div><div id="library-results"></div></section>`;
    $("library-search").oninput=e=>{libraryText=e.target.value;libraryRows();};
    $("library-filter").onchange=e=>{libraryFilter=e.target.value;libraryRows();};
    section.querySelectorAll("[data-subject]").forEach(el=>el.onclick=()=>{
      libraryTopic=el.dataset.subject;
      section.querySelectorAll("[data-subject]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.subject===libraryTopic)));
      libraryRows();
    });
    libraryRows();
  }
  function libraryRows() {
    const match=libraryText.trim().toLowerCase(), filter=libraryFilter;
    const rows=feed.questions.filter(q=>{
      if(libraryTopic && q.topic!==libraryTopic)return false;
      if(Object.hasOwn(changeName,filter) && filter!==q.transition)return false;
      if(filter==="note" && !q.note || filter==="risk" && q.tone!=="risk" ||
         filter==="available" && !q.available || filter==="missing" && q.available ||
         (filter==="watch"||filter==="mute") && q.focus!==filter) return false;
      return !match || [q.topic,q.purpose,q.title,q.id,q.headline,q.note?.question,...q.keywords].join(" ").toLowerCase().includes(match);
    });
    $("library-results").innerHTML=`${Object.hasOwn(changeName,filter)?'<div class="change-explainer">与上一个自然月对照，只统计两期都有结论的问题。预警按题目和当前筛选范围判断，具体涉及的代表处、项目或单据可能变化。</div>':""}<div class="sub-heading library-summary">
      <h2>${rows.length} 道经营问题</h2><span>${feed.available} / ${feed.size} 题有数据　·　${esc(feed.office||"全部代表处")}　${month(feed.period)}</span>
      <button type="button" class="op-button" id="op-review" data-do="review" aria-haspopup="dialog">${icon("task")}评审意见</button>
      </div><div class="library-grid">${rows.map(q=>`<article class="question-box ${q.available?"":"unavailable"}">
        <div class="lib-head">${fmtTopic(q)}
        ${q.note?`<span title="${esc(q.note.question)}">${icon("note")} ${q.note.scope==="guide"?"初次讨论":"会议关注"}</span>`:""}
        <button data-do="watch" data-id="${q.id}" aria-pressed="${q.focus==="watch"}" class="op-icon" aria-label="${q.focus==="watch"?"取消关注":"关注"}${esc(q.title)}">${icon("focus")}</button></div>
        ${href({id:q.id},`<h3>${esc(q.title)}</h3><p>${esc(q.purpose)}</p>
        <div class="lib-result tone-${q.tone}"><b>${esc(q.available?q.headline:q.reason)}</b>${icon("right")}</div>
        ${Object.hasOwn(changeName,filter)?`<div class="prior">上月　${esc(q.prior)}</div>`:""}`,"lib-link",q.id)}
        <div class="lib-foot"><span>${q.tables.map(t=>R.names[t]).join("、")}</span>
          ${q.focus==="mute"?`<button class="text-link" data-do="mute" data-id="${q.id}">恢复推荐</button>`:
            !q.available?'<a href="sources.html">补充数据 ↗</a>':""}</div></article>`).join("")}</div>
      ${!rows.length?`<div class="op-empty">没有符合当前条件的问题。 ${href({mode:"library"},"清空筛选","text-link")}</div>`:""}`;
    history.replaceState(null,"",route({mode:"library",q:libraryText.trim(),topic:libraryTopic,source:libraryFilter}));
  }
  function contextFields() {
    if(!feed)return {};
    const amount=page.mode==="data" && page.source==="ledger" && page.metric;
    return {...scope(feed),id:question?.id,mode:page.mode,source:page.source,key:page.key,
      ...(page.mode==="alerts"?{rule:page.rule,op:page.op,value:page.value}:{}),
      ...(amount?{metric:page.metric,basis:page.basis,window:page.window}:{})};
  }
  async function renderAmounts(host) {
    const rid=request;
    try {
      const r=await O.get("amount",{...scope(feed),metric:page.metric,window:page.window,basis:page.basis});
      if(rid!==request||!host.isConnected)return;
      const date=(r.periods.length>1?r.periods[0]+" – ":"")+r.periods.at(-1);
      host.innerHTML=`<small>${date} · ${esc(feed.office||"全部代表处")} · ${esc(r.label)}</small>
        ${r.ratio?`<h3>${O.emphasize(r.ratio)}</h3>`:""}
        <div>${r.amounts.map(m=>`<div>
          <span>${esc(m.label)}</span><strong>${esc(m.actual)}</strong>
          ${m.average?`<small>${esc(m.average)}</small>`:""}
          ${m.goal?`<div class="goal-line">${O.emphasize(m.goal)}</div>`:""}
          ${m.comparison.map(c=>`<small>${esc(c.label)}　${c.value?esc(c.value)+" · 本期":""}${esc(c.change)}</small>`).join("")}
          ${byId.get(m.id)?.available?href({id:m.id},"查看相关分析 "+icon("right"),"text-link",m.id):""}
          </div>`).join("")}</div>
        <small>所选范围共 ${r.offices} 家代表处、${r.count} 行经营记录，下方可核对原始金额。可继续提问“上月呢”。</small>`;
    }catch(e){host.innerHTML=R.alertText(e);}
  }
  function drawLedger() {
    const {current,indicators}=feed;
    const requested=page.metric?'<section class="ledger-answer" aria-live="polite">正在汇总所选范围…</section>':"";
    section.innerHTML=`<section class="op-panel ledger-panel">
      <div class="sub-heading"><h2>经营台账</h2><a class="text-link" href="sources.html">接入与版本 ${icon("up")}</a></div>
      <p class="quiet">月度经营记录当月发生额。项目和应收是期末快照，分别展示。点击代表处、固定码或单据号查看历月记录。</p>
      ${requested}
      ${!requested && indicators.length?`<div class="ledger-results">${indicators.map(m=>`<div>
        <span>${esc(m.label)}</span><strong>${esc(m.actual)}</strong><small>${m.target?(m.label==="费用"?"预算 ":"目标 ")+esc(m.target):m.label==="费用"?"未填预算":"未填目标"}${m.achievement?" · "+esc(m.achievement):""}</small>
        ${m.id?href({id:m.id},"分析"+esc(m.label)+" "+icon("right"),"text-link",m.id):""}</div>`).join("")}</div>`:""}
      <div class="ledger-body"></div>
      <p class="table-note">当前版本　${esc(current.name)}　·　对应接入时的原表行号，金额已换算为人民币元，缺值为 — 。</p>
    </section>`;
    if(requested){
      const host=section.querySelector(".ledger-answer");
      host.hidden=!!page.source && page.source!=="ledger";
      renderAmounts(host);
    }
    R.table(section.querySelector(".ledger-body"),feed,{source:page.source,window:page.window,metric:page.metric,inline:true,onSource:source=>{
      page.source=source;
      if(requested) {
        const answer=section.querySelector(".ledger-answer");
        answer.hidden=source!=="ledger";
      }
      history.replaceState(null,"",route(contextFields()));
    }});
  }
  function drawTasks() {
    const tasks=feed.tasks.filter(t=>t.period===feed.period && (!feed.office || t.office===feed.office));
    const pending=tasks.filter(t=>t.state==="open");
    const earlier=feed.tasks.filter(t=>t.state==="open" && t.period<feed.period && (!feed.office||t.office===feed.office));
    const other=feed.tasks.filter(t=>!tasks.includes(t) && !earlier.includes(t));
    const sorted=ts=>[...ts].sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999"));
    const block=(title,rows)=>rows.length?`<section class="task-section"><div class="sub-heading"><h3>${title} <small>${rows.length}</small></h3></div>
      ${rows.map(t=>{
        const i=feed.tasks.indexOf(t), done=t.state==="done", overdue=t.due && t.due<feed.today && !done;
        return `<div class="task-entry ${done?"done":""}">
          <button class="task-check" data-do="complete" data-row="${i}" aria-label="${done?"重新跟进":"标为完成"}" aria-pressed="${done}">${done?icon("check"):""}</button>
          <div><div class="task-meta"><span>${esc(t.topic)}</span><span>${month(t.period)}</span><span>${esc(t.office||"全部代表处")}</span>
          ${t.due?`<span class="${overdue?"overdue":""}">${icon("calendar")} ${esc(t.due)}${overdue?" 已过期":""}</span>`:""}</div>
          <h3>${esc(t.note)}</h3>
          <div class="task-links">${href({period:t.period,office:t.office,id:t.id},esc(t.title)+" "+icon("up"),"text-link",t.id)}
          ${earlier.includes(t)?`<button class="text-link recheck-task" data-do="recheck-task" data-row="${i}">${icon("refresh")}对照 ${month(feed.period)}</button>`:""}</div>
          </div><button class="op-icon" data-do="task" data-row="${i}" aria-label="编辑跟进">${icon("edit")}</button></div>`;
      }).join("")}</section>`:"";
    section.innerHTML=`<section class="op-panel task-panel"><div class="sub-heading"><h2>跟进清单</h2><span>按本机用户和数据版本保存</span></div>
      <p class="quiet">记录需核实的事项和跟进日期，始终能回到当时的问题与范围。不会向他人发送通知。</p>
      ${!tasks.length&&!earlier.length?`<div class="op-empty">${icon("task")}当前范围还没有跟进事项。${href({},"从经营发现添加","text-link")}</div>`:""}
      ${block("待跟进",sorted(pending))}${block("往期待复查",sorted(earlier))}${block("已完成",tasks.filter(t=>t.state==="done"))}
      ${other.length?`<details class="other-tasks"><summary>其他月份或范围 · ${other.length} 条 ${icon("down")}</summary>${block("其他记录",sorted(other))}</details>`:""}</section>`;
  }
  async function recheckTask(t) {
    const body=R.open("复查往期跟进",t.office||"全部代表处","info-dialog");
    const params={...scope(feed),office:t.office,id:t.id};
    body.innerHTML=`<p role="status">正在核对两期数据…</p>`;
    try {
      const rows=await Promise.all([t.period, feed.period].map(period=>O.get("detail",{...params,period})));
      if(!body.isConnected)return;
      const [old,now]=rows.map(r=>r.question);
      const verdict=!old.available||!now.available ? "数据不足，暂时不能比较两期"
        : now.tone==="risk" ? old.tone==="risk" ? "本期仍有预警" : "本期出现预警"
        : old.tone==="risk" ? "本期未再触发预警" : "请核对两期结果";
      body.innerHTML=`<section class="recheck-copy">
        <h3>${esc(t.title)}</h3><p>${esc(t.note)}</p>
        ${rows.map(({question:q,period},i)=>`<a href="${esc(O.link({...params,period}))}">
          <span>${i?"对照月":"跟进月"} · ${month(period)} ${icon("up")}</span>
          <strong>${esc(q.available?q.headline:q.reason||"当前范围数据不足")}</strong></a>`).join("")}
        <div class="recheck-verdict"><strong>${verdict}</strong>
          <p>同一范围的汇总结论可能来自不同的明细。请核实原事项，系统不会自动结项。</p></div>
      </section>`;
    } catch(e) {body.textContent=e.message;}
  }
  async function saveTask(t) {
    await O.post("task",{...scope(feed),...t});
    if(!page.mode && page.id) history.replaceState(null,"",route({id:page.id,also:page.also}));
    R.close();await load({refresh:true});
    toast(t.state==="remove"?"已移除跟进":t.state==="done"?"已标为完成":"已保存到跟进清单");
  }
  function editTask(t,idea) {
    const old=t || question.task;
    const record=old?{...old}:{id:question.id,period:feed.period,office:feed.office,note:question.action,due:"",state:"open"};
    if(idea) {
      const draft=`待核查　${idea.hypothesis}\n${idea.verify}`;
      if(old?.note.includes(draft)) toast("这条核查建议已写入跟进");
      else record.note=old ? old.note+"\n"+draft : draft;
      if(record.note.length>350){toast("当前跟进已接近 350 字，请先精简原有内容");return;}
      record.state="open";
    }
    const form=R.open(idea && old?.state==="done"?"重新跟进":old?"编辑跟进":"加入跟进",month(record.period)+" · "+(record.office||"全部代表处"),"task-dialog");
    form.innerHTML=`<form><h3>${esc(record.title||question?.title)}</h3>
      <label>核查事项<textarea required maxlength="350" rows="4" name="note">${esc(record.note)}</textarea></label>
      <label>跟进日（可选）<input type="date" name="due" value="${esc(record.due)}"></label>
      <div role="status" class="form-error"></div>
      <footer>${old?btn("remove","移除","trash","danger"):""}<span></span>
      ${old?btn("toggle",record.state==="done"?"重新跟进":"标为完成","check"):""}
      <button class="op-button primary" type="submit">保存</button></footer></form>`;
    const fields=form.querySelector("form");
    const save=async state=>{
      const data=Object.fromEntries(new FormData(fields));
      if (!data.note.trim() && state!=="remove"){form.querySelector(".form-error").textContent="请填写核查事项";return;}
      fields.querySelectorAll("button").forEach(b=>b.disabled=true);
      try {await saveTask({...record,...data,state});}
      catch(e){form.querySelector(".form-error").textContent=e.message;fields.querySelectorAll("button").forEach(b=>b.disabled=false);}
    };
    fields.onsubmit=e=>{e.preventDefault();save(record.state);};
    fields.onclick=e=>{
      const button=e.target.closest("button");
      if(!button)return;
      if (button.dataset.do==="remove") {
        button.dataset.do="confirm";button.textContent="确认移除";return;
      }
      if(button.dataset.do==="confirm")save("remove");
      if(button.dataset.do==="toggle")save(record.state==="done"?"open":"done");
    };
    fields.elements.note.focus();
  }
  function modelStatus() {
    const page=R.open("本机分析状态","模型与数据分工","info-dialog");
    page.innerHTML=`<div class="model-about">
      <h3>${icon("info")} ${esc(O.engine(briefing))}</h3>
      <p id="local-status">正在确认模型连接…</p>
      <dl><dt>直接计算</dt><dd>金额、比率、名单和图表来自所选版本的经营表，按会计月与代表处计算。</dd>
      <dt>本机模型</dt><dd>参考已算出的事实、勾选的会议问题、关注和近期阅读方向拟题。可从同月、同代表处的异常中再选两个一起查。解读提供核查假设，无法确认原因。模型离线时仍显示统计结果。</dd>
      <dt>本次生成</dt><dd>${briefing.generated?esc(briefing.generated)+" · "+Object.keys(briefing.questions||{}).length+" 条改写通过检查":"尚无通过检查的拟题"}。同一天、同一版本和关注范围会复用本机缓存。</dd></dl>
      <div>${btn("retry-brief","重新检查","refresh","primary")} <a class="op-button" href="sources.html#meetings">会议关注</a></div></div>`;
    page.querySelector("button").onclick=()=>{R.close();brief(true);if(question?.available)explain(true);};
    O.get("model").then(r=>{
      page.querySelector("#local-status").textContent=r.id?(r.id+(r.online?" · 服务已连接":" · 服务未连接")):"当前已关闭本机模型";
    }).catch(e=>page.querySelector("#local-status").textContent=e.message);
  }
  function exportOptions() {
    if(!feed?.period)return;
    const body=R.open("导出经营简报",month(feed.period)+" · "+(feed.office||"全部代表处"),"info-dialog");
    const pending=briefing.state==="pending" || detailAI.state==="pending";
    body.innerHTML=`<div class="report-options">
      <div class="quiet">${O.demo(feed)?"演示数据 · 使用虚构记录":esc(feed.current.name)}
        ${pending?"<br>本机模型仍在分析，现在导出只包含已生成的内容。":""}</div>
      <button type="button" data-format="html">
        ${icon("note")}<span><strong>可打印简报 · HTML</strong>
        <small>适合开会时阅读，可在浏览器中打印为 PDF。省略个人跟进、纪要摘录和明细名单。</small></span>${icon("download")}</button>
      <button type="button" data-format="md">
        ${icon("edit")}<span><strong>个人工作底稿 · Markdown</strong>
        <small>保留可回查的本机链接。含当前范围的个人跟进备注，请妥善保管。</small></span>${icon("download")}</button>
      <p role="status" class="form-error"></p></div>`;
    body.onclick=e=>{
      const button=e.target.closest("[data-format]");
      if(!button)return;
      try {
        if(button.dataset.format==="html"){
          saveFile("经营简报",O.report({feed,briefing,question,detailAI}),"html","text/html");
        }else downloadNotes();
        R.close();
      }catch(err){body.querySelector(".form-error").textContent="导出失败，"+err.message;}
    };
  }
  function saveFile(title,content,ext,type) {
    const url=URL.createObjectURL(new Blob([content],{type:type+";charset=utf-8"}));
    const a=document.createElement("a");
    a.download=`xBoss-${title}-${feed.period}-${feed.today}.${ext}`;
    a.href=url;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function downloadNotes() {
    const {current,period,today,office}=feed, area=office||"全部代表处";
    const wrap=s=>String(s||"").replace(/[\r\n]/g," ").replace(/([\\\x60*_[\]<>#|~!])/g,"\\$1");
    const lines=[`# 经营简报 · ${month(period)} · ${wrap(area)}`,"",`出具日期　${today}　　数据来源　${wrap(current.name)}　　版本　${wrap(current.revision)}`,
      "",O.demo(feed)?"此报告使用虚构的演示数据。":"仅反映当前接入的经营数据。", ""];
    if(feed.indicators.length){
      lines.push("## 当月经营","","| 指标 | 当期金额 | 当月目标或预算 | 执行比例 | 环比 |","|---|---:|---:|---:|---:|");
      feed.indicators.forEach(m=>lines.push("| "+[m.label,m.actual,m.target||"—",m.achievement||"—",m.change||"—"].map(wrap).join(" | ")+" |"));
      lines.push("");
    }
    const ids=feed.ordered.slice(0,6);
    lines.push("## 今日关注","",`本期可分析 ${feed.available} 题，共 ${feed.size} 题。`,"");
    for(const id of ids) {
      const q=byId.get(id);
      lines.push("### "+wrap(q.topic)+" · "+wrap(q.title),"",wrap(q.headline),"","核对依据　"+wrap(q.reason)+"　·　"+q.tables.map(k=>R.names[k]).join("、"),
        "","[查看图表与明细]("+location.origin+"/"+route({id})+")","");
    }
    const connections=briefing.discovery?[briefing.discovery,...feed.connections]:feed.connections;
    if(connections.length) {
      lines.push("## 同月联看","");
      for(const pair of connections) {
        lines.push("### "+wrap(pair.office)+" · "+wrap(pairText(pair,"question")),"",...pair.facts.map(v=>"- "+wrap(v.headline)),"",
          "核查建议　"+wrap(pairText(pair))+"　"+(pair.adaptive?"（本机模型选题，系统核对）":pairText(pair)!==pair.check?"（"+wrap(briefing.provider)+" 生成）":"（本地规则）"),"");
      }
    }
    if(question?.available) {
      lines.push("## 当前分析","",wrap(question.title),"",wrap(question.summary),"","统计口径　"+wrap(question.formula),"","建议核查　"+wrap(question.action),"");
      if(detailAI.paths?.length) {
        lines.push("### 待验证的假设 · "+wrap(detailAI.provider),"");
        detailAI.paths.forEach(x=>lines.push("- "+wrap(x.hypothesis)+" "+wrap(x.verify),""));
      }
    }
    const tasks=feed.tasks.filter(t=>t.period===period && (!office||office===t.office));
    if(tasks.length) {
      lines.push("## 个人跟进","");
      tasks.forEach(t=>lines.push(`- [${t.state==="done"?"x":" "}] ${wrap(t.office||"全部代表处")}　${wrap(t.note)}　${wrap(t.due)}`));
    }
    lines.push("","金额以原始记录为准。月末应收与项目快照不与当月发生额加总，模型假设不能当成已查明的原因。");
    saveFile("个人工作底稿",lines.join("\n"),"md","text/markdown");
  }
  async function handle(b) {
    const action=b.dataset.do,k=b.dataset.id||question?.id, q=byId.get(k);
    const t=b.dataset.row==null?null:feed.tasks[+b.dataset.row];
    if(action==="review"){
      O.review.open(async(count,reset)=>{
        const hold=window.scrollY;
        await load({refresh:true});
        if (page.mode==="library" && !$("op-dialog").open) {
          window.scrollTo({top:hold,behavior:"instant"});
          $("op-review")?.focus({preventScroll:true});
        }
        toast(reset?`已将 ${count} 项恢复为常规推荐`:`已更新 ${count} 项个人推荐偏好`);
      });
      return;
    }
    if(action==="copy"){
      try {await navigator.clipboard.writeText(new URL(route({id:k}),location.href).href);toast("已复制当前分析链接");}
      catch {const el=R.open("复制链接","当前版本、月份和代表处","info-dialog");
        el.innerHTML='<textarea aria-label="分析链接" readonly></textarea>';const area=el.querySelector("textarea");
        area.value=new URL(route({id:k}),location.href).href;area.focus();area.select();}
      return;
    }
    if(action==="watch" || action==="mute"){
      const state=action===q.focus?"":action;
      await O.post("focus",{id:k,state});
      const hold=window.scrollY;
      if(!page.mode) history.replaceState(null,"",route({id:k,also:page.also}));
      await load({refresh:true});window.scrollTo({top:hold,behavior:"instant"});
      toast(state==="watch"?"已关注，下次优先推荐":state==="mute"?"已减少推荐，仍可从问题库查看":q.focus==="mute"?"已恢复推荐":"已取消关注");
      return;
    }
    if(action==="task") editTask(t);
    if(action==="recheck-task" && t) await recheckTask(t);
    if(action==="investigate") editTask(null,detailAI.paths?.[Number(b.dataset.direction)]);
    if(action==="complete") await saveTask({...t,state:t.state==="open"?"done":"open"});
    if(action==="changes") O.compare.open(feed,question,b.dataset.state);
    if(action==="grid")R.evidence(feed,question,"result");
    if(action==="evidence")R.evidence(feed,question,b.dataset.source||Object.keys(question.sources)[0]);
    if(action==="retry")explain(true);
    if(action==="view-analysis"){
      const panel=$("op-interpret");
      panel.tabIndex=-1;
      panel.focus({preventScroll:true});
      panel.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth"});
    }
  }
  function changeScope() {
    if(!feed)return;
    if(page.mode==="forecast"){
      const url=new URL(location.href);
      url.searchParams.set("period",$("op-period").value);
      if($("op-office").value)url.searchParams.set("office",$("op-office").value);
      else url.searchParams.delete("office");
      url.searchParams.delete("fc_target");
      visit(url.href);return;
    }
    visit({...contextFields(),mode:page.mode,period:$("op-period").value,office:$("op-office").value,id:page.mode?"":page.id,
      topic:page.mode==="library"?libraryTopic:"",source:["data","library","links"].includes(page.mode)?page.source:"",
q:page.mode==="library"?libraryText:""});
  }
  async function ask(e) {
    e.preventDefault();
    const field=$("op-text"), help=$("ask-help"), b=e.target.querySelector("button"), text=field.value.trim();
    if(!text||b.disabled||!feed)return;
    const rid=request;
    b.disabled=true;help.hidden=false;help.textContent="正在匹配经营问题…";
    try {
      const r=await O.ask(text,contextFields());
      if(rid!==request)return;
      if(r.type==="insight") {
        field.value="";help.hidden=true;
        await visit(r,false,!!r.preference_message);
        if(r.preference_message) toast(r.preference_message);

      } else if(r.type==="clarify") {
        help.innerHTML=`${esc(r.message)} ${href({mode:"library"},"打开问题库","text-link")}`;
      } else {
        help.hidden=true;field.value="";
        if(r.type==="preference"){toast(r.message);await load({refresh:true});}
      }
    } catch(err) {if(rid===request){help.hidden=false;help.textContent=err.message;}}
    finally {b.disabled=false;}
  }
  function bind() {
    document.querySelectorAll("[data-ic]").forEach(i=>i.outerHTML=icon(i.dataset.ic));
    document.querySelector(".op-page").addEventListener("click",e=>{
      const b=e.target.closest("[data-do]");
      if(b && feed){
        b.disabled=true;handle(b).catch(err=>toast(err.message)).finally(()=>b.disabled=false);return;
      }
      const anchor=e.target.closest("a[data-route]");
      if (!anchor||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0)return;
      e.preventDefault();
      if(anchor.dataset.route)track(fromFeed(anchor.dataset.route),"click");
      if(anchor.dataset.also)track(fromFeed(anchor.dataset.also),"click");
      visit(anchor.href);
    });
    $("op-period").onchange=changeScope;$("op-office").onchange=changeScope;
    $("op-report").onclick=exportOptions;$("op-model").onclick=modelStatus;
    $("op-ask").onsubmit=ask;
    $("op-text").addEventListener("input",()=>$("ask-help").hidden=true);
    $("op-text").addEventListener("keydown",e=>{if(e.key==="Escape"){$("ask-help").hidden=true;e.target.blur();}});
    window.addEventListener("popstate",()=>{if($("op-dialog").open)R.close();load({reset:true});});
    document.addEventListener("xf:preference-changed",()=>{if(!$("op-dialog").open)load({refresh:true});});
    window.addEventListener("pageshow",e=>{if(e.persisted) load({refresh:true});});
    document.addEventListener("visibilitychange",()=>{
      if(document.hidden)return;
      if(question)O.read(question);
      if(!feed)return;
      O.get("current").then(data=>{
        if(!feed)return;
        if(data.revision!==feed.current.revision) {
          $("op-feedback").innerHTML='当前数据版本已切换，页面仍保留原来的结论。 <a href="insights.html">查看最新版本</a>';
        }else if(!document.querySelector("dialog[open]") && feed.today!==new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Shanghai"}))load({refresh:true});
      }).catch(()=>{});
    });
    R.init(()=>{
      if (page.key && !new URLSearchParams(location.search).get("key"))return;
      if (page.key && feed) {
        page.key="";
        history.replaceState(null,"",route({mode:page.mode,id:page.id,source:page.mode==="data"?page.source:""}));
      }
    });
  }
  XF.renderNav("insights.html",{meta:O.get("current")});
  XF.agent.register("insights.html",{getState:contextFields});
  bind();
  load().finally(()=>document.dispatchEvent(new Event("xf:ready")));
})();
