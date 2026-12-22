import test from 'node:test';
import assert from 'node:assert/strict';
import {actions,anniversary,aggregate,blank,contactsOf,estimate,extract,financial,period,series,shift,sum,today,unique} from '../static/domain.js';
import {demo} from '../static/fixtures.js';
import {preview,output,csvContent,sheets} from '../static/exchange.js';
import {renderPage,shell,routes} from '../static/pages.js';

const end='2026-12-20',data=demo(end);
const ctx=()=>({db:data,end,map:new Map(data.partners.map(p=>[p.id,p])),days:14,
  q:'',tab:'',f:{},index:1,size:12,sort:'invest',name:'林川',contacts:contactsOf(data,end),history:[]});
const input=rows=>({rows:rows.map((r,i)=>[i+1,r])});
const imports=(key,rows,db)=>preview(key,input(rows),db);
test('三个自然月截到月末，覆盖闰年和跨年',()=>{
  assert.equal(anniversary('2023-11-30'),'2024-02-29');
  assert.equal(anniversary('2025-11-30'),'2026-02-28');
  assert.equal(anniversary('2026-01-31'),'2026-04-30');
  assert.equal(anniversary('2026-12-20'),'2027-03-20');
});
test('到期当天不算逾期，首次未访和取消星标分别统计',()=>{
  const p={id:'k',contacts:[{id:'a',star:true,last:'2026-09-20'},{id:'b',star:true,last:''},{id:'c',star:false,last:'2026-01-01'}]};
  const people=day=>Object.fromEntries(contactsOf({partners:[p],visits:[]},day).map(c=>[c.id,c.status]));
  assert.deepEqual(people(end),{a:'即将到期',b:'未对接',c:'常规'});
  assert.equal(people('2026-12-21').a,'已逾期');
  assert.equal(people('2026-12-05').a,'正常');
});
test('同伴不同联系人互不清除提醒，新纪录与初始日期取最近值',()=>{
  const d=structuredClone(data);
  const count=()=>contactsOf(d,end).filter(x=>x.status==='已逾期').length;
  assert.equal(count(),6);
  d.visits.unshift({pid:'p0',cid:'p0c1',day:end});assert.equal(count(),6);
  d.visits.unshift({pid:'p0',cid:'p0c0',day:'2026-02-01'});assert.equal(count(),6);
  d.visits.unshift({pid:'p0',cid:'p0c0',day:end});assert.equal(count(),5);
});
test('双周统计首尾都包含、排除未来、上期窗口不重叠',()=>{
  const arr=[0,1,13,14,15,27,28,-1].map((x,i)=>({id:'v'+i,pid:'p',day:shift(end,-x)}));
  assert.deepEqual(period(arr,14,end).map(x=>x.id),['v0','v1','v2']);
  assert.deepEqual(period(arr,14,shift(end,-14)).map(x=>x.id),['v3','v4','v5']);
  assert.equal(sum(series(arr,14,end)),3);
});
test('七类动作都可匹配，联合拜访不会被高层关键词覆盖',()=>{
  for(const k of actions)assert.equal(estimate(k),k);
  assert.equal(estimate('和总经理联合拜访园区'),actions[4]);
  assert.equal(estimate('政策解读及奖励规则'),actions[5]);
});
test('一句话匹配联系人、公司、动作和相对日期',()=>{
  const r=extract('昨天拜访云启科技陆明远，沟通明年合作方向',data.partners,end);
  assert.equal(r.p.id,'p0');assert.equal(r.c.id,'p0c0');
  assert.equal(r.day,'2026-12-19');assert.equal(r.action,'高层拜访');
  assert.equal(extract('12月30日讨论',data.partners,'2026-01-02').day,'2025-12-30');
  assert.equal(extract('2026-02-30日',data.partners,end).day,'');
});
test('多次重复动作只计一个伙伴与动作组合，指标分母为 0 显示未定义',()=>{
  const d=blank();
  assert.deepEqual(aggregate(d,14,end).metrics,[null,null,null,null]);
  d.partners.push(...data.partners.slice(0,2));
  const v={day:end,pid:'p0',action:actions[2]};
  d.visits.push({...v,id:'x'},{...v,id:'y'});
  d.voices.push({day:end,status:'已闭环'},{day:end,status:'处理中'});
  const m=aggregate(d,14,end);
  assert.equal(m.visits.length,2);assert.equal(m.active.size,1);assert.equal(m.seen[2].size,1);
  assert.deepEqual(m.pairs,[[1,2],[2,2],[1,14],[1,2]]);
  assert.equal(series(d.visits,14,end,true).at(-1),1);
});
test('核定价值只折算一次，已分配与业绩不双扣，超配显示负余额',()=>{
  const f=financial({sales:[1,2,3,4],performance:13.7,assigned:20},[{type:'样机',value:8.25,qty:3},{type:'垫资',value:1,qty:1}],[1.5,1.2,1,.5]);
  assert.deepEqual([f.invest,f.quota,f.remain,f.gap,f.orders],[9.25,11.4,-8.6,6.3,10]);
});
test('虚构台账中记录可追溯，没有重复对接、错配或孤立人员',()=>{
  const s=ctx();
  assert.equal(s.map.size,72);assert.equal(s.map.size,unique(data.partners.map(p=>p.name)).length);
  for(const v of data.visits){assert(s.map.get(v.pid)?.contacts.some(c=>c.id===v.cid));assert(actions.includes(v.action))}
  assert.equal(unique(data.visits.map(x=>[x.pid,x.cid,x.day,x.body].join('|'))).length,data.visits.length);
  assert.equal(period(data.visits,14,end).length,177);
  for(const v of data.voices)assert(v.status!=='已闭环'||v.reply);
});
test('全品类、总代、铂金先分组再按四条产品线合计排序，最多 50 家',()=>{
  for(const tab of ['top','总代','铂金']){
    const s={...ctx(),page:'partners',tab};
    renderPage(s);
    const expect=data.partners.filter(p=>tab==='top'||p.tier===tab).sort((a,b)=>sum(b.sales)-sum(a.sales)).slice(0,50);
    assert.deepEqual(s.exportRows,expect);
  }
});
test('全国总代仅筛综合和综合制造，且筛选同步导出',()=>{
  const s={...ctx(),page:'resources',tab:'national'};renderPage(s);
  assert.equal(s.exportRows.length,7);
  for(const {p} of s.exportRows)assert(p.tier==='总代'&&['综合','综合制造'].includes(p.industry));
});
test('所有页面支持空台账、演示和标签筛选，无无效数值',()=>{
  for(const page of Object.keys(routes)){
    for(const db of [blank(),data]){
      const s={...ctx(),page,db,contacts:contactsOf(db,end),local:db!==data,public:db===data};
      const html=renderPage(s);
      assert(!/undefined|null%|NaN|Infinity/.test(html),page);
      assert(shell(s).sidebar.includes('xBoss'));
      assert.equal(html.includes('data-act="import"'),s.local&&['data','home'].includes(page));
    }
  }
});
test('文本转义，导出时防止公式解释，保留合法负数',()=>{
  const db=structuredClone(data);
  db.partners[0].name='<img src=x onerror=alert(1)>';
  const s={...ctx(),db,contacts:contactsOf(db,end),map:new Map(db.partners.map(p=>[p.id,p])),page:'home'};
  const html=renderPage(s);assert(!html.includes('<img src=x'));assert(html.includes('&lt;img'));
  const out=csvContent([['=1+1',' +1','2"3','a,b',-7.5]]);assert(out.includes("'=1+1"));assert(out.includes('"2""3"'));assert(out.includes('"-7.5"'));
});
test('四种模板可无损回读样例，重复导入追加表自动去重',()=>{
  const map=ctx().map;let db=blank();
  for(const key of Object.keys(sheets)){
    const rows=output(key,data[key],map);
    const r=imports(key,rows,db);
    assert.equal(r.inserted,data[key].length);
    if(key!=='partners')assert.throws(()=>imports(key,rows,r.next),/已存在/);
    db=r.next;
  }
  assert.deepEqual(aggregate(db,14,end).metrics,aggregate(data,14,end).metrics);
  assert.deepEqual(db.partners.map(x=>x.sales),data.partners.map(x=>x.sales));
});
test('导入预览无副作用，重复与错误行明确指出，局部更新保留已填字段',()=>{
  const d=blank(),rows=[['伙伴名称','负责人','通用计算（万元）','高层姓名','高层星标'],['甲公司','甲','2.5','张总','是']];
  const p=imports('partners',rows,d);
  assert.equal(p.next.partners[0].sales[0],2.5);assert.equal(d.partners.length,0);
  const q=imports('partners',[['伙伴名称','负责人'],['甲公司','乙']],p.next);
  assert.equal(q.updated,1);assert.equal(q.next.partners[0].sales[0],2.5);assert(q.next.partners[0].contacts[0].star);
  assert.throws(()=>imports('partners',[...rows,rows[1]],d),/第 3 行/);
  assert.throws(()=>imports('partners',[['伙伴名称','负责人','通用计算（元）'],['甲公司','乙','1']],d),/金额表头/);
  assert.throws(()=>imports('visits',[sheets.visits,['甲公司','2030-01-01','张总','','','沟通']],p.next),/第 2 行/);
  assert.throws(()=>imports('visits',[sheets.visits,['未知',today(),'张总','','','沟通']],p.next),/未找到/);
});
test('闭环需要方案，旧名录的亿单位转为万元',()=>{
  const d=imports('partners',[['伙伴名称','企业年营收/亿'],['甲公司','1.5']],blank()).next;
  assert.equal(d.partners[0].revenue,15000);
  assert.throws(()=>imports('voices',[sheets.voices,['甲公司',today(),'产品','接口人','延迟','甲','','已闭环']],d),/应对方案/);
});


