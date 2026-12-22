import {actions,levels,products,tiers,skills,types,categories,statuses,goals,today,num,rate,sum,round,pct,unique,diff,shift,byId,byPid,descending,period,aggregate,series,contactsOf,financial} from './domain.js';
import {icon,esc,btn,tool,arrow,tag,actionTag,select,field,input,note,money,when,empty,head,panel,segments,table,owner,percentBar,pAttr,mark,pname,flower,spark,trendChart} from './ui.js';

export const routes={
  home:['运营总览','LayoutDashboard'],visits:['互动记录','MessagesSquare'],reminders:['拜访提醒','CalendarClock'],
  partners:['伙伴资源池','Handshake'],resources:['投入与配额','Wallet'],voices:['伙伴声音','Headset'],metrics:['战略指标','Target'],
  data:['数据管理','Database']
};
export const periods=[['7','近 7 天'],['14','近 14 天'],['30','近 30 天'],['90','近 90 天']];
export const isDue=c=>['已逾期','未对接'].includes(c.status);
export const matches=(text,q)=>!q||text.toLowerCase().includes(q.toLowerCase().trim());
const plus=(act,label)=>btn(act,label,'Plus','btn primary');
const exportBtn=(label='导出')=>btn('export',label,'Download','btn outline');
const interval=(s,all=false)=>select('days',all?[...periods,['36500','全部日期']]:periods,s.days,'统计周期','CalendarDays','data-filter');
const search=ph=>`<label class="finder">${icon('Search',16)}${input('query','',ph,'data-search autocomplete="off" aria-label="列表搜索"')}</label>`;
const filter=(key,choices,value,placeholder)=>select(key,[['',placeholder],...choices],value,placeholder,'','data-filter');
const choice=(key,values,val,label)=>filter(key,unique(values.filter(Boolean)).sort(),val,label);
const filterLine=(s,html)=>`<div class="filterbar">${html}${s.q||Object.keys(s.f).some(k=>s.f[k])?btn('clear','重置','RotateCcw','text'):''}</div>`;
const link=(act,title,attrs='')=>btn(act,title,'','link',attrs);
const visitBtn=(p,c)=>btn('visit','记互动','SquarePen','btn small',`${pAttr(p)} ${c?`data-cid="${c.id}"`:''}`);
const statusColor=s=>['待响应','未对接','已逾期','有延误'].includes(s)?'red':['即将到期','处理中','待核验'].includes(s)?'amber':['正常','按约履行','已闭环'].includes(s)?'teal':'gray';
const statusTag=s=>tag(s,statusColor(s));
const kvalue=(label,value,unit='',hint='')=>`<div class="kvalue"><span>${label}</span><strong>${value}</strong> <small>${unit}</small>${hint?`<div class="sub">${hint}</div>`:''}</div>`;
const rowStats=arr=>`<section class="panel row-stats">${arr.join('')}</section>`;
const inner=(body,filters='')=>`<section class="panel list-panel">${filters}${body}</section>`;

