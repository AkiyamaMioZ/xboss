/* 个人评审。工作簿只用于生成预览，确认时只回传选中项和对应的前后状态。 */
(() => {
  "use strict";
  const O=XF.ops, R=O.records, {esc,icon}=O;
  const limit=3*1024*1024;
  const stateName=state=>state==="watch"?"关注":state==="mute"?"减少推荐":"常规";
  const status=state=>`<span class="rv-state ${state==="watch"?"watch":state==="mute"?"mute":"normal"}">${stateName(state)}</span>`;
  const book=`<svg class="rv-book" viewBox="0 0 78 70" fill="none" aria-hidden="true">
    <path d="M12 16 46 8a4 4 0 0 1 5 3l8 39a4 4 0 0 1-3 5l-34 7a4 4 0 0 1-5-3L9 21a4 4 0 0 1 3-5Z" fill="#112f49" stroke="#5895a9"/>
    <path d="M23 14a4 4 0 0 1 4-4h23l11 11v34a4 4 0 0 1-4 4H27a4 4 0 0 1-4-4Z" fill="#16414c" stroke="#70dcce" stroke-width="1.5"/>
    <path d="M50 10v10a2 2 0 0 0 2 2h9M31 28h22v20H31zM31 35h22M31 42h22m-14-20v1m0 5v20" stroke="#97ede1" stroke-width="1.4"/>
    <circle cx="59" cy="50" r="13" fill="#ffce89" stroke="#0d2135" stroke-width="3"/>
    <path d="M59 55V45m-4 4 4-4 4 4" stroke="#152c36" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

  function encoded(file) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(",")[1]);
      reader.onerror=()=>reject(Error("文件读取失败，请重新选择。"));
      reader.readAsDataURL(file);
    });
  }

  function open(onApplied) {
    const root=R.open("评审意见","问题库 · 个人推荐","review-dialog");
    const dialog=root.closest("dialog"), panel=root.parentElement;
    const $=id=>root.querySelector("#review-"+id);
    const alive=()=>root.isConnected && dialog.open;
    let mode="import", current=null, preview=null, name="", busy=false, read=0;
    const selected={import:new Set(), current:new Set()};
    const rows=()=>mode==="current"?current||[]:preview?.changes||[];
    root.innerHTML=`<div class="rv-main">
      <div class="rv-switch" role="group" aria-label="评审操作">
        <button type="button" id="review-import" aria-pressed="true">${icon("table")}读入评审表</button>
        <button type="button" id="review-current" aria-pressed="false">${icon("focus")}当前偏好 <b id="review-count"></b></button>
      </div>
      <div class="rv-guidance">仅调整我的推荐，不改动经营表。<span>负责人和备注不入库。</span></div>
      <div id="review-error" role="alert" hidden></div>
      <section id="review-upload" aria-label="读入评审表">
        <div class="rv-template" id="review-template">
          <a class="text-link" id="review-download" href="/api/ops/review.xlsx" download>${icon("download")}下载空白评审表</a>
          <span>含 2026 年 11 月虚构数据示例</span>
        </div>
        <input id="review-file" type="file" accept=".xlsx" aria-label="选择评审表" hidden>
        <button id="review-pick" type="button" aria-describedby="review-format">${book}<span>
          <strong>选择填写好的表格</strong>
          <small id="review-format">可拖到这里 · XLSX · 最大 3 MB</small>
        </span></button>
        <div id="review-rules">
          <div>优先 ${icon("arrow")} ${status("watch")}</div>
          <div>暂缓 ${icon("arrow")} ${status("mute")}</div>
          <div>保留、待补充或空白 ${icon("arrow")} 不变</div>
        </div>
        <div class="rv-file" id="review-attachment" hidden>
          ${icon("table")}<strong id="review-name"></strong>
          <button type="button" id="review-replace" class="text-link">重新选择</button>
        </div>
      </section>
      <div class="rv-existing" id="review-existing" hidden>
        <span>勾选后确认，即可恢复常规推荐。</span>
        <button class="text-link" id="review-refresh" type="button">${icon("refresh")}刷新</button>
      </div>
      <div id="review-summary" role="status"></div>
      <p id="review-linked" hidden>暂缓单题后，相关联看即使优先也不会出现在首页，仍可在“关联发现”查看。</p>
      <button id="review-skip" class="text-link" type="button" hidden>跳到全选和确认</button>
      <div id="review-rows" role="group" aria-label="逐项确认推荐偏好"></div>
    </div>
    <footer class="rv-foot" id="review-footer" hidden>
      <label><input type="checkbox" id="review-all">全选 <span id="review-total" aria-live="polite"></span></label>
      <button class="text-link" id="review-cancel" type="button">取消</button>
      <button class="op-button primary" type="button" id="review-apply" disabled>确认应用</button>
    </footer>`;

    function message(text="") {
      $("error").textContent=text;
      $("error").hidden=!text;
      if (text) $("error").scrollIntoView({block:"nearest"});
    }
    function updateSelection() {
      const count=selected[mode].size, total=rows().length;
      $("total").textContent=`${count} / ${total}`;
      $("all").checked=!!total && total===count;
      $("all").indeterminate=count>0 && count<total;
      $("apply").disabled=busy || count===0;
    }
    function pending(value) {
      busy=value;
      root.setAttribute("aria-busy",String(busy));
      for(const el of root.querySelectorAll("button,input")) el.disabled=busy;
      updateSelection();
    }
    function render() {
      const reset=mode==="current";
      $("upload").hidden=reset;
      $("existing").hidden=!reset;
      $("import").setAttribute("aria-pressed",String(!reset));
      $("current").setAttribute("aria-pressed",String(reset));
      $("count").textContent=current?current.length:"";
      $("pick").hidden=$("rules").hidden=!!name;
      $("template").hidden=!!preview?.changes.length;
      $("attachment").hidden=!name;
      $("name").textContent=name;
      $("name").title=name;
      const items=rows();
      $("linked").hidden=!items.some(r=>r.code.startsWith("Q") && (r.state==="mute" || r.from==="mute") || r.code.startsWith("L") && r.state==="watch");
      $("summary").textContent=reset ? (current==null ? "正在读取偏好…" : items.length ? "" : "暂无需要恢复的偏好，全部按常规推荐。")
        : preview ? `${items.length?"待调整 "+items.length+" 项":"没有需要调整的偏好"}　·　${preview.unchanged} 项已一致　·　${preview.ignored} 项不调整` : "";
      $("rows").innerHTML=items.map((r,i)=>{
        const linked=r.code.startsWith("L");
        const caption=linked?"联看":r.topic;
        return `<label class="rv-choice" data-code="${esc(r.code)}">
          <input type="checkbox" value="${i}" ${selected[mode].has(i)?"checked":""}>
          <span class="rv-question">
            <small>${icon(linked?"link":"library")}${esc(caption)}<b>${esc(r.code)}</b></small>
            <span>${esc(r.title)}</span>
          </span>
          <span class="rv-flow">${status(r.from)}${icon("arrow")}<span class="sr-only">调整为</span>${status(r.state)}</span>
        </label>`;
      }).join("");
      $("skip").hidden=$("footer").hidden=!items.length;
      $("apply").textContent=reset?"确认恢复":"确认应用";
      updateSelection();
    }
    function changeMode(target) {
      if (busy || mode===target) return;
      mode=target;
      panel.scrollTop=0;
      message();
      render();
      if (mode==="current" && !current) refresh();
    }
    async function refresh() {
      const request=++read;
      selected.current.clear();
      current=null;
      message();
      render();
      try {
        const result=await O.get("review");
        if (!alive() || request!==read) return;
        current=result.current;
        render();
      } catch(err) {
        if (!alive() || request!==read || mode!=="current") return;
        $("summary").textContent="";
        message(err.message);
      }
    }
    async function inspect(files) {
      if (busy || !files.length) return;
      const file=files[0];
      selected.import.clear();
      preview=null;
      name="";
      message();
      render();
      if (files.length!==1 || !/\.xlsx$/i.test(file.name)) return message("请一次选择一份 XLSX 评审表。");
      if (!file.size || file.size>limit) return message("请选择非空且不超过 3 MB 的 XLSX 评审表。");
      ++read;
      name=file.name;
      render();
      pending(true);
      $("summary").textContent="正在比对个人偏好…";
      try {
        const base64=await encoded(file);
        if (!alive()) return;
        const result=await O.post("review/preview",{file:{name,base64}});
        if (!alive()) return;
        preview=result;
        current=result.current;
        selected.current.clear();
      } catch(err) {
        if (!alive()) return;
        name="";
        message(err.message);
      } finally {
        if (alive()) {
          render();
          pending(false);
          panel.scrollTop=0;
          (name?$("replace"):$("pick")).focus({preventScroll:true});
        }
      }
    }
    async function apply() {
      if (busy || !selected[mode].size) return;
      const changes=rows().filter((r,i)=>selected[mode].has(i)).map(({id,from,state})=>({id,from,state}));
      const reset=mode==="current";
      message();
      pending(true);
      $("apply").textContent="正在保存…";
      let result;
      try {
        result=await O.post("review/apply",{changes});
      } catch(err) {
        if (!alive()) return;
        pending(false);
        if (!reset) {
          current=null;
          $("count").textContent="";
        }
        $("apply").textContent=reset?"确认恢复":"确认应用";
        message(err.message);
        $(reset?"refresh":"replace").focus({preventScroll:true});
        return;
      }
      if (alive()) R.close();
      await onApplied(result.count,reset);
    }
    $("import").onclick=()=>changeMode("import");
    $("current").onclick=()=>changeMode("current");
    $("refresh").onclick=refresh;
    $("skip").onclick=()=>$("all").focus();
    $("pick").onclick=$("replace").onclick=()=>$("file").click();
    $("file").onchange=e=>{const files=[...e.target.files];e.target.value="";inspect(files);};
    $("upload").ondragover=e=>{e.preventDefault();if(!busy)$("upload").classList.add("over");};
    $("upload").ondragleave=e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.classList.remove("over");};
    $("upload").ondrop=e=>{
      e.preventDefault();
      e.currentTarget.classList.remove("over");
      inspect([...e.dataTransfer.files]);
    };
    $("rows").onchange=e=>{
      const i=Number(e.target.value);
      if(e.target.checked) selected[mode].add(i);
      else selected[mode].delete(i);
      updateSelection();
    };
    $("all").onchange=e=>{
      selected[mode].clear();
      $("rows").querySelectorAll("input").forEach((el,i)=>{
        el.checked=e.target.checked;
        if (el.checked) selected[mode].add(i);
      });
      updateSelection();
    };
    $("apply").onclick=apply;
    $("cancel").onclick=R.close;
    dialog.addEventListener("close",()=>document.getElementById("op-review")?.focus({preventScroll:true}),{once:true});
    refresh();
  }
  O.review={open};
})();
