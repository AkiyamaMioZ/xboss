/* Project execution. The server derives current status from the last saved observation. */
(() => {
  "use strict";
  const {esc}=XF;
  const txt=v=>esc(v||"—");
  const badge=(v,warning=false)=>`<span class="pc-tag ${warning?"alert":""}">${esc(v)}</span>`;
  const open=o=>!["已完成","已终止","已暂停"].includes(o.run.stage);
  const opts=(values,name)=>`<option value="">${name}</option>`+[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,"zh-CN")).map(x=>`<option>${esc(x)}</option>`).join("");
  const box=(key,label,values)=>`<select id="pc-${key}" aria-label="${label}">${opts(values,label)}</select>`;
  const summary=(name,v,note)=>`<div class="card"><span>${name}</span><strong>${v}</strong><small>${note}</small></div>`;
  const input=`<input type="search" aria-label="搜索" placeholder="客户、项目、任务或负责人" id="pc-query">`;
  function history(o,t){
    const items=o.attempts.filter(a=>a.task_ref===t.task_id);
    const sc=o.scenes.find(s=>s.scene_id&&s.scene_id===t.target_scene);
    return `<div class="pc-log"><p><b>验收要求</b>　${txt(t.target)}</p><p>测试条件　${txt(t.context)}</p>
      ${sc?`<p>关联场景　${txt(sc.department)} · ${txt(sc.scene)}　目标并发 ${txt(sc.concurrency)} 路</p>`:""}
      ${items.map((a,i)=>`<article><div class="sv-sline"><b>${a.tested_on}　${i?"复测 "+i:"首次测试"} · ${txt(a.operator)}</b>${badge(a.judgment,a.judgment==="未通过")}</div>
        <p>${txt(a.observed)}</p>${sc?`<small>并发 ${txt(a.load)} 路 · 首字延迟 ${txt(a.delay)} ms · 吞吐 ${txt(a.throughput)} token/s · 准确率 ${txt(a.accuracy)}% · 口径一致 ${a.comparable}</small>`:""}
        <p>环境与整改　${txt(a.change)}</p><small>报告依据　${txt(a.report)}</small></article>`).join("")||"<p>尚未实测</p>"}</div>`;
  }
  function taskRows(ctx,list,compact=false){
    const {button,table,client}=ctx.ui;
    return table([...(compact?[]:["客户 / 项目"]),"任务与要求","负责人 / 计划完成","当前结论","操作"],list.map(({o,t,p})=>{
      const r=o.run,key=r.code;
      return `<tr>${compact?"":`<td>${button("detail",client(r.deal).name,key)}<small>${esc(r.title)}</small></td>`}
        <td><strong>${txt(t.task_name)}</strong>${t.critical==="是"?badge("关键"):""}
        <small>${txt(t.task_id)} · ${t.category} · ${txt(t.target)}</small></td>
        <td>${txt(t.assignee)}<small class="${p.overdue&&open(o)?"pc-warn":""}">${txt(t.due_on)}${p.overdue&&open(o)?" · 逾期":""}</small></td>
        <td>${badge(p.current,p.current==="未通过")}<small>${p.count?"实测 "+p.count+" 次 · 复测 "+(p.count-1)+" 次":"未开始"}</small></td>
        <td><div class="pc-actions"><button class="text" data-pc="log" data-key="${esc(key)}" data-task="${esc(t.task_id)}">查看历史</button>
        ${open(o)?["测试中","整改复测中","待验收"].includes(r.stage)?`<button class="text" data-pc="record" data-key="${esc(key)}" data-task="${esc(t.task_id)}">${p.count?"追加复测":"登记实测"}</button>`:button("edit","准备测试",key):""}</div></td></tr>`;
    }));
  }
  const entries=o=>o.tasks.map((t,i)=>({o,t,p:o.progress.items[i]}));
  function tasks(ctx,host){
    const {records,stats:s,categories}=ctx.results,{block,client,button}=ctx.ui;
    const all=records.flatMap(entries),pending=records.filter(o=>open(o)&&!o.tasks.length);
    host.innerHTML=`<section class="mini-stats">
      ${summary("测试任务",s.tasks+" 项","分属 "+records.filter(o=>o.tasks.length).length+" 个项目")}
      ${summary("待测试",s.tasks-s.tested+" 项","仅统计未开展任务")}
      ${summary("关键任务未通过",all.filter(v=>v.p.critical&&v.p.current==="未通过").length+" 项","按最近一次实测")}
      ${summary("实测记录",s.attempts+" 次","含 "+s.repeats+" 次复测")}
      ${summary("任务逾期",all.filter(v=>open(v.o)&&v.p.overdue).length+" 项","仅在办项目")}</section>
      ${block("测试任务",'<div id="pc-task-list"></div>',`<div class="pc-actions">${input}${box("kind","全部类别",categories)}${box("state","全部结论",["待测试","待核验","通过","未通过","已逾期","发生复测"])}
        <label><input id="pc-important" type="checkbox"> 仅关键任务</label></div>`)}
      ${pending.length?block("待制定测试任务",pending.map(o=>`<div class="pc-row">${button("detail",client(o.run.deal).name+" · "+o.run.title,o.run.code)}${button("newtask","＋ 添加任务",o.run.code)}</div>`).join("")):""}`;
    const $=id=>host.querySelector("#pc-"+id);
    function draw(){
      const q=$("query").value.trim().toLowerCase(),state=$("state").value,kind=$("kind").value;
      const items=all.filter(({o,t,p})=>(!kind||kind===t.category)&&(!$("important").checked||p.critical)&&
        (!state||state===p.current||state==="已逾期"&&p.overdue&&open(o)||state==="发生复测"&&p.count>1)&&
        [o.run.code,o.run.title,o.run.deal,client(o.run.deal).name,...Object.values(t)].join(" ").toLowerCase().includes(q));
      const rank=({p,o})=>!open(o)?5:p.critical&&p.current==="未通过"?0:p.overdue?1:p.current==="通过"?4:2;
      items.sort((a,b)=>rank(a)-rank(b)||(a.t.due_on||"9999").localeCompare(b.t.due_on||"9999"));
      $("task-list").innerHTML=taskRows(ctx,items);
    }
    const saved=historyState(ctx);
    for(const id of ["query","kind","state","important"]){
      const el=$(id),key=id==="important"?"checked":"value";
      el[key]=saved[id]||"";
      el.oninput=()=>{saved[id]=el[key];draw();};
    }
    draw();
  }
  function historyState(ctx){return ctx.ui.state.tasks??={};}
  function resources(ctx,host,economics){
    const {records}=ctx.results,{block,client,button,table,wan,state}=ctx.ui;
    const controls=`<div class="pc-actions">${input}<select id="pc-basis" aria-label="按资源查看"><option value="">按项目</option><option>设备</option><option>人力</option><option>其他费用</option></select></div>`;
    host.innerHTML=block("资源占用与投入",'<div id="pc-resource-list"></div>',controls)+economics;
    const root=host.querySelector("#pc-resource-list"),basis=host.querySelector("#pc-basis"),query=host.querySelector("#pc-query");
    const cost=r=>r.used?Number(r.used)*Number(r.price):null;
    const money=n=>n==null?"待报":n.toLocaleString("zh-CN",{maximumFractionDigits:2})+" 元";
    const label=r=>r.emp?(ctx.refs.employees[r.emp]||r.name)+" · "+r.emp:r.name;
    function draw(){
      const kind=state.kind=basis.value,q=(state.resource=query.value).trim().toLowerCase();
      const filtered=records.filter(o=>[o.run.title,o.run.code,client(o.run.deal).name,...o.resources.map(label)].join(" ").toLowerCase().includes(q));
      const project=o=>button("detail",client(o.run.deal).name,o.run.code)+"<small>"+esc(o.run.title)+"</small>";
      if(!kind){
        root.innerHTML=table(["客户 / 项目","资源情况","预计 / 已报（万元）","计划周期","风险与操作"],filtered.map(o=>`<tr>
          <td>${project(o)}</td><td>${o.resources.length} 项 · ${o.run.release}<small>${o.resources.filter(r=>r.kind==="人力").reduce((a,r)=>a+Number(r.used),0).toLocaleString("zh-CN")} 已报人天</small></td>
          <td>${wan(o.planned)} / ${wan(o.actual)}<small>${o.unreported} 项未报</small></td><td>${txt(o.run.start)} 至 ${txt(o.run.end)}</td>
          <td>${o.flags.filter(f=>/资源|设备/.test(f)).map(f=>badge(f,true)).join("")}${button("resources","登记投入",o.run.code)}</td></tr>`));return;
      }
      const lines=filtered.flatMap(o=>o.resources.filter(r=>kind==="其他费用"?!["人力","设备"].includes(r.kind):r.kind===kind).map(r=>({o,r})));
      lines.sort((a,b)=>label(a.r).localeCompare(label(b.r),"zh-CN"));
      root.innerHTML=table(["名称 / 来源","项目","占用 / 计划释放","释放状态","预计 / 已报数量","预计 / 已报费用"],lines.map(({o,r})=>{
        const end=r.to_day||o.run.end,released=!!r.returned||o.run.release==="已释放";
        return `<tr><td>${txt(label(r))}<small>${txt(r.origin)}</small></td><td>${project(o)}</td>
          <td>${txt(r.from_day||o.run.start)} 至 ${txt(end)}</td><td>${released?txt(r.returned||"已释放"):end&&end<ctx.data.today?badge("逾期待核",true):o.run.release}
          ${o.conflicts[o.resources.indexOf(r)].map(k=>'<small class="pc-warn">排期冲突 · '+button("detail",k,k)+'</small>').join("")}</td>
          <td>${txt(r.plan)} / ${txt(r.used)} ${kind==="设备"?"台天":kind==="人力"?"人天":"笔"}</td>
          <td>${money(Number(r.plan)*Number(r.rate))} / ${money(cost(r))}<small>${button("resources","编辑投入",o.run.code)}</small></td></tr>`;
      }));
    }
    basis.value=state.kind||"";query.value=state.resource||"";basis.onchange=query.oninput=draw;draw();
  }
  XF.pocWork={tasks,taskRows,entries,history,resources,opts,box,summary,open};
})();