test('订单明细按伙伴产品线汇总，单位折算到分，重复行拒绝，重复快照不会翻倍',()=>{
  const header=['订单行号','伙伴名称','产品线','订货额（元）'];
  const rows=[header,['T1','云启科技','AI 计算','100.05'],['T2','云启科技','AI 计算','88'],['T3','云启科技','存储','5950']];
  const a=imports('orders',rows,data);
  assert.deepEqual(a.next.partners[0].sales,[0,0.018805,0.595,0]);
  assert.deepEqual(a.next.partners[1],data.partners[1]);
  const b=imports('orders',rows,a.next);
  assert.deepEqual(a.next,b.next);
  assert.throws(()=>imports('orders',[...rows,rows[1]],data),/行号为空或重复/);
  assert.throws(()=>imports('orders',[header,['T4','云启科技','存储','1.234']],data),/精确到分/);
  assert.throws(()=>imports('orders',[header,['T5','云启科技','智能计算','2']],data),/产品线/);
});
test('同层多联系人可追加、再次导入可更新，不会冲掉原联系人',()=>{
  const rows=[['伙伴名称','联系人','层级','职务','星标','最近对接','计划拜访'],['云启科技','陆明远','高层','董事长','是','2026-02-01',''],['云启科技','陆飞','高层','总经理','否','2026-01-01','']];
  const r=imports('contacts',rows,data);
  assert.equal(r.people,1);assert.equal(r.updated,1);
  assert.equal(r.next.partners[0].contacts.length,4);
  assert.equal(r.next.partners[0].contacts[0].title,'董事长');
  assert.equal(extract('今天拜访云启科技陆总',data.partners,end).c.id,'p0c0');
  assert.equal(extract('今天拜访云启科技陆总',r.next.partners,end).c,undefined);
  assert.throws(()=>imports('contacts',[...rows,rows[1]],data),/重名/);
});
test('旧地图排除全部重名行，金额支持文本单位，估算项单独列明',()=>{
  const rows=[['序号','类别','合作历史备注','','伙伴名称','关键动作'],['','','','owner','','业务对标','企业年营收/亿','接口人','职务'],
    ['1','综合','','甲','测试企业','','1.9亿左右','李明','总监'],
    ['2','综合','','甲','重复名','','1.1亿','张三','经理'],
    ['3','综合','','乙','重复名','','1.8亿','李四','经理'],
    ['4','综合制造','','乙','第二企业','','6200万','张小明','经理'],
    ['','','','','例如：示例','','2亿']];
  const r=imports('partners',rows,blank());
  assert.equal(r.inserted,2);assert.equal(r.errors.length,3);assert.equal(r.next.partners[0].revenue,19000);
  assert.equal(r.next.partners[1].revenue,6200);assert.equal(r.next.partners[0].contacts[0].title,'总监');
});
test('业绩未填时资源池有名录，TOP 榜不把零订货算进名次',()=>{
  const s={...ctx(),page:'partners',tab:'top',db:structuredClone(data)};
  s.db.partners.forEach(p=>p.sales=[0,0,0,0]);renderPage(s);assert.equal(s.exportRows.length,0);
  s.tab='all';renderPage(s);assert.equal(s.exportRows.length,72);
});

