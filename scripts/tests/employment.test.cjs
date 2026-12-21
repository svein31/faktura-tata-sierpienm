const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("../tax-fixtures.cjs");
const { statement } = require("../../src/lib/tax/statement");
const { employmentSnapshot, validateHistory } = require("../../src/lib/tax/employment");
const { getYearParams } = require("../../src/lib/tax/constants");
const { draXml } = require("../../src/lib/tax/dra");
const { annualXml } = require("../../src/lib/tax/pit-annual");
const { XMLParser } = require("fast-xml-parser");
const period = "2026-11";
const defaultJob = { from: "2026-11-01", to: "", gross: 4806, basis: 4806 };
const history = (patch = {}) => ({ jobs: [{ ...defaultJob, ...patch }], payroll: [] });
function calc(h = history(), params = {}, month = period, sales = []) {
  const { o, dra, annual } = fixture(params.mode, params.scheme);
  o.book.period = month;
  o.book.sheet.params = getYearParams(+month.slice(0, 4));
  o.book.entries = sales.map(([date, amount], i) => ({
    ...o.book.entries[0],
    id: String(i),
    date,
    amount,
    pln: amount,
  }));
  o.scenario.paid.forEach((m) => {
    m.social = m.health = m.fund = 0;
  });
  Object.assign(o.scenario, { previous: 0, advances: 0 }, params);
  if (h) o.book.employment = employmentSnapshot(h, month, 1, true);
  return { o, dra, annual, ...statement(o.book, o.scenario) };
}
test("JDG unchanged outside a job, salary never becomes business income", () => {
  const a = calc(null),
    b = calc(history({ from: "2026-12-01" }));
  assert.deepEqual(a.result, b.result);
  assert.equal(a.result.zusTotal, 2359.3);
  assert.equal(calc().revenueYtd, 0);
  assert.equal(calc().result.zusTotal, 432.54);
});
test("guarantee and equivalent monthly assessment are independent alternatives", () => {
  for (const [gross, basis, expected] of [
    [4806, 1800, 0],
    [3000, 4806, 0],
    [4806.01, 4806.01, 0],
    [4805.99, 4805.99, 1926.76],
    [0, 3000, 1926.76],
  ]) {
    const x = calc(history({ gross, basis }));
    assert.equal(x.social, expected);
    assert.equal(x.health, 432.54);
  }
});
test("threshold changes by year, coverage and health use independent statutory clocks", () => {
  const h = history({ from: "2025-01-01", gross: 4806, basis: 4806 });
  assert.equal(calc(h, {}, "2025-11").social, 0);
  assert.equal(calc(h, {}, "2026-01").health, 314.96);
  assert.equal(calc(h, {}, "2027-01").result, null);
  const next = calc(h, { resumedSickness: false }, "2027-01");
  assert.equal(next.result.zusSocialBase, 6019.8);
  assert.equal(next.health, 432.54);
});
test("entry mid-month prorates minimum in one step and retains FP and full health", () => {
  const { result: r } = calc(history({ from: "2026-11-16" }));
  assert.equal(r.zusSocialBase, 2826);
  assert.equal(r.zusLabourFund, 69.24);
  assert.equal(r.zusHealth, 432.54);
  assert.equal(r.zusSickness, 69.24);
  const end = calc(history({ from: "2026-10-31" }), {}, "2026-10");
  assert.equal(end.result.zusSocialBase, 5469.68);
  const feb = calc(history({ from: "2026-02-02" }), {}, "2026-02");
  assert.equal(feb.result.zusSocialBase, 201.86);
});
test("end inclusive, no automatic sickness re-enrolment, no full month FP loss", () => {
  const h = history({ to: "2026-11-15" });
  assert.equal(calc(h).total, null);
  const a = calc(h, { resumedSickness: false }).result;
  assert.equal(a.zusSocialBase, 2826);
  assert.equal(a.zusSickness, 0);
  assert.equal(a.zusLabourFund, 69.24);
  assert.equal(calc(h, { resumedSickness: true }).result.zusSickness, 69.24);
  assert.equal(calc(h, { resumedSickness: false }, "2026-12").result.zusSocialBase, 5652);
  assert.equal(calc(history({ to: "2026-11-30" })).social, 0);
});
test("multiple gaps never double count, changes to sickness within month stop results", () => {
  const h = history({ from: "2026-11-03", to: "2026-11-10" });
  h.jobs.push({ ...defaultJob, from: "2026-11-20" });
  assert.equal(calc(h, { resumedSickness: false }).result, null);
  assert.equal(calc(h, { resumedSickness: true }).result.zusSocialBase, 2072.4);
});
test("FP uses aggregate full-month bases, honors individual exemption", () => {
  const h = (n) => history({ gross: n, basis: n });
  const s = { scheme: "preferential" };
  assert.equal(calc(h(3364.2), s).result.zusLabourFund, 35.32);
  assert.equal(calc(h(3364.19), s).result.zusLabourFund, 0);
  assert.equal(calc(h(3364.2), { ...s, fund: false }).result.zusLabourFund, 0);
  assert.equal(calc(h(3500), { scheme: "maly_zus_plus", customBase: 1800 }).total, null);
});
test("low-revenue lump sum requires payroll proof and applies both inclusive limits", () => {
  const run = (actual, revenue, confirm = revenue) => {
    const h = history();
    if (actual !== null) h.payroll.push({ month: period, actual, revenue: confirm, partial: "" });
    return calc(h, { mode: "ryczalt" }, period, [["2026-11-12", revenue]]);
  };
  assert.equal(run(null, 100).total, null);
  assert.equal(run(4806, 2403).health, 0);
  assert.equal(run(4806, 2403).result.zusHealthBase, 5537.18);
  assert.ok(run(4806.01, 2403).health > 0);
  assert.ok(run(4806, 2403.01).health > 0);
  assert.equal(run(4806, 123, 122).total, null);
  const x = run(4806, 1000);
  assert.throws(() => draXml(x.o, x.dra), /ePłatniku/);
  x.o.book.scans = 1;
  assert.equal(statement(x.o.book, x.o.scenario).total, null);
  x.o.book.scans = 0;
  x.o.book.entries[0].pln = 3500;
  assert.ok(statement(x.o.book, x.o.scenario).health > 0);
  assert.match(draXml(x.o, x.dra), /<p13>3500.00<\/p13>/);
});
test("exclude exempt months' contributions and sales for health only, reflect in DRA", () => {
  const h = history();
  h.payroll.push({ month: period, actual: 4806, revenue: 2403, partial: "" });
  const x = calc(h, { mode: "ryczalt" }, "2026-12", [
    ["2026-11-05", 2403],
    ["2026-12-03", 60000],
  ]);
  x.o.scenario.paid[10].social = 1000;
  const r = statement(x.o.book, x.o.scenario);
  assert.equal(r.healthRevenue, 60000);
  assert.equal(r.result.revenueYtd, 62403);
  assert.equal(r.result.zusSocialDeductedYtd, 1000);
  assert.equal(r.health, 498.35);
  assert.match(draXml(x.o, x.dra), /<p13>60000.00<\/p13>/);
});
test("partial low-revenue month requires explicit determination", () => {
  const h = history({ from: "2026-11-02" });
  const p = { month: period, actual: 4500, revenue: 0, partial: "" };
  h.payroll.push(p);
  const flat = { mode: "ryczalt" };
  assert.equal(calc(h, flat).total, null);
  p.partial = "due";
  assert.ok(calc(h, flat).health > 0);
  p.partial = "exempt";
  assert.equal(calc(h, flat).health, 0);
});
test("full-month health-only DRA preserves insurance title, guards changes and scale PIT", () => {
  const x = calc();
  const xml = new XMLParser({ parseTagValue: false }).parse(draXml(x.o, x.dra)).KEDU.ZUSDRA;
  assert.equal(xml.X.p1.p1, "0510");
  assert.equal(xml.X.p2, "0.00");
  assert.equal(xml.IV, undefined);
  assert.equal(xml.VII, undefined);
  assert.equal(xml.IX.p2, "432.54");
  assert.throws(() => draXml(x.o, { ...x.dra, title: "054000" }));
  const y = calc(history({ from: "2026-11-15" }));
  assert.throws(() => draXml(y.o, y.dra), /ePłatniku/);
  const z = calc(history({ to: "2026-11-30" }), { resumedSickness: false }, "2026-12");
  assert.throws(() => annualXml(z.o, z.annual), /PIT-11/);
});
test("invalid dates, duplicate periods, untrusted fields and unsafe options fail closed", () => {
  for (const item of [
    null,
    history({ to: "2026-11-31" }),
    history({ to: "2026-10-03" }),
    history({ gross: -1 }),
    history({ gross: 1.999 }),
    history({ ownerId: "bad" }),
    { jobs: [defaultJob, defaultJob], payroll: [] },
  ]) {
    assert.ok(validateHistory(item));
    assert.throws(() => employmentSnapshot(item, period, 1, true));
  }
  for (const s of [{ scheme: "none" }, { holiday: true }, { editingJob: true }])
    assert.equal(calc(history(), s).result, null);
  assert.equal(calc(history(), { mode: "cit" }).social, 0);
  assert.equal(employmentSnapshot(history(), period, 1, false).history, undefined);
});