export function shell(s){
  const overdue=s.contacts.filter(isDue).length;
  const account=s.name;
  const flowers=s.db.visits.filter(x=>x.author===account&&x.day.slice(0,7)===s.end.slice(0,7)).length;
  const navItem=k=>`<a href="#${k}" title="${routes[k][0]}" aria-label="${routes[k][0]}" ${s.page===k?'aria-current="page"':''}>${icon(routes[k][1],19)}<span>${routes[k][0]}</span>${k==='reminders'&&overdue?`<small class="badge">${overdue}</small>`:''}</a>`;
  const sidebar=`<div class="side-head"><a href="#home" class="logo"><img src="${typeof __PARTNER_DEMO__!=='undefined'&&__PARTNER_DEMO__?document.querySelector('link[rel=icon]').href:'/mark.svg'}" alt=""><strong>xBoss</strong><span>伙伴运营</span></a>${tool('menu','关闭菜单','X')}</div>
    <nav><div class="nav-group"><div class="nav-label">工作台</div>${['home','visits','reminders'].map(navItem).join('')}</div>
    <div class="nav-group"><div class="nav-label">伙伴管理</div>${['partners','resources','voices','metrics'].map(navItem).join('')}</div></nav>
    <div class="side-bottom"><button type="button" class="reward" data-act="ranking" title="查看互动贡献榜"><span>本月小红花</span><strong>${flowers}<small> 朵</small></strong><span>查看排行榜 ${icon('ChevronRight',13)}</span><span class="bloom">${flower(61)}</span></button>
    <div class="extras">${navItem('data')}${btn('help','使用帮助','CircleHelp','nav-link')}</div></div>`;
  const top=`<div class="crumb">${tool('menu','切换导航','PanelLeft')}<span class="pipe"></span>${icon('Building2',16)}<span>泛政府业务部</span>${icon('ChevronRight',14)}<b>伙伴运营</b></div>
    <div class="tools">${btn('lookup','<span>搜索伙伴、联系人</span><kbd>/</kbd>','Search','global-search','aria-label="搜索伙伴、联系人"')}
    ${btn('space',s.local?'本机台账':'演示数据','','mode '+(s.local?'live':''))}
    ${btn('share',icon('Share2',18),'','tool share-tool','title="分享演示链接" aria-label="分享演示链接"')}
    <button type="button" class="tool bell" data-act="notices" aria-label="待办通知" title="待办通知">${icon('Bell',20)}${overdue||s.db.voices.some(v=>v.status!==statuses[2])?'<i></i>':''}</button>
    <span class="pipe"></span><button type="button" class="account" data-act="account" aria-label="个人设置"><span class="myface">${esc(account[0])}</span><b>${esc(account)}</b>${icon('ChevronDown',14)}</button></div>`;
  return {sidebar,top};
}

