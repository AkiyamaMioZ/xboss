/* Only measured values come from the ledger. Dashed columns distinguish estimates. */
XF.drawForecast = (section, data) => {
  const params=new URLSearchParams(location.search);
  const $=s=>section.querySelector(s);
  section.innerHTML=`<div class="fc-toolbar">
    <div class="fc-views" role="group" aria-label="预测分析">
      <button data-fc="future">未来预测</button><button data-fc="history">预测与实际</button><button data-fc="mine">数据挖掘</button>
    </div><div class="fc-archive"><span role="status" id="fc-status"></span>
    <button type="button" id="fc-save" class="btn">保存本期预测</button></div></div>
    <div id="fc-future"></div><div id="fc-review" hidden></div>`;
  const future=$("#fc-future"), review=$("#fc-review"), save=$("#fc-save"), status=$("#fc-status");
  drawFuture(future,data);
  if(data.latest===undefined||!XF.forecastReview){
    $(".fc-views").hidden=save.hidden=true;
    status.textContent="请重启 xBoss 服务以启用历史对比和数据挖掘。";
    return;
  }
  const available=data.period===data.latest&&data.rows.some(r=>r.points);
  save.disabled=!available;
  if(!available)status.textContent="仅最新且可预测的经营月可保存";
  const savedAt=stamp=>{
    if(!stamp)return;
    save.disabled=true;save.textContent="本期已保存";
    status.textContent="首次保存于 "+stamp.slice(0,16).replace("T"," ");
  };
  savedAt(data.saved);
  const state={mode:"future",metric:params.get("fc_metric")||data.rows.find(r=>r.points)?.key||"revenue",
    horizon:params.get("fc_h")||"1",span:params.get("fc_span")||"12",source:params.get("fc_source")||"replay",target:params.get("fc_target")||""};
  function sync(){
    const url=new URL(location.href);
    for(const [name,k] of Object.entries({fc:"mode",fc_metric:"metric",fc_h:"horizon",fc_span:"span",fc_source:"source",fc_target:"target"})){
      if(state.mode==="future"||!state[k])url.searchParams.delete(name);else url.searchParams.set(name,state[k]);
    }
    history.replaceState(history.state,"",url);
  }
  const show=mode=>{
    state.mode=mode;
    for(const b of section.querySelectorAll("[data-fc]"))b.setAttribute("aria-pressed",String(b.dataset.fc===mode));
    future.hidden=mode!=="future";review.hidden=!future.hidden;
    if(future.hidden)XF.forecastReview(review,data,state,show,savedAt,sync);
    else {
      review.replaceChildren();
      const b=future.querySelector(`[data-measure="${state.metric}"]`);
      if(b&&!b.disabled)b.click();
    }
    sync();
  };
  future.addEventListener("click",e=>{
    const key=e.target.closest("[data-measure]")?.dataset.measure;
    if(key&&state.metric!==key){state.metric=key;state.target="";}
  });
  $(".fc-views").onclick=e=>{if(e.target.dataset.fc)show(e.target.dataset.fc);};
  save.onclick=async()=>{
    if(!confirm("保存 "+data.period+" · "+(data.office||"全部代表处")+" 的所有可用指标和三个预测跨度？同一范围每期只保存首次结果，按月更新后可与实际对照。目标月内或之后保存的预测仅供核查，不计入误差统计。"))return;
    save.disabled=true;
    try{
      const r=await XF.ops.post("forecast/save",{revision:data.revision,period:data.period,office:data.office});
      savedAt(r.saved_at);
      if(!r.created)status.textContent+=" · 保留原值";
      if(state.mode!=="future"&&save.isConnected)show(state.mode);
    }catch(err){status.textContent=err.message;save.disabled=false;}
  };
  if(!data.rows.some(r=>r.key===state.metric))state.metric="revenue";
  show(["history","mine"].includes(params.get("fc"))?params.get("fc"):"future");
};

