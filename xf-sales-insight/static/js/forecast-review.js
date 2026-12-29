/* Historical replays, frozen snapshots and drill-downs share one scope. */
XF.forecastReview = async (host,data,state,show,savedAt,sync)=>{
  const {esc}=XF, {get,post}=XF.ops;
  const month=p=>p.slice(0,4)+"-"+p.slice(4);
  const money=v=>v==null?"—":(v/1e6).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const signed=v=>(v>0?"+":"")+money(v);
  const pct=v=>v==null?"—":(v*100).toFixed(1)+"%";
  const direction=e=>e>0?"低估":e<0?"高估":"吻合";
  const field=(name,label,items)=>`<label>${label}<select class="select" data-control="${name}">${items.map(([k,v])=>
    `<option value="${k}" ${state[name]===k?"selected":""}>${v}</option>`).join("")}</select></label>`;
  const isMine=state.mode==="mine", archived=state.source==="saved";
  const metric=data.rows.find(r=>r.key===state.metric).name;
  const scope={revision:data.revision,period:data.period,office:data.office,metric:state.metric,
    horizon:state.horizon,span:state.span,source:state.source,target:state.target};
  host.innerHTML=`<div class="fc-control">
    ${field("metric","指标",data.rows.map(r=>[r.key,r.name]))}
    ${field("source","来源",[["replay","历史回测"],["saved","已存预测"]])}
    ${field("horizon","预测跨度",["1","2","3"].map(k=>[k,"提前 "+k+" 个月"]))}
    ${field("span","对比区间",["6","12","24"].map(k=>[k,"近 "+k+" 个月"]))}
    <span>单位 · 万元</span><button class="btn" id="fc-csv" disabled>导出对比</button></div>
    <div class="fc-recap" role="status">正在逐月核对…</div>`;
  const root=host.querySelector(".fc-recap"),csv=host.querySelector("#fc-csv");
  host.querySelector(".fc-control").onchange=e=>{
    state[e.target.dataset.control]=e.target.value;state.target="";show(state.mode);
  };
  let result;
  try{result=await get("forecast/review",scope);}
  catch(err){if(root.isConnected)root.textContent=err.message;return;}
  if(!root.isConnected)return;
  const {stats,rows,detail,model}=result;
  savedAt(result.saved);
  const comparable=rows.filter(r=>r.error!=null);
  const summary=(title,value,note)=>`<div class="card"><span>${title}</span><strong>${value}</strong><small>${note}</small></div>`;
  const legend=archived?"按月更新后对照新实际值。期内或事后保存的记录只展示，不计入误差。整批替换会开启新的预测档案。":
    "用当前版本逐月回放。每个起点只使用当时月份及以前的数据重新选方法，不代表当时已保存的预测。历史补录可能改变回测。";
  const caption=`<p class="fc-explain">${legend} 偏差 = 实际 − 预测，正数为低估，负数为高估。</p>`;
  const kpis=`<div class="mini-stats">
      ${summary("可比月份",stats.n+" 个月",stats.under+" 个月低估 · "+stats.over+" 个月高估")}
      ${summary("平均绝对误差",money(stats.mae),"每月偏差的绝对值取平均")}
      ${summary("加权绝对百分比误差",pct(stats.wape),"绝对偏差合计 ÷ 实际绝对值合计")}
      ${summary("累计净偏差",signed(stats.bias),stats.bias==null?"缺少可比记录":stats.bias===0?"累计吻合":"总体"+direction(stats.bias))}
    </div>`;
  const table=(head,body)=>`<div class="mini-scroll" tabindex="0"><table class="mini-table"><thead><tr>${head.map(x=>`<th>${x}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
  const jump=(target,label)=>`<button class="mini-expand" data-drill="${target}">${label}</button>`;
  const stamp=r=>r.saved?r.saved.slice(0,16).replace("T"," "):"";
  function chart(){
    if(!comparable.length)return "";
    const amounts=comparable.flatMap(r=>[r.value,r.actual]),low=Math.min(0,...amounts),top=Math.max(0,...amounts),range=top-low||1;
    const late=comparable.some(r=>r.reason)?"　* 期内或事后保存，未计入统计":"";
    const bar=(v,cls)=>`<i class="${cls}" style="height:${Math.abs(v)/range*100}%;bottom:${(Math.min(v,0)-low)/range*100}%"></i>`;
    const points=comparable.map(r=>`<button type="button" class="fc-pair" data-drill="${r.target}"
        title="${month(r.target)}  预测 ${money(r.value)}  实际 ${money(r.actual)}  偏差 ${signed(r.error)} ${r.reason}" aria-label="挖掘 ${month(r.target)} 偏差 ${signed(r.error)} ${r.reason}">
        <span>${signed(r.error)}</span>
        <span class="fc-track">${bar(r.value,"fc-pred")}${bar(r.actual,"fc-actual")}</span>
        <span>${month(r.target).slice(2)}${r.reason?" *":""}</span></button>`).join("");
    return `<section class="card fc-section"><div class="fc-caption"><h3>${metric} · 预测与实际</h3><span class="fc-legend"><i></i>预测<i></i>实际　柱上为偏差，点击查看明细${late}</span></div>
      <div class="mini-scroll fc-pairs"><div style="min-width:${comparable.length*92}px">${points}</div></div></section>`;
  }
  function historyTable(){
    if(!rows.length)return '<div class="card fc-section"><h3>当前范围暂无已保存预测</h3><p>在最新月报上点击「保存本期预测」，按月更新后即可对照实际。历史月份可切到「历史回测」查看。</p></div>';
    const body=rows.slice().reverse().map(r=>`<tr><td>${month(r.target)}</td><td>${money(r.value)}</td><td>${money(r.actual)}</td>
      <td>${r.error==null?"—":signed(r.error)}</td><td>${pct(r.ratio)}</td>
      <td>${month(r.origin)}${archived?`<small>保存于 ${stamp(r)}</small>`:""}</td><td>${r.method||"—"}</td>
      <td>${r.error==null?r.reason:jump(r.target,(r.reason||direction(r.error))+" · 挖掘")}</td></tr>`).join("");
    return `<section class="card fc-section"><div class="fc-caption"><h3>逐月核对</h3><span>偏差率以实际值的绝对值为分母，实际为零时留空</span></div>
      ${table(["目标月","预测","实际","偏差","偏差率","预测截止月","方法","对比状态"],body)}</section>`;
  }
  function mining(){
    if(!detail)return '<div class="card fc-section"><h3>没有可挖掘的可比月份</h3><p>请切换对比来源、预测跨度或代表处，并核查历史月报是否连续。</p></div>'+historyTable();
    const {item,parts,related,groups,streak,offsets}=detail;
    const denom=parts.length>1,focal=parts[0];
    const href=o=>esc(XF.insightURL({mode:"data",source:"ledger",office:o,period:item.target,revision:data.revision}));
    const options=comparable.slice().reverse().map(r=>`<option value="${r.target}" ${r.target===item.target?"selected":""}>${month(r.target)} · ${signed(r.error)}</option>`).join("");
    const why={revenue:"核对交付验收日期与收入入账月，检查是否发生跨月确认。",orders:"核对重点合同的签署日期、金额和合同变更。",cash:"核对应收账龄、实际到账日和回款计划。",expense:"核对费用入账月、预算执行及一次性支出。"}[state.metric];
    const gaps=parts.map(p=>`<tr><td><a href="${href(p.office)}">${esc(p.office)} ↗</a></td><td><strong>${signed(p.error)}</strong></td><td>${money(p.value)}</td><td>${money(p.actual)}</td>
      <td><span class="fc-weight"><i style="width:${100*(p.share||0)}%"></i></span> ${pct(p.share)}</td>
      <td>${p.trend.n}</td><td>${p.trend.under} / ${p.trend.over}</td><td>${money(p.trend.mae)}</td></tr>`).join("");
    const others=related.map(r=>`<tr><td>${r.name}</td><td>${signed(r.error)}</td><td>${money(r.value)}</td><td>${money(r.actual)}</td><td>${r.reason||r.method}</td></tr>`).join("");
    const methodRows=groups.map(g=>`<tr><td>${g.method}</td><td>${g.n}</td><td>${money(g.mae)}</td><td>${pct(g.wape)}</td><td>${g.under} / ${g.over}</td></tr>`).join("");
    const top=denom&&focal.error?`绝对偏差最大的是${esc(focal.office)}，偏差为 ${signed(focal.error)} 万元，占各地绝对偏差的 ${pct(focal.share)}。`:"";
    const repeated=denom&&focal.error&&focal.trend.n>=3?`截至该月，${esc(focal.office)}在 ${focal.trend.n} 个可比月中有 ${focal.trend.under} 个月被低估、${focal.trend.over} 个月被高估。`:"";
    return `<section class="card fc-section fc-focus"><div class="fc-caption"><h3>挖掘偏差</h3><label>目标月 <select id="fc-target" class="select">${options}</select></label></div>
      <h2>${month(item.target)} · ${metric}${item.error?direction(item.error)+" "+money(Math.abs(item.error))+" 万元":"与预测一致"}</h2>
      ${item.reason?`<p><strong>${item.reason}（${stamp(item)}），仅供核查，已从统计中排除。</strong></p>`:""}
      <p>以 ${month(item.origin)} 为截止月，采用${item.method}，预测 ${money(item.value)} 万元，实际 ${money(item.actual)} 万元。${top}${offsets?"各地正负偏差相互抵消 "+money(offsets)+" 万元。":""}</p>
      <p>${repeated}${streak?streak+"。":""}建议先${why}</p>
      <div class="fc-ai"><button id="fc-ai" class="btn primary">AI 深挖</button>
        <span>${model.kind==="remote"?"确认后向 "+esc(model.host)+" 发送匿名汇总金额":model.kind==="invalid"?"模型接口配置不完整":model.model?"点击后尝试本机模型":"本机模型未启用"} · 仅提出核查建议</span></div>
      <div id="fc-response" role="status"></div></section>
      ${denom?`<section class="card fc-section"><div class="fc-caption"><h3>各代表处偏差贡献</h3><span>按绝对偏差排序 · 代表处可打开当月台账</span></div>
      ${table(["代表处","偏差","分项预测","实际","绝对偏差占比","可比月数","低估 / 高估","平均绝对误差"],gaps)}
      <p>按整体预测选定的方法拆分至各代表处，分项合计与总预测一致。最后三列统计所选区间内截至目标月的表现。单独选择一家代表处时会重新选方法。</p></section>`:""}
      <section class="card fc-section"><div class="fc-caption"><h3>同月指标对照</h3><a href="${href(data.office)}">查看实际台账 ↗</a></div>
      ${table(["指标","偏差","预测","实际","方法 / 状态"],others)}<p>同月变化仅作为排查线索，无法单凭相关性判断原因。</p></section>
      <section class="card fc-section"><div class="fc-caption"><h3>方法表现</h3><span>仅统计各方法实际被选用的月份，样本不同</span></div>
      ${table(["方法","可比月份","平均绝对误差","加权绝对百分比误差","低估 / 高估"],methodRows)}</section>`;
  }
  root.innerHTML=caption+kpis+(isMine?mining():chart()+historyTable());
  const track=root.querySelector(".fc-pairs");
  if(track)track.scrollLeft=track.scrollWidth;
  root.onclick=e=>{
    const target=e.target.closest("[data-drill]")?.dataset.drill;
    if(target){state.target=target;show("mine");host.scrollIntoView({block:"start"});}
  };
  const pick=root.querySelector("#fc-target");
  if(pick)pick.onchange=()=>{state.target=pick.value;show("mine");};
  if(isMine&&detail){state.target=detail.item.target;sync();}
  csv.disabled=!rows.length;
  csv.onclick=()=>XF.downloadCSV(metric+"预测对比_"+data.period+".csv",
    ["来源","范围","指标","跨度（月）","截止月","目标月","预测（元）","实际（元）","实际减预测（元）","偏差率","方法","状态","保存时间","预测数据版本","实际数据版本"],
    rows.map(r=>[archived?"已存预测":"历史回测",data.office||"全部代表处",metric,state.horizon,r.origin,r.target,
      ...[r.value,r.actual,r.error].map(v=>v==null?"":(v/100).toFixed(2)),pct(r.ratio),r.method,r.reason||direction(r.error),r.saved,r.revision,data.revision]));
  const ai=root.querySelector("#fc-ai");
  if(ai)ai.onclick=async()=>{
    const remote=model.kind==="remote", output=root.querySelector("#fc-response");
    if(remote&&!confirm("向 "+model.host+" 发送目标月、方法、四项指标预测和实际金额、至多三组匿名地区金额与偏差次数及最近六个可比月偏差？金额仍是经营敏感信息，不发送名称和明细。"))return;
    ai.disabled=true;output.textContent="正在比对本月指标与历史偏差…";
    try{
      const r=await post("forecast/analyze",{...scope,target:detail.item.target,consent:remote?model.host:""});
      if(!root.isConnected)return;
      if(r.state!=="model"){output.textContent="模型不可用或未返回可核对的建议。上方统计及核查方向仍可使用。";return;}
      output.innerHTML=r.checks.map(c=>`<div><b>${esc(c.evidence.label)} · 偏差 ${signed(c.evidence.error)} 万元</b>
        <p>${esc(c.question)} ${esc(c.verify)}</p></div>`).join("");
    }catch(err){output.textContent=err.message;}finally{ai.disabled=false;}
  };
};