function home(s){
  const {db,days,end,contacts}=s;
  const now=aggregate(db,days,end),prev=aggregate(db,days,shift(end,-days));
  const alerts=contacts.filter(isDue),due=contacts.filter(c=>c.status==='即将到期');
  const trend=series(db.visits,days,end);
  const n=Math.min(days,14);
  const strategic=new Set(db.partners.filter(p=>p.strategic).map(p=>p.id));
  const profile=series(db.visits,n,end,true);
  const strategicLine=series(db.visits.filter(v=>strategic.has(v.pid)),n,end,true);
  const points=series(db.voices,n,end);
  const info=[
    ['互动次数',now.visits.length,'次',prev.visits.length,'MessagesSquare','red',trend.slice(-n),'visits'],
    ['覆盖伙伴',now.active.size,'家',prev.active.size,'UsersRound','blue',profile,'covered'],
    ['战略伙伴激活率',now.metrics[0],'%',prev.metrics[0],'Target','teal',strategicLine,'metrics'],
    ['伙伴声音',now.voices.length,'条',prev.voices.length,'Headset','amber',points,'voices']
  ];
  const kpis=info.map(([label,value,unit,last,ico,tone,data,act])=>{
    const delta=value==null||last==null?null:unit==='%'?Math.round((value-last)*10)/10:rate(value-last,last);
    const change=delta==null?'暂无对比':delta===0?'持平':`${icon(delta>0?'ArrowUp':'ArrowDown',13)}${num(Math.abs(delta),1)}${unit==='%'?' 个百分点':'%'}`;
    return `<button type="button" data-act="${act}" class="panel summary-card"><span class="summary-label"><span class="square ${tone}">${icon(ico,18)}</span>${label}</span>
      <span class="amount">${value===null?'—':num(value,1)}<small>${value===null?'':unit}</small></span>
      <span class="delta">较上期 <b class="${delta>0?'positive':delta<0?'negative':''}">${change}</b></span>
      ${spark(data,tone)}</button>`;
  }).join('');
  const byPartners=s.measure==='覆盖伙伴';
  const chart=trendChart(byPartners?series(db.visits,days,end,true):trend,series(db.visits,days,shift(end,-days),byPartners),end,byPartners?'家':'次');
  const upcoming=[...alerts,...due].slice(0,4);
  const list=upcoming.map(c=>`<button type="button" class="urgent" data-act="follow" data-pid="${c.pid}" data-cid="${c.id}">
    ${mark(c.p,40)}<span class="grow"><strong>${esc(c.p.name)}</strong><small>${esc(c.name)} · ${esc(c.title||c.level)}</small></span>
    ${c.late==null?tag('未对接','red'):c.late>0?tag('逾期 '+c.late+' 天','red'):tag(c.late?'剩 '+-c.late+' 天':'今日到期','amber')}${icon('ChevronRight',15)}</button>`).join('');
  const coverage=actions.map((a,i)=>{
    const v=now.seen[i].size;
    return `<button class="cover-row" data-act="action" data-value="${a}"><span>${a}</span>${percentBar(rate(v,db.partners.length),i<5?'red':'blue')}<b>${pct(v,db.partners.length)}</b></button>`;
  }).join('');
  const recent=now.visits.slice().sort(descending).slice(0,7);
  const feed=recent.length?`<div class="feed">${recent.map(v=>{
    const p=s.map.get(v.pid),c=byId(p.contacts,v.cid);
    return `<button class="feed-row" data-act="visitDetail" data-id="${v.id}">${mark(p,36)}<span class="grow"><span class="feed-title"><strong>${esc(p.name)}</strong>${actionTag(v.action)}<small>${esc(c.name)} · ${esc(c.title||c.level)}</small></span><span class="summary">${esc(v.body)}</span></span><span class="feed-right">${esc(v.author)}<small>${when(v.day)}</small></span></button>`;
  }).join('')}</div>`:empty('本期暂无互动',plus('visit','记互动'));
  return head('运营总览',interval(s)+btn('brief',`<span>${days===14?'双周简报':'运营简报'}</span>`,'FileText','btn brief-btn','aria-label="查看运营简报" title="查看运营简报"')+plus('visit','记互动'))+
    (!db.partners.length?`<div class="start">${icon('Database',25)}<div class="grow"><b>开始建立伙伴台账</b><div class="sub">可以导入已有底表，也可以从第一家伙伴开始。</div></div>${btn('import','导入底表','Upload','btn')+plus('partner','新增伙伴')}</div>`:'')+
    `<div class="summaries">${kpis}</div>
    <div class="dash">
      ${panel('互动趋势',chart,segments('measure',['互动次数','覆盖伙伴'],s.measure),'trend-panel')}
      ${panel('拜访提醒'+(alerts.length?`<span class="badge">${alerts.length}</span>`:''),`<div class="urgent-list">${list||empty('星标联系人暂无到期提醒',arrow('reminders','查看联系人'),'CircleCheck')}</div>`,arrow('reminders'),'urgent-panel')}
      ${panel('最近互动',feed,arrow('visits'),'recent-panel')}
      <div class="right-stack">${panel('5+2 动作覆盖',`<div class="cover-list">${coverage}</div>`,tool('coverage','查看覆盖矩阵','Expand'),'cover-panel')}
      ${panel('订货额 TOP 5',`<div class="mini-list">${db.partners.filter(p=>sum(p.sales)>0).sort((a,b)=>sum(b.sales)-sum(a.sales)).slice(0,5).map((p,i)=>`<div class="mini-row"><i>${i+1}</i>${pname(p,26)}<strong>${money(sum(p.sales))} 万</strong></div>`).join('')||empty('暂无订货记录')}</div>`,arrow('rank','TOP 50'))}</div>
    </div>`;
}

function pagination(s,rows){
  const count=rows.length;
  const last=Math.ceil(count/s.size);
  s.index=Math.max(1,Math.min(last,s.index));
  s.exportRows=rows;
  const pager=`<div class="pagination"><span>共 ${num(count)} 条</span><div>${btn('page',icon('ChevronLeft',15),'','sq',`aria-label="上一页" data-n="-1" ${s.index===1?'disabled':''}`)}
  <span>${s.index} / ${last||1}</span>${btn('page',icon('ChevronRight',15),'','sq',`aria-label="下一页" data-n="1" ${s.index>=last?'disabled':''}`)}</div></div>`;
  return [rows.slice((s.index-1)*s.size,s.index*s.size),pager];
}