function drawFuture(section, data) {
  const {esc}=XF;
  const month=p=>p.slice(0,4)+"-"+p.slice(4);
  const money=v=>v==null?"—":(v/1e6).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const rows=data.rows.filter(r=>r.points);
  if(!rows.length){
    section.innerHTML='<div class="op-empty"><h2>暂时没有足够的连续月报</h2><p>请检查截至所选月份是否有连续三个月的同口径金额。可先选择一个代表处，或补齐月报。</p><a href="sources.html#tables">查看上传要求 →</a></div>';
    return;
  }
  const buttons=data.rows.map(r=>`<button type="button" data-measure="${r.key}" ${r.points?"":"disabled"}>
    <span>下月${r.name}</span><strong>${r.points?money(r.points[0].value):"缺少月报"}</strong>
    <small>${r.points?"本月实际 "+money(r.history.at(-1)):"连续 "+r.history.length+" 个月，至少需要 3 个月"}</small></button>`).join("");
  section.innerHTML=`<div id="fc-results"><div class="fc-caption"><h2>${esc(data.office||"全部代表处")} · ${month(data.period)} 结账后预测</h2>
    <span>金额单位 · 万元</span></div><div class="fc-cards">${buttons}</div>
    <section class="card fc-section"><div id="fc-graph"></div>
    <div class="mini-scroll"><table class="mini-table"><thead><tr><th>预测月份</th><th>预计金额</th><th>采用方法</th><th>回测期数</th><th>历史平均绝对误差</th></tr></thead><tbody id="fc-table"></tbody></table></div>
    <p>以选定月份为截止日，按同一范围连续月报推算。每个预测周期用最近最多 12 个历史起点比较近三月均值、末月持平，连续满 18 个月再比较去年同月。回测不足 4 期时只用近三月均值。误差反映历史表现，不能保证下一期结果。</p>
    <p>缺月或任一代表处缺少该指标时停止向前取数。请选已结账月份。此处按当前台账计算，首次保存的原值可在「预测与实际」切换到「已存预测」查看。预测仅供参考，不写入台账。</p></section></div>`;
  function draw(r){
    for(const b of section.querySelectorAll("[data-measure]"))b.setAttribute("aria-pressed",String(b.dataset.measure===r.key));
    const values=[...r.history.slice(-6),...r.points.map(p=>p.value)];
    const low=Math.min(0,...values),high=Math.max(0,...values),span=high-low||1;
    const bars=values.map((v,i)=>{
      const offset=i-values.length+3, future=offset>=0;
      return `<div class="fc-column ${future?"estimate":""}">
        <b>${money(v)}</b><div class="fc-track"><i style="bottom:${(Math.min(0,v)-low)/span*100}%;height:${Math.abs(v)/span*100}%"></i></div>
        <span>${month(XF.shiftPeriod(data.period,offset+1)).slice(2)}</span></div>`;
    });
    document.getElementById("fc-graph").innerHTML=`<div class="fc-caption"><h3>${r.name}趋势</h3><span>实色为实际值，斜纹为预测值</span></div>
      <div class="mini-scroll"><div class="fc-chart">${bars.join("")}</div></div>`;
    const scroll=section.querySelector("#fc-graph .mini-scroll");
    scroll.scrollLeft=scroll.scrollWidth;
    document.getElementById("fc-table").innerHTML=r.points.map((p,i)=>`<tr><td>${month(data.future[i])}</td><td><strong>${money(p.value)}</strong></td>
      <td>${p.method}</td><td>${p.tests}</td><td>${p.mae==null?"回测期不足":money(p.mae)}</td></tr>`).join("");
  }
  section.querySelector(".fc-cards").onclick=e=>{
    const r=rows.find(x=>x.key===e.target.closest("button")?.dataset.measure);
    if(r)draw(r);
  };
  draw(rows[0]);
}
