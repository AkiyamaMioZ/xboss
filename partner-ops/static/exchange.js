import {tiers,levels,actions,skills,fulfill,types,categories,products,statuses,today,uid,byId,byName,isDay,estimate,unique,sum} from './domain.js';

const unit='（万元）';
export const sheets={
  partners:['伙伴名称','级别','负责人','区域','子行业','战略伙伴','年营收'+unit,'业务关联度','能力标签',...products.map(x=>x+unit),'合作业绩'+unit,'已分配'+unit,'履约情况',...levels.flatMap(l=>[l+'姓名',l+'职务',l+'星标',l+'最近对接'])],
  visits:['伙伴名称','日期','对接人','层级','职务','沟通事项','关键动作','录入人'],
  inputs:['伙伴名称','日期','投入类型','数量','核定价值'+unit,'投入说明'],
  voices:['伙伴名称','日期','反馈维度','反馈来源','反馈问题','负责人','应对方案','处理状态']
};
export const sheetNames={partners:'伙伴与订货',visits:'互动记录',voices:'伙伴声音',inputs:'资源投入'};
const yes=b=>b?'是':'否';
// 名录导出用于回填。排名导出不携带联系人详情，保留筛选前的榜单名次。
export function rankingSheet(rows,rankings){
  return [['排名','伙伴名称','级别','负责人','区域','子行业','战略伙伴','订货合计'+unit,...products.map(x=>x+unit),'年营收'+unit,'业务关联度','能力标签'],
    ...rows.map(p=>[rankings.get(p.id),p.name,p.tier,p.owner,p.region,p.industry,yes(p.strategic),sum(p.sales),...p.sales,p.revenue,p.fit,p.skills.join('、')])];
}
export function output(k,rows,map,people=[]){
  if(k==='partners')return [sheets[k],...rows.map(p=>[p.name,p.tier,p.owner,p.region,p.industry,yes(p.strategic),p.revenue,p.fit,p.skills.join('、'),...p.sales,p.performance,p.assigned,p.delivery,...levels.flatMap(l=>{
    const x=p.contacts.find(c=>c.level===l);
    return x?[x.name,x.title,yes(x.star),people.find(c=>c.pid===p.id&&c.id===x.id)?.last||x.last]:['','','',''];
  })])];
  if(k==='reminders')return [['伙伴名称','负责人','联系人','层级','职务','星标','最近对接','应访日期','状态','计划拜访'],...rows.map(c=>[c.p.name,c.p.owner,c.name,c.level,c.title,yes(c.star),c.last,c.star?c.due:'',c.status,c.plan])];
  if(k==='metrics')return [['伙伴名称','负责人',...actions,'覆盖数'],...rows.map(x=>[x.name,x.owner,...x.done.map(yes),x.done.filter(Boolean).length])];
  if(k==='resources')return [['伙伴名称','级别','子行业','区域',...['投入合计',...types,'折算配额','已分配','剩余配额','合作业绩','已分配减业绩','订货额',...products].map(t=>t+unit),'履约情况'],
    ...rows.map(x=>[x.p.name,x.p.tier,x.p.industry,x.p.region,x.invest,...x.values,x.quota??'',x.p.assigned,x.remain??'',x.p.performance,x.gap,x.orders,...x.p.sales,x.p.delivery])];
  return [sheets[k],...rows.map(x=>{
    const p=map.get(x.pid),c=byId(p.contacts,x.cid);
    return [p.name,x.day,...(k==='visits'?[c.name,c.level,c.title,x.body,x.action,x.author]:k==='inputs'?[x.type,x.qty,x.value,x.body]:[x.category,x.source,x.body,x.owner,x.reply,x.status])];
  })];
}
export function csvContent(rows){
  const safe=v=>{
    const str=String(v??'');
    const escaped=typeof v==='string'&&/^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(str)?"'"+str:str;
    return '"'+escaped.replaceAll('"','""')+'"';
  };
  return '\uFEFF'+rows.map(row=>row.map(safe).join(',')).join('\r\n')+'\r\n';
}
export function download(name,rows){
  const blob=new Blob([csvContent(rows)],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');
  const url=URL.createObjectURL(blob);
  a.href=url;a.download=name+'.csv';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}

const norm=s=>String(s??'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
const synonyms={'伙伴':['伙伴名称'],'合作伙伴':['伙伴名称'],'owner':['负责人'],'认证级别':['级别'],'业务覆盖区域':['区域'],'类别':['子行业'],'行业':['子行业'],'企业年营收/亿':['年营收'+unit,10000],'伙伴池':['战略伙伴'],'接口人':['接口人姓名'],'互动日期':['日期'],'动作日期':['日期'],'对方信息':['对接人'],'动作类型':['关键动作'],'动作内容':['沟通事项'],'我方工号':['录入人'],'联系人':['对接人'],'关键动作类型':['关键动作'],'沟通内容':['沟通事项']};
const ensure=(yes,why)=>{if(!yes)throw Error(why)};
const readDay=s=>{
  const value=String(s).replace(/^(\d{4})[/.年-](\d{1,2})[/.月-](\d{1,2})日?$/,(m,y,o,d)=>y+'-'+o.padStart(2,'0')+'-'+d.padStart(2,'0'));
  ensure(isDay(value)&&value<=today()&&value>='1900-01-01','日期无效或晚于今天，请使用 YYYY-MM-DD');
  return value;
};
const number=s=>{
  if(typeof s==='number'){ensure(Number.isFinite(s)&&s>=0&&s<=1e10,'金额超出范围');return s}
  ensure(/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,6})?$/.test(s),'数字无效，请用非负数，金额单位按表头填写');
  const n=Number(s.replaceAll(',',''));ensure(n<=1e10,'金额超出范围');return n;
};
const member=(s,allowed,label)=>{ensure(allowed.includes(s),label+'须为'+allowed.join('、'));return s};
const bool=(s)=>['是','1','TRUE','true','战核','战略'].includes(member(s,['是','否','1','0','TRUE','true','false','FALSE','战核','战略','作战地图','储备','产业'],'标记'));
const identity=(k,r)=>JSON.stringify([r.pid,r.day,r.body,...(k==='visits'?[r.cid]:k==='inputs'?[r.type,r.value,r.qty]:[r.category,r.source])]);

