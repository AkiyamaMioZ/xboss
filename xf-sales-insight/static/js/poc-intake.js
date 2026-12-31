XF.pocIntake=async host=>{
  const {api,post,esc}=XF;
  host.innerHTML='<div class="in-panel">正在核对 CRM 台账…</div>';
  const root=host.firstElementChild, $=s=>root.querySelector(s);
  let workspace="";
  try{if(localStorage.getItem("xb-crm-workspace")==="local")workspace="local";}catch{}
  const requested=new URL(location.href).searchParams.get("crm_space");
  if(["demo","local"].includes(requested))workspace=requested;
  try{
    const [data,refs]=await Promise.all([api("crm/poc",{workspace}),api("crm/references",{workspace})]);
    if(!root.isConnected)return;
    const base={workspace:data.workspace,revision:data.revision};
    const specs=Object.values(data.schema).flatMap(g=>Object.values(g));
    root.innerHTML=`<div class="in-row"><h2>批量追加 POC · ${data.workspace==="demo"?"演示数据":"本机台账"}</h2>
      <a href="sales.html?view=poc&crm_space=${data.workspace}" class="in-link">管理 POC 与切换工作区 ↗</a></div>
      <p>仅追加新编号。相同记录跳过，已有编号内容冲突时整批停止。请先在销售分析建立商机，确认上方工作区正确。</p>
      <div class="upload-rules"><b>文件要求</b>
      <p>UTF-8 CSV，最多 1 MB、500 行。必填 POC编号、机会点编码、项目名称，编号按文本保存。兼容旧列名「商机编号」「验证目标」。客户名称如填写，须与 CRM 机会点一致。</p>
      <p>每行可各填一项场景、硬件、竞品、资源、支持、验证指标、任务与实测。明细续行重复 POC编号，其余主表字段可留空。同一客户共用等级、行业和区域。同一机会点共用预算与采购信息。</p>
      <p>任务须填任务编号、任务名称与任务验收要求。实测须填实测所属任务编号、实测日期、测试人和本次实测结果。按时间逐行填写，复测另填测试环境与整改内容。关联场景编号对应同项目的场景编号，量化结果填「本次」开头的列。已有项目请在测试执行中追加实测。</p>
      <p>测试类别可以多选，用顿号分隔（${data.categories.join("、")}）。目标与实测并发填正整数，首字延迟用 P95 毫秒，总吞吐用 token/s。只有负载与样本等条件可比时，测试口径一致才填「是」。</p>
      <p>金额填人民币元，概率及毛利率填 0 至 100 的数值，最多两位小数。人力填人天，设备填台天，差旅按笔填。日期格式 YYYY-MM-DD。每个项目最多 500 条实测，其余各类明细最多 40 行。</p></div>
      <details><summary>可选字段与填写示例</summary><p>示例　POC编号填 POC-001，机会点编码填已有商机编号，项目名称填服务器兼容性验证。</p>
      ${specs.filter(f=>Array.isArray(f[1])).map(([label,list])=>`<p>${esc(label)}　${list.map(esc).join(" / ")}</p>`).join("")}</details>
      <div class="in-actions"><button class="in-btn" id="pc-template">下载 CSV 模板</button>
        <input type="file" aria-label="上传 POC 台账" accept=".csv" id="pc-file">
        <button class="in-btn" id="pc-preview">校验并预览</button></div>
      <div id="pc-message" role="status"></div><div id="pc-review"></div>
      <button id="pc-commit" class="in-btn primary" hidden>确认追加</button>`;
    const file=$("#pc-file"),check=$("#pc-preview"),commit=$("#pc-commit"),message=$("#pc-message"),review=$("#pc-review");
    let token="";
    $("#pc-template").onclick=()=>XF.downloadCSV("POC导入模板.csv",["客户名称",...specs.map(f=>f[0])],[]);
    function reset(){token="";commit.hidden=true;review.replaceChildren();message.textContent="";}
    file.onchange=reset;
    check.onclick=async()=>{
      reset();
      const f=file.files[0];
      if(!f||!f.name.toLowerCase().endsWith(".csv")||f.size>1048576){message.textContent="请选择 1 MB 以内的 CSV";return;}
      check.disabled=file.disabled=true;
      try{
        const csv=new TextDecoder("utf-8",{fatal:true}).decode(await f.arrayBuffer());
        const p=await post("crm/poc/preview",{...base,csv,hr_base:refs.hr_base});
        token=p.token;review.innerHTML=XF.pocForm.preview(p);commit.hidden=!token;
      }catch(err){message.textContent=err.message;}
      finally{check.disabled=file.disabled=false;}
    };
    commit.onclick=async()=>{
      if(!token||!confirm("确认将上述新 POC 追加至"+(base.workspace==="demo"?"演示数据":"本机台账")+"？"))return;
      commit.disabled=check.disabled=file.disabled=true;
      try{
        const r=await post("crm/poc/commit",{...base,token,confirmed:true});
        reset();message.textContent="已追加 "+r.count+" 个 POC。";
        const again=document.createElement("button");again.className="in-btn";again.textContent="继续导入";again.onclick=()=>XF.pocIntake(host);message.append(again);
      }catch(err){message.textContent=err.message;check.disabled=file.disabled=false;commit.hidden=true;}
    };
  }catch(err){root.textContent=err.message;}
};