import {report,reportFile} from '../static/brief.js';
import {rankingSheet} from '../static/exchange.js';
test('总代与铂金合并取前 50，筛选后导出原始排名及各线合计，不导出联系人',()=>{
  const s={...ctx(),page:'partners',tab:'combined'};
  renderPage(s);
  const rows=data.partners.filter(p=>['总代','铂金'].includes(p.tier)).sort((a,b)=>sum(b.sales)-sum(a.sales)).slice(0,50);
  assert.equal(s.exportRows.length,50);
  assert.deepEqual(s.exportRows,rows);
  s.f.tier='铂金';renderPage(s);
  const [header,...body]=rankingSheet(s.exportRows,s.rankings);
  assert.equal(header.length,15);
  assert.equal(body[0][0],2);
  for(const row of body){
    assert.equal(row[2],'铂金');
    assert.equal(rows[row[0]-1].name,row[1]);
    assert.equal(row[7],sum(row.slice(8,12)));
  }
  assert(!JSON.stringify(body).includes(data.partners[1].contacts[0].name));
});
test('简报与总览同口径，独立文件只保留汇总，不包含姓名、伙伴或反馈原文',()=>{
  const brief=report(data,14,end);
  assert.equal(brief.range,'2026-12-07 至 2026-12-20');
  assert.match(brief.text,/互动次数 177 次，较上期增加 59 次/);
  assert.match(brief.text,/覆盖伙伴 52 家/);
  assert.match(brief.text,/伙伴声音闭环率 52.9%/);
  assert.match(brief.text,/6 位星标联系人待拜访/);
  const html=reportFile(brief);
  for(const unsafe of ['<script','src=','href=','云启科技','陆明远','林川',data.voices[0].body,data.visits[0].body])assert(!html.includes(unsafe));
  assert(!html.includes('undefined'));assert(html.includes('全部虚构'));
  const empty=report(blank(),30,end,true);
  assert(!/NaN|Infinity|undefined/.test(empty.text));assert(!empty.text.includes('双周'));
  assert(empty.html.includes('本机台账'));
});
test('已有计划按日升序显示，安排不清除提醒，实际拜访完成计划',()=>{
  const db=structuredClone(data);
  db.partners[0].contacts[0].plan=shift(end,3);
  db.partners[4].contacts[0].plan=shift(end,1);
  const s={...ctx(),page:'reminders',tab:'planned',db,contacts:contactsOf(db,end)};
  renderPage(s);
  assert.deepEqual(s.exportRows.map(c=>c.pid),['p4','p0']);
  assert.equal(s.exportRows[0].status,'已逾期');
  db.visits.push({pid:'p4',cid:'p4c0',day:shift(end,1)});
  s.contacts=contactsOf(db,shift(end,1));renderPage(s);
  assert.deepEqual(s.exportRows.map(c=>c.pid),['p0']);
});
test('表格中非引荐零值与异常数量禁止入账，兼容 AI计算 的空格差异',()=>{
  const record=['云启科技',end,'样机','1','0','样机'];
  assert.throws(()=>imports('inputs',[sheets.inputs,record],data),/零核定价值/);
  record[2]='引荐资源';assert.equal(imports('inputs',[sheets.inputs,record],data).inserted,1);
  record[3]='1000001';assert.throws(()=>imports('inputs',[sheets.inputs,record],data),/正整数/);
  const r=imports('orders',[['订单行号','伙伴名称','产品线','订货额（元）'],['Z1','云启科技','AI计算','36000']],data);
  assert.deepEqual(r.next.partners[0].sales,[0,3.6,0,0]);
});