function visits(s){
  const {db,f}=s;
  const rows=(f.day?db.visits.filter(x=>x.day===f.day):period(db.visits,s.days,s.end)).filter(v=>{
    const p=s.map.get(v.pid),c=byId(p.contacts,v.cid);
    return (!f.action||v.action===f.action)&&(!f.author||v.author===f.author)&&(!f.pid||v.pid===f.pid)&&matches([p.name,c.name,v.body,v.author].join(' '),s.q);
  }).sort(descending);
  const [list,pager]=pagination(s,rows);
  const controls=filterLine(s,search('搜索伙伴、联系人或事项')+filter('action',actions,f.action,'全部动作')+(f.pid?btn('clear',esc(s.map.get(f.pid)?.name||'指定伙伴')+icon('X',14),'','btn small'):'')+choice('author',db.visits.map(v=>v.author),f.author,'全部录入人')+(f.day?btn('clear',esc(f.day)+icon('X',14),'','btn small'):''));
  return head('互动记录',(!f.day?interval(s,true):'')+exportBtn()+plus('visit','记互动'))+
    rowStats([kvalue('互动次数',rows.length,'次'),kvalue('覆盖伙伴',unique(rows.map(v=>v.pid)).length,'家'),kvalue('参与成员',unique(rows.map(v=>v.author)).length,'人'),kvalue('我的小红花',rows.filter(v=>v.author===s.name).length,'朵')])+
    inner(table(['互动日期','伙伴','对接人','关键动作','沟通事项','录入人',''],list.map(v=>{
      const p=s.map.get(v.pid),c=byId(p.contacts,v.cid);
      return `<tr><td>${v.day}</td><td>${pname(p)}</td><td>${esc(c.name)}<small>${esc(c.level)}</small></td><td>${actionTag(v.action)}</td><td class="wrap">${esc(v.body)}</td><td>${owner(v.author)}</td><td>${link('visitDetail','详情',`data-id="${v.id}"`)}</td></tr>`;
    }),'',empty('暂无匹配的互动',plus('visit','记互动')))+pager,controls);
}

function reminders(s){
  const {f,contacts}=s;
  const marked=contacts.filter(c=>c.star),late=contacts.filter(isDue),near=contacts.filter(c=>c.status==='即将到期');
  const planned=contacts.filter(c=>c.plan).sort((a,b)=>a.plan.localeCompare(b.plan));
  const tabs=[['late',`待拜访 ${late.length}`],['near',`即将到期 ${near.length}`],['planned',`已有计划 ${planned.length}`],['star','全部星标'],['all','全部联系人']];
  const scope={late,near,planned,star:marked,all:contacts}[s.tab]||late;
  const rows=scope.filter(c=>(!f.owner||c.p.owner===f.owner)&&(!f.level||f.level===c.level)&&matches([c.name,c.title,c.p.name].join(' '),s.q));
  const [list,pager]=pagination(s,rows);
  const filters=filterLine(s,search('搜索伙伴或联系人')+choice('owner',contacts.map(c=>c.p.owner),f.owner,'全部负责人')+filter('level',levels,f.level,'全部层级'));
  return head('拜访提醒',exportBtn()+plus('person','新增联系人'),'星标联系人超过三个自然月未对接会进入待拜访，提前 14 天提示到期。')+
    `<div class="tabs">${segments('tab',tabs,s.tab||'late')}</div>`+
    inner(table(['伙伴','联系人','层级','负责人','上次对接','应访日期','状态','计划拜访',''],list.map(c=>`<tr><td>${pname(c.p)}</td>
    <td><button type="button" class="star ${c.star?'marked':''}" data-act="star" data-pid="${c.pid}" data-cid="${c.id}" aria-label="${c.star?'取消星标':'设为星标'}${esc(c.name)}">${icon('Star',16)}</button>${link('follow',esc(c.name),`data-pid="${c.pid}" data-cid="${c.id}"`)}<small>${esc(c.title)}</small></td>
    <td>${esc(c.level)}</td><td>${esc(c.p.owner)}</td><td>${c.last||'—'}</td><td>${c.star?c.due||'—':'—'}</td><td>${c.star&&c.late>0?tag('逾期 '+c.late+' 天','red'):statusTag(c.status)}</td>
    <td>${link('follow',c.plan||'安排拜访',`data-pid="${c.pid}" data-cid="${c.id}"`)}</td><td>${visitBtn(c.p,c)}</td></tr>`),'',empty('当前没有需要跟进的联系人',btn('allContacts','全部联系人','','btn')))+pager,filters);
}

