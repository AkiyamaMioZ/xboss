import {icon} from './icons.js';
import {actions, num, today, shift, diff} from './domain.js';
export {icon};
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export const attr=esc;
export const btn=(act,text,ico='',kind='btn',more='')=>`<button type="button" class="${kind}" data-act="${act}" ${more}>${ico?icon(ico,17):''}${text}</button>`;
export const tool=(act,title,ico,more='')=>`<button type="button" class="tool" data-act="${act}" title="${esc(title)}" aria-label="${esc(title)}" ${more}>${icon(ico,19)}</button>`;
export const arrow=(act,label='查看全部',more='')=>btn(act,esc(label)+icon('ChevronRight',14),'','more',more);
export const tag=(label,tone='gray')=>`<span class="tag ${tone}">${esc(label)}</span>`;
export const actionTag=a=>tag(a,['blue','red','teal','purple','blue','amber','cyan'][actions.indexOf(a)]||'gray');
export const options=(arr,val='')=>arr.map(opt=>{const [k,v]=Array.isArray(opt)?opt:[opt,opt];return `<option value="${attr(k)}" ${String(k)===String(val)?'selected':''}>${esc(v)}</option>`}).join('');
export const select=(name,arr,val,title,ico='',extra='')=>`<label class="pick">${ico?icon(ico,16):''}<select name="${name}" aria-label="${attr(title)}" ${extra}>${options(arr,val)}</select>${icon('ChevronDown',14)}</label>`;
export const field=(title,inner,wide=false,tip='')=>`<label class="field ${wide?'wide':''}"><span>${title}</span>${inner}${tip?`<small>${esc(tip)}</small>`:''}</label>`;
export const input=(name,value='',placeholder='',extra='')=>`<input name="${attr(name)}" value="${attr(value)}" placeholder="${attr(placeholder)}" ${extra}>`;
export const note=(text,ico='Info')=>`<div class="note">${icon(ico,16)}<div>${text}</div></div>`;
export const money=n=>n===null?'—':num(n,6);
export const when=(day,short=true)=>{
  if(!day)return '暂无记录';
  let days=diff(today(),day);
  if(days===0)return '今天';
  if(days===1)return '昨天';
  if(days===2)return '前天';
  return short&&day.slice(0,4)===today().slice(0,4)?day.slice(5).replace('-','/'):day;
};
export const empty=(text,extra='',symbol='FolderOpen')=>`<div class="empty">${icon(symbol,32)}<p>${esc(text)}</p>${extra}</div>`;
export const head=(title,actions='',sub='')=>`<div class="heading"><div><h1>${title}</h1>${sub?`<div class="sub">${sub}</div>`:''}</div><div class="controls">${actions}</div></div>`;
export const panel=(title,content,actions='',cls='')=>`<section class="panel ${cls}"><div class="panel-head"><h2>${title}</h2><div class="controls">${actions}</div></div>${content}</section>`;
export const segments=(key,arr,val)=>`<div class="segment">${arr.map(opt=>{const [id,label]=Array.isArray(opt)?opt:[opt,opt];return btn('segment',esc(label),'',String(val)===String(id)?'on':'',`data-key="${key}" data-value="${attr(id)}" aria-pressed="${String(val)===String(id)}"`)}).join('')}</div>`;
export const table=(headers,rows,cls='',alternative='')=>`<div class="table-wrap" tabindex="0"><table class="${cls}"><thead><tr>${headers.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>${!rows.length?alternative||empty('没有符合条件的记录'):''}</div>`;
export const avatar=(name,i=0)=>`<span aria-hidden="true" class="avatar a${(name?.charCodeAt(0)||i)%6}">${esc(name?.[0]||'我')}</span>`;
export const owner=name=>`<span class="who">${avatar(name)}${esc(name||'待指定')}</span>`;
export const percentBar=(p,tone='red')=>`<div class="track ${tone}"><i style="width:${Math.max(0,Math.min(100,p||0))}%"></i></div>`;
export const pAttr=p=>`data-pid="${attr(p.id)}"`;

