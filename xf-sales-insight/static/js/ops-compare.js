/* 同一批经营数据中的两种对照，联看同月的信号，逐月跟踪同一业务对象。 */
(() => {
  "use strict";
  const O=XF.ops,R=O.records;
  const {esc,icon,month,scope}=O;
  const changeNames={new:"本月新增",ongoing:"两月均触发",clear:"本月未再触发"};
  const link=(feed,extra)=>esc(O.link({...scope(feed),...extra}));
  const title=(f,k)=>f.questions.find(q=>q.id===k)?.title||"";
  function strip(r) {
    if(!r)return "";
    const lead=r.lead;
    if(!lead)return `<div class="change-strip"><div class="change-lead">
      <strong>${icon("clock")} 相邻月对照</strong><span>可比对象两期均未触发这项预警。</span></div>
      <small>${esc(r.rule)} ${esc(r.coverage)}</small></div>`;
    return `<div class="change-strip">
      <div class="change-lead"><strong>${icon("clock")} 逐${{projects:"项",receivables:"笔",ledger:"家"}[r.source]}对照</strong>
        <span>${esc(lead.key)}　${esc(lead.before)} → ${esc(lead.after)}</span>
        <button data-do="changes" class="text-link">查看全部 ${icon("right")}</button></div>
      <div class="change-figures">${Object.entries(changeNames).map(([k,label])=>
        `<button data-do="changes" data-state="${k}" class="count-${k}" ${r.counts[k]?"":"disabled"}>
        ${label}<b>${r.counts[k]}</b></button>`).join("")}</div>
      <small>${esc(r.rule)} ${esc(r.coverage)}</small>
    </div>`;
  }
  function open(feed,q,initial="") {
    const panel=R.open("逐月预警对照",q.title,"record-dialog change-dialog");
    panel.innerHTML=`<div class="evidence-brief"></div>
      <div class="record-tools"><div class="record-tabs">${Object.entries({"":"全部",...changeNames}).map(([k,v])=>
        `<button type="button" data-state="${k}">${v}</button>`).join("")}</div>
      <a class="op-button record-export" download hidden>${icon("download")} 导出筛选结果</a></div>
      <div class="record-query"><label>${icon("search")}<input type="search" placeholder="筛选代表处或编号" aria-label="筛选代表处或编号" maxlength="180"></label></div>
      <section aria-live="polite"></section>`;
    const input=panel.querySelector("input"),down=panel.querySelector(".record-export"),out=panel.querySelector("section");
    let state=initial, request=0, timer, data;
    async function render(offset=0) {
      if(!panel.isConnected)return;
      const rid=++request, limit=25;
      const params={...scope(feed),id:q.id,state,q:input.value.trim()};
      down.hidden=true;
      panel.querySelectorAll("[data-state]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.state===state)));
      try {
        const r=await O.get("changes",{...params,offset,limit});
        if(!panel.isConnected || rid!==request)return;
        data=r;
        panel.querySelector(".evidence-brief").innerHTML=`<b>判断条件</b> ${esc(r.rule)}
          <small>${esc(r.coverage)} “未再触发”仅表示本月未达到该条件，业务是否解决需另行确认。</small>`;
        down.href="/api/ops/changes.csv?"+new URLSearchParams(params);
        down.hidden=!r.count;
        const office=r.source!=="ledger";
        const columns=["变化",r.keyLabel,...(office?["代表处"]:[]),month(r.previous),month(feed.period)];
        out.innerHTML=r.count?`<div class="op-scroll" tabindex="0" aria-label="相邻月份对照，可横向滚动"><table class="op-table">
          ${R.header(columns)}<tbody>${r.rows.map((row,i)=>`<tr>
            <td><span class="count-${row.state}">${changeNames[row.state]}</span></td>
            <td><button class="row-link" data-index="${i}">${esc(row.key)} ${icon("up")}</button></td>
            ${office?"<td>"+esc(row.office)+"</td>":""}
            <td>${esc(row.before)}</td><td>${esc(row.after)}</td></tr>`).join("")}
          </tbody></table></div>${R.turn(r,limit)}`:'<div class="op-empty">当前筛选范围内没有相符的变化。</div>';
      }catch(e){if(rid===request)out.innerHTML=R.alertText(e);}
    }
    panel.onclick=e=>{
      const b=e.target.closest("button");
      if(!b)return;
      clearTimeout(timer);
      if(b.dataset.state!=null){state=b.dataset.state;render();}
      if(b.dataset.offset!=null)render(+b.dataset.offset);
      if(b.dataset.index!=null && data){
        const row=data.rows[+b.dataset.index];
        R.entity({...feed,office:row.office},data.source,row.key);
      }
    };
    input.oninput=()=>{clearTimeout(timer);request++;down.hidden=true;timer=setTimeout(render,180);};
    render();
  }
  async function links(host,feed,selected="") {
    const slot=document.createElement("section");slot.className="joint-view";
    host.replaceChildren(slot);
    slot.innerHTML='<div class="op-loading">正在逐家核对两项条件…</div>';
    try {
      const r=await O.get("linked",scope(feed));
      if(!slot.isConnected)return;
      const pairs=r.cases.filter(a=>!selected||a.key===selected);
      const active=r.cases.filter(a=>a.count).length;
      const all=`<a data-route="" class="text-link" href="${link(feed,{mode:"links"})}">查看全部组合 ${icon("right")}</a>`;
      pairs.sort((a,b)=>b.count-a.count||b.comparable-a.comparable);
      const cards=pairs.map(a=>{
        const coded=a.next==="ar_projects";
        const question=`<a data-route="" class="joint-title" href="${link(feed,{mode:"links",source:a.key})}">${esc(a.question)} ${icon("up")}</a>`;
        return `<article class="joint-card op-panel ${a.count?"hit":"none"}">
          <div class="joint-cap"><span>${icon(coded?"project":"link")} ${coded?"固定码关联":"同月 · 同代表处"}</span>
          <span>${a.comparable?`<b>${a.count} 家同时触发</b> · ${a.comparable} 家可比`:"暂无可比数据"}</span></div>
          <h3>${selected?esc(a.question):question}</h3>
          <p>${esc(a.check)}</p>
          <div class="joint-matches">${a.matches.map(p=>`<a data-route="${a.first}" data-also="${a.next}" href="${link(feed,{id:a.first,also:a.next,office:p.office})}">
              <strong>${esc(p.office)} ${icon("right")}</strong>
              <span>${p.facts.map(x=>`<span>${O.emphasize(x.headline)}</span>`).join("")}</span></a>`).join("")}
          ${a.count?"":`<div class="joint-empty">${a.comparable?"未发现同时满足两项条件的代表处。":"没有两项均可计算的代表处，到下方任一问题核对口径和缺失字段。"}</div>`}</div>
          <footer>${[a.first,a.next].map(id=>`<a class="text-link" data-route="${id}" href="${link(feed,{id})}">${esc(title(feed,id))} ${icon("right")}</a>`).join("")}</footer></article>`;
      }).join("");
      slot.innerHTML=`<div class="joint-intro"><div class="sub-heading"><h2>${selected?"核对两项条件":"关联发现"}</h2>${selected?all:`<span>${active} / ${pairs.length} 组有发现</span>`}</div>
        <p class="quiet">${month(r.period)}共核对 ${r.count} 家代表处。只比较两项都有数据的代表处，同期出现的信号仍需分别核实原因。</p></div>
        <div class="joint-list ${selected?"one":""}">${cards||R.alertText("未找到这组关联问题。")}</div>`;
    }catch(e){slot.innerHTML=R.alertText(e);}
  }
  O.compare={strip,open,links};
})();
