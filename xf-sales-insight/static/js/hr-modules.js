/* HR 人才结构：模块注册表。与经营看板 modules.js 同一份契约，大屏卡片与二级专题页共用：
 *   load(ctx) → data      chart(T, data, ctx) → ECharts option      click(p, data, ctx) 下钻
 *   table(data, ctx) → {head, rows, types}      stats(data, ctx) → [{label, value, sub}]
 * 下钻统一去「人才盘点」页（带上筛选），在那里看到具体的人。
 */
(function () {
  "use strict";
  const { fmt, esc, baseOption, catAxis, valAxis, colorMap } = XF;
  const UNK = "未填";
  const fs = ctx => (ctx.compact ? 10 : 12);
  const tip = (T, extra) => Object.assign(baseOption(T).tooltip, extra);
  const shadow = { type: "shadow", shadowStyle: { color: "rgba(127,127,127,.08)" } };
  const sum = (rows, k = "cnt") => rows.reduce((s, r) => s + (r[k] || 0), 0);
  const pct = (a, b) => fmt.pct(b ? a / b : null);
  const people = v => fmt.int(v) + " 人";

  /** 某维度在当前数据里出现的取值，按 meta 里的业务顺序排列 */
  function cats(ctx, dim, rows, dropUnknown) {
    const values = new Set(rows.map(r => r[dim]));
    return ctx.O[dim].filter(v => values.has(v) && !(dropUnknown && v === UNK));
  }
  function countMap(rows, x, y) {
    const lines = new Map();
    for (const row of rows) {
      if (!lines.has(row[x])) lines.set(row[x], new Map());
      const line = lines.get(row[x]);
      line.set(row[y], (line.get(row[y]) || 0) + row.cnt);
    }
    return (a, b) => lines.get(a)?.get(b) || 0;
  }
  function narrowAxes(labels, ctx, direction) {
    const visible = ctx.compact ? 10 : 18;
    if (labels.length <= visible) return [];
    return [{ type: "inside", [direction + "AxisIndex"]: 0, startValue:0, endValue:visible-1, zoomOnMouseWheel:"ctrl", moveOnMouseMove:true }];
  }
  const unknownCnt = (rows, dim) => sum(rows.filter(r => r[dim] === UNK));
  const cmap = (ctx, dim, T) => Object.assign(colorMap(ctx.O[dim], T), { [UNK]: T.other });

  /** 堆叠柱：x 维度为类目，s 维度为系列（颜色跟随实体）。horizontal=true 时横向。 */
  function stack(T, rows, ctx, { x, s, horizontal = false, dropUnknown = true, xLabel = v => v, extra = {} }) {
    let xs = cats(ctx, x, rows, dropUnknown);
    if (horizontal) xs = xs.slice().reverse();
    const seriesNames = cats(ctx, s, rows, false), cm = cmap(ctx, s, T), b = baseOption(T);
    const merged = seriesNames.length > 12;
    const ss = merged ? ["在岗人数"] : seriesNames;
    const val = countMap(merged ? rows.map(r => ({...r, [s]:ss[0]})) : rows, x, s);
    const tot = xv => ss.reduce((a, sv) => a + val(xv, sv), 0);
    const cat = catAxis(T, { data: xs, axisLabel: { color: T.text2, fontSize: fs(ctx), formatter: xLabel, interval: 0, hideOverlap: true, width: horizontal ? 102 : 84, overflow:"truncate" } });
    const vax = valAxis(T, { minInterval: 1, splitNumber: 3, axisLabel: { color: T.text3, fontSize: fs(ctx), formatter: v => fmt.int(v) } });
    const showLegend = ss.length > 1;
    return Object.assign(b, {
      grid: { left: 4, right: horizontal ? 30 : 8, top: showLegend ? (ctx.compact ? 32 : 44) : 18, bottom: 0, containLabel: true },
      legend: Object.assign(b.legend, { type:"scroll", show: showLegend, top: 0, left: 0, right:0, pageTextStyle:{color:T.text2,fontSize:10}, pageIconSize:10, itemWidth: 8, itemHeight: 8, itemGap: ctx.compact ? 8 : 14, textStyle: { color: T.text2, fontSize: fs(ctx) } }),
      tooltip: tip(T, { trigger: "axis", axisPointer: shadow,
        formatter: ps => `<b>${esc(ps[0].axisValueLabel)}</b>　合计 ${people(tot(ps[0].axisValue))}<br>` +
          ps.filter(p => p.value).map(p => `${p.marker}${esc(p.seriesName)}：${fmt.int(p.value)}（${pct(p.value, tot(ps[0].axisValue))}）`).join("<br>") }),
      dataZoom: narrowAxes(xs, ctx, horizontal ? "y" : "x"),
      xAxis: horizontal ? vax : cat,
      yAxis: horizontal ? cat : vax,
      series: ss.map((sv, i) => Object.assign({
        name: sv, type: "bar", stack: "s", data: xs.map(xv => val(xv, sv)),
        barMaxWidth: ctx.compact ? 16 : 30, itemStyle: { color: merged ? T.palette[0] : cm[sv], borderColor: T.surface, borderWidth: 1 },
        emphasis: { focus: "series" },
        label: i === ss.length - 1 ? { show: true, position: horizontal ? "right" : "top", color: T.text2, fontSize: fs(ctx), formatter: p => fmt.int(tot(p.name)) } : undefined,
      }, i === 0 ? extra : {})),
    });
  }
  const stackClick = (x, s) => (p, d, ctx) => ctx.drill(cats(ctx, s, d, false).length > 12 ? { [x]:[p.name] } : { [x]: [p.name], [s]: [p.seriesName] });
  /** 二维交叉表：行 = x 维度，列 = s 维度 */
  function crossTable(rows, ctx, x, s, xHead) {
    const xs = cats(ctx, x, rows, false), ss = cats(ctx, s, rows, false);
    const v = countMap(rows, x, s), t = sum(rows);
    if (ss.length > 24 || xs.length * ss.length > 30000) {
      return {head:[xHead, HR.label(ctx.meta,s), "人数", "占比"], types:["text","text","int","pct"],
        rows:rows.map(r => [r[x],r[s],r.cnt,HR.ratio(r.cnt,t)])};
    }
    return { head: [xHead, ...ss, "合计", "占比"], types: ["text", ...ss.map(() => "int"), "int", "pct"],
      rows: xs.map(a => { const tot = ss.reduce((acc, b) => acc + v(a, b), 0); return [a, ...ss.map(b => v(a, b)), tot, t ? tot / t : 0]; }) };
  }
  /** 按 x 汇总的人数分布 stats：最多的一档 + 未填 */
  function distStats(rows, ctx, x, unit) {
    const by = Object.create(null); rows.forEach(r => { by[r[x]] = (by[r[x]] || 0) + r.cnt; });
    const t = sum(rows), known = Object.entries(by).filter(([k]) => k !== UNK).sort((a, b) => b[1] - a[1]);
    const out = known.slice(0, 3).map(([k, v]) => ({ label: `${k}${unit || ""}`, value: people(v), sub: `占 ${pct(v, t)}` }));
    if (by[UNK]) out.push({ label: "未填", value: people(by[UNK]), sub: "未计入图表" });
    return out;
  }

  /** 二维热力：x 为列，y 为行 */
  function heat(T, rows, ctx, { x, y, dropUnknown = true }) {
    const xs = cats(ctx, x, rows, dropUnknown), ys = cats(ctx, y, rows, dropUnknown);
    const xIndex = new Map(xs.map((v,i) => [v,i])), yIndex = new Map(ys.map((v,i) => [v,i]));
    const cells = rows.filter(r => xIndex.has(r[x]) && yIndex.has(r[y])).map(r => [xIndex.get(r[x]), yIndex.get(r[y]), r.cnt]);
    const max = Math.max(1, ...cells.map(d => d[2]));
    // 热力色阶随主题反转，深色格子使用浅色文字。
    const data = cells.map(v => ({ value: v, label: { color: v[2] / max > 0.55 ? (T.dark ? "#1a0a0a" : "#fff") : T.text } }));
    return Object.assign(baseOption(T), {
      grid: { left: 4, right: 8, top: ctx.compact ? 18 : 28, bottom: ctx.compact ? 0 : 52, containLabel: true },
      tooltip: tip(T, { formatter: p => `${esc(ys[p.value[1]])} · ${esc(xs[p.value[0]])}<br><b>${people(p.value[2])}</b>` }),
      dataZoom: [...narrowAxes(xs, ctx, "x"), ...narrowAxes(ys, ctx, "y")],
      xAxis: catAxis(T, { data: xs, position: "top", axisLine: { show: false }, axisLabel: { color: T.text2, fontSize: fs(ctx), interval: 0 } }),
      yAxis: catAxis(T, { data: ys, inverse: true, axisLine: { show: false }, axisLabel: { color: T.text2, fontSize: fs(ctx), interval: 0 } }),
      visualMap: { show: !ctx.compact, min: 0, max, calculable: false, orient: "horizontal", left: "center", bottom: 4, itemWidth: 12, itemHeight: 200,
        inRange: { color: T.seq }, textStyle: { color: T.text3, fontSize: 11 }, text: ["多", "少"] },
      series: [{ type: "heatmap", data, itemStyle: { borderColor: T.surface, borderWidth: ctx.compact ? 1 : 2, borderRadius: 2 },
        label: { show: true, fontSize: fs(ctx), formatter: p => (p.value[2] ? p.value[2] : "") },
        emphasis: { itemStyle: { borderColor: T.text, borderWidth: 1 } } }],
    });
  }
  const heatClick = (x, y) => (p, rows, ctx) => {
    const xs = cats(ctx, x, rows, true), ys = cats(ctx, y, rows, true);
    ctx.drill({ [x]: [xs[p.value[0]]], [y]: [ys[p.value[1]]] });
  };

  /** 环形图 */
  function donut(T, rows, ctx, dim) {
    const counts = new Map(rows.map(r => [r[dim],r.cnt]));
    const list = cats(ctx, dim, rows, true).map(k => ({ name: k, value: counts.get(k) }));
    const total = sum(list, "value"), cm = cmap(ctx, dim, T), b = baseOption(T);
    return Object.assign(b, {
      legend: Object.assign(b.legend, { type:"scroll", orient: "vertical", right: 0, top: "middle", itemWidth: 8, itemHeight: 8, itemGap: ctx.compact ? 6 : 12,
        textStyle: { color: T.text2, fontSize: fs(ctx) }, formatter: n => `${n.length > 8 ? n.slice(0,8) + "…" : n}  ${pct(counts.get(n) || 0, total)}` }),
      tooltip: tip(T, { formatter: p => `${esc(p.name)}<br><b>${people(p.value)}</b>（${pct(p.value, total)}）` }),
      series: [{ type: "pie", radius: ctx.compact ? ["40%", "57%"] : ["43%", "59%"], center: ["30%", "50%"], padAngle: 1.5, itemStyle: { borderRadius: 2 }, label: { show: true, position: "center", formatter: () => `${total} 人`, color:T.text, fontSize:ctx.compact?12:18, fontWeight:600 },
        data: list.map(d => Object.assign(d, { itemStyle: { color: cm[d.name] } })) }],
    });
  }
  const shareTable = (dim, head) => (rows, ctx) => {
    const t = sum(rows), all = new Map(rows.map(r=>[r[dim],r]));
    return { head: [head, "人数", "占比", "平均年龄", "平均司龄", "平均职级"], types: ["text", "int", "pct", "text", "text", "text"],
      rows: cats(ctx, dim, rows, false).map(k => { const r = all.get(k); return [k, r.cnt, t ? r.cnt / t : 0, HR.num1(r.avg_age), HR.num1(r.avg_tenure), HR.num1(r.avg_grade)]; }) };
  };

  const M = {};

  // ---------------- 核心指标（KPI 卡片的二级页）：部门画像 ----------------
  const PROFILE = [["avg_age", "平均年龄（岁）", v => HR.num1(v)], ["avg_tenure", "平均司龄（年）", v => HR.num1(v)],
    ["avg_grade", "平均职级", v => HR.num1(v)], ["master_share", "硕士及以上占比", v => fmt.pct(v, 0)]];
  M.kpi_overview = {
    title: "部门画像", eng: "Team Profile", hint: "仅统计正式员工中已填写的年龄、司龄、职级和学历", homeless: true,
    async load(ctx) {
      const [k, d] = await Promise.all([ctx.api("kpi", ctx.F()), ctx.agg("dept")]);
      d.rows.forEach(r => { r.master_share = HR.ratio(r.master_plus, r.n_edu); });
      const byDept = new Map(d.rows.map(r => [r.dept,r]));
      return { k, rows: cats(ctx, "dept", d.rows).map(x => byDept.get(x)) };
    },
    chart(T, d, ctx) {
      const depts = d.rows.map(r => r.dept), cm = cmap(ctx, "dept", T), b = baseOption(T);
      const narrow = matchMedia("(max-width: 700px)").matches;
      const pos = narrow ? [["0%", "3.5%"], ["0%", "28.5%"], ["0%", "53.5%"], ["0%", "78.5%"]]
        : [["2%", "14%"], ["52%", "14%"], ["2%", "64%"], ["52%", "64%"]];
      const titleTop = narrow ? ["0%", "25%", "50%", "75%"] : ["0%", "0%", "50%", "50%"];
      const shortName = s => s.replace(/(业务部|系统部|合作部)$/, "") || s;
      const caption = !narrow && new Set(depts.map(shortName)).size === depts.length ? shortName : s => s;
      const categories = PROFILE.map((_, i) => catAxis(T, {
        gridIndex: i, inverse: narrow, data: depts,
        axisLabel: {color: T.text2, fontSize: 11, interval: 0, hideOverlap: true, width: narrow ? 84 : 56, formatter: caption, overflow: "truncate"}
      }));
      const numbers = PROFILE.map(([k], i) => valAxis(T, {
        gridIndex: i, splitNumber: 3,
        axisLabel: {show: !narrow, hideOverlap: true, color: T.text3, fontSize: 11, formatter: v => k === "master_share" ? fmt.pct(v, 0) : v}
      }));
      return Object.assign(b, {
        tooltip: tip(T, { trigger: "item", formatter: p => `${esc(p.name)}<br>${PROFILE[p.seriesIndex][1]}：<b>${PROFILE[p.seriesIndex][2](p.value)}</b>` }),
        title: PROFILE.map(([, t], i) => ({ text: t, left: pos[i][0], top: titleTop[i], textStyle: { fontSize: 12, color: T.text2, fontWeight: 600 } })),
        grid: pos.map(([l, t]) => narrow
          ? {left:l, top:t, right:40, height:"20%", containLabel:true}
          : {left:l, top:t, width:"44%", height:"33%", containLabel:true}),
        xAxis: narrow ? numbers : categories,
        yAxis: narrow ? categories : numbers,
        series: PROFILE.map(([k, , f], i) => ({ type: "bar", xAxisIndex: i, yAxisIndex: i, barMaxWidth: 28,
          data: d.rows.map(r => ({ value: r[k], itemStyle: { color: cm[r.dept], borderRadius: [2, 2, 0, 0] } })),
          labelLayout: {hideOverlap:true},
          label: { show: true, position: narrow ? "right" : "top", color: T.text2, fontSize: 11, formatter: p => p.value == null ? "" : f(p.value) } })),
      });
    },
    click: (p, d, ctx) => ctx.drill({ dept: [p.name] }),
    table(d) {
      return { head: ["部门", "总人数", "正式", "合作", "平均年龄", "35岁以下占比", "平均司龄", "平均职级", "高职级占比", "硕士及以上占比"],
        types: ["text", "int", "int", "int", "text", "pct", "text", "text", "pct", "pct"],
        rows: d.rows.map(r => [r.dept, r.cnt, r.formal, r.partners, HR.num1(r.avg_age), HR.ratio(r.under35, r.n_age),
          HR.num1(r.avg_tenure), HR.num1(r.avg_grade), HR.ratio(r.senior, r.n_grade), r.master_share]) };
    },
    stats(d, ctx) {
      const k = d.k;
      return [{ label: "总人数", value: people(k.cnt), sub: `正式 ${k.formal} · 合作 ${k.partners}` },
        { label: "平均年龄", value: `${HR.num1(k.avg_age)} 岁`, sub: `35 岁以下占 ${pct(k.under35, k.n_age)}` },
        { label: "平均司龄", value: `${HR.num1(k.avg_tenure)} 年` },
        { label: "硕士及以上", value: pct(k.master_plus, k.n_edu), sub: `${k.master_plus} 人` },
        { label: `高职级（≥${ctx.meta.senior_grade}级）`, value: pct(k.senior, k.n_grade), sub: `平均职级 ${HR.num1(k.avg_grade)}` }];
    },
  };

  // 选定一个部门后，在同一份分组人数上生成岗位图、明细、名单链接和导出。
  function department(rows, ctx) {
    const filter = ctx.F();
    const dept = filter.dept?.[0] || ctx.O.dept[0];
    const positions = new Set(rows.map(r => r.position));
    const teams = new Set(rows.map(r => r.min_dept));
    const byTeam = positions.size === 1 && teams.size > 1;
    const key = byTeam ? "min_dept" : "position", unit = byTeam ? "团队" : "岗位";
    const role = positions.size === 1 ? rows[0].position : "";
    const groups = new Map();
    for (const row of rows) {
      const name = row[key];
      if (!groups.has(name)) groups.set(name, {name, 正式:0, 合作:0, total:0});
      const group = groups.get(name);
      group[row.emp_type] += row.cnt;
      group.total += row.cnt;
    }
    const ordered = Array.from(groups.values()).sort((a,b) => b.total-a.total || a.name.localeCompare(b.name, "zh-CN"));
    const total = sum(rows), counts = {正式:sum(rows,"formal"), 合作:sum(rows,"partners")};
    const kinds = ["正式","合作"].filter(t => !filter.emp_type?.length || filter.emp_type.includes(t));
    const single = ordered.length === 1;
    const roster = (name,kind) => {
      const query = Object.assign({}, filter, {dept:[dept]});
      if (name) query[key] = [name];
      if (kind) query.emp_type = [kind];
      return "hr-roster.html?" + XF.toQuery(query);
    };
    const head = [unit, ...kinds], types = ["text", ...kinds.map(() => "int")];
    if (kinds.length > 1) { head.push("合计"); types.push("int"); }
    if (!single) { head.push("占比"); types.push("pct"); }
    const table = {
      head, types, csvPrefix:byTeam ? [["部门",dept],["岗位",role]] : [["部门",dept]],
      rows: ordered.map(g => [g.name, ...kinds.map(k=>g[k]), ...(kinds.length>1?[g.total]:[]), ...(single?[]:[g.total/total])]),
      link: (row,j) => types[j] === "pct" || (j && !row[j]) ? null : roster(row[0],kinds[j-1]),
    };
    const countLabel = kinds.length === 1 ? (kinds[0] === "正式" ? "正式员工" : "合作人员") : "在岗人数";
    const stats = [{label:countLabel,value:people(total),sub: single ? role : `${ordered.length} 个${unit}`}];
    if (kinds.length > 1) {
      for (const type of kinds) stats.push({label:type === "正式" ? "正式员工" : "合作人员",value:people(counts[type]),
        sub: total ? "占 " + pct(counts[type],total) : "暂无记录"});
    } else if (ordered.length > 1) {
      const top = ordered[0], ties = ordered.filter(g=>g.total===top.total).length;
      stats.push({label:`人数最多的${unit}`,value:top.name,
        sub:ties>1 ? `${ties} 个${unit}并列，各 ${top.total} 人` : `${top.total} 人，占 ${pct(top.total,total)}`});
    }
    const title = single ? `${role} · 人员构成` : byTeam ? `${role} · 各团队人数` : "各岗位在岗人数";
    return {department:true,rows,ordered,kinds,counts,table,total,stats,title,single,unit,role,dept,roster};
  }

  function departmentChart(T,d,ctx) {
    const {ordered,kinds,counts,total} = d;
    const colors = {正式:T.palette[0], 合作:T.palette[1]};
    const labels = kinds.filter(k=>counts[k]);
    const b = baseOption(T);
    if (!ordered.length) return Object.assign(b, {series:[]});
    if (d.single) {
      return Object.assign(b, {
        legend: Object.assign(b.legend, {bottom:4,left:"center",selectedMode:false,
          formatter:name=>`${name}　${people(counts[name])}`}),
        title: {text:people(total),subtext:"在岗人数",left:"center",top:"33%",
          textStyle:{fontSize:24,color:T.text,fontWeight:650},subtextStyle:{fontSize:12,color:T.text2}},
        tooltip: tip(T, {confine:true,formatter:p=>`${esc(p.name)} · ${people(p.value)}（${pct(p.value,total)}）`}),
        series:[{type:"pie",radius:["47%","68%"],center:["50%","43%"],label:{show:false},
          data:labels.map(type=>({name:type,value:counts[type],itemStyle:{color:colors[type],borderColor:T.surface,borderWidth:2}}))}],
      });
    }
    const groups = ordered.map(g=>g.name);
    return Object.assign(b, {
      grid:{left:3,right:48,top:34,bottom:1,containLabel:true},
      legend:Object.assign(b.legend,{top:0,left:0,selectedMode:false,itemWidth:10,itemHeight:10,itemGap:18}),
      tooltip:tip(T,{trigger:"axis",confine:true,axisPointer:shadow,formatter:ps=>{
        const group = ordered[ps[0].dataIndex];
        return `<b>${esc(group.name)}</b>　${people(group.total)}<br>` +
          ps.map(p=>`${p.marker}${esc(p.seriesName)}　${people(p.value)}`).join("<br>");
      }}),
      yAxis:catAxis(T,{inverse:true,data:groups,axisLabel:{interval:0,hideOverlap:true,width:102,
        color:T.text2,fontSize:12,overflow:"truncate"}}),
      xAxis:valAxis(T,{minInterval:1,splitNumber:4,axisLabel:{color:T.text3,fontSize:11,formatter:v=>fmt.int(v)}}),
      dataZoom:narrowAxes(groups,ctx,"y"),
      series:labels.map((name,i)=>({type:"bar",name,stack:"headcount",barMaxWidth:20,
        data:ordered.map(g=>g[name]),
        itemStyle:{color:colors[name],borderColor:T.surface,borderWidth:1},
        label:i===labels.length-1 ? {show:true,position:"right",color:T.text,fontSize:12,fontWeight:600,
          formatter:p=>people(ordered[p.dataIndex].total)} : undefined})),
    });
  }

  // ---------------- 部门人数 ----------------
  M.dept_headcount = {
    title: "部门人数", eng: "Headcount", hint: "正式 / 合作",
    async load(ctx) {
      const one = !ctx.compact && (ctx.F().dept?.length || ctx.O.dept.length) === 1;
      const result = await ctx.agg(one ? "position,min_dept,emp_type" : "dept,emp_type");
      return one ? department(result.rows,ctx) : result.rows;
    },
    chart: (T, rows, ctx) => rows.department ? departmentChart(T,rows,ctx) :
      stack(T, rows, ctx, { x: "dept", s: "emp_type", xLabel: v => (ctx.compact ? v.replace(/(?:系统部|业务部|合作部)$/, "") || v : v) }),
    click(p,rows,ctx) {
      if (!rows.department) return stackClick("dept", "emp_type")(p,rows,ctx);
      location.href = rows.single ? rows.roster(rows.role,p.name) : rows.roster(p.name,p.seriesName);
    },
    table: (rows, ctx) => rows.department ? rows.table : crossTable(rows, ctx, "dept", "emp_type", "部门"),
    stats(rows) {
      if (rows.department) return rows.stats;
      const t = sum(rows), p = sum(rows.filter(r => r.emp_type === "合作"));
      const by = Object.create(null); rows.forEach(r => { by[r.dept] = (by[r.dept] || 0) + r.cnt; });
      const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0] || ["-", 0];
      return [{ label: "总人数", value: people(t), sub: `${Object.keys(by).length} 个部门` },
        { label: `最大部门：${top[0]}`, value: people(top[1]), sub: `占 ${pct(top[1], t)}` },
        { label: "合作人员", value: people(p), sub: `占 ${pct(p, t)}` }];
    },
  };

  // ---------------- 年龄 / 司龄 / 职级分布（按部门堆叠） ----------------
  M.age_dist = {
    title: "年龄分布", eng: "Age", hint: "按部门堆叠",
    load: async ctx => (await ctx.agg("age_band,dept")).rows,
    chart: (T, rows, ctx) => stack(T, rows, ctx, { x: "age_band", s: "dept", xLabel: v => (ctx.compact ? v.replace("岁", "") : v) }),
    click: stackClick("age_band", "dept"),
    table: (rows, ctx) => crossTable(rows, ctx, "age_band", "dept", "年龄段"),
    stats: (rows, ctx) => distStats(rows, ctx, "age_band"),
  };
  M.tenure_dist = {
    title: "司龄分布", eng: "Tenure", hint: "按部门堆叠",
    load: async ctx => (await ctx.agg("tenure_band,dept")).rows,
    chart: (T, rows, ctx) => stack(T, rows, ctx, { x: "tenure_band", s: "dept" }),
    click: stackClick("tenure_band", "dept"),
    table: (rows, ctx) => crossTable(rows, ctx, "tenure_band", "dept", "司龄段"),
    stats: (rows, ctx) => distStats(rows, ctx, "tenure_band"),
  };
  M.grade_dist = {
    title: "职级分布", eng: "Grades", hint: "阴影为高职级区间",
    load: async ctx => (await ctx.agg("grade,dept")).rows,
    chart(T, rows, ctx) {
      const sg = ctx.meta.senior_grade, xs = cats(ctx, "grade", rows, true);
      const hi = xs.filter(g => +g >= sg);
      const extra = hi.length ? { markArea: { silent: true, itemStyle: { color: T.dark ? "rgba(255,255,255,.04)" : "rgba(0,0,0,.035)" },
        label: { show: !ctx.compact, color: T.text3, fontSize: 11, position: "insideTop" },
        data: [[{ name: `高职级（≥${sg}级）`, xAxis: hi[0] }, { xAxis: hi[hi.length - 1] }]] } } : {};
      return stack(T, rows, ctx, { x: "grade", s: "dept", extra });
    },
    click: stackClick("grade", "dept"),
    table: (rows, ctx) => crossTable(rows, ctx, "grade", "dept", "个人职级"),
    stats(rows, ctx) {
      const known = rows.filter(r => r.grade !== UNK), t = sum(known), sg = ctx.meta.senior_grade;
      const hi = sum(known.filter(r => +r.grade >= sg));
      const avg = t ? known.reduce((a, r) => a + +r.grade * r.cnt, 0) / t : null;
      return [{ label: "平均职级", value: HR.num1(avg), sub: `${t} 名正式员工` },
        { label: `高职级（≥${sg}级）`, value: people(hi), sub: `占 ${pct(hi, t)}` }];
    },
  };

  // ---------------- 学历结构 ----------------
  M.edu_share = {
    title: "学历结构", eng: "Education", hint: "",
    load: async ctx => (await ctx.agg("edu")).rows,
    chart: (T, rows, ctx) => donut(T, rows, ctx, "edu"),
    click: (p, rows, ctx) => ctx.drill({ edu: [p.name] }),
    table: shareTable("edu", "学历"),
    stats: (rows, ctx) => distStats(rows, ctx, "edu"),
  };

  // ---------------- 岗位人数（按部门堆叠，横向） ----------------
  M.position_rank = {
    title: "岗位分布", eng: "Positions", hint: "按部门堆叠",
    load: async ctx => (await ctx.agg("position,dept")).rows,
    chart: (T, rows, ctx) => stack(T, rows, ctx, { x: "position", s: "dept", horizontal: true }),
    click: stackClick("position", "dept"),
    table: (rows, ctx) => crossTable(rows, ctx, "position", "dept", "岗位"),
    stats: (rows, ctx) => distStats(rows, ctx, "position"),
  };

  // ---------------- 部门 × 职级 / 岗位 × 职级 ----------------
  M.dept_grade_heatmap = {
    title: "部门 × 职级", eng: "Dept × Grade", hint: "格内为人数",
    load: async ctx => (await ctx.agg("grade,dept")).rows,
    chart: (T, rows, ctx) => heat(T, rows, ctx, { x: "grade", y: "dept" }),
    click: heatClick("grade", "dept"),
    table: (rows, ctx) => crossTable(rows, ctx, "dept", "grade", "部门"),
    stats(rows, ctx) {
      const top = rows.filter(r => r.grade !== UNK).sort((a, b) => b.cnt - a.cnt)[0];
      return top ? [{ label: "人数最多的组合", value: `${top.dept} · ${top.grade}级`, sub: people(top.cnt) }] : [];
    },
  };
  M.position_grade_heatmap = {
    title: "岗位 × 职级", eng: "Position × Grade", hint: "识别高职级集中的岗位",
    load: async ctx => (await ctx.agg("grade,position")).rows,
    chart: (T, rows, ctx) => heat(T, rows, ctx, { x: "grade", y: "position" }),
    click: heatClick("grade", "position"),
    table: (rows, ctx) => crossTable(rows, ctx, "position", "grade", "岗位"),
    stats(rows, ctx) {
      const sg = ctx.meta.senior_grade, by = Object.create(null);
      rows.filter(r => r.grade !== UNK).forEach(r => { const b = (by[r.position] ||= { t: 0, hi: 0 }); b.t += r.cnt; if (+r.grade >= sg) b.hi += r.cnt; });
      return Object.entries(by).filter(([, v]) => v.t >= 5).sort((a, b) => b[1].hi / b[1].t - a[1].hi / a[1].t).slice(0, 3)
        .map(([k, v]) => ({ label: `高职级占比高：${k}`, value: pct(v.hi, v.t), sub: `${v.hi} / ${v.t} 人 ≥${sg}级` }));
    },
  };

  // ---------------- 最小部门 ----------------
  M.min_dept_treemap = {
    title: "最小部门", eng: "Teams", hint: "面积 = 人数",
    load: async ctx => (await ctx.agg("dept,min_dept")).rows,
    chart(T, rows, ctx) {
      const cm = cmap(ctx, "dept", T), tree = Object.create(null);
      rows.forEach(r => { (tree[r.dept] ||= []).push({ dept:r.dept, name: r.min_dept, value: r.cnt, lv: "min_dept" }); });
      const data = cats(ctx, "dept", rows).map(k => ({ name: k, lv: "dept", itemStyle: { color: cm[k] }, children: tree[k] }));
      return Object.assign(baseOption(T), {
        tooltip: tip(T, { formatter: p => `${esc(p.treePathInfo.slice(1).map(x => x.name).join(" / "))}<br><b>${people(p.value)}</b>` }),
        series: [{ type: "treemap", data, roam: false, nodeClick: false, breadcrumb: { show: false }, top: 0, left: 0, right: 0, bottom: 0,
          upperLabel: { show: !ctx.compact, height: 22, color: "#fff", fontWeight: 600 },
          label: { color: "#fff", fontSize: fs(ctx), formatter: p => `${p.name}\n${p.value}` },
          levels: [{ itemStyle: { borderColor: T.surface, borderWidth: 0, gapWidth: 2 } },
            { itemStyle: { borderColor: T.surface, borderWidth: ctx.compact ? 0 : 2, gapWidth: 1 } },
            { itemStyle: { borderColor: T.surface, borderWidth: 0, gapWidth: 1 }, colorAlpha: [0.6, 0.95] }] }],
      });
    },
    click: (p, d, ctx) => p.data && p.data.lv && ctx.drill({ [p.data.lv]: [p.name], ...(p.data.dept ? {dept:[p.data.dept]} : {}) }),
    table(rows) {
      const t = sum(rows);
      return { head: ["部门", "最小部门", "人数", "正式", "合作", "平均职级", "占比"], types: ["text", "text", "int", "int", "int", "text", "pct"],
        rows: rows.map(r => [r.dept, r.min_dept, r.cnt, r.formal, r.partners, HR.num1(r.avg_grade), t ? r.cnt / t : 0]) };
    },
    stats(rows) {
      const s = rows.slice().sort((a, b) => b.cnt - a.cnt);
      return [{ label: "最小部门数", value: String(rows.length) }, s[0] && { label: `最大：${s[0].min_dept}`, value: people(s[0].cnt), sub: s[0].dept },
        s.length > 1 && { label: `最小：${s[s.length - 1].min_dept}`, value: people(s[s.length - 1].cnt), sub: s[s.length - 1].dept }].filter(Boolean);
    },
  };

  // ---------------- 招聘来源 ----------------
  M.recruit_mix = {
    title: "招聘来源", eng: "Sourcing", hint: "内环类型 · 外环场景",
    load: async ctx => (await ctx.agg("recruit_type,recruit_scene")).rows,
    chart(T, rows, ctx) {
      const cm = cmap(ctx, "recruit_type", T), tree = Object.create(null);
      rows.filter(r => r.recruit_type !== UNK).forEach(r => { (tree[r.recruit_type] ||= []).push({ name: r.recruit_scene, value: r.cnt, lv: "recruit_scene" }); });
      // 内环各招聘类型用不同色系；外环场景继承所属类型的色系，按人数由深到浅
      const data = XF.nestedRing(cats(ctx, "recruit_type", rows, true).filter(k => tree[k]).map(k => ({ name: k, lv: "recruit_type", children: tree[k] })), cm);
      return Object.assign(baseOption(T), {
        tooltip: tip(T, { formatter: p => `${esc(p.treePathInfo.slice(1).map(x => x.name).join(" / "))}<br><b>${people(p.value)}</b>` }),
        series: [{ type: "sunburst", data, radius: ["18%", "94%"], sort: null, itemStyle: { borderColor: T.surface, borderWidth: ctx.compact ? 1 : 2 },
          label: { fontSize: fs(ctx), minAngle: 14 },
          levels: [{}, { r0: "18%", r: "54%", label: { rotate: 0, fontWeight: 600 } },
            { r0: "54%", r: "94%", label: { show: !ctx.compact, fontSize: 11, minAngle: 10 } }] }],
      });
    },
    click: (p, d, ctx) => p.data && p.data.lv && ctx.drill({ [p.data.lv]: [p.name] }),
    table(rows) {
      const t = sum(rows);
      return { head: ["招聘类型", "招聘场景", "人数", "占比", "平均司龄"], types: ["text", "text", "int", "pct", "text"],
        rows: rows.map(r => [r.recruit_type, r.recruit_scene, r.cnt, t ? r.cnt / t : 0, HR.num1(r.avg_tenure)]) };
    },
    stats: (rows, ctx) => distStats(rows, ctx, "recruit_type"),
  };

  // ---------------- 职位族 ----------------
  M.job_family = {
    title: "职位族", eng: "Job Family", hint: "",
    load: async ctx => (await ctx.agg("job_family")).rows,
    chart: (T, rows, ctx) => donut(T, rows, ctx, "job_family"),
    click: (p, rows, ctx) => ctx.drill({ job_family: [p.name] }),
    table: shareTable("job_family", "职位族"),
    stats: (rows, ctx) => distStats(rows, ctx, "job_family"),
  };

  // 大屏布局：3 行 × 12 栏
  const LAYOUT = [
    ["dept_headcount", 3], ["age_dist", 3], ["tenure_dist", 3], ["edu_share", 3],
    ["grade_dist", 4], ["dept_grade_heatmap", 4], ["position_rank", 4],
    ["position_grade_heatmap", 5], ["min_dept_treemap", 3], ["recruit_mix", 2], ["job_family", 2],
  ];
  Object.entries(M).forEach(([id, m]) => { m.id = id; });

  const needs = {age_dist:"age_band",tenure_dist:"tenure_band",grade_dist:"grade",edu_share:"edu",
    dept_grade_heatmap:"grade",position_grade_heatmap:"grade",recruit_mix:"recruit_type",job_family:"job_family"};
  function describe(el,id,data) {
    const records = Array.isArray(data) ? data : data.rows;
    const field = needs[id];
    const absent = !records.length || (field && !records.some(r => r[field] !== UNK)) ||
      (id === "kpi_overview" && !records.some(r => PROFILE.some(([k]) => r[k] != null)));
    el.classList.toggle("hr-incomplete", Boolean(absent));
    el.dataset.note = records.length ? "本批未填写对应资料，暂无法比较。" : "当前筛选下没有在岗记录。";
    const hint = el.parentElement.querySelector(".hint");
    if (hint) {
      const many = rowsByDepartment(id) && new Set(records.map(r=>r.dept)).size > 12;
      hint.textContent = many ? "部门多于 12 个，图示合计" : M[id].hint;
    }
  }
  const rowsByDepartment = id => ["age_dist","tenure_dist","grade_dist","position_rank"].includes(id);
  HR.modules = {
    describe,
    defs: M, layout: LAYOUT,
    order: ["kpi_overview", ...LAYOUT.map(x => x[0])],
    get: id => Object.hasOwn(M, id) ? M[id] : undefined,
    context({ filters, meta, compact }) {
      const F = extra => Object.assign({}, filters, extra);
      return {
        O: meta.options, meta, compact, F, api: HR.api,
        agg: (dims, extra) => HR.api("agg", F(Object.assign({ dims }, extra))),
        drill: extra => { location.href = HR.reviewURL(F(extra)); },
      };
    },
    url: (id, filters) => "hr-module.html?" + XF.toQuery(Object.assign({ id }, filters)),
  };
})();
