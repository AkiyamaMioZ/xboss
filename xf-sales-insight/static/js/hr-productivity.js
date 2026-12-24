/* Department summaries contain no employee identifiers. Ask for individuals only in that view. */
HR.productivity = async function(view, params, metaP, updateTabs) {
  "use strict";
  const $ = id => document.getElementById(id), {esc} = XF, U = HRUI;
  const personal = view === "person", title = personal ? "个人人效" : "部门人效";
  const table = $("eff-table"), deptSelect = $("eff-dept"), jobSelect = $("eff-pos"), search = $("eff-search");
  const amount = v => v == null ? "—" : v.toLocaleString("zh-CN", {maximumFractionDigits:2});
  const rate = n => n == null ? "—" : `<span class="eff-rate ${n>=1?"met":"below"}">${U.pct(n,1)}</span>`;
  const num = v => `<td class="r">${amount(v)}</td>`;
  const header = (labels, start, end=labels.length) => `<thead><tr>${labels.map((name,i)=>
    `<th class="${i>=start && i<end?"r":""}">${name}</th>`).join("")}</tr></thead>`;
  const size = 30;
  let bg=params.getAll("bg"), line=params.getAll("line"), dept=params.get("dept")||"", page=0;
  let data, rows=[], msLine, msBg, request=0;
  document.title=title+" · xBoss";
  document.querySelector('.toolbar a[href^="hr-data.html"]').href="hr-data.html?tab="+(personal?"person":"line");
  document.querySelector(".eff-main").remove();
  $("eff-report").hidden=false;
  $("kpis").removeAttribute("data-module-id");
  $("eff-title").textContent=title;
  $("legend").remove();
  jobSelect.hidden=search.hidden=!personal;
  $("eff-note").textContent=personal
    ? "单位为万元。年化产出按在岗月数折算，进度达成按个人累计产出与截至基准月的目标计算。团队和支撑岗位单列。"
    : "单位为万元。年化人均收入按在岗月数折算。达标人数只统计有产出和有效进度目标的人员。展开分项查看同口径产出。";
  function sync() {
    updateTabs(bg,line,dept);
    XF.ops.replaceDetail("hr-efficiency.html?"+XF.toQuery({view,bg,line,dept}));
  }
  function options(el, label, values, current) {
    el.innerHTML=`<option value="">全部${label}</option>`+values.map(v=>
      `<option value="${esc(v)}">${esc(v)}</option>`).join("");
    el.value=values.includes(current)?current:"";
  }
  function summary() {
    const sum=key=>rows.reduce((s,r)=>s+r[key],0);
    const count=personal?rows.length:sum("count");
    const eligible=personal?rows.filter(r=>!r.excluded):[];
    const accountable=personal?eligible.length:sum("accountable");
    const reported=personal?eligible.filter(r=>r.output!=null).length:sum("reported");
    const comparable=personal?eligible.filter(r=>r.attain!=null).length:sum("comparable");
    const met=personal?eligible.filter(r=>r.attain>=1).length:sum("met");
    const departments=personal?new Set(rows.map(r=>JSON.stringify([r.bg,r.dept]))).size:rows.length;
    const metrics=[
      ["所选部门",departments,"个","按事业群和部门区分"],
      ["在岗人数",count,"人","含正式和合作人员"],
      ["承担产出",accountable,"人","其余 "+(count-accountable)+" 人单列"],
      ["已填产出",reported,"人","待补 "+(accountable-reported)+" 人"],
      ["进度达标",met,"人","可比较 "+comparable+" 人"],
      ["达标占比",comparable?U.pct(met/comparable,1):"—","","个人进度达成 ≥ 100%"]
    ];
    $("kpis").innerHTML=metrics.map(([label,value,unit,sub],i)=>
      U.kpiCard({key:"scope-"+i,label,value,unit,sub})).join("");
    HR.showScope(dept||"全部部门",title+" · "+count+" 人");
  }
  function department(r) {
    const duplicate=data.rows.some(other=>other.dept===r.dept && other.bg!==r.bg);
    const link="hr-efficiency.html?"+XF.toQuery({view:"person",bg:duplicate?r.bg:bg,line,dept:r.dept});
    const parts=r.parts.map(m=>`<tr><td>${esc(m.metric)}</td>${num(m.count)}${num(m.output)}${num(m.annual)}
      ${num(m.progress_target)}<td class="r">${rate(m.attain)}</td></tr>`).join("");
    return `<tr><td><a class="eff-name" href="${esc(link)}">${esc(r.dept)}</a><small>${esc(r.bg)}</small></td>
      ${num(r.count)}${num(r.accountable)}<td class="r">${r.reported} / ${r.accountable}</td>
      <td class="r">${r.shared?"共用 BP 线":amount(r.revenue)}</td>${num(r.annual)}
      <td class="r">${r.met} / ${r.comparable}</td><td class="r">${r.comparable?U.pct(r.met/r.comparable,1):"—"}</td>
      <td>${parts?'<button class="eff-toggle" aria-expanded="false">展开分项</button>':"—"}</td>
      <td><a class="eff-name" href="${esc(link)}">看个人 →</a></td></tr>
      ${parts?`<tr class="eff-parts" hidden><td colspan="10"><table class="data">
        ${header(["产出口径","承担人数","累计产出","年化人均产出","进度目标","进度达成"],1)}
        <tbody>${parts}</tbody></table></td></tr>`:""}`;
  }
  function person(r) {
    return `<tr><td><b>${esc(r.name)}</b><small>${esc(r.emp_id)} · ${esc(r.emp_type)}</small></td>
      <td>${esc(r.dept)}<small>${esc(r.bg)} · ${esc(r.line)}</small></td>
      <td>${esc(r.position)}<small>${esc(r.excluded||r.metric)}</small></td>
      ${num(r.months)}${num(r.output)}${num(r.annual)}${num(r.target)}${num(r.progress_target)}
      <td class="r">${rate(r.attain)}</td></tr>`;
  }
  function render() {
    if(!data)return;
    const q=search.value.trim().toLowerCase();
    rows=data.rows.filter(r=>(!jobSelect.value||r.position===jobSelect.value)&&
      (!q||[r.name,r.emp_id].some(v=>v.toLowerCase().includes(q))));
    summary();
    const head=personal?header(["姓名 / 工号","部门","岗位 / 口径","在岗月数","累计产出","年化产出","年度目标","进度目标","进度达成"],3)
      :header(["部门 / 事业群","在岗","承担产出","已填 / 应填","累计收入","年化人均收入","达标 / 可比","达标占比","产出分项","人员"],1,8);
    const total=Math.ceil(rows.length/size);
    if(page>=total)page=0;
    table.innerHTML=head+"<tbody>"+(rows.slice(page*size,(page+1)*size).map(personal?person:department).join("")||
      '<tr><td colspan="10">当前筛选范围内没有记录。</td></tr>')+"</tbody>";
    table.parentElement.scrollTo(0,0);
    $("eff-pages").innerHTML=total<2?"":`<button class="btn" data-step="-1" ${page?"":"disabled"}>上一页</button>
      <span>${page+1} / ${total}</span><button class="btn" data-step="1" ${page+1===total?"disabled":""}>下一页</button>`;
    $("export").disabled=!rows.length;
  }
  table.onclick=e=>{
    const b=e.target.closest(".eff-toggle");
    if(!b)return;
    const detail=b.closest("tr").nextElementSibling;
    detail.hidden=!detail.hidden;
    b.textContent=detail.hidden?"展开分项":"收起分项";
    b.setAttribute("aria-expanded",String(!detail.hidden));
  };
  $("eff-pages").onclick=e=>{
    if(e.target.dataset.step){page+=Number(e.target.dataset.step);render();}
  };
  search.oninput=jobSelect.onchange=()=>{page=0;render();};
  deptSelect.onchange=()=>{dept=deptSelect.value;load();};
  $("export").onclick=()=>{
    if(!rows.length)return;
    const headers=personal?["事业群","部门","BP线","岗位","姓名","工号","人员类型","产出口径","在岗月数","累计产出","年化产出","年度目标","进度目标","进度达成"]
      :["事业群","部门","在岗","承担产出","已填产出","累计收入","年化人均收入","达标人数","可比人数","达标占比"];
    const output=rows.map(r=>personal?
      [r.bg,r.dept,r.line,r.position,r.name,r.emp_id,r.emp_type,r.excluded||r.metric,r.months,r.output,r.annual,r.target,r.progress_target,U.pct(r.attain,1)]:
      [r.bg,r.dept,r.count,r.accountable,r.reported,r.revenue,r.annual,r.met,r.comparable,r.comparable?U.pct(r.met/r.comparable,1):""]);
    XF.downloadCSV(title+"_"+data.period+"_万元.csv",headers,output);
  };
  async function load() {
    const token=++request;
    sync();
    data=null;rows=[];page=0;
    $("export").disabled=true;
    $("kpis").replaceChildren();
    $("eff-pages").replaceChildren();
    table.innerHTML='<tbody><tr><td>正在读取人效数据…</td></tr></tbody>';
    try{
      const next=await HR.api("productivity",{view,bg,line,dept});
      if(token!==request)return;
      data=next;
      $("period").textContent=data.period;
      if(!msLine)msLine=XF.multiSelect($("f-line"),{label:"BP 线",options:data.lines,value:line,onChange:v=>{line=v;dept="";load();}});
      else msLine.setOptions(data.lines);
      options(deptSelect,"部门",data.departments,dept);
      if(personal)options(jobSelect,"岗位",[...new Set(data.rows.map(r=>r.position))].sort(),jobSelect.value);
      render();
      document.dispatchEvent(new CustomEvent("xf:ready"));
    }catch(e){
      if(token!==request)return;
      table.innerHTML=`<tbody><tr><td>${esc(e.message)} <button class="btn" id="retry">重试</button></td></tr></tbody>`;
      $("retry").onclick=load;
    }
  }
  msBg=XF.multiSelect($("f-bg"),{label:"事业群",options:(await metaP).options.bg,value:bg,
    onChange:v=>{bg=v;line=[];dept="";if(msLine)msLine.value=[];load();}});
  XF.agent.register("hr-efficiency.html",{
    getState:()=>({bg,line,dept,view}),
    async set_filters({filters:f,mode}){
      if(mode==="replace"){bg=[];line=[];dept="";}
      if(f.bg){bg=f.bg;line=[];dept="";}
      if(f.bp_line){line=f.bp_line;dept="";}
      if(f.dept)dept=[f.dept].flat()[0]||"";
      msBg.value=bg;if(msLine)msLine.value=line;await load();return title;
    },
    async export_data(){if(!rows.length)throw new Error("当前没有可导出的记录");$("export").click();return "已导出"+title;}
  });
  await load();
};
