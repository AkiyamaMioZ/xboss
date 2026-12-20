/* 人才盘点只使用已填绩效与已确认的潜力分。缺项保留为空，人口统计字段仅用于结构分析。 */
(function () {
  "use strict";

  const GRADE_POINTS = { A: 100, "B+": 75, B: 50, C: 25, D: 0 };
  const DECAY = 0.7;              // 每往前一期，权重 ×0.7
  const PERF_CUTS = [45, 70];     // 绩效：<45 低，45~70 中，≥70 高（≈ 近期以 B+ 及以上为主才算“高”）
  const POT_CUTS = [42, 70];      // 潜力：<42 低，42~70 中，≥70 高（演示数据下 7/8/9 格约占 27%）

  /** 绩效分：periods 为 meta.perf_periods（任意顺序），返回 {score, n} 或 null（无任何绩效） */
  function perfScore(p, periods) {
    const sorted = periods.slice().sort((a, b) => b.order - a.order);
    let w = 1, sw = 0, s = 0, n = 0;
    for (const per of sorted) {
      const g = p[per.key];
      if (Object.hasOwn(GRADE_POINTS, g)) { s += GRADE_POINTS[g] * w; sw += w; n++; }
      w *= DECAY;
    }
    return n ? { score: s / sw, n } : null;
  }

  const potentialScore = p => Number.isFinite(p.potential) ? p.potential : null;

  const level = (score, cuts) => (score == null ? null : score >= cuts[1] ? 2 : score >= cuts[0] ? 1 : 0);

  // 格子编号只用于联动名单，横轴与纵轴的档位可在口径说明中查看。
  const BOXES = {
    "22": { no: 9, name: "高绩效 · 高潜力", tier: "top", act: "了解下一阶段的发展意愿" },
    "21": { no: 8, name: "中绩效 · 高潜力", tier: "top", act: "核对目标与资源配置" },
    "12": { no: 7, name: "高绩效 · 中潜力", tier: "top", act: "复盘可复制的经验" },
    "20": { no: 6, name: "低绩效 · 高潜力", tier: "mid", act: "了解项目和岗位障碍" },
    "11": { no: 5, name: "中绩效 · 中潜力", tier: "mid", act: "结合项目讨论成长方向" },
    "02": { no: 4, name: "高绩效 · 低潜力", tier: "mid", act: "核对评价依据和时点" },
    "10": { no: 3, name: "低绩效 · 中潜力", tier: "low", act: "复查阶段目标和实际条件" },
    "01": { no: 2, name: "中绩效 · 低潜力", tier: "low", act: "了解岗位支持需要" },
    "00": { no: 1, name: "低绩效 · 低潜力", tier: "low", act: "与本人核对工作情况" },
  };
  const TIERS = { top: "7–9 格", mid: "4–6 格", low: "1–3 格" };

  function assess(people, meta) {
    const potReady = people.some(p => p.emp_type === "正式" && potentialScore(p) != null);
    const rows = people.map(p => {
      const r = Object.assign({}, p, { _perf: null, _pot: null, _box: null, _why: "" });
      if (p.emp_type !== "正式") { r._why = "合作人员"; return r; }
      const ps = perfScore(p, meta.perf_periods);
      r._perf = ps ? ps.score : null;
      r._perfN = ps ? ps.n : 0;
      r._pot = potentialScore(p);
      if (r._perf == null) r._why = "暂无绩效结果";
      else if (r._pot == null) r._why = "待补潜力评价";
      else r._box = `${level(r._pot, POT_CUTS)}${level(r._perf, PERF_CUTS)}`;
      return r;
    });
    return { rows, potReady };
  }

  // ---------- 表格单元格渲染（人才盘点名单 / 人员盘点表共用；返回 HTML 字符串） ----------
  const esc = v => XF.esc(v);
  const view = {
    grade: g => (g ? `<span class="pg ${esc(g).replace("+", "p")}">${esc(g)}</span>` : `<span class="muted">-</span>`),
    score: v => (v == null ? `<span class="muted">-</span>` : `<span class="score">${v.toFixed(0)}<i style="--w:${v}%"></i></span>`),
    box: k => { if (!k) return `<span class="muted">-</span>`; const b = BOXES[k]; return `<span class="box-tag ${b.tier}"><b>#${b.no}</b>${b.name}</span>`; },
    boxText: k => (k ? `#${BOXES[k].no} ${BOXES[k].name}` : ""),
    gradeKey: g => (g in GRADE_POINTS ? GRADE_POINTS[g] : -1),
    boxKey: k => (k ? BOXES[k].no : -1),
  };

  HR.talent = { view, GRADE_POINTS, DECAY, PERF_CUTS, POT_CUTS, BOXES, TIERS, perfScore, potentialScore, level, assess };
})();
