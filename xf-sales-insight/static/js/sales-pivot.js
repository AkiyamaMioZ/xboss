/* Display labels never serve as the identity of a synthetic category. */
XF.salesPivot = function salesPivot(raw, {dim, split, measure, top, ctype}) {
  const other = Symbol("folded"), single = Symbol("single");
  const limit = 7, scale = measure === "amount" ? 100 : 1;
  const value = row => Math.round(row[measure] * scale);
  const add = (map, key, n) => map.set(key, (map.get(key) || 0) + n);
  const rowTotals = new Map(), colTotals = new Map();
  let total = 0;
  for (const row of raw) {
    const n = value(row);
    add(rowTotals, row[dim], n);
    add(colTotals, split ? row[split] : single, n);
    total += n;
  }
  function axis(totals, max) {
    const keys = [...totals.keys()].sort((a,b) => totals.get(b) - totals.get(a));
    return max && keys.length > max ? [...keys.slice(0,max), other] : keys;
  }
  const rows = dim === "period" && ctype !== "pie" ? [...rowTotals.keys()].sort()
    : axis(rowTotals, ctype === "pie" ? limit - 1 : top);
  const cols = split ? axis(colTotals, colTotals.size > limit ? limit - 1 : 0) : [single];
  const cells = new Map(rows.map(k => [k,new Map()]));
  const sums = new Map(), byColumn = new Map(cols.map(k => [k,0]));
  for (const row of raw) {
    const r = cells.has(row[dim]) ? row[dim] : other;
    const key = split ? row[split] : single;
    const c = byColumn.has(key) ? key : other;
    const n = value(row);
    add(cells.get(r), c, n);
    add(sums, r, n);
    add(byColumn, c, n);
  }
  let folded = "其他（汇总）";
  while (rowTotals.has(folded) || colTotals.has(folded)) folded += "*";
  return {rows, cols, other, grand: total / scale,
    label: k => k === other ? folded : k,
    cell: (r,c) => (cells.get(r).get(c) || 0) / scale,
    rowTotal: r => (sums.get(r) || 0) / scale,
    colTotal: c => byColumn.get(c) / scale};
};
