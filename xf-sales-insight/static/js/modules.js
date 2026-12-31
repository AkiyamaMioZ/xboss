/* 模块注册表：首页大屏卡片与二级专题页共用同一份定义。
 *
 * 每个模块：
 *   id / title / eng（英文小标题）/ hint
 *   load(ctx)            → Promise<data>          取数（ctx.agg / ctx.api / ctx.F / ctx.Fprev）
 *   chart(T, data, ctx)  → ECharts option         ctx.compact=true 为大屏卡片，false 为二级页大图
 *   click(p, data, ctx)                            点击图元下钻（通常到明细页）
 *   table(data, ctx)     → {head, rows, types}     二级页数据表（types: text|money|int|pct）
 *   stats(data, ctx)     → [{label, value, sub}]   二级页右侧关键数字
 *   analysis             → {dim, split}            “在多维分析中打开”的维度
 */
(function () {
  "use strict";
  const { fmt, esc, baseOption, catAxis, valAxis, colorMap, delta, shiftPeriod } = XF;

  const fs = ctx => (ctx.compact ? 10 : 12);                      // 字号随尺寸变化
  const tip = (T, extra) => Object.assign(baseOption(T).tooltip, extra);
  const shadow = { type: "shadow", shadowStyle: { color: "rgba(127,127,127,.08)" } };
  const ym = p => `${p.slice(2, 4)}/${p.slice(4)}`;
  const sum = (rows, k = "amount") => rows.reduce((s, r) => s + (r[k] || 0), 0);
  const share = (v, t) => (t ? v / t : 0);
  const topShare = (rows, key) => {
    const t = sum(rows), r = rows[0];
    return r ? { label: `第一：${r[key]}`, value: fmt.money(r.amount), sub: `占 ${fmt.pct(share(r.amount, t))}` } : null;
  };

  /** 横向排名条形图（代表处 / 客户 / 产品共用） */
  function hbar(T, rows, ctx, nameKey, labelW) {
    const rs = rows.slice().reverse();
    const short = v => (ctx.compact ? String(v).replace(/^FusionServer\s+/, "") : v);
    const lw = ctx.compact ? labelW[0] : labelW[1];
    return Object.assign(baseOption(T), {
      tooltip: tip(T, { trigger: "item", formatter: p => `${esc(p.name)}<br><b>${fmt.money(p.value)}</b>` }),
      grid: { left: lw + 14, right: ctx.compact ? 48 : 72, top: 4, bottom: ctx.compact ? 18 : 28, containLabel: false },
      xAxis: valAxis(T, { splitNumber: 3, axisLabel: { color: T.text3, fontSize: fs(ctx), formatter: v => fmt.money(v) } }),
      yAxis: catAxis(T, { data: rs.map(r => r[nameKey]), axisLabel: { color: T.text2, fontSize: fs(ctx), width: lw, overflow: "truncate", align: "right", margin: 8, formatter: short } }),
      series: [{ type: "bar", data: rs.map(r => r.amount), barMaxWidth: ctx.compact ? 10 : 16, itemStyle: { color: T.palette[0], borderRadius: [0, 2, 2, 0] },
        label: { show: true, position: "right", color: T.text2, fontSize: fs(ctx), formatter: p => fmt.money(p.value) } }],
    });
  }
  /** 大屏卡片按可用高度截取前 N 行；二级页不截取 */
  const cut = (rows, ctx, max = 10) => (ctx.compact ? rows.slice(0, Math.min(max, ctx.rows || max)) : rows);
  const rankTable = (label, key) => rows => {
    const t = sum(rows);
    return { head: ["排名", label, "报告金额", "合同数", "占比"], types: ["int", "text", "money", "int", "pct"],
      rows: rows.map((r, i) => [i + 1, r[key], r.amount, r.cnt, share(r.amount, t)]) };
  };

  const M = {};

  // ---------------- 核心指标（KPI 卡片的二级页） ----------------
  M.kpi_overview = {
    title: "核心指标", eng: "Key Metrics", hint: "金额与合同数的月度走势（分开两张图，避免双轴）", homeless: true,
    async load(ctx) {
      const [k, cur, bu] = await Promise.all([ctx.api("kpi", ctx.F()), ctx.agg("period"), ctx.agg("bu_lv1")]);
      return { k, cur: cur.rows, bu: bu.rows };
    },
    chart(T, d, ctx) {
      const xs = d.cur.map(r => r.period), b = baseOption(T);
      const g = (top, h) => ({ left: 8, right: 16, top, height: h, containLabel: true });
      return Object.assign(b, {
        legend: { show: false },  // 两张小图各自有标题，不需要图例
        tooltip: tip(T, { trigger: "axis", axisPointer: shadow }),
        title: [{ text: "报告金额（元）", left: 0, top: 0, textStyle: { fontSize: 12, color: T.text2, fontWeight: 600 } },
          { text: "合同数（个）", left: 0, top: "50%", textStyle: { fontSize: 12, color: T.text2, fontWeight: 600 } }],
        grid: [g(36, "36%"), g("58%", "36%")],
        xAxis: [catAxis(T, { gridIndex: 0, data: xs, axisLabel: { color: T.text2, formatter: ym } }), catAxis(T, { gridIndex: 1, data: xs, axisLabel: { color: T.text2, formatter: ym } })],
        yAxis: [valAxis(T, { gridIndex: 0 }), valAxis(T, { gridIndex: 1, axisLabel: { color: T.text3, formatter: v => fmt.int(v) } })],
        series: [
          { name: "报告金额", type: "bar", xAxisIndex: 0, yAxisIndex: 0, data: d.cur.map(r => r.amount), barMaxWidth: 22, itemStyle: { color: T.palette[0], borderRadius: [2, 2, 0, 0] }, tooltip: { valueFormatter: fmt.money } },
          { name: "合同数", type: "bar", xAxisIndex: 1, yAxisIndex: 1, data: d.cur.map(r => r.cnt), barMaxWidth: 22, itemStyle: { color: T.palette[1], borderRadius: [2, 2, 0, 0] }, tooltip: { valueFormatter: fmt.int } },
        ],
      });
    },
    click: (p, d, ctx) => ctx.drill({ period_from: p.name, period_to: p.name }),
    table(d) {
      const t = sum(d.bu);
      return { head: ["经营单元LV1", "报告金额", "占比", "合同数", "平均合同金额"], types: ["text", "money", "pct", "int", "money"],
        rows: d.bu.map(r => [r.bu_lv1, r.amount, share(r.amount, t), r.cnt, r.amount / r.cnt]) };
    },
    stats(d) {
      const c = d.k.current, p = d.k.previous || {};
      const s = (label, key, f) => { const dd = delta(c[key], p[key]); return { label, value: f(c[key]), sub: `同比 ${dd.text}` }; };
      return [s("报告金额合计", "amount", fmt.money), s("合同数", "contracts", fmt.int), s("最终客户数", "customers", fmt.int),
        s("平均合同金额", "avg", fmt.money), s("销售项目数", "projects", fmt.int)];
    },
    analysis: { dim: "period", split: "bu_lv1" },
  };

  // ---------------- 月度趋势 ----------------
  M.trend_monthly = {
    title: "月度报告金额趋势", eng: "Monthly Trend", hint: "本期 vs 去年同期",
    async load(ctx) {
      const [cur, prev, kpi] = await Promise.all([ctx.agg("period"), ctx.agg("period", {}, true), ctx.api("kpi",ctx.F())]);
      return { cur: cur.rows, prev: prev.rows, kpi };
    },
    chart(T, d, ctx) {
      const prevMap = Object.fromEntries(d.prev.map(r => [r.period, r.amount]));
      const xs = d.cur.map(r => r.period), b = baseOption(T);
      return Object.assign(b, {
        grid: { left: 4, right: 8, top: ctx.compact ? 24 : 36, bottom: 0, containLabel: true },
        legend: Object.assign(b.legend, { top: 0, right: 0, textStyle: { color: T.text2, fontSize: fs(ctx) } }),
        tooltip: tip(T, {
          trigger: "axis", axisPointer: shadow,
          formatter: ps => {
            const p = ps[0].axisValue, cur = d.cur.find(r => r.period === p)?.amount, prev = prevMap[shiftPeriod(p, -12)];
            const dd = delta(cur, prev);
            return `<b>${fmt.period(p)}</b><br>本期：${fmt.money(cur)}<br>去年同期：${fmt.money(prev)}<br>同比：<span style="color:${dd.ratio >= 0 ? T.up : T.down}">${dd.text}</span>`;
          },
        }),
        xAxis: catAxis(T, { data: xs, axisLabel: { color: T.text2, fontSize: fs(ctx), formatter: ym } }),
        yAxis: valAxis(T, { axisLabel: { color: T.text3, fontSize: fs(ctx), formatter: v => fmt.money(v) } }),
        series: [
          { name: "本期", type: "bar", data: d.cur.map(r => r.amount), barMaxWidth: ctx.compact ? 18 : 32, itemStyle: { color: T.palette[0], borderRadius: [2, 2, 0, 0] } },
          { name: "去年同期", type: "line", data: xs.map(p => prevMap[shiftPeriod(p, -12)] ?? null), smooth: true, symbol: "circle", symbolSize: 6, showSymbol: false,
            lineStyle: { width: 2, color: T.text3 }, itemStyle: { color: T.text3 } },
        ],
      });
    },
    click: (p, d, ctx) => p.componentSubType === "bar" && ctx.drill({ period_from: p.name, period_to: p.name }),
    table(d) {
      const prevMap = Object.fromEntries(d.prev.map(r => [r.period, r.amount]));
      return { head: ["会计期", "本期金额", "合同数", "去年同期", "同比"], types: ["text", "money", "int", "money", "pct"],
        rows: d.cur.map(r => { const pv = prevMap[shiftPeriod(r.period, -12)]; return [fmt.period(r.period), r.amount, r.cnt, pv ?? null, delta(r.amount, pv).ratio]; }) };
    },
    stats(d) {
      if (!d.cur.length) return [];
      const t = d.kpi.current.amount, dd = delta(t, d.kpi.previous?.amount);
      const max = d.cur.reduce((a, b) => (b.amount > a.amount ? b : a)), min = d.cur.reduce((a, b) => (b.amount < a.amount ? b : a));
      return [{ label: "本期合计", value: fmt.money(t), sub: `同比 ${dd.text}` },
        { label: "月均", value: fmt.money(t / d.cur.length), sub: `${d.cur.length} 个月` },
        { label: "峰值月份", value: fmt.period(max.period), sub: fmt.money(max.amount) },
        { label: "低谷月份", value: fmt.period(min.period), sub: fmt.money(min.amount) }];
    },
    analysis: { dim: "period", split: "" },
  };

  // ---------------- 经营单元结构 ----------------
  M.bu_sunburst = {
    title: "经营单元结构", eng: "Business Units", hint: "内环 LV1 · 外环 LV2",
    load: async ctx => (await ctx.agg("bu_lv1,bu_lv2")).rows,
    chart(T, rows, ctx) {
      const cm = colorMap(ctx.O.bu_lv1, T), tree = {};
      rows.forEach(r => { (tree[r.bu_lv1] ||= []).push({ name: r.bu_lv2, value: r.amount, lv: "bu_lv2" }); });
      // 内环各 LV1 用不同色系；外环 LV2 继承所属 LV1 的色系，按金额由深到浅
      const data = XF.nestedRing(ctx.O.bu_lv1.filter(k => tree[k]).map(k => ({ name: k, lv: "bu_lv1", children: tree[k] })), cm);
      return Object.assign(baseOption(T), {
        tooltip: tip(T, { formatter: p => `${esc(p.treePathInfo.slice(1).map(x => x.name).join(" / "))}<br><b>${fmt.money(p.value)}</b>` }),
        series: [{
          type: "sunburst", data, radius: ["16%", "94%"], sort: null,
          itemStyle: { borderColor: T.surface, borderWidth: ctx.compact ? 1 : 2 },
          label: { fontSize: fs(ctx), minAngle: 14 },
          levels: [{}, { r0: "16%", r: "52%", label: { rotate: 0, fontWeight: 600, fontSize: fs(ctx), formatter: p => (ctx.compact ? p.name.replace(/BG$/, "") : p.name) } },
            { r0: "52%", r: "94%", label: { show: !ctx.compact, align: "right", fontSize: 11, minAngle: 8, rotate: "radial" } }],
        }],
      });
    },
    click: (p, d, ctx) => p.data && ctx.drill({ [p.data.lv]: [p.name] }),
    table(rows) {
      const t = sum(rows);
      return { head: ["经营单元LV1", "经营单元LV2", "报告金额", "合同数", "占比"], types: ["text", "text", "money", "int", "pct"],
        rows: rows.map(r => [r.bu_lv1, r.bu_lv2, r.amount, r.cnt, share(r.amount, t)]) };
    },
    stats(rows) {
      const lv1 = {}; rows.forEach(r => { lv1[r.bu_lv1] = (lv1[r.bu_lv1] || 0) + r.amount; });
      const t = sum(rows), top = Object.entries(lv1).sort((a, b) => b[1] - a[1])[0] || ["-", 0];
      return [{ label: "合计", value: fmt.money(t), sub: `${Object.keys(lv1).length} 个 LV1 · ${rows.length} 个 LV2` },
        { label: `最大 LV1：${top[0]}`, value: fmt.money(top[1]), sub: `占 ${fmt.pct(share(top[1], t))}` },
        topShare(rows, "bu_lv2")].filter(Boolean);
    },
    analysis: { dim: "bu_lv2", split: "bu_lv1" },
  };

  // ---------------- 产品段月度构成 ----------------
  M.product_seg_stack = {
    title: "产品段月度构成", eng: "Product Mix", hint: "", toggle: true,
    load: async ctx => (await ctx.agg("period,product_seg")).rows,
    chart(T, rows, ctx) {
      const pct = ctx.state.segMode === "pct", cm = colorMap(ctx.O.product_seg, T), b = baseOption(T);
      const xs = [...new Set(rows.map(r => r.period))].sort();
      const tot = {}; rows.forEach(r => { tot[r.period] = (tot[r.period] || 0) + r.amount; });
      const segs = ctx.O.product_seg.filter(s => rows.some(r => r.product_seg === s));
      const val = (p, s) => { const r = rows.find(x => x.period === p && x.product_seg === s); const v = r ? r.amount : 0; return pct ? v / tot[p] : v; };
      return Object.assign(b, {
        grid: { left: 4, right: 8, top: ctx.compact ? 22 : 36, bottom: 0, containLabel: true },
        legend: Object.assign(b.legend, { top: 0, left: 0, right: 0, type: ctx.compact ? "scroll" : "plain", pageIconSize: 9, pageTextStyle: { color: T.text3, fontSize: 10 },
          itemGap: ctx.compact ? 8 : 14, itemWidth: 8, itemHeight: 8, textStyle: { color: T.text2, fontSize: fs(ctx) } }),
        tooltip: tip(T, { trigger: "axis", axisPointer: shadow, valueFormatter: v => (pct ? fmt.pct(v) : fmt.money(v)) }),
        xAxis: catAxis(T, { data: xs, axisLabel: { color: T.text2, fontSize: fs(ctx), formatter: ym } }),
        yAxis: valAxis(T, pct ? { max: 1, axisLabel: { color: T.text3, fontSize: fs(ctx), formatter: v => fmt.pct(v, 0) } } : { axisLabel: { color: T.text3, fontSize: fs(ctx), formatter: v => fmt.money(v) } }),
        series: segs.map(s => ({ name: s, type: "bar", stack: "seg", barMaxWidth: ctx.compact ? 18 : 32, data: xs.map(p => val(p, s)),
          itemStyle: { color: cm[s], borderColor: T.surface, borderWidth: 1 }, emphasis: { focus: "series" } })),
      });
    },
    click: (p, d, ctx) => ctx.drill({ period_from: p.name, period_to: p.name, product_seg: [p.seriesName] }),
    table(rows, ctx) {
      const segs = ctx.O.product_seg.filter(s => rows.some(r => r.product_seg === s));
      const xs = [...new Set(rows.map(r => r.period))].sort();
      const v = (p, s) => rows.find(x => x.period === p && x.product_seg === s)?.amount || 0;
      return { head: ["会计期", ...segs, "合计"], types: ["text", ...segs.map(() => "money"), "money"],
        rows: xs.map(p => [fmt.period(p), ...segs.map(s => v(p, s)), segs.reduce((a, s) => a + v(p, s), 0)]) };
    },
    stats(rows) {
      const bySeg = {}; rows.forEach(r => { bySeg[r.product_seg] = (bySeg[r.product_seg] || 0) + r.amount; });
      const t = sum(rows);
      return Object.entries(bySeg).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => ({ label: k, value: fmt.money(v), sub: `占 ${fmt.pct(share(v, t))}` }));
    },
    analysis: { dim: "period", split: "product_seg" },
  };

  // ---------------- 子行业分布 ----------------
  M.industry_treemap = {
    title: "子行业分布", eng: "Industries", hint: "面积 = 报告金额",
    load: async ctx => (await ctx.agg("sub_industry,sub_industry_detail")).rows,
    chart(T, rows, ctx) {
      const cm = colorMap(ctx.O.sub_industry, T), tree = {};
      rows.forEach(r => { (tree[r.sub_industry] ||= []).push({ name: r.sub_industry_detail, value: r.amount, lv: "sub_industry_detail" }); });
      const data = Object.entries(tree).map(([k, ch]) => (ctx.compact
        ? { name: k, lv: "sub_industry", value: ch.reduce((a, c) => a + c.value, 0), itemStyle: { color: cm[k] } }
        : { name: k, lv: "sub_industry", children: ch, itemStyle: { color: cm[k] } }));
      return Object.assign(baseOption(T), {
        tooltip: tip(T, { formatter: p => `${esc(p.treePathInfo.slice(1).map(x => x.name).join(" / "))}<br><b>${fmt.money(p.value)}</b>` }),
        series: [{
          type: "treemap", data, roam: false, nodeClick: false, breadcrumb: { show: false },
          top: 0, left: 0, right: 0, bottom: 0,
          upperLabel: { show: !ctx.compact, height: 22, color: T.text, fontWeight: 600 },
          label: { color: "#fff", fontSize: fs(ctx), formatter: p => (ctx.compact ? p.name : `${p.name}\n${fmt.money(p.value)}`) },
          levels: [
            { itemStyle: { borderColor: T.surface, borderWidth: 0, gapWidth: 2 } },
            { itemStyle: { borderColor: T.surface, borderWidth: ctx.compact ? 0 : 2, gapWidth: 1 }, colorSaturation: null },
            { itemStyle: { borderColor: T.surface, borderWidth: 0, gapWidth: 1 }, colorAlpha: [0.6, 0.95] },
          ],
        }],
      });
    },
    click: (p, d, ctx) => p.data && ctx.drill({ [p.data.lv]: [p.name] }),
    table(rows) {
      const t = sum(rows);
      return { head: ["子行业", "细分子行业", "报告金额", "合同数", "占比"], types: ["text", "text", "money", "int", "pct"],
        rows: rows.map(r => [r.sub_industry, r.sub_industry_detail, r.amount, r.cnt, share(r.amount, t)]) };
    },
    stats(rows) {
      const by = {}; rows.forEach(r => { by[r.sub_industry] = (by[r.sub_industry] || 0) + r.amount; });
      const t = sum(rows), top = Object.entries(by).sort((a, b) => b[1] - a[1]);
      return [{ label: "子行业数", value: String(top.length), sub: `${rows.length} 个细分子行业` },
        ...top.slice(0, 3).map(([k, v]) => ({ label: k, value: fmt.money(v), sub: `占 ${fmt.pct(share(v, t))}` }))];
    },
    analysis: { dim: "sub_industry", split: "product_seg" },
  };

  // ---------------- 业务流向 ----------------
  M.flow_sankey = {
    title: "业务流向", eng: "Revenue Flow", hint: "经营单元 → 子行业 → 产品段",
    async load(ctx) {
      const [a, b] = await Promise.all([ctx.agg("bu_lv1,sub_industry"), ctx.agg("sub_industry,product_seg")]);
      return { a: a.rows, b: b.rows };
    },
    chart(T, d, ctx) {
      const cm = colorMap(ctx.O.bu_lv1, T), pm = colorMap(ctx.O.product_seg, T), nodes = new Map();
      const add = (name, lv, color) => { if (!nodes.has(name)) nodes.set(name, { name, lv, itemStyle: { color, borderWidth: 0 } }); };
      d.a.forEach(r => { add(r.bu_lv1, "bu_lv1", cm[r.bu_lv1]); add(r.sub_industry, "sub_industry", T.text3); });
      d.b.forEach(r => add(r.product_seg, "product_seg", pm[r.product_seg]));
      const total = sum(d.a);
      const links = [...d.a.map(r => ({ source: r.bu_lv1, target: r.sub_industry, value: r.amount })),
        ...d.b.map(r => ({ source: r.sub_industry, target: r.product_seg, value: r.amount }))];
      return Object.assign(baseOption(T), {
        tooltip: tip(T, { formatter: p => (p.dataType === "edge" ? `${esc(p.data.source)} → ${esc(p.data.target)}<br><b>${fmt.money(p.data.value)}</b>` : `${esc(p.name)}<br><b>${fmt.money(p.value)}</b>`) }),
        series: [{
          type: "sankey", data: [...nodes.values()], links, nodeWidth: ctx.compact ? 8 : 12, nodeGap: ctx.compact ? 5 : 10, layoutIterations: 32,
          left: 4, right: ctx.compact ? 92 : 160, top: 4, bottom: 4, emphasis: { focus: "adjacency" },
          lineStyle: { color: "gradient", opacity: T.dark ? 0.35 : 0.28, curveness: 0.5 },
          label: { color: T.text, fontSize: fs(ctx), formatter: p => (ctx.compact ? (p.value >= total * ((ctx.rows || 10) < 9 ? 0.06 : 0.03) ? p.name : "") : `${p.name}  ${fmt.money(p.value)}`) },
        }],
      });
    },
    click: (p, d, ctx) => p.dataType === "node" && ctx.drill({ [p.data.lv]: [p.name] }),
    table(d) {
      return { head: ["来源", "去向", "报告金额", "合同数"], types: ["text", "text", "money", "int"],
        rows: [...d.a.map(r => [r.bu_lv1, r.sub_industry, r.amount, r.cnt]), ...d.b.map(r => [r.sub_industry, r.product_seg, r.amount, r.cnt])] };
    },
    stats(d) {
      const big = d.b.slice().sort((x, y) => y.amount - x.amount)[0];
      const t = sum(d.a);
      return [{ label: "流转总额", value: fmt.money(t), sub: `${d.a.length + d.b.length} 条流向` },
        big && { label: "最大流向", value: `${big.sub_industry} → ${big.product_seg}`, sub: fmt.money(big.amount) }].filter(Boolean);
    },
    analysis: { dim: "sub_industry", split: "bu_lv1" },
  };

  // ---------------- 代表处排名 ----------------
  M.office_ranking = {
    title: "代表处排名", eng: "Regional Ranking", hint: "报告金额",
    load: async ctx => (await ctx.agg("rep_office")).rows,
    chart: (T, rows, ctx) => hbar(T, cut(rows, ctx), ctx, "rep_office", [58, 84]),
    click: (p, rows, ctx) => { const rs = cut(rows, ctx).slice().reverse(); ctx.drill({ rep_office: [rs[p.dataIndex].rep_office] }); },
    table: rankTable("代表处", "rep_office"),
    stats: rows => [{ label: "代表处数", value: String(rows.length), sub: `合计 ${fmt.money(sum(rows))}` }, topShare(rows, "rep_office"),
      rows.length > 2 && { label: "前三集中度", value: fmt.pct(share(sum(rows.slice(0, 3)), sum(rows))), sub: rows.slice(0, 3).map(r => r.rep_office.replace("代表处", "")).join("、") }].filter(Boolean),
    analysis: { dim: "rep_office", split: "product_seg" },
  };

  // ---------------- 代表处 × 产品段 ----------------
  M.office_product_heatmap = {
    title: "代表处 × 产品段", eng: "Region × Product", hint: "颜色越深金额越高",
    load: async ctx => (await ctx.agg("rep_office,product_seg")).rows,
    chart(T, rows, ctx) {
      const totals = {}; rows.forEach(r => { totals[r.rep_office] = (totals[r.rep_office] || 0) + r.amount; });
      let offices = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
      if (ctx.compact) offices = offices.slice(0, Math.min(10, ctx.rows || 10));
      const segs = ctx.O.product_seg;
      const data = rows.filter(r => offices.includes(r.rep_office)).map(r => [segs.indexOf(r.product_seg), offices.indexOf(r.rep_office), r.amount]);
      const max = Math.max(1, ...data.map(x => x[2]));
      return Object.assign(baseOption(T), {
        grid: { left: 4, right: 8, top: ctx.compact ? 20 : 28, bottom: ctx.compact ? 0 : 52, containLabel: true },
        tooltip: tip(T, { formatter: p => `${esc(offices[p.value[1]])} · ${esc(segs[p.value[0]])}<br><b>${fmt.money(p.value[2])}</b>` }),
        xAxis: catAxis(T, { data: segs, position: "top", axisLine: { show: false }, axisLabel: { color: T.text2, fontSize: fs(ctx), interval: 0 } }),
        yAxis: catAxis(T, { data: offices, inverse: true, axisLine: { show: false }, axisLabel: { color: T.text2, fontSize: fs(ctx), formatter: v => (ctx.compact ? v.replace("代表处", "") : v) } }),
        visualMap: { show: !ctx.compact, min: 0, max, calculable: false, orient: "horizontal", left: "center", bottom: 4, itemWidth: 12, itemHeight: 200,
          inRange: { color: T.seq }, textStyle: { color: T.text3, fontSize: 11 }, formatter: v => fmt.money(v), text: ["高", "低"] },
        series: [{ type: "heatmap", data, itemStyle: { borderColor: T.surface, borderWidth: ctx.compact ? 1 : 2, borderRadius: 2 },
          emphasis: { itemStyle: { borderColor: T.text, borderWidth: 1 } } }],
      });
    },
    click(p, rows, ctx) {
      const totals = {}; rows.forEach(r => { totals[r.rep_office] = (totals[r.rep_office] || 0) + r.amount; });
      const offices = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
      ctx.drill({ rep_office: [offices[p.value[1]]], product_seg: [ctx.O.product_seg[p.value[0]]] });
    },
    table(rows, ctx) {
      const segs = ctx.O.product_seg, totals = {};
      rows.forEach(r => { totals[r.rep_office] = (totals[r.rep_office] || 0) + r.amount; });
      const offices = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
      const v = (o, s) => rows.find(r => r.rep_office === o && r.product_seg === s)?.amount || 0;
      return { head: ["代表处", ...segs, "合计"], types: ["text", ...segs.map(() => "money"), "money"],
        rows: offices.map(o => [o, ...segs.map(s => v(o, s)), totals[o]]) };
    },
    stats(rows) {
      const top = rows.slice().sort((a, b) => b.amount - a.amount)[0];
      return top ? [{ label: "最大组合", value: `${top.rep_office.replace("代表处", "")} · ${top.product_seg}`, sub: fmt.money(top.amount) },
        { label: "有业务的组合", value: String(rows.length), sub: "代表处 × 产品段" }] : [];
    },
    analysis: { dim: "rep_office", split: "product_seg" },
  };

  // ---------------- 经营单元 LV2 同比 ----------------
  function yoyView(rows, ctx) {
    const n = ctx.compact ? Math.min(12, (ctx.rows || 10) + 2) : Infinity;
    if (rows.length <= n) return rows;
    const size = r => Math.max(Math.abs(r.cur),Math.abs(r.prev));
    const keep = new Set(rows.slice().sort((a, b) => size(b) - size(a)).slice(0, n).map(r => r.k));
    return rows.filter(r => keep.has(r.k));  // 保持原来按增速的顺序
  }
  M.bu_lv2_yoy = {
    title: "经营单元LV2 同比", eng: "YoY Growth", hint: "对比去年同期",
    load: ctx => ctx.api("unit_yoy", ctx.F()),
    chart(T, all, ctx) {
      const rows = yoyView(all.rows, ctx);
      return Object.assign(baseOption(T), {
        grid: { left: 4, right: ctx.compact ? 40 : 56, top: 4, bottom: 0, containLabel: true },
        tooltip: tip(T, { formatter: p => { const r = rows[p.dataIndex]; return `${esc(r.k)}<br>本期 ${fmt.money(r.cur)}<br>同期 ${fmt.money(r.prev)}<br>同比 <b>${fmt.pct(r.g)}</b>`; } }),
        xAxis: valAxis(T, { splitNumber: 2, axisLabel: { color: T.text3, fontSize: fs(ctx), formatter: v => fmt.pct(v, 0) } }),
        yAxis: catAxis(T, { data: rows.map(r => r.k), axisLabel: { color: T.text2, fontSize: fs(ctx), formatter: v => (ctx.compact ? v.replace(/系统部|业务部|部$/g, "") : v) } }),
        series: [{ type: "bar", barMaxWidth: ctx.compact ? 8 : 14, data: rows.map(r => ({
          value: r.g, itemStyle: { color: r.g >= 0 ? T.div[2] : T.div[0], borderRadius: r.g >= 0 ? [0, 2, 2, 0] : [2, 0, 0, 2] } })),
          label: { show: true, position: "right", color: T.text2, fontSize: fs(ctx), formatter: p => p.value == null ? "无基数" : (p.value >= 0 ? "+" : "") + fmt.pct(p.value, ctx.compact ? 0 : 1) } }],
      });
    },
    click(p, data, ctx) {
      const row = yoyView(data.rows, ctx)[p.dataIndex];
      ctx.drill({ ...(row.prior_only ? ctx.Fprev() : {}), bu_lv2:[row.k] });
    },
    table: data => ({ head: ["经营单元LV2", "本期", "去年同期", "同比"], types: ["text", "money", "money", "pct"],
      rows: data.rows.slice().reverse().map(r => [r.k, r.cur, r.prev, r.g]) }),
    stats({rows, current, previous, rate}) {
      const value = rate == null ? "无可比基数" : (rate >= 0 ? "▲ " : "▼ ") + fmt.pct(Math.abs(rate));
      const stats = [{ label: "整体同比", value, sub: `${fmt.money(current)} vs ${fmt.money(previous)}` }];
      const comparable = rows.filter(r => r.g != null);
      const display = r => (r.g >= 0 ? "+" : "") + fmt.pct(r.g);
      if (comparable.length) {
        const best = comparable.at(-1), worst = comparable[0];
        stats.push({ label: "增速最快", value: best.k, sub: display(best) },
                   { label: "增速最慢", value: worst.k, sub: display(worst) });
      }
      return stats;
    },
    analysis: { dim: "bu_lv2", split: "" },
  };

  // ---------------- Top 客户 ----------------
  M.customer_top10 = {
    title: "Top 最终客户", eng: "Top Customers", hint: "点击进入客户洞察",
    load: ctx => ctx.agg("customer_code,customer_name", { top: ctx.compact ? 10 : 30 }),
    chart: (T, data, ctx) => hbar(T, cut(data.rows, ctx), ctx, "customer_name", [76, 120]),
    click: (p, data, ctx) => { const r = cut(data.rows, ctx).slice().reverse()[p.dataIndex]; location.href = XF.salesURL("customer.html?" + XF.toQuery(ctx.F({code:r.customer_code}))); },
    table({rows, total_amount}) {
      return { head: ["排名", "最终客户名称", "客户编码", "报告金额", "合同数", "占筛选范围合计"], types: ["int", "text", "text", "money", "int", "pct"],
        rows: rows.map((r, i) => [i + 1, r.customer_name, r.customer_code, r.amount, r.cnt, total_amount ? r.amount / total_amount : null]) };
    },
    stats: ({rows, total_amount}) => [rows.length && {label: "第一：" + rows[0].customer_name, value: fmt.money(rows[0].amount),
      sub: "占筛选范围 " + fmt.pct(total_amount ? rows[0].amount / total_amount : null)},
      { label: `Top ${rows.length} 合计`, value: fmt.money(sum(rows)), sub: `${fmt.int(sum(rows, "cnt"))} 个合同` }].filter(Boolean),
    analysis: { dim: "customer_name", split: "product_seg" },
  };

  // ---------------- Top 产品 ----------------
  M.product_top10 = {
    title: "Top 产品", eng: "Top Products", hint: "按产品名称",
    load: async ctx => (await ctx.agg("product_name", { top: ctx.compact ? 10 : 30 })).rows,
    chart: (T, rows, ctx) => hbar(T, cut(rows, ctx), ctx, "product_name", [92, 170]),
    click: (p, rows, ctx) => ctx.drill({ product_name: [cut(rows, ctx).slice().reverse()[p.dataIndex].product_name] }),
    table: rankTable("产品名称", "product_name"),
    stats: rows => [topShare(rows, "product_name"), { label: `Top ${rows.length} 合计`, value: fmt.money(sum(rows)), sub: `${fmt.int(sum(rows, "cnt"))} 个合同` }].filter(Boolean),
    analysis: { dim: "product_name", split: "" },
  };

  // ---------------- 报表项构成 ----------------
  M.report_item_share = {
    title: "报表项构成", eng: "Revenue Items", hint: "报表项名称二级",
    load: async ctx => (await ctx.agg("report_item_l2")).rows,
    chart(T, rows, ctx) {
      const cm = colorMap(ctx.O.report_item_l2, T), total = sum(rows), b = baseOption(T);
      return Object.assign(b, {
        legend: Object.assign(b.legend, { orient: "vertical", right: 0, top: "middle", itemWidth: 8, itemHeight: 8, itemGap: ctx.compact ? 6 : 12,
          textStyle: { color: T.text2, fontSize: fs(ctx) }, formatter: n => { const r = rows.find(x => x.report_item_l2 === n); return `${n}  ${fmt.pct(share(r ? r.amount : 0, total))}`; } }),
        tooltip: tip(T, { formatter: p => `${esc(p.name)}<br><b>${fmt.money(p.value)}</b>（${fmt.pct(p.value / total)}）` }),
        series: [{ type: "pie", radius: ["56%", "82%"], center: ["32%", "50%"], padAngle: 1.5, itemStyle: { borderRadius: 2 }, label: { show: false },
          data: rows.map(r => ({ name: r.report_item_l2, value: r.amount, itemStyle: { color: cm[r.report_item_l2] } })) }],
        graphic: [{ type: "text", left: "32%", top: "middle", style: { text: fmt.money(total), fill: T.text, fontSize: ctx.compact ? 12 : 20, fontWeight: 700, textAlign: "center", textVerticalAlign: "middle" } }],
      });
    },
    click: (p, rows, ctx) => ctx.drill({ report_item_l2: [p.name] }),
    table(rows) {
      const t = sum(rows);
      return { head: ["报表项名称二级", "报告金额", "合同数", "占比"], types: ["text", "money", "int", "pct"], rows: rows.map(r => [r.report_item_l2, r.amount, r.cnt, share(r.amount, t)]) };
    },
    stats: rows => rows.slice(0, 4).map(r => ({ label: r.report_item_l2, value: fmt.money(r.amount), sub: `占 ${fmt.pct(share(r.amount, sum(rows)))}` })),
    analysis: { dim: "report_item_l2", split: "product_seg" },
  };

  // ---------------- 合同金额分布 ----------------
  const BUCKETS = [[null, 5e5], [5e5, 1e6], [1e6, 5e6], [5e6, 1e7], [1e7, 5e7], [5e7, null]];
  M.amount_distribution = {
    title: "合同金额分布", eng: "Deal Size", hint: "少数大单贡献多数金额",
    load: async ctx => (await ctx.api("dist", ctx.F())).rows,
    chart(T, rows, ctx) {
      const tc = sum(rows, "cnt") || 1, ta = sum(rows) || 1, b = baseOption(T);
      return Object.assign(b, {
        grid: { left: 4, right: 4, top: ctx.compact ? 22 : 36, bottom: 0, containLabel: true },
        legend: Object.assign(b.legend, { top: 0, right: 0, itemWidth: 8, itemHeight: 8, textStyle: { color: T.text2, fontSize: fs(ctx) } }),
        tooltip: tip(T, { trigger: "axis", axisPointer: shadow,
          formatter: ps => { const r = rows[ps[0].dataIndex]; return `<b>${r.bucket}</b><br>合同 ${fmt.int(r.cnt)} 个（${fmt.pct(r.cnt / tc)}）<br>金额 ${fmt.money(r.amount)}（${fmt.pct(r.amount / ta)}）`; } }),
        xAxis: catAxis(T, { data: rows.map(r => r.bucket), axisLabel: { color: T.text2, fontSize: ctx.compact ? 9 : 12, interval: ctx.compact ? "auto" : 0, hideOverlap: true,
          formatter: (v, i) => (ctx.compact ? ["<50万", "50万+", "100万+", "500万+", "1000万+", "5000万+"][i] || v : v) } }),
        yAxis: valAxis(T, { splitNumber: 3, axisLabel: { color: T.text3, fontSize: fs(ctx), formatter: v => fmt.pct(v, 0) } }),
        series: [
          { name: "合同数", type: "bar", barMaxWidth: ctx.compact ? 10 : 24, barGap: "15%", data: rows.map(r => r.cnt / tc), itemStyle: { color: T.palette[1], borderRadius: [2, 2, 0, 0] } },
          { name: "金额", type: "bar", barMaxWidth: ctx.compact ? 10 : 24, data: rows.map(r => r.amount / ta), itemStyle: { color: T.palette[0], borderRadius: [2, 2, 0, 0] } },
        ],
      });
    },
    click: (p, rows, ctx) => { const b = BUCKETS[p.dataIndex]; ctx.drill({ amount_min: b[0] ?? "", amount_max: b[1] ? b[1] - 0.01 : "" }); },
    table(rows) {
      const tc = sum(rows, "cnt"), ta = sum(rows);
      return { head: ["金额区间", "合同数", "合同数占比", "报告金额", "金额占比"], types: ["text", "int", "pct", "money", "pct"],
        rows: rows.map(r => [r.bucket, r.cnt, share(r.cnt, tc), r.amount, share(r.amount, ta)]) };
    },
    stats(rows) {
      const big = rows.slice(3), tc = sum(rows, "cnt"), ta = sum(rows);
      return [{ label: "500 万以上大单", value: `${fmt.int(sum(big, "cnt"))} 个`, sub: `占合同数 ${fmt.pct(share(sum(big, "cnt"), tc))}` },
        { label: "大单金额占比", value: fmt.pct(share(sum(big), ta)), sub: fmt.money(sum(big)) }];
    },
    analysis: null,
  };

  // 大屏布局：3 行 × 12 栏，每行跨度之和为 12
  const LAYOUT = [
    ["trend_monthly", 4], ["bu_sunburst", 2], ["product_seg_stack", 3], ["report_item_share", 3],
    ["flow_sankey", 5], ["office_ranking", 3], ["office_product_heatmap", 4],
    ["industry_treemap", 2], ["bu_lv2_yoy", 2], ["customer_top10", 3], ["product_top10", 3], ["amount_distribution", 2],
  ];
  Object.entries(M).forEach(([id, m]) => { m.id = id; });

  XF.modules = {
    defs: M, layout: LAYOUT,
    order: ["kpi_overview", ...LAYOUT.map(x => x[0])],   // 二级页 ←/→ 切换顺序
    get: id => M[id],
    /** 首页与二级页共用的上下文：筛选、取数、下钻 */
    context({ filters, O, compact, state }) {
      const F = extra => Object.assign({}, filters, extra);
      const Fprev = extra => F(Object.assign({ period_from: shiftPeriod(filters.period_from, -12), period_to: shiftPeriod(filters.period_to, -12) }, extra));
      return {
        O, compact, state, F, Fprev, api: XF.api,
        agg: (dims, extra, prev) => XF.api("agg", (prev ? Fprev : F)(Object.assign({ dims }, extra))),
        drill: extra => { location.href = XF.detailURL(F(extra)); },
      };
    },
    url: (id, filters) => XF.salesURL("module.html?" + XF.toQuery(Object.assign({ id }, filters))),
  };
})();