// 不覆盖缺失列，不从未标注单位的金额列猜测口径，不在预览阶段变更台账。
function standardPreview(k,sheet,db){
  ensure(sheets[k]&&sheet.rows.length>1,'请在第一行填写表头，并至少保留一行数据');
  const next=structuredClone(db);
  const [first,...records]=sheet.rows;
  const both=k==='partners'&&first[1].includes('伙伴名称')&&records[0]?.[1].includes('业务对标');
  const second=both?records.shift()[1]:[];
  const width=Math.max(first[1].length,second.length);
  const fields=new Map(),ignored=[];
  for(let i=0;i<width;i++){
    let title=first[1][i]||second[i];
    if(!title)continue;
    let [key,mult]=Object.hasOwn(synonyms,norm(title))?synonyms[norm(title)]:[title,1];
    if(k==='partners'&&both&&second[i]==='职务')key='接口人职务';
    const canonical=sheets[k].find(x=>norm(x)===norm(key));
    if(!canonical){ignored.push(title);continue}
    ensure(!fields.has(canonical),'重复表头「'+canonical+'」');
    fields.set(canonical,[i,mult||1]);
  }
  const required={partners:['伙伴名称'],visits:['伙伴名称','日期','对接人','沟通事项'],inputs:['伙伴名称','日期','投入类型','核定价值'+unit,'投入说明'],voices:['伙伴名称','日期','反馈维度','反馈问题']};
  required[k].forEach(x=>ensure(fields.has(x),'缺少表头「'+x+'」，请下载对应模板'));
  if(k==='partners'){
    ensure(fields.size>1,'仅识别伙伴名称，请核对表头及金额单位');
    ensure(!ignored.some(x=>/订货额|已分配|合作业绩|年营收|通用计算|AI计算|存储|软件与服务/.test(norm(x).replace('ai','AI'))),'存在无法识别的金额表头，请使用模板中的产品线与万元单位');
  }
  let inserted=0,updated=0,duplicates=0,people=0;
  const names=new Map(next.partners.map(p=>[p.name,p])),used=new Set();
  const existing=new Set(k==='partners'?[]:next[k].map(r=>identity(k,r)));
  const sample=[];
  for(const [line,values] of records){
    try{
      const get=(field,fallback='')=>{
        if(!fields.has(field))return fallback;
        const [idx,mult]=fields.get(field),v=String(values[idx]??'').trim();
        if(!v)return fallback;
        ensure(v.length<=1000,field+'超过 1000 字');
        return mult===1?v:String(number(v)*mult);
      };
      for(const r of required[k])ensure(get(r),'请填写'+r);
      const name=get('伙伴名称');
      ensure(name.length<=100&& !/^(总计|合计|小计)$/.test(name),'请检查伙伴名称并删除合计行');
      let p=names.get(name);
      if(k==='partners'){
        ensure(!used.has(name),'伙伴名称重复。请按伙伴汇总后导入');
        used.add(name);
        if(!p){
          p={id:uid(),name,contacts:[],tier:'其他',owner:'待指定',region:'未划分',industry:'未分类',strategic:false,skills:[],sales:[0,0,0,0],performance:0,revenue:0,assigned:0,delivery:'待核验',fit:'一般'};
          next.partners.push(p);names.set(name,p);inserted++;
        }else updated++;
        const t=get('级别',p.tier);
        p.tier=member(t==='金牌认证'?'金牌':t,tiers,'级别');
        p.owner=get('负责人',p.owner);p.region=get('区域',p.region);p.industry=get('子行业',p.industry);
        p.strategic=bool(get('战略伙伴',yes(p.strategic)));
        p.revenue=number(get('年营收'+unit,p.revenue));
        p.fit=member(get('业务关联度',p.fit),['高','较高','一般'],'业务关联度');
        if(get('能力标签'))p.skills=unique(get('能力标签').split(/[、,，;；|]/).filter(Boolean).map(x=>member(x.trim(),skills,'能力标签')));
        p.sales=products.map((x,i)=>number(get(x+unit,p.sales[i])));
        p.performance=number(get('合作业绩'+unit,p.performance));p.assigned=number(get('已分配'+unit,p.assigned));
        p.delivery=member(get('履约情况',p.delivery),fulfill,'履约情况');
        for(const l of levels){
          const contact=get(l+'姓名');
          if(!contact)continue;
          let c=byName(p.contacts,contact);
          if(!c){c={id:uid(),name:contact,title:'',level:l,last:'',star:false,plan:''};p.contacts.push(c);people++}
          ensure(c.level===l,'同名联系人层级冲突，请在伙伴档案核对');
          c.title=get(l+'职务',c.title);c.star=bool(get(l+'星标',yes(c.star)));
          if(get(l+'最近对接'))c.last=readDay(get(l+'最近对接'));
        }
      }else{
        ensure(p,'未找到「'+name+'」，请先导入伙伴名录');
        let r={id:uid(),pid:p.id,day:readDay(get('日期'))};
        if(k==='visits'){
          let c=byName(p.contacts,get('对接人'));
          if(!c){
            c={id:uid(),name:get('对接人'),level:member(get('层级','接口人'),levels,'联系人层级'),title:get('职务'),last:'',star:false,plan:''};p.contacts.push(c);people++;
          }
          ensure(!get('层级')||get('层级')===c.level,'联系人层级与档案不一致');
          const body=get('沟通事项');
          Object.assign(r,{cid:c.id,body,action:member(get('关键动作',estimate(body,c.level)),actions,'关键动作'),author:get('录入人',p.owner)});
        }else if(k==='inputs'){
          Object.assign(r,{type:member(get('投入类型'),types,'投入类型'),body:get('投入说明'),qty:number(get('数量','1')),value:number(get('核定价值'+unit))});
          ensure(r.qty>0&&r.qty<=1e6&&Number.isInteger(r.qty),'数量应为不超过 100 万的正整数');
          ensure(r.value>0||r.type===types[3],'仅引荐资源可以填写零核定价值');
        }else{
          Object.assign(r,{category:member(get('反馈维度'),categories,'反馈维度'),body:get('反馈问题'),source:get('反馈来源'),owner:get('负责人',p.owner),reply:get('应对方案'),status:member(get('处理状态','待响应'),statuses,'处理状态')});
          ensure(r.status!=='已闭环'||r.reply,'已闭环反馈需要应对方案');
        }
        const id=identity(k,r);
        if(existing.has(id)){duplicates++;continue}
        next[k].push(r);existing.add(id);inserted++;
      }
      if(sample.length<6)sample.push([line,...[...fields.keys()].slice(0,5).map(x=>get(x))]);
    }catch(e){throw Error('第 '+line+' 行，'+e.message)}
  }
  ensure(inserted+updated>0,duplicates?'所有记录均已存在，无需重复导入':'没有可导入的数据');
  return {next,inserted,updated,duplicates,people,ignored,sample,headers:['行号',...[...fields.keys()].slice(0,5)]};
}