const shapes=[
  '<path d="M7 24a6 6 0 0 1-2-11 9.5 9.5 0 0 1 18-3.5A7.5 7.5 0 0 1 24 24h-5l6-9h-5l-6 9z"/><path fill="white" opacity=".95" d="M8 21l7-11h5l-7 11z"/>',
  '<path d="M16 1q1.8 12.2 15 15-13.2 1.9-15 15Q13 18 1 16 14 12.8 16 1Z"/><path d="m24 2 1.5 4L30 8l-4.5 1.3L24 14l-1.7-4.7L18 8l4.4-2z" opacity=".68"/>',
  '<path d="m2 24 10-17h7L9 24zm10 0L22 7l9 17h-7l-2.6-5-3 5z"/>',
  '<path d="M3 10 16 3l13 7-13 7zM3 16l4-2 9 5 9-5 4 2-13 7zM3 22l4-2 9 5 9-5 4 2-13 7z"/>',
  '<path d="m2 9 13-7 13 7v6l-13-7L2 15zm0 9 6-3v6l6 3V12l6 3v12l-5 3-13-7zm20-2 6 3v4l-6 3z"/>',
  '<path d="M4 24V10l6-4v14l12-7v-3l6-4v12L10 28z"/><path d="M12 5 18 2v12l-6 3zM16 27l12-7v5l-12 6z" opacity=".6"/>',
  '<path d="M3 5h11v11H3zm15 0h11v11H18zM3 20h11v8H3zm15 0h11v8H18z" transform="rotate(15 16 16)"/>',
  '<path fill-rule="evenodd" d="m16 2 13 7v14l-13 7-13-7V9zm0 6-7 4v8l7 4 7-4v-8z"/><circle cx="16" cy="16" r="4"/>',
  '<path d="M1 17q8-19 25-9Q13 8 12 17T1 17ZM31 15Q23 34 6 24q13 0 14-9t11 0Z"/><circle cx="16" cy="16" r="3"/>',
  '<path d="M2 20Q2 4 17 4L8 21l4 1L22 4q15 12 0 24H11l13-12-2-2L8 26z"/>'
];
const palettes=[['#36c6ff','#1d57ec'],['#ad82ff','#613ee8'],['#05cdad','#048977'],['#ffa83b','#fa5217'],['#5581ff','#1640c3'],['#ff738c','#dc274e'],['#21cbd3','#1379b0'],['#3a92fe','#4841eb'],['#f59636','#ea3423'],['#78cd4a','#039f6b']];
let counter=0;
export function mark(p,size=33){
  let index=/^p\d+$/.test(p.id)?Number(p.id.slice(1)):[...p.name].reduce((s,c)=>s+c.charCodeAt(0),0);
  index%=shapes.length;
  const [a,b]=palettes[[0,1,2,3,2,5,6,3,8,9][index]],id='mk'+counter++;
  return `<span class="brand-mark" style="--size:${size}px"><svg aria-hidden="true" viewBox="0 0 32 32" fill="url(#${id})"><defs><linearGradient id="${id}" x2="80%" y2="100%"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>${shapes[index]}</svg></span>`;
}
export const pname=(p,size=31,sub='')=>`<button class="partner-link" type="button" data-act="profile" ${pAttr(p)}>${mark(p,size)}<span><b>${esc(p.name)}</b>${sub?`<small>${esc(sub)}</small>`:''}</span></button>`;

export function flower(size=22){
  const id='fl'+counter++;
  return `<svg class="flower" width="${size}" height="${size}" aria-hidden="true" viewBox="-32 -32 64 64"><defs><radialGradient id="${id}" cx=".38" cy=".22" r=".85"><stop stop-color="#ffa19c"/><stop offset=".45" stop-color="#ff5355"/><stop offset="1" stop-color="#e01930"/></radialGradient><linearGradient id="${id}y" x2=".2" y2="1"><stop stop-color="#fff4ad"/><stop offset="1" stop-color="#ffae25"/></linearGradient></defs><g transform="rotate(-12)" fill="url(#${id})">${[0,72,144,216,288].map(d=>`<ellipse cy="-15" rx="13" ry="15" transform="rotate(${d})"/>`).join('')}<circle r="9" cy="1" fill="#c51623" opacity=".38"/><circle r="8" fill="url(#${id}y)"/></g></svg>`;
}