test('听写常见日期支持星期、中文日期、全角数字，金额小数不误认为日期',()=>{
  const when=(text,date=end)=>extract(text,data.partners,date).day;
  assert.equal(when('上周五拜访了云启科技'),'2026-12-11');
  assert.equal(when('本周五拜访了云启科技'),'2026-12-18');
  assert.equal(when('周日拜访云启科技','2026-12-16'),'2026-12-13');
  assert.equal(when('十二月十八日拜访了云启科技'),'2026-12-18');
  assert.equal(when('二〇二六年三月一号讨论政策'),'2026-03-01');
  assert.equal(when('１２月１８号组织对接'),'2026-12-18');
  assert.equal(when('昨天核对 2.5 万元的样机'),'2026-12-19');
  assert.equal(when('今天讨论明年预算 12.5 万元'),end);
  assert.equal(when('交流新增 12.09 万元预算'),'');
  assert.equal(when('12.18日沟通'),'2026-12-18');
  assert.equal(when('2026-12-19共同拜访客户'),'2026-12-19');
  assert(extract('2026年2月30日',data.partners,end).dateError);
  assert(extract('下周二拜访',data.partners,end).dateError);
});
test('提及多个企业或多个联系人不擅自选定，嵌套简称优先全称',()=>{
  const two=extract('昨天拜访云启科技和星河数科',data.partners,end);
  assert(two.several);assert(!two.p);
  const a=data.partners[0];
  const people=extract(a.name+' '+a.contacts[0].name+' '+a.contacts[1].name,[a],end);
  assert(people.ambiguous);assert(!people.c);
  const pair=[a,{...a,id:'another',name:'云启科技分公司'}];
  assert.equal(extract('昨天拜访云启科技分公司',pair,end).p.id,'another');
});


