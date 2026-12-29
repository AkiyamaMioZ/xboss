/* Compact sales workspace · POC reviews and conversion at deal granularity. */
(() => {
  "use strict";
  if(!XF.compact)return;
  const {esc,api,post}=XF;
  const tabs={overview:"POC 总览",ledger:"POC 台账",costs:"投入产出",discovery:"关联发现"};
  const statuses={open:"跟进中",won:"已成交",lost:"已失单"};
  const num=(v,digits=2)=>v==null?"—":v.toLocaleString("zh-CN",{maximumFractionDigits:digits});
  const wan=v=>v==null?"—":num(v/1e6,4);
  const pct=v=>v==null?"—":num(v*100,1)+"%";
  const rate=(a,b)=>b?pct(a/b):"—";
  const button=(key,label,id="",cls="text")=>`<button class="${cls}" data-pc="${key}" data-key="${esc(id)}">${esc(label)}</button>`;
  const tag=(text,style="")=>`<span class="pc-tag ${style}">${esc(text)}</span>`;
  const block=(name,body,more="")=>`<section class="crm-block"><header><h2>${name}</h2>${more}</header>${body}</section>`;
  const table=(head,body)=>body.length?`<div class="mini-scroll" tabindex="0"><table class="mini-table"><thead><tr>${head.map(h=>"<th>"+h+"</th>").join("")}</tr></thead>
    <tbody>${body.join("")}</tbody></table></div>`:"<p>当前范围没有匹配记录。</p>";
  const sum=(items,k)=>items.some(i=>i[k]!=null)?items.reduce((s,o)=>s+(o[k]||0),0):null;
  const kpi=(label,value,note)=>`<div class="card"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;
  async function render(ctx){
    const {data,refs,panel,office,people,dialog,notice,recordsList}=ctx;
    panel.innerHTML='<div class="deal-view pc-root"><div class="crm-empty">正在核对商机、资源与验证进度…</div></div>';
    const root=panel.firstElementChild, $=id=>root.querySelector("#"+id);
    const params=new URLSearchParams(location.search);
    let view=Object.hasOwn(tabs,params.get("poc"))?params.get("poc"):"overview";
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
    const link=o=>button("edit",o.run.code,o.run.code);
    const open=records.filter(o=>!["已结束","已终止"].includes(o.run.stage));
    const activeDeals=rows.filter(r=>r.outcome==="open");
    const flagged=records.filter(o=>o.flags.length).sort((a,b)=>b.flags.length-a.flags.length);
    const amount=rows.filter(r=>r.outcome==="open"&&r.amount!=null);
    const closed=rows.filter(r=>r.outcome!=="open");
    const tested=records.filter(o=>o.run.result!=="待验证");
    const stats=()=>`<section class="mini-stats">
      ${kpi("进行中 POC",open.length+" 项","累计 "+records.length+" 轮验证")}
      ${kpi("在跟商机 · 万元",wan(sum(amount,"amount")),amount.length+" / "+activeDeals.length+" 笔已填金额")}
      ${kpi("已报投入 · 万元",wan(sum(rows,"actual")),records.reduce((n,r)=>n+r.unreported,0)+" 项资源未填实际")}
      ${kpi("技术通过率",rate(tested.filter(o=>o.run.result==="通过").length,tested.length),tested.length+" 轮已有技术结论")}
      ${kpi("商机转订单率",rate(closed.filter(r=>r.outcome==="won").length,closed.length),closed.filter(r=>r.outcome==="won").length+" / "+closed.length+" 笔已结案商机")}
      </section>`;
    function overview(){
      const risk=flagged.slice(0,6).map(o=>`<div class="pc-row"><div>${link(o)} <b>${esc(client(o.run.deal).name)}</b>
          <small>${esc(o.run.title)} · ${esc(who(o.terms))}</small></div>
          <div>${o.flags.slice(0,3).map(x=>tag(x,"alert")).join("")}</div></div>`).join("");
      const stages=schema.run.stage[1].map(s=>[s,records.filter(o=>o.run.stage===s).length]);
      const distribution=stages.map(([s,n])=>`<button data-pc="stage" data-key="${s}" class="pc-bar" ${n?"":"disabled"}><span>${s}</span><i><i style="width:${n/(records.length||1)*100}%"></i></i><b>${n}</b></button>`).join("");
      const due=open.flatMap(o=>o.supports.filter(s=>!["取消","已到位"].includes(s.state)).map(s=>({o,s})))
        .sort((a,b)=>a.s.due.localeCompare(b.s.due));
      const support=due.map(({o,s})=>`<tr><td>${link(o)}<small>${esc(client(o.run.deal).name)}</small></td>
        <td>${esc(s.kind)} · ${esc(s.request)}</td><td>${esc(s.lead||"待安排")}</td><td>${s.due||"待定"}</td>
        <td>${s.due&&s.due<data.today?tag("已逾期","alert"):tag(s.state)}</td></tr>`);
      return stats()+`<div class="pc-split">
        ${block("优先核查 · "+flagged.length+" 项",risk||"<p>未发现需要优先核查的记录。</p>",button("risk","查看全部 →"))}
        ${block("验证阶段",distribution,button("ledger","查看台账 →"))}</div>`+
        block("待协调支持 · "+due.length+" 项",support.length?table(["POC / 客户","支持需求","支持负责人","最晚到位","进度"],support):"<p>暂无待协调事项。</p>");
    }
    function ledger(stage="",risk=false,query=""){
      const options=schema.run.stage[1].map(s=>`<option>${s}</option>`).join("");
      const tools=`<div class="pc-actions"><input id="pc-search" type="search" placeholder="客户、商机、伙伴、负责人" aria-label="搜索 POC">
        <select id="pc-stage" aria-label="筛选阶段"><option value="">全部阶段</option>${options}</select>
        <select id="pc-risk" aria-label="核查状态"><option value="">全部记录</option><option value="1">需核查</option></select>
        ${button("export","导出台账")}</div>`;
      $("pc-content").innerHTML=block("POC 台账",'<div id="pc-list"></div><div id="pc-pager" class="pc-actions"></div>',tools);
      const search=$("pc-search"),filter=$("pc-stage"),flag=$("pc-risk");
      search.value=query;filter.value=stage;flag.value=risk?"1":"";
      let page=0,filtered=[];
      function draw(){
        const q=search.value.toLowerCase().trim();
        filtered=records.filter(o=>{
          const r=o.run,d=index.get(r.deal);
          return (!filter.value||r.stage===filter.value)&&(!flag.value||o.flags.length)&&
            [client(d.code).name,r.code,r.deal,r.title,partner(d),who(o.terms),o.terms.owner,...o.flags].join(" ").toLowerCase().includes(q);
        });
        const list=filtered.slice(page*15,page*15+15).map(o=>{
          const r=o.run,d=index.get(r.deal);
          const logs=client(d.code).history.filter(v=>v.deal===d.code);
          return `<tr><td>${link(o)}<small>${esc(r.title)}</small></td><td>${identity(d.code)}<small>${esc(who(o.terms))}</small></td>
          <td>${tag(r.stage)}<small>${r.decision} · ${r.result}</small></td><td>${o.terms.approval}<small>${o.terms.window||"待定"} 至 ${o.terms.deadline||"待定"}</small></td>
          <td>${wan(o.planned)} / ${wan(o.actual)}<small>${o.flags.length?esc(o.flags[0])+(o.flags.length>1?" 等 "+o.flags.length+" 项":""):""}</small></td>
          <td>${statuses[d.outcome]}<small>${button("records",logs.length+" 次交流",d.code)}</small></td>
          <td>${button("edit","查看 / 编辑",r.code)}${button("deal","登记结果",r.deal)}</td></tr>`;
        });
        $("pc-list").innerHTML=table(["POC / 目标","客户与商机","阶段 / 技术","预算 / 采购窗口","预计 / 已报（万元）","商机结果","操作"],list);
        $("pc-pager").innerHTML=`<small>共 ${filtered.length} 项</small>${page?button("less","上一页"):""}${(page+1)*15<filtered.length?button("more","下一页"):""}`;
      }
      $("pc-pager").onclick=e=>{const k=e.target.dataset.pc;if(k){page+=k==="less"?-1:1;draw();}};
      search.oninput=filter.onchange=flag.onchange=()=>{page=0;draw();};
      root.querySelector('[data-pc=export]').onclick=()=>{
        const header=Object.values(schema).flatMap(g=>Object.values(g).map(f=>f[0]));
        const body=filtered.flatMap(o=>Array.from({length:Math.max(1,...Object.keys(labels).map(k=>o[k].length))},(_,i)=>
          Object.entries(schema).flatMap(([g,spec])=>Object.keys(spec).map(k=>
            g in labels?o[g][i]?.[k]||"":i&&k!=="code"?"":o[g][k]))));
        XF.downloadCSV("POC台账_"+data.today+".csv",header,body);
      };
      draw();
    }
    function costs(){
      const body=rows.map(r=>{
        const t=term.get(r.deal);
        return `<tr><td>${identity(r.deal)}${button("filter","查看 "+r.count+" 轮验证",r.deal)}</td>
          <td>${wan(r.amount)}<small>${statuses[r.outcome]}${t.won_amount?" · 合同 "+num(+t.won_amount/10000,6):""}</small></td>
          <td>${wan(r.planned)} / ${wan(r.actual)}<small>${r.unreported?r.unreported+" 项实际待补":""}</small></td>
          <td>${pct(r.ratio)}<small>超支率 ${pct(r.overrun)}</small></td>
          <td>${wan(r.gross)}<small>${t.margin?t.margin+"%":"未填毛利率"}</small></td>
          <td>${t.before?t.before+"%":"—"} → ${t.after?t.after+"%":"—"}</td>
          <td><strong class="${r.gain<0?"pc-warn":""}">${wan(r.gain)}</strong></td></tr>`;
      });
      return block("商机投入产出",table(["客户 / 商机","商机金额","预计 / 已报投入","投入占比","预计毛利","成交概率假设","预计增量收益"],body)+
        "<p>金额单位为万元，每笔商机只计一次。预计增量收益 = 商机金额 × 预计毛利率 × 验证前后成交概率之差 − 各轮预计投入之和。概率由人工填写，尚未验证因果关系。投入占比按预计投入除以商机金额计算，超支率基于已报投入，漏报会使实际投入偏低。</p>");
    }
    function discovery(){
      const body=observations.map(o=>`<tr><td>${esc(o.label)}</td><td>${o.total}</td><td>${o.closed}</td><td>${o.won}</td><td><strong>${rate(o.won,o.closed)}</strong> ${o.closed<5?"<small>样本不足 5 笔</small>":""}</td></tr>`);
      return block("验证条件与商机转化",table(["样本分组","商机数","已结案","成交","结案成交率"],body)+
        '<p>按商机编号去重。未登记 POC 可能包含未补录的商机。各组会重叠，样本选择和补录时间会影响结果，不能直接推断 POC 带来的成交提升。</p><div id="pc-ai-result" role="status"></div>',
        button("ai","AI 深挖","","primary"))+
        block("转化与投入明细",`<div id="pc-breakdown"></div>
          <p>同组按商机编号去重，投入含关联商机全部轮次。指标按同名且客户认可的通过项分组，已结案商机只取结案日及以前的验证。同一商机可能进入多个组。签约用时按成交商机最后一次技术通过至登记结案日的天数取中位数。</p>`,
          `<select id="pc-dimension" aria-label="选择分析维度"><option value="metric">已认可的验证指标</option>
          <option value="competitor">竞争对手</option><option value="customer">客户</option><option value="partner">合作伙伴</option>
          <option value="owner">销售负责人工号</option><option value="product">产品类别</option></select>`);
    }
    function breakdown(){
      const key=$("pc-dimension").value;
      const groups=ctx.results.segments[key];
      const body=groups.map(g=>{
        const name=key==="customer"?people.get(g.label)?.name:key==="owner"?refs.employees[g.label]:key==="partner"?refs.partners[g.label]:g.label;
        return `<tr><td><strong>${esc(name||"待核对")}</strong>${key==="owner"?`<small>${esc(g.label)}</small>`:""}</td>
          <td>${g.rounds} / ${g.deals}</td><td>${g.won} / ${g.closed}</td>
          <td>${rate(g.won,g.closed)}${g.closed<5?"<small>样本不足 5 笔</small>":""}</td>
          <td>${wan(g.cost)}<small>${g.covered} 笔已填</small></td><td>${g.median==null?"—":g.median+" 天"}<small>${g.timed} 笔可比</small></td></tr>`;
      });
      $("pc-breakdown").innerHTML=table(["分组","轮次 / 商机","成交 / 结案","成交率","已报投入（万元）","签约用时中位数"],body);
    }
    function display(next,stage="",risk=false,q=""){
      view=next;
      root.innerHTML=`<div class="pc-toolbar"><div class="pc-switch">${Object.entries(tabs).map(([k,v])=>`<button data-pc="tab" data-key="${k}" aria-pressed="${k===view}">${v}</button>`).join("")}</div>
        <div class="pc-actions"><a href="sources.html?crm_space=${data.workspace}#poc">批量导入 ↗</a>
        <button data-pc="newdeal" ${people.size?"":"disabled"}>新建商机</button>
        <button class="primary" data-pc="new" ${deals.length?"":"disabled"}>＋ 新建 POC</button></div></div><div class="deal-view" id="pc-content"></div>`;
      const u=new URL(location.href);u.searchParams.set("poc",view);
      if(q)u.searchParams.set("poc_code",q);else u.searchParams.delete("poc_code");
      history.replaceState(history.state,"",u);
      if(view==="ledger")ledger(stage,risk,q);
      else if(!records.length)$("pc-content").innerHTML=block("从一笔商机开始验证","<p>"+(!people.size?"先从右上角新增客户。":!deals.length?"请为当前范围的客户新建商机。":"点击「新建 POC」选择已有商机。")+" 每轮验证使用独立编号。也可在数据接入批量导入。</p>");
      else $("pc-content").innerHTML=view==="overview"?overview():view==="costs"?costs():discovery();
      if($("pc-dimension")){$("pc-dimension").onchange=breakdown;breakdown();}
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
      if(pc==="tab")display(key);
      if(["risk","stage","ledger","filter"].includes(pc))display("ledger",pc==="stage"?key:"",pc==="risk",pc==="filter"?key:"");
      if(pc==="new"||pc==="edit")XF.pocForm.edit(ctx,byId.get(key));
      if(pc==="newdeal"||pc==="deal")XF.deals.edit(ctx,index.get(key));
      if(pc==="records")dialog("商机交流 · "+key,`<div class="crm-profile">${recordsList(client(key).history.filter(r=>r.deal===key),true)}</div>`);
      if(pc==="ai")ai(b);
    };
    display(view,"",false,params.get("poc_code")||"");
  }
  XF.poc={render};
})();