// Monotone interpolation keeps each daily extremum inside its data range.
function curves(data,w,h,max,min=0){
  const step=w/Math.max(data.length-1,1);
  const ys=data.map(v=>h-h*(v-min)/(max-min||1));
  const slopes=ys.slice(1).map((y,i)=>y-ys[i]);
  const tangent=ys.map((y,i)=>{
    if(!i)return slopes[0];
    if(i===ys.length-1)return slopes.at(-1);
    const a=slopes[i-1],b=slopes[i];return a*b>0?2*a*b/(a+b):0;
  });
  const f=n=>Math.round(n*10)/10;
  return ys.reduce((p,y,i)=>i?p+` C${f((i-2/3)*step)} ${f(ys[i-1]+tangent[i-1]/3)},${f((i-1/3)*step)} ${f(y-tangent[i]/3)},${f(step*i)} ${f(y)}`:`M0 ${f(y)}`,'');
}
export function spark(values,tone){
  const id='sp'+counter++;
  const path=curves(values,106,34,Math.max(...values),Math.min(...values));
  return `<svg class="spark ${tone}" viewBox="-2 -2 110 44" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".23"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path d="${path}V42H0Z" fill="url(#${id})"/><path d="${path}" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" fill="none" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
export function trendChart(data,prev,end,label){
  const n=data.length,maximum=Math.max(4,...data,...prev);
  const step=[1,2,3,4,5,6,8,10,15,20,25,50,100,250,500,1000,2500].find(v=>v>=maximum/4)||Math.ceil(maximum/4);
  const max=step*4;
  const date=i=>shift(end,i-n+1), positions=Array.from({length:Math.min(n,7)},(_,i)=>Math.round(i*(n-1)/6));
  const path=curves(data,700,180,max);
  return `<div class="legend"><span><i></i>本期</span><span class="past"><i></i>上期</span><span class="unit">单位 · ${label}</span></div>
    <div class="chart"><div class="plot" role="group" aria-label="每日数据，使用方向键切换日期">
    ${[0,1,2,3,4].map(i=>`<span class="gridline" style="top:${i*25}%"><b>${(4-i)*step}</b></span>`).join('')}
    <svg class="curves" aria-hidden="true" viewBox="0 0 700 180" preserveAspectRatio="none">
    <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--red)" stop-opacity=".22"/><stop offset="1" stop-color="var(--red)" stop-opacity=".012"/></linearGradient></defs>
    <path d="${path}V180H0Z" fill="url(#area)"/>
    <path d="${curves(prev,700,180,max)}" stroke="var(--comparison)" stroke-width="2.1" fill="none" stroke-dasharray="5 6" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
    <path d="${path}" stroke="var(--red)" stroke-width="2.8" fill="none" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    </svg>
    ${positions.map(i=>`<span class="xlabel" style="left:${100*i/(n-1)}%">${date(i).slice(5).replace('-','/')}</span>`).join('')}
    ${data.map((v,i)=>`<button type="button" class="point ${n<=14?'dots':''}" style="left:${100*i/(n-1)}%;width:${100/(n-1)}%;--y:${100-100*v/max}%" data-act="day" data-value="${date(i)}" aria-label="${date(i)} ${v} ${label}，上期 ${prev[i]} ${label}" tabindex="${i===n-1?0:-1}"><span class="tooltip ${i>n*.62?'flip':''}"><b>${date(i).slice(5).replace('-','/')}</b><span>本期 <strong>${v} ${label}</strong></span><span>上期 <strong>${prev[i]} ${label}</strong></span></span></button>`).join('')}
    </div></div>`;
}
