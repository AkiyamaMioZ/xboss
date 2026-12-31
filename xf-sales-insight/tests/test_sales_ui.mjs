import test from "node:test";
import assert from "node:assert/strict";

globalThis.XF = { fmt: { pct: v => v == null ? "-" : (100*v).toFixed(1)+"%", money: String } };
await import("../static/js/sales-pivot.js");
await import("../static/js/modules.js");

const options = {dim:"unit", split:"", top:10, measure:"amount", ctype:"bar"};
const raw = Array.from({length:11}, (_, i) => ({
  unit:i ? "部"+i : "其他", item:i ? "类"+i : "其他", amount:i ? 10 : 100, cnt:1
}));

test("a real 其他 remains a separate drillable row alongside a folded tail", () => {
  const s = XF.salesPivot(raw, options);
  assert.equal(s.grand, 200);
  assert.equal(s.rowTotal("其他"), 100);
  assert.equal(s.rowTotal(s.other), 10);
  assert.equal(new Set(s.rows.map(s.label)).size, s.rows.length);
});

test("row, column, total and chart agree under any fold and measure", () => {
  for (const top of [0, 1, 10]) for (const measure of ["cnt","amount"]) for (const ctype of ["pie","bar"]) {
    const data = [...raw, {unit:"其他（汇总）", item:"_", amount:-1.21, cnt:1}];
    const s = XF.salesPivot(data, {...options, top, split:"item", measure, ctype});
    assert.equal(s.grand, measure === "cnt" ? 12 : 198.79);
    assert.equal(new Set(s.cols.map(s.label)).size, s.cols.length);
    for (const [items, total] of [[s.cols, s.colTotal], [s.rows, s.rowTotal]]) {
      assert.equal(items.reduce((sum,k) => sum + Math.round(total(k)*100), 0), Math.round(s.grand*100));
    }
  }
});

test("distinct coordinates containing separators cannot collide, even with cents", () => {
  const s = XF.salesPivot([{unit:"甲\x01乙",item:"丙",amount:.1},{unit:"甲",item:"乙\x01丙",amount:.2}],
                          {...options,split:"item"});
  assert.equal(s.grand,.3);
  assert.equal(s.cell("甲","乙\x01丙"),.2);
});

test("unit chart, comparison table and summary render server rates including exits", async () => {
  const m = XF.modules.get("bu_lv2_yoy");
  const data = await m.load({api: path => {
    assert.equal(path, "unit_yoy");
    return {current:110,previous:1000,rate:-.89,
            rows:[{k:"乙",cur:0,prev:900,g:-1,prior_only:true},{k:"甲",cur:110,prev:100,g:.1}]};
  }, F:()=>({})});
  assert.match(m.stats(data)[0].value, /▼ 89.0%/);
  assert.equal(m.table(data).rows.length,2);
  const missing = {...data,previous:null,rate:null,rows:[{k:"新部",cur:110,prev:null,g:null}]};
  assert.equal(m.stats(missing).length,1);
  assert.equal(m.table(missing).rows[0][3],null);
});
