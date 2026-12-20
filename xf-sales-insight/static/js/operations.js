/* 经营发现与第一人称首页共用。只拼装本机固定路由，不执行模型回复。 */
(() => {
  "use strict";
  const esc = str => XF.esc(String(str ?? ""));
  const paths = {
    arrow:"M5 12h14m-6-6 6 6-6 6", back:"M19 12H5m6-6-6 6 6 6",
    up:"M6 18 18 6H7m11 0v11", left:"M15 6l-6 6 6 6", right:"m9 6 6 6-6 6",
    down:"m6 9 6 6 6-6", close:"M6 6l12 12M6 18 18 6", plus:"M12 4v16M4 12h16",
    check:"m5 12 4 4 10-10", search:"M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5",
    pause:"M8 5v14M16 5v14",play:"m7 4 12 8-12 8Z",
    radar:"M12 12 21 3M12 3a9 9 0 1 0 9 9M12 7.5a4.5 4.5 0 1 0 4.5 4.5M12 12h.1",
    bell:"M18 10a6 6 0 0 0-12 0c0 6-2 6-2 7h16c0-1-2-1-2-7M10 20a2.5 2.5 0 0 0 4 0M12 3v1",
    spark:"M10 3q.5 8 8 9-7.5 1-8 9-.5-8-8-9 7.5-1 8-9ZM19 2v5m-2.5-2.5h5M19 16v5m-2.5-2.5h5",
    focus:"M5 4Q5 3 7 3H17Q19 3 19 5V21L12 16 5 21Z",
    mute:"M3 3l18 18M6 7c-.5 3 .5 5-3 10h14m3-2c-2-2-2-5-2-7a6 6 0 0 0-9-5M10 20q2 3 4 0",
    table:"M3 4h18v16H3zM3 9h18M3 14h18M9 4v16",
    library:"M3 4h4v16H3ZM10 4h3v16h-3ZM16 5l3-1 3 15-3 1Z",
    hr:"M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 4a3 3 0 0 1 0 6m1 4q4 0 4 5",
    partner:"M4 13 9 8l5 1 3-2 5 4-6 7-4 2-9-6M2 10l6-6 8 3M8 15l3 3m1-5 4 4",
    task:"M9 5H5v16h14V5h-4M9 3h6v4H9zm-1 11 3 3 5-6",
    refresh:"M4 9a8.5 8.5 0 0 1 14-3l3 3m0-6v6h-6m5 6a8.5 8.5 0 0 1-14 3l-3-3m0 6v-6h6",
    info:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.1",
    clock:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2",
    calendar:"M4 5h16v16H4ZM4 10h16M8 3v4m8-4v4",
    office:"m4 21 0-17 11-2v19m0-12 5 1v11M2 21h20M8 8h3m-3 4h3m-3 4h3",
    download:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    link:"M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
    pin:"M12 22c-4-6-7-9-7-13a7 7 0 1 1 14 0c0 4-3 7-7 13ZM15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    note:"M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4",
    budget:"M4 7V5l13-2 1 4M3 7h17v13H3ZM20 12h-5a2 2 0 1 0 0 4h5",
    flow:"M3 17h18M5 14V7m5 7V3m5 11v-4m5 4V5M5 21h7",
    ar:"M12 3 22 20H2ZM12 9v5m0 3v.1",
    roi:"M3 18l6-6 4 3 8-10m-6 0h6v6",
    kpi:"M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5M12 12l6-6m0 0V3m0 3h3",
    project:"m12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5",
    edit:"M4 20l1-5L17 3l4 4L9 19Zm10-14 4 4M13 20h8",
    trash:"M4 6h16M7 6l1 15h8l1-15M9 6V3h6v3M10 10v7m4-7v7",
    dots:"M5 12h.2m6.8 0h.2m6.8 0h.2",
    compass:"M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM16 8l-2 6-6 2 2-6Z"
  };
  const icon = key => `<svg class="oi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key] || paths.compass}"/></svg>`;
  const toneName = t => ({risk:"留意", gain:"向好", watch:"观察", neutral:"平稳"})[t] || "待核查";
  const month = p => p ? `${p.slice(0,4)} 年 ${+p.slice(4)} 月` : "未接入";
  const scope = f => ({revision:f.current.revision,period:f.period,office:f.office});
  const get = (path, params={}) => XF.api("ops/"+path, {...params,uid:XF.uid()});
  const post = (path, params={}) => XF.post("ops/"+path,params);
  const demo = f => f.current.source==="demo" || f.current.revision.startsWith("example-");
  function link(fields) {
    const sp = new URLSearchParams();
    for (const key of ["mode","period","office","id","revision","source","metric","window","basis","rule","op","value","key","also","topic","q","view"]) {
      if (fields[key]) sp.set(key,fields[key]);
    }
    return "insights.html"+(sp.size ? "?"+sp : "");
  }
  // Return to a financial view without applying its filters to a different snapshot.
  function returnScope(search=location.search) {
    const params=new URLSearchParams(search);
    return Object.fromEntries(["period","office","revision"].flatMap(k=>{
      const v=params.get("from_"+k);
      return v && v.length<=180 ? [[k,v]] : [];
    }));
  }
  const isDetail=path=>/^\/(?:hr|hr-[a-z]+|pt-[a-z]+)\.html$/.test(path);
  function carryScope(url,financial,question) {
    const dest=new URL(url,location.href);
    const detail=isDetail(dest.pathname);
    const topic=dest.pathname==="/insights.html" && ["hr","partner"].includes(dest.searchParams.get("mode"));
    if(dest.origin!==location.origin || (!detail && !topic))return url;
    for (const k of ["period","office","revision"]) {
      if (financial?.[k]) dest.searchParams.set("from_"+k,financial[k]);
    }
    if(detail && question?.id && question.revision) {
      dest.searchParams.set("from_id",question.id);
      dest.searchParams.set("from_snapshot",question.revision);
    }
    return dest.pathname.slice(1)+dest.search+dest.hash;
  }
  // Preserve a return path through filtered detail pages. Never propagate employee,
  // customer, partner or search fields, or persist a global "last report" preference.
  function detailOrigin() {
    let params=new URLSearchParams(location.search);
    if(!params.has("from_period")&&!params.has("from_id")&&document.referrer) {
      const ref=new URL(document.referrer);
      if(ref.origin===location.origin&&isDetail(ref.pathname))params=ref.searchParams;
    }
    const id=params.get("from_id"), revision=params.get("from_snapshot");
    const question=/^(hr|partner)_[a-z_]{1,60}$/.test(id)&&revision&&revision.length<=180 ? {id,revision}:null;
    return {financial:returnScope(params),question};
  }
  const back=isDetail(location.pathname)?detailOrigin():null;
  function replaceDetail(url) {
    history.replaceState(null,"",carryScope(url,back?.financial,back?.question));
  }
  function routeMenus(financial,question) {
    const selectors='.nav-menu a[href^="insights.html"],.nav-menu [data-group="hr"] a,.nav-menu [data-group="partner"] a, .wr-eyebrow a[href^="insights.html"], #hr-questions';
    for (const a of document.querySelectorAll(selectors)) {
      a.dataset.original ||= a.getAttribute("href");
      const name=a.dataset.original;
      if(name==="insights.html"){
        if(back||document.body.dataset.view==="domain")a.setAttribute("href",link(financial));
      }else {
        const mode=new URL(name,location.href).searchParams.get("mode");
        const dest=mode&&question?.id?.startsWith(mode+"_")?link({mode,...question}):name;
        a.setAttribute("href",carryScope(dest,financial,question));
      }
    }
  }
  if(back)window.addEventListener("DOMContentLoaded",()=>{
    if(!back.question&&!Object.keys(back.financial).length)return;
    routeMenus(back.financial,back.question);
    replaceDetail(location.href);
  },{once:true});
  function headline(text) {
    // Chinese clauses fit naturally on a line, including their punctuation.
    return String(text).split(/(?<=[，。；])/u).map(c=>`<span>${emphasize(c)}</span>`).join("");
  }
  function track(q,kind,extra) {
    if (q?.id) XF.track({item:q.id, dim:q.topic, kind, ...extra});
  }
  // Count only visible reading time. Never attach the question text, names or chart rows.
  let reading=null, started=null;
  function read(q=null) {
    if (reading?.id!==q?.id) {
      if (reading && started!==null) {
        const elapsed=performance.now()-started;
        if(elapsed>1500)track(reading,"dwell",{dwell_ms:Math.min(elapsed,120000)});
      }
      reading=q?{id:q.id,topic:q.topic}:null;
      started=null;
    }
    if (reading && !document.hidden)started??=performance.now();
  }
  document.addEventListener("xf:finish-reading",()=>read());
  function emphasize(text) {
    // Recognize complete codes and amounts before escaping. A digit in an
    // invoice number or HTML entity is not a negative amount.
    const raw=String(text??"");
    const tokens=/[A-Za-z][\w-]*\d[\w-]*|[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:个|家|项|笔|万元|亿元|元|天|个百分点|%|倍)?/g;
    let html="",start=0;
    for (const m of raw.matchAll(tokens)) {
      const word=esc(m[0]);
      html+=esc(raw.slice(start,m.index))+(/^[A-Za-z]/.test(word)?word:`<b>${word}</b>`);
      start=m.index+m[0].length;
    }
    return html+esc(raw.slice(start));
  }
  const modelName = name => name?.replace(/-FP8$/,"").replace("-"," ") || "本机模型";
  function engine(r) {
    const status = {pending:"正在分析",offline:"模型离线 · 统计模式",busy:"模型忙 · 统计模式",
      fallback:"统计模式",empty:"等待经营数据",ready:"本机生成"};
    if (r?.waiting) return modelName(r.provider)+" · 等待中";
    return r?.state==="ready" || r?.state==="pending" ?
      modelName(r.provider)+" · "+status[r.state] : status[r?.state] || "本地统计";
  }
  async function ai(path, params, valid, update) {
    // The user can inspect the chart immediately. Pending inference never locks the data UI.
    let start=Date.now(), waited=false, queued=false, shown=false;
    while(valid()) {
      let res;
      try { res=await get(path,params); } catch(e) {
        if(valid()) update({state:"error", message:e.message}); return;
      }
      if (!valid()) return;
      // Keep the queue here, scoped to this view. A new route ends the wait.
      // Never cache a busy slot as a rejected answer or restart work for an old page.
      if (res.state==="busy" && Date.now()-start<24_000) {
        if (!queued) update({state:"pending",waiting:true,provider:res.provider});
        queued=true;
        shown=false;
        await new Promise(resolve=>setTimeout(resolve,document.hidden?4000:path==="brief"?1150:770));
        continue;
      }
      if (queued && res.state==="pending") {
        start=Date.now();
        queued=false;
      }
      // On a cold boot, the local server can start minutes before the model finishes loading.
      if (res.state==="offline" && !waited) {
        waited=true;update(res);
        try {
          const deadline=Date.now()+5*60_000;
          let status=await get("model");
          if(!status.id)return;
          while(valid() && Date.now()<deadline && !status.online) {
            await new Promise(resolve=>setTimeout(resolve,12_000));
            if(!valid())return;
            if(document.hidden)continue;
            status=await get("model");
          }
          if(!valid() || !status.online)return;
          start=Date.now();
          continue;
        } catch {return;}
      }
      if (res.state!=="pending" || Date.now()-start>76000) {
        update(res.state==="pending" ? {state:"busy"} : res); return;
      }
      if (!shown) {update(res);shown=true;}
      params={...params,retry:""};
      await new Promise(resolve=>setTimeout(resolve,document.hidden?4000:980));
    }
  }
  async function ask(text, fields) {
    const sales=fields?.sales===true;
    const result=sales?await XF.post("analysis/follow",{text,include:"domains"}):await post("query",{...fields,text});
    if (result.type==="navigate" || result.type==="domain") {
      const dest=new URL(result.url,location.href);
      if(dest.origin!==location.origin || !/^\/[a-z-]+\.html$/.test(dest.pathname)) throw Error("没有找到对应的本机页面");
      const back=["hr","partner"].includes(fields?.mode)?fields.financial:fields;
      location.assign(carryScope(result.url,back));
      return result;
    }
    if (sales || result.type==="sales") {
      const target=sales?result:await XF.post("analysis/follow",{text});
      if (target.subject) {
        XF.track({kind:"ask",dim:target.subject.group,item:target.subject.id,text});
        XF.drill.open(target.subject,{question:target.question});
        return {type:"drill"};
      }
      return target;
    }
    return result;
  }
  // Only send the dimension and question ID for recommendations.
  function onVisible() {
    const seen=new Set(), timers=new Map();
    const io=new IntersectionObserver(entries=>{
      for (const e of entries) {
        const el=e.target, k=el.dataset.seen;
        const seenBoth=()=>seen.has(k) && (!el.dataset.with || seen.has(el.dataset.with));
        clearTimeout(timers.get(el));
        timers.delete(el);
        if (!e.isIntersecting || e.intersectionRatio<.55 || seenBoth()) continue;
        timers.set(el,setTimeout(()=>{
          timers.delete(el);
          if (!el.isConnected || document.hidden || seenBoth() || document.body.classList.contains("zen")) return;
          const rect=el.getBoundingClientRect();
          if (rect.width && rect.top+rect.height/2>0 && rect.top+rect.height/2<innerHeight) {
            for(const [key,dim] of [[k,el.dataset.dim],[el.dataset.with,el.dataset.alsoDim]]) {
              if(key && !seen.has(key)){seen.add(key);track({id:key,topic:dim},"expose");}
            }
          }
        },850));
      }
    },{threshold:.55});
    return root=>{
      io.disconnect();
      timers.forEach(t=>clearTimeout(t));timers.clear();
      root.querySelectorAll("[data-seen]").forEach(el=>io.observe(el));
    };
  }
  XF.ops={esc,icon,month,scope,get,post,link,carryScope,returnScope,routeMenus,replaceDetail,track,read,emphasize,headline,toneName,engine,modelName,ai,ask,onVisible,demo};
})();
