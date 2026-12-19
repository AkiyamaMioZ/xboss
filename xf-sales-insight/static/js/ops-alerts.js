/* 浏览器不判断阈值。预览、CSV 和下个月的提醒均由同一服务端规则计算。 */
(() => {
  "use strict";
  const O=XF.ops,R=O.records;
  const {esc,icon,month,scope}=O;
  const ops={gt:"大于",gte:"大于或等于",lt:"小于",lte:"小于或等于"};
  const same=(a,b)=>["rule","op","value","office"].every(key=>(a[key]||"")===(b[key]||""));
  const item=f=>({office:f.office||"",rule:f.rule,op:f.op,value:f.value});
  const url=(feed,spec)=>O.link({...scope(feed),mode:"alerts",...item(spec)});
  const encode=(c)=>String(c||"").trim();
  async function draw(host,feed,view,visit,notify) {
    const frame=document.createElement("div");
    frame.className="alert-frame";host.replaceChildren(frame);
    frame.innerHTML='<div class="op-loading">正在读取个人提醒…</div>';
    let catalog;
    try {({catalog}=await O.get("alerts"));}
    catch(e){frame.innerHTML=R.alertText(e);return;}
    if(!frame.isConnected)return;
    const known=new Map(catalog.map(c=>[c.id,c]));
    const saved=feed.alerts||[];
    const selected=known.get(view.rule)||catalog[0];
    const choice={...item(view),office:feed.office};
    const ready=Boolean(view.rule && known.has(view.rule));
    const savedRow=saved.find(r=>same(r,choice));
    const exists=!!savedRow;
    const current=O.demo(feed)?"演示":"导入";
    const chosen=exists?"已保存":"预览中";
    const list=saved.map((r,i)=>{
      const c=known.get(r.rule);
      const name=r.title||[c?.label,ops[r.op],r.value+(c?.unit||"")].join("");
      return `<div class="alert-saved ${same(r,choice)?"active":""}">
          ${r.error?`<strong>${esc(name)}</strong>`:
              `<a href="${esc(url(feed,r))}" data-route="">${esc(name)} ${icon("up")}</a>`}
          <span>${esc(r.office||"全部代表处")} · ${esc(feed.period)}</span>
          <p class="${r.matches?"hit":""}">${esc(r.error || r.headline)}</p>
          <button class="op-icon" type="button" data-remove="${i}" title="删除这条提醒" aria-label="删除这条提醒">${icon("trash")}</button>
        </div>`;
    }).join("");
    frame.innerHTML=`<section class="op-panel alert-editor">
        <div class="sub-heading"><h2>按条件查经营数据</h2><span>${esc(feed.office||"全部代表处")}</span></div>
        <p class="quiet">先核对本期明细。保存后，每次打开驾驶舱都会按最新会计月重新检查。</p>
        <form class="condition-line">
          <label>指标<select aria-label="提醒指标" name="rule">${catalog.map(c=>`<option value="${c.id}">${esc(c.label)}</option>`).join("")}</select></label>
          <label>比较方式<select aria-label="比较方式" name="op"></select></label>
          <label>阈值<span class="condition-number"><input type="text" inputmode="decimal" name="value" required maxlength="32" aria-label="阈值" autocomplete="off"><span></span></span></label>
          <button class="op-button primary" type="submit">${icon("radar")} 查看结果</button>
        </form>
        <div class="condition-hint"></div>
        <div class="condition-err form-error" role="status"></div>
      </section>
      <aside class="op-panel alert-stash"><div class="sub-heading"><h3>${icon("bell")} 我的提醒 <small>${saved.length}</small></h3></div>
        ${list||'<div class="quiet no-alert">还没有保存的提醒。可以从一条逾期单据或收入达成率的筛查开始。</div>'}
        <div class="quiet alert-care">当前为${current}数据。演示和导入的提醒分开保存，只有本机看板会提示，不会给他人发消息。</div></aside>
      <section class="op-panel alert-body"></section>`;
    const form=frame.querySelector("form"), fields=form.elements, box=frame.querySelector(".alert-body");
    const err=frame.querySelector(".condition-err");
    const refreshRule=(c,init=false)=>{
      fields.rule.value=c.id;
      fields.op.innerHTML=c.operators.map(k=>`<option value="${k}">${ops[k]}</option>`).join("");
      fields.op.value=init && c.operators.includes(choice.op)?choice.op:c.defaultOp;
      fields.value.value=init && choice.value!=null?choice.value:c.defaultValue;
      fields.value.nextElementSibling.textContent=c.unit;
      frame.querySelector(".condition-hint").textContent=c.hint;
    };
    refreshRule(selected,ready);
    fields.rule.onchange=()=>refreshRule(known.get(fields.rule.value));
    form.oninput=()=>{
      err.textContent="";
      if(ready){box.hidden=true;err.textContent="条件已修改，请重新查看结果。";}
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      const spec={rule:fields.rule.value,op:fields.op.value,value:encode(fields.value.value)};
      if(!spec.value){err.textContent="请输入阈值";return;}
      const go=form.querySelector("button");go.disabled=true;
      try{
        const r=await O.get("matches",{...scope(feed),...spec,limit:1});
        if(!frame.isConnected)return;
        await visit(url(feed,r));
      }catch(ex){err.textContent=ex.message;}
      finally{go.disabled=false;}
    };
    const mutate=async(button,spec,remove=false)=>{
      button.disabled=true;
      try{
        const r=await O.post("alerts/"+(remove?"remove":"save"),{...scope(feed),...item(spec)});
        if(!frame.isConnected)return;
        await visit(location.href,false,true);
        notify(remove?"已删除该提醒":r.changed?"已保存。本期符合条件时会在首页提示":"这条提醒已保存");
      }catch(ex){err.textContent=ex.message;notify(ex.message);}
      finally{button.disabled=false;}
    };
    frame.querySelectorAll("[data-remove]").forEach(b=>b.onclick=()=>{
      const r=saved[+b.dataset.remove];
      const panel=R.open("删除这条提醒？",r.office||"全部代表处","info-dialog");
      panel.innerHTML=`<div class="model-about"><p>${esc(r.title||"删除后将不再自动检查此条件。")}</p>
        <div><button class="op-button" type="button">保留</button>
        <button class="op-button danger" type="button">${icon("trash")} 删除提醒</button></div></div>`;
      panel.querySelector("button").onclick=R.close;
      panel.querySelector(".danger").onclick=()=>{R.close();mutate(b,r,true);};
    });
    if(!ready){
      if(view.rule)err.textContent="这条规则暂不支持，请重新选择。";
      box.innerHTML=`<div class="sub-heading"><h3>试试这些问题</h3><span>点击查看本期数据</span></div>
        <div class="condition-examples">${catalog.map(c=>`<a data-route="" href="${esc(url(feed,{rule:c.id,op:c.defaultOp,value:c.defaultValue,office:feed.office}))}">
          ${icon(c.source==="projects"?"project":c.source==="receivables"?"ar":"kpi")} <span>${esc(c.example)}</span> ${icon("arrow")}</a>`).join("")}</div>`;
      return;
    }
    const limit=25;
    let rid=0,term="",timer;
    box.innerHTML='<div class="op-loading">正在逐条核对条件…</div>';
    async function fetchRows(offset=0) {
      const id=++rid, params={...scope(feed),...choice,q:term};
      try {
        const r=await O.get("matches",{...params,offset,limit});
        if(!frame.isConnected||id!==rid)return;
        if(!box.querySelector(".record-content")) {
          box.innerHTML=`<div class="sub-heading"><h3>${esc(r.title)}</h3><span>${chosen}</span></div>
            <h2>${O.emphasize(r.headline)}</h2>
            <p class="quiet">${esc(r.summary)}</p>
            <small>${month(feed.period)}　${R.names[r.source]} · ${r.covered} / ${r.total} 行可判断</small>
            <div class="alert-buttons">
              <button class="op-button ${exists?"soft":"primary"}" type="button" data-save ${exists?"disabled":""}>${icon(exists?"check":"bell")} ${exists?"已保存提醒":"保存为提醒"}</button>
              <a class="op-button record-export" download hidden>${icon("download")} 导出结果</a>
            </div>
            <div class="record-query"><label>${icon("search")}<input type="search" aria-label="筛选结果" maxlength="180" placeholder="筛选名称或编号"></label></div>
            <div class="record-content"></div>
            <div class="formula"><h4>判断口径</h4><p>${esc(r.formula)}</p><h4>建议核对</h4><p>${esc(r.action)}</p></div>`;
          const button=box.querySelector("[data-save]");
          button.onclick=()=>mutate(button,r);
          const input=box.querySelector("input");
          input.oninput=()=>{clearTimeout(timer);rid++;term=input.value.trim();box.querySelector(".record-export").hidden=true;timer=setTimeout(fetchRows,170);};
        }
        const down=box.querySelector(".record-export"), grid=box.querySelector(".record-content");
        down.href="/api/ops/matches.csv?"+new URLSearchParams(params);down.hidden=!r.count;
        grid.innerHTML=r.count?R.matchTable(r)+R.turn(r,limit):
          `<div class="op-empty">${term?"没有匹配的结果":r.covered?"本期没有命中的记录。":"暂时缺少可判断的数据。"}</div>`;
        grid.onclick=e=>{
          const b=e.target.closest("button");if(!b)return;
          if(b.dataset.index!=null){
            const row=r.rows[+b.dataset.index];
            R.entity({...feed,office:row.office},r.source,row.key);
          }else if(b.dataset.offset!=null)fetchRows(+b.dataset.offset);
        };
      }catch(e){if(rid===id)box.innerHTML=R.alertText(e);}
    }
    await fetchRows();
  }
  O.alerts={draw,url};
})();
