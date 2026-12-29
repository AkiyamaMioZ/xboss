/* The editor and the batch uploader use the same server-issued preview. */
(() => {
  "use strict";
  if(!XF.compact)return;
  const {esc,post}=XF;
  const cash=n=>n==null?"待补":(n/100).toLocaleString("zh-CN",{maximumFractionDigits:2})+" 元";
  const option=(k,v,selected)=>`<option value="${esc(k)}" ${selected===k?"selected":""}>${esc(v)}</option>`;
  function preview(p){
    return `<div class="poc-confirm"><strong>待确认 ${p.items.length} 条 · 重复跳过 ${p.skipped.length} 条</strong>
      ${p.items.map(item=>`<details ${p.items.length===1?"open":""}><summary>${esc(item.code)} · ${esc(item.customer)} · ${esc(item.deal)} · ${item.stage}</summary>
        <p>预计投入 ${cash(item.planned)}　已填实际 ${cash(item.actual)} ${item.unreported?" · "+item.unreported+" 项实际未填":""}</p>
        ${item.economics?`<p>商机累计预计投入 ${cash(item.economics.total)}　预计毛利 ${cash(item.economics.gross)}　按人工概率测算的增量收益 <strong class="${item.economics.gain<0?"pc-warn":""}">${cash(item.economics.gain)}</strong></p>`:""}
        ${item.peers?`<p class="pc-warn">共用字段变更还会影响同商机的另外 ${item.peers} 轮 POC。</p>`:""}
        ${item.flags.length?`<p class="pc-warn">${item.flags.join(" · ")}</p>`:""}
        <div class="pc-diff"><b>字段</b><b>原值</b><b>新值</b>
        ${item.changes.map(row=>row.map(v=>`<span>${esc(v||"—")}</span>`).join("")).join("")}</div>
      </details>`).join("")}</div>`;
  }

  function edit(ctx, saved, initialDeal){
    const {dialog,popup,refs,data,office,people,results,notice,load}=ctx;
    const {schema,labels,records}=results;
    const deals=data.deals.filter(d=>!office||people.get(d.customer).office===office);
    const current=saved?.run.deal||initialDeal||"";
    const choices=deals.map(d=>option(d.code,people.get(d.customer).name+" · "+d.code+" · "+d.product,current));
    function field(section,key,value=""){
      const [label,kind]=schema[section][key];
      const required=["title","code","request","metric","name","plan","rate"].includes(key);
      let control;
      if(kind==="employee"||Array.isArray(kind)){
        const list=kind==="employee"?[["","未指定"],...Object.entries(refs.employees).map(([k,v])=>[k,v+" · "+k])]:kind.map(s=>[s,s]);
        if(value&&!list.some(([k])=>k===value))list.push([value,value+" · 待核对"]);
        control=`<select name="${key}">${list.map(([k,v])=>option(k,v,value)).join("")}</select>`;
      }else if(kind==="memo"){
        control=`<textarea rows="2" name="${key}" maxlength="1000">${esc(value)}</textarea>`;
      }else{
        const number=["qty","money","percent"].includes(kind);
        const attr=number?'type="number" min="0" step="0.01" inputmode="decimal" '+(kind==="percent"?'max="100"':""):
          kind==="date"?'type="date"':'type="text" maxlength="'+(key==="code"?64:240)+'"';
        control=`<input name="${key}" ${attr} ${required?"required":""} ${key==="code"&&saved?"readonly":""} value="${esc(value)}">`;
      }
      return `<label class="${kind==="memo"?"pc-wide":""}">${esc(label)}${required?" *":""}${control}</label>`;
    }
    const fields=(g,keys,o=saved?.[g]||{})=>keys.map(k=>field(g,k,o[k])).join("");
    const line=(g,o={})=>`<div class="pc-line pc-grid" data-line="${g}">${fields(g,Object.keys(schema[g]),o)}
      <button type="button" class="text pc-remove">移除此行</button></div>`;
    const hints={resources:"人力按人天、设备按台天计。差旅等按笔填，单价为该笔费用。未发生留空，零成本填 0。",
      supports:"登记需要哪一方在何时提供什么支持。", tests:"明确双方认可的条件和标准。证据仅保存编号或路径。"};
    const sections=Object.keys(labels).map(g=>`<details class="pc-group" data-group="${g}"><summary>${labels[g]} <small></small></summary>
       <small>${hints[g]}</small><div class="pc-lines">${(saved?.[g]||[]).map(o=>line(g,o)).join("")}</div>
       <button type="button" data-add="${g}">＋ 添加${g==="resources"?"资源":g==="supports"?"支持":"验证指标"}</button></details>`).join("");
    dialog(saved?"核对 POC · "+saved.run.code:"新建 POC",`<form id="crm-form" class="poc-editor" autocomplete="off">
      <div id="pc-input">
        <div class="pc-grid"><label class="pc-wide">客户与商机 *<select name="deal" required ${saved?"disabled":""}>
          <option value="">请选已有商机</option>${choices.join("")}</select></label>
          <small id="pc-client" class="pc-wide"></small>
          ${saved?.flags.length?`<small class="pc-wide pc-warn">上次记录待核查　${saved.flags.map(esc).join(" · ")}</small>`:""}
          ${fields("run",["code","title","stage","decision","start","end","reason"])}</div>
        <details class="pc-group" open><summary>商业价值与客户决策</summary><small id="pc-shared"></small><div id="pc-commercial" class="pc-grid"></div></details>
        <details class="pc-group"><summary>客户预算与时间窗</summary><div id="pc-budget" class="pc-grid"></div></details>
        ${sections}
        <details class="pc-group"><summary>技术结果与资源释放</summary><div class="pc-grid">
          ${fields("run",["result","finished","accepted","release","next"])}</div>
          <small>成交或失单由「登记结果」管理。实际合同金额及失单原因随商机结果开放。</small></details>
      </div>
      <div id="pc-check" hidden></div>
      <footer><div id="crm-error" role="alert"></div><button type="button" id="pc-back">取消</button><button class="primary" type="submit">核对变更</button></footer></form>`);
    const form=popup.querySelector("form"), $=s=>form.querySelector(s), select=$("[name=deal]");
    const submit=$('[type=submit]'), inputs=$("#pc-input"),check=$("#pc-check"),back=$("#pc-back");
    let token="",pending=false;
    function syncDeal(){
      const d=deals.find(d=>d.code===select.value);
      const shared=records.find(o=>o.run.deal===select.value)?.terms;
      const locked=shared&&!saved;
      $("#pc-client").textContent=d?[people.get(d.customer).office,d.product,refs.partners[d.partner],{open:"跟进中",won:"已成交",lost:"已失单"}[d.outcome],d.contract].filter(Boolean).join(" · "):"一笔商机允许多轮验证，保存后不可改绑。";
      $("#pc-shared").textContent=locked?"沿用现有商机资料，修改请先编辑原 POC。":"以下商业条件与预算由同一商机的所有 POC 共用。成交概率为人工假设。";
      const keys=["owner","sales","amount","margin","before","after","competitor","technical","buyer","impact","need"];
      if(d?.outcome==="won")keys.push("won_amount");
      if(d?.outcome==="lost")keys.push("loss");
      $("#pc-commercial").innerHTML=fields("terms",keys,shared||{});
      $("#pc-budget").innerHTML=fields("terms",["budget","funding","approval","funded","expires","bid","window","deadline","sign"],shared||{});
      for(const e of form.querySelectorAll("#pc-budget [name],#pc-commercial [name]"))e.disabled=!!locked;
      const owner=$("[name=owner]"),sales=$("[name=sales]");
      owner.onchange=()=>{if(owner.value)sales.value="";sales.disabled=!!locked||!!owner.value;};
      owner.onchange();
    }
    select.onchange=syncDeal;syncDeal();
    const counters=()=>form.querySelectorAll("[data-group]").forEach(el=>el.querySelector("summary small").textContent=el.querySelectorAll(".pc-line").length+" 项");
    counters();
    form.addEventListener("click",e=>{
      const group=e.target.dataset.add;
      if(group){
        const box=e.target.previousElementSibling;
        box.insertAdjacentHTML("beforeend",line(group));
        box.lastElementChild.querySelector("[name]").focus();counters();
      }
      if(e.target.classList.contains("pc-remove")){e.target.closest(".pc-line").remove();counters();}
    });
    form.addEventListener("invalid",e=>{const group=e.target.closest("details");if(group)group.open=true;},true);
    const read=(root,g)=>Object.fromEntries(Object.keys(schema[g]).map(k=>[k,root.querySelector('[name="'+k+'"]')?.value||""]));
    const request={workspace:data.workspace,revision:data.revision};
    back.onclick=()=>{
      if(!check.hidden){
        inputs.hidden=false;check.hidden=true;token="";back.textContent="取消";submit.textContent="核对变更";
        $("#crm-error").textContent="";return;
      }
      popup.close();
    };
    form.onsubmit=async e=>{
      e.preventDefault();if(pending)return;
      pending=submit.disabled=back.disabled=true;$("#crm-error").textContent="";
      try{
        if(token){
          await post("crm/poc/commit",{...request,token,confirmed:true});
          ctx.panel.replaceChildren();popup.close();await load(data.workspace);notice("POC 已保存");return;
        }
        const record={run:read(form,"run"),terms:read(form,"terms")};
        for(const g of Object.keys(labels))record[g]=Array.from(form.querySelectorAll('[data-line="'+g+'"]'),el=>read(el,g));
        const p=await post("crm/poc/preview",{...request,record,edit:!!saved,hr_base:refs.hr_base});
        if(!form.isConnected||!popup.open)return;
        if(!p.token){$("#crm-error").textContent="内容没有变化";return;}
        token=p.token;
        inputs.hidden=true;check.hidden=false;check.innerHTML=preview(p);popup.scrollTop=0;
        back.textContent="返回修改";submit.textContent="确认并保存";
      }catch(err){$("#crm-error").textContent=err.message;}
      finally{pending=submit.disabled=back.disabled=false;}
    };
  }
  XF.pocForm={edit,preview};
})();
