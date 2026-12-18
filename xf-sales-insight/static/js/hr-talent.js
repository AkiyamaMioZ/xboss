/* 人才盘点九宫格：评分与分格算法（纯函数，无 DOM 依赖，便于单独调整和复核）。
 *
 *   横轴 绩效（能力）：近几期绩效等级 → 0~100 分，越新的期次权重越高
 *   纵轴 潜力        ：综合年龄、学历、司龄等 → 0~100 分（potentialScore）
 *   两个分数各按阈值切成 低 / 中 / 高 三档，组合成 9 个格子。
 *
 * 阈值用绝对分数而不是“前 30% / 后 20%”这类相对排名：同一个人的格子不会因为筛选范围变化而跳动。
 * 待专业能力认证数据全员覆盖后，可在 perfScore 中加入认证结果（见会议纪要“后续迭代计划”）。
 */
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
      if (g in GRADE_POINTS) { s += GRADE_POINTS[g] * w; sw += w; n++; }
      w *= DECAY;
    }
    return n ? { score: s / sw, n } : null;
  }

  /**
   * 潜力分（纵轴）。会议结论：不能只看年龄（高学历毕业晚），也不能只看司龄（司龄短但能力突出的人会被低估），
   * 需要综合年龄、学历、司龄等维度。
   *
   * @param p 一名正式员工，可用字段：
   *          age 年龄(整数)  edu "博士"|"硕士"|"本科"|"大专及以下"  tenure 司龄(年, 小数)
   *          work_years 工龄(年)  grade 个人职级(13~22)  recruit_type "校招"|"社招"
   *          mlt_eval 中长期评价 "前30%"|"后20%"|null   eval_3y 3年评估 同上
   *          以上任意字段都可能为 null
   * @returns 0~100 的分数；返回 null 表示数据不足、不进入九宫格
   */
  function potentialScore(p) {
    const parts = potentialParts(p);
    if (!parts) return null;
    return POT_PARTS.reduce((s, [k, , w]) => s + parts[k] * w, 0);
  }

  // 潜力 = 四个分项（各 0~100）的加权和
  const POT_PARTS = [
    ["youth", "职业年轻度", 0.35],   // 用工龄而非年龄：博士晚毕业 5~6 年不扣分
    ["growth", "成长速度", 0.35],    // 职级高于“同学历同工龄应有水平”多少：司龄短但成长快的人在这里体现
    ["edu", "学历", 0.15],
    ["longterm", "中长期评价", 0.15], // 含价值观/履职能力；权重压低，避免和横轴绩效重复计算
  ];
  const EDU_START = { 博士: 28, 硕士: 25, 本科: 22, 大专及以下: 21 };   // 无工龄时用“年龄 - 典型毕业年龄”估算
  const EDU_POINTS = { 博士: 100, 硕士: 80, 本科: 60, 大专及以下: 35 };
  // 职级成长基准：同学历入职起点 + 每年工龄约 0.3 级。按演示数据校准，接入真实数据后应按实际职级曲线重新标定
  const GROWTH = { base: 13, eduBonus: { 博士: 1.2, 硕士: 0.5 }, perYear: 0.3, pointsPerGrade: 20 };
  const EVAL_POINTS = { "前30%": 100, "后20%": 0 };   // 中长期评价只有两档，其余视为中间（50）
  const clamp = v => Math.max(0, Math.min(100, v));

  /** 潜力分项明细（便于解释“为什么是这个格子”）；年龄与工龄都缺失时返回 null */
  function potentialParts(p) {
    const career = p.work_years != null ? p.work_years
      : p.age != null ? p.age - (EDU_START[p.edu] ?? 22) : null;
    if (career == null) return null;
    const expected = GROWTH.base + (GROWTH.eduBonus[p.edu] || 0) + GROWTH.perYear * Math.max(0, career);
    const evals = [EVAL_POINTS[p.mlt_eval] ?? 50];
    if ((p.tenure || 0) >= 3) evals.push(EVAL_POINTS[p.eval_3y] ?? 50);  // 3 年评估只对司龄满 3 年的人有意义
    return {
      youth: clamp(100 - (Math.max(0, career) - 3) * 100 / 22),   // 工龄 ≤3 年满分，25 年归零
      growth: p.grade != null ? clamp(50 + (p.grade - expected) * GROWTH.pointsPerGrade) : 50,
      edu: EDU_POINTS[p.edu] ?? 50,
      longterm: evals.reduce((a, b) => a + b, 0) / evals.length,
    };
  }

  const level = (score, cuts) => (score == null ? null : score >= cuts[1] ? 2 : score >= cuts[0] ? 1 : 0);

  // 键 = 潜力档 + 绩效档（2 高 / 1 中 / 0 低）；no 为常用的 1~9 编号（9 最优）
  const BOXES = {
    "22": { no: 9, name: "超级明星", tier: "top", act: "重点培养、加速晋升，纳入继任计划" },
    "21": { no: 8, name: "明日之星", tier: "top", act: "给挑战性任务和导师辅导，加速转化为业绩" },
    "12": { no: 7, name: "绩效之星", tier: "top", act: "保留激励，拓宽能力边界" },
    "20": { no: 6, name: "潜力待发", tier: "mid", act: "排查绩效障碍，检视岗位匹配度" },
    "11": { no: 5, name: "中坚力量", tier: "mid", act: "稳定培养，定向提升关键能力" },
    "02": { no: 4, name: "熟练骨干", tier: "mid", act: "发挥专业经验，推动能力外溢、横向激活" },
    "10": { no: 3, name: "待提升", tier: "low", act: "明确改进目标，加强辅导" },
    "01": { no: 2, name: "基本胜任", tier: "low", act: "稳定在岗，补齐技能短板" },
    "00": { no: 1, name: "待改进", tier: "low", act: "制定绩效改进计划，必要时调岗" },
  };
  const TIERS = { top: "高潜储备", mid: "稳定发展", low: "关注改进" };

  /**
   * 对人员清单逐个打分分格。返回 {rows, potReady}：
   *   rows[i]._perf / _pot  分数（可能为 null）   rows[i]._box  BOXES 的键或 null
   *   rows[i]._why          未进入九宫格的原因
   *   potReady              potentialScore 是否已实现（未实现时所有人 _pot 为 null）
   */
  function assess(people, meta) {
    let potReady = true;
    const rows = people.map(p => {
      const r = Object.assign({}, p, { _perf: null, _pot: null, _box: null, _why: "" });
      if (p.emp_type !== "正式") { r._why = "合作人员"; return r; }
      const ps = perfScore(p, meta.perf_periods);
      r._perf = ps ? ps.score : null;
      r._perfN = ps ? ps.n : 0;
      let pot;
      try { pot = potentialScore(p); } catch (e) { pot = undefined; console.error("potentialScore 出错", e); }
      if (pot === undefined) potReady = false;
      r._pot = typeof pot === "number" && isFinite(pot) ? Math.max(0, Math.min(100, pot)) : null;
      if (r._perf == null) r._why = "暂无绩效结果";
      else if (r._pot == null) r._why = potReady ? "潜力数据不足" : "潜力算法未实现";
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

  HR.talent = { view, GRADE_POINTS, DECAY, PERF_CUTS, POT_CUTS, POT_PARTS, BOXES, TIERS, perfScore, potentialScore, potentialParts, level, assess };
})();
