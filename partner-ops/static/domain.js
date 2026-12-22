// 与 xBoss 的 pt-common.js 保持同一套动作和顺序。
export const actions=['业务对标','高层拜访','组织对接','赋能培训','联合拜访','政策解读','圈子活动'];
export const levels=['高层','中层','接口人'];
export const types=['垫资','样机','MDB 资源','引荐资源'];
export const products=['通用计算','AI 计算','存储','软件与服务'];
export const categories=['服务','交付','营销','政策','产品','价格','投标'];
export const statuses=['待响应','处理中','已闭环'];
export const tiers=['总代','铂金','金牌','方案伙伴','其他'];
export const skills=['软硬集成','AI FDE','解决方案','本地交付','行业咨询'];
export const fulfill=['待核验','按约履行','有延误'];
export const goals=['战略伙伴激活率','组织关系完整率','5+2 动作覆盖率','伙伴声音闭环率'];
export const blank=()=>({partners:[],visits:[],voices:[],inputs:[],goals:[0,0,0,0],rules:[0,0,0,0]});
export const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
export const shift=(day,days)=>new Date(Date.parse(day)+days*86400000).toISOString().slice(0,10);
export const diff=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
export const isDay=x=>/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&shift(x,0)===x;
export const uid=()=>crypto.randomUUID();
export const num=(n,d=2)=>Number(n).toLocaleString('zh-CN',{maximumFractionDigits:d});
export const round=n=>Math.round(n*1e6)/1e6;
export const sum=a=>round(a.reduce((total,v)=>total+Number(v),0));
export const unique=arr=>[...new Set(arr)];
export const rate=(a,b)=>b?Math.round(a/b*1000)/10:null;
export const pct=(a,b)=>b?num(rate(a,b),1)+'%':'—';
export const descending=(a,b)=>b.day.localeCompare(a.day);
export const byName=(items,s)=>items.filter(x=>x.name===s).length===1?items.find(x=>x.name===s):null;
export const byId=(items,id)=>items.find(x=>x.id===id);
export const byPid=(items,pid)=>items.filter(x=>x.pid===pid);
export const period=(arr,n,end)=>{
  const from=n===36500?'1900-01-01':shift(end,1-n);
  return arr.filter(x=>x.day<=end&&x.day>=from);
};

export function anniversary(day){
  const [y,m,d]=day.split('-').map(Number);
  const last=new Date(Date.UTC(y,m+3,0)).getUTCDate();
  return new Date(Date.UTC(y,m+2,Math.min(d,last))).toISOString().slice(0,10);
}

export function contactsOf(data,asOf=today()){
  const lastSeen=new Map();
  for(const v of data.visits){
    const key=v.pid+':'+v.cid;
    if(v.day<=asOf && v.day>(lastSeen.get(key)||''))lastSeen.set(key,v.day);
  }
  return data.partners.flatMap(p=>p.contacts.map(c=>{
    const hit=lastSeen.get(p.id+':'+c.id)||'';
    const last=c.last && c.last<=asOf && c.last>hit?c.last:hit;
    const due=last?anniversary(last):'';
    const late=due?diff(asOf,due):null;
    const status=!c.star?'常规':!due?'未对接':late>0?'已逾期':late>=-14?'即将到期':'正常';
    const plan=c.plan && c.plan>last?c.plan:'';
    return {...c,pid:p.id,p,last,due,late,status,plan};
  })).sort((a,b)=>Number(b.star)-Number(a.star)||(b.late??1e6)-(a.late??1e6));
}

export function aggregate(data,n,end){
  const visits=period(data.visits,n,end),voices=period(data.voices,n,end);
  const active=new Set(visits.map(v=>v.pid));
  const seen=actions.map(name=>new Set(visits.filter(v=>v.action===name).map(v=>v.pid)));
  const strategic=data.partners.filter(p=>p.strategic);
  const touched=strategic.filter(p=>active.has(p.id)).length;
  const complete=data.partners.filter(p=>levels.every(l=>p.contacts.some(c=>c.level===l))).length;
  const done=seen.reduce((s,set)=>s+set.size,0);
  const closed=voices.filter(r=>r.status==='已闭环').length;
  const pairs=[[touched,strategic.length],[complete,data.partners.length],[done,data.partners.length*7],[closed,voices.length]];
  return {visits,active,voices,seen,pairs,metrics:pairs.map(pair=>rate(...pair))};
}

export function series(visits,n,end,distinct=false){
  const buckets=new Map();
  for(const v of visits){
    if(!buckets.has(v.day))buckets.set(v.day,new Set());
    buckets.get(v.day).add(distinct?v.pid:v.id);
  }
  return Array.from({length:n},(_,i)=>buckets.get(shift(end,i-n+1))?.size||0);
}

