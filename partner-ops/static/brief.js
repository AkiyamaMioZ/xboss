import {actions,categories,aggregate,contactsOf,shift,pct,num,unique} from './domain.js';
import {esc} from './ui.js';

// 简报只展示汇总，绝不把伙伴名录、原文、联系人或整份数据嵌入下载文件。
export function report(db,days,end,local=false){
  const now=aggregate(db,days,end),prev=aggregate(db,days,shift(end,-days));
  const contacts=contactsOf(db,end);
  const pending=contacts.filter(c=>c.status==='未对接'||c.status==='已逾期');
  const soon=contacts.filter(c=>c.status==='即将到期');
  const strategic=now.pairs[0],org=now.pairs[1];
  const voices=now.voices,closed=now.pairs[3],coverage=now.pairs[2];
  const open=db.voices.filter(v=>v.day<=end&&v.status!=='已闭环');
  const owners=unique(now.visits.map(v=>v.author)).length;
  const two=n=>num(n,1);
  const delta=(value,before,unit)=>value===before?'与上期持平':'较上期'+(value>before?'增加 ':'减少 ')+two(Math.abs(value-before))+' '+unit;
  const title=days===14?'伙伴运营双周简报':'伙伴运营简报';
  const range=shift(end,1-days)+' 至 '+end;
  const mode=local?'本机台账 · 内部使用':'演示数据 · 全部虚构';
  const score=[
    ['互动次数',num(now.visits.length)+' 次',delta(now.visits.length,prev.visits.length,'次')],
    ['覆盖伙伴',num(now.active.size)+' 家',delta(now.active.size,prev.active.size,'家')],
    ['战略伙伴激活率',pct(...strategic),strategic[0]+' / '+strategic[1]+' 家'],
    ['伙伴声音闭环率',pct(...closed),closed[0]+' / '+closed[1]+' 条']
  ];
  const base=db.partners.length;
  const actionList=actions.map((name,i)=>[name,now.seen[i].size,base]);
  const voiceList=categories.map(name=>[name,voices.filter(v=>v.category===name).length,voices.length]);
  const focus=[
    ['战略伙伴',strategic[1]-strategic[0]+' 家本期未互动','本期 '+owners+' 位成员录入了互动'],
    ['组织关系',org[1]-org[0]+' 家尚缺联系人层级','高层、中层、接口人齐全 '+org[0]+' 家'],
    ['关键拜访',pending.length+' 位星标联系人待拜访','其中 '+pending.filter(c=>!c.plan).length+' 位没有计划，另有 '+soon.length+' 位将于 14 天内到期'],
    ['反馈处理',open.length+' 条历史及本期反馈未闭环','本期新增 '+voices.length+' 条，其中 '+(closed[1]-closed[0])+' 条仍需跟进']
  ];
  const caption='本期按自然日统计，上期为相邻的 '+days+' 天。组织关系、星标提醒和未闭环总量取当前台账，反馈闭环率仅统计本期新增。';
  const bars=(heading,summary,list)=>`<section><h3>${heading}<span>${summary}</span></h3>${list.map(([label,n,total])=>`<div class="br-bar"><span>${esc(label)}</span><i><b style="width:${total?100*n/total:0}%"></b></i><strong>${n}</strong></div>`).join('')}</section>`;
  const html=`<article class="br-sheet">
    <div class="br-top"><span><b>xBoss</b> / 泛政府业务部</span><strong>${mode}</strong></div>
    <div class="br-title"><h2>${title}</h2><span>${range}</span></div>
    <div class="br-kpis">${score.map(([label,val,sub])=>`<div><span>${label}</span><strong>${val}</strong><small>${sub}</small></div>`).join('')}</div>
    <div class="br-grid">${bars('5+2 动作覆盖','覆盖率 '+pct(...coverage)+' · 家',actionList)}${bars('伙伴声音分布','本期 '+voices.length+' 条',voiceList)}</div>
    <h3>重点跟进</h3>
    <div class="br-focus">${focus.map(([title,text,detail])=>`<div><span>${title}</span><b>${text}</b><small>${detail}</small></div>`).join('')}</div>
    <footer>${caption}</footer>
  </article>`;
  const text=[
    title+'（'+mode+'）',range,'',
    ...score.map(([label,val,sub])=>label+' '+val+'，'+sub),
    '','5+2 动作覆盖率 '+pct(...coverage),
    actionList.map(([label,n])=>label+' '+n+' 家').join('、'),
    '本期伙伴声音 '+voiceList.map(([label,n])=>label+' '+n+' 条').join('、'),
    '','重点跟进',...focus.map(([title,text,detail])=>title+' · '+text+'，'+detail),'',caption
  ].join('\n');
  return {html,text,title,mode,range};
}

