/* The CRM owns outcomes. A phrase from the model can never change an opportunity. */
(() => {
  "use strict";
  if(!XF.compact)return;
  const {esc,post}=XF;
  const status={open:"跟进中",won:"已成交",lost:"已失单"};
  const pct=n=>(n*100).toFixed(1)+"%";
  const selection=(items,current)=>items.map(([value,label])=>
    `<option value="${esc(value)}" ${value===current?"selected":""}>${esc(label)}</option>`).join("");
  const ratio=({won,n})=>n?`${pct(won/n)} <small>${won} / ${n} 笔</small>`:"—";
  const action=(key,label,code="")=>`<button class="text" data-action="${key}" data-code="${esc(code)}">${label}</button>`;
  const table=(labels,rows)=>`<div class="mini-scroll"><table class="mini-table"><thead><tr>${labels.map(h=>"<th>"+h+"</th>").join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  const cache=new Map();
  function edit(ctx,d){
    const {dialog,refs,people,data,popup,notice,load}=ctx;
    const clients=[...people.values()].map(c=>[c.id,c.name+" · "+(c.code||c.office||"手工")]);
    const partners=Object.entries(refs.partners);
    if(d?.partner&&!Object.hasOwn(refs.partners,d.partner))partners.push([d.partner,"原伙伴 · 当前台账未匹配"]);
    dialog(d?"核对商机与结果":"新建商机",`<form id="crm-form" autocomplete="off">
      <small>一笔采购对应一个商机编号。同一笔商机的多次交流沿用原编号。</small>
      <label>客户<select required name="customer" ${d?"disabled":""}><option value="">选择客户</option>${selection(clients,d?.customer)}</select></label>
      <label>合作伙伴（选填）<select name="partner"><option value="">未关联</option>${selection(partners,d?.partner)}</select></label>
      <div class="crm-pair"><label>商机编号<input name="code" required maxlength="64" value="${esc(d?.code||"")}" ${d?"readonly":""}></label>
      <label>产品类别<select name="product">${selection(refs.products.map(p=>[p,p]),d?.product)}</select></label></div>
      <label>结果<select name="outcome">${selection(Object.entries(status),d?.outcome)}</select></label>
      <label>结案日期<input type="date" name="closed" value="${esc(d?.closed||"")}" max="${data.today}"></label>
      <label>成交合同号<input name="contract" maxlength="120" value="${esc(d?.contract||"")}"></label>
      <small>仅统计结案日之前的交流。成交与失单由你核实，登记结果不会写入销售合同表。</small>
      <div id="crm-error" role="alert"></div><footer><button type="button" data-do="close">返回</button>
      <button class="primary" type="submit">保存商机</button></footer></form>`);
    const form=popup.querySelector("form"),f=form.elements;
    f.outcome.onchange=()=>{
      f.closed.closest("label").hidden=!(f.closed.required=f.outcome.value!=="open");
      f.contract.closest("label").hidden=!(f.contract.required=f.outcome.value==="won");
    };
    f.outcome.onchange();
    form.onsubmit=async e=>{
      e.preventDefault();
      const payload={...Object.fromEntries(new FormData(form)),customer:f.customer.value,
        workspace:data.workspace,revision:data.revision,partner_base:refs.partner_base,edit:!!d};
      if(d||payload.outcome!=="open"){
        if(!confirm("确认将商机 "+payload.code+" 登记为「"+status[payload.outcome]+"」？这将影响成交统计。"))return;
        payload.confirmed=true;
      }
      const b=form.querySelector("[type=submit]");b.disabled=true;
      try{
        await post("crm/deal",payload);popup.close();await load(data.workspace);notice("商机已保存，可在记拜访时选择关联");
      }catch(err){form.querySelector("#crm-error").textContent=err.message;b.disabled=false;}
    };
  }
  function render(ctx){
    const {data,refs,panel,people,office,dialog,recordsList}=ctx;
    const deals=data.deals.filter(d=>!office||people.get(d.customer).office===office);
    const current=new Map(deals.map(d=>[d.code,d]));
    const partner=d=>d.partner?(refs?.partners[d.partner]||"原伙伴待核对"):"";
    const client=d=>`<strong>${esc(people.get(d.customer).name)}</strong><small>${esc([d.code,d.product,partner(d)].filter(Boolean).join(" · "))}</small>`;
    const remote=refs?.model.kind==="remote";
    const key=JSON.stringify([data.revision,office]);
    panel.innerHTML=`<div class="deal-view">
      <section class="crm-block deal-hero"><header><h2>交流与成交</h2><div>
        ${data.workspace==="demo"&&!data.deals.length?'<button id="add-examples">载入演示商机</button>':""}
        <button type="button" id="new-deal" ${!refs||!people.size?"disabled":""}>新建商机</button>
        <button type="button" id="run-deal-ai" class="primary" ${!refs||!deals.length?"disabled":""}>调用模型分析</button></div></header>
        <p>${data.workspace==="demo"?"虚构样本，仅演示算法。":""}${!refs?"名录暂不可用，请刷新页面。":!people.size?"请先新增客户。":""}为同一笔采购建一个商机，在「记拜访」或「拜访记录 → 编辑」中关联。结案后请补录成交和失单。</p>
        <p id="deal-model" role="status"></p></section>
      <div id="deal-output" aria-live="polite">正在核对已结案商机…</div>
      <section class="crm-block"><header><h2>商机台账 · ${deals.length} 笔</h2><input id="deal-search" type="search" placeholder="客户、伙伴或商机编号" aria-label="筛选商机"></header>
        <div id="deal-rows"></div></section></div>`;
    const root=panel.firstElementChild, $=s=>root.querySelector("#"+s);
    const records=d=>people.get(d.customer).history.filter(r=>r.deal===d.code);
    function list(){
      const q=$("deal-search").value.toLowerCase().trim();
      const rows=deals.filter(d=>[people.get(d.customer).name,d.code,partner(d),status[d.outcome],d.contract,d.product].join(" ").toLowerCase().includes(q));
      $("deal-rows").innerHTML=rows.length?table(["客户 / 商机 / 伙伴","状态","结案日期","合同号","交流记录","操作"],rows.map(d=>
        `<tr><td>${client(d)}</td><td>${status[d.outcome]}</td><td>${d.closed||"—"}</td><td>${esc(d.contract||"—")}</td>
        <td>${action("records",records(d).length+" 次",d.code)}</td><td>${action("edit","登记结果",d.code)}</td></tr>`)):"<p>暂无匹配商机。</p>";
    }
    $("deal-search").oninput=list;list();
    $("new-deal").onclick=()=>edit(ctx);
    if($("add-examples"))$("add-examples").onclick=async()=>{
      if(!confirm("向演示库追加 56 笔虚构商机和 168 次示例交流？原记录会保留。"))return;
      try{
        await post("crm/demo-deals",{workspace:data.workspace,revision:data.revision,confirmed:true});
        await ctx.load(data.workspace);
      }catch(err){ctx.notice(err.message);}
    };
    root.addEventListener("click",e=>{
      const b=e.target.closest("[data-action]"), d=current.get(b?.dataset.code);
      if(!d)return;
      if(b.dataset.action==="edit"&&refs)edit(ctx,d);
      if(b.dataset.action==="records")dialog("商机交流 · "+d.code,`<div class="crm-profile"><small>结案日及之后的记录仅作核对。</small>${recordsList(records(d),true)}</div>`);
    });
    function paint(result){
      const {products,keywords,live,closed,missing,unlinked,excluded,extracted,state}=result;
      const source=state==="model"?"模型提取并经原文核对 · "+extracted.join("、"):
        state==="fallback"?"模型未连接或未返回可核对短语，已使用内置词表。":
        !deals.length?"尚无商机。":refs?.model.kind==="invalid"?"模型接口配置不完整，当前使用内置词表。":
        remote?"当前使用内置词表。外部模型需确认后才会收到纪要片段。":"当前使用内置词表，可调用模型补充关键词。";
      $("deal-model").textContent=source;
      const productRows=products.map(p=>`<div class="deal-product"><b>${p.product}</b>
        <strong>${p.average==null?"—":p.average.toFixed(1)+" 次"}</strong>
        <span>${p.won?"成交前现场拜访中位数 "+p.median+" 次":"暂无成交样本"}</span>
        <small>${p.won} 笔成交 · ${p.total} 次现场拜访 · ${p.n-p.won} 笔失单</small></div>`);
      const active=live.sort((a,b)=>(b.estimate.probability??-1)-(a.estimate.probability??-1)).map(d=>{
        const x=d.estimate, prob=x.reason||pct(x.probability);
        const label=x.window?`累计 ${x.window} 次交流 · 近期${x.frequency===2?"至少 2":x.frequency} 次含关键词`:"待补记录";
        return `<tr><td>${client(d)}</td><td><strong>${prob}</strong>
          <small>${x.n!=null?"相似商机 "+x.won+" / "+x.n+" 笔成交":""}</small></td>
          <td>${action("records",d.visits+" 次现场",d.code)}<small>${label}</small></td>
          <td>${esc([...new Set(d.signals.flat())].join("、")||"—")}</td>
          <td>${x.baseline?ratio(x.baseline):"—"}</td>
          <td>${x.examples?`<details><summary>样本</summary>${x.examples.map(code=>action("records",esc(code),code)).join(" ")}</details>`:"—"}</td></tr>`;
      });
      const signals=keywords.map(k=>{
        const [zero,one,two]=k.groups,high=two.n>=5?two:one;
        const gap=high.n>=5&&zero.n>=5?100*(high.won/high.n-zero.won/zero.n):null;
        return `<tr><td><strong>${esc(k.term)}</strong><small>${k.model?"模型提取":"内置词表"}</small></td>
          <td>${ratio(zero)}</td><td>${ratio(one)}</td><td>${ratio(two)}</td>
          <td>${gap==null?"样本不足":(gap>0?"+":"")+gap.toFixed(1)+" 个百分点"}<small>${gap==null?"":(high===two?"至少 2 次":"1 次")+"与未出现组相比"}</small></td></tr>`;
      });
      $("deal-output").innerHTML=`<section class="crm-block"><header><h2>每笔成交平均拜访次数</h2></header>
        <div class="deal-grid">${productRows.join("")}</div>
        <p>有效结案 ${closed} 笔 · 缺少结案前记录 ${missing} 笔 · 未关联交流 ${unlinked} 次 · 排除结案当日及之后交流 ${excluded} 次。只统计有结案前交流的商机，线上和电话不算现场拜访。</p></section>
        <section class="crm-block"><header><h2>客户与伙伴 · 在跟商机成交概率</h2>${active.length?'<input id="live-search" type="search" placeholder="客户、伙伴、商机或关键词" aria-label="查找在跟商机">':""}</header>
        ${active.length?table(["客户 / 商机 / 伙伴","参考概率","已拜访","近期纪要信号","同产品成交率","依据"],active):"<p>暂无跟进中的商机。</p>"}
        <p>按商机估计，伙伴为该笔合作方。用最近三次交流与同产品历史商机在相同进度时比较。例如当前已有五次交流，就比较双方第三至五次记录。按含关键词的记录数分组（0、1、至少 2 次），共同的词至少占双方全部不同词的三分之一。</p>
        <p>参考概率为（相似成交数 + 1）÷（相似结案数 + 2）。同产品至少 12 笔，成交和失单各至少 2 笔，相似组至少 6 笔。仅供跟进排序，未做独立样本校准。</p></section>
        <section class="crm-block"><header><h2>关键词出现频次与成交率</h2></header>
        ${signals.length?table(["纪要短语","未出现","出现 1 次","出现至少 2 次","成交率差"],signals):"<p>还没有可比较的纪要。请为结案商机补齐至少三次交流。</p>"}
        <p>比较结案前最早三次交流。每条纪要同一词只计一次，优先比较至少两次与未出现组，每组至少五笔才显示差值。数字为成交笔数 / 结案笔数，相关性不能证明因果。含明确结果的纪要不提取关键词。</p></section>`;
      if($("live-search"))$("live-search").oninput=e=>{
        const q=e.target.value.trim().toLowerCase();
        const rows=e.target.closest("section").querySelectorAll("tbody tr");
        rows.forEach((tr,i)=>{
          const d=live[i];
          tr.hidden=![people.get(d.customer).name,partner(d),d.code,d.product,...d.signals.flat()].join(" ").toLowerCase().includes(q);
        });
      };
    }
    let ticket=0;
    async function run(model=false){
      if(model&&remote&&!confirm("将向 "+refs.model.host+" 发送最多 48 段售前纪要，每段最多 180 字。会移除已知客户名和联系人，正文仍可能含商业秘密。确认允许发送？"))return;
      const serial=++ticket;
      if(model){
        $("run-deal-ai").disabled=true;
        $("deal-model").textContent="正在提取纪要短语，并与原文核对…";
      }
      try{
        const result=await post("crm/discovery",{workspace:data.workspace,revision:data.revision,office,model,
          consent:model&&remote?refs.model.host:""});
        if(!root.isConnected||serial!==ticket)return;
        if(cache.size>=5)cache.clear();
        cache.set(key,result);paint(result);
      }catch(err){
        if(serial===ticket){$("deal-model").textContent=err.message;if(!model)$("deal-output").textContent="请刷新页面后重试。";}
      }finally{if(model)$("run-deal-ai").disabled=false;}
    }
    $("run-deal-ai").onclick=()=>run(true);
    if(cache.has(key))paint(cache.get(key));
    else run().then(()=>{if(root.isConnected&&deals.length&&refs?.model.kind==="local"&&refs.model.model&&ticket===1)run(true);});
  }
  XF.deals={render,edit};
})();