export function financial(p,inputs,rules){
  const values=types.map(type=>sum(inputs.filter(x=>x.type===type).map(x=>x.value)));
  const quota=rules.some(Boolean)?sum(values.map((v,i)=>v*rules[i])):null;
  return {values,quota,remain:quota===null?null:round(quota-p.assigned),
    performance:p.performance,gap:round(p.assigned-p.performance),invest:sum(values),orders:sum(p.sales)};
}

export function estimate(text, level=''){
  const keywords=[
    [4,/联合拜访|联访|陪访|协同拜访|共同拜访|一起拜访|走访客户/],
    [3,/赋能|培训|实训|技术交流|讲解方案|认证|工作坊/],
    [5,/政策|返利|折扣|返点|新规|授权规则/],
    [6,/活动|沙龙|峰会|论坛|圆桌|交流会|圈子/],
    [0,/对标|业绩|复盘|盘点|经营|订货|目标|对账/],
    [1,/高层|董事长|总经理|CEO|总裁|一把手|战略会谈/i],
    [2,/组织|对接|接口|团队|联系人|分工|走访/]
  ];
  return actions[keywords.find(([,pattern])=>pattern.test(text))?.[0]??(level==='高层'?1:2)];
}

function spokenDate(text,end){
  // 只在月、日和号之前解释中文数词。避免把“投入 2.5 万元”作为二月五日。
  const digits='零一二三四五六七八九';
  const convert=s=>{
    const parts=s.replaceAll('〇','零').replaceAll('两','二').split('十');
    const read=v=>[...v].map(c=>digits.indexOf(c)).join('');
    return parts.length===2?String(10*Number(read(parts[0])||1)+Number(read(parts[1]))):read(s.replaceAll('〇','零').replaceAll('两','二'));
  };
  const value=text.normalize('NFKC')
    .replace(/[〇零一二三四五六七八九]{4}(?=年)/g,convert)
    .replace(/[零一二三四五六七八九十两]{1,3}(?=月|日|号)/g,convert);
  const exact=value.match(/(?<!\d)(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})(?!\d)/);
  const short=value.match(/(?<![\d.])(\d{1,2})[月/-](\d{1,2})(?![\d.])|(?<![\d.])(\d{1,2})\.(\d{1,2})(?=日|号)/);
  if(exact||short){
    const month=exact?.[2]||short[1]||short[3],day=exact?.[3]||short[2]||short[4];
    let parsed=[exact?.[1]||end.slice(0,4),month.padStart(2,'0'),day.padStart(2,'0')].join('-');
    if(!exact&&parsed>end)parsed=String(Number(end.slice(0,4))-1)+parsed.slice(4);
    return isDay(parsed)&&parsed<=end?{day:parsed}:{day:'',dateError:true};
  }
  const relative=value.match(/大前天|前天|前日|昨天|昨日|今天|今日/);
  if(relative)return {day:shift(end,({'大前天':-3,'前天':-2,'前日':-2,'昨天':-1,'昨日':-1,'今天':0,'今日':0})[relative[0]])};
  const week=value.match(/(上上|上|本|这|下|)(?:周|星期|礼拜)([一二三四五六日天])/);
  if(week){
    if(week[1]==='下')return {day:'',dateError:true};
    const weekday=(new Date(end).getUTCDay()+6)%7;
    const target='一二三四五六日'.indexOf(week[2].replace('天','日'));
    const offset=week[1]==='上上'?-14:week[1]==='上'||(!week[1]&&target>weekday)?-7:0;
    const day=shift(end,target-weekday+offset);
    return day<=end?{day}:{day:'',dateError:true};
  }
  return /明天|后天|下周|下星期/.test(value)?{day:'',dateError:true}:{day:''};
}

export function extract(text,partners,end=today(),current=null){
  const matched=partners.filter(p=>text.includes(p.name)).sort((a,b)=>b.name.length-a.name.length);
  const candidates=matched.filter((p,i)=>!matched.slice(0,i).some(m=>m.name.includes(p.name)));
  const mentioned=candidates.length?[]:partners.flatMap(p=>p.contacts.filter(c=>text.includes(c.name)).map(c=>({p,c})));
  const several=candidates.length>1;
  const p=several?null:candidates[0]||(mentioned.length===1?mentioned[0].p:current);
  const people=p?.contacts.filter(c=>text.includes(c.name))||[];
  let c=people.length===1?people[0]:undefined;
  let ambiguous=people.length>1||(!p&&mentioned.length>1);
  if(!c&&p&&!ambiguous){
    // 只有伙伴已确定、姓氏加职务能唯一匹配时，才填充简称。
    const candidates=p.contacts.filter(x=>x.name.length>=2&&[
      x.title, x.level==='高层'?'总':'', x.title.includes('总监')?'总监':'',
      x.title.endsWith('经理')?'经理':''
    ].some(t=>t&&text.includes(x.name[0]+t)));
    if(candidates.length===1)c=candidates[0];
    else if(candidates.length>1)ambiguous=true;
  }
  return {p,c,...spokenDate(text,end),several,ambiguous,action:estimate(text,c?.level)};
}