function partners(s){
  const {db,f}=s;
  const {active}=aggregate(db,s.days,s.end);
  const list=db.partners.slice().sort((a,b)=>sum(b.sales)-sum(a.sales));
  let items=list;
  if(['总代','铂金'].includes(s.tab))items=list.filter(p=>p.tier===s.tab);
  if(s.tab==='combined')items=list.filter(p=>['总代','铂金'].includes(p.tier));
  if(s.tab&&s.tab!=='all')items=items.filter(p=>sum(p.sales)>0).slice(0,50);
  const ranked=new Map(items.map((p,i)=>[p.id,i+1]));
  s.rankings=ranked;
  const rows=items.filter(p=>matches([p.name,p.region,p.owner,...p.skills,...p.contacts.map(c=>c.name)].join(' '),s.q)
    &&(!f.region||f.region===p.region)&&(!f.industry||f.industry===p.industry)&&(!f.skill||p.skills.includes(f.skill))
    &&(!f.tier||f.tier===p.tier)&&(!f.fit||f.fit===p.fit)
    &&(!f.revenue||(f.revenue==='high'?p.revenue>=50000:f.revenue==='mid'?p.revenue>=10000&&p.revenue<50000:p.revenue<10000))
    &&(!f.owner||p.owner===f.owner)&&(!f.strategic||p.strategic)&&(!f.activity||(f.activity==='active'?active.has(p.id):!active.has(p.id))));
  const [view,pager]=pagination(s,rows);
  const additional=[f.activity,f.strategic,f.fit,f.revenue,f.owner].filter(Boolean).length;
  const filters=filterLine(s,search('搜索伙伴、负责人、能力')+choice('region',list.map(p=>p.region),f.region,'全部区域')+
    choice('industry',list.map(p=>p.industry),f.industry,'全部行业')+
    (!['总代','铂金'].includes(s.tab)?filter('tier',s.tab==='combined'?['总代','铂金']:tiers,f.tier,'全部级别'):'')+filter('skill',skills,f.skill,'全部能力')+
    btn('moreFilters',(s.more?'收起筛选':'更多筛选')+(additional?' · '+additional:''),'SlidersHorizontal',additional?'btn small marked-filter':'btn small',`aria-expanded="${!!s.more}"`)+
    (s.more?`<div class="extra-filters">${filter('activity',[['active','已互动'],['inactive','未互动']],f.activity,'互动情况')+
    filter('strategic',[['1','战略伙伴']],f.strategic,'伙伴类型')+filter('fit',['高','较高','一般'],f.fit,'业务关联度')+
    filter('revenue',[['low','低于 1 亿'],['mid','1 至 5 亿'],['high','5 亿及以上']],f.revenue,'年营收')+
    choice('owner',list.map(p=>p.owner),f.owner,'全部负责人')}</div>`:''));
  return head('伙伴资源池',interval(s)+exportBtn()+plus('partner','新增伙伴'),'按底表全品类订货额降序排列，金额单位为万元。周期仅影响互动情况。')+
    `<div class="tabs">${segments('tab',[['all','全部伙伴'],['top','全品类 TOP 50'],['总代','总代 TOP 50'],['铂金','铂金 TOP 50'],['combined','总代与铂金合并 TOP 50']],s.tab||'all')}</div>`+
    inner(table(['排名','伙伴名称','级别','区域 · 行业','能力标签','负责人','订货额 ↓','产品线结构','本期互动',''],view.map(p=>{
      const total=sum(p.sales);
      return `<tr><td><i class="rank r${ranked.get(p.id)}">${ranked.get(p.id)}</i></td><td>${pname(p,34,p.strategic?'战略伙伴':'')}</td><td>${tag(p.tier,p.tier==='总代'?'blue':p.tier==='铂金'?'purple':'gray')}</td>
      <td>${esc(p.region)}<small>${esc(p.industry)}</small></td><td class="nowrap">${p.skills.map(x=>tag(x)).join(' ')||'—'}</td><td>${esc(p.owner)}</td>
      <td class="num"><b>${money(total)}</b></td><td>${btn('profile',`<span class="stackbar">${p.sales.map((v,i)=>`<i class="prod${i}" style="width:${total?v*100/total:0}%"></i>`).join('')}</span>`,'','barlink',`${pAttr(p)} aria-label="查看产品线" title="${p.sales.map((v,i)=>products[i]+' '+money(v)).join(' · ')}"`)}</td>
      <td>${active.has(p.id)?tag('已互动','teal'):tag('未互动')}</td><td>${visitBtn(p)}</td></tr>`;
    }),'',empty('暂无匹配的伙伴',plus('partner','新增伙伴')))+pager+`<div class="product-key">${products.map((x,i)=>`<span><i class="prod${i}"></i>${x}</span>`).join('')}</div>`,filters);
}

