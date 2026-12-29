/* 人力与伙伴共享上传和版本选择，文件只提交给本次选中的后台。 */
(() => {
  "use strict";
  const {esc, get, post} = XF.ops;
  const config = {
    hr: {title:"人员台账", unit:"人", other:"伙伴与经营",
      template:"template.xlsx", tip:"在岗人员表必填工号、姓名、部门、岗位，每人一行，最多 10,000 人。",
      rules:"工号按文本保存，基准日用 YYYY-MM-DD。主表填写个人年度目标、个人累计销售额、产出口径和个人累计产出。月度记录按工号和月份（YYYYMM）填客户拜访次数、报销金额，每人每月一行。金额默认用万元，确认为零请填 0。",
      extra:"计算人效需补充岗位预期和月度产出。以工号匹配伙伴负责人。",
      placeholder:"工号　姓名　部门　岗位"},
    partner: {title:"伙伴台账", unit:"家", other:"人力与经营",
      template:"template.xlsx", tip:"伙伴地图必填伙伴名称，最多 5,000 家。不同企业同名时请分别填写唯一的伙伴编码。",
      rules:"用负责人工号关联人员台账，工号和编码按文本保存。一家伙伴有多位负责人时分行填写，沿用相同伙伴编码。合同号请勿重复。",
      extra:"负责人按工号与人员台账核对。合同号用于核对销售归属。",
      placeholder:"伙伴名称　伙伴类别　负责人工号"}
  };
  const starts = new WeakMap();
  XF.domainIntake = (host, helpers) => {
    if (!starts.has(host)) starts.set(host, mount(host, helpers));
    starts.get(host)();
  };
  function mount(host, {confirmAction, readFile, fileInput, pasteKind, jsonRows, markdownRows, icon, size}) {
    const domain=host.id, d=config[domain];
    const find = id => host.querySelector('[data-part="'+id+'"]');
    const stamp = v => (v.source==="demo" || v.demo ? "演示数据" : v.source==="empty" ? "暂无数据" : "本地导入");
    const count = n => n==null ? "" : Number(n).toLocaleString("zh-CN")+" "+d.unit;
    let overview, preview, files=[], busy=false, serial=0;
    host.innerHTML=`
      <div class="in-grid">
        <section class="in-panel domain-upload">
          <div class="in-row"><h2>导入${d.title}</h2>
            <div class="in-actions">
              ${domain==="hr"?'<a href="/api/ops/template.csv?domain=hr" class="in-link" download>人员表 CSV</a>':""}
              <a class="in-link" href="/api/ops/${d.template}?domain=${domain}" download>${icon("download")}空白模板</a>
              <a class="in-link" href="/api/ops/${d.template}?domain=${domain}&demo=1" download>${icon("download")}示例数据</a>
            </div>
          </div>
          <form data-part="form" autocomplete="off">
            <fieldset data-part="fields" disabled>
              <input data-part="file" aria-label="选择${d.title}文件" type="file" hidden multiple>
              <button type="button" class="in-drop domain-drop" data-part="drop">
                ${icon("upload")}<b>将文件拖到这里，或点击选择</b><small data-part="formats">正在读取格式…</small>
              </button>
              <div data-part="files" class="in-actions"></div>
              <section class="upload-rules" aria-label="${d.title}上传要求">
                <h3>上传要求</h3>
                <dl>
                  <dt>文件</dt><dd>每批最多 12 份，合计最多 50,000 行。表格首行保留表头，每个工作表放一张表，建议将公式转为值。</dd>
                  <dt>必填列</dt><dd>${d.tip}</dd>
                  <dt>填写说明</dt><dd>${d.rules}</dd>
                </dl>
              </section>
              <details data-part="paste-box">
                <summary class="in-link">直接粘贴表格</summary>
                <textarea data-part="paste" spellcheck="false" rows="5" placeholder="${d.placeholder}" aria-label="粘贴${d.title}"></textarea>
                <small class="in-muted">保留表头，可与上传的文件一并预览。支持分隔文本、Markdown 表格或 JSON。</small>
              </details>
              <div class="domain-fields">
                <label>版本名称<input type="text" data-part="name" maxlength="60" placeholder="选填"></label>
                <label>基准日<input type="date" data-part="date" aria-label="${d.title}基准日"></label>
              </div>
              <div class="in-row">
                <span class="in-muted">预览不改变数据。确认后整批替换本台账，请一并上传需保留的附表。旧版可从版本记录恢复。</span>
                <button data-part="check" class="in-btn in-primary" type="submit" disabled>预览数据 ${icon("arrow")}</button>
              </div>
            </fieldset>
          </form>
          <div data-part="status" role="status" tabindex="-1"></div>
          <div data-part="preview" tabindex="-1"></div>
        </section>
        <aside class="in-panel domain-side">
          <div data-part="current"></div>
          <section data-part="history"></section>
          <p class="in-muted">${d.extra}</p>
        </aside>
      </div>
      <section class="in-panel domain-guide" data-part="guide"></section>`;
    const status=find("status"), report=find("preview"), paste=find("paste"), chooser=find("file");
    const invalid = () => {
      preview=null;
      report.replaceChildren();
      status.replaceChildren();
      find("check").disabled=!files.length&&!paste.value.trim();
    };
    function feedback(message, err=false) {
      status.innerHTML=message?`<div class="${err?'in-error':'in-success'}">${icon(err?'alert':'check')}<span>${esc(message)}</span></div>`:"";
      if (message && !host.hidden) status.scrollIntoView({block:"nearest"});
    }
    function paint() {
      const {current:v,versions,fields,limits}=overview;
      find("formats").textContent=limits.formats.join("、").toUpperCase()+" · 合计最多 "+size({size:limits.max_bytes});
      chooser.accept=limits.formats.map(x=>"."+x).join(",");
      find("current").innerHTML=`<div class="in-row"><h2>正在使用</h2><span class="in-muted">${stamp(v)}</span></div>
        <h3>${esc(v.name)}</h3><p class="domain-total">${count(v.count)}</p>
        <p class="in-muted">基准日　${esc(v.as_of||"未提供")}</p>
        ${domain==="hr"?`<div class="in-actions"><a href="hr-data.html" class="in-link">人效录入 ${icon("arrow")}</a>
        <a href="hr-data.html?tab=history" class="in-link">修订记录 ${icon("arrow")}</a></div>`:""}`;
    find("history").innerHTML=`<h3>版本记录</h3><div class="domain-versions">${versions.map((it,i)=>
        `<div class="in-row"><div><b>${esc(it.name)}</b><small>${esc(it.as_of)} · ${count(it.count)}</small>${XF.importReview.history(it)}</div>
          ${v.revision===it.revision?'<span class="in-muted">当前</span>':`<button class="in-link" data-restore="${i}">恢复</button>`}</div>`).join("")}</div>`;
      find("guide").innerHTML=`<h2>表格字段</h2><div class="domain-dictionary">${fields.map(f=>`<div>
        <strong>${esc(f.label)}${f.required?"<em>必填</em>":""}</strong>
        <span class="in-muted">${esc(f.note||"选填")}</span></div>`).join("")}</div>`;
    }
    function selectFiles(batch) {
      if (!overview || busy) return;
      files=batch;
      invalid();
      find("files").innerHTML=files.map((file,i)=>`<span class="in-file">${esc(file.name)} · ${size(file)}
        <button type="button" class="in-link" data-remove="${i}" aria-label="移除${esc(file.name)}">${icon("cross")}</button></span>`).join("");
    }
    function displayIssues(list, type) {
      if (!list?.length) return "";
      return `<div class="domain-issues ${type}"><strong>${type==="errors"?"请先修正":"请核对"} · ${list.length} 项</strong><ul>${list.slice(0,30).map(x=>
        `<li>${esc([x.sheet,x.row?"第 "+x.row+" 行":"",x.field,x.message || String(x)].filter(Boolean).join("　"))}</li>`).join("")}</ul></div>`;
    }
    function renderPreview(p) {
      const table = p.columns?.length && p.rows?.length ?
        `<div class="domain-scroll" tabindex="0"><table><thead><tr>${p.columns.map(v=>`<th>${esc(v)}</th>`).join("")}</tr></thead>
        <tbody>${p.rows.slice(0,8).map(row=>`<tr>${row.map(v=>`<td>${esc(v??"—")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:"";
      const sheets = p.sheets?.filter(v=>v.count).map(v=>esc(v.name)+"　"+v.count+" 行").join("　·　")||"";
      report.innerHTML=`<div class="in-row"><h3>核对${d.title}</h3><small>${esc(p.name||"")}　${esc(p.as_of||"")}</small></div>
        <p>${p.ok ? "本次将载入 "+count(p.count)+(p.demo?"（演示数据）。":"。"):""}${table?"以下为部分记录。":""}</p>
        ${sheets?`<p class="in-muted">${sheets}</p>`:""}${table}
        ${displayIssues(p.errors,"errors")}${displayIssues(p.warnings,"warnings")}
        <div data-part="review"></div>
        <div class="in-row"><span class="in-muted">${d.other}数据保持原版本。</span>
          ${p.ok&&p.token?`<button type="button" class="in-btn in-primary" data-part="publish">确认采用${d.title}</button>`:""}</div>`;
      XF.importReview.mount(find("review"), p, domain);
      if (!host.hidden) {report.focus({preventScroll:true});report.scrollIntoView({block:"nearest"});}
    }
    function lock(value) {
      busy=value;
      find("fields").disabled=busy||!overview;
      for(const b of host.querySelectorAll("[data-restore],[data-part=publish]")) b.disabled=busy;
      if (!busy) XF.importReview.sync(find("review"));
    }
    async function check(e) {
      e.preventDefault();
      if (!overview||busy) return;
      invalid();lock(true);
      try {
        const batch=[...files], text=paste.value, kind=pasteKind(text);
        if (kind) {
          const value=kind==="JSON"?jsonRows(text):kind==="Markdown"?markdownRows(text,overview.limits):text;
          batch.push(new File([value],d.title+"粘贴."+({JSON:"json",TSV:"tsv"}[kind]||"csv")));
        }
        if (!batch.length) throw Error("请先选择文件或粘贴表格。");
        const limits=overview.limits;
        if (batch.reduce((a,f)=>a+f.size,0)>limits.max_bytes) throw Error("文件合计超过 "+size({size:limits.max_bytes})+"，请减少本次上传内容。");
        status.innerHTML='<p class="in-progress">正在核对表格…</p>';
        const p=await post("preview",{domain,deduplicate:true,files:await Promise.all(batch.map(readFile)),
          as_of:find("date").value, name:find("name").value.trim()});
        status.replaceChildren();
        preview=p;
        renderPreview(p);
      } catch(err) {feedback(err.message,true);}
      finally {lock(false);}
    }
    async function change(v,restore) {
      if (!v || busy || !overview) return;
      lock(true);
      try {
        const title=restore?"恢复"+d.title:"采用"+d.title;
        const accepted=await confirmAction(title,
          "将从“"+overview.current.name+"”切换到“"+v.name+"”。"+d.other+"的版本不变，原"+d.title+"随时可以恢复。",
          restore?"确认恢复":"确认切换",`<p>${esc(v.as_of)}　${count(v.count)}</p>`);
        if(!accepted||host.hidden)return;
        const next=await post(restore?"restore":"commit",restore?
          {domain,base:overview.base,revision:v.revision}:{domain,base:v.base,token:v.token,...XF.importReview.payload(find("review"))});
        overview=next; paint();
        find("form").reset();find("paste-box").open=false;
        lock(false);selectFiles([]);
        feedback("正在使用“"+overview.current.name+"”，共 "+count(overview.current.count)+"。");
        find("current").scrollIntoView({block:"nearest"});
      } catch(err) {feedback(err.message,true); await load(true);}
      finally {lock(false);}
    }
    async function load(refresh=false) {
      if(busy&&!refresh)return;
      const id=++serial;
      lock(true);
      try {
        const data=await get("sources",{domain});
        if(id!==serial)return;
        if(overview && preview && overview.base!==data.base) {
          invalid(); feedback("其他页面已切换数据，请重新预览。",true);
        }
        overview=data;paint();
      }catch(err){
        feedback(err.message,true);
        status.insertAdjacentHTML("beforeend",'<button class="in-btn" data-part="reload">重新读取</button>');
      }finally {if(id===serial)lock(false);}
    }
    fileInput(chooser,find("drop"),selectFiles);
    find("drop").onclick=()=>chooser.click();
    find("form").onsubmit=check;
    for (const field of [paste,find("name"),find("date")]) field.addEventListener("input",invalid);
    host.addEventListener("click",e=>{
      const b=e.target.closest("button");
      if (!b || busy) return;
      if (b.dataset.remove!=null) selectFiles(files.filter((_,i)=>i!==+b.dataset.remove));
      if (b.dataset.restore!=null) change(overview.versions[+b.dataset.restore],true);
      if (b.dataset.part==="publish") change(preview,false);
      if (b.dataset.part==="reload") load();
    });
    window.addEventListener("pageshow",e=>{if(e.persisted&&!host.hidden)load();});
    return load;
  }
})();
