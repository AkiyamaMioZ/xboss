/* 主动推送。场景与推荐使用独立的时钟，进入沉浸模式后停止换题。 */
(() => {
  "use strict";
  const {stage:S, state}=LP, O=XF.ops, {icon,esc}=O;
  const $=id=>document.getElementById(id);
  const paceSec=()=>({demo:8,daily:17,quiet:0})[state.pace] || 0;

  let instruments, feed, questions=[], pairs=[], answer={}, index=0, side=0, revision=0, paused=false;
  let lastLeft=0,lastRight=0,lastTick=performance.now(), touched=0;
  let observe, booted=false, sideChanged=false;
  const busy=()=>document.hidden || S.zen || document.body.classList.contains("zen") ||
    !!document.querySelector('dialog[open],.chat-panel:not(.hidden),.hud-pop:not([hidden]),.settings-card:not([hidden]),.nav-group.open,.welcome a:focus-visible,.welcome button:focus-visible,.welcome :is(input,textarea,select):focus') ||
    performance.now()-touched<2000;
  const cycle=(v,n)=>((v%n)+n)%n;
  function rotate(el,html,direction) {
    el.innerHTML=html;
    if (direction && !S.reduceMotion && el.animate) {
      el.animate([{opacity:.15,transform:`translateY(${direction*17}px)`,filter:"blur(3px)"},{opacity:1,transform:"translateY(0)",filter:"blur(0)"}],
        {duration:490,easing:"cubic-bezier(.15,.8,.32,1)"});
    }
  }
  function card(q) {
    if(q.domain) {
      const tone=q.severity==="good"?"gain":q.severity;
      const stamp=q.as_of+(q.source==="demo"?" · 演示":" · 已导入");
      return `<a class="notice-card tone-${esc(tone)}" data-domain="${esc(q.domain)}" data-open="${esc(q.id)}"
          data-seen="${esc(q.id)}" data-dim="${esc(q.label)}" href="${esc(q.url)}" title="${esc(q.summary)}">
        <div class="notice-label">${icon(q.domain)}<span>${esc(q.label)}</span><i></i><small>${esc(stamp)}</small>${icon("up")}</div>
        <div class="notice-head">${esc(q.title)}</div>
        <span class="notice-question">${esc(q.summary)}</span></a>`;
    }
    if(q.due) {
      const t=q.due[0], place=t.office||"全部代表处";
      const url=O.link({...O.scope(feed),mode:"tasks"});
      return `<a class="notice-card tone-risk" href="${esc(url)}" data-due>
        <div class="notice-label">${icon("calendar")}<span>跟进清单</span><i></i><small>最早跟进日 ${esc(t.due)}</small>${icon("up")}</div>
        <div class="notice-head"><b>${q.due.length} 条</b>跟进已到期</div>
        <span class="notice-question">${esc(place)} · ${esc(t.title)}</span></a>`;
    }
    if(q.alert) {
      const a=q.alert, url=O.link({...O.scope(feed),mode:"alerts",rule:a.rule,op:a.op,value:a.value,office:a.office});
      return `<a class="notice-card tone-risk" href="${esc(url)}" data-personal-alert>
        <div class="notice-label">${icon("bell")}<span>我的提醒</span><i></i><small>${esc(a.office||"全部代表处")}</small>${icon("up")}</div>
        <div class="notice-head">${O.emphasize(a.headline)}</div>
        <span class="notice-question">${esc(a.title)}</span></a>`;
    }
    const reason=q.why[0] || O.toneName(q.tone);
    const model=answer.questions?.[q.id];
    const title=model || q.title;
    return `<a class="notice-card tone-${q.tone}" aria-label="${esc(q.headline+" · "+title)}" data-open="${q.id}" data-dim="${esc(q.topic)}" data-seen="${q.id}" href="${esc(O.link({...O.scope(feed),id:q.id}))}">
      <div class="notice-label">${icon(q.id.split("_")[0])}<span>${esc(q.topic)}</span><i></i><small>${esc(reason)}</small>${icon("up")}</div>
      <div class="notice-head">${O.emphasize(q.headline)}</div>
      <span class="notice-question" title="${esc(title)}">${q.caption?`<span class="notice-fact">${esc(q.caption)}</span><span class="notice-alt">${esc(title)}</span>`:esc(title)}</span></a>`;
  }
  function cards(direction=0) {
    const count=questions.length;
    const items=$("route-items");
    if (!count) {
      const enough=feed.available>0;
      items.innerHTML=`<div class="route-empty"><b>${enough?"已暂停这些问题的推送":"暂时没有可计算的发现"}</b>
        <a href="${enough?'insights.html?mode=library':'sources.html'}">${enough?"到问题库恢复":"查看数据接入"} ${icon("arrow")}</a></div>`; return;
    }
    index=cycle(index,count);
    const visible=[questions[index]];
    if(count>1) visible.push(questions[(index+1)%count]);
    rotate(items,visible.map(card).join(""),direction);
    observe(document.querySelector(".welcome"));
    $("route-title").innerHTML=`${icon("radar")}今日发现 <small>${String(index+1).padStart(2,"0")} / ${String(count).padStart(2,"0")}</small>`;
  }
  function connection(direction=0) {
    const pane=$("route-connection"), n=pairs.length;
    side=cycle(side,n||1);
    const current=pairs[side];
    const badge=current?.adaptive ? answer.discovery : answer.pair;
    $("connection-title").innerHTML=icon("link")+(current ? "关联发现" : "继续探索");
    $("connection-next").hidden=n<=1;
    if (!current) {
      const q=questions.length>2?questions[2]:null;
      pane.innerHTML=q?card(q):`<a class="route-more" href="${esc(O.link({...O.scope(feed),mode:"library"}))}">查看全部经营问题 ${icon("arrow")}</a>`;
      observe(document.querySelector(".welcome"));
      return;
    }
    const ai=badge && badge.key===current.key && badge.office===current.office;
    const url=O.link({...O.scope(feed),id:current.first,office:current.office,also:current.next});
    const rows=current.facts.map(r=>`<div class="connection-line"><i></i><span>${O.emphasize(r.headline)}</span></div>`).join("");
    rotate(pane,`<a class="connection-card" href="${esc(url)}" data-open="${current.first}" data-with="${current.next}"
        data-seen="${current.first}" data-dim="${esc(feed.questions.find(v=>v.id===current.first).topic)}"
        data-also-dim="${esc(feed.questions.find(v=>v.id===current.next).topic)}">
        <div class="connection-heading"><span>${icon("pin")}${esc(current.office)}</span><small>${current.preferred?icon("focus")+" 优先联看":ai?icon("spark")+(current.adaptive?" 延伸提问":badge.question?" 本机拟题":" 本机精选"):"同月联看"}</small>${icon("up")}</div>
        <strong>${esc(ai && badge.question || current.question)}</strong>
        <div class="linked-signals">${rows}</div>
        <span class="connection-note">${esc(ai && badge.check || current.check)}</span>
      </a>`,direction);
    observe(document.querySelector(".welcome"));
  }
  function step(n,which="both",manual=true) {
    if (!feed) return;
    if (which!=="right") {
      index+=n; lastLeft=0; cards(n);
      if (state.sound && !busy()) LP.ideas.chime("good");
    }
    if (which!=="left") {
      if(manual)sideChanged=true;
      side+=n; lastRight=0; connection(n);
    }
  }
  function paceChanged() {
    paused=state.pace==="quiet" || S.reduceMotion;
    lastLeft=lastRight=0;
    paintPause();
  }
  function paintPause() {
    const el=$("stream-pause");
    el.title=paused?"恢复轮换":"暂停轮换";
    el.setAttribute("aria-label",el.title);
    el.setAttribute("aria-pressed",String(paused));
    el.innerHTML=icon(paused?"play":"pause");
  }
  function tick() {
    const now=performance.now(), dt=Math.min(1000,now-lastTick); lastTick=now;
    if (!feed || paused || busy()) return;
    const duration=(paceSec() || 17)*1000;
    if (!$("route-intel").matches(":hover")) {
      lastLeft+=dt;
      if (lastLeft>=duration && questions.length>1) step(1,"left",false);
    }
    if (!$("route-connection").matches(":hover")) {
      lastRight+=dt;
      if (lastRight>=duration*.8 && pairs.length>1) step(1,"right",false);
    }
  }
  // 速览按当前字形实测宽度。金额共用字号，单位跟随指标名，不随数字缩小。
  function fitMonthValues() {
    const box=$("month-values");
    if (!box.clientWidth) return;
    for (const selector of ["strong","span"]) {
      const nodes=[...box.querySelectorAll("a[data-open] "+selector)].filter(node=>node.clientWidth);
      if (!nodes.length) continue;
      nodes.forEach(node=>node.style.removeProperty("font-size"));
      const scale=Math.min(1,...nodes.map(node=>node.clientWidth/node.scrollWidth));
      if (scale<1) {
        const size=parseFloat(getComputedStyle(nodes[0]).fontSize);
        nodes.forEach(node=>node.style.fontSize=(size*scale*.975)+"px");
      }
    }
  }
  // 极大比率只在驾驶舱近似显示，完整的原值可悬停或由读屏器读取。
  function shortRate(rate) {
    if (rate.length<=11) return rate;
    const number=Number(rate.replace(/[,%]/g,""));
    if (!Number.isFinite(number)) return rate;
    const [value,power]=number.toExponential(2).split("e+");
    return power ? "≈"+Number(value)+"×10"+power.replace(/\d/g,d=>"⁰¹²³⁴⁵⁶⁷⁸⁹"[d])+"%" : rate;
  }
  let monthWidth=0;
  new ResizeObserver(([entry])=>{
    if (monthWidth===entry.contentRect.width) return;
    monthWidth=entry.contentRect.width;
    fitMonthValues();
  }).observe($("month-values"));
  window.addEventListener("resize",fitMonthValues);
  function stats() {
    const {current,period}=feed;
    const ranked=new Set(feed.ordered);
    instruments={
      period,available:feed.available,total:feed.size,
      alerts:feed.questions.filter(q=>ranked.has(q.id) && q.transition==="new"),
      metrics:feed.indicators.slice(0,3).map(m=>({
        label:m.label, value:m.value, rate:m.achievement,
        // The dial only draws a length. Its exact label always comes from the ledger.
        ratio:m.achievement?Number(m.achievement.replace(/[,%<>]/g,"").replace("−","-"))/100:null
      })),
      counts:["ledger","projects","receivables"].map(t=>current.counts[t])
    };
    const stamp=$("month-stamp");
    stamp.innerHTML=`<span>${O.month(period)}<span class="stamp-name"> · 经营速览</span></span><small>${O.demo(feed)?"演示数据":"已导入"}</small>`;
    stamp.title=current.name;
    const cols=feed.indicators.slice(0,3);
    $("month-values").innerHTML=cols.length ? cols.map(m=>{
      const q=feed.questions.find(x=>x.id===m.id);
      const target=q?.available ? O.link({...O.scope(feed),id:q.id}) : O.link({...O.scope(feed),mode:"data"});
      const split=m.value.match(/^([+-]?[\d,.]+)(.*)$/);
      const expense=m.label==="费用";
      const lead=m.achievement?(expense?"执行 ":"达成 "):m.change?"环比 ":"本期发生";
      const rate=m.achievement || m.change || "";
      const title=m.label+" "+m.actual+(m.target?(expense?" · 预算 ":" · 目标 ")+m.target:"");
      return `<a href="${esc(target)}" data-open="${q?.id || ""}" title="${esc(title)}" aria-label="${esc(title+"，"+lead+rate)}">
        <small>${esc(m.label)}<i>${esc(split?.[2]||"")}</i></small>
        <strong>${esc(split?.[1]||m.value)}</strong>
        <span title="${esc(lead+rate)}">${esc(lead+shortRate(rate))}</span>
      </a>`;
    }).join("") : `<a class="stock-total" href="${esc(O.link(O.scope(feed)))}"><small>本期可分析</small><strong>${feed.available} <i>个问题</i></strong></a>`;
    fitMonthValues();
    const count=feed.tasks.filter(x=>x.state==="open").length;
    for(const [id,mode] of [["route-title",""],["route-library","library"],["route-tasks","tasks"],["route-alerts","alerts"]]) {
      $(id).href=O.link({...O.scope(feed),mode});
    }
    $("route-library").innerHTML=icon("library")+"问题库 <small>"+feed.size+"</small>";
    const alerts=feed.alerts.filter(r=>r.matches).length;
    $("route-alerts").innerHTML=icon("bell")+"提醒"+(alerts?" <small>"+alerts+"</small>":"");
    $("route-tasks").innerHTML=icon("task")+"跟进"+(count?" <small>"+count+"</small>":"");
  }
  function aiStatus(r) {
    const el=$("nav-updated");
    el.classList.add("imported","engine-state");
    el.textContent=r.state==="ready"?O.modelName(r.provider):r.state==="offline"?"统计模式":O.engine(r);
    el.title=r.generated ? `${r.provider} · ${r.generated} 生成，金额与统计来自经营表` : O.engine(r);
    el.dataset.status=r.state;
    if (r.state!=="ready") return;
    answer=r;
    const pick=r.discovery || r.pair;
    if(r.discovery && !pairs.some(p=>p.key===r.discovery.key && p.office===r.discovery.office)) {
      pairs.push(r.discovery);
    }
    if (pick && !sideChanged && !document.querySelector(".route-side:hover")) {
      const choice=pairs.findIndex(v=>v.office===pick.office && v.key===pick.key);
      if (choice>=0){side=choice;lastRight=0;}
    }
    const repaint=()=>{
      if(answer!==r) return;
      if (busy() || document.querySelector(".route-items:hover,.connection-card:hover")) {setTimeout(repaint,920);return;}
      cards(); connection();
    };
    repaint();
  }
  async function load() {
    const rev=++revision;
    try {
      const f=await O.get("feed",{include:"domains"});
      if (revision!==rev) return;
      if (f.current.source==="empty") {
        const dest=new URL(location.href);
        dest.searchParams.set("mode","sales");location.replace(dest); return;
      }
      feed=f;
      const byId=new Map(f.questions.map(q=>[q.id,q]));
      questions=f.ordered.map(k=>byId.get(k));
      // Never mix examples with an imported financial report. Specialist snapshots
      // retain their own cut-off date and do not change the monthly indicators.
      const extras=Object.values(f.domains||{}).filter(d=>d.domain!=="hr" && d.items.length && (d.source!=="demo" || O.demo(f)));
      const lanes=extras.map(d=>d.items.map(q=>({...q,domain:d.domain,label:d.label,as_of:d.as_of,source:d.source})));
      const suggestions=[0,1,2].flatMap(i=>lanes.map(items=>items[i]).filter(Boolean));
      let slot=2;
      for(const item of suggestions) {
        const index=item.focus==="watch"?0:Math.min(questions.length,slot);
        questions.splice(index,0,item);
        slot+=item.focus==="watch"?1:3;
      }
      for(const [i,alert] of f.alerts.filter(a=>a.matches>0).entries()) {
        questions.splice(i*4,0,{alert});
      }
      const due=f.tasks.filter(t=>t.state==="open" && t.due && t.due<=f.today).sort((a,b)=>a.due.localeCompare(b.due));
      if(due.length)questions.unshift({due});
      pairs=f.connections.slice();
      index=side=lastLeft=lastRight=0; answer={}; sideChanged=false;
      stats(); cards(); connection();
      $("nav-source")?.remove();
      $("query-note").textContent="";
      document.querySelector(".stream-jog").hidden=questions.length<2;
      O.ai("brief",O.scope(feed),()=>revision===rev,aiStatus);
    } catch(e) {
      if (revision!==rev) return;
      feed=null;instruments=null; questions=[]; pairs=[]; answer={};
      $("route-items").innerHTML=`<div class="route-empty"><b>经营数据暂时不可用</b><button type="button" id="route-retry">${icon("refresh")} 重新连接</button></div>`;
      $("route-retry").onclick=load;
      for(const k of ["route-connection","month-values","nav-updated"]) $(k).textContent="";
      $("month-stamp").textContent="检查数据接入";
      $("query-note").textContent=e.message;
    }
  }
  function init(boot) {
    if (booted) return;
    booted=true; observe=O.onVisible();
    const host=document.querySelector(".welcome");
    host.querySelector(".suggest").setAttribute("aria-label","经营提问");
    const input=$("topic"), small=matchMedia("(orientation:landscape) and (max-width:680px)");
    const hint=()=>{input.placeholder=small.matches?"提问或查编号":"问经营、人力、伙伴，或查编号…";};
    small.addEventListener("change",hint);hint();
    host.querySelectorAll("[data-dir]").forEach(el=>{
      el.innerHTML=icon(el.dataset.dir==="1"?"right":"left");
      el.onclick=()=>step(+el.dataset.dir);
    });
    $("connection-next").innerHTML=icon("refresh");
    $("connection-next").onclick=()=>step(1,"right");
    $("stream-pause").onclick=()=>{paused=!paused; lastLeft=lastRight=0;paintPause();};
    host.addEventListener("click",e=>{
      const link=e.target.closest("[data-open]");
      if (!link) return;
      if (link.dataset.domain) {
        O.track({id:link.dataset.open,topic:link.dataset.dim},"click");
        return;
      }
      for (const key of [link.dataset.open,link.dataset.with]) {
        O.track(feed?.questions.find(q=>q.id===key),"click");
      }
    });
    host.addEventListener("pointerdown",()=>{touched=performance.now();});
    let down;
    host.addEventListener("touchstart",e=>{
      if (!e.target.closest(".route-items,.connection-block")) return;
      down=e.touches[0];touched=performance.now();
    },{passive:true});
    host.addEventListener("touchend",e=>{
      if(!down)return;
      const dx=e.changedTouches[0].clientX-down.clientX, dy=e.changedTouches[0].clientY-down.clientY;
      down=null;
      if(Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.4)step(dx<0?1:-1);
    },{passive:true});
    S.on("motion",paceChanged);
    S.on("zen",on=>{if(!on && feed)observe(host);});
    $("prefs").querySelector("p").textContent="选择推荐和分析优先考虑的方向。";
    paceChanged();
    boot.then(load,load);
    setInterval(tick,320);
    document.addEventListener("xf:preference-changed",load);
    let checked=Date.now();
    const sync=async(force=false)=>{
      if(document.hidden || S.zen || (!force && Date.now()-checked<45000))return;
      checked=Date.now();
      try {
        const current=await O.get("current");
        const day=new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Shanghai"});
        if (force || !feed || current.revision!==feed.current.revision || feed.today!==day) load();
      } catch { if(feed)load(); }
    };
    setInterval(sync,45000);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)sync(true);});
    addEventListener("pageshow",e=>{if(e.persisted) sync(true);});
  }
  async function ask(text) {
    const r=await O.ask(text,feed?O.scope(feed):{});
    if (r.type==="insight") {
      location.href=O.link(r);return;
    }
    if (r.type==="preference") { LP.toast(r.message);load();return; }
    if (r.type==="clarify") throw Error(r.message);
  }
  LP.dispatch={init,load,ask,paceChanged,get instruments(){return instruments;},context:()=>feed?O.scope(feed):{},
    paceHint:()=>paceSec()?`约 ${paceSec()} 秒换一条`:"手动换一条"};
})();
