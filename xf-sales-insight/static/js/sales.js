/* Sales process. Only the customer directory is sourced from contracts. */
(() => {
  "use strict";
  const {esc,api,post}=XF, $=id=>document.getElementById(id);
  const panel=$("crm-body"), popup=$("crm-dialog"), period=$("crm-days"), office=$("crm-office");
  const tabs={home:"过程总览",plans:"拜访提醒",visits:"拜访记录",customers:"客户名录"};
  if(XF.compact)Object.assign(tabs,{poc:"POC 管理",discovery:"交流关联发现"});
  const filters={plans:["全部计划","已逾期","今天","未来 7 天","稍后"],
    visits:["全部方式","现场拜访","线上会议","电话沟通"],customers:["全部客户","已有计划","暂无计划","未曾交流"]};
  const url=new URL(location.href);
  let view=Object.hasOwn(tabs,url.searchParams.get("view")) ? url.searchParams.get("view") : "home";
  let data,people,partner,refs,query="",filter=0,offset=0,timer,loading=false;
  const size=12;
  const dayLabel=s=>s.slice(5).replace("-","/");
  const dayOffset=n=>new Date(Date.parse(data.today)+86400000*n).toISOString().slice(0,10);
  const span=()=>+period.value ? `近 ${period.value} 天` : "全部时间";
  const start=()=>+period.value ? dayOffset(1-period.value) : "";
  const count=n=>n.toLocaleString("zh-CN");
  const periodVisits=rows=>rows.filter(r=>r.day>=start());
  const onsite=rows=>rows.filter(r=>r.channel==="现场拜访");
  const identity=c=>[c.office,c.code||"手工新增"].filter(Boolean).join(" · ");
  const shownDate=s=>s.startsWith(data.today.slice(0,4)) ? dayLabel(s) : s;
  const host=(c,showId=true)=>`<button class="client" data-do="profile" data-key="${esc(c.id)}">${esc(c.name)}</button>
    ${showId?`<small>${esc(identity(c))}</small>`:""}`;
  const button=(action,c,label,cls="")=>`<button class="${cls}" data-do="${action}" data-key="${esc(c.id)}">${label}</button>`;
  const options=values=>values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");
  const empty=text=>`<div class="crm-empty">${text}</div>`;
  const paths={
    visits:"M3 21h18M5 21V5l10-2v18M15 9h4v12M9 8h2M9 12h2M9 16h2",
    people:"M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4a3 3 0 0 1 0 6M21 20v-2a4 4 0 0 0-4-4",
    calendar:"M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 15l2 2 5-4",
    clock:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2"
  };
  const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
  const section=(name,inside,extra="",cls="")=>`<section class="crm-block ${cls}"><header><h2>${name}</h2>${extra}</header>${inside}</section>`;
  const more=(target,label="查看全部")=>`<button class="text" data-view="${target}">${label} →</button>`;
  function notice(msg) {
    clearTimeout(timer);
    $("crm-status").textContent=msg;$("crm-status").hidden=false;
    timer=setTimeout(()=>$("crm-status").hidden=true,3200);
  }
  function sourcePreference(){
    const space=new URL(location.href).searchParams.get("crm_space");
    if(["local","demo"].includes(space))return space;
    try{return localStorage.getItem("xb-crm-workspace")==="local"?"local":"";}catch{return "";}
  }
  function route(target,index=0,push=true){
    view=target;filter=index;query="";offset=0;
    if(push){
      const link=new URL(location.href);
      link.searchParams.delete("poc");
      link.searchParams.delete("poc_code");
      if(view==="home")link.searchParams.delete("view");else link.searchParams.set("view",view);
      history.pushState({filter},"",link);
    }
    render();window.scrollTo(0,0);
  }
  window.addEventListener("popstate",e=>{
    const key=new URL(location.href).searchParams.get("view");
    if(data)route(Object.hasOwn(tabs,key)?key:"home",e.state?.filter||0,false);
  });
  function bindRows(rows) {
    people=new Map(rows.customers.map(c=>[c.id,{...c,history:[],visits:0}]));
    for(const r of rows.visits) {
      const c=people.get(r.customer);
      c.history.push(r);
      if(r.channel==="现场拜访")c.visits++;
    }
  }
  async function load(workspace=sourcePreference(),boot=false) {
    if(loading)return;
    loading=true;
    panel.setAttribute("aria-busy","true");
    const task=api("crm/workspace",{workspace});
    if(boot)XF.renderNav("sales.html",{meta:task});
    try {
      const previous=data?.workspace;
      data=await task;
      if(XF.compact)refs=await api("crm/references",{workspace:data.workspace}).catch(()=>null);
      bindRows(data);
      const demo=data.workspace==="demo", badge=$("nav-source");
      badge.textContent=demo?"客户 · 演示数据":"客户 · 本机台账";
      badge.classList.toggle("live-source",!demo);
      $("crm-source").innerHTML=`${demo?"演示数据 · 仅供试填":data.source==="csv"?"本机台账 · 外部客户名录":"本机台账 · 手工名录"}　${data.today}
        ${data.demo_available?`<button class="text" data-do="switch">切换至${demo?"本机台账":"演示数据"} ⇄</button>`:""}`;
      const old=previous===data.workspace ? office.value : "";
      office.innerHTML='<option value="">全部代表处</option>'+options([...new Set(data.customers.map(c=>c.office).filter(Boolean))].sort());
      office.value=old;if(office.selectedIndex<0)office.value="";
      $("crm-actions").hidden=$("crm-bar").hidden=false;
      for(const b of $("crm-actions").querySelectorAll("[data-do]"))b.disabled=!people.size&&b.dataset.do!=="customer";
      $("crm-info").textContent="按北京时间统计。现场拜访计入拜访次数，电话和线上会议只计入交流。提醒按计划日期排列，未来 7 天含今天。";
      partner=undefined;
      render();
      const snapshot=data;
      if(!XF.compact)api("crm/partners",{workspace:data.workspace}).then(r=>{if(data===snapshot)partner=r.summary;})
        .catch(()=>{if(data===snapshot)partner=false;})
        .finally(()=>{if(data===snapshot&&$("partner-summary"))$("partner-summary").innerHTML=summary();});
    }catch(e){
      data=null;
      $("crm-actions").hidden=true;
      $("crm-bar").hidden=false;
      $("crm-tabs").innerHTML=Object.entries(tabs).map(([k,label])=>
        `<a href="sales.html${k==="home"?"":"?view="+k}" ${view===k?'aria-current="page"':""}>${label}</a>`).join("");
      $("crm-source").textContent="未能读取销售台账";
      panel.innerHTML=empty(esc(e.message)+' <button data-do="retry">重新加载</button>');
    }finally{
      loading=false;panel.setAttribute("aria-busy","false");
      document.dispatchEvent(new Event("xf:ready"));
    }
  }
  function summary() {
    if(partner===undefined)return empty("正在读取伙伴汇总…");
    if(!partner)return empty(partner===false?"伙伴台账暂时不可用":'当前没有同来源的伙伴数据。<a href="sources.html#partner">核对台账</a>');
    const cells=[["在册伙伴",partner.total,"家"],["战核伙伴",partner.core,"家"],["近 90 天动作",partner.actions,"次"],["动作逾期或缺日期",partner.due,"家"]];
    return `<div class="partner-grid">${cells.map(([name,n,unit])=>`<div><small>${name}</small><strong>${n==null?"—":count(n)}</strong> ${unit}</div>`).join("")}</div>
      <small class="partner-note">主站伙伴台账 · 全量 · 截至 ${esc(partner.as_of)}${partner.actions==null?" · 待补动作":""}</small>`;
  }
  function stats(clients,plans,records) {
    const visits=onsite(records),n=new Set(records.map(r=>r.customer)).size;
    const due=plans.filter(c=>c.plan.days<0).length,now=plans.filter(c=>c.plan.days===0).length;
    const soon=plans.filter(c=>c.plan.days>=0&&c.plan.days<7).length;
    const tiles=[
      ["visits","现场拜访",visits.length,"次",span()+" · 共 "+records.length+" 次交流","visits",1],
      ["people","交流客户",n,"家",span()+" · 名录 "+clients.length+" 家","visits",0],
      ["calendar","未来 7 天待访",soon,"家","今天安排 "+now+" 家","plans",3],
      ["clock","逾期待访",due,"家",due?"最早计划于 "+shownDate(plans[0].plan.due):"没有逾期计划","plans",1]
    ];
    return `<section class="crm-metrics" aria-label="销售过程指标">${tiles.map(([k,title,n,unit,sub,target,f])=>
      `<button data-view="${target}" data-filter="${f}" class="${k}"><span>${icon(k)}${title}</span><strong>${count(n)}</strong> ${unit}<small>${sub}</small></button>`).join("")}</section>`;
  }
  function deadline(plan) {
    if(!plan)return '<span class="crm-faint">未安排</span>';
    const d=plan.days;
    const status=d<0?"逾期 "+(-d)+" 天":d===0?"今天":d===1?"明天":d+" 天后";
    return `<span class="deadline ${d<0?"over":d===0?"today":""}">${status}</span>`;
  }
  function planRows(rows) {
    if(!rows.length)return empty("当前范围内没有拜访计划");
    return rows.map(c=>{
      const p=c.plan;
      return `<div class="plan-row">
        <div class="due-date"><strong>${shownDate(p.due)}</strong>${deadline(p)}</div>
        <div>${host(c)}<p>${esc(p.contact)} · ${esc(p.purpose)}</p></div>
        <div class="row-actions">${button("plan",c,"调整","text")}${button("finish",c,"记拜访")}</div>
      </div>`;
    }).join("");
  }
  function recordsList(rows,profile=false) {
    if(!rows.length)return empty("当前范围内没有交流记录");
    return rows.map(r=>{
      const c=people.get(r.customer);
      return `<article class="visit-row"><div class="record-line">
        ${profile?"":host(c,false)}<span class="method">${r.channel}</span><span>${esc(r.contact)}</span>
        <time>${r.day}</time><button class="text" data-do="edit" data-id="${r.id}">编辑</button></div>
        ${XF.compact&&(r.deal||r.emp_id)?`<small>${esc([r.deal&&"商机 "+r.deal,r.emp_id&&"拜访人 "+(refs?.employees[r.emp_id]||"")+" "+r.emp_id].filter(Boolean).join(" · "))}</small>`:""}
        <p class="minutes">${esc(r.notes)}</p>${r.followup?`<p class="next">下一步　${esc(r.followup)}</p>`:""}</article>`;
    }).join("");
  }
  function chart(rows) {
    const n=+period.value || (rows.length?Math.ceil((Date.parse(data.today)-Date.parse(rows.at(-1).day))/86400000)+1:1);
    const step=Math.max(1,Math.ceil(n/14)),bars=[];
    for(let d=n;d>0;d-=step)bars.push({from:dayOffset(1-d),to:dayOffset(Math.min(0,step-d)),n:0});
    for(const r of onsite(rows)) {
      const i=Math.floor((Date.parse(r.day)-Date.parse(bars[0].from))/86400000/step);
      bars[i].n++;
    }
    const max=Math.max(1,...bars.map(b=>b.n));
    return `<div class="bars">${bars.map(b=>`<div title="${b.from} 至 ${b.to} · ${b.n} 次">
        <small>${b.n}</small><i style="height:${b.n/max*66+2}px"></i></div>`).join("")}</div>
      <div class="chart-label"><span>${shownDate(bars[0].from)}</span><span>${step===1?"每日":step+" 天一组"} · 次</span><span>今天</span></div>`;
  }
  function directory(rows) {
    return rows.map(c=>{
      const last=c.history[0];
      return `<div class="customer-row">
        <div>${host(c)}</div>
        <div><b>${c.visits}</b> 次拜访<small>共 ${c.history.length} 次交流</small></div>
        <div>${last?esc(last.contact):"尚未交流"}<small>${last?"最近交流 "+last.day:""}</small></div>
        <div>${deadline(c.plan)}<small>${c.plan?.due||""}</small></div>
        <div class="row-actions">${button("plan",c,c.plan?"调整计划":"安排拜访","text")}${button("visit",c,"记拜访")}</div>
      </div>`;
    }).join("")||empty("没有匹配的客户");
  }
  function items() {
    const clients=[...people.values()].filter(c=>!office.value||c.office===office.value);
    const plans=clients.filter(c=>c.plan).sort((a,b)=>a.plan.days-b.plan.days);
    const records=periodVisits(data.visits.filter(r=>!office.value||people.get(r.customer).office===office.value));
    return {clients,plans,records};
  }
  function list() {
    const {clients,plans,records}=items();
    const match=(c,...fields)=>[c.name,c.code,c.office,...fields].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase()));
    let rows,draw;
    if(view==="plans"){
      rows=plans.filter(c=>{
        const p=c.plan,d=p.days;
        return [true,d<0,d===0,d>=0&&d<7,d>=7][filter]&&match(c,p.contact,p.purpose);
      });
      draw=planRows;
    }else if(view==="visits"){
      rows=records.filter(r=>(!filter||r.channel===filters.visits[filter])&&match(people.get(r.customer),r.contact,r.notes,r.followup,r.deal,r.emp_id,refs?.employees[r.emp_id]));
      draw=recordsList;
    }else{
      rows=clients.filter(c=>[true,!!c.plan,!c.plan,!c.history.length][filter]&&match(c,c.plan?.contact,...c.history.map(r=>r.contact)));
      rows.sort((a,b)=>(b.history[0]?.day||"").localeCompare(a.history[0]?.day||"")||a.name.localeCompare(b.name,"zh-CN"));
      draw=directory;
    }
    if(offset>=rows.length)offset=0;
    $("crm-count").textContent=view==="visits"?`共 ${rows.length} 次交流 · 现场拜访 ${onsite(rows).length} 次`:`共 ${rows.length} 家`;
    $("crm-list").innerHTML=draw(rows.slice(offset,offset+size));
    $("crm-pages").innerHTML=rows.length<=size?"":`<button data-do="prev" ${offset?"":"disabled"}>上一页</button>
      ${offset/size+1} / ${Math.ceil(rows.length/size)} <button data-do="next" ${offset+size<rows.length?"":"disabled"}>下一页</button>`;
  }
  function render() {
    const menu=document.querySelector('.nav-group[data-group="sales"]');
    const href=view==="home"?"sales.html":"sales.html?view="+view;
    menu.querySelector(".nav-cur").textContent=tabs[view];
    for(const link of menu.querySelectorAll(".nav-drop a")){
      const current=link.getAttribute("href")===href;
      link.classList.toggle("on",current);
      if(current)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");
    }
    $("crm-tabs").innerHTML=Object.entries(tabs).map(([k,label])=>
      `<button data-view="${k}" ${view===k?'aria-current="page"':""}>${label}</button>`).join("");
    period.hidden=!["home","visits"].includes(view);
    if(view==="poc"){
      $("crm-info").textContent="按代表处查看 POC 项目。预算和商机金额按机会点去重，投入按项目统计，复测计入任务历史。";
      XF.poc.render({panel,data,refs,people,office:office.value,dialog,popup,load,notice,recordsList});
      return;
    }
    if(view==="discovery"){
      $("crm-info").textContent="按当前代表处的全部关联记录计算。成交和失单由人工登记，未关联商机的交流不参加成交分析。";
      XF.deals.render({panel,data,refs,people,office:office.value,dialog,popup,load,notice,recordsList});
      return;
    }
    $("crm-info").textContent="按北京时间统计。现场拜访计入拜访次数，电话和线上会议只计入交流。提醒按计划日期排列，未来 7 天含今天。";
    const partnerCard=!XF.compact&&view==="home"?section("伙伴运营概况",`<div id="partner-summary">${summary()}</div>`,'<a href="pt-cockpit.html">伙伴经营 ↗</a>','partner-summary'):"";
    if(!people.size){
      panel.innerHTML=empty('本机客户名录为空。先新增客户，就可以安排拜访、记录交流。<br><button class="primary" data-do="customer">新增客户</button>')+partnerCard;
    }else if(view==="home"){
      const {clients,plans,records}=items();
      const recent=plans.filter(c=>c.plan.days<7);
      panel.innerHTML=stats(clients,plans,records)+`<div class="crm-grid">
        <div class="crm-stack">
          ${section("近期拜访提醒",recent.length?planRows(recent.slice(0,5)):empty("暂无逾期或未来 7 天的计划"),more("plans",recent.length>5?`另有 ${recent.length-5} 家`:"全部计划"))}
          ${section("最近交流纪要",recordsList(records.slice(0,4)),more("visits","拜访记录"))}
        </div>
        <aside class="crm-stack">
          ${partnerCard}
          ${section("拜访趋势",chart(records),`<small>${span()} · 现场拜访</small>`)}
          ${section("交流方式",data.channels.map(k=>{
            const n=records.filter(r=>r.channel===k).length;
            return `<div class="mix"><span>${k}</span><div><i style="width:${100*n/(records.length||1)}%"></i></div><b>${n} 次</b></div>`;
          }).join(""),`<small>${span()}</small>`)}
        </aside></div>`;
    }else{
      panel.innerHTML=section({visits:"拜访记录与交流纪要",plans:"客户拜访计划",customers:"客户跟进情况"}[view],
        `<div class="list-filters"><input type="search" id="crm-search" maxlength="120" value="${esc(query)}" aria-label="搜索客户和交流" placeholder="${view==="visits"?"客户、联系人或纪要":"客户名称、编码或联系人"}">
          <select id="crm-filter" aria-label="筛选列表">${options(filters[view])}</select></div>
        <div id="crm-list"></div><footer id="crm-pages"></footer>`,(view==="visits"&&XF.compact?more("discovery","分析关联"):"")+'<small id="crm-count"></small>');
      $("crm-filter").selectedIndex=filter;
      $("crm-filter").onchange=e=>{filter=e.target.selectedIndex;offset=0;list();};
      $("crm-search").oninput=e=>{query=e.target.value;offset=0;list();};
      list();
    }
  }

  function dialog(title,contents) {
    popup.innerHTML=`<header><h2 id="crm-title">${esc(title)}</h2><button class="text" data-do="close" aria-label="关闭">×</button></header>${contents}`;
    if(!popup.open)popup.showModal();
    popup.scrollTop=0;
  }
  function profile(c) {
    dialog(c.name,`<div class="crm-profile">
      <small>${esc(identity(c))}</small>
      <h3>累计 ${c.visits} 次现场拜访 · 共 ${c.history.length} 次交流</h3>
      ${c.plan?`<p>${deadline(c.plan)}　${c.plan.due}　${esc(c.plan.contact)}<br>${esc(c.plan.purpose)}</p>`:"<p>暂未安排下次拜访</p>"}
      <div class="row-actions">${button("plan",c,c.plan?"调整计划":"安排拜访")}${button("visit",c,"记拜访","primary")}</div>
      <h3>交流纪要</h3>${recordsList(c.history,true)}
    </div>`);
  }
  function edit(kind,c,record) {
    const newCustomer=kind==="customer",plan=kind==="plan",visit=!newCustomer&&!plan;
    const action=newCustomer?"customer":plan?"plan":"visit";
    const title=newCustomer?"新增客户":plan?(c?.plan?"调整拜访计划":"安排拜访"):record?"编辑交流纪要":"记拜访";
    const choice=c?`<b>${esc(c.name)}</b> <small>${esc(identity(c))}</small>`:`<label>客户
      <select name="customer" required><option value="">选择客户</option>
      ${[...people.values()].sort((a,b)=>a.name.localeCompare(b.name,"zh-CN")).map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${esc(identity(p))}</option>`).join("")}</select></label>`;
    dialog(title,`<form id="crm-form" autocomplete="off">
      <small>${data.workspace==="demo"?"演示台账 · 请只填写虚构资料":"本机台账 · 当前工作区共享"}</small>
      ${newCustomer?`<label>客户名称<input name="name" required maxlength="120" autofocus></label>
        <label>代表处（选填）<input name="office" maxlength="60" value="${esc(office.value)}"></label>`:
        `${choice}<div id="plan-status"></div>
        <div class="crm-pair"><label>客户联系人<input name="contact" required maxlength="80" value="${esc(record?.contact)}"></label>
        ${plan?`<label>计划拜访日期<input name="due" type="date" min="${data.today}" required></label>`:
          `<label>交流日期<input name="day" type="date" min="1900-01-01" max="${data.today}" value="${record?.day||data.today}" required></label>`}</div>
        ${plan?`<label>拜访事项<textarea name="purpose" required maxlength="400" rows="3" placeholder="本次要确认什么？"></textarea></label>`:
          `<label>交流方式<select name="channel">${options(data.channels)}</select></label>
          ${XF.compact&&refs?'<div class="crm-pair"><label>我方人员<select name="emp_id"></select></label><label>关联商机<select name="deal"></select></label></div><small>在「交流关联发现」中建商机。人员仅列同来源台账，未匹配时可先留空。</small>':""}
          <label>交流纪要<textarea name="notes" rows="4" required maxlength="3000" placeholder="客户需求、讨论结论和待确认事项">${esc(record?.notes)}</textarea></label>
          <label>下一步<textarea name="followup" rows="2" maxlength="400" placeholder="跟进事项（选填）">${esc(record?.followup)}</textarea></label>
          ${record?"":`<label class="check" hidden><input name="complete" type="checkbox">本次已完成原拜访计划</label>
             <label>下次拜访（选填）<input type="date" name="due" min="${data.today}"></label>
             <small>填入日期会以“下一步”安排下次拜访，替换该客户原计划。</small>`}`}`}
      <div id="crm-error" role="alert"></div>
      <footer>${plan?'<button type="button" id="cancel-plan" class="text" hidden>取消计划</button>':""}
        <button type="button" data-do="close">返回</button><button class="primary" type="submit">${plan?"保存计划":newCustomer?"保存客户":"保存记录"}</button></footer>
    </form>`);
    const form=$("crm-form"),el=form.elements;
    const current=()=>c||people.get(el.customer?.value);
    function links(){
      if(!el.emp_id)return;
      const staff=Object.entries(refs.employees).map(([k,v])=>[k,v+" · "+k]);
      if(record?.emp_id&&!Object.hasOwn(refs.employees,record.emp_id))staff.unshift([record.emp_id,record.emp_id+" · 原工号"]);
      const deals=data.deals.filter(d=>d.customer===current()?.id).map(d=>[d.code,d.code+" · "+d.product]);
      const choices=items=>'<option value="">未关联</option>'+items.map(([k,v])=>`<option value="${esc(k)}">${esc(v)}</option>`).join("");
      el.emp_id.innerHTML=choices(staff);el.deal.innerHTML=choices(deals);
      el.emp_id.value=record?.emp_id||"";el.deal.value=record?.deal||"";
    }
    function checkCompletion() {
      if(!el.complete)return;
      const enabled=!!current()?.plan&&el.channel.value==="现场拜访";
      el.complete.closest("label").hidden=!enabled;
      if(!enabled)el.complete.checked=false;
    }
    function populate() {
      links();
      const customer=current(),p=customer?.plan;
      $("plan-status").textContent=p?`当前计划　${p.due} · ${p.contact} · ${p.purpose}`:"";
      el.contact.value=p?.contact||customer?.history[0]?.contact||"";
      if(plan){
        el.due.value=p&&p.days>=0?p.due:"";
        el.purpose.value=p?.purpose||"";
        $("cancel-plan").hidden=!p;
      }else{
        el.complete.checked=kind==="finish";
        checkCompletion();
      }
    }
    if(!newCustomer&&!record)populate();
    if(record){el.channel.value=record.channel;links();}
    if(el.customer)el.customer.onchange=populate;
    if(visit&&!record){
      el.channel.onchange=checkCompletion;
      el.day.oninput=()=>{if(el.day.value!==data.today)el.complete.checked=false;};
      el.due.oninput=()=>{el.followup.required=!!el.due.value;};
    }
    let pending=false;
    async function save(type) {
      if(pending)return;
      const payload=Object.fromEntries(new FormData(form));
      if(!newCustomer)payload.customer=current().id;
      if(record)payload.id=record.id;
      if(el.emp_id)payload.hr_base=refs.hr_base;
      if(record&&el.emp_id&&(payload.emp_id!==record.emp_id||payload.deal!==record.deal)){
        if(!confirm("修改人员或商机归属会改变个人拜访和成交分析，确认保存？"))return;
        payload.confirmed=true;
      }
      if(el.complete)payload.complete=el.complete.checked;
      payload.revision=data.revision;
      payload.workspace=data.workspace;
      pending=true;
      form.querySelectorAll("button").forEach(b=>b.disabled=true);
      try{
        const result=await post("crm/"+type,payload);
        popup.close();
        query="";offset=0;filter=0;
        if(office.value&&newCustomer&&office.value!==payload.office)office.value="";
        await load(data.workspace);
        if(!data)return;
        if(newCustomer&&people.has(result.customer))profile(people.get(result.customer));
        notice(({customer:"已新增客户",plan:"已保存拜访计划",cancel:"已取消拜访计划",visit:"已保存交流纪要"})[type]);
      }catch(e){
        $("crm-error").textContent=e.message;
        form.querySelectorAll("button").forEach(b=>b.disabled=false);
      }finally{pending=false;}
    }
    if(plan)$("cancel-plan").onclick=()=>{
      if(confirm("取消该客户的拜访计划？已保存的交流纪要会保留。"))save("cancel");
    };
    form.onsubmit=e=>{e.preventDefault();save(action);};
  }
  function click(e) {
    const b=e.target.closest("button");
    if(!b||loading)return;
    if(b.dataset.view){route(b.dataset.view,Number(b.dataset.filter||0));return;}
    const key=b.dataset.do,c=people?.get(b.dataset.key);
    if(key==="close"){popup.close();return;}
    if(key==="retry"){load();return;}
    if(key==="switch"){
      const space=data.workspace==="demo"?"local":"demo";
      const url=new URL(location.href);
      url.searchParams.delete("crm_space");url.searchParams.delete("poc_code");
      history.replaceState(history.state,"",url);
      try{localStorage.setItem("xb-crm-workspace",space);}catch{}
      query="";offset=0;filter=0;
      load(space);return;
    }
    if(key==="prev"||key==="next"){
      offset+=key==="next"?size:-size;list();$("crm-bar").scrollIntoView({block:"center"});return;
    }
    if(key==="profile")profile(c);
    if(["customer","plan","visit","finish"].includes(key))edit(key,c);
    if(key==="edit"){
      const r=data.visits.find(v=>v.id===Number(b.dataset.id));
      edit(key,people.get(r.customer),r);
    }
  }
  $("main").onclick=popup.onclick=click;
  popup.addEventListener("cancel",e=>{if(popup.querySelector("button[type=submit]:disabled"))e.preventDefault();});
  period.onchange=office.onchange=()=>{offset=0;render();};
  XF.agent.register("sales.html",{getState:()=>({view})});
  window.addEventListener("pageshow",e=>{if(e.persisted&&!popup.open)load();});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!popup.open&&data)load();});
  load(sourcePreference(),true);
})();
