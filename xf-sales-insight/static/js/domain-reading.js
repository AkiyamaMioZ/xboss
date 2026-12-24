/* 专题问题共用阅读版式，人员、伙伴只使用自己的版本和基准日。 */
(() => {
  "use strict";
  const O=XF.ops, {esc,icon}=O, $=id=>document.getElementById(id);
  const titles={
    hr_plan:"战略到人",hr_efficiency:"岗位人效",hr_review:"人才盘点",hr_appointments:"组织关系",hr_headcount:"人才结构",
    partner_watch:"动态与名单",partner_relation:"高层关系",partner_actions:"关键动作",partner_people:"关键人物",
    partner_resources:"资源投入",partner_sales:"合同归属",partner_opps:"在途商机",partner_owners:"负责人覆盖"
  };
  const entryKeys=[["hr","人效分析","人效"],["partner","伙伴问题","伙伴"]];
  const tabs=(current,financial)=>'<a href="overview.html"><span class="wide-name">销售结果</span><span class="narrow-name">销售结果</span></a>'+entryKeys.map(([key,full,short])=>`<a class="domain-tab" href="${esc(O.carryScope(O.link({mode:key}),financial))}" ${current===key?'aria-current="page"':""}>
      <span class="wide-name">${full}</span><span class="narrow-name">${short}</span></a>`).join("");
  O.domainTabs=tabs;
  const tone=q=>!q.available?"neutral":q.severity==="good"?"gain":q.severity;
  const stamp=v=>v.source==="demo"?"演示数据":v.source==="empty"?"暂无数据":"本地导入";
  const layout={hr:"人力",partner:"伙伴"};
  O.readDomain=async function(page,navModes){
    const domain=page.mode, label=layout[domain],root=$("op-section"),view=$("op-nav"),alert=$("op-feedback");
    let data,selected,dispose,renderId=0;
    const financial=O.returnScope(), restore=url=>esc(O.carryScope(url,financial,context()));
    const context=()=>({mode:domain,id:selected?.id,revision:data?.revision,financial});
    XF.renderNav("insights.html?mode="+domain,{meta:Promise.resolve({})});
    XF.agent.register("insights.html",{getState:context});
    document.body.dataset.view="domain";
    O.routeMenus(financial);
    document.querySelectorAll("[data-ic]").forEach(i=>i.outerHTML=icon(i.dataset.ic));
    const title=domain==="hr"?"人效分析":"伙伴问题";
    document.title=title+" · xBoss";
    document.querySelector(".op-identity h1").textContent=title;
    $("op-source").href="sources.html#"+domain;
    $("op-source").textContent="查看资料";
    view.hidden=$("op-ask").hidden=false;
    $("op-model").hidden=true;
    const mainTabs=navModes.map(([mode,name])=>`<a href="${esc(O.link({...financial,mode}))}"><span class="wide-name">${name}</span><span class="narrow-name">${({"":"今日",links:"关联",library:"问题库",alerts:"提醒",tasks:"跟进",data:"台账"})[mode]}</span></a>`);
    mainTabs.splice(3,0,tabs(domain,financial));
    $("op-tabs").innerHTML=mainTabs.join("");
    const task=$("op-text");
    task.placeholder=domain==="hr"?"查岗位人均产出与达成率":"查伙伴关系、签约或名单命中";
    $("op-ask").onsubmit=async e=>{
      e.preventDefault();
      const txt=task.value.trim(), b=e.target.querySelector("button"), help=$("ask-help");
      if(!txt||b.disabled)return;
      b.disabled=true;help.textContent="正在核对问题…";help.hidden=false;
      try {
        const r=await O.ask(txt,context());
        if(r.type==="insight")location.assign(O.link(r));
        else if(r.type==="clarify"||r.type==="preference")help.textContent=r.message;
        else help.hidden=true;
      }catch(err){help.textContent=err.message;}
      finally{b.disabled=false;}
    };
    task.oninput=()=>{$("ask-help").hidden=true;};
    task.onkeydown=e=>{if(e.key==="Escape"){$("ask-help").hidden=true;task.blur();}};
    const toast=message=>{
      const el=$("op-toast");el.textContent=message;el.hidden=false;
      setTimeout(()=>{el.hidden=true;},3000);
    };
    const observe=O.onVisible();
    function explain(retry=false) {
      const panel=$("op-interpret"),token=renderId;
      if(!panel || !selected?.available || !selected.chart?.points?.length)return;
      const args={id:selected.id,domain,revision:data.revision,retry:retry?1:""};
      O.ai("domain/explain",args,()=>token===renderId && panel.isConnected,result=>{
        const entries=result.paths||[];
        panel.hidden=result.state==="empty";
        panel.dataset.status=result.state;
        const hint=result.state==="pending"?"正在整理核查方向…":result.state==="offline"?"本机模型离线，仍可查看上方数据和明细。":
          result.state==="busy"?"本机模型正忙，稍后可以重试。":result.message||"这次没有可核对的建议。";
        panel.innerHTML=`<div class="sub-heading"><h3>${entries.length?"待验证的解释":"核查建议"}</h3>
          <span class="provider">${esc(O.engine(result))}</span></div>
          ${entries.length?`<div class="analysis-list">${entries.map((x,i)=>`<div class="analysis-path">
             <span class="analysis-number">0${i+1}</span>
             <div><h4>${esc(x.hypothesis)}</h4><p>${esc(x.verify)}</p></div>
             </div>`).join("")}</div><small class="analysis-caveat">本机根据汇总指标提出的核查方向。需结合原始凭据确认。</small>`:
            `<div class="fallback"><span>${esc(hint)}</span>${result.state==="pending"?'<i class="loader"></i>':'<button type="button" class="op-button" data-retry>重试</button>'}</div>`}`;
        const again=panel.querySelector("[data-retry]");
        if(again)again.onclick=()=>{again.disabled=true;explain(true);};
      });
    }
    function draw() {
      const {label:domainName,as_of,name,items,count,home,intake,question:q}=data;
      selected=q;
      O.read(q?.available?{id:q.id,topic:domainName}:null);
      O.routeMenus(financial,q?{id:q.id,revision:data.revision}:null);
      $("op-source").innerHTML=`<i></i>${stamp(data)}${icon("up")}`;
      $("op-source").title=name;
      $("op-scope").hidden=false;
      $("op-scope").innerHTML=`<span class="as-of">截至 ${esc(as_of||"未提供")}</span>
        <a class="op-button" href="${restore(domain==="hr"?"hr-efficiency.html":home)}">${domain==="hr"?"人均效益":"伙伴经营面板"} ${icon("up")}</a>`;
      if (!q) {
        root.innerHTML=`<section class="op-empty"><h2>还没有可分析的${domainName}数据</h2>
          <a class="op-button primary" href="${intake}">接入台账</a></section>`;
        return;
      }
      document.title=q.title+" · xBoss";
      const point=q.available && q.chart?.points?.length;
      root.innerHTML=`<div class="focus-layout">
        <aside id="op-queue" aria-label="${domainName}问题">
          <div class="queue-wrap">
            <header><h2>问题目录</h2><span class="quiet">${items.length} 题</span></header>
            <div class="queue-list">${items.map(x=>
              `<a href="${restore(x.url)}" data-topic="${esc(x.id)}" data-seen="${esc(x.id)}" data-dim="${domainName}"
                class="queue-entry${x.id===q.id?" chosen":""}" ${x.id===q.id?'aria-current="true"':""}>
               <div class="queue-meta"><span class="topic tone-${esc(tone(x))}">${esc(titles[x.id]||domainName)}</span>
                 <small>${!x.available?"资料不足":x.focus==="mute"?"已减少":x.focus==="watch"?"已关注":O.toneName(tone(x))}</small></div>
               <strong>${esc(x.title)}</strong><span>${esc(x.summary)}</span></a>`).join("")}</div>
            <a href="${esc(intake)}" class="queue-more">核对${label}数据 ${icon("arrow")}</a>
          </div>
        </aside>
        <article class="op-reading" id="op-reading">
          <section class="op-panel article-head tone-${esc(tone(q))}">
            <div class="reading-bar"><div>
              <span class="topic">${esc(titles[q.id]||domainName)}</span><i></i><span>${domain==="hr"?"人员台账":"伙伴台账"} · ${Number(count).toLocaleString("zh-CN")} ${domain==="hr"?"人":"家"}</span></div>
              <div><button type="button" class="op-button focus-button" id="domain-focus" aria-pressed="${q.focus==="watch"}">
              ${icon("focus")}${q.focus==="watch"?"已关注":"关注"}</button>
              <button type="button" class="op-button share-btn" id="domain-copy" aria-label="复制分析链接">${icon("link")}<span>复制</span></button></div></div>
            <div class="reading-lead">
              <div><div id="generated-question">${esc(q.title)}</div>
              <h2>${O.headline(q.summary.replace(/。$/,""))}</h2></div>
              ${O.art(domain)}
            </div>
            ${q.available?`<dl class="metric-grid" style="--count:${q.evidence.length||1}">${q.evidence.map(e=>
              `<div><dt>${esc(e.label)}</dt><dd>${esc(e.value)}</dd></div>`).join("")}</dl>`:
                `<a class="op-button soft" href="${esc(intake)}">核对${label}台账 ${icon("up")}</a>`}
            ${point?`<div class="op-chart-block">
               <div class="sub-heading"><h3>${esc(q.chart.title)}</h3><span>单位 · ${esc(q.chart.unit)}</span></div>
               <div id="main-chart"></div></div>`:""}
            ${point?`<div class="chart-caption"><a class="text-link" data-jump href="${restore(q.href)}">查看${esc(titles[q.id]||"专题")}明细 ${icon("arrow")}</a></div>`:""}
            ${q.action?`<section class="op-action"><div class="action-copy"><strong>下一步</strong><p>${esc(q.action)}</p></div>
               <a class="op-button soft" data-jump href="${restore(q.href)}">去核对 ${icon("up")}</a></section>`:""}
          </section>
          <section class="op-panel analysis-box" id="op-interpret" hidden></section>
          <section class="op-panel domain-source">
            <div class="sub-heading"><h3>统计口径</h3><button class="text-link" type="button" id="domain-mute">${q.focus==="mute"?"恢复推荐":"减少推荐"}</button></div>
            <p>${esc(q.note)}</p>
            <a href="${esc(intake)}" class="text-link">${esc(name)} · ${Number(count).toLocaleString("zh-CN")} ${domain==="hr"?"人":"家"} · ${esc(as_of)} ${icon("up")}</a>
          </section>
          ${data.related?.length?`<section class="op-panel related-panel">
            <div class="sub-heading"><h3>接着看</h3></div>
            <div class="related-links">${data.related.map(r=>`<a class="related-item" href="${restore(r.url)}"
              data-topic="${esc(r.id)}" data-seen="${esc(r.id)}" data-dim="${esc(r.label)}">
              <span>${icon(r.domain)}${esc(r.title)}</span><small>${esc(r.label)} · ${esc(r.as_of)}</small>${icon("right")}</a>`).join("")}</div>
          </section>`:""}
        </article></div>`;
      root.querySelectorAll(".queue-entry strong").forEach(el=>XF.noOrphan(el));
      const chosen=root.querySelector(".chosen"),list=root.querySelector(".queue-list");
      if(chosen) {
        list.scrollLeft=chosen.offsetLeft;
        if (chosen.offsetTop+chosen.clientHeight>list.clientHeight) list.scrollTop=chosen.offsetTop;
      }
      if (point) dispose=O.chart($("main-chart"),q.chart,(p,test)=>{
        if(test)return "打开专题核对";
        O.track({id:q.id,topic:domainName},"drill");
        location.assign(O.carryScope(p.href,financial,context()));
      });
      observe(root);
      explain();
      $("domain-focus").onclick=()=>prefer(q.focus==="watch"?"":"watch");
      $("domain-mute").onclick=()=>prefer(q.focus==="mute"?"":"mute");
      $("domain-copy").onclick=async()=>{
        try {await navigator.clipboard.writeText(new URL(q.url,location.href).href);toast("已复制本机分析链接");}
        catch {toast("当前浏览器无法复制，请复制地址栏链接");}
      };
    }
    async function prefer(state) {
      const c=context();
      try {
        await O.post("domain/focus",{...c,state});
        await refresh(c,{track:false});
        toast(state==="watch"?(selected?.available?"已优先推荐":"已关注，资料齐全后将优先推荐"):state==="mute"?"已减少推荐，可在目录中恢复":"已恢复常规推荐");
      } catch(e){toast(e.message);}
    }
    async function refresh(fields,{track=true}={}) {
      const token=++renderId;
      try {
        const id=fields.id || (domain==="hr"?"hr_efficiency":"");
        const result=await O.get("domain/detail",{domain,id,revision:fields.revision,include:"related"});
        if(token!==renderId)return;
        // Old deep links still open their original question and scope.
        if(domain==="hr")result.items=result.items.filter(x=>x.id===id);
        result.related=result.related?.filter(x=>x.domain!=="hr" || x.id==="hr_efficiency");
        data=result;
        dispose?.();alert.replaceChildren();draw();
        if (selected) {
          // Keep a stable target when the ranking changes tomorrow or a ledger is replaced.
          history.replaceState(null,"",O.carryScope(selected.url,financial));
        }
        if(track&&selected)O.track({id:selected.id,topic:data.label},"open");
      }catch(e){
        if(token!==renderId)return;
        selected=null;O.read();dispose?.();
        $("op-scope").hidden=true;
        $("op-source").textContent="查看资料";$("op-source").title="";
        root.innerHTML=`<section class="op-empty problem"><h2>${esc(e.message)}</h2>
          <div><a class="op-button primary" href="${restore(O.link({mode:domain}))}">打开当前版本</a>
          <a class="op-button" href="sources.html#${domain}">查看版本记录</a></div></section>`;
      }
    }
    root.addEventListener("click",e=>{
      if(e.target.closest("[data-jump]"))O.track({id:selected?.id,topic:data.label},"drill");
      const anchor=e.target.closest("[data-topic]");
      if(anchor)O.track({id:anchor.dataset.topic,topic:anchor.dataset.dim||data.label},"click");
    });
    document.addEventListener("visibilitychange",()=>{if(!document.hidden&&data)refresh(context(),{track:false});});
    window.addEventListener("pageshow",e=>{if(e.persisted)refresh(context(),{track:false});});
    await refresh(page);
    document.dispatchEvent(new Event("xf:ready"));
  };
})();