test('系数全部为零时不提示超配，仍能筛查已分配与实绩差额',()=>{
  const db=structuredClone(data);
  db.rules=[0,0,0,0];
  db.partners[0].performance=2200;
  const s={...ctx(),page:'resources',local:true,db,sort:'remain',f:{state:'over'}};
  const html=renderPage(s);
  assert(html.includes('待设置'));assert(!html.includes('超出配额'));
  assert.equal(s.exportRows.length,db.partners.length);
  assert.equal(s.sort,'invest');
  assert(s.exportRows.every(x=>x.remain===null&&x.quota===null));
  s.f.state='behind';renderPage(s);
  assert.deepEqual(s.exportRows.map(x=>x.p.id),['p0']);
  const [header,row]=output('resources',s.exportRows,s.map);
  assert.equal(header.length,row.length);
  assert.equal(row[header.indexOf('剩余配额（万元）')],'');
  assert.equal(row[header.indexOf('已分配减业绩（万元）')],db.partners[0].assigned-2200);
  s.f.state='delay';renderPage(s);
  assert(s.exportRows.length>0&&s.exportRows.every(x=>x.p.delivery==='有延误'));
});
test('投入、业绩、订货和余额四种排序按数值降序输出',()=>{
  const db=structuredClone(data);
  db.partners.at(-1).performance=22999;
  for(const sort of ['invest','performance','orders','remain']){
    const s={...ctx(),db,page:'resources',sort};renderPage(s);
    const vals=s.exportRows.map(x=>x[sort]);
    assert(vals.every((x,i)=>Number.isFinite(x)&&(!i||x<=vals[i-1])));
    if(sort==='performance')assert.equal(vals[0],22999);
  }
});