function resources(s){
  const {f,db}=s;
  const grouped=new Map();
  for(const x of db.inputs){
    if(!grouped.has(x.pid))grouped.set(x.pid,[]);
    grouped.get(x.pid).push(x);
  }
  const data=db.partners.map(p=>({p,...financial(p,grouped.get(p.id)||[],db.rules)}));
  const ready=db.rules.some(Boolean);
  if(!ready){
    if(s.sort==='remain')s.sort='invest';
    if(['wait','over'].includes(f.state))delete f.state;
  }
  const matchOptions=[...(ready?[['wait','有剩余额度'],['over','超出配额']]:[]),['ahead','已分配高于业绩'],['behind','业绩高于已分配'],['delay','履约有延误']];
  const sortOptions=[['invest','投入从高到低'],...(ready?[['remain','余额从高到低']]:[]),['orders','订货额从高到低'],['performance','业绩从高到低']];
  const rows=data.filter(({p,remain,gap})=>matches(p.name+' '+p.owner,s.q)&&(!f.tier||p.tier===f.tier)&&(!f.industry||p.industry===f.industry)
    &&(s.tab!=='national'||(p.tier==='总代'&&['综合制造','综合'].includes(p.industry)))
    &&(!f.state||({wait:remain>0,over:remain<0,ahead:gap>0,behind:gap<0,delay:p.delivery==='有延误'})[f.state]))
    .sort((a,b)=>b[s.sort]-a[s.sort]);
  const [list,pager]=pagination(s,rows);
  const filters=filterLine(s,search('搜索伙伴或负责人')+(s.tab!=='national'?filter('tier',tiers,f.tier,'全部级别'):'')+choice('industry',s.tab==='national'?['综合','综合制造']:db.partners.map(p=>p.industry),f.industry,'全部行业')+filter('state',matchOptions,f.state,'匹配情况')+select('sort',sortOptions,s.sort,'排序方式','ArrowUpDown','data-filter'));
  const total=k=>money(sum(rows.map(x=>x[k]))), units='万';
  return head('投入与配额',btn('rules','折算与遴选规则','BookOpen','btn')+exportBtn()+plus('input','登记投入'),'按底表累计口径核对，金额单位为万元。配额仅作内部复核参考。')+
    rowStats([kvalue('累计投入',total('invest'),units),kvalue('折算配额',ready?total('quota'):'待设置',ready?units:''),kvalue('已分配项目',money(sum(rows.map(x=>x.p.assigned))),units),kvalue('剩余待分配',ready?money(sum(rows.map(x=>Math.max(0,x.remain)))):'—',ready?units:'')])+
    `<div class="tabs">${segments('tab',[['all','全部伙伴'],['national','全国总代 · 综合及综合制造']],s.tab||'all')}</div>`+
    (!db.rules.some(Boolean)?note('尚未设置折算系数。请在「折算与遴选规则」中核对后再使用配额。'):'')+
    inner(table(['伙伴','投入合计','垫资','样机','MDB','引荐','折算配额','已分配','剩余额度','合作业绩','订货额','履约',''],list.map(x=>`<tr><td>${pname(x.p,31,x.p.industry)}</td><td><b>${money(x.invest)}</b></td>${x.values.map(v=>`<td>${money(v)}</td>`).join('')}<td>${money(x.quota)}</td><td>${money(x.p.assigned)}</td><td class="${x.remain<0?'negative':'positive'}"><b>${money(x.remain)}</b></td><td>${money(x.p.performance)}</td><td>${money(x.orders)}</td><td>${statusTag(x.p.delivery)}</td><td>${link('balance','核对',pAttr(x.p))}</td></tr>`),'numbers')+pager,filters);
}

