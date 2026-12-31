/* Compact sales workspace · POC reviews and conversion at deal granularity. */
(() => {
  "use strict";
  if(!XF.compact)return;
  const {esc,api,post}=XF;
  const tabs={overview:"POC 总览",ledger:"项目管理",tasks:"测试执行",costs:"资源投入",discovery:"分析与复盘"};
  const views=new Map();
  const statuses={open:"跟进中",won:"已成交",lost:"已失单"};
  const num=(v,digits=2)=>v==null?"—":v.toLocaleString("zh-CN",{maximumFractionDigits:digits});
  const wan=v=>v==null?"—":num(v/1e6,4);
  const pct=v=>v==null?"—":num(v*100,1)+"%";
  const rate=(a,b)=>b?pct(a/b):"—";
  const button=(key,label,id="",cls="text")=>`<button class="${cls}" data-pc="${key}" data-key="${esc(id)}">${esc(label)}</button>`;
  const tag=(text,style="")=>`<span class="pc-tag ${style}">${esc(text)}</span>`;
  const block=(name,body,more="")=>`<section class="crm-block"><header><h2>${name}</h2>${more}</header>${body}</section>`;
  const table=(head,body)=>body.length?`<div class="mini-scroll" tabindex="0"><table class="mini-table"><thead><tr>${head.map(h=>"<th>"+h+"</th>").join("")}</tr></thead>
    <tbody>${body.map(row=>{let i=0;return row.replace(/<td>/g,()=>'<td data-label="'+esc(head[i++])+'">');}).join("")}</tbody></table></div>`:"<p>当前范围没有匹配记录。</p>";
  const sum=(items,k)=>items.some(i=>i[k]!=null)?items.reduce((s,o)=>s+(o[k]||0),0):null;
  const kpi=(label,value,note)=>`<div class="card"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;
  async function render(ctx){
    const {data,refs,panel,office,people,dialog,notice,recordsList}=ctx;
    panel.innerHTML='<div class="deal-view pc-root"><div class="crm-empty">正在核对商机、资源与验证进度…</div></div>';
    const root=panel.firstElementChild, $=id=>root.querySelector("#"+id);
    const params=new URLSearchParams(location.search);
    const key=[data.workspace,office].join("|");
    if(!views.has(key))views.set(key,{});
    const state=views.get(key);
    const requested=params.get("poc");
    let view=Object.hasOwn(tabs,requested)?requested:["survey","detail"].includes(requested)&&params.get("poc_code")?"detail":"ledger";
    const deals=data.deals.filter(d=>!office||people.get(d.customer).office===office);
    const index=new Map(deals.map(d=>[d.code,d]));
    try{
      ctx.results=await api("crm/poc",{workspace:data.workspace,office});
      if(!root.isConnected)return;
      if(ctx.results.revision!==data.revision||!refs)throw new Error("名录或销售台账已更新，请重新加载");
    }catch(err){root.innerHTML=`<div class="crm-empty">${esc(err.message)} <button data-do="retry">重新加载</button></div>`;return;}
    const {records,rows,labels,observations,schema}=ctx.results;
    const byId=new Map(records.map(o=>[o.run.code,o]));
    const client=key=>people.get(index.get(key).customer);
    const term=new Map(records.map(o=>[o.run.deal,o.terms]));
    const who=t=>t.owner?refs.employees[t.owner]||t.owner+" · 待核对":t.sales||"负责人待补";
    const partner=d=>d.partner?refs.partners[d.partner]||"原伙伴待核对":"";
    const identity=k=>`<strong>${esc(client(k).name)}</strong><small>${esc([k,index.get(k).product,partner(index.get(k))].filter(Boolean).join(" · "))}</small>`;
    const link=o=>button("detail",o.run.code,o.run.code);
    const status=(d,t)=>d.outcome==="open"?t.tracking:statuses[d.outcome];
    const s=ctx.results.stats;
    ctx.ui={client,button,block,table,who,wan,status,state};
    function overview(){
      const levels=schema.terms.project_level[1].map(k=>[k,records.filter(o=>o.terms.project_level===k).length]).filter(([,n])=>n);
      if(!levels.some(([k])=>k===state.level))state.level="";
      const filters=[["",records.length],...levels].map(([k,n])=>
        `<button type="button" data-pc="level" data-key="${esc(k)}" aria-pressed="${state.level===k}">${esc(k||"全部")} <b>${n}</b></button>`).join("");
      const projects=state.level?records.filter(o=>o.terms.project_level===state.level):records;
      const open=projects.filter(XF.pocWork.open);
      const codes=new Set(projects.map(o=>o.run.deal));
      const dealsInView=rows.filter(r=>codes.has(r.deal));
      const customers=new Set(dealsInView.map(r=>index.get(r.deal).customer));
      const activeDeals=dealsInView.filter(r=>r.outcome==="open"&&r.tracking!=="暂停跟进");
      const amount=activeDeals.filter(r=>r.amount!=null);
      const closed=dealsInView.filter(r=>r.outcome!=="open");
      const won=closed.filter(r=>r.outcome==="won").length;
      const tested=projects.filter(o=>o.run.result!=="待验证"&&!o.acceptance_problem);
      const unverified=projects.filter(o=>o.acceptance_problem).length;
      const stats=`<section class="mini-stats" aria-live="polite">
        ${kpi("进行中 POC",open.length+" 个",projects.length+" 个项目 · "+customers.size+" 家客户")}
        ${kpi("在跟商机 · 万元",wan(sum(amount,"amount")),amount.length+" / "+activeDeals.length+" 笔已填金额")}
        ${kpi("已报投入 · 万元",wan(sum(projects,"actual")),projects.reduce((n,r)=>n+r.unreported,0)+" 项资源未填实际")}
        ${kpi("技术通过率",rate(tested.filter(o=>o.verified_pass).length,tested.length),tested.length+" 个结论已核验"+(unverified?" · "+unverified+" 个待核验":""))}
        ${kpi("商机转订单率",rate(won,closed.length),won+" / "+closed.length+" 笔已结案商机")}
        </section>`;
      const flagged=projects.filter(o=>o.flags.length).sort((a,b)=>b.flags.length-a.flags.length);
      const risk=flagged.slice(0,6).map(o=>`<div class="pc-row"><div>${link(o)} <b>${esc(client(o.run.deal).name)}</b>
          <small>${esc(o.run.title)} · ${esc(who(o.terms))} · ${esc(o.terms.project_level)}项目</small></div>
          <div>${o.flags.slice(0,3).map(x=>tag(x,"alert")).join("")}</div></div>`).join("");
      const stages=schema.run.stage[1].map(s=>[s,projects.filter(o=>o.run.stage===s).length]);
      const distribution=stages.filter(([,n])=>n).map(([s,n])=>`<button data-pc="stage" data-key="${s}" class="pc-bar"><span>${s}</span><i><i style="width:${n/projects.length*100}%"></i></i><b>${n}</b></button>`).join("");
      const due=open.flatMap(o=>o.supports.filter(s=>!["取消","已到位"].includes(s.state)).map(s=>({o,s})))
        .sort((a,b)=>a.s.due.localeCompare(b.s.due));
      const support=due.map(({o,s})=>`<tr><td>${link(o)}<small>${esc(client(o.run.deal).name)}</small></td>
        <td>${esc(s.kind)} · ${esc(s.request)}</td><td>${esc(s.lead||"待安排")}</td><td>${s.due||"待定"}</td>
        <td>${s.due&&s.due<data.today?tag("已逾期","alert"):tag(s.state)}</td></tr>`);
      const focus=projects.slice().sort((a,b)=>Number(XF.pocWork.open(b))-Number(XF.pocWork.open(a))||
        (a.terms.purchase||"9999").localeCompare(b.terms.purchase||"9999")).slice(0,6);
      return `<div class="pc-levels" role="group" aria-label="按项目等级筛选总览"><small>项目等级</small>${filters}</div>`+
        stats+block("采购与下一步",table(["客户 / 项目","项目等级","预计采购","当前进度","下一步"],focus.map(o=>`<tr>
        <td>${button("detail",client(o.run.deal).name,o.run.code)}<small>${esc(o.run.title)}</small></td>
        <td>${o.terms.project_level}</td><td>${o.terms.purchase||"待确认"}</td><td>${o.run.stage}</td><td>${esc(o.recommendation[0])}<small>${esc(o.run.next||o.recommendation[1])}</small></td></tr>`)),
        button("ledger","查看全部 "+projects.length+" 个项目 →"))+`<div class="pc-split">
        ${block("优先核查 · "+flagged.length+" 项",risk||"<p>未发现需要优先核查的记录。</p>",button("risk","查看全部 →"))}
        ${block("项目进度",distribution,button("ledger","查看项目 →"))}</div>`+
        block("待协调支持 · "+due.length+" 项",support.length?table(["POC / 客户","支持需求","支持负责人","最晚到位","进度"],support):"<p>暂无待协调事项。</p>");
    }
    function ledger(){
      const f=state.list??={}, {box}=XF.pocWork;
      const options=(key,title,fn)=>box(key,title,records.map(fn));
      const tools=`<div class="pc-filters">
        <input id="pc-search" type="search" placeholder="客户、项目、机会点或负责人" aria-label="搜索项目">
        ${box("stage","全部阶段",schema.run.stage[1])}
        ${options("project","项目等级",o=>o.terms.project_level)}
        ${options("owner","全部销售",o=>who(o.terms))}
        <select id="pc-sort" aria-label="排序"><option value="">在办优先</option><option value="purchase">采购日期从近到远</option><option value="budget">预算从高到低</option><option value="risk">风险优先</option></select>
        <button id="pc-more" aria-expanded="${!!f.more}">更多筛选</button>${button("reset","清空")}</div>
        <div class="pc-filters pc-extra" ${f.more?"":"hidden"}>
        ${options("industry","全部行业",o=>o.terms.industry)}
        ${options("region","全部区域",o=>o.terms.region)}
        ${options("account","客户等级",o=>o.terms.account_level)}
        ${box("type","全部测试类别",ctx.results.categories)}
        ${box("outcome","商机结果",["跟进中","暂停跟进","已成交","已失单"])}
        ${box("verdict","技术结论",schema.run.result[1])}</div>`;
      const chips=[["","全部项目",()=>true],["survey","待调研",o=>["待调研","调研中"].includes(o.run.stage)],
        ["ready","准备中",o=>["待评估","资源准备中"].includes(o.run.stage)],["testing","在测",o=>["测试中","整改复测中"].includes(o.run.stage)],
        ["accept","待验收",o=>o.run.stage==="待验收"],["risk","有风险",o=>o.flags.length],
        ["due","采购临近",o=>XF.pocWork.open(o)&&o.survey.days!=null&&o.survey.days>=0&&o.survey.days<=14],
        ["done","已完成",o=>o.run.stage==="已完成"]];
      const group=f.scope?`<p>当前分组　${esc(f.scope.label)} · ${button("reset","清除分组")}</p>`:"";
      $("pc-content").innerHTML=block("项目清单",group+'<div class="pc-actions pc-sections" id="pc-chips"></div>'+tools+'<div id="pc-list"></div><div id="pc-pager" class="pc-actions"></div>',
        `<div class="pc-actions"><small id="pc-count"></small>${button("export","导出台账")}</div>`);
      let filtered=[];
      const codes=f.scope&&new Set(f.scope.codes);
      const start=()=>{f.page=0;draw();};
      $("pc-more").onclick=e=>{
        f.more=!f.more;e.target.setAttribute("aria-expanded",String(f.more));root.querySelector(".pc-extra").hidden=!f.more;
      };
      for(const key of ["search","stage","sort","owner","account","project","industry","region","type","outcome","verdict"]){
        const el=$("pc-"+key);
        el.value=f[key]||"";if(el.selectedIndex===-1){el.selectedIndex=0;f[key]="";}
        el.oninput=()=>{f[key]=el.value;if(key==="stage")f.chip="";start();};
      }
      $("pc-chips").onclick=e=>{const b=e.target.closest("[data-bucket]");if(b){f.chip=b.dataset.bucket;f.stage=$("pc-stage").value="";start();}};
      function draw(){
        const hit=(k,v)=>!f[k]||f[k]===v,q=(f.search||"").trim().toLowerCase();
        const matches=records.filter(o=>{
          const r=o.run,t=o.terms,d=index.get(r.deal);
          return (!codes||codes.has(d.code))&&hit("project",t.project_level)&&hit("account",t.account_level)&&hit("industry",t.industry)
            &&hit("region",t.region)&&hit("owner",who(t))&&hit("outcome",status(d,t))&&hit("verdict",r.result)
            &&(!f.type||r.categories.split("、").includes(f.type))&&hit("stage",r.stage)&&
            (!q||[client(d.code).name,r.code,r.deal,r.title,r.categories,r.manager,partner(d),who(t),t.owner,t.pm,
              t.industry,t.region,t.application,...o.flags,...[...o.tasks,...o.rivals,...o.scenes].flatMap(x=>Object.values(x))].join(" ").toLowerCase().includes(q));
        });
        $("pc-chips").innerHTML=chips.map(([k,label,fn])=>`<button data-bucket="${k}" aria-pressed="${(f.chip||"")===k}">${label} <b>${matches.filter(fn).length}</b></button>`).join("");
        filtered=matches.filter((chips.find(([k])=>k===f.chip)||chips[0])[2]);
        const date=o=>o.terms.purchase||"9999",priority=o=>Number(!XF.pocWork.open(o));
        filtered.sort((a,b)=>(f.sort==="budget"?Number(b.terms.budget||-1)-Number(a.terms.budget||-1):f.sort==="risk"?b.flags.length-a.flags.length:
          f.sort==="purchase"?0:priority(a)-priority(b))||date(a).localeCompare(date(b))||b.run.code.localeCompare(a.run.code));
        $("pc-count").textContent=filtered.length+" 个项目 · "+new Set(filtered.map(o=>o.run.deal)).size+" 个机会点";
        const page=f.page=Math.min(f.page||0,Math.max(0,Math.ceil(filtered.length/12)-1));
        const list=filtered.slice(page*12,page*12+12).map(o=>{
          const r=o.run,t=o.terms,d=index.get(r.deal),p=o.progress;
          const pay=t.budget?num(Number(t.budget)/10000,4)+" 万":"预算待定";
          const due=XF.pocWork.open(o)&&o.survey.days!=null&&o.survey.days<=14;
          return `<tr><td>${button("detail",client(r.deal).name,r.code)}<strong>${esc(r.title)}</strong><small>${esc(r.code)} · ${esc(d.code)}</small></td>
            <td>${esc(t.project_level)}项目<small>${esc(t.account_level)}客户</small></td>
            <td>${pay}<small class="${due?"pc-warn":""}">${t.purchase||"采购待定"}</small></td>
            <td>${esc(who(t))}<small>${esc(r.manager||t.pm||"产品经理待补")}</small></td>
            <td>${tag(r.stage)}<small>${p.total?p.passed+" / "+p.total+" 项通过":"未建任务"}</small></td>
            <td>${o.acceptance_problem?"待核验":r.result}<small>${status(d,t)}</small></td>
            <td>${o.flags.length?`<span class="pc-warn" title="${esc(o.flags.join(" · "))}">${esc(o.flags[0])}${o.flags.length>1?" ＋"+(o.flags.length-1):""}</span>`:"—"}
            <small>${esc(r.next||o.recommendation[0])}</small></td>
            <td>${button("detail","详情",r.code)}${button("edit","编辑",r.code)}</td></tr>`;
        });
        $("pc-list").innerHTML=table(["客户 / 项目","等级","预算 / 采购日","销售 / 产品经理","进度 / 任务","技术 / 商机","风险 / 下一步","操作"],list);
        $("pc-pager").innerHTML=`<small>共 ${filtered.length} 个项目 · 第 ${page+1} 页</small>${page?button("less","上一页"):""}${(page+1)*12<filtered.length?button("more","下一页"):""}`;
      }
      $("pc-pager").onclick=e=>{const k=e.target.dataset.pc;if(k){f.page+=k==="less"?-1:1;draw();$("pc-chips").scrollIntoView({block:"center"});}};
      root.querySelector('[data-pc=export]').onclick=()=>{
        const header=["客户名称",...Object.values(schema).flatMap(g=>Object.values(g).map(f=>f[0]))];
        const body=filtered.flatMap(o=>Array.from({length:Math.max(1,...Object.keys(labels).map(k=>o[k].length))},(_,i)=>
          [i?"":client(o.run.deal).name,...Object.entries(schema).flatMap(([g,spec])=>Object.keys(spec).map(k=>
            g in labels?o[g][i]?.[k]||"":i&&k!=="code"?"":o[g][k]))]));
        XF.downloadCSV("POC台账_"+data.today+".csv",header,body);
      };
      draw();
    }
    function costs(){
      const body=rows.map(r=>{
        const t=term.get(r.deal);
        return `<tr><td>${identity(r.deal)}${button("filter","查看 "+r.count+" 个项目",r.deal)}</td>
          <td>${wan(r.amount)}<small>${status(r,t)}${t.won_amount?" · 合同 "+num(+t.won_amount/10000,6):""}</small></td>
          <td>${wan(r.planned)} / ${wan(r.actual)}<small>${r.unreported?r.unreported+" 项实际待补":""}</small></td>
          <td>${pct(r.ratio)}<small>超支率 ${pct(r.overrun)}</small></td>
          <td>${wan(r.gross)}<small>${t.margin?t.margin+"%":"未填毛利率"}</small></td>
          <td>${t.before?t.before+"%":"—"} → ${t.after?t.after+"%":"—"}</td>
          <td><strong class="${r.gain<0?"pc-warn":""}">${wan(r.gain)}</strong></td></tr>`;
      });
      return block("商机投入产出",table(["客户 / 商机","商机金额","预计 / 已报投入","投入占比","预计毛利","成交概率假设","预计增量收益"],body)+
        "<p>金额单位为万元，每笔商机只计一次。预计增量收益 = 商机金额 × 预计毛利率 × 验证前后成交概率之差 − 各项目预计投入之和。概率由人工填写，尚未验证因果关系。投入占比按预计投入除以商机金额计算，超支率基于已报投入，漏报会使实际投入偏低。</p>");
    }
    function discovery(){
      const body=observations.map(o=>`<tr><td>${esc(o.label)}</td><td>${o.total}</td><td>${o.closed}</td><td>${o.won}</td><td><strong>${rate(o.won,o.closed)}</strong> ${o.closed<5?"<small>样本不足 5 笔</small>":""}</td></tr>`);
      const lost=rows.filter(r=>r.passed&&r.outcome==="lost");
      const loss=lost.length?block("技术通过后失单 · "+lost.length+" 个机会点",table(["客户 / 机会点","商机金额（万元）","已报投入（万元）","失单原因","项目"],
        lost.map(r=>`<tr><td>${identity(r.deal)}</td><td>${wan(r.amount)}</td><td>${wan(r.actual)}</td>
          <td>${esc(term.get(r.deal).loss||"待核实")}</td><td>${button("filter","查看项目",r.deal)}</td></tr>`))):"";
      return `<section class="mini-stats">
        ${kpi("首次通过率",rate(s.first_pass,s.tested),s.first_pass+" / "+s.tested+" 项已实测")}
        ${kpi("复测率",rate(s.repeated,s.tested),s.repeated+" 项复测 · 共 "+s.repeats+" 次")}
        ${kpi("技术通过后成交率",rate(s.technical_won,s.technical_closed),s.technical_won+" / "+s.technical_closed+" 个已结案机会点")}
        ${kpi("平均测试周期",s.mean_days==null?"—":num(s.mean_days,1)+" 天",s.durations+" 个已完成且日期齐全的项目")}
        ${kpi("单项目平均投入",wan(s.mean_cost),s.complete+" 个投入填报完整项目 · 万元")}</section>`+
        block("投入与转化",`<p>${s.projects} 个项目 · ${s.customers} 家客户 · ${s.deals} 个机会点。已填商机金额 ${wan(s.amount)} 万元（${s.known} 笔），预算 ${wan(s.budget)} 万元（${s.budgets} 笔），按机会点去重。</p>
        <p>每笔成交分摊 POC 投入 ${s.cost_per_win==null?"待补完整结案成本或成交记录":wan(s.cost_per_win)+" 万元"}。按全部已结案投入除以成交数计算。技术通过后成交率要求结案前相关未终止项目均通过。</p>`)+loss+
        '<section class="crm-block" id="pc-gaps"></section>'+block("验证条件与商机转化",table(["样本分组","商机数","已结案","成交","结案成交率"],body)+
        '<p>按商机编号去重。未登记 POC 可能包含未补录的商机。各组会重叠，样本选择和补录时间会影响结果，不能直接推断 POC 带来的成交提升。</p><div id="pc-ai-result" role="status"></div>',
        button("ai","AI 深挖","","primary"))+
        block("转化与投入明细",`<div id="pc-breakdown"></div>
          <p>同组按商机编号去重，投入含关联商机全部项目。指标按同名且客户认可的通过项分组，已结案商机只取结案日及以前的验证。同一商机可能进入多个组。签约用时按成交商机最后一次技术通过至登记结案日的天数取中位数。</p>`,
          `<select id="pc-dimension" aria-label="选择分析维度"><option value="metric">已认可的验证指标</option>
          <option value="competitor">竞争对手</option><option value="customer">客户</option><option value="partner">合作伙伴</option>
          <option value="owner">销售负责人工号</option><option value="product">产品类别</option>
          ${Object.entries({industry:"行业",region:"区域",account_level:"客户等级",project_level:"项目等级",category:"测试类别",
            pm:"产品经理",application:"主要应用场景",scene:"具体场景",department:"使用部门",support_mode:"支持方式",contacted:"前期沟通",
            site:"现场条件",equipment:"测试硬件",task:"任务名称",retest:"任务复测情况",model_need:"模型需求",satisfaction:"竞品满意度"}).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select>`);
    }
    function breakdown(){
      const key=$("pc-dimension").value;
      const groups=ctx.results.segments[key];
      const body=groups.map((g,i)=>{
        const name=key==="customer"?people.get(g.label)?.name:key==="owner"?refs.employees[g.label]:key==="partner"?refs.partners[g.label]:g.label;
        return `<tr><td>${button("group",name||"待核对",String(i))}${key==="owner"?`<small>${esc(g.label)}</small>`:""}</td>
          <td>${g.projects} / ${g.deals}</td><td>${g.won} / ${g.closed}</td>
          <td>${rate(g.won,g.closed)}${g.closed<5?"<small>样本不足 5 笔</small>":""}</td>
          <td>${wan(g.cost)}<small>${g.covered} 笔已填</small></td><td>${g.median==null?"—":g.median+" 天"}<small>${g.timed} 笔可比</small></td></tr>`;
      });
      $("pc-breakdown").innerHTML=table(["分组","项目 / 商机","成交 / 结案","成交率","已报投入（万元）","签约用时中位数"],body);
    }
    function display(next,q=""){
      view=next==="detail"&&!byId.has(q)?"ledger":next;
      root.innerHTML=`<div class="pc-toolbar"><div class="pc-switch">${Object.entries(tabs).map(([k,v])=>`<button data-pc="tab" data-key="${k}" aria-pressed="${k===(view==="detail"?"ledger":view)}">${v}</button>`).join("")}</div>
        <div class="pc-actions"><a href="sources.html?crm_space=${data.workspace}#poc">批量导入 ↗</a>
        <button data-pc="newdeal" ${people.size?"":"disabled"}>新建商机</button>
        <button class="primary" data-pc="new" ${deals.length?"":"disabled"}>＋ 新建项目</button></div></div><div class="deal-view" id="pc-content"></div>`;
      const u=new URL(location.href);u.searchParams.set("poc",view);
      if(view==="detail")u.searchParams.set("poc_code",q);else u.searchParams.delete("poc_code");
      history.replaceState(history.state,"",u);
      const host=$("pc-content");
      if(!records.length)host.innerHTML=block("建立第一个 POC 项目","<p>"+(!people.size?"先从右上角新增客户。":!deals.length?"请先为客户建立机会点。":"点击「新建项目」关联已有机会点。")+" 也可从数据接入批量导入项目。</p>");
      else if(view==="ledger")ledger();
      else if(view==="detail")XF.pocSurvey.mount(ctx,host,byId.get(q),state.part);
      else if(view==="tasks")XF.pocWork.tasks(ctx,host);
      else if(view==="costs")XF.pocWork.resources(ctx,host,costs());
      else host.innerHTML=view==="overview"?overview():discovery();
      if($("pc-dimension")){XF.pocSurvey.gaps(ctx,$("pc-gaps"));$("pc-dimension").onchange=breakdown;breakdown();}
    }
    async function ai(b){
      const config=refs.model,host=config.kind==="remote"?config.host:"",out=$("pc-ai-result");
      if(host&&!confirm("向 "+host+" 发送匿名分组名称、商机数、结案数和成交数？不发送客户、人员、金额、测试材料或交流原文。"))return;
      b.disabled=true;out.textContent="正在分析已核实的分组统计…";
      try{
        const r=await post("crm/poc/analyze",{workspace:data.workspace,revision:data.revision,office,consent:host});
        out.innerHTML=r.checks.length?r.checks.map(x=>`<p><b>${esc(x.evidence.label)} · ${x.evidence.won} / ${x.evidence.closed} 笔成交</b>　${esc(x.question)} ${esc(x.verify)}</p>`).join(""):"模型不可用或没有可核对的建议。上方统计仍可使用。";
      }catch(err){out.textContent=err.message;}finally{b.disabled=false;}
    }
    root.onclick=e=>{
      if(panel.getAttribute("aria-busy")==="true")return;
      const b=e.target.closest("button[data-pc]");if(!b)return;
      const {pc,key}=b.dataset;
      if(pc==="level"){
        state.level=key===state.level?"":key;
        $("pc-content").innerHTML=overview();
        root.querySelector('.pc-levels [aria-pressed="true"]').focus({preventScroll:true});
        return;
      }
      if(pc==="tab")display(key);
      if(pc==="detail"){
        if(view==="ledger")state.scroll=window.scrollY;
        if(view==="overview"){state.list={project:state.level};state.scroll=0;}
        state.part=view==="tasks"?"tasks":view==="discovery"?"scenes":"base";
        display("detail",key);root.scrollIntoView({block:"start"});
      }
      if(pc==="return"){display("ledger");window.scrollTo(0,state.scroll||0);}
      if(["risk","stage","ledger","filter","group","reset"].includes(pc)){
        const group=pc==="group"?ctx.results.segments[$("pc-dimension").value][Number(key)]:null;
        state.list={project:view==="overview"?state.level:"",stage:pc==="stage"?key:"",chip:pc==="risk"?"risk":"",
          scope:group|| (pc==="filter"?{codes:[key],label:key}:null)};
        display("ledger");root.scrollIntoView({block:"start"});
      }
      const obj=byId.get(key);
      if(pc==="log"){
        const t=obj.tasks.find(t=>t.task_id===b.dataset.task);
        dialog(obj.run.code+" · "+t.task_name,XF.pocWork.history(obj,t));
      }
      if(pc==="record"||pc==="newtask")XF.pocForm.edit(ctx,obj,null,"tasks",pc==="newtask"?"new":"add:"+b.dataset.task);
      if(pc==="decision"||pc==="resources")XF.pocForm.edit(ctx,obj,null,pc==="decision"?"result":"resources");
      if(pc==="new"||pc==="edit"){if(pc==="new")state.part="base";XF.pocForm.edit(ctx,obj);}
      if(pc==="newdeal"||pc==="deal")XF.deals.edit(ctx,index.get(key));
      if(pc==="records")dialog("商机交流 · "+key,`<div class="crm-profile">${recordsList(client(key).history.filter(r=>r.deal===key),true)}</div>`);
      if(pc==="ai")ai(b);
    };
    display(view,params.get("poc_code")||"");
  }
  XF.poc={render};
})();
