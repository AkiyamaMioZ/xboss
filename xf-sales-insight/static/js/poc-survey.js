/* Project evidence and scenario-level acceptance checks. Judgments originate on the server. */
(() => {
  "use strict";
  const {esc}=XF;
  const text=v=>esc(v||"—");
  const details=items=>`<dl class="sv-data">${items.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${text(v)}</dd></div>`).join("")}</dl>`;
  const badge=(v,shade="")=>`<span class="sv-badge ${shade}">${esc(v)}</span>`;
  const tone=v=>v==="达标"||v==="已达标"?"good":v==="未达标"?"bad":"wait";
  const edit=(page,label="编辑")=>`<button class="text" data-survey-edit="${page}">${label} ↗</button>`;
  const panel=(label,page,body)=>`<section class="crm-block sv-card"><header><h2>${label}</h2>${edit(page)}</header>${body}</section>`;
  const empty=v=>`<p class="sv-hint">${v}</p>`;
  function scene(s,a){
    const pair=v=>v?esc(v):"—";
    const rows=a.checks.map(c=>{
      const gap=c.state==="未达标"?(c.op==="≤"?"超出 ":"还差 ")+c.gap+" "+(c.key==="quality"?"个百分点":c.unit):"";
      return `<tr><td>${esc(c.label)}<small>${c.unit}</small></td>
        <td>${c.goal?c.op+" "+pair(c.goal):"—"}</td><td><strong>${pair(c.value)}</strong></td>
        <td>${badge(c.state,tone(c.state))}${gap?`<small class="pc-warn">${esc(gap)}</small>`:""}</td></tr>`;
    }).join("");
    return `<article class="sv-scene">
      <div class="sv-sline"><div><b>${text(s.department)}</b>　${text(s.scene)}</div>${badge(a.status,tone(a.status))}</div>
      ${details([["使用人数",s.users],["高峰时段与业务量",s.peak],["业务效果与响应要求",s.expected],["优先级",s.priority]])}
      ${s.inputs||s.outputs?`<div class="sv-context">输入 ${pair(s.inputs)} / 输出 ${pair(s.outputs)} token</div>`:""}
      ${s.workload?`<p>${text(s.workload)}</p>`:""}
      ${rows?`<table class="sv-checks"><thead><tr><th>指标</th><th>目标</th><th>实测</th><th>核对结果</th></tr></thead><tbody>${rows}</tbody></table>`:
        empty("尚未填写量化目标和实测值。")}
      ${a.source?`<small>${esc(a.source)}　</small>`:""}${s.basis?`<small>依据　${text(s.basis)}</small>`:""}
    </article>`;
  }
  function mount(ctx,host,obj,part="base"){
    const {client,button,who,block,wan,status}=ctx.ui;
    const {run:r,terms:t,survey:a,progress:p}=obj,customer=client(r.deal);
    const deal=ctx.data.deals.find(d=>d.code===r.deal);
    const active=XF.pocWork.open(obj);
    host.innerHTML=`<div class="pc-row pc-return">${button("return","← 返回项目列表")}<div class="pc-actions">
      ${button("edit","编辑项目",r.code)}${button("deal","登记商机结果",r.deal)}</div></div><div id="sv-report"></div>`;
    const report=host.querySelector("#sv-report");
    const visits=customer.history.filter(v=>v.deal===r.deal);
    const logs=visits.filter(v=>r.start&&v.day<r.start);
      const budget=t.budget?Number(t.budget).toLocaleString("zh-CN",{maximumFractionDigits:2})+" 元":"待确认";
      const when=a.days==null||!active?"":a.days<0?"已过 "+(-a.days)+" 天":a.days===0?"今天采购":"距采购 "+a.days+" 天";
      const intro=`<section class="sv-hero crm-block">
        <div class="sv-heading"><div><div class="sv-key">${text(r.code)}　/　机会点 ${text(r.deal)}　·　${text(deal.product)}　·　${text(r.stage)}</div>
        <h2>${text(customer.name)} · ${text(r.title)} <span>${badge(t.account_level+"客户")}${badge(t.project_level+"项目")}</span></h2>
        <p>${text(t.industry)}　·　${text(t.region)}　·　${text(customer.office)}　·　技术 ${r.result}　·　客户 ${r.accepted}　·　商机 ${status(deal,t)}</p></div>
        <div class="pc-actions"><button data-pc="records" data-key="${esc(r.deal)}">交流记录 · ${visits.length}</button>${button("decision","登记验收",r.code,"primary")}</div></div>
        ${details([["预算 · "+t.approval,budget],["预计采购日期", [t.purchase,when].filter(Boolean).join(" · ")],["销售对接人",who(t)],["产品经理",r.manager||t.pm]])}
        </section>`;
      const focus=panel("项目概况","project",`<div class="sv-sline"><b>${text(r.title)}</b><div>${r.categories.split("、").filter(Boolean).map(v=>badge(v)).join("")}</div></div>
        ${details([["主要应用场景",t.application],["支持方式",r.support_mode],["采购目标",r.objective],["客户技术对接人",r.technical_contact],["前期沟通",r.contacted+(r.start?" · 测试前 "+logs.length+" 条 CRM 记录":"")],["计划测试周期",(r.start||"待定")+" 至 "+(r.end||"待定")]])}
        <p><b>测试重点</b>　${text(r.focus)}</p>${r.brief?`<p><b>前期沟通要点</b>　${text(r.brief)}</p>`:""}
        ${r.performance?`<p><b>模型性能需求</b>　${text(r.performance)}</p>`:""}`);
      const cards=obj.scenes.map((s,i)=>scene({...s,basis:a.scenarios[i].basis},a.scenarios[i])).join("");
      const scenarios=panel("部门需求与最近实测","scenes",cards?`<div class="sv-totals">
        ${badge(a.passed+" 个已达标","good")}${badge(a.failed+" 个未达标","bad")}${badge(a.incomplete+" 个待核验","wait")}</div>
        ${cards}<small>按场景核对已填目标。实测并发低于目标时，其他性能结果仅作参考。各部门峰值不直接相加。人工技术结论单独登记。</small>`:empty("没有业务场景记录。请分部门填写目标并发和验收要求。"));
      const notes=panel("核查建议 · "+a.findings.length,"project",`<button class="sv-action" data-survey-edit="result"><b>${text(obj.recommendation[0])} ↗</b>
        <small>${text(obj.recommendation[1])}</small></button>`+a.findings.map(f=>`<button class="sv-action" data-survey-edit="${f.page}">
        <b class="${f.urgent?"pc-warn":""}">${esc(f.title)} ↗</b><small>${esc(f.note)}</small></button>`).join("")||empty("未触发调研提醒，请继续按客户验收标准复核。"));
      const hardware=obj.hardware.map(h=>`<div class="sv-detail"><b>${text(h.device)}${h.units?" × "+text(h.units)+" 台":""}</b>
        ${details([["CPU",h.cpu],["单机内存",h.ram?h.ram+" GB":""],["加速卡",[h.accelerator,h.cards?h.cards+" 卡 / 台":""].filter(Boolean).join(" · ")],
        ["单卡显存",h.vram?h.vram+" GB":""],["存储",h.disk],["网络",h.nic]])}<p>软件栈　${text(h.stack)}</p></div>`).join("");
      const site=panel("现场与硬件","site",`<div class="sv-sline"><b>${text(r.support_mode)}</b>${badge(r.site==="不适用"?"现场不适用":"现场"+r.site)}</div>
        ${r.model_state==="不涉及"?"":details([["模型",r.model||r.model_state],["精度 / 量化",r.precision],["数据与授权",r.dataset],["微调",r.tuning],["算法开发",r.algorithm],["知识库",r.knowledge],["远程授权",r.access]])}
        ${r.ai_scope?`<p>${text(r.ai_scope)}</p>`:""}
        <p>供电 ${text(r.power)} · 机柜与散热 ${text(r.cooling)} · 网络 ${text(r.network)}</p>
        ${r.site_note?`<p>${text(r.site_note)}</p>`:""}${hardware||empty("测试硬件尚未登记。")}`);
      const competition=panel("竞品交付与客户反馈","rivals",`<p>主要竞争对手　${text(t.competitor)}</p>`+obj.rivals.map(c=>`<div class="sv-detail">
        <div class="sv-sline"><b>${text(c.vendor)}</b>${badge("满意度 · "+c.satisfaction)}</div>
        <p>交付　${text(c.delivery)}</p><p>测试　${text(c.trial)}</p><p>报价与交付期　${text(c.offer)}</p><p>我方优势　${text(c.edge)}</p><small>${text(c.source)}　${text(c.proof)}</small></div>`).join(""));
      const tests=panel("差异化与验收","rivals",`<p>技术结论　${text(r.result)}　·　客户确认　${text(r.accepted)}</p>`+
        obj.tests.map(m=>`<div class="sv-detail"><div class="sv-sline"><b>${text(m.metric)}</b>${badge(m.verdict)}</div>
          ${details([["验收标准",m.criteria],["差异化主张",m.advantage],["我方实测",m.ours],["竞品结果",m.other]])}
          <small>影响采购　${text(m.influence)}　·　依据　${text(m.evidence)}</small></div>`).join(""));
    const tabs={base:"项目概况",scenes:"需求调研",rivals:"竞争分析",site:"环境与方案",tasks:"测试记录",result:"投入与验收"};
    const calls=panel("前期沟通","project",details([["沟通确认",r.contacted],["现场拜访",visits.filter(x=>x.channel==="现场拜访").length+" 次"],
      ["首次交流",visits.at(-1)?.day],["最近交流",visits[0]?.day],["技术决策人",t.technical],["采购决策人",t.buyer]])+
      `<p>${text(r.brief||t.need)}</p>${button("records","查看全部交流记录",r.deal)}`);
    const evidence=panel("测试与决策","result",`<b>${p.advice}</b>
      ${obj.acceptance_problem?`<p class="pc-warn">原结论待核验，未计入技术通过。 ${text(obj.acceptance_problem)}</p>`:""}
      ${details([["已通过任务",p.passed+" / "+p.total+" 项"],["实测 / 复测",p.attempts+" / "+p.repeats+" 次"],
        ["投入决策",r.decision],["客户认可",r.accepted],["已报投入（万元）",wan(obj.actual)],["下一步",r.next]])}
      ${obj.flags.map(v=>badge(v,"bad")).join(" ")}`);
    const review=panel("投入与支持","resources",`<p>预计 ${wan(obj.planned)} 万元 · 已报 ${wan(obj.actual)} 万元 · ${obj.unreported} 项未报</p>
      ${obj.resources.map(v=>`<div class="sv-detail">${v.kind}　${text(v.name)}<small>　计划 ${v.plan} · 已报 ${text(v.used)} · 单价 ${text(v.price)} 元</small></div>`).join("")}
      ${obj.supports.map(v=>`<div class="sv-detail">${text(v.request)} · ${text(v.lead)} · ${text(v.due)} · ${v.state}</div>`).join("")}
      <p>${text(r.plan_note)}</p>`);
    const decision=panel("技术验收与商业结果","result",details([["投入",r.decision],["技术结论",r.result],["实际验证日",r.finished],["客户确认",r.accepted],
      ["商机进展",status(deal,t)],["预计签约",t.sign],["成交合同",deal.contract],["失单原因",t.loss]])+`<p>依据　${text(r.reason)}</p><p>下一步　${text(r.next)}</p>`);
    const tasks=block("测试记录 · "+p.total+" 项任务",`<p>${p.advice}　·　实测 ${p.attempts} 次，其中复测 ${p.repeats} 次</p>
      ${p.total?XF.pocWork.taskRows(ctx,XF.pocWork.entries(obj),true):empty("尚无独立任务。原有调研和技术验收材料保留在相应分区。")}`,
      button("newtask","＋ 添加任务",r.code));
    const columns=(left,right)=>`<div class="sv-columns"><div>${left}</div><div>${right}</div></div>`;
    const content={base:columns(focus+evidence,notes+calls), scenes:columns(scenarios,calls),rivals:columns(competition,tests),
      site:columns(site,review),tasks:tasks+columns(scenarios,tests),result:columns(decision+tests,review)};
    const draw=k=>{
      ctx.ui.state.part=k;
      report.innerHTML=intro+`<div class="pc-actions pc-sections">${Object.entries(tabs).map(([id,name])=>`<button data-part="${id}" aria-pressed="${k===id}">${name}</button>`).join("")}</div>${content[k]}`;
    };
    host.onclick=e=>{
      const el=e.target.closest("button");
      if(!el)return;
      if(el.dataset.part)draw(el.dataset.part);
      if(el.dataset.surveyEdit)XF.pocForm.edit(ctx,obj,null,el.dataset.surveyEdit);
    };
    draw(Object.hasOwn(tabs,part)?part:"base");
  }
  // Count each measured scenario once per metric. Never average unlike performance targets.
  function gaps(ctx,host){
    const labels={concurrency:"并发",ttft:"首字延迟 P95",speed:"总吞吐",quality:"准确率"};
    const deals=new Map(ctx.data.deals.map(d=>[d.code,d]));
    let metric="",status="all",page=0;
    host.innerHTML=`<header><h2>跨项目测试缺口</h2><select id="sv-cohort" aria-label="测试范围">
      <option value="">全部项目</option><option value="open">在跟商机</option><option value="closed">已结案商机</option></select></header>
      <div class="sv-metrics"></div><div class="sv-cases"></div>
      <p>每个项目的每个场景取最新实测，复测不重复计数。缺口率 = 未达标数 ÷ 可比数。缺目标、待实测、条件不可比的记录单列，目标和实测都为空的指标不计入。点击指标可核对明细。</p>`;
    const cohort=host.querySelector("select"),grid=host.querySelector(".sv-metrics"),cases=host.querySelector(".sv-cases");
    function paint(){
      const stats=Object.keys(labels).map(k=>({key:k,list:[],fail:0,valid:0}));
      for(const o of ctx.results.records){
        const d=deals.get(o.run.deal);
        if(cohort.value&&((cohort.value==="open")!==(d.outcome==="open")))continue;
        o.survey.scenarios.forEach((a,i)=>{
          for(const c of a.checks){
            const group=stats.find(g=>g.key===c.key);
            if(c.state==="未达标")group.fail++;
            if(["未达标","达标"].includes(c.state))group.valid++;
            group.list.push({o,c,s:o.scenes[i],client:ctx.people.get(d.customer).name});
          }
        });
      }
      if(!metric)metric=stats.slice().sort((a,b)=>b.fail-a.fail||b.list.length-a.list.length)[0].key;
      grid.innerHTML=stats.map(g=>`<button data-index="${g.key}" aria-pressed="${g.key===metric}">
        <b>${labels[g.key]}</b><strong>${g.valid?(100*g.fail/g.valid).toFixed(1)+"%":"—"}</strong>
        <i><i style="width:${g.valid?100*g.fail/g.valid:0}%"></i></i>
        <small>${g.fail} / ${g.valid} 可比项未达标 · ${g.list.length-g.valid} 待核</small></button>`).join("");
      const group=stats.find(g=>g.key===metric);
      const rank=c=>c.state==="未达标"?0:c.state==="达标"?2:1;
      const list=group.list.filter(v=>status==="all"||String(rank(v.c))===status)
        .sort((a,b)=>rank(a.c)-rank(b.c)||(a.o.terms.purchase||"9999").localeCompare(b.o.terms.purchase||"9999"));
      const rows=list.slice(page*6,page*6+6).map(({o,c,s,client})=>{
        const value=c.gap&&c.state==="未达标"?`<small class="pc-warn">${c.op==="≤"?"超出":"还差"} ${esc(c.gap)} ${c.key==="quality"?"个百分点":c.unit}</small>`:"";
        return `<tr><td><button class="text" data-pc="detail" data-key="${esc(o.run.code)}">${text(o.run.code)} · ${text(client)}</button>
          <small>${text(o.terms.project_level)}项目 · 预计采购 ${text(o.terms.purchase)}</small></td>
          <td>${text(s.scene)}<small>${text(s.department)}</small></td>
          <td>${c.goal?c.op+" "+text(c.goal):"—"} / ${text(c.value)} ${c.unit}</td>
          <td>${badge(c.state,tone(c.state))}${value}</td></tr>`;
      }).join("");
      cases.innerHTML=`<div class="sv-sline"><b>${labels[metric]} · ${list.length} 项</b><select aria-label="核对状态">
        <option value="all">全部结果</option><option value="0">未达标</option><option value="1">待核验</option><option value="2">达标</option></select></div>
        ${rows?`<div class="mini-scroll"><table class="mini-table"><thead><tr><th>POC / 客户</th><th>场景 / 部门</th><th>目标 / 实测</th><th>核对结果</th></tr></thead><tbody>${rows}</tbody></table></div>`:empty("没有匹配的场景记录。")}
        <div class="pc-actions">${page?'<button data-jump="-1" class="text">上一页</button>':""}${(page+1)*6<list.length?'<button data-jump="1" class="text">下一页</button>':""}</div>`;
      cases.querySelector("select").value=status;
    }
    host.onchange=e=>{page=0;if(e.target===cohort){metric="";status="all";}else status=e.target.value;paint();};
    host.onclick=e=>{
      const b=e.target.closest("button");if(!b)return;
      if(b.dataset.index){metric=b.dataset.index;page=0;status="all";paint();}
      if(b.dataset.jump){page+=Number(b.dataset.jump);paint();}
    };
    paint();
  }
  XF.pocSurvey={mount,gaps};
})();