export function reportFile(brief,styles=briefCSS){
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>${brief.title} · ${brief.range}</title>
  <style>body{--brand:#de3036;--red:#ed3b40;--ink:#181d27;--secondary:#4c5667;--muted:#687287;--edge:#e6e9ee;--line:#edf0f3;--paper:white;--soft:#f7f8fa;--soft2:#eef1f5;--numbers:Arial,sans-serif;margin:0;padding:3vw;font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif;background:#f6f7f9;color:var(--ink)}
  *{box-sizing:border-box} .br-sheet{background:#fff;margin:auto;max-width:900px;padding:clamp(18px,4vw,40px);border-radius:16px;box-shadow:0 4px 25px #2233450a}
  ${styles}
  @page{size:A4 portrait;margin:14mm}
  @media print{body{padding:0;background:white;print-color-adjust:exact;-webkit-print-color-adjust:exact}.br-sheet{padding:0;border:none;box-shadow:none;font-size:12px}}
  </style></head><body>${brief.html}</body></html>`;
}


export const briefCSS=`
.br-sheet{font-size:14px;line-height:1.5;font-variant-numeric:tabular-nums}
.br-sheet .br-top,.br-sheet .br-title,.br-sheet h3{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.br-sheet .br-top{font-size:12px;color:var(--muted);border-bottom:2px solid var(--red);padding-bottom:12px}
.br-sheet .br-top b{font:800 18px/1 var(--numbers);letter-spacing:-1px;color:var(--brand);padding-right:5px}
.br-sheet .br-top strong{color:var(--secondary);font-weight:500}
.br-sheet .br-title{margin:18px 0 16px}
.br-sheet .br-title span{color:var(--secondary);font-size:13px}
.br-sheet h2{margin:0;font-size:23px;font-weight:650}
.br-sheet h3{margin:0 0 13px;font-size:15px;font-weight:650}
.br-sheet h3 span{font-size:12px;font-weight:400;color:var(--muted)}
.br-sheet .br-kpis,.br-sheet .br-grid,.br-sheet .br-focus{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.br-sheet .br-kpis{grid-template-columns:repeat(4,minmax(0,1fr));background:var(--soft);border-radius:12px;padding:16px;gap:12px}
.br-sheet .br-kpis span,.br-sheet .br-focus span{font-size:13px;color:var(--secondary)}
.br-sheet .br-kpis strong{display:block;margin:4px 0;font-size:21px;font-weight:650}
.br-sheet .br-kpis small,.br-sheet .br-focus small{display:block;font-size:12px;color:var(--muted);line-height:1.6}
.br-sheet .br-grid{gap:36px;padding:23px 0 16px;border-bottom:1px solid var(--edge);margin-bottom:20px}
.br-sheet .br-bar{display:grid;align-items:center;grid-template-columns:53px 1fr minmax(22px,max-content);gap:10px;margin-bottom:9px;font-size:12px}
.br-sheet .br-bar i,.br-sheet .br-bar i b{display:block;height:7px;border-radius:5px;background:var(--soft2)}
.br-sheet .br-bar i b{background:var(--red)}
.br-sheet section+section .br-bar i b{background:#5787f5}
.br-sheet .br-bar strong{text-align:right;font-size:13px}
.br-sheet .br-focus{gap:10px}
.br-sheet .br-focus>div{border:1px solid var(--edge);border-radius:10px;padding:12px 14px}
.br-sheet .br-focus b{display:block;margin:3px 0 5px;font-size:14px;font-weight:600}
.br-sheet footer{margin-top:18px;font-size:11.5px;color:var(--muted);line-height:1.8}
@media screen and (max-width:660px){
  .br-sheet .br-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
  .br-sheet .br-grid,.br-sheet .br-focus{grid-template-columns:minmax(0,1fr);gap:10px}
  .br-sheet h2{font-size:20px}
}`;

