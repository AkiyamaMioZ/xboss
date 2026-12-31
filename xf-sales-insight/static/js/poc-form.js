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
        ${item.peers?`<p class="pc-warn">共用字段变更还会影响同商机的另外 ${item.peers} 个项目。</p>`:""}
        ${item.affected?.length?`<p class="pc-warn">客户等级、行业或区域变更会同步到其他机会点的项目　${item.affected.map(esc).join("、")}</p>`:""}
        ${item.flags.length?`<p class="pc-warn">${item.flags.map(esc).join(" · ")}</p>`:""}
        ${item.survey?.findings.length?`<details><summary>调研核查 · ${item.survey.findings.length} 项</summary>
          ${item.survey.findings.map(f=>`<p><b>${esc(f.title)}</b>　${esc(f.note)}</p>`).join("")}</details>`:""}
        <div class="pc-diff"><b>字段</b><b>原值</b><b>新值</b>
        ${item.changes.map(row=>row.map(v=>`<span>${esc(v||"—")}</span>`).join("")).join("")}</div>
      </details>`).join("")}</div>`;
  }

  function edit(ctx, saved, initialDeal, first="project", action=""){
    const {dialog,popup,refs,data,office,people,results,notice,load}=ctx;
    const {schema,labels,records}=results;
    const deals=data.deals.filter(d=>!office||people.get(d.customer).office===office);
    const current=saved?.run.deal||initialDeal||"";
    const choices=deals.map(d=>option(d.code,people.get(d.customer).name+" · "+d.code+" · "+d.product,current));
    function field(section,key,value=""){
      const [label,kind]=schema[section][key];
      const required=["title","code","request","metric","name","plan","rate","scene","vendor","device","task_id","task_name","target","task_ref","tested_on","observed","operator"].includes(key);
      if(kind==="types")return `<fieldset class="pc-wide pc-types"><legend>测试类别 · 可多选</legend>
        ${results.categories.map(c=>`<label><input type="checkbox" data-category value="${esc(c)}" ${value.split("、").includes(c)?"checked":""}>${esc(c)}</label>`).join("")}</fieldset>`;
      let control;
      if(key==="task_ref"||key==="target_scene"){
        control=`<select name="${key}" ${required?"required":""} data-ref="${esc(value)}"></select>`;
      }else if(kind==="employee"||Array.isArray(kind)){
        const list=kind==="employee"?[["","未指定"],...Object.entries(refs.employees).map(([k,v])=>[k,v+" · "+k])]:kind.map(s=>[s,s]);
        if(value&&!list.some(([k])=>k===value))list.push([value,value+" · 待核对"]);
        control=`<select name="${key}">${list.map(([k,v])=>option(k,v,value)).join("")}</select>`;
      }else if(kind==="memo"){
        control=`<textarea rows="2" name="${key}" maxlength="1000" ${required?"required":""}>${esc(value)}</textarea>`;
      }else{
        const number=["qty","money","percent","metric"].includes(kind);
        const attr=kind==="positive"?'type="number" min="1" max="999999999" step="1" inputmode="numeric"':
          number?'type="number" min="'+(kind==="metric"&&!["actual_speed","throughput"].includes(key)?"0.01":"0")+'" step="0.01" inputmode="decimal" '+(kind==="percent"?'max="100"':""):
          kind==="date"?'type="date"':'type="text" maxlength="'+(key==="code"?64:240)+'"';
        control=`<input name="${key}" ${attr} ${required?"required":""} ${key==="code"&&saved?"readonly":""} value="${esc(value)}">`;
      }
      return `<label class="${kind==="memo"?"pc-wide":""}" data-field="${key}">${esc(label)}${required?" *":""}${control}</label>`;
    }
    const fields=(g,keys,o=saved?.[g]||{})=>keys.map(k=>field(g,k,o[k])).join("");
    const actual=["measured","actual_ttft","actual_speed","actual_quality","matched","basis"];
    const seq=g=>{
      const ids=new Set(Array.from(form.querySelectorAll('[name="'+(g==="tasks"?"task_id":"scene_id")+'"]'),i=>i.value));
      const prefix=g==="tasks"?"T":"S";
      let n=1;while(ids.has(prefix+n))n++;
      return prefix+n;
    };
    function line(g,o){
      if(!o)o=g==="tasks"?{task_id:seq(g)}:g==="scenes"?{scene_id:seq(g)}:g==="attempts"?{tested_on:data.today}:{};
      let keys=Object.keys(schema[g]);
      if(g==="scenes")keys=keys.filter(k=>!actual.includes(k));
      if(g==="resources")keys=["kind","name","emp","origin","from_day","to_day","returned","plan","rate","used","price"];
      const recorded=g==="tasks"&&saved?.attempts.some(a=>a.task_ref===o.task_id);
      const lockedScene=g==="scenes"&&o.scene_id&&saved?.tasks.some(t=>t.target_scene===o.scene_id&&saved.attempts.some(a=>a.task_ref===t.task_id));
      return `<div class="pc-line pc-grid" data-line="${g}">
        ${fields(g,keys,o)}
        ${g==="scenes"?actual.map(k=>`<input type="hidden" name="${k}" value="${esc(o[k]||"")}">`).join(""):""}
        ${g==="tasks"||g==="attempts"?'<small class="pc-wide pc-prompt"></small>':""}
        ${lockedScene?'<small class="pc-wide pc-frozen">已有实测，历史目标已锁定。如需调整标准，请新增场景和任务。</small>':recorded?'<small class="pc-wide">已留存实测，负责人和计划日期可调整。</small>':'<button type="button" class="text pc-remove">移除此行</button>'}</div>`;
    }
    const hints={resources:"人力按人天、设备按台天计。差旅等按笔填，单价为该笔费用。未发生留空，零成本填 0。",
      supports:"登记需要哪一方在何时提供什么支持。", tests:"明确双方认可的条件和标准。证据仅保存编号或路径。",
      hardware:"每种配置单独填写。设备台数和单机卡数分开记录，设备占用费用在投入页填写。",
      rivals:"每家竞品分别记录。区分客户反馈和书面报告，主竞品可在项目页维护。",
      tasks:"每项任务设置一个验收标准。关键任务须全部通过。选择一个场景后可按该场景目标核对并发、延迟、吞吐和准确率。",
      attempts:"按实测时间顺序追加，复测时填写原因或环境变化。已保存的原始记录不可覆盖。测试任务的当前状态取最新一次结论。",
      scenes:"调研阶段只填写需求。实测值在「任务与实测」中追加。每个场景使用独立编号，分部门、负载分别记录。"};
    const add={tasks:"任务",attempts:"实测",resources:"资源",supports:"支持",tests:"验证指标",scenes:"场景",hardware:"硬件",rivals:"竞品"};
    const section=g=>`<details open class="pc-group" data-group="${g}"><summary>${labels[g]} <small></small></summary>
       <small>${hints[g]}</small><div class="pc-lines">${(g==="attempts"?[]:saved?.[g]||[]).map(o=>line(g,o)).join("")}</div>
       <button type="button" data-add="${g}">＋ 添加${add[g]}</button></details>`;
    const panes={project:"项目与客户",scenes:"需求调研",site:"模型与环境",rivals:"竞争分析",resources:"投入与支持",tasks:"任务与实测",result:"决策与验收"};
    dialog(saved?"核对 POC · "+saved.run.code:"新建 POC 项目",`<form id="crm-form" class="poc-editor" autocomplete="off">
      <div id="pc-input">
        <div class="pc-steps" role="group" aria-label="填写分区">${Object.entries(panes).map(([id,name])=>`<button type="button" data-step="${id}">${name}</button>`).join("")}</div>
        <section data-pane="project">
        <div class="pc-grid"><label class="pc-wide">客户名称 · 机会点编码（商机编号） *<select name="deal" required ${saved?"disabled":""}>
          <option value="">请选已有商机</option>${choices.join("")}</select></label>
          <small id="pc-client" class="pc-wide"></small>
          ${saved?.flags.length?`<small class="pc-wide pc-warn">上次记录待核查　${saved.flags.map(esc).join(" · ")}</small>`:""}
          ${fields("run",["code","title","objective","manager","technical_contact"])}</div>
        <small id="pc-shared"></small><div id="pc-identity" class="pc-grid"></div>
        <details class="pc-group" open><summary>项目进度与前期沟通</summary><div class="pc-grid">
          ${fields("run",["stage","contacted","categories","focus","brief","start","end"])}</div></details>
        <details class="pc-group"><summary>客户预算与采购窗口</summary><div id="pc-budget" class="pc-grid"></div></details>
        <details class="pc-group"><summary>商业价值与客户决策</summary><div id="pc-commercial" class="pc-grid"></div></details>
        </section>
        <section data-pane="scenes"><div id="pc-perf">${fields("run",["performance"])}</div>${section("scenes")}</section>
        <section data-pane="site">
          <div class="pc-grid">${fields("run",["support_mode","site","power","cooling","network","access","site_note"])}</div>
          <details id="pc-model" class="pc-group"><summary>模型与数据准备</summary><div class="pc-grid">
            ${fields("run",["model_state","model","precision","dataset","tuning","algorithm","knowledge","ai_scope"])}</div></details>
          ${section("hardware")}</section>
        <section data-pane="rivals">${section("rivals")}${section("tests")}</section>
        <section data-pane="resources">${section("resources")}${section("supports")}</section>
        <section data-pane="tasks">${section("tasks")}
        ${saved?.attempts.length?`<details class="pc-group"><summary>历史实测 · ${saved.attempts.length} 次</summary>${saved.attempts.map(a=>`<p>${esc(a.task_ref)} · ${a.tested_on} · ${esc(a.observed)} · ${a.judgment}</p>`).join("")}</details>`:""}
        ${section("attempts")}</section>
        <section data-pane="result"><div class="pc-grid">
          ${fields("run",["plan_note","decision","reason","result","finished","accepted","release","next"])}</div>
          <small>首次实测前，将项目阶段设为测试中并确认同意投入。关键任务全部通过后才可通过验收。非关键项有缺口时可填写依据并选择有条件通过。</small>
          <small>成交或失单由「登记结果」管理。实际合同金额及失单原因随商机结果开放。</small>
        </section>
      </div>
      <div id="pc-check" hidden></div>
      <footer><div id="crm-error" role="alert"></div><button type="button" id="pc-back">取消</button><button type="button" id="pc-next">下一项</button><button class="primary" type="submit">核对变更</button></footer></form>`);
    const form=popup.querySelector("form"), $=s=>form.querySelector(s), select=$("[name=deal]");
    const submit=$('[type=submit]'), inputs=$("#pc-input"),check=$("#pc-check"),back=$("#pc-back");
    let token="",pending=false;
    let page=first;
    const switchPane=id=>{
      page=id;
      form.querySelectorAll("[data-pane]").forEach(e=>e.hidden=e.dataset.pane!==id);
      form.querySelectorAll("[data-step]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.step===id)));
      $("#pc-next").hidden=id==="result";
      popup.scrollTop=0;
    };
    $("#pc-next").onclick=()=>switchPane(Object.keys(panes)[Object.keys(panes).indexOf(page)+1]);
    switchPane(first);
    function syncDeal(){
      const d=deals.find(d=>d.code===select.value);
      const shared=records.find(o=>o.run.deal===select.value)?.terms;
      const locked=shared&&!saved;
      $("#pc-client").textContent=d?[people.get(d.customer).office,d.product,refs.partners[d.partner],{open:"跟进中",won:"已成交",lost:"已失单"}[d.outcome],d.contract].filter(Boolean).join(" · "):"同一机会点可建多个独立项目。复测在原项目的任务下追加。";
      const customer=d&&people.get(d.customer);
      const prior=customer&&records.find(o=>deals.some(x=>x.code===o.run.deal&&x.customer===d.customer))?.terms;
      $("#pc-shared").textContent=locked?"沿用同机会点资料，修改请先编辑原 POC。":"行业、区域与客户等级按客户同步。预算及商业条件按机会点共享。成交概率为人工假设。";
      $("#pc-identity").innerHTML=fields("terms",["industry","region","account_level","project_level","budget","purchase","application","competitor","owner","sales","pm"],shared||{industry:prior?.industry||customer?.industry||"",region:prior?.region||"",account_level:prior?.account_level||""});
      const keys=["tracking","amount","margin","before","after","technical","buyer","impact","need"];
      if(d?.outcome==="won")keys.push("won_amount");
      if(d?.outcome==="lost")keys.push("loss");
      $("#pc-commercial").innerHTML=fields("terms",keys,shared||{});
      $("#pc-budget").innerHTML=fields("terms",["funding","approval","funded","expires","bid","window","deadline","sign"],shared||{});
      for(const e of form.querySelectorAll("#pc-identity [name],#pc-budget [name],#pc-commercial [name]"))e.disabled=!!locked;
      const tracking=$("[name=tracking]");
      tracking.closest("label").hidden=d?.outcome!=="open";
      const owner=$("[name=owner]"),sales=$("[name=sales]");
      owner.onchange=()=>{if(owner.value)sales.value="";sales.disabled=!!locked||!!owner.value;};
      owner.onchange();
    }
    select.onchange=syncDeal;syncDeal();
    const counters=()=>form.querySelectorAll("[data-group]").forEach(el=>el.querySelector("summary small").textContent=el.querySelectorAll(".pc-line").length+" 项");
    const briefs={"功能":"填写用例范围、预期行为和允许缺陷数。","性能":"明确负载、并发、时延、吞吐与测试样本。","兼容性":"列明系统、驱动、接口和软件版本。","解决方案":"说明部署、系统联动、容错及恢复要求。","业务场景":"按使用部门定义业务指标和客户验收方式。"};
    const templates={"功能":["核心用例与通过标准","用例范围、测试数据与例外"],"性能":["目标负载与性能门槛","软硬件、并发、样本与测试时长"],
      "兼容性":["必须适配的接口与版本","操作系统、软件栈与驱动版本"],"解决方案":["部署、联动与容灾标准","部署拓扑及故障模拟条件"],
      "业务场景":["业务效果与验收标准","部门、使用流程及对照样本"]};
    function refresh(){
      const lines=g=>Array.from(form.querySelectorAll('[data-line="'+g+'"]'));
      const val=(el,k)=>el.querySelector('[name="'+k+'"]').value;
      const tasks=lines("tasks"),scenes=lines("scenes");
      const choices=(items,k,title,el)=>{
        const sel=el.querySelector('[name="'+k+'"]');
        const id=sel.value||sel.dataset.ref||"";
        sel.innerHTML=option("",title,id)+items.map(([key,v])=>option(key,key+" · "+v,id)).join("");
        sel.dataset.ref="";
      };
      const perf=!!$('[data-category][value="性能"]:checked')||tasks.some(t=>val(t,"category")==="性能");
      const ai=perf||["已有模型","需要选型"].includes($("[name=model_state]").value)||!!$("[name=model]").value;
      $("#pc-perf").hidden=!perf&&!$("[name=performance]").value;
      for(const s of scenes){
        if(s.querySelector(".pc-frozen"))for(const input of s.querySelectorAll("[name]"))input.disabled=true;
        for(const k of ["inputs","outputs","ttft","speed","quality"])s.querySelector('[data-field="'+k+'"]').hidden=!ai&&!val(s,k);
      }
      for(const t of tasks){
        choices(scenes.filter(s=>val(s,"scene_id")).map(s=>[val(s,"scene_id"),val(s,"scene")]),"target_scene","不关联量化场景",t);
        const key=val(t,"task_id");
        t.querySelector(".pc-prompt").textContent=briefs[val(t,"category")];
        ["target","context"].forEach((k,i)=>{
          const field=t.querySelector('[data-field="'+k+'"]');
          field.firstChild.nodeValue=templates[val(t,"category")][i]+(k==="target"?" *":"");
        });
        if(saved?.attempts.some(a=>a.task_ref===key))for(const el of t.querySelectorAll("[name]"))el.disabled=!["assignee","due_on"].includes(el.name);
      }
      for(const a of lines("attempts")){
        choices(tasks.map(t=>[val(t,"task_id"),val(t,"task_name")]),"task_ref","选择所属任务",a);
        const task=tasks.find(t=>val(t,"task_id")===val(a,"task_ref"));
        const sc=task&&scenes.find(s=>val(s,"scene_id")&&val(s,"scene_id")===val(task,"target_scene"));
        for(const k of ["load","delay","throughput","accuracy","comparable"]){
          const el=a.querySelector('[name="'+k+'"]');el.closest("label").hidden=!sc;
          if(!sc)el.value=k==="comparable"?"待确认":"";
        }
        a.querySelector(".pc-prompt").textContent=task?val(task,"target")+(sc?" · "+["concurrency","ttft","speed","quality"].filter(k=>val(sc,k)).map(k=>schema.scenes[k][0]+" "+val(sc,k)).join(" · "):""):"请先在上方建立测试任务。";
      }
      counters();
    }
    if($('[data-category][value="性能"]:checked')||$("[name=model]").value)$("#pc-model").open=true;
    refresh();
    form.addEventListener("change",refresh);
    form.addEventListener("click",e=>{
      if(e.target.dataset.step)switchPane(e.target.dataset.step);
      const group=e.target.dataset.add;
      if(group){
        const box=e.target.previousElementSibling;
        box.insertAdjacentHTML("beforeend",line(group));
        refresh();box.lastElementChild.querySelector("[name]").focus();
      }
      if(e.target.classList.contains("pc-remove")){e.target.closest(".pc-line").remove();refresh();}
    });
    if(action){
      if(action==="new")$('[data-add="tasks"]').click();
      else{
        $('[data-add="attempts"]').click();
        const select=$('[name="task_ref"]');select.value=action.slice(4);refresh();
        $('[name="tested_on"]').focus();
      }
    }
    let invalid=false;
    form.addEventListener("invalid",e=>{
      if(invalid){e.preventDefault();return;}
      invalid=true;setTimeout(()=>invalid=false,0);
      switchPane(e.target.closest("[data-pane]").dataset.pane);
      const group=e.target.closest("details");if(group)group.open=true;
    },true);
    const read=(root,g)=>Object.fromEntries(Object.keys(schema[g]).map(k=>[k,root.querySelector('[name="'+k+'"]')?.value||""]));
    const request={workspace:data.workspace,revision:data.revision};
    back.onclick=()=>{
      if(!check.hidden){
        inputs.hidden=false;check.hidden=true;token="";back.textContent="取消";submit.textContent="核对变更";
        $("#crm-error").textContent="";switchPane(page);return;
      }
      popup.close();
    };
    form.onsubmit=async e=>{
      e.preventDefault();if(pending)return;
      pending=submit.disabled=back.disabled=true;$("#crm-error").textContent="";
      try{
        if(token){
          await post("crm/poc/commit",{...request,token,confirmed:true});
          const url=new URL(location.href);
          if(!saved||url.searchParams.get("poc")==="detail"){
            url.searchParams.set("poc","detail");
            url.searchParams.set("poc_code",form.elements.code.value.trim());
            history.replaceState(history.state,"",url);
          }
          ctx.panel.replaceChildren();popup.close();await load(data.workspace);notice("POC 已保存");return;
        }
        const record={run:read(form,"run"),terms:read(form,"terms")};
        record.run.categories=Array.from(form.querySelectorAll("[data-category]:checked"),e=>e.value).join("、");
        for(const g of Object.keys(labels))record[g]=Array.from(form.querySelectorAll('[data-line="'+g+'"]'),el=>read(el,g));
        record.attempts=[...saved?.attempts||[],...record.attempts];
        const p=await post("crm/poc/preview",{...request,record,edit:!!saved,hr_base:refs.hr_base});
        if(!form.isConnected||!popup.open)return;
        if(!p.token){$("#crm-error").textContent="内容没有变化";return;}
        token=p.token;
        inputs.hidden=true;$("#pc-next").hidden=true;check.hidden=false;check.innerHTML=preview(p);popup.scrollTop=0;
        back.textContent="返回修改";submit.textContent="确认并保存";
      }catch(err){$("#crm-error").textContent=err.message;}
      finally{pending=submit.disabled=back.disabled=false;}
    };
  }
  XF.pocForm={edit,preview};
})();
