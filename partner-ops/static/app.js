import {actions,levels,products,tiers,skills,types,categories,statuses,fulfill,goals,today,num,rate,sum,round,pct,unique,diff,shift,uid,byId,byName,byPid,descending,period,aggregate,contactsOf,financial,estimate,extract,isDay,blank} from './domain.js';
import {icon,esc,btn,tool,arrow,tag,actionTag,options,select,field,input,note,money,when,empty,head,panel,segments,table,owner,percentBar,pAttr,mark,pname,flower,spark} from './ui.js';
import {routes,isDue,renderPage,shell,matches} from './pages.js';
import {api,Workspace,preference} from './store.js';
import {demo} from './fixtures.js';
import {download,output,templates,incoming,preview,rankingSheet} from './exchange.js';
import {demoURL,codeImage} from './share.js';
import {report,reportFile,briefCSS} from './brief.js';

const $=(sel,root=document)=>root.querySelector(sel);
const $$=(sel,root=document)=>[...root.querySelectorAll(sel)];
const dialog=$('#dialog'),main=$('#main'),store=new Workspace();
const state={page:'home',q:'',tab:'',f:{},index:1,size:12,sort:'invest',days:14,measure:'互动次数'};
const s=state;
let toastTimer,recognizer,submitDialog,cleanup,saving=false;
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const pOf=id=>s.map.get(id);
const contact=(pid,cid)=>s.contacts.find(c=>c.pid===pid&&c.id===cid);
const row=(label,value)=>`<div class="pair"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
const detail=items=>`<div class="detail-grid">${items.map(([k,v])=>`<div><span>${esc(k)}</span><b>${esc(v||'—')}</b></div>`).join('')}</div>`;
const section=(title,body,action='')=>`<div class="section"><div class="d-heading"><h3>${title}</h3>${action}</div>${body}</div>`;
const labelOf=key=>routes[key]?.[0]||'';
const chips=(name,values,val)=>`<div class="chips">${values.map(x=>`<label><input type="radio" name="${name}" value="${esc(x)}" ${x===val?'checked':''}><span>${esc(x)}</span></label>`).join('')}</div>`;
const wrapForm=html=>`<div class="form-grid">${html}</div>`;
const textArea=(name,body='',ph='',extra='')=>`<textarea name="${name}" rows="3" maxlength="1000" placeholder="${esc(ph)}" ${extra}>${esc(body)}</textarea>`;
const dateInput=(name,day,max=s.end,req=true)=>input(name,day,'',`type="date" min="1900-01-01" ${max?'max="'+max+'"':''} ${req?'required':''}`);
const textInput=(key,val,ph='',req=true,max=60)=>input(key,val,ph,`maxlength="${max}" ${req?'required':''}`);
const amountInput=(key,val=0,max=1e10,step='0.000001')=>input(key,val,'0',`type="number" step="${step}" min="0" max="${max}" required inputmode="decimal"`);
const partnerPick=(id='',disabled=false)=>select('pid',[['','选择伙伴'],...s.db.partners.map(p=>[p.id,p.name])],id,'对接伙伴','',disabled?'disabled':'required');
const persona=p=>`<div class="identity">${mark(p,47)}<div class="grow"><h3>${esc(p.name)}</h3><small>${esc([p.tier,p.region,p.industry].filter(Boolean).join(' · '))}</small></div></div>`;
const confirmButton=label=>`<button class="btn primary" type="submit">${label}</button>`;
const cancel=()=>btn('close','取消');
const smallBtn=(act,label,extra='')=>btn(act,label,'','btn small',extra);
const requireText=(value,label)=>{assert(value&&value.trim(),'请填写'+label);return value.trim()};
const fullDate=day=>{assert(isDay(day)&&day<=today()&&day>='1900-01-01','请核对日期，不能晚于今天');return day};
const spinner=()=>`<div class="loading">读取中…</div>`;
function toast(message,reward=false){
  clearTimeout(toastTimer);
  const el=$('#toast');
  el.hidden=false;el.innerHTML=(reward?flower(24):icon('CircleCheck'))+esc(message);
  toastTimer=setTimeout(()=>el.hidden=true,3400);
}
function fail(e){
  const message=e.message||String(e);
  if(dialog.open&&$('.error',dialog))$('.error',dialog).textContent=message;
  else toast(message);
}
function stopSpeech(){
  if(recognizer){const old=recognizer;recognizer=null;old.abort()}
}
function finish(){
  stopSpeech();cleanup?.();cleanup=null;submitDialog=null;
}
function close(){if(saving)return;finish();dialog.close()}
dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
dialog.addEventListener('click',e=>{
  if(e.target===dialog){
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
  }
});
function modal(title,body,{submit='',onSubmit=null,foot='',extra='',style='',focus='',init=null}={}){
  finish();
  $('#toast').hidden=true;
  dialog.className=style;
  submitDialog=onSubmit;
  const actions=foot||(submit?extra+cancel()+confirmButton(submit):'');
  dialog.innerHTML=`<div class="d-head"><h2 id="modal-title">${esc(title)}</h2>${tool('close','关闭','X')}</div>
    <form class="d-form" autocomplete="off"><div class="d-body">${body}</div><div class="error" role="alert"></div>
    ${actions?`<div class="d-foot">${actions}</div>`:''}</form>`;
  if(!dialog.open)dialog.showModal();
  const form=$('form',dialog);
  init?.(form);
  if(focus)$(focus,form)?.focus({preventScroll:true});
  else $('.d-head .tool',dialog).focus({preventScroll:true});
}
dialog.addEventListener('submit',async e=>{
  e.preventDefault();
  if(!submitDialog||saving)return;
  const form=e.target;
  const data=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,typeof v==='string'?v.trim():v]));
  $('.error',dialog).textContent='';
  const submit=$('[type=submit]',form);
  try{if(submit)submit.disabled=true;await submitDialog(data,form)}
  catch(error){fail(error)}
  finally{if(submit)submit.disabled=false}
});

function updateState(){
  s.db=store.data;s.local=store.local;s.public=store.public;s.history=store.history;s.end=today();
  s.map=new Map(s.db.partners.map(p=>[p.id,p]));
  s.contacts=contactsOf(s.db,s.end);
  s.name=preference(s.local?'localName':'demoName')||(s.local?'我':'林川');
}
function content(){
  const tabOffset=$('.tabs',main)?.scrollLeft||0;
  s.exportRows=[];
  main.innerHTML=renderPage(s);
  const tabs=$('.tabs',main);
  if(tabs)tabs.scrollLeft=tabOffset;
  for(const t of $$('table',main)){
    const keys=$$('th',t).map(h=>h.textContent);
    for(const tr of $$('tbody tr',t))$$('td',tr).forEach((td,i)=>td.dataset.title=keys[i]||'');
  }
  const finder=$('[data-search]',main);
  if(finder)finder.value=s.q;
}
function render(){
  updateState();
  const {sidebar,top}=shell(s);
  $('#side').innerHTML=sidebar;$('#top').innerHTML=top;
  syncMenu();
  document.title=labelOf(s.page)+' · xBoss 伙伴运营';
  content();
}
const smallScreen=matchMedia('(max-width:1000px)');
function syncMenu(){
  const layout=$('.layout');
  if(!smallScreen.matches)layout.classList.remove('open-menu');
  const open=layout.classList.contains('open-menu');
  $('#side').inert=smallScreen.matches&&!open;
  $('.workspace').inert=smallScreen.matches&&open;
  const toggle=$('#top [data-act="menu"]');
  toggle?.setAttribute('aria-expanded',String(smallScreen.matches?open:!layout.classList.contains('collapsed')));
  toggle?.setAttribute('aria-controls','side');
}
smallScreen.addEventListener('change',syncMenu);
function resetFilter(){
  s.f={};s.tab='';s.more=false;s.index=1;s.q='';s.sort='invest';
}
function navigate(page,settings={},push=true){
  if(saving)return;
  close();$('.layout').classList.remove('open-menu');
  resetFilter();
  s.page=Object.hasOwn(routes,page)?page:'home';
  if(s.days>90)s.days=14;
  Object.assign(s,settings);
  if(push&&location.hash!=='#'+s.page)history.pushState(null,'','#'+s.page);
  render();
  window.scrollTo(0,0);
}
window.addEventListener('popstate',()=>navigate(location.hash.slice(1)||'home',{},false));
window.addEventListener('storage',e=>{
  if(!s.local&&e.key==='xb-partners.guest.v1'&&!dialog.open)store.open(false).then(render).catch(fail);
});
document.addEventListener('visibilitychange',async()=>{
  if(document.hidden||dialog.open||saving||!s.db)return;
  if(s.local||s.end!==today()){try{await store.open(s.local);render()}catch(e){fail(e)}}
});
async function change(reason,fn,message='已保存',reward=false){
  if(saving)return;
  const db=structuredClone(s.db);
  fn(db);
  await saveNext(reason,db,message,reward);
}
async function saveNext(reason,db,message,reward=false,reset=false){
  saving=true;
  try{await store.save(reason,db,reset)}
  finally{saving=false}
  close();s.index=1;render();toast(message,reward);
}
function confirmAction(title,desc,submit,onSubmit){
  modal(title,`<p>${esc(desc)}</p>`,{submit,onSubmit});
}
function noPartners(){
  if(s.db.partners.length)return false;
  modal('先添加伙伴',`<p>当前台账还是空的。先添加伙伴与对接人，或从已有表格导入。</p>`,{foot:btn('import','导入底表','Upload')+btn('partner','新增伙伴','Plus','btn primary')});
  return true;
}
function ranking(){
  const month=s.end.slice(0,7);
  const arr=s.db.visits.filter(v=>v.day.startsWith(month));
  const totals=new Map();
  for(const v of arr)totals.set(v.author,(totals.get(v.author)||0)+1);
  const items=[...totals].sort((a,b)=>b[1]-a[1]);
  modal('互动贡献榜',note('本月每条有效互动计 1 朵小红花。编辑不重复计数，删除会同步扣回。','Flower2')+
    `<div class="section">${items.map(([name,count],i)=>`<div class="record"><i class="rank r${i+1}">${i+1}</i><span class="grow">${owner(name)} ${name===s.name?tag('我','red'):''}</span><b>${count} 朵</b>${flower(20)}</div>`).join('')||empty('本月还没有互动')}</div>`,
    {foot:btn('mine','我的互动','MessagesSquare')+btn('visit','记互动','Plus','btn primary')});
}
function lookup(){
  modal('搜索伙伴与联系人',`<div class="lookup"><label class="finder">${icon('Search',17)}${input('query','','输入伙伴、对接人、负责人或能力','aria-label="搜索内容"')}</label><div class="results"></div></div>`,{
    focus:'input',init(form){
      const el=form.elements.query;
      function show(){
        const q=el.value.trim();
        const list=s.db.partners.filter(p=>matches([p.name,p.region,p.owner,p.industry,...p.skills,...p.contacts.map(c=>c.name+' '+c.title)].join(' '),q));
        $('.results',form).innerHTML=list.slice(0,40).map(p=>{
          const c=q&&p.contacts.find(c=>matches(c.name+c.title,q));
          return `<button type="button" data-act="profile" ${pAttr(p)} class="result">${mark(p,35)}<span class="grow"><b>${esc(p.name)}</b><div>${esc(c?c.name+' · '+c.title:[p.region,p.tier,p.owner].join(' · '))}</div></span>${icon('ChevronRight',15)}</button>`;
        }).join('')||empty('没有匹配项',smallBtn('partner','新增伙伴'));
      }
      el.addEventListener('input',show);show();
    },onSubmit:(_,form)=>$('.result',form)?.click()
  });
}
function notices(){
  const due=s.contacts.filter(isDue),soon=s.contacts.filter(c=>c.status==='即将到期');
  const voices=s.db.voices.filter(x=>x.status!==statuses[2]);
  const arr=[['reminders','待拜访的星标联系人',due.length,'CalendarClock'],['upcoming','14 天内到期',soon.length,'CalendarDays'],['pending','待响应的伙伴声音',voices.filter(x=>x.status===statuses[0]).length,'Headset'],['working','正在处理的伙伴声音',voices.filter(x=>x.status===statuses[1]).length,'MessageCircle']];
  const plans=s.contacts.filter(c=>c.plan).sort((a,b)=>a.plan.localeCompare(b.plan));
  modal('待办通知',arr.map(([a,l,n,i])=>btn(a,`<span class="grow">${l}</span>${tag(n,n?'red':'gray')}${icon('ChevronRight',15)}`,i,'record')).join('')+
    (plans.length?section('拜访计划',plans.map(c=>`<button type="button" class="record" data-act="follow" data-pid="${c.pid}" data-cid="${c.id}"><span class="grow">${esc(c.p.name)} · ${esc(c.name)}</span>${tag(c.plan,c.plan<s.end?'red':'blue')}</button>`).join('')):''));
}
function account(){
  const dark=document.documentElement.dataset.theme==='dark';
  modal('个人设置',wrapForm(
    field('录入人姓名',textInput('author',s.name,'姓名',true,18),true,'用于标明互动录入人和统计小红花，仅是显示名。')+
    field('外观',select('theme',[['light','浅色'],['dark','深色']],dark?'dark':'light','外观'),true)
  )+section('快捷入口',btn('share','分享演示链接','Share2','record')+btn('ranking','互动贡献榜','Flower2','record')+btn('data','数据管理','Database','record')+btn('help','使用帮助','CircleHelp','record')),{submit:'保存设置',onSubmit:d=>{
    preference(s.local?'localName':'demoName',requireText(d.author,'姓名'));preference('xf-theme',d.theme);
    document.documentElement.dataset.theme=d.theme;
    close();render();toast('个人设置已更新');
  }});
}
function workspace(){
  modal('数据空间',note(s.local?'本机台账只在当前电脑提供读写，所有变更均保留本地版本。':'当前为虚构演示。试填只保存在此浏览器，不与其他访客共享。请勿录入真实伙伴或个人信息。','ShieldCheck')+
    section(s.local?'切换至演示数据':'使用本机台账',`<p>${s.public?'公网仅提供演示。如需导入业务底表，请在部署电脑上打开本机站点。':s.local?'演示数据与台账分别保存，切换不会清空内容。':'首次进入为空白台账。可以录入伙伴或导入底表，演示记录不会带入。'}</p>`),
    {foot:btn('data','数据管理','Database')+(s.public?btn('close','知道了','','btn primary'):btn('switch',s.local?'进入演示':'进入本机台账','Layers','btn primary'))});
}
function help(){
  modal('使用帮助',note(s.local?'本机台账 · 数据只保存在本机。请遵守业务数据的授权和内控要求。':'这是虚构演示。所有录入仅存于当前浏览器。请勿填入真实业务信息。','ShieldCheck')+
    section('记一次互动',`<p>试试输入「昨天拜访云启科技陆明远，沟通明年合作方向」。系统从名录匹配日期、伙伴、对接人和关键动作。核对后保存即可获得一朵小红花。</p>`)+
    section('拜访提醒',`<p>在伙伴档案中维护高层、中层和接口人。星标联系人超过三个月未对接，或还没有对接记录，会进入待拜访。安排计划不等于完成，保存该人的互动才会更新对接日。</p>`)+
    section('指标与排名',`<p>本期含今天，上期是紧邻的等长周期。激活按本期是否有互动统计。TOP 50 按各产品线订货额合计排名，属于累计快照。</p>`)+
    section('数据与权限',`<p>暂未连接 X Partner、飞书和内部报表。金额单位为万元。示例目标、折算系数与遴选说明均为试用口径，不作为项目承诺。可在数据管理中查看模板。</p>`)+
    section('快捷键',`<p>按 / 搜索伙伴，按 N 记互动，按 Esc 关闭当前窗口。</p>`),
    {foot:btn('data','数据管理','Database')+btn('visit','记互动','Plus','btn primary')});
}


function speech(form,apply){
  if(recognizer){recognizer.stop();return}
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  const feedback=$('.error',form);
  const button=$('[data-mic]',form);
  feedback.textContent='';
  if(!Recognition){feedback.textContent='浏览器不支持语音识别。请用系统输入法的麦克风或键盘输入。';return}
  const rec=new Recognition();
  if(s.local){
    if(!('processLocally' in rec)){feedback.textContent='浏览器不支持设备端识别，请用本机听写输入，避免业务语音外传。';return}
    rec.processLocally=true;
  }else if(!window.confirm('语音将由浏览器的识别服务处理，可能发送到浏览器厂商。仅限虚构内容，是否继续？'))return;
  rec.lang='zh-CN';rec.continuous=false;rec.interimResults=false;
  rec.onresult=e=>{
    if(recognizer!==rec)return;
    form.elements.body.value=(form.elements.body.value+e.results[0][0].transcript).slice(0,1000);
    apply();
  };
  rec.onerror=e=>{
    if(recognizer!==rec)return;
    feedback.textContent=({'not-allowed':'麦克风权限未开启','no-speech':'没有听清，请再试一次','network':'浏览器语音服务暂时无法连接','audio-capture':'未找到可用麦克风','language-not-supported':'本机未提供离线中文语音识别'}[e.error]||'语音识别未完成')+'。也可以使用键盘或系统听写输入。';
  };
  rec.onend=()=>{if(recognizer===rec)recognizer=null;button.classList.remove('on');button.innerHTML=icon('Mic',16)+'语音输入'};
  rec.start();recognizer=rec;button.classList.add('on');button.innerHTML=icon('Square',15)+'结束录音';
}
function visitForm(pid='',cid='',action='',id=''){
  if(noPartners())return;
  const old=byId(s.db.visits,id);
  if(old){pid=old.pid;cid=old.cid;action=old.action}
  const p=pOf(pid),c=p&&byId(p.contacts,cid);
  const contactOptions=(p,cid)=>options([['','选择对接人'],...(p?.contacts||[]).map(c=>[c.id,c.name+' · '+(c.title||c.level)]),['new','＋ 添加新联系人']],cid);
  const example=s.local?'如，昨天拜访伙伴和对接人，沟通项目进度':'如，昨天拜访云启科技陆明远，沟通明年合作方向';
  const body=`<div class="speaker"><h3>沟通事项</h3>${s.local?'':'<small class="grow">试填请用虚构信息</small>'}<button data-mic type="button" class="text">${icon('Mic',16)}语音输入</button></div>
    <div class="voicebox">${textArea('body',old?.body,example,'required aria-label="沟通事项"')}<div class="row"><span data-match>自动匹配日期、伙伴与关键动作</span>${s.local?'':'<button type="button" class="link" data-example>填入示例</button>'}</div></div>
    <div class="form-grid section">
    ${field('对接伙伴',partnerPick(pid))}${field('对接人',`<select required name="cid">${contactOptions(p,cid)}</select>`)}
    <div data-new class="wide form-grid" hidden>${field('姓名',textInput('contactName','','姓名',false,30))}${field('层级',select('level',levels,'接口人','联系人层级'))}</div>
    ${field('互动日期',dateInput('day',old?.day||s.f.day||s.end))}${field('录入人',textInput('author',old?.author||s.name,'姓名',true,18))}
    <div class="wide"><div class="speaker"><h3>5+2 关键动作</h3><small>可手动调整</small></div>${chips('action',actions,action||estimate('',c?.level))}</div>
    </div>`;
  modal(id?'编辑互动':'记互动',body,{
    focus:'textarea',submit:id?'保存修改':'保存互动',extra:id?'':`<span class="hint">${flower(19)}保存后 +1 朵小红花</span>`,
    init(form){
      const f=form.elements;
      let pinned=!!action,pinnedDate=!!id||!!s.f.day,pinnedPartner=!!pid,pinnedPerson=!!cid;
      const showNew=()=>{$('[data-new]',form).hidden=f.cid.value!=='new';f.contactName.required=f.cid.value==='new'};
      const refresh=cid=>{const p=pOf(f.pid.value);f.cid.innerHTML=contactOptions(p,cid||(!p?.contacts.length&&p?'new':''));showNew()};
      f.day.addEventListener('change',()=>pinnedDate=!!f.day.value);
      f.pid.addEventListener('change',()=>{pinnedPartner=!!f.pid.value;pinnedPerson=false;refresh('')});
      f.cid.addEventListener('change',()=>{pinnedPerson=!!f.cid.value;pinnedPartner=!!f.pid.value;showNew();if(!pinned)f.action.value=estimate(f.body.value,contact(f.pid.value,f.cid.value)?.level)});
      for(const node of $$('[name=action]',form))node.addEventListener('change',()=>pinned=true);
      if(p&&!p.contacts.length)refresh('');
      function apply(){
        const text=f.body.value;
        const chosen=pOf(f.pid.value);
        const r=extract(text,pinnedPartner&&chosen?[chosen]:s.db.partners,s.end,pinnedPartner?chosen:null);
        const keys=[],tips=[];
        if(!pinnedDate){
          f.day.value=r.dateError?'':r.day||s.end;
          if(r.day)keys.push('日期');
          if(r.dateError)tips.push('请核对实际互动日期');
        }
        if(!pinnedPartner&&f.pid.value!==(r.p?.id||'')){f.pid.value=r.p?.id||'';refresh(r.c?.id)}
        if(r.several)tips.push('提及多家伙伴，请手动选择');
        if(r.p&&text.includes(r.p.name))keys.push('伙伴');
        if(!pinnedPerson){
          if(r.ambiguous)tips.push('对接人不唯一，请手动选择');
          if(r.c){f.cid.value=r.c.id;keys.push('对接人');showNew()}
          else if(f.cid.value!=='new'){f.cid.value='';showNew()}
        }
        if(!pinned){
          f.action.value=estimate(text,contact(f.pid.value,f.cid.value)?.level);
          if(text.trim())keys.push(f.action.value);
        }
        $('[data-match]',form).textContent=tips.length?tips.join('。'):keys.length?'已匹配 '+keys.join('、'):'请核对下方信息';
      }
      f.body.addEventListener('input',apply);
      $('[data-example]',form)?.addEventListener('click',()=>{f.body.value=example.slice(2);pinned=pinnedDate=pinnedPartner=pinnedPerson=false;apply()});
      $('[data-mic]',form).addEventListener('click',()=>{try{speech(form,apply)}catch(e){fail(e)}});
    },
    onSubmit:d=>change(id?'编辑互动':'记录互动',db=>{
      const company=byId(db.partners,d.pid);
      assert(company,'请选择伙伴');
      let cid=d.cid;
      if(d.cid==='new'){
        const name=requireText(d.contactName,'对接人');
        assert(!byName(company.contacts,name),'该联系人已有档案，请直接选择');
        cid=uid();company.contacts.push({id:cid,name,title:'',level:d.level,star:false,last:'',plan:''});
      }
      const v={id:id||uid(),pid:d.pid,cid,day:fullDate(d.day),body:requireText(d.body,'沟通事项'),action:d.action,author:requireText(d.author,'录入人')};
      assert(byId(company.contacts,cid)&&actions.includes(v.action),'请核对对接人和关键动作');
      assert(!db.visits.some(x=>x.id!==id&&x.pid===v.pid&&x.day===v.day&&x.cid===v.cid&&x.body===v.body),'这次互动已存在，无需重复录入');
      if(id)Object.assign(byId(db.visits,id),v);else db.visits.unshift(v);
    },id?'互动已更新':'已记录互动，获得 1 朵小红花',!id)
  });
}

function visitDetail(id){
  const v=byId(s.db.visits,id),p=pOf(v.pid),c=byId(p.contacts,v.cid);
  modal('互动详情',persona(p)+detail([['互动日期',v.day],['对接人',c.name+' · '+(c.title||c.level)],['关键动作',v.action],['录入人',v.author]])+
    section('沟通事项',`<p>${esc(v.body)}</p>`),{
    foot:btn('removeVisit','删除','Trash2','btn danger push',`data-id="${id}"`)+btn('profile','伙伴档案','ContactRound','btn',pAttr(p))+btn('editVisit','编辑','Pencil','btn primary',`data-id="${id}"`)
  });
}

function personForm(pid,cid){
  if(noPartners())return;
  const c=pOf(pid)?.contacts.find(c=>c.id===cid);
  modal(c?'编辑联系人':'新增联系人',wrapForm(
    field('所属伙伴',partnerPick(pid,!!c),true)+field('姓名',textInput('contactName',c?.name,'对接人姓名',true,30))+
    field('职务',textInput('title',c?.title,'如，总经理',false))+
    field('关系层级',select('level',levels,c?.level||'高层','关系层级'))+
    field('初始对接日期',dateInput('last',c?.last||'',s.end,false),false,'可选，系统会合并之后的互动记录')+
    `<label class="checkline wide"><input type="checkbox" name="star" ${(c?c.star:true)?'checked':''}>星标关键联系人，开启三个月拜访提醒</label>`
  ),{submit:'保存联系人',onSubmit:d=>change('维护联系人',db=>{
    const p=byId(db.partners,c?pid:d.pid);assert(p,'请选择伙伴');
    const name=requireText(d.contactName,'姓名');
    assert(!p.contacts.some(x=>x.name===name&&x.id!==cid),'名录中已有同名联系人，请补充姓名标识');
    const rec={id:cid||uid(),name,title:d.title,level:d.level,last:d.last?fullDate(d.last):'',star:!!d.star,plan:c?.plan||''};
    if(c)Object.assign(byId(p.contacts,cid),rec);else p.contacts.push(rec);
  },'联系人已保存')});
}
function follow(pid,cid){
  const c=contact(pid,cid),attrs=`data-pid="${pid}" data-cid="${cid}"`;
  modal('拜访跟进',persona(c.p)+detail([['对接人',c.name+' · '+(c.title||c.level)],['我方负责人',c.p.owner],['最近对接',c.last||'暂无记录'],['应访日期',c.star?c.due||'首次拜访待安排':'未设星标']])+
    section('下一次拜访',wrapForm(field('计划日期',input('plan',c.plan||s.end,'',`type="date" min="${s.end}" required`),true,'保存计划后可在待办通知中查看。录入实际对接后更新提醒。')))+
    `<div class="row compact section">${smallBtn('person','编辑联系人',attrs)}${c.plan?smallBtn('cancelPlan','取消计划',attrs):''}</div>`,{
    foot:confirmButton('保存计划')+btn('visit','记录已拜访','SquarePen','btn',attrs),
    onSubmit:d=>change('安排拜访',db=>{
      assert(isDay(d.plan)&&d.plan>=s.end,'计划日期不能早于今天');assert(!c.last||d.plan>c.last,'请选择上次对接之后的日期');
      byId(byId(db.partners,pid).contacts,cid).plan=d.plan;
    },'拜访计划已保存，可在待办通知中查看')
  });
}
function partnerForm(pid){
  const p=pOf(pid);
  const sales=p?.sales||[0,0,0,0];
  modal(p?'编辑伙伴':'新增伙伴',wrapForm(
    field('伙伴名称',textInput('name',p?.name,'请输入完整名称',true,100))+
    field('我方负责人',textInput('owner',p?.owner||s.name,'请输入姓名'))+
    field('认证级别',select('tier',tiers,p?.tier||'铂金','认证级别'))+
    field('覆盖区域',textInput('region',p?.region,'如，华东'))+
    field('子行业',textInput('industry',p?.industry,'如，综合制造'))+
    field('业务关联度',select('fit',['高','较高','一般'],p?.fit||'较高','业务关联度'))+
    field('年营收（万元）',amountInput('revenue',p?.revenue))+
    `<label class="checkline"><input type="checkbox" name="strategic" ${p?.strategic?'checked':''}>纳入战略伙伴</label>
    <div class="wide"><div class="field-title">能力标签</div><div class="checkbox-list">${skills.map(x=>`<label class="checkline"><input type="checkbox" name="skills" value="${x}" ${p?.skills.includes(x)?'checked':''}>${x}</label>`).join('')}</div></div>`)+
    (!p?section('首位联系人（可选）',wrapForm(field('姓名',textInput('contactName','','对接人姓名',false,30))+field('层级',select('level',levels,'接口人','层级')))):'')+
    section('各产品线累计订货额（万元）',wrapForm(products.map((x,i)=>field(x,amountInput('prod'+i,sales[i]))).join(''))),{
    style:'broad',focus:'input[name=name]',submit:'保存伙伴',onSubmit:(d,form)=>change('维护伙伴档案',db=>{
      const name=requireText(d.name,'伙伴名称');assert(!db.partners.some(x=>x.name===name&&x.id!==pid),'名录中已有这家伙伴');
      const company={id:pid||uid(),name,owner:requireText(d.owner,'负责人'),tier:d.tier,region:requireText(d.region,'区域'),industry:requireText(d.industry,'子行业'),fit:d.fit,revenue:+d.revenue,strategic:!!d.strategic,
        skills:new FormData(form).getAll('skills'),sales:products.map((_,i)=>+d['prod'+i])};
      if(p)Object.assign(byId(db.partners,pid),company);
      else db.partners.unshift({...company,contacts:d.contactName?[{id:uid(),name:d.contactName,title:'',level:d.level,last:'',star:d.level==='高层',plan:''}]:[],performance:0,assigned:0,delivery:fulfill[0]});
    },'伙伴档案已保存')
  });
}
function profile(pid){
  const p=pOf(pid),contacts=s.contacts.filter(c=>c.pid===pid);
  const vs=byPid(s.db.visits,pid).sort(descending);
  const fin=financial(p,byPid(s.db.inputs,p.id),s.db.rules);
  const stats=[['订货额',money(fin.orders)],['合作业绩',money(p.performance)],['剩余配额',money(fin.remain)]];
  const voices=byPid(s.db.voices,pid).sort(descending);
  const attr=pAttr(p);
  const personRows=levels.map(l=>{
    const group=contacts.filter(c=>c.level===l);
    return group.length?group.map(c=>`<button type="button" class="record" data-act="follow" ${attr} data-cid="${c.id}">${tag(c.level,'gray')}<span class="grow"><b>${c.star?'★ ':''}${esc(c.name)}</b> ${esc(c.title)}<div>${c.last?'上次对接 '+c.last:'暂无对接'}${c.plan?' · 计划 '+c.plan:''}</div></span>${c.star?tag(c.status,isDue(c)?'red':c.status==='正常'?'teal':'amber'):''}${icon('ChevronRight',16)}</button>`).join(''):`<div class="record muted">${l} · 暂无联系人</div>`;
  }).join('');
  modal('伙伴档案',
    persona(p)+`<div class="tagline">${p.strategic?tag('战略伙伴','red'):''}${p.skills.map(x=>tag(x,'blue')).join('')}${tag('关联度 · '+p.fit)}</div>
    <div class="row">${row('负责人',p.owner)}${row('年营收',money(p.revenue)+' 万')}</div>
    <div class="panel row-stats">${stats.map(([k,v])=>`<div class="kvalue"><span>${k}</span><strong>${v}</strong><small>${v==='—'?'':'万'}</small></div>`).join('')}</div>`+
    section('产品线订货结构',products.map((name,i)=>`<div class="product-row"><span>${name}</span><div class="track"><i class="prod${i}" style="width:${fin.orders?p.sales[i]/fin.orders*100:0}%"></i></div><b>${money(p.sales[i])} 万</b></div>`).join(''),smallBtn('balance','核对投入与配额',attr))+
    section('组织关系',personRows,smallBtn('person','添加联系人',attr))+
    section('近期互动',vs.slice(0,4).map(v=>`<button type="button" class="record" data-act="visitDetail" data-id="${v.id}"><span class="grow"><b>${esc(v.action)} · ${esc(byId(p.contacts,v.cid).name)}</b><div>${esc(v.body)}</div></span><small>${when(v.day)}</small></button>`).join('')||'<small>暂无互动</small>',arrow('companyVisits','全部 '+vs.length+' 次',attr))+
    section('伙伴声音',voices.slice(0,4).map(v=>`<button type="button" class="record" data-act="voice" data-id="${v.id}"><span class="grow">${esc(v.body)}</span>${tag(v.status,v.status===statuses[2]?'teal':'amber')}</button>`).join('')||'<small>暂无反馈</small>',smallBtn('voice','记录反馈',attr)),
    {style:'drawer',foot:btn('partner','编辑档案','Pencil','btn push',attr)+btn('input','登记投入','','btn',attr)+btn('visit','记互动','Plus','btn primary',attr)});
}

function voiceForm(id,pid){
  if(noPartners())return;
  const v=byId(s.db.voices,id);
  if(v)pid=v.pid;
  const fields=field('来源伙伴',partnerPick(pid))+field('反馈日期',dateInput('day',v?.day||s.end))+
    field('反馈来源',textInput('source',v?.source,'如，项目经理或售后工单',false))+
    field('跟进负责人',textInput('owner',v?.owner||pOf(pid)?.owner||s.name))+
    `<div class="wide"><div class="speaker"><h3>反馈维度</h3></div>${chips('category',categories,v?.category||categories[0])}</div>`+
    field('反馈问题',textArea('body',v?.body,'发生了什么，对合作造成了什么影响？','required'),true)+
    field('应对方案',textArea('reply',v?.reply,'记录处理动作、进展及伙伴确认结果'),true)+
    field('处理状态',select('status',statuses,v?.status||statuses[0],'处理状态'),true);
  modal(v?'处理伙伴声音':'记录伙伴声音',wrapForm(fields),{
    submit:v?'更新反馈':'保存反馈',
    init(form){form.elements.pid.addEventListener('change',()=>{form.elements.owner.value=pOf(form.elements.pid.value)?.owner||s.name})},
    onSubmit:d=>change(v?'更新伙伴声音':'记录伙伴声音',db=>{
      assert(d.status!==statuses[2]||d.reply,'闭环前请填写应对方案和处理结果');
      const x={id:id||uid(),pid:d.pid,day:fullDate(d.day),body:requireText(d.body,'反馈问题'),category:d.category,source:d.source,owner:requireText(d.owner,'负责人'),reply:d.reply,status:d.status};
      if(v)Object.assign(byId(db.voices,id),x);else db.voices.unshift(x);
    },v?'反馈状态已更新':'伙伴声音已保存')
  });
}

function investment(pid,id){
  if(noPartners())return;
  const v=byId(s.db.inputs,id);
  if(v)pid=v.pid;
  const fields=field('投入伙伴',partnerPick(pid))+field('发生日期',dateInput('day',v?.day||s.end))+
    field('资源类别',select('type',types,v?.type||types[0],'资源类别'))+
    field('数量（笔 / 台 / 次）',input('qty',v?.qty||1,'','type="number" min="1" max="1000000" step="1" required'))+
    field('本笔核定总价值（万元）',amountInput('value',v?.value||0),true,'请填该笔合计，数量不重复乘入。无核定价值的引荐可记为 0。')+
    field('投入说明',textArea('body',v?.body,'关联项目、实际投入和核定依据','required'),true);
  modal(v?'修改投入':'登记资源投入',wrapForm(fields)+`<div class="note" id="estimate"></div>`,{
    submit:'保存投入',
    init(form){
      const hint=()=>{$('#estimate',form).textContent=s.db.rules.some(Boolean)?'按当前系数折算 '+money(round(Number(form.elements.value.value)*s.db.rules[types.indexOf(form.elements.type.value)]))+' 万元，仅用于核对。':'折算系数待设置。本笔只记录核定价值。'};
      form.addEventListener('input',hint);hint();
    },
    onSubmit:d=>change(v?'更正资源投入':'登记资源投入',db=>{
      const x={id:id||uid(),pid:d.pid,day:fullDate(d.day),body:requireText(d.body,'投入说明'),qty:+d.qty,type:d.type,value:+d.value};
      assert(x.value>0||x.type===types[3],'请填写核定总价值');
      if(v)Object.assign(byId(db.inputs,id),x);else db.inputs.unshift(x);
    },s.db.rules.some(Boolean)?'投入已保存，配额已重算':'投入已保存，折算系数待设置')
  });
}

function balance(pid){
  const p=pOf(pid),items=byPid(s.db.inputs,pid).sort(descending);
  const fin=financial(p,items,s.db.rules);
  modal('业绩与配额核对',persona(p)+detail([['核定投入',money(fin.invest)+' 万元'],['折算配额',fin.quota===null?'待设置':money(fin.quota)+' 万元']])+
    section('合作台账',wrapForm(
      field('已分配项目额（万元）',amountInput('assigned',p.assigned))+field('合作业绩（万元）',amountInput('performance',p.performance))+
      field('冲刺期履约',select('delivery',fulfill,p.delivery,'履约情况'),true)
    ))+`<div class="note" id="difference"></div>`+
    section('投入明细',items.map(x=>`<button type="button" class="record" data-act="input" data-id="${x.id}"><span class="grow"><b>${esc(x.type)} × ${x.qty}</b> <small>${x.day}</small><div>${esc(x.body)}</div></span><b>${money(x.value)} 万</b>${icon('ChevronRight',14)}</button>`).join('')||'<small>暂无投入</small>',smallBtn('input','登记投入',pAttr(p))),{
    submit:'保存核对',
    init(form){
      const hint=()=>{
        const a=+form.elements.assigned.value,r=round(fin.quota-a),delta=round(a-Number(form.elements.performance.value));
        const prefix=fin.quota===null?'折算系数待设置，':(r<0?'超出配额 '+money(-r):'剩余配额 '+money(r))+' 万元，';
        $('#difference',form).textContent=prefix+'已分配减合作业绩为 '+money(delta)+' 万元。业绩单独核对，不重复扣减。';
      };
      form.addEventListener('input',hint);hint();
    },
    onSubmit:d=>change('核对合作业绩和已分配金额',db=>Object.assign(byId(db.partners,pid),{assigned:+d.assigned,performance:+d.performance,delivery:d.delivery}),'台账已更新')
  });
}
function rules(){
  modal('折算与遴选规则',note(s.local?'请根据已批准的口径录入，未设置时系数为 0。':'以下均为试算示例，可以调整。实际系数应以审批口径为准。','ShieldCheck')+
    section('核定价值折算系数',wrapForm(types.map((name,i)=>field(name,amountInput('r'+i,s.db.rules[i],100,'0.01'))).join('')))+
    section('配额口径','<p>各类投入核定总价值乘对应系数后相加，得到参考配额。剩余配额为参考配额减已分配项目金额，负数表示超配。合作业绩仅用于对账。</p>')+
    section('总代遴选参考','<p>先核实资质、合规记录与履约能力，再按区域和行业需求，核对资源投入凭证、合作业绩和冲刺期履约情况。引荐只记录可核验的业务支持，不计个人利益。系统不自动分配项目，也不承诺回报。</p>'),{
    submit:'保存并重算',onSubmit:d=>change('更新配额系数',db=>db.rules=types.map((_,i)=>+d['r'+i]),'折算规则已更新')
  });
}
function targets(){
  modal('设置战略目标',note('目标按百分比填写，0 表示未设定。目标只用于当前空间的比较。')+
    wrapForm(goals.map((title,i)=>field(title+'（%）',amountInput('g'+i,s.db.goals[i],100,'0.1'))).join('')),{
    submit:'保存目标',onSubmit:d=>change('更新战略目标',db=>db.goals=goals.map((_,i)=>+d['g'+i]),'战略目标已更新')
  });
}
function metricDetails(index){
  const m=aggregate(s.db,s.days,s.end);
  const [a,b]=m.pairs[index];
  let list=[];
  if(index===0)list=s.db.partners.filter(p=>p.strategic).map(p=>[p.name,m.active.has(p.id)?'已激活':'未互动',p.id,m.active.has(p.id)]);
  if(index===1)list=s.db.partners.map(p=>{
    const missing=levels.filter(l=>!p.contacts.some(c=>c.level===l));
    return [p.name,missing.length?'缺少 '+missing.join('、'):'三层齐全',p.id,!missing.length];
  });
  if(index===2)list=actions.map((name,i)=>[name,m.seen[i].size+' / '+s.db.partners.length,name,false]);
  if(index===3)list=m.voices.map(v=>[pOf(v.pid).name+' · '+v.category,v.status,v.id,v.status===statuses[2]]);
  const rows=list.sort((x,y)=>x[3]-y[3]).map(([name,value,key,ok])=>{
    const attr=index===2?`data-act="action" data-value="${key}"`:index===3?`data-act="voice" data-id="${key}"`:`data-act="profile" data-pid="${key}"`;
    return `<button type="button" class="record" ${attr}><span class="grow">${esc(name)}</span>${tag(value,ok?'teal':index===2?'blue':'amber')}${icon('ChevronRight',14)}</button>`;
  });
  modal(goals[index],note(`${index===1?'当前名录':'近 '+s.days+' 天'}，${a} / ${b}，${pct(a,b)}。目标 ${s.db.goals[index]?s.db.goals[index]+'%':'未设置'}。`)+
    `<div class="section">${rows.join('')||empty('暂无指标明细')}</div>`);
}

function importDialog(kind='partners'){
  if(!s.local){workspace();return}
  let ready=null,workbook=[],busy=0;
  modal('导入底表',
    wrapForm(field('数据类型',select('kind',Object.entries(incoming),kind,'数据类型'))+
      field('工作表',select('sheet',[['','请先选择文件']],'','工作表'))+
      '<div class="wide" data-note></div>'+
      `<label class="pick-file wide">${icon('FileUp',30)}<b id="filename">选择 XLSX、CSV 或 TSV 文件</b><small>最大 12 MiB · 首行保留表头 · 公式请先粘贴为值</small><input type="file" name="file" aria-label="选择文件" accept=".xlsx,.csv,.tsv"></label>`)+
    `<div class="preview"></div>`+
    note('按伙伴名称匹配。名录只更新有值的列，不删除已有伙伴。互动、投入和反馈追加并跳过重复项。请核对金额单位和识别结果。'),{
    style:'broad',extra:btn('template','下载模板','Download','text push',`data-value="${kind}"`),submit:'确认导入',
    init(form){
      const f=form.elements,box=$('.preview',form),save=$('[type="submit"]',form);
      save.disabled=true;
      const customNote=()=>{
        const hints={orders:'每个订单行号须唯一。按伙伴汇总通用计算、AI 计算、存储、软件与服务。金额表头可用订货额（元）或订货额（万元）。导入整份累计明细，勿将增量当全量。',contacts:'同一家企业按联系人姓名匹配，层级填高层、中层或接口人。星标填是或否。',partners:'伙伴名称必须唯一，可选列留空时保留原值。基于旧版作战地图导入时会列出重名和估算行。',visits:'表头保留伙伴名称、日期、对接人和沟通事项。关键动作留空时按关键词匹配。',inputs:'核定价值是该笔总额，不会再乘以数量。',voices:'处理状态填待响应、处理中或已闭环。闭环时须填写应对方案。'};
        $('[data-note]',form).innerHTML=note(hints[f.kind.value]);
      };
      customNote();
      const show=()=>{
        customNote();
        ready=null;save.disabled=true;box.innerHTML='';$('.error',form).textContent='';
        $('[data-act=template]',form).dataset.value=f.kind.value;
        if(!workbook.length)return;
        try{
          ready=preview(f.kind.value,workbook[+f.sheet.value],s.db);
          box.innerHTML=note(`新增 ${ready.inserted} 条，更新 ${ready.updated} 条，跳过重复 ${ready.duplicates} 条。新增联系人 ${ready.people} 人。`,'FileCheck')+
            (ready.ignored.length?note('忽略的列包括 '+esc(ready.ignored.slice(0,10).join('、'))):'')+
            (ready.warning?note(esc(ready.warning),'TriangleAlert'):'')+
            (ready.errors?.length?'<button type="button" class="text" data-issues>下载需要核对的行</button>':'')+
            section('预览前 6 行',table(ready.headers.map(esc),ready.sample.map(r=>`<tr>${r.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`)));
          $('[data-issues]',form)?.addEventListener('click',()=>download('xBoss-待核对行-'+s.end,[['行号','伙伴名称','提示'],...ready.errors]));
          save.disabled=false;
        }catch(e){fail(e)}
      };
      f.kind.addEventListener('change',show);f.sheet.addEventListener('change',show);
      f.file.addEventListener('change',async()=>{
        const file=f.file.files[0],job=++busy;
        ready=null;workbook=[];save.disabled=true;box.innerHTML='';
        if(!file)return;
        $('#filename',form).textContent=file.name;
        try{
          assert(file.size<=12*1024*1024&&file.size,'请选择不超过 12 MiB 的非空文件');
          box.innerHTML=spinner();
          const result=await api('/api/parse',file,file.name.split('.').at(-1).toLowerCase());
          if(job!==busy||!form.isConnected)return;
          workbook=result;
          f.sheet.innerHTML=options(result.map((sheet,i)=>[i,sheet.name]),0);show();
        }catch(e){if(job===busy&&form.isConnected){box.innerHTML='';fail(e)}}
      });
    },
    onSubmit:async d=>{
      assert(ready,'请先选择并校验文件');
      await saveNext('导入'+incoming[d.kind]+'，新增 '+ready.inserted+'，更新 '+ready.updated,ready.next,'底表已导入');
    }
  });
}
function exportRows(key,filtered=false){
  if(key==='contacts'){
    const rows=s.contacts.map(c=>[c.p.name,c.name,c.level,c.title,c.star?'是':'否',c.last,c.plan]);
    download('xBoss-'+(s.local?'本机':'演示')+'-组织联系人-'+s.end,[templates.contacts,...rows]);
    toast('已导出 '+num(rows.length)+' 位联系人');return;
  }
  const data=filtered?s.exportRows:s.db[key];
  const m=key==='metrics'?aggregate(s.db,s.days,s.end):null;
  const rows=m?data.map(p=>({name:p.name,owner:p.owner,done:m.seen.map(set=>set.has(p.id))})):data;
  const ranked=filtered&&key==='partners';
  const result=ranked?rankingSheet(rows,s.rankings):output(key,rows,s.map,s.contacts);
  const scope=ranked?({'top':'全品类TOP50','combined':'总代与铂金合并TOP50','总代':'总代TOP50','铂金':'铂金TOP50'}[s.tab]||'订货排名'):key==='resources'&&s.tab==='national'?'全国总代-综合及综合制造':routes[key]?.[0]||incoming[key];
  download('xBoss-'+(s.local?'本机':'演示')+'-'+scope+'-'+s.end,result);
  toast('已导出 '+num(rows.length)+' 条记录');
}
function restore(rev){
  confirmAction('恢复历史版本','将当前台账恢复到 '+(rev===0?'初始空白状态，当前记录会从工作台移除':'V'+rev)+'。本次恢复会保存为新版本，近期版本仍可恢复。','确认恢复',async()=>{
    const body=await api('/api/version',{rev});
    await saveNext('恢复到 V'+rev,body.data??blank(),'台账已恢复');
  });
}

async function run(el){
  const {act,pid,cid,id,value,key,n}=el.dataset;
  if(Object.hasOwn(routes,act)){navigate(act);return}
  switch(act){
    case 'menu':{
      if(smallScreen.matches){
        const opened=$('.layout').classList.toggle('open-menu');
        syncMenu();
        (opened?$('#side .tool'):$('#top [data-act="menu"]')).focus();
      }else{
        const collapsed=$('.layout').classList.toggle('collapsed');
        preference('partner.collapsed',collapsed?'1':'0');
        syncMenu();
      }
      break;
    }
    case 'close':close();break;
    case 'lookup':lookup();break;
    case 'account':account();break;
    case 'share':share();break;
    case 'brief':briefDialog();break;
    case 'copyURL':await copyDemo();break;
    case 'ranking':ranking();break;
    case 'mine':navigate('visits',{f:{author:s.name},days:36500});break;
    case 'space':workspace();break;
    case 'switch':await store.open(!s.local);navigate('home');toast(s.local?'已进入本机台账':'已进入演示空间');break;
    case 'reset':
      confirmAction('恢复演示数据','将清除当前浏览器的试填记录，重新生成虚构数据。本机台账不受影响。','恢复演示',()=>saveNext('',demo(),'演示数据已恢复',false,true));break;
    case 'help':help();break;
    case 'notices':notices();break;
    case 'segment':
      if(key==='tab'){resetFilter();s.tab=value}
      else s.measure=value;
      content();break;
    case 'moreFilters':s.more=!s.more;content();break;
    case 'clear':s.f={};s.q='';s.index=1;content();break;
    case 'page':s.index+=Number(n);content();main.scrollIntoView({block:'start'});break;
    case 'day':navigate('visits',{f:{day:value}});break;
    case 'action':navigate('visits',{f:{action:value}});break;
    case 'rank':navigate('partners',{tab:'top'});break;
    case 'covered':navigate('partners',{f:{activity:'active'},more:true});break;
    case 'coverage':navigate('metrics');$('.matrix-heading')?.scrollIntoView({block:'center'});break;
    case 'evidence':navigate('visits',{f:{pid,action:value}});break;
    case 'allContacts':navigate('reminders',{tab:'all'});break;
    case 'upcoming':navigate('reminders',{tab:'near'});break;
    case 'pending':navigate('voices',{tab:statuses[0],days:36500});break;
    case 'working':navigate('voices',{tab:statuses[1],days:36500});break;
    case 'companyVisits':navigate('visits',{f:{pid},days:36500});break;
    case 'category':s.f.category=s.f.category===value?'':value;s.index=1;content();break;
    case 'visit':visitForm(pid,cid,value);break;
    case 'editVisit':visitForm('','','',id);break;
    case 'visitDetail':visitDetail(id);break;
    case 'removeVisit':
      confirmAction('删除这次互动','删除后会重新计算对接日期、关键动作覆盖和小红花数量。','确认删除',()=>change('删除互动',db=>db.visits=db.visits.filter(x=>x.id!==id),'互动已删除'));break;
    case 'follow':follow(pid,cid);break;
    case 'person':personForm(pid,cid);break;
    case 'star':
      await change('调整联系人星标',db=>{
        const c=byId(byId(db.partners,pid).contacts,cid);c.star=!c.star;
      },'星标状态已更新');break;
    case 'cancelPlan':await change('取消拜访计划',db=>byId(byId(db.partners,pid).contacts,cid).plan='','计划已取消');break;
    case 'partner':partnerForm(pid);break;
    case 'profile':profile(pid);break;
    case 'voice':voiceForm(id,pid);break;
    case 'input':investment(pid,id);break;
    case 'balance':balance(pid);break;
    case 'rules':rules();break;
    case 'goalDetail':metricDetails(+n);break;
    case 'goals':targets();break;
    case 'export':exportRows(s.page,true);break;
    case 'download':exportRows(value);break;
    case 'template':download('xBoss-'+incoming[value]+'模板',[templates[value]]);break;
    case 'import':if(typeof __PARTNER_DEMO__==='undefined')importDialog(value);break;
    case 'restore':if(typeof __PARTNER_DEMO__==='undefined')restore(+n);break;
    default:throw Error('操作不可用，请刷新后重试');
  }
}

document.addEventListener('click',e=>{
  if(saving)return;
  const el=e.target.closest('[data-act]');
  if(el&&!el.disabled){e.preventDefault();run(el).catch(fail);return}
  const link=e.target.closest('a[href^="#"]');
  if(link&&!e.metaKey&&!e.ctrlKey&&link.hash!=='#main'){e.preventDefault();navigate(link.hash.slice(1))}
});
main.addEventListener('change',e=>{
  if(!e.target.matches('[data-filter]'))return;
  const {name,value}=e.target;
  if(name==='days'){s.days=+value;delete s.f.day}
  else if(name==='sort')s.sort=value;
  else s.f[name]=value;
  s.index=1;
  content();
});
function queryInput(el){
  const caret=el.selectionStart;
  s.q=el.value;s.index=1;content();
  const next=$('[data-search]',main);next?.focus({preventScroll:true});next?.setSelectionRange(caret,caret);
}
main.addEventListener('input',e=>{if(e.target.matches('[data-search]')&&!e.isComposing)queryInput(e.target)});
main.addEventListener('compositionend',e=>{if(e.target.matches('[data-search]'))queryInput(e.target)});
document.addEventListener('keydown',e=>{
  if(dialog.open||e.metaKey||e.ctrlKey||e.altKey||e.isComposing||e.target.matches('input,textarea,select'))return;
  if(e.key==='Escape'&&$('.layout').classList.contains('open-menu')){
    $('.layout').classList.remove('open-menu');syncMenu();$('#top [data-act="menu"]').focus();
  }
  if(!s.db)return;
  if(e.key==='/'){e.preventDefault();lookup()}
  if(e.key.toLowerCase()==='n'){e.preventDefault();visitForm()}
  if(e.target.matches('.point')&&['ArrowRight','ArrowLeft'].includes(e.key)){
    e.preventDefault();
    const next=e.key==='ArrowRight'?e.target.nextElementSibling:e.target.previousElementSibling;
    if(next?.matches('.point')){e.target.tabIndex=-1;next.tabIndex=0;next.focus()}
  }
});
document.documentElement.dataset.theme=preference('xf-theme')==='dark'?'dark':'light';
if(preference('partner.collapsed')==='1')$('.layout').classList.add('collapsed');
store.init().then(()=>navigate(location.hash.slice(1)||'home',{},false)).catch(e=>{
  main.innerHTML=empty(e.message||'无法载入伙伴运营','<a class="btn" href="/">重新载入</a>','CircleAlert');
});


function briefDialog(){
  const brief=report(s.db,s.days,s.end,s.local);
  modal('简报预览','<style>'+briefCSS+'</style>'+brief.html,{
    style:'broad',
    foot:'<small class="hint">仅包含汇总数据</small><button type="button" class="btn" data-copy-brief>'+icon('Copy',16)+'复制文字</button><button type="button" class="btn primary" data-save-brief>'+icon('Download',16)+'下载简报</button>',
    init(form){
      $('[data-copy-brief]',form).addEventListener('click',async e=>{
        const btn=e.currentTarget;
        try{
          await navigator.clipboard.writeText(brief.text);
          btn.textContent='已复制';
        }catch{
          modal('复制简报','<textarea readonly rows="12" aria-label="简报文字" style="width:100%">'+esc(brief.text)+'</textarea><small>请长按或按 Ctrl+C 复制。</small>',{foot:cancel(),init:f=>$('textarea',f).select(),focus:'textarea'});
        }
      });
      $('[data-save-brief]',form).addEventListener('click',()=>{
        const url=URL.createObjectURL(new Blob([reportFile(brief)],{type:'text/html;charset=utf-8'}));
        const a=document.createElement('a');
        a.href=url;a.download='xBoss-'+(s.local?'本机':'演示')+'-'+brief.title+'-'+s.end+'.html';
        document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
      });
    }
  });
}
function share(){
  modal('分享演示站',`<div class="qrcode"><img src="${codeImage}" alt="伙伴运营演示站二维码" width="222" height="222"><h3>用手机扫码试用</h3><p>${demoURL}</p></div>`+
    note('链接仅打开虚构演示数据。你的台账和当前浏览器中的试填记录不会随链接分享。','ShieldCheck'),{
    foot:btn('close','关闭')+btn('copyURL','复制链接','Copy','btn primary')
  });
}
async function copyDemo(){
  try{
    await navigator.clipboard.writeText(demoURL);
    close();toast('演示链接已复制');
  }catch{
    const range=document.createRange();
    range.selectNodeContents($('.qrcode p',dialog));
    const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
    $('.error',dialog).textContent='请长按或按 Ctrl+C 复制已选中的链接。';
  }
}