export const templates={...sheets,
  contacts:['伙伴名称','联系人','层级','职务','星标','最近对接','计划拜访'],
  orders:['订单行号','伙伴名称','产品线','订货额（万元）']
};
export const incoming={...sheetNames,contacts:'组织联系人',orders:'订货明细'};
function columnMap(header){
  const map=new Map();
  header.forEach((x,i)=>{
    if(!x)return;
    const key=norm(x);
    ensure(!map.has(key),'表头重复，请核对「'+x+'」');
    map.set(key,i);
  });
  return (name,required=true)=>{
    const i=map.get(norm(name));
    ensure(!required||i!==undefined,'缺少表头「'+name+'」');
    return i;
  };
}
function contactsSheet(sheet,db){
  const [[,header],...records]=sheet.rows;
  const find=columnMap(header);
  const columns=templates.contacts.map((x,i)=>find(x,i<3));
  const next=structuredClone(db);
  const companies=new Map(next.partners.map(p=>[p.name,p]));
  const used=new Set(),sample=[];
  let inserted=0,updated=0;
  for(const [n,values] of records){
    try{
      const [company,name,level,title,flag,last,plan]=columns.map(i=>String(values[i]??'').trim());
      const p=companies.get(company);
      ensure(p,'请先导入伙伴「'+company+'」');
      ensure(name&&name.length<=60&&title.length<=80,'请填写姓名，并核对职务长度');
      member(level,levels,'层级');
      const key=p.id+':'+name;
      ensure(!used.has(key),'同一伙伴下联系人重名，请核对');
      used.add(key);
      let c=byName(p.contacts,name);
      if(!c){
        inserted++;c={id:uid(),name,level,title:'',star:false,last:'',plan:''};p.contacts.push(c);
      }else updated++;
      c.level=level;
      if(title)c.title=title;
      if(flag)c.star=bool(flag);
      if(last)c.last=readDay(last);
      if(plan){ensure(isDay(plan),'请检查计划日期');c.plan=plan}
      if(sample.length<6)sample.push([n,company,c.name,c.level,c.title,yes(c.star)]);
    }catch(e){throw Error('第 '+n+' 行，'+e.message)}
  }
  ensure(inserted+updated>0,'没有可导入的记录');
  return {next,inserted,updated,people:inserted,duplicates:0,sample,ignored:[],headers:['行号',...templates.contacts.slice(0,5)]};
}
function orderSheet(sheet,db){
  const [[,header],...records]=sheet.rows;
  const find=columnMap(header),idIdx=find('订单行号'),pIdx=find('伙伴名称'),lineIdx=find('产品线');
  const wan=find('订货额（万元）',false),yuan=find('订货额（元）',false);
  ensure((wan===undefined)!==(yuan===undefined),'请只保留一个金额列「订货额（元）」或「订货额（万元）」');
  const next=structuredClone(db);
  const companies=new Map(next.partners.map(p=>[p.name,p]));
  const orderLines=new Set(),totals=new Map();
  for(const [n,values] of records){
    try{
      const [key,name,product,value]=[idIdx,pIdx,lineIdx,wan??yuan].map(i=>String(values[i]??'').trim());
      ensure(key&&!orderLines.has(key),'订单行号为空或重复。多行订单请使用订单号加行号');
      orderLines.add(key);
      ensure(companies.has(name),'请先导入伙伴「'+name+'」');
      const index=products.findIndex(x=>norm(x)===norm(product));
      ensure(index>=0,'产品线须为'+products.join('、'));
      const mul=wan!==undefined?1e6:100;
      const cents=number(value)*mul;
      ensure(Math.abs(cents-Math.round(cents))<0.0001&&Number.isSafeInteger(Math.round(cents)),'订货额请精确到分');
      if(!totals.has(name))totals.set(name,[0,0,0,0]);
      const arr=totals.get(name);arr[index]+=Math.round(cents);
      ensure(Number.isSafeInteger(arr[index]),'订货额合计超出范围');
    }catch(e){throw Error('第 '+n+' 行，'+e.message)}
  }
  const sample=[];let total=0;
  for(const [name,arr] of totals){
    const p=companies.get(name);
    const original=sum(p.sales);
    p.sales=arr.map(v=>v/1e6);
    total+=sum(p.sales);
    if(sample.length<6)sample.push([name,original,...p.sales,sum(p.sales)]);
  }
  ensure(totals.size,'没有可导入的订单行');
  return {next,inserted:0,updated:totals.size,duplicates:0,people:0,sample,
    headers:['伙伴','原合计',...products,'新合计'],ignored:[],
    warning:'将按 '+records.length+' 行订单重算 '+totals.size+' 家伙伴的四条产品线，共 '+Number(total.toFixed(6))+' 万元。名单内缺失产品线按 0，其他伙伴不变。请确认导入的是完整累计快照。'};
}

