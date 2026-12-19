/* 问题明细、原始行和单个固定码 / 单据的月度档案。弹窗栈保留筛选和滚动位置。 */
(() => {
  "use strict";
  const O=XF.ops, {esc,icon,month}=O;
  const names={ledger:"月度经营",projects:"重点项目",receivables:"重点应收",result:"计算明细"};
  const $=id=>document.getElementById(id);
  let stack=[], cleanOnClose;
  function open(title,kicker="",kind="",nested=false) {
    const dlg=$("op-dialog"), panel=$("dialog-body");
    if (!nested || !dlg.open) stack=[];
    else stack.push({title:$("dialog-title").textContent,kicker:$("dialog-kicker").textContent,
      focus:document.activeElement,kind:dlg.className,scroll:panel.scrollTop,page:panel.firstElementChild,
      positions:[...panel.querySelectorAll(".op-scroll,.record-tabs")].map(el=>[el,el.scrollLeft,el.scrollTop])});
    // Keep the original search result and a short route back through linked records.
    if(stack.length>12)stack.splice(1,stack.length-12);
    dlg.className=kind;
    $("dialog-title").textContent=title;$("dialog-kicker").textContent=kicker;
    $("dialog-back").hidden=!stack.length;
    const page=document.createElement("div");
    page.className="dialog-page";panel.replaceChildren(page);
    panel.scrollTop=0;
    if (!dlg.open) dlg.showModal();
    $("dialog-close").focus({preventScroll:true});
    return page;
  }
  function back() {
    if (!stack.length) {close();return;}
    const last=stack.pop();
    $("op-dialog").className=last.kind;
    $("dialog-title").textContent=last.title;$("dialog-kicker").textContent=last.kicker;
    $("dialog-body").replaceChildren(last.page);$("dialog-body").scrollTop=last.scroll;
    for (const [el,x,y] of last.positions) el.scrollTo(x,y);
    $("dialog-back").hidden=!stack.length;
    last.focus?.focus({preventScroll:true});
  }
  function close() {$("op-dialog").close();}
  function init(onClose) {
    cleanOnClose=onClose;
    $("dialog-back").onclick=back;$("dialog-close").onclick=close;
    $("op-dialog").addEventListener("close",()=>{stack=[]; $("dialog-body").replaceChildren();cleanOnClose?.();});
    $("op-dialog").addEventListener("cancel",e=>{if(stack.length){e.preventDefault();back();}});
    $("op-dialog").addEventListener("click",e=>{
      if(e.target!==$("op-dialog"))return;
      const r=e.target.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) back();
    });
  }
  const alertText=e=>`<div class="op-empty">${icon("info")}${esc(e.message || e)}</div>`;
  const header=columns=>`<thead><tr>${columns.map(c=>`<th scope="col">${esc(c)}</th>`).join("")}</tr></thead>`;
  // 一份表头和行数据同时服务宽桌面和窄屏。按实际容器宽度判断是否需要左右移动。
  class EvidenceGrid extends HTMLElement {
    connectedCallback() {
      const area=this.querySelector(".op-scroll"), tools=this.querySelector(".ev-nav");
      const [prev,next]=tools.querySelectorAll("button");
      this.events=new AbortController();
      const {signal}=this.events;
      const edges=()=>{
        const max=area.scrollWidth-area.clientWidth;
        tools.hidden=max<=1;
        prev.disabled=area.scrollLeft<=1;
        next.disabled=area.scrollLeft>=max-1;
      };
      area.addEventListener("scroll",edges,{passive:true,signal});
      this.observer=new ResizeObserver(edges);
      this.observer.observe(area);
      this.observer.observe(area.querySelector("table"));
      this.addEventListener("click",e=>{
        const b=e.target.closest("button");
        if (!b) return;
        if(b===prev || b===next) {
          area.scrollBy({left:(b===prev?-1:1)*area.clientWidth*.58,
            behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth"});
        } else if(b.classList.contains("ev-fold")) {
          const on=b.closest("tr").toggleAttribute("data-expanded");
          b.setAttribute("aria-expanded",String(on));
        }
      },{signal});
      edges();
    }
    disconnectedCallback() {
      this.observer.disconnect();
      this.events.abort();
    }
  }
  customElements.define("xb-evidence",EvidenceGrid);

  function valueCell(field,v) {
    if (!v || ["未填","无","—"].includes(v)) return esc(v);
    const source=field==="代表处"?"ledger":/^(固定码|项目编码)$/.test(field)?"projects":
      /^(应收单号|单据号|单据编号|单据)$/.test(field)?"receivables":"";
    return source?`<button type="button" class="row-link" data-jump="${source}" data-value="${esc(v)}"
      title="查看${esc(v)}的历月记录">${esc(v)}${icon("up")}</button>`:esc(v);
  }
  function displayGrid(kind,title,columns,rows,leading,metric="") {
    const matches=kind==="matches";
    // 只调整界面顺序。导出接口保留标准表头、所有列和原金额精度。
    const order=[...new Set([...leading.map(c=>columns.indexOf(c)).filter(i=>i>=0),...columns.keys()])];
    const key=matches?1:0, visible=key+5;
    const fields=order.map((i,pos)=>{
      const name=columns[i];
      const cls=[pos===key?"ev-key":"",name===metric?"ev-metric":"",
        matches && !pos?"ev-open":"",name==="来源行"?"row-num":pos>=visible?"ev-extra":""];
      return {name,i,cls:cls.filter(Boolean).join(" ")};
    });
    const collapsible=fields.some(f=>f.cls.includes("ev-extra"));
    const headings=fields.map(f=>`<th scope="col" role="columnheader" class="${f.name==="来源行"?"":f.cls}">${esc(f.name)}</th>`).join("");
    const body=rows.map((row,n)=>{
      const id=row.values[fields[key].i];
      const cells=fields.map(({name,i,cls},pos)=>{
        let html;
        if(matches && pos===0) {
          html=`<button type="button" class="row-link" aria-label="查看${esc(id)}的档案" data-index="${n}">查看 ${icon("up")}</button>`;
        } else if(name==="来源行") {
          html=`<span title="${esc(row.sheet)}">${esc(row.sheet)}</span>第 ${esc(String(row.row))} 行`;
        } else {
          html=matches?esc(row.values[i]):valueCell(name,row.values[i]);
        }
        if (pos===key && collapsible) html+=`<button type="button" class="ev-fold" aria-label="${esc(id)}的其他字段" aria-expanded="false">${icon("down")}</button>`;
        return `<td role="cell" class="${cls}" data-label="${esc(name)}">${html}</td>`;
      });
      return `<tr role="row" data-period="${esc(row.period||"")}" data-office="${esc(row.office||"")}">${cells.join("")}</tr>`;
    }).join("");
    return `<xb-evidence data-grid="${kind}">
      <div class="ev-nav" hidden><span>共 ${fields.length} 列 · 左右滑动查看更多</span>
        <button type="button" class="op-icon" aria-label="查看左侧列">${icon("left")}</button>
        <button type="button" class="op-icon" aria-label="查看右侧列">${icon("right")}</button></div>
      <div class="op-scroll" role="region" tabindex="0" aria-label="${esc(title)}">
        <table class="op-table ${kind}" role="table" aria-label="${esc(title)}">
          <thead role="rowgroup"><tr role="row">${headings}</tr></thead><tbody role="rowgroup">${body}</tbody>
        </table>
      </div>
    </xb-evidence>`;
  }
  function matchTable(r) {
    const priorities={ar_days:["逾期天数","逾期余额"],ar_balance:["逾期余额","逾期天数"],
      project_delay:["延期天数"],project_idle:["未推进天数"],expense_overrun:["超支额"]};
    const main=priorities[r.rule]||["达成率"];
    return displayGrid("matches",r.title,["档案",...r.columns],r.rows.map(row=>({
      ...row,period:r.period,values:["",...row.values]})),["档案",r.columns[0],...main],main[0]);
  }
  function resultTable(grid,feed) {
    const fields=grid.columns;
    const rows=grid.rows.map(values=>({values,period:values[fields.indexOf("会计期")]||feed.period,
      office:values[fields.indexOf("代表处")]||feed.office}));
    const main=["逾期天数","延期天数","未推进天数","逾期余额","余额","剩余天数"].filter(c=>fields.includes(c));
    return displayGrid("results",grid.title||"计算明细",fields,rows,[fields[0],...main],main[0]);
  }
  function rawTable(r,q,metric) {
    // 先展示本次查阅的金额，再列可比较的预算或目标。不改变源数据顺序或重算数字。
    const label={budget:"费用预算",expense:"实际费用",travel:"差旅费",orders:"订货额",revenue:"收入",
      cash:"回款",order_target:"订货目标",revenue_target:"收入目标",cash_target:"回款目标",gross_profit:"毛利"};
    const related={travel:["expense","budget"],expense:["budget","travel"],budget:["expense","travel"],
      orders:["order_target"],revenue:["revenue_target"],cash:["cash_target"],gross_profit:["revenue","expense"],
      order_target:["orders"],revenue_target:["revenue"],cash_target:["cash"]};
    const requested=q?.id.startsWith("budget_")?["budget"]:q?.id.startsWith("roi_")?["expense","revenue","gross_profit"]:
      (metric||"").split(",").filter(k=>Object.hasOwn(label,k));
    const ledger=[...requested,...(related[requested[0]]||[]),"orders","revenue","cash"].map(k=>label[k]+"（元）");
    const first={ledger:["代表处","会计期",...ledger],
      projects:["固定码","会计期","代表处","阶段","完成度"],
      receivables:["单据号","会计期","代表处","应收原值（元）","累计已收（元）"]};
    return displayGrid("raw",r.title,[...r.columns,"来源行"],r.rows,first[r.source]);
  }
  function turn(r,limit) {
    if(!r.count)return "";
    return `<div class="turn"><span>第 ${r.offset+1}–${r.offset+r.rows.length} 条，共 ${r.count.toLocaleString()} 条</span>
      <div><button class="op-icon" data-offset="${r.offset-limit}" aria-label="上一页" ${r.offset?"":"disabled"}>${icon("left")}</button>
      <button class="op-icon" data-offset="${r.offset+limit}" aria-label="下一页" ${r.offset+r.rows.length<r.count?"":"disabled"}>${icon("right")}</button></div></div>`;
  }
  function jump(host,feed) {
    host.addEventListener("click",e=>{
      const a=e.target.closest("[data-jump]");
      if (!a) return;
      // 多期明细中同一个编码可出现多次，以被点击行的月份和代表处为准。
      const row=a.closest("[data-period]")?.dataset;
      entity({...feed,period:row?.period||feed.period,office:row?.office||feed.office},a.dataset.jump,a.dataset.value);
    });
  }
  async function entity(feed,source,key) {
    const dlg=$("op-dialog"), scope=O.scope(feed);
    const page=open(key,`截至 ${month(scope.period)} 的历月记录`,"entity-dialog",dlg.open);
    const limit=12;
    let rev=0;
    async function show(offset=0) {
      const id=++rev;
      page.innerHTML='<div class="op-loading">正在查阅月度记录…</div>';
      try {
        const r=await O.get("entity",{...scope,source,key,offset,limit});
        if(!page.isConnected || rev!==id) return;
        const latest=r.rows[0];
        const stage=r.columns.indexOf("阶段");
        const progress=r.columns.findIndex(v=>v.includes("完成度"));
        const title=r.columns.findIndex(v=>/^(项目名称|项目名|客户名称|客户)$/.test(v));
        const top=offset===0?`<div class="entity-lead"><div>
          <h3>${esc(title>=0?latest.values[title]:r.key)}</h3>
          <span>${esc(r.title)} · ${esc(latest.office)} · ${r.count} 期记录</span></div>
          <a class="op-button" href="${esc(O.link({...scope,mode:"data",source,office:latest.office,period:latest.period}))}">查看该处台账 ${icon("up")}</a></div>
          ${!r.current?'<p class="caution">所选月份没有该记录，以下从最后一次出现的月份开始。</p>':""}
          <dl class="entity-summary">${r.columns.map((label,i)=>
            `<div><dt>${esc(label)}</dt><dd>${esc(latest.values[i])}</dd></div>`).join("")}</dl>
          ${r.association?`<div class="linked-finance">${esc(r.association)}</div>`:""}
          ${r.linked.length?`<div class="entity-links" data-period="${esc(latest.period)}" data-office="${esc(latest.office)}">同月同一代表处关联的${source==="projects"?"单据":"固定码"}
          ${r.linked.map(v=>`<button data-jump="${v.source}" data-value="${esc(v.key)}" class="row-link">${esc(v.label)} ${icon("link")}</button>`).join("")}</div>`:""}`:"";
        const history=r.rows.map(row=>{
          const value=progress>=0 ? Number(row.values[progress].replace("%","")) : NaN;
          const state=stage>=0 ? row.values[stage] : "";
          const hint=source==="ledger" ? ["订货","收入","回款"] : source==="projects" ? ["计划完成日","最后推进","风险"] : ["应收原值","累计已收","到期日"];
          const text=hint.map(field=>{
            const idx=r.columns.findIndex(c=>c.startsWith(field));
            return idx===-1 || row.values[idx]==="—" ? "" : `<span>${esc(r.columns[idx])} <b>${esc(row.values[idx])}</b></span>`;
          }).join("");
          const openMonth=row.period===scope.period?"":`<button type="button" class="row-link entity-period" data-jump="${source}"
            data-value="${esc(key)}" data-period="${esc(row.period)}" data-office="${esc(row.office)}"
            aria-label="查看${esc(month(row.period))}的档案">查看该月 ${icon("up")}</button>`;
          return `<details class="entity-month" data-period="${esc(row.period)}"><summary><strong>${esc(month(row.period))}</strong>
            ${state?`<span class="entity-stage">${esc(state)}</span>`:""}
            ${Number.isFinite(value)?`<span class="entity-progress"><i style="width:${Math.min(100,Math.max(0,value))}%"></i></span><b>${value}%</b>`:""}
            <span class="entity-row">${esc(row.sheet)} · 第 ${row.row} 行</span>${icon("down")}</summary>
            <dl class="entity-summary">${r.columns.map((c,i)=>`<div><dt>${esc(c)}</dt><dd>${esc(row.values[i])}</dd></div>`).join("")}</dl>
          </details><div class="entity-hint">${text}${openMonth}</div>`;
        }).join("");
        page.innerHTML=`${top}<div class="sub-heading"><h3>月末记录</h3><span>截至 ${month(scope.period)}</span></div>
          <div class="entity-list">${history}</div>${turn(r,limit)}`;
        $("dialog-body").scrollTop=0;
      } catch(e) {if(id===rev)page.innerHTML=alertText(e);}
    }
    jump(page,feed);
    page.addEventListener("click",e=>{const b=e.target.closest("[data-offset]");if(b)show(Number(b.dataset.offset));});
    await show();
  }
  function table(host,feed,opts) {
    const {q,inline}=opts, showAll=!q, limit=inline?15:25;
    const keys=showAll ? Object.keys(names).slice(0,3) : ["result",...Object.keys(q.sources)];
    let source=keys.includes(opts.source) ? opts.source : keys[0], offset=0, term=opts.term||"", rev=0;
    host.innerHTML=`<div class="record-tools">
        <div class="record-tabs">${keys.map(k=>`<button data-source="${k}">${esc(names[k])}</button>`).join("")}</div>
        <a class="op-button record-export" download title="导出当前筛选的全部行">${icon("download")} CSV</a>
      </div>
      <div class="record-query"><label>${icon("search")}<input type="search" placeholder="按名称、月份或编码筛选" maxlength="180" aria-label="筛选数据行" value="${esc(term)}"></label>
          <span class="record-status" role="status"></span></div>
      <div class="record-content"></div>`;
    const content=host.querySelector(".record-content"), field=host.querySelector("input");
    const status=host.querySelector(".record-status"), down=host.querySelector(".record-export");
    let timer;
    async function draw(to=0) {
      const token=++rev;offset=to;
      host.querySelectorAll("[data-source]").forEach(btn=>btn.setAttribute("aria-pressed",String(btn.dataset.source===source)));
      const params={...O.scope(feed),source,q:term};
      if(q)params.id=q.id;
      else {
        params.mode="data";
        if(source==="ledger" && opts.window)params.window=opts.window;
      }
      down.href="/api/ops/rows.csv?"+new URLSearchParams(params);
      down.hidden=true;
      status.textContent="正在查阅…";content.setAttribute("aria-busy","true");
      try {
        const r=await O.get(q?"evidence":"table",{...params,offset,limit});
        if(token!==rev)return;
        down.hidden=!r.count;
        status.textContent=source==="result"?"计算结果 · 共 "+r.count+" 条":
          `${term? "匹配 "+r.count+" 条 · ":""}${r.title} · ${r.total} 行　金额单位为元`;
        content.innerHTML=(r.rows.length ? (source==="result"? resultTable(r,feed):rawTable(r,q,opts.metric)) :
          `<div class="op-empty">${icon("table")}${term?"没有匹配的记录":source==="result"?"本次没有符合条件的记录":"这个月份和代表处没有记录"}</div>`)+turn(r,limit);
        if(!inline)$("dialog-body").scrollTop=0;
      } catch(e) {if(token===rev){content.innerHTML=alertText(e);status.textContent="";}}
      finally {if(token===rev)content.removeAttribute("aria-busy");}
    }
    jump(host,feed);
    host.addEventListener("click",e=>{
      const btn=e.target.closest("button");if(!btn)return;
      if(btn.dataset.source){
        clearTimeout(timer);term=field.value="";source=btn.dataset.source;
        opts.onSource?.(source);draw();
      } else if (btn.dataset.offset!=null) {
        draw(Number(btn.dataset.offset));if(inline)host.scrollIntoView({block:"start"});
      }
    });
    field.addEventListener("input",()=>{
      term=field.value.trim();clearTimeout(timer);down.hidden=true;rev++;timer=setTimeout(draw,185);
    });
    draw();
  }
  function evidence(feed,q,source,term="") {
    O.track(q,"drill");
    const page=open(q.title,`${month(feed.period)} · ${feed.office||"全部代表处"} · ${feed.current.name}`,"record-dialog");
    const compact=matchMedia("(max-width:640px),(max-height:560px)").matches;
    page.innerHTML=`<details class="evidence-brief ev-guide" ${compact?"":"open"}>
      <summary><b>计算口径与来源</b>${icon("down")}</summary>${esc(q.formula)}
      <small>原始行包含本题筛查用到的比较基数。原金额已换算为元，行号对应来源工作表。</small></details>
      <section></section>`;
    table(page.querySelector("section"),feed,{q,source,term});
  }
  O.records={names,turn,init,open,close,entity,table,evidence,header,resultTable,matchTable,jump,alertText};
})();
