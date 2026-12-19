require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { defaults, statement, pitDraft } = require("../../src/lib/tax/statement.ts");
const { calculateTaxes } = require("../../src/lib/tax/calculator.ts");
const { checked } = require("../../src/lib/tax/filing-data.ts");
const { getYearParams, adjacentPeriod, isForecastPeriod } = require("../../src/lib/tax/constants.ts");
const { publicRates } = require("../../src/lib/tax/zus-public.ts");
const { remainingCash } = require("../../src/lib/tax/reserve.ts");
const book = (period = "2027-02") => ({
  company: "Test", scans: 0, entries: [], period, sheet: { status: "statutory", params: getYearParams(2027) },
});
const calc = (options = {}, period) => statement(book(period), { ...defaults(), ...options });

test("Periods are bounded, cross December correctly and never borrow another year's rates", () => {
  for (const p of ["2024-12", "2028-01", "2027-13", "2027-00", "2027-1", "2027-02-01"]) {
    assert.equal(isForecastPeriod(p), false);
    assert.equal(adjacentPeriod(p, 1), null);
  }
  assert.equal(adjacentPeriod("2025-01", -1), null);
  assert.equal(adjacentPeriod("2026-12", 1), "2027-01");
  assert.equal(adjacentPeriod("2027-01", -1), "2026-12");
  assert.equal(adjacentPeriod("2027-12", 1), null);
  assert.throws(() => getYearParams(2028), RangeError);
  assert.throws(() => calc({}, "2026-12"), RangeError);
  assert.throws(() => calculateTaxes({year: 2027, month: 3, params: getYearParams(2026)}), /Rok stawek/);
});

test("2027 statutory bases, January transition and voluntary insurance", async () => {
  const { status, params } = await publicRates(2027);
  assert.equal(status, "statutory");
  assert.equal(params.annualPensionCap, 300990);
  assert.equal(params.linearHealthDeductionLimit, 15100);
  assert.equal(calc().social, 2052.15);
  assert.equal(calc({ scheme: "preferential" }).social, 469.85);
  assert.equal(calc({ scheme: "ulga_na_start" }).social, 0);
  assert.equal(calc({ scheme: "maly_zus_plus", customBase: 1484 }).issues.length, 1);
  assert.equal(calc({ scheme: "maly_zus_plus", customBase: 1485 }).issues.length, 0);
  for (const mode of ["skala", "liniowy"]) {
    assert.match(calc({ mode }, "2027-01").issues[0], /grudzień/);
    const jan = calc({mode, previous: 0}, "2027-01");
    assert.equal(jan.health, 432.54);
    assert.equal(jan.issues.length, 0);
    assert.equal(calc({ mode }).health, 445.50);
    assert.equal(calc({ mode }).total, 2497.65);
  }
  assert.equal(calc({mode:"liniowy", previous: 20000}).health, 980);
  assert.equal(calc({mode:"skala", previous: 20000}).health, 1800);
  assert.equal(calc({mode:"cit"}).social, 0);
  assert.equal(calc({mode:"cit"}).health, 0);
});

test("Missing GUS prevents a misleading total and draft but keeps sales and VAT visible", () => {
  const ledger = book();
  ledger.entries.push({sale:true, date:"2027-02-01", status:"accepted", id:"1", pln:200, vatMonth:ledger.period, vat:46});
  const scenario = { ...defaults(), mode: "ryczalt" };
  const partial = statement(ledger, scenario);
  assert.match(partial.issues[0], /GUS/);
  assert.equal(partial.health, null);
  assert.equal(partial.total, null);
  assert.equal(partial.revenueNet, 200);
  assert.equal(partial.vatBalance, 46);
  assert.throws(() => pitDraft(ledger, scenario), /Sprawdź dane/);
  assert.equal(statement(ledger, {...scenario, scheme:"none"}).total, 63);
  assert.equal(statement(ledger, defaults()).total, 2543.65);
  assert.throws(() => calculateTaxes({year:2027, month:2, taxationForm:"ryczalt", zusScheme:"full"}), /GUS/);
  assert.throws(() => checked({book: book("2027-12"), confirmed: true, today: "2028-01-02"}), /2026/);
});

test("Local balance in grosze accepts a deficit and rejects invalid or negative expenses", () => {
  assert.equal(remainingCash("2500,15","2.50",2497.65),0);
  assert.equal(remainingCash("2500","",2497.65),2.35);
  assert.equal(remainingCash("-10,1","3",9.99),-23.09);
  for (const raw of ["", "0.001", "1e9", "2,5.1", "1 000,00", "13zł", "10000000000"]) {
    assert.equal(remainingCash(raw,"",1),null);
  }
  assert.equal(remainingCash("100","-50",1),null);
  assert.equal(remainingCash("100","",Infinity),null);
});