// 旧版作战地图有双行表头，含“例如”行和文本型营收。重名记录单独列出，避免误认成同一法人。
function oldMap(sheet,db){
  const [top,...records]=sheet.rows;
  const hasTwo=records[0]?.[1]?.includes('业务对标');
  const second=hasTwo?records.shift()[1]:[];
  const labels=Array.from({length:Math.max(top[1].length,second.length)},(_,i)=>top[1][i]||second[i]||'');
  const nameCol=labels.indexOf('伙伴名称');
  const revCol=labels.indexOf('企业年营收/亿');
  const count=new Map();
  let skipped=0,approx=0;
  const body=records.filter(([,cells])=>{
    const name=String(cells[nameCol]||'').trim();
    if(!name||/^(例如|示例|举例)[：:]/.test(name)){skipped++;return false}
    count.set(name,(count.get(name)||0)+1);
    return true;
  });
  const out=[top,...(hasTwo?[sheet.rows[1]]:[])],errors=[];
  for(const [line,cells] of body){
    const name=String(cells[nameCol]).trim();
    if(count.get(name)>1){errors.push([line,name,'同一底表内名称重复，请核对后单独导入']);continue}
    const row=cells.slice(),raw=String(row[revCol]||'').trim();
    if(raw){
      const parts=raw.match(/^([0-9.,]+)\s*(亿|万)?元?\s*(左右|上下|约)?$/);
      ensure(parts,'第 '+line+' 行，无法确认营收单位，请核对');
      const value=number(parts[1])*(parts[2]==='万'?0.0001:1);
      row[revCol]=String(Number(value.toFixed(6)));
      if(parts[3]){approx++;errors.push([line,name,'营收为估算值，原文 '+raw])}
    }
    out.push([line,row]);
  }
  ensure(out.length>(hasTwo?2:1),'没有可单独识别的伙伴，请检查空行或重名伙伴');
  const result=standardPreview('partners',{rows:out},db);
  const skippedDuplicates=body.length-(out.length-(hasTwo?2:1));
  result.warning='已识别旧版伙伴作战地图，营收统一折为万元。略过 '+skipped+' 行示例或空白，排除 '+skippedDuplicates+' 行重名记录，含 '+approx+' 项估算营收。仅导入伙伴及接口人资料，历史动作请从互动明细导入。';
  result.errors=errors;
  return result;
}
export function preview(kind,sheet,db){
  ensure(sheet?.rows?.length>1,'请先保留一行表头和一行数据');
  if(kind==='contacts')return contactsSheet(sheet,db);
  if(kind==='orders')return orderSheet(sheet,db);
  const top=sheet.rows[0][1],second=sheet.rows[1][1];
  if(kind==='partners'&&top.includes('伙伴名称')&&
    (top.includes('企业年营收/亿')&&top.includes('合作历史备注')||second.includes('业务对标')&&second.includes('企业年营收/亿')))return oldMap(sheet,db);
  return standardPreview(kind,sheet,db);
}
