/* 人力资源与伙伴经营共用台账表格。 */
(() => {
  "use strict";
  const {esc, fmt} = XF;
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const amount = n => n == null ? "—" : n.toLocaleString("zh-CN",{maximumFractionDigits:2});
  const ready = () => document.dispatchEvent(new CustomEvent("xf:ready"));
  const pocCounts=async source=>XF.api("crm/poc/summary",{workspace:source==="demo"?"demo":"local"}).catch(()=>null);
  function pocCell(p,staff){
    if(!p)return "—";
    const amount=p.known?(staff?numDays(p.days)+" 人天":(p.cost/1e6).toLocaleString("zh-CN",{maximumFractionDigits:4})+" 万元"):"投入未报";
    return cell(p.n+" 个项目 · "+amount,p.deals+" 笔关联 · "+p.won+" / "+(p.won+p.lost)+" 笔结案成交");
  }
  const numDays=v=>(v/100).toLocaleString("zh-CN",{maximumFractionDigits:2});
  const cell = (text, sub) => `<strong>${esc(text)}</strong>${sub?`<small>${esc(sub)}</small>`:""}`;
  function shell(domain, href, title, meta, tools) {
    document.title=title+" · xBoss";
    document.body.className="compact-report compact-"+domain;
    const main=document.querySelector("main");
    main.className="page";
    main.innerHTML=`<header class="screen-head">
        <div class="title-block"><h1>${title}</h1><div class="sub" id="mini-source">正在读取台账…</div></div>
        <div class="toolbar">${tools}</div></header>
      ${domain==="hr"&&!params.has("sheet")?'<nav class="eff-tabs" aria-label="人力资源"></nav>':""}
      <section class="mini-stats" aria-label="主要指标"></section>
      <section class="card mini-report">
        <div class="mini-head"><h2 id="mini-title"></h2><div id="mini-filters"></div></div>
        <div id="mini-data" aria-live="polite">正在加载…</div>
        <div class="mini-foot"><span id="mini-note"></span><div id="mini-pages"></div></div>
      </section>`;
    XF.renderNav(href,{app:domain,meta});
  }
  function stats(values) {
    document.querySelector(".mini-stats").innerHTML=values.map(([label,value,unit,sub])=>
      `<div class="card"><span>${esc(label)}</span><strong>${esc(value)}<small>${esc(unit)}</small></strong>
        <small>${esc(sub)}</small></div>`).join("");
  }
  function fail(err) {
    $("mini-source").textContent="台账读取失败";
    $("mini-title").textContent="暂时无法展示数据";
    $("mini-note").textContent="";
    $("mini-data").innerHTML=`<div class="mini-empty" role="alert">${esc(err.message)} <button class="btn">重新加载</button></div>`;
    $("mini-data").querySelector("button").onclick=()=>location.reload();
  }
  function table(head, body, label) {
    return `<div class="mini-scroll" tabindex="0" aria-label="${label}"><table class="mini-table">
      <thead><tr>${head.map(h=>`<th scope="col">${h}</th>`).join("")}</tr></thead>
      <tbody>${body.join("")}</tbody></table></div>`;
  }
  function paginate(rows, header, render, reset) {
    const size=20, pages=Math.ceil(rows.length/size);
    let page=0;
    function draw() {
      const list=rows.slice(page*size,(page+1)*size);
      $("mini-data").innerHTML=list.length?table(header,list.map(render),$("mini-title").textContent):
        `<div class="mini-empty">当前筛选没有匹配记录。${reset?'<button class="btn">清除筛选</button>':""}</div>`;
      if(!list.length && reset)$("mini-data").querySelector("button").onclick=reset;
      $("mini-pages").innerHTML=pages>1?`<button type="button" class="btn" data-step="-1" ${page?"":"disabled"}>上一页</button>
        <span>${page+1} / ${pages}</span><button type="button" class="btn" data-step="1" ${page+1===pages?"disabled":""}>下一页</button>`:"";
    }
    $("mini-pages").onclick=e=>{
      const step=Number(e.target.dataset.step);
      if (!step) return;
      page+=step;draw();
      $("mini-title").scrollIntoView({block:"start"});
    };
    draw();
  }

  async function partners() {
    const byOwner=params.get("view")==="owners";
    const href="pt-cockpit.html"+(byOwner?"?view=owners":"");
    const pending=XF.api("partner/directory");
    shell("partner",href,"伙伴经营",pending,'<a class="btn" href="sources.html#partner">管理伙伴台账 ↗</a>');
    XF.agent.register("pt-cockpit.html",{getState:()=>({view:byOwner?"owners":"partners"})});
    try {
      const data=await pending, rows=data.rows;
      const poc=byOwner?null:await pocCounts(data.source);
      const source=(data.source==="demo"?"演示台账":data.name)+" · 截至 "+data.as_of;
      const groups=new Map();
      for(const p of rows){
        for(const o of p.owners.length?p.owners:[null]){
          // 工号是唯一关联键。只有姓名时不可把不同伙伴下的同名员工认作同一人。
          const id=!o?"unassigned":o.matched?"id:"+o.code:JSON.stringify([p.pid,o.code,o.name]);
          if (!groups.has(id)) groups.set(id,{owner:o,partners:[]});
          groups.get(id).partners.push(p);
        }
      }
      const linked=rows.filter(r=>r.owners.length&&r.owners.every(o=>o.matched)).length;
      const absent=rows.filter(r=>!r.owners.length).length;
      const unique=[...groups.values()].filter(g=>g.owner?.matched).length;
      stats([["在册伙伴",fmt.int(rows.length),"家","按伙伴档案去重"],
             ["已匹配负责人",unique,"人","按人员台账工号关联"],
             ["待核对工号",rows.length-linked-absent,"家","缺少工号或未匹配到人员"],
             ["未填负责人",absent,"家","伙伴台账中未填写"]]);
      $("mini-filters").innerHTML=`<input class="select" id="mini-search" type="search" placeholder="伙伴、编码、负责人或工号" aria-label="搜索伙伴或负责人">
        <select id="mini-status" class="select" aria-label="负责人匹配状态">
          <option value="">全部状态</option><option value="linked">已匹配</option>
          <option value="check">待核对工号</option><option value="empty">未填负责人</option>
        </select>`;
      const search=$("mini-search"), status=$("mini-status");
      const badge=o=>!o?'<span class="mini-flag">未填写</span>':o.matched?
        '<span class="mini-flag good">已匹配</span>':'<span class="mini-flag">待核对工号</span>';
      const owner=o=>o?cell(o.name||"姓名待补",[o.code,o.dept].filter(Boolean).join(" · ")):"—";
      const info=p=>cell(p.name,p.code);
      const matches=(list,q)=>list.some(s=>s&&s.toLowerCase().includes(q));
      const partnerMatches=(p,q)=>matches([p.name,...p.aliases,p.code,p.industry,p.regions],q);
      const ownerMatches=(o,q)=>o&&matches([o.name,o.code,o.dept],q);
      const reset=()=>{search.value=status.value="";draw();};
      function draw() {
        const q=search.value.trim().toLowerCase();
        $("mini-source").textContent=source+(q||status.value?" · 指标卡显示全台账，筛选仅影响列表":"");
        if (byOwner) {
          const items=[...groups.values()].filter(({owner:o})=>!status.value||status.value===(!o?"empty":o.matched?"linked":"check"))
            .map(g=>({...g,partners:!q||ownerMatches(g.owner,q)?g.partners:g.partners.filter(p=>partnerMatches(p,q))}))
            .filter(g=>g.partners.length).sort((a,b)=>Number(!a.owner)-Number(!b.owner)||b.partners.length-a.partners.length);
          $("mini-title").textContent="负责人对应 · "+items.length+" 组";
          $("mini-note").textContent="一位负责人可对应多家伙伴。未匹配的记录按伙伴分列，未填负责人单独归组。";
          paginate(items,["负责人 / 工号","对应伙伴","伙伴数","岗位","匹配状态"],g=>{
            const list=g.partners.map(p=>esc(p.name)+(p.code?`（${esc(p.code)}）`:""));
            const names=list.length>2?`<details><summary>${list.slice(0,2).join("、")} 等 ${list.length} 家</summary>
              <div class="mini-names">${list.slice(2).join("、")}</div></details>`:list.join("、");
            return `<tr><td>${owner(g.owner)}</td><td>${names}</td><td><strong>${list.length}</strong></td>
              <td>${esc(g.owner?.position||"—")}</td><td>${badge(g.owner)}</td></tr>`;
          },reset);
        } else {
          const items=rows.filter(p=>{
            const state=!p.owners.length?"empty":p.owners.every(o=>o.matched)?"linked":"check";
            return (!status.value||status.value===state)&&(!q||partnerMatches(p,q)||p.owners.some(o=>ownerMatches(o,q)));
          });
          $("mini-title").textContent="伙伴信息 · "+items.length+" 家";
          $("mini-note").textContent="同一伙伴有多位负责人时全部列出。仅工号匹配同来源人员台账后显示部门。";
          $("mini-note").textContent+=poc&&!poc.unavailable?" POC 按伙伴编号显示当前累计投入，成交按商机去重。":" 暂无同来源 POC 数据。";
          paginate(items,["伙伴名称 / 编码","负责人 / 工号及部门","行业 / 覆盖区域","伙伴池","认证级别","POC 参与及转化"],p=>
            `<tr><td>${info(p)}</td>
              <td>${p.owners.map(o=>`<div class="mini-owner"><div>${owner(o)}</div>${badge(o)}</div>`).join("")||badge(null)}</td>
              <td>${cell(p.industry,p.regions)}</td><td>${esc(p.pool)}</td><td>${esc(p.tier_label)}</td><td>${pocCell(poc?.partners[p.pid],false)}</td></tr>`,reset);
        }
      }
      search.oninput=status.onchange=draw;
      draw();ready();
    } catch(err) { fail(err); }
  }

  function personal(d,poc) {
    $("mini-title").textContent="个人效益";
    $("mini-note").textContent="统计至 "+d.as_of+"，金额单位为万元。先取个人累计销售额，缺失时仅采用明确的销售或签单口径。拜访按工号逐月取月报，缺月用 CRM 现场记录补充。同月不叠加。「—」表示未提供，月度指标仅合计已报月份。";
    $("mini-filters").innerHTML=`<input type="search" class="select" id="person-search" aria-label="搜索人员" placeholder="姓名、工号或岗位">
      <select class="select" id="person-dept" aria-label="部门"><option value="">全部部门</option>
        ${d.departments.map(v=>`<option>${esc(v)}</option>`).join("")}</select>
      <select class="select" id="person-sort" aria-label="排序"><option value="sales">按销售额</option><option value="visits">按拜访次数</option>
        <option value="target">按年度目标</option><option value="expense">按报销金额</option></select>`;
    $("mini-note").textContent+=poc&&!poc.unavailable?" POC 按工号统计参与项目数和已报人天，包含负责人和参与人，同一项目只计一次，不计入销售额。":" 暂无同来源 POC 数据。";
    const search=$("person-search"),dept=$("person-dept"),sort=$("person-sort");
    if(d.departments.includes(params.get("dept")))dept.value=params.get("dept");
    const cash=v=>v==null?"—":Number(v).toLocaleString("zh-CN",{maximumFractionDigits:6});
    const coverage=(r,k)=>r.details.filter(m=>m[k]!=null).length;
    const summary=(r,k)=>cell(cash(r[k]),r[k]!=null?coverage(r,k)+" / "+r.months+" 月":"");
    const reset=()=>{search.value=dept.value="";draw();};
    function draw(){
      const q=search.value.trim().toLowerCase(),key=sort.value;
      const rows=d.rows.filter(r=>(!dept.value||dept.value===r.dept)&&[r.emp_id,r.name,r.position].some(v=>v.toLowerCase().includes(q)))
        .sort((a,b)=>(b[key]??-Infinity)-(a[key]??-Infinity));
      const counted=k=>rows.filter(r=>r[k]!=null).length;
      const sum=k=>counted(k)?cash(rows.reduce((s,r)=>s+Math.round((r[k]??0)*1e6),0)/1e6):"—";
      stats([["筛选人数",rows.length,"人","按工号核对"],
        ["个人销售额合计",sum("sales"),"万元",counted("sales")+" 人有数据 · 跨岗位可能重复"],
        ["客户拜访",sum("visits"),"次",counted("visits")+" 人有数据"],
        ["报销金额",sum("expense"),"万元",counted("expense")+" 人有数据"]]);
      paginate(rows,["姓名 / 工号","销售额","客户拜访","年度目标 / 口径","报销金额","新增商机","部门 / 岗位","POC 参与及转化","月度明细"],r=>{
        const detail=r.details.map(m=>`<tr><td>${m.month}</td><td>${cash(m.visits)}</td><td>${m.source||"—"}</td>
          <td>${cash(m.crm)}</td><td>${cash(m.expense)}</td><td>${cash(m.opportunities)}</td></tr>`);
        return `<tr><td>${cell(r.name,r.emp_id)}</td><td>${cell(cash(r.sales),r.sales_source)}</td><td>${summary(r,"visits")}</td>
          <td>${cell(cash(r.target),r.excluded||r.metric)}</td><td>${summary(r,"expense")}</td><td>${summary(r,"opportunities")}</td>
          <td>${cell(r.dept,r.position)}</td><td>${pocCell(poc?.employees[r.emp_id],true)}</td><td><button class="mini-expand" aria-expanded="false">展开明细</button></td></tr>
          <tr hidden class="mini-parts"><td colspan="9">${table(["月份","计入拜访","取数来源","CRM 现场记录","报销金额","新增商机"],detail,"个人月度明细")}</td></tr>`;
      },reset);
      $("export").disabled=!rows.length;
      $("export").onclick=()=>XF.downloadCSV("个人效益_"+d.as_of+".csv",
        ["工号","姓名","部门","岗位","销售额（万元）","销售额来源","客户拜访次数","拜访有数月","年度目标（万元）","口径","报销金额（万元）","报销有数月","新增商机","在岗月数"],
        rows.map(r=>[r.emp_id,r.name,r.dept,r.position,r.sales,r.sales_source,r.visits,coverage(r,"visits"),r.target,r.excluded||r.metric,r.expense,coverage(r,"expense"),r.opportunities,r.months]));
    }
    search.oninput=dept.onchange=sort.onchange=draw;
    draw();
  }
  async function productivity() {
    const dept=params.get("view")==="dept", person=params.get("view")==="person";
    const href="hr-efficiency.html"+(dept?"?view=dept":person?"?view=person":"");
    const meta=HR.getMeta();
    shell("hr",href,"人力资源",meta,'<div id="f-bg"></div><div id="f-line"></div><button class="btn" id="export" disabled>导出 CSV</button>');
    const tabs=document.querySelector(".eff-tabs");
    let bg=params.getAll("bg"), line=params.getAll("line"), msLine, request=0;
    const score=n=>n==null?"—":`<span class="mini-flag ${n>=1?"good":""}">${fmt.pct(n)}</span>`;
    const bar=(n,max)=>n==null?"—":`<span class="mini-amount">${amount(n)}<i style="width:${max?Math.max(0,100*n/max):0}%"></i></span>`;
    const sort=(a,b)=>(b??-Infinity)-(a??-Infinity);
    function render(d,departments) {
      const k=d.kpis;
      const rows=departments?.rows||d.rows.filter(r=>!r.cadre&&!r.support);
      const count=key=>rows.reduce((n,r)=>n+r[key],0);
      const comparable=dept?count("comparable"):0;
      const rate=dept?(comparable?count("met")/comparable:null):k.attain;
      stats([["年化人均收入",amount(k.per_head_rev),"万元 / 人","按实际在岗月数折算"],
             ["累计收入",amount(k.revenue),"万元","所选 BP 线合计"],
             ["在岗人数",k.heads+k.partners,"人",`正式 ${k.heads} · 合作 ${k.partners}`],
             [dept?"进度达标占比":"岗位人效达成",fmt.pct(rate),"",dept?"按可比较人员统计":"按可比岗位人数加权"]]);
      $("mini-title").textContent=dept?"部门平均效益":"各岗位人均产出";
      $("mini-note").textContent=dept?"共用 BP 线的部门不分摊收入。展开分项可按同一产出口径比较。":
        "年化人均产出按承担产出人员的在岗月数折算。团队和支撑岗位不参与比较，不同产出口径不合计。";
      $("mini-filters").textContent="金额单位 · 万元";
      const headers=dept?["部门 / 事业群","年化人均收入","在岗人数","累计收入","达标 / 可比","达标占比","产出分项"]:
        ["岗位 / 产出口径","年化人均产出","预期人均产出","人效达成","在岗人数","累计产出"];
      const max=Math.max(0,...rows.map(r=>(dept?r.annual:r.per_head)??0));
      rows.sort((a,b)=>dept?sort(a.annual,b.annual):sort(a.attain,b.attain));
      function department(r) {
        const parts=r.parts.map(p=>`<tr><td>${esc(p.metric)}</td><td>${p.count}</td><td>${amount(p.output)}</td>
          <td>${amount(p.annual)}</td><td>${score(p.attain)}</td></tr>`);
        return `<tr><td>${cell(r.dept,r.bg)}</td><td>${r.shared?"共用 BP 线":bar(r.annual,max)}</td>
          <td>${r.count}</td><td>${amount(r.revenue)}</td><td>${r.met} / ${r.comparable}</td><td>${score(r.comparable?r.met/r.comparable:null)}</td>
          <td>${parts.length?'<button class="mini-expand" aria-expanded="false">展开分项</button>':"—"}</td></tr>
          <tr hidden class="mini-parts"><td colspan="7">${table(["产出口径","承担人数","累计产出","年化人均产出","进度达成"],parts,"部门分项")}</td></tr>`;
      }
      function job(r) {
        return `<tr><td>${cell(r.position,r.metric)}</td><td><strong>${amount(r.per_head)}</strong></td>
          <td>${amount(r.expected)}</td><td>${score(r.attain)}</td><td>${r.heads+r.partners}</td><td>${amount(r.output)}</td></tr>`;
      }
      paginate(rows,headers,dept?department:job);
      $("export").disabled=!rows.length;
      $("export").onclick=()=>XF.downloadCSV((dept?"部门平均效益":"人均效益")+"_"+d.period+"_万元.csv",
        dept?["事业群","部门","年化人均收入","在岗人数","累计收入","达标人数","可比人数","达标占比"]:
          ["岗位","产出口径",...headers.slice(1)], rows.map(r=>dept?
          [r.bg,r.dept,r.annual,r.count,r.revenue,r.met,r.comparable,r.comparable?fmt.pct(r.met/r.comparable):""]:
          [r.position,r.metric,r.per_head,r.expected,fmt.pct(r.attain),r.heads+r.partners,r.output]));
    }
    $("mini-data").onclick=e=>{
        const b=e.target.closest(".mini-expand");
        if(!b)return;
        const extra=b.closest("tr").nextElementSibling;
        extra.hidden=!extra.hidden;
        b.textContent=(extra.hidden?"展开":"收起")+(person?"明细":"分项");
        b.setAttribute("aria-expanded",String(!extra.hidden));
      };
    async function load() {
      const serial=++request;
      $("export").disabled=true;
      document.querySelector(".mini-stats").replaceChildren();
      $("mini-data").textContent="正在读取人效数据…";
      $("mini-pages").replaceChildren();
      const links=XF.domainTabs.hr.map(([url,label])=>{
        const dest=url+(bg.length||line.length?(url.includes("?")?"&":"?")+XF.toQuery({bg,line}):"");
        return `<a href="${esc(dest)}" ${url===href?'aria-current="page"':""}>${label}</a>`;
      });
      tabs.innerHTML=links.join("");
      XF.ops.replaceDetail(tabs.querySelector('[aria-current="page"]').href);
      try {
        const [d,departments,m]=await Promise.all([HR.api(person?"personal":"efficiency",{bg,line}),dept?HR.api("productivity",{view:"dept",bg,line}):null,meta]);
        if (serial!==request)return;
        $("mini-source").textContent=(m.source==="demo"?"演示台账":m.name)+" · "+d.period;
        const names=person?d.lines:d.lines.filter(l=>!bg.length||bg.includes(l.bg)).map(l=>l.line);
        if (!msLine)msLine=XF.multiSelect($("f-line"),{label:"BP 线",options:names,value:line,onChange:v=>{line=v;load();}});
        else msLine.setOptions(names);
        if(person){
          const poc=await pocCounts(m.source);
          if(serial!==request)return;
          personal(d,poc);
        }else render(d,departments);
        ready();
      }catch(err){if(serial===request)fail(err);}
    }
    try {
      const msBg=XF.multiSelect($("f-bg"),{label:"事业群",options:(await meta).options.bg,value:bg,
        onChange:v=>{bg=v;line=[];if(msLine)msLine.value=[];load();}});
      XF.agent.register("hr-efficiency.html",{getState:()=>({bg,line,view:dept?"dept":person?"person":"job"}),
        async set_filters({filters:f,mode}) {
          bg=f.bg??(mode==="replace"?[]:bg);line=f.bp_line??(mode==="replace"||f.bg?[]:line);
          msBg.value=bg;if(msLine)msLine.value=line;await load();
          return line.join("、")||bg.join("、")||"全部 BP 线";
        },
        export_data(){ $("export").click();return "已导出人效表"; }});
      await load();
    }catch(err){fail(err);}
  }
  async function evidence(domain) {
    const page=domain==="hr"?"hr-efficiency.html":"pt-cockpit.html";
    const pending=XF.api(domain+"/evidence",Object.fromEntries(params));
    shell(domain,page+"?sheet="+params.get("sheet"),"问题明细",pending,"");
    XF.agent.register(page,{getState:()=>({sheet:params.get("sheet")})});
    try {
      const d=await pending;
      document.title=d.title+" · xBoss";
      $("mini-source").textContent=(d.source==="demo"?"演示台账":d.name)+" · 截至 "+d.as_of;
      $("mini-title").textContent=d.title+" · "+d.rows.length+" 条";
      $("mini-note").textContent="按提问或图表所选范围显示。横线表示未填报或不适用。";
      paginate(d.rows,d.headers.map(esc),row=>"<tr>"+row.map(value=>
        "<td>"+esc(typeof value==="number"?amount(value):value||"—")+"</td>").join("")+"</tr>");
    } catch(err) { fail(err); }
    finally { ready(); }
  }
  const hr=location.pathname.endsWith("/hr-efficiency.html");
  if (params.has("sheet")) evidence(hr?"hr":"partner");
  else if (hr) productivity();
  else partners();
})();
