/* 经营简报仅取展示所需的统计字段。导出的文件不含代码、原表、个人设置或纪要。 */
(() => {
  "use strict";
  const list = v => Array.isArray(v) ? v : [];
  const text = v => typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
  const esc = v => text(v).replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[c]);
  const integer = v => Number.isSafeInteger(v) && v >= 0;
  const fmt = n => n.toLocaleString("zh-CN");
  const mm = p => /^\d{4}(0[1-9]|1[012])$/.test(p) ? `${p.slice(0,4)} 年 ${Number(p.slice(4))} 月` : "尚无会计期";
  const serial = i => String(i + 1).padStart(2, "0");
  const names = {ledger:"月度经营表", projects:"固定码项目表", receivables:"应收台账"};
  const arrow = '<svg class="arrow" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 11l8-8M4 3h7v7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  const logo = '<svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><path d="M2 25V13l7-4v16zm10 0V7l7-4v22z" fill="#006e6a"/><path d="M22 25V12l7-4v17z" fill="#bd762e"/></svg>';
  const head = (title, right = "") => `<div class="head"><h2>${esc(title)}</h2>${right}</div>`;
  function shortName(name, length = 18) {
    const chars = Array.from(text(name)), n = Math.floor(length / 2);
    return chars.length <= length ? text(name) : chars.slice(0,n).join("") + "…" + chars.slice(-n).join("");
  }

  // 必须回到生成简报时的月份、代表处和版本。链接只允许访问本机的固定页面。
  function links(feed) {
    const revision = text(feed.current?.revision), period = text(feed.period);
    const validId = id => /^[a-z][a-z0-9_]{0,60}$/.test(text(id));
    const port = location.port ? ":" + location.port : "";
    return (label, id, office = feed.office, also = "") => {
      if (!/^[\w-]{1,72}$/.test(revision) || !/^\d{6}$/.test(period) || (id && !validId(id))) return "";
      const url = new URL("http://127.0.0.1" + port + "/insights.html");
      url.search = new URLSearchParams({period, revision});
      if (office) url.searchParams.set("office", text(office));
      if (id) url.searchParams.set("id", id);
      else url.searchParams.set("mode", "library");
      if (validId(also)) url.searchParams.set("also", also);
      return `<a href="${esc(url.href)}" rel="noreferrer noopener">${esc(label)}${arrow}</a>`;
    };
  }

  // 以下问题包含客户、项目或单据标识。按图上顺序匿名，不把原始标识写进 HTML。
  const privateLabel = {
    ar_customers:"客户", project_customer:"客户", ar_new:"单据", ar_recovery:"单据",
    ar_drift:"单据", ar_unpaid:"单据", ar_projects:"项目", project_delay:"项目",
    project_due:"项目", project_stale:"项目", project_slip:"项目", project_accept:"项目"
  };
  function finding(q) {
    const line = text(q.headline);
    return q.id === "ar_projects" ? line.replace(/^[\s\S]* 延期且有/, "有项目延期且有") : line;
  }
  function plot(q) {
    const {title, points, type, unit} = q.chart || {};
    const all = list(points).filter(p => Number.isFinite(p?.value));
    if (!all.length) return "";
    const label = Object.hasOwn(privateLabel, q.id) && title !== "本次筛查范围" ? privateLabel[q.id] : "";
    const line = type === "line" && all.length > 1 && all.length <= 12 && !label &&
      all.every(p => /^\d{6}$/.test(text(p.label)) && Math.abs(p.value)<1e5);
    const rows = line ? all : all.slice(0, 6);
    const low = Math.min(0, ...rows.map(p => p.value)), high = Math.max(0, ...rows.map(p => p.value));
    const fraction = v => (v - low) / (high - low || 1);
    const more = rows.length < all.length ? `原图前 ${rows.length} 项` : "";
    const mark = label ? "按原图顺序匿名" : "";
    const caption = [more, mark, line ? `单位 · ${text(unit)}` : ""].filter(Boolean).join(" · ");
    let chart;
    if (line) {
      const x = i => 28 + 552 * i / (rows.length - 1);
      const y = n => 109 - 76 * fraction(n);
      const points = rows.map((p,i) => `${x(i)},${y(p.value)}`).join(" ");
      chart = `<svg class="trend" viewBox="0 0 608 138" role="img" aria-label="${esc(title)}">
        <path d="M10 ${y(0)}H600" stroke="#8eacb3" stroke-dasharray="3 3"/>
        <polyline fill="none" stroke="#00716c" stroke-width="2.4" points="${points}"/>
        ${rows.map((p,i) => {
          const value = p.value && Math.abs(p.value)<.01 ? (p.value<0 ? ">−0.01" : "<0.01") :
            p.value.toLocaleString("zh-CN",{maximumFractionDigits:2,useGrouping:false});
          const date = Number(text(p.label).slice(-2))+"月";
          return `<g text-anchor="middle"><title>${esc(p.label)} · ${esc(p.display)}</title>
            <circle cx="${x(i)}" cy="${y(p.value)}" r="3.7" fill="#00716c"/>
            <text x="${x(i)}" y="14">${esc(value)}</text>
            <text x="${x(i)}" y="132" fill="#537081">${esc(date)}</text></g>`;
        }).join("")}</svg>`;
    } else {
      const x = n => 2 + fraction(n)*296, zero = x(0);
      chart = rows.map((p,i) => {
        const end = x(p.value);
        const key = label ? label+" "+serial(i) : p.label;
        return `<div class="bar"><span title="${esc(key)}">${esc(shortName(key,10))}</span>
          <svg viewBox="0 0 300 16" preserveAspectRatio="none" aria-hidden="true">
            <path d="M2 8H298" stroke="#e8eeef" stroke-width="8"/>
            <rect x="${Math.min(end,zero)}" y="4" width="${Math.abs(end-zero)}" height="8" rx="1" fill="${p.value<0?"#aa572e":"#00726d"}"/>
            <path d="M${zero} 1V15" stroke="#526a78" stroke-width="1"/></svg>
          <b>${esc(p.display || (p.value + text(unit)))}</b></div>`;
      }).join("");
    }
    return `<figure><figcaption><strong>${esc(more ? text(title).replace(/（前\d+项）$/,"") : title)}</strong>
      <small>${esc(caption)}</small></figcaption>${chart}</figure>`;
  }

  // 只比较系统已经计算好的百分数，避免从四舍五入的“亿元”“万元”反推目标。
  function rate(s) {
    const m = /^([<>]?)([+\-−]?[\d,]+(?:\.\d+)?)%$/.exec(text(s));
    if (!m) return null;
    const v = Number(m[2].replace(/,/g,"").replace("−","-"));
    if (!Number.isFinite(v)) return null;
    return {value:v, diff:v === 100 ? (m[1]==="<" ? -1 : m[1]===">" ? 1 : 0) : Math.sign(v-100)};
  }
  function indicatorsPanel(indicators) {
    const data = indicators.map(item => ({...item, rate:rate(item.achievement)}));
    const showBars = data.some(d=>d.rate) && !data.some(d=>text(d.achievement).length>9);
    const targets = data.filter(d => d.rate && d.label !== "费用");
    const short = targets.filter(d => d.rate.diff < 0);
    const cost = data.find(d => d.label === "费用" && d.rate);
    const finding = short.length ? short.map(a=>text(a.label)).join("、")+"未达标" :
      targets.length ? targets.map(a=>text(a.label)).join("、")+"达标" : "";
    const budget = !cost ? "" : cost.rate.diff>0 ? "费用超预算" : cost.rate.diff<0 ? "费用低于预算" : "费用与预算持平";
    const subtitle = [finding,budget].filter(Boolean).join("，") ||
      (data.length ? "本月实际金额可核对，暂无可比目标" : "本月暂无完整的经营金额");
    const top = Math.max(115, ...data.map(d => d.rate?.value || 0));
    const bottom = Math.min(0, ...data.map(d => d.rate?.value || 0));
    const scale = value => (value - bottom) * 120 / (top - bottom);
    const rows = data.map(d => {
      const warn = d.rate && (d.label==="费用" ? d.rate.diff>0 : d.rate.diff<0);
      const color = warn ? "#aa4a2b" : "#00736e";
      const bar = showBars && d.rate ? `<svg viewBox="0 0 120 16" aria-hidden="true" preserveAspectRatio="none">
        <path d="M0 8H120" stroke="#e6edee" stroke-width="7"/>
        <rect x="${Math.min(scale(0),scale(d.rate.value))}" y="4.5" height="7" width="${Math.abs(scale(d.rate.value)-scale(0))}" fill="${color}"/>
        <path d="M${scale(100)} 1V15" stroke="#213c51" stroke-width="1.4"/></svg>` : "";
      return `<tr>
        <th scope="row">${esc(d.label)}</th>
        <td class="actual">${esc(d.value)}${d.actual && d.actual!==d.value?`<small>${esc(d.actual)}</small>`:""}</td>
        <td class="goal" data-label="${d.label==="费用"?"预算":"目标"}">${esc(d.target || "—")}</td>
        <td class="progress ${warn?"under":""}"><span data-label="${d.label==="费用"?"执行率":"达成率"}">
          ${bar}<b>${d.rate ? esc(d.achievement) : "—"}</b></span></td>
        <td>${rate(d.change) ? esc(d.change) : "—"}</td>
      </tr>`;
    }).join("");
    const table = rows ? `<table class="${showBars?"with-bars":"numbers"}" aria-label="本月指标与目标">
      <thead><tr><th scope="col">指标</th><th scope="col">实际金额</th><th scope="col">目标 / 预算</th>
      <th scope="col">达成 / 执行率</th><th scope="col">环比</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="fine">${showBars?"竖线为 100%。":""}${cost?"费用按预算执行率列示。":""}空缺或无法比较的项目用“—”表示。</p>` :
      '<p class="empty">请检查所选月份、代表处及经营表。订货、收入、回款、费用需要当月发生额，未填金额不按零计算。</p>';
    return `<section class="overview"><p class="verdict">${esc(subtitle)}</p>${table}</section>`;
  }

  function decisions(questions, link) {
    const priority = questions.map((q,i) => `<article class="priority">
      <div class="index"><span>${serial(i)}</span>${esc(q.topic)}</div>
      <div><p class="ask">${esc(q.title)}</p><h3>${esc(q.available ? finding(q) : "暂缺依据")}</h3>
        <p class="action">${esc(q.available ? q.action : q.reason)}</p></div>
      ${link("核对", q.id)}
    </article>`).join("");
    return `<section class="decisions">${head(questions.some(q=>q.available) ? "建议优先核查" : "待补资料", link("查看问题库"))}
      ${priority || '<p class="empty">当前没有可推荐的问题。可在问题库核对现有资料和缺数原因。</p>'}</section>`;
  }

  function pairs(items, pick, link) {
    if (!items.length) return "";
    return `<section class="connections">${head("同月联看", "<small>同月出现的情况需分别核实</small>")}
      ${items.map(a => {
        const model = pick?.key===a.key && pick.office===a.office && text(pick.check);
        return `<article class="pair">
          <div class="pair-name"><b title="${esc(a.office)}">${esc(shortName(a.office))}</b>${link("联看两项", a.first, a.office, a.next)}</div>
          <h3>${esc(a.question)}</h3>
          <div class="facts">${a.facts.slice(0,2).map(f=>`<p>${esc(finding(f))}</p>`).join("")}</div>
          <p class="action">${model?"<strong>本机模型建议</strong>　":""}${esc(publicNote(model || a.check))}</p>
        </article>`;
      }).join("")}</section>`;
  }

  function coverage(feed) {
    const groups = [...new Set(list(feed.questions).map(q=>q.topic))];
    const counts = groups.map(key => {
      const members = feed.questions.filter(q=>q.topic===key);
      const gap = members.find(q=>!q.available);
      const n = members.filter(q=>q.available).length;
      return `<div><h3>${esc(key)}</h3><b>${n} / ${members.length}</b><p>${esc(gap ? gap.reason : "本期问题均可计算")}</p></div>`;
    }).join("");
    const months = feed.current?.periods_by_table || {};
    const sources = Object.entries(names).map(([k, name]) =>
      `<li>${name}　${list(months[k]).includes(feed.period)?"当月有记录":"当月无记录"}</li>`).join("");
    return `<section class="coverage">${head("资料覆盖", "<small>可计算题数 / 专题题数</small>")}
      ${counts ? `<div class="subjects">${counts}</div>` : ""}
      <ul>${sources}</ul>
      <p class="fine">按所选月份和代表处统计题数。每个专题列出首个缺数原因。工作表记录按整个版本的月份统计。</p>
    </section>`;
  }

  function drill(q, link) {
    const title = head(q.topic+" · 重点核查", link("回到本机核对", q.id));
    if (!q.available)
      return `<section class="detail">${title}<h3>${esc(q.title)}</h3>
        <p class="empty">缺少计算依据。${esc(q.reason)}</p></section>`;
    const metrics = list(q.metrics).slice(0,4).map(m =>
      `<div><dt>${esc(m.label)}</dt><dd>${esc(m.value)}</dd>${m.hint?`<small>${esc(m.hint)}</small>`:""}</div>`).join("");
    const sources = Object.entries(names).filter(([key]) => integer(q.sources?.[key]) && q.sources[key])
      .map(([key,label])=>label+" "+fmt(q.sources[key])+" 行").join(" · ");
    const count = integer(q.evidence_count) ? "共 "+fmt(q.evidence_count)+" 行依据" : "";
    const observation = ["ar_customers","project_delay","project_stale"].includes(q.id) ? q.action : q.summary;
    return `<section class="detail">${title}
      <p class="ask">${esc(q.title)}</p><h3>${esc(finding(q))}</h3>
      <p class="summary">${esc(observation)}</p>
      ${metrics ? `<dl class="${list(q.metrics).some(m=>text(m.value).length>16)?"long":""}">${metrics}</dl>` : ""}
      ${plot(q)}
      <div class="basis">
        ${q.formula ? `<p><b>统计口径</b>　${esc(q.formula)}</p>` : ""}
        <p>${esc([sources,count].filter(Boolean).join("　"))}</p>
      </div>
    </section>`;
  }

  // 模型在详情可援引已核对的编号，会议版沿用图表的匿名处理。
  const publicNote = s => text(s).replace(/\bAI-\d+(?:-\d+)*/gi, "该项目").replace(/\bAR-\d+(?:-\d+)*/gi, "该单据");
  function ideas(paths) {
    if (!paths.length) return "";
    return `<section class="hypotheses">${head("本机模型的待验证假设","<small>需要凭证核对，尚未确认原因</small>")}
      <div class="checks">${paths.map(p=>`<div><h3>${esc(publicNote(p.hypothesis))}</h3><p>${esc(publicNote(p.verify))}</p></div>`).join("")}</div>
    </section>`;
  }

  function report({feed, briefing, question, detailAI}) {
    const meta = feed.current || {};
    const demo = Boolean(meta.demo || meta.source==="demo" || /^(demo|example)-/.test(text(meta.revision)));
    const period = mm(text(feed.period)), office = text(feed.office) || "全部代表处";
    const date = /^\d{4}-\d{2}-\d{2}$/.test(feed.today) ? feed.today : "";
    const link = links(feed);
    const longNames = list(meta.offices).filter(o=>text(o).length>18).sort((a,b)=>b.length-a.length);
    function compactNames(value) {
      let s = text(value);
      for (const n of longNames) if (s.includes(n)) s=s.replaceAll(n,()=>shortName(n));
      return s;
    }
    function printable(q) {
      return {...q, headline:compactNames(finding(q)), summary:compactNames(q.summary)};
    }
    const byId = new Map(list(feed.questions).map(q=>[q.id,q]));
    const ranked = [...new Set(list(feed.ordered))].map(id=>byId.get(id)).filter(q=>q?.available);
    const current = byId.has(question?.id) ? printable(question) : null;
    const selected = current?.available ? [current, ...ranked.filter(q=>q.id!==current.id)] : ranked;
    const chosen = selected.slice(0,4);
    if (chosen.length<3) {
      for (const q of byId.values()) {
        if (!q.available && !chosen.some(item=>item.topic===q.topic)) chosen.push(q);
        if (chosen.length===4) break;
      }
    }
    const discovery = briefing?.state==="ready" && briefing.discovery?.adaptive ? briefing.discovery : null;
    const pick = briefing?.state==="ready" ? briefing.pair : null;
    const matches = pair => pick?.key===pair.key && pick.office===pair.office;
    const connections = [discovery,...list(feed.connections)].filter(a=>list(a?.facts).length>=2 && (!feed.office || feed.office===a.office))
      .sort((a,b)=>Number(!!b.adaptive)-Number(!!a.adaptive)||Number(matches(b))-Number(matches(a)));
    const paths = current?.available && detailAI?.state==="ready" ?
      list(detailAI.paths).filter(p=>text(p?.hypothesis) && text(p.verify)).slice(0,2) : [];
    const total = integer(feed.available) && integer(feed.size) ?
      `本期可分析 ${feed.available} / ${feed.size} 题` : "";
    const pages = [];
    const first = indicatorsPanel(list(feed.indicators).slice(0,4)) + decisions(chosen.map(printable),link);
    pages.push(first);
    const compact = current?.available;
    const detail = current ? drill(current,link) : "";
    const pairCount = paths.length || (current && !compact) || longNames.length ? 1 : 2;
    const shown = connections.slice(0,pairCount).map(a=>({...a, facts:a.facts.map(printable)}));
    const pairBlock = pairs(shown,pick,link);
    if (!compact) {
      pages.push(detail + pairBlock + coverage(feed));
    } else {
      const longPaths = paths.some(p => text(p.hypothesis).length + text(p.verify).length > (longNames.length ? 80 : 110));
      if (longPaths) {
        pages.push(detail + pairBlock);
        pages.push(ideas(paths) + coverage(feed));
      } else {
        pages.push(detail + ideas(paths) + pairBlock);
      }
    }

    const sheet = (body,i) => `<section class="page">
      <header>
        <div class="brand">${logo}xBoss</div>
        ${demo ? '<b class="demo">演示数据 · 全部虚构</b>' : '<b class="local">本地经营表</b>'}
        <span>${date ? "生成于 "+esc(date) : "经营复盘"}</span>
      </header>
      <div class="mast ${i?"small":""}"><h1>${i?"核查依据":"经营简报"}</h1>
        <div><b>${esc(period)}</b><span title="${esc(office)}">${esc(shortName(office,22))}</span></div></div>
      ${body}
      <footer><span>${esc(total)}</span><span>链接需在本机启动 xBoss 后打开</span><b>${serial(i)} / ${serial(pages.length-1)}</b></footer>
    </section>`;
    return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="format-detection" content="telephone=no,address=no,email=no">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${demo?"演示 · ":""}${esc(period)} ${esc(office)} 经营简报</title>
<style>${css}</style></head><body><main>${pages.map(sheet).join("")}</main></body></html>`;
  }

  const css = `
:root{--ink:#132e43;--mid:#385769;--muted:#536f7c;--line:#ccd9dc;--sea:#006e69;--rust:#a04528;--gold:#a46218}
*{box-sizing:border-box}
body,h1,h2,h3,p,dl,dd,figure,ul{margin:0}
body{color:var(--ink);background:#e4eaed;font:14px/1.58 "Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;
  font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{display:grid;justify-items:center;padding:32px 0;gap:28px}
.page{width:min(210mm,100%);min-height:296mm;background:white;padding:12mm 14mm 10mm;display:flex;flex-direction:column;
  box-shadow:0 14px 42px #183a5020;border-radius:2px}
header,footer,.brand,.mast,.mast>div,.head,figcaption,.pair-name{display:flex;align-items:center;gap:12px}
header{padding-bottom:14px;border-bottom:2px solid var(--ink);font-size:12px;color:var(--muted)}
.brand{font:700 22px/1 Arial,sans-serif;letter-spacing:-.7px;gap:6px;color:var(--ink)}
.logo{width:24px;height:24px}
.demo,.local{font-size:12px;line-height:1.7;padding:1px 8px;border-radius:3px}
.demo{color:#8c4111;background:#fff1d6;border:1px solid #dfad6c}
.local{color:var(--sea);border:1px solid #99c4c3}
header>span,.head>:nth-child(2),figcaption small,.pair-name a{margin-left:auto}
.mast{justify-content:space-between;padding:17px 0 11px;line-height:1.3}
h1,.verdict,.detail>h3{font:700 32px/1.4 "Noto Serif CJK SC","Songti SC","SimSun",serif}
.mast>div{justify-content:flex-end;flex-wrap:wrap;row-gap:4px;text-align:right;font-size:15px}
.mast>div span{padding-left:13px;border-left:1px solid #aabdc5;color:var(--mid);max-width:27em}
.mast.small{border-bottom:1px solid var(--line);margin-bottom:14px;padding:13px 0 12px}
.mast.small h1{font-size:22px;white-space:nowrap}
.mast.small>div{font-size:13px}
.verdict{color:var(--sea);font-size:22px;margin:0 0 15px}
h2{font-size:18px;line-height:1.45;font-weight:700}
h3{font-size:17px;line-height:1.5}
.head{padding:0 0 10px;border-bottom:1px solid var(--line)}
a{display:inline-flex;align-items:center;gap:3px;text-decoration:none;font-size:12px;font-weight:550;color:var(--sea);white-space:nowrap;line-height:1.8}
a:hover,a:focus-visible{text-decoration:underline}
.arrow{width:13px;height:13px}
small,.fine,.ask,.basis{font-size:12px;color:var(--muted)}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;text-align:right}
th,td{padding:8px 10px;line-height:1.5;border-bottom:1px solid #dde6e7}
thead th{background:#edf3f4;color:var(--mid);font-size:12px;font-weight:550}
th:first-child{text-align:left;width:12%}
thead th:nth-child(2){width:23%}
thead th:nth-child(3){width:19%}
thead th:nth-child(4){width:29%}
tbody th:first-child{font-weight:600}
td.actual{font-size:15px;font-weight:650}
.actual small{display:block;font-size:11.5px;font-weight:400}
.progress span{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) 67px;gap:8px;color:var(--sea)}
.progress b{grid-column:2;font-weight:650}
.numbers .progress span{display:flex;justify-content:flex-end;flex-wrap:wrap;font-size:12px}
.progress.under span{color:var(--rust)}
.progress svg{width:100%;height:16px}
.fine{margin-top:8px}
.decisions,.connections,.coverage,.hypotheses{margin-top:21px}
.priority{display:grid;grid-template-columns:92px minmax(0,1fr) auto;gap:9px;align-items:start;padding:14px 0;border-bottom:1px solid #dbe5e8}
.index{display:grid;justify-items:start;gap:4px;font-size:12px;color:var(--sea);font-weight:550}
.index span{font:500 23px/1.2 Georgia,serif;color:#688894}
.priority h3{margin:2px 0 3px}
.action,.summary,.pair p{color:var(--mid);font-size:13px}
.action strong{color:var(--gold)}
.detail .head{padding-bottom:7px;margin-bottom:8px;border-color:transparent}
.detail h2{font-size:14px;color:var(--sea)}
.detail>h3{font-size:23px;margin:2px 0 6px}
.detail .ask{font-size:13px}
dl{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);padding:12px 0;margin:13px 0 0;
  border-block:1px solid var(--line)}
dl div{padding:0 12px;line-height:1.5}
dl div:first-child{padding-left:0}
dl div+div{border-left:1px solid var(--line)}
dt{font-size:12px;color:var(--mid)}
dd{margin-top:3px;font-size:16px;font-weight:650}
dl.long{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-flow:row;row-gap:9px}
dl.long div:nth-child(odd){padding-left:0;border-left:none}
dl.long dd{font-size:14px}
figure{padding:15px 0 10px;break-inside:avoid}
figcaption{margin-bottom:8px}
figcaption strong{font-weight:600;font-size:14px}
.bar{display:grid;grid-template-columns:134px minmax(0,1fr) 145px;gap:12px;align-items:center;min-height:23px;font-size:12px}
.bar svg{width:100%;height:16px}
.bar span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.bar b{text-align:right;font-weight:500}
.trend{display:block;width:100%;max-height:148px;margin:auto}
.trend text{font:11.5px Arial,"Noto Sans CJK SC","Microsoft YaHei",sans-serif}
.basis{background:#eff5f6;padding:10px 14px;line-height:1.65}
.basis p+p{margin-top:5px}
.basis b{color:var(--ink)}
.hypotheses .head{border:0;padding:0 0 9px}
.checks,.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
.checks div{padding:3px 0 3px 12px;border-left:2px solid #c38438}
.checks div:only-child{grid-column:1/-1}
.checks h3{font-size:14px;color:#77420a;margin-bottom:4px}
.checks p{font-size:13px;color:var(--mid)}
.pair{margin-top:15px;border-left:2px solid var(--sea);padding-left:13px}
.pair-name{color:var(--sea);font-size:12px}
.pair h3{margin-top:3px;font-size:16px}
.facts{margin:7px 0 8px;gap:8px}
.facts p{background:#edf7f5;padding:8px 12px;color:#0b4c4b;font-weight:600}
.subjects{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 25px;margin:16px 0}
.subjects>div{display:grid;grid-template-columns:1fr auto;align-items:start;gap:4px 8px}
.subjects b{color:var(--sea);font-size:14px}
.subjects h3{font-size:15px}
.subjects p{grid-column:1/-1;font-size:13px;color:var(--mid)}
.coverage ul{display:flex;flex-wrap:wrap;gap:6px 20px;border-top:1px solid var(--line);padding:12px 0 0;list-style:none;font-size:13px}
.empty{padding:18px;margin:13px 0;background:#f2f6f6;color:var(--mid)}
footer{gap:14px;color:var(--muted);font-size:11.5px;margin-top:auto;padding-top:20px}
footer:before{content:"";height:1px;flex:1;background:var(--line);order:1}
footer span:nth-child(2){order:2}
footer b{order:3;color:var(--ink);font-weight:650}
@media screen and (max-width:760px){
  body{font-size:14px}
  main{padding:0;display:block}
  .page{min-height:auto;padding:23px 5vw;border-radius:0;box-shadow:none}
  .page+.page{margin-top:8px}
  header{gap:7px;flex-wrap:wrap;font-size:11px}
  .brand{font-size:19px}
  .logo{width:20px}
  .demo,.local{font-size:11px;padding:0 5px}
  .mast{align-items:flex-start;flex-direction:column;gap:6px}
  .mast h1{font-size:25px}
  .mast>div{justify-content:flex-start;font-size:13px;text-align:left}
  .mast>div span{max-width:100%}
  .verdict{font-size:19px}
  .priority{grid-template-columns:minmax(0,1fr) auto;gap:7px 10px}
  .index{display:flex;gap:10px;align-items:center}
  .index span{font-size:18px}
  .priority>div:nth-child(2){grid-column:1/-1;grid-row:2}
  .priority a{grid-column:2;grid-row:1}
  .ask,.fine,.basis,small{font-size:12px}
  .head{flex-wrap:wrap;gap:5px 10px}
  .head h2{font-size:16px}
  .detail>h3{font-size:20px}
  .checks,.subjects{grid-template-columns:1fr;gap:12px}
  .bar{grid-template-columns:minmax(55px,25%) minmax(0,1fr) minmax(82px,33%);gap:5px;min-height:30px}
  .facts{grid-template-columns:1fr;gap:4px}
  dl{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-flow:row;row-gap:14px}
  dl div:nth-child(odd){padding-left:0;border-left:none}
  figure{overflow-x:auto}
  .trend{min-width:570px}
  footer{gap:6px;flex-wrap:wrap;justify-content:space-between}
  footer:before{display:none}
  footer span:nth-child(2){order:4;width:100%}
}
@media screen and (max-width:610px) {
  table,tbody{display:block}
  thead{display:none}
  tbody{border-top:1px solid var(--line)}
  tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));padding:10px 0;gap:6px 7px;border-bottom:1px solid var(--line)}
  td,th{padding:0;border:0;font-size:13px}
  th:first-child{width:auto;font-size:15px}
  tr td:nth-child(3){text-align:left}
  .goal:before{content:attr(data-label) " ";color:var(--muted)}
  tr td:nth-child(5):before{content:"环比 ";color:var(--muted)}
  tr .progress{grid-column:1/-1;grid-row:3}
  .progress span{grid-template-columns:auto minmax(0,1fr) 67px}
  .progress b{grid-column:3}
  .numbers .progress span{justify-content:space-between}
  .progress span:before{content:attr(data-label);font-size:12px;font-weight:400;color:var(--muted)}
  .actual small{display:none}
}
@page{size:A4;margin:0}
@media print{
  html,body{background:white;width:210mm;margin:0;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  main{display:block;padding:0}
  .page{min-height:296mm;width:210mm;box-shadow:none;border-radius:0;break-after:page}
  .page:last-child{break-after:auto}
  article,header,footer,tr,dl,.checks,.basis{break-inside:avoid}
  .page:has(dl.long) :is(.connections,.hypotheses){margin-top:13px}
  .page:has(dl.long) dl{margin-top:10px;padding-block:8px;row-gap:6px}
}`;

  XF.ops.report = report;
})();