function voices(s){
  const {f,db}=s,all=period(db.voices,s.days,s.end);
  const rows=all.filter(x=>(!f.category||x.category===f.category)&&(!f.owner||x.owner===f.owner)&&matches([s.map.get(x.pid).name,x.body,x.reply,x.source].join(' '),s.q)
    &&(!s.tab||s.tab==='all'||x.status===s.tab)).sort(descending);
  const [list,pager]=pagination(s,rows);
  const filters=filterLine(s,search('搜索伙伴、问题或方案')+filter('category',categories,f.category,'全部维度')+choice('owner',db.voices.map(x=>x.owner),f.owner,'全部负责人'));
  return head('伙伴声音',interval(s,true)+exportBtn()+plus('voice','记录反馈'))+
    `<div class="voice-strip">${categories.map((name,i)=>btn('category',`${icon(['Headset','Package','Megaphone','FileText','Boxes','Coins','BriefcaseBusiness'][i],17)}${name}<b>${all.filter(x=>x.category===name).length}</b>`,'',f.category===name?'on':'',`data-value="${name}"`)).join('')}</div>
    <div class="tabs">${segments('tab',[['all','全部反馈'],...statuses.map(x=>[x,x+' '+all.filter(v=>v.status===x).length])],s.tab||'all')}</div>`+
    inner(table(['日期','来源伙伴','维度','反馈问题','应对方案','负责人','状态',''],list.map(x=>`<tr><td>${x.day}</td><td>${pname(s.map.get(x.pid),32,x.source)}</td><td>${tag(x.category,'blue')}</td><td class="wrap">${esc(x.body)}</td><td class="wrap muted">${esc(x.reply||'待补充')}</td><td>${owner(x.owner)}</td><td>${statusTag(x.status)}</td><td>${link('voice',x.status===statuses[2]?'查看':'处理',`data-id="${x.id}"`)}</td></tr>`),'',empty('当前没有匹配的声音',plus('voice','记录反馈')))+pager,filters);
}

export function matrix(s){
  const {db,days,end}=s;
  const obj=aggregate(db,days,end);
  const items=db.partners.filter(p=>matches(p.name+' '+p.owner,s.q)&&(!s.f.strategic||p.strategic)&&(!s.f.missing||!obj.seen[actions.indexOf(s.f.missing)]?.has(p.id)));
  const [list,pager]=pagination(s,items);
  return inner(table(['伙伴','负责人',...actions,'覆盖数',''],list.map(p=>`<tr><td>${pname(p)}</td><td>${esc(p.owner)}</td>${obj.seen.map((set,i)=>`<td><button type="button" class="matrix-cell ${set.has(p.id)?'yes':''}" data-act="${set.has(p.id)?'evidence':'visit'}" ${pAttr(p)} data-value="${actions[i]}" title="${set.has(p.id)?'查看记录':'补录'}${actions[i]}" aria-label="${actions[i]}${set.has(p.id)?'已覆盖':'未覆盖'}">${icon(set.has(p.id)?'Check':'Plus',15)}</button></td>`).join('')}<td>${obj.seen.filter(set=>set.has(p.id)).length} / 7</td><td>${visitBtn(p)}</td></tr>`),'matrix')+pager,
    filterLine(s,search('搜索伙伴或负责人')+filter('strategic',[['1','战略伙伴']],s.f.strategic,'全部伙伴')+filter('missing',actions,s.f.missing,'筛选未完成的动作')));
}

