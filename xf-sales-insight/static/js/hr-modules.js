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
  const cats = (ctx, dim, rows, dropUnknown) =>
    ctx.O[dim].filter(v => rows.some(r => r[dim] === v) && !(dropUnknown && v === UNK));
  const unknownCnt = (rows, dim) => sum(rows.filter(r => r[dim] === UNK));
  const cmap = (ctx, dim, T) => Object.assign(colorMap(ctx.O[dim], T), { [UNK]: T.other });

  /** 堆叠柱：x 维度为类目，s 维度为系列（颜色跟随实体）。horizontal=true 时横向。 */
  function stack(T, rows, ctx, { x, s, horizontal = false, dropUnknown = true, xLabel = v => v, extra = {} }) {
    let xs = cats(ctx, x, rows, dropUnknown);
    if (horizontal) xs = xs.slice().reverse();
    const ss = cats(ctx, s, rows, false), cm = cmap(ctx, s, T), b = baseOption(T);
    const val = (xv, sv) => rows.find(r => r[x] === xv && r[s] === sv)?.cnt || 0;
    const tot = xv => ss.reduce((a, sv) => a + val(xv, sv), 0);
    const cat = catAxis(T, { data: xs, axisLabel: { color: T.text2, fontSize: fs(ctx), formatter: xLabel, interval: 0 } });
    const vax = valAxis(T, { minInterval: 1, splitNumber: 3, axisLabel: { color: T.text3, fontSize: fs(ctx), formatter: v => fmt.int(v) } });
    const showLegend = ss.length > 1;
    return Object.assign(b, {
      grid: { left: 4, right: horizontal ? 30 : 8, top: showLegend ? (ctx.compact ? 22 : 34) : 14, bottom: 0, containLabel: true },
      legend: Object.assign(b.legend, { show: showLegend, top: 0, left: 0, itemWidth: 8, itemHeight: 8, itemGap: ctx.compact ? 8 : 14, textStyle: { color: T.text2, fontSize: fs(ctx) } }),
      tooltip: tip(T, { trigger: "axis", axisPointer: shadow,
        formatter: ps => `<b>${esc(ps[0].axisValueLabel)}</b>　合计 ${people(tot(ps[0].axisValue))}<br>` +
          ps.filter(p => p.value).map(p => `${p.marker}${esc(p.seriesName)}：${fmt.int(p.value)}（${pct(p.value, tot(ps[0].axisValue))}）`).join("<br>") }),
      xAxis: horizontal ? vax : cat,
      yAxis: horizontal ? cat : vax,
      series: ss.map((sv, i) => Object.assign({
        name: sv, type: "bar", stack: "s", data: xs.map(xv => val(xv, sv)),
        barMaxWidth: ctx.compact ? 16 : 30, itemStyle: { color: cm[sv], borderColor: T.surface, borderWidth: 1 },
        emphasis: { focus: "series" },
        label: i === ss.length - 1 ? { show: true, position: horizontal ? "right" : "top", color: T.text2, fontSize: fs(ctx), formatter: p => fmt.int(tot(p.name)) } : undefined,
      }, i === 0 ? extra : {})),
    });
  }
  const stackClick = (x, s) => (p, d, ctx) => ctx.drill({ [x]: [p.name], [s]: [p.seriesName] });
  /** 二维交叉表：行 = x 维度，列 = s 维度 */
  function crossTable(rows, ctx, x, s, xHead) {
    const xs = cats(ctx, x, rows, false), ss = cats(ctx, s, rows, false);
    const v = (a, b) => rows.find(r => r[x] === a && r[s] === b)?.cnt || 0;
    const t = sum(rows);
    return { head: [xHead, ...ss, "合计", "占比"], types: ["text", ...ss.map(() => "int"), "int", "pct"],
      rows: xs.map(a => { const tot = ss.reduce((acc, b) => acc + v(a, b), 0); return [a, ...ss.map(b => v(a, b)), tot, t ? tot / t : 0]; }) };
  }
  /** 按 x 汇总的人数分布 stats：最多的一档 + 未填 */
  function distStats(rows, ctx, x, unit) {
    const by = {}; rows.forEach(r => { by[r[x]] = (by[r[x]] || 0) + r.cnt; });
    const t = sum(rows), known = Object.entries(by).filter(([k]) => k !== UNK).sort((a, b) => b[1] - a[1]);
    const out = known.slice(0, 3).map(([k, v]) => ({ label: `${k}${unit || ""}`, value: people(v), sub: `占 ${pct(v, t)}` }));
    if (by[UNK]) out.push({ label: "未填（多为合作人员）", value: people(by[UNK]), sub: "未计入图表" });
    return out;
  }

  /** 二维热力：x 为列，y 为行 */
  function heat(T, rows, ctx, { x, y, dropUnknown = true }) {
    const xs = cats(ctx, x, rows, dropUnknown), ys = cats(ctx, y, rows, dropUnknown);
    const cells = rows.filter(r => xs.includes(r[x]) && ys.includes(r[y])).map(r => [xs.indexOf(r[x]), ys.indexOf(r[y]), r.cnt]);
    const max = Math.max(1, ...cells.map(d => d[2]));
    // 高值格子：浅色主题下是深红 → 白字；深色主题下色阶反转成浅粉 → 深字
    const data = cells.map(v => ({ value: v, label: { color: v[2] / max > 0.55 ? (T.dark ? "#1a0a0a" : "#fff") : T.text } }));
    return Object.assign(baseOption(T), {
      grid: { left: 4, right: 8, top: ctx.compact ? 18 : 28, bottom: ctx.compact ? 0 : 52, containLabel: true },
      tooltip: tip(T, { formatter: p => `${esc(ys[p.value[1]])} · ${esc(xs[p.value[0]])}<br><b>${people(p.value[2])}</b>` }),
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
    const list = cats(ctx, dim, rows, true).map(k => ({ name: k, value: rows.find(r => r[dim] === k).cnt }));
    const total = sum(list, "value"), cm = cmap(ctx, dim, T), b = baseOption(T);
    return Object.assign(b, {
      legend: Object.assign(b.legend, { orient: "vertical", right: 0, top: "middle", itemWidth: 8, itemHeight: 8, itemGap: ctx.compact ? 6 : 12,
        textStyle: { color: T.text2, fontSize: fs(ctx) }, formatter: n => `${n}  ${pct(list.find(x => x.name === n)?.value || 0, total)}` }),
      tooltip: tip(T, { formatter: p => `${esc(p.name)}<br><b>${people(p.value)}</b>（${pct(p.value, total)}）` }),
      series: [{ type: "pie", radius: ctx.compact ? ["48%", "70%"] : ["54%", "80%"], center: [ctx.compact ? "28%" : "32%", "50%"], padAngle: 1.5, itemStyle: { borderRadius: 2 }, label: { show: false },
        data: list.map(d => Object.assign(d, { itemStyle: { color: cm[d.name] } })) }],
      graphic: [{ type: "text", left: ctx.compact ? "28%" : "32%", top: "middle", style: { text: `${total}\n人`, fill: T.text, fontSize: ctx.compact ? 13 : 20, fontWeight: 700, textAlign: "center", textVerticalAlign: "middle" } }],
    });
  }
  const shareTable = (dim, head) => (rows, ctx) => {
    const t = sum(rows);
    return { head: [head, "人数", "占比", "平均年龄", "平均司龄", "平均职级"], types: ["text", "int", "pct", "text", "text", "text"],
      rows: cats(ctx, dim, rows, false).map(k => { const r = rows.find(x => x[dim] === k); return [k, r.cnt, t ? r.cnt / t : 0, HR.num1(r.avg_age), HR.num1(r.avg_tenure), HR.num1(r.avg_grade)]; }) };
  };

  const M = {};

  // ---------------- 核心指标（KPI 卡片的二级页）：部门画像 ----------------
  const PROFILE = [["avg_age", "平均年龄（岁）", v => HR.num1(v)], ["avg_tenure", "平均司龄（年）", v => HR.num1(v)],
    ["avg_grade", "平均职级", v => HR.num1(v)], ["master_share", "硕士及以上占比", v => fmt.pct(v, 0)]];
  M.kpi_overview = {
    title: "部门画像", eng: "Team Profile", hint: "各部门年龄 / 司龄 / 职级 / 学历对比（仅正式员工有这些字段）", homeless: true,
    async load(ctx) {
      const [k, d] = await Promise.all([ctx.api("kpi", ctx.F()), ctx.agg("dept")]);
      d.rows.forEach(r => { r.master_share = HR.ratio(r.master_plus, r.n_edu); });
      return { k, rows: cats(ctx, "dept", d.rows).map(x => d.rows.find(r => r.dept === x)) };
    },
    chart(T, d, ctx) {
      const depts = d.rows.map(r => r.dept), cm = cmap(ctx, "dept", T), b = baseOption(T);
      const pos = [["2%", "8%"], ["52%", "8%"], ["2%", "58%"], ["52%", "58%"]], titleTop = ["1%", "1%", "51%", "51%"];
      return Object.assign(b, {
        tooltip: tip(T, { trigger: "item", formatter: p => `${esc(p.name)}<br>${PROFILE[p.seriesIndex][1]}：<b>${PROFILE[p.seriesIndex][2](p.value)}</b>` }),
        title: PROFILE.map(([, t], i) => ({ text: t, left: pos[i][0], top: titleTop[i], textStyle: { fontSize: 12, color: T.text2, fontWeight: 600 } })),
        grid: pos.map(([l, t]) => ({ left: l, top: t, width: "44%", height: "34%", containLabel: true })),
        xAxis: PROFILE.map((_, i) => catAxis(T, { gridIndex: i, data: depts, axisLabel: { color: T.text2, fontSize: 11, interval: 0 } })),
        yAxis: PROFILE.map(([k], i) => valAxis(T, { gridIndex: i, splitNumber: 3, axisLabel: { color: T.text3, fontSize: 11, formatter: v => (k === "master_share" ? fmt.pct(v, 0) : v) } })),
        series: PROFILE.map(([k, , f], i) => ({ type: "bar", xAxisIndex: i, yAxisIndex: i, barMaxWidth: 28,
          data: d.rows.map(r => ({ value: r[k], itemStyle: { color: cm[r.dept], borderRadius: [2, 2, 0, 0] } })),
          label: { show: true, position: "top", color: T.text2, fontSize: 11, formatter: p => f(p.value) } })),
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

  // ---------------- 部门人数 ----------------
  M.dept_headcount = {
    title: "部门人数", eng: "Headcount", hint: "正式 / 合作",
    load: async ctx => (await ctx.agg("dept,emp_type")).rows,
    chart: (T, rows, ctx) => stack(T, rows, ctx, { x: "dept", s: "emp_type", xLabel: v => (ctx.compact ? v.replace(/系统部|业务部$/, "") : v) }),
    click: stackClick("dept", "emp_type"),
    table: (rows, ctx) => crossTable(rows, ctx, "dept", "emp_type", "部门"),
    stats(rows) {
      const t = sum(rows), p = sum(rows.filter(r => r.emp_type === "合作"));
      const by = {}; rows.forEach(r => { by[r.dept] = (by[r.dept] || 0) + r.cnt; });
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
      const sg = ctx.meta.senior_grade, by = {};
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
      const cm = cmap(ctx, "dept", T), tree = {};
      rows.forEach(r => { (tree[r.dept] ||= []).push({ name: r.min_dept, value: r.cnt, lv: "min_dept" }); });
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
    click: (p, d, ctx) => p.data && p.data.lv && ctx.drill({ [p.data.lv]: [p.name] }),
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
      const cm = cmap(ctx, "recruit_type", T), tree = {};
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

  HR.modules = {
    defs: M, layout: LAYOUT,
    order: ["kpi_overview", ...LAYOUT.map(x => x[0])],
    get: id => M[id],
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