function metrics(s){
  const {db,days,end}=s;
  const obj=aggregate(db,days,end);
  const desc=['本期互动的战略伙伴 / 战略伙伴','三层联系人齐全的伙伴 / 全部伙伴','已覆盖的伙伴与动作组合 / 全部组合','本期已闭环反馈 / 本期收到的反馈'];
  const cards=goals.map((title,i)=>{
    const v=obj.metrics[i],goal=db.goals[i],ok=goal&&v!=null&&v>=goal;
    return `<button class="panel goal" data-act="goalDetail" data-n="${i}"><div>${title}${icon('ArrowUpRight',16)}</div>
      <strong>${v==null?'—':num(v,1)+'%'}</strong> ${v!=null&&goal?tag(ok?'达标':'待提升',ok?'teal':'amber'):''}${percentBar(v,ok?'teal':'red')}
      <div><small>${obj.pairs[i].join(' / ')}</small><small>目标 ${goal?goal+'%':'未设'}</small></div><p>${desc[i]}</p></button>`;
  }).join('');
  return head('战略指标',interval(s)+btn('goals','设置目标','SlidersHorizontal','btn')+exportBtn('导出矩阵'),'按当前台账实时计算。组织关系取当前名录，其余指标按所选日期统计。')+
    `<div class="summaries">${cards}</div><div class="matrix-heading"><h2>5+2 动作覆盖矩阵</h2><span class="sub">点击对勾查看记录，点击加号补录</span></div>`+matrix(s);
}

function data(s){
  const {db,local}=s;
  const tally=rowStats([kvalue('伙伴名录',db.partners.length,'家'),kvalue('互动记录',db.visits.length,'条'),kvalue('资源投入',db.inputs.length,'笔'),kvalue('伙伴声音',db.voices.length,'条')]);
  return head('数据管理',btn('help','使用帮助','CircleHelp','btn'))+
    `<section class="panel source-banner"><span class="square ${local?'teal':'red'}">${icon(local?'HardDrive':'FlaskConical',24)}</span><div class="grow"><h2>${local?'本机台账':'演示数据'}</h2><div class="sub">${local?'保存在这台电脑的独立数据库，公网演示无法读取。':'伙伴、人员和金额均为虚构。试填仅保存在当前浏览器，请勿填写真实信息。'}</div></div>
    ${!local?btn('reset','恢复演示','RotateCcw','btn'):''}${!s.public?btn('space',local?'切换至演示':'进入本机台账','Layers','btn primary'):''}</section>`+
    tally+
    panel('数据接入',`<div class="source-list">${[
      ['partners','伙伴与订货底表','名录、标签、每层首位联系人、产品线订货额、合作业绩及已分配金额'],
      ['contacts','组织联系人','同一伙伴可有多位联系人，按姓名匹配，支持星标、最近对接及计划拜访'],
      ['orders','订货明细','按订单行号查重，按伙伴与产品线汇总，更新名单内伙伴的累计订货额'],
      ['visits','互动明细','日期、对接人、沟通事项、5+2 动作与录入人'],
      ['inputs','资源投入','垫资、样机、MDB 资源和引荐资源的核定价值'],
      ['voices','伙伴声音','问题来源、应对方案、负责人及处理状态']
    ].map(([key,title,desc])=>`<div class="source-item">${icon('FileSpreadsheet',21)}<div class="grow"><b>${title}</b><small>${desc}</small></div><div class="controls">${btn('template','模板','Download','text',`data-value="${key}"`)}${key!=='orders'?btn('download','导出','FileDown','btn small',`data-value="${key}"`):''}${local?btn('import','导入','Upload','btn small',`data-value="${key}"`):''}</div></div>`).join('')}</div>
      ${note(local?'可导入 XLSX、CSV、TSV。先预览，再确认写入。尚未连接 X Partner、飞书或公司报表系统。':'仅本机台账开放业务底表导入。演示可下载模板、导出试填数据，未连接公司业务系统。','ShieldCheck')}`,'','source-panel')+
    (local?panel('版本记录',table(['版本','保存时间','变动',''],s.history.map((r,i)=>`<tr><td>V${r.rev}</td><td>${esc(r.stamp)}</td><td>${esc(r.reason)}</td><td>${!i?tag('当前版本','teal'):link('restore','恢复此版',`data-n="${r.rev}"`)}</td></tr>`),'',empty('保存后会自动保留最近 30 个版本')),'保留最近 30 版','history-panel'):'');
}

export function renderPage(s){
  return ({home,visits,reminders,partners,resources,voices,metrics,data})[s.page](s);
}
