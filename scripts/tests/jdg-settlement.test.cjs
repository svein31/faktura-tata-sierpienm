require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { defaults, statement, pitDraft } = require("../../src/lib/tax/statement.ts");
const { makeLedger } = require("../../src/lib/tax/ledger.ts");
const { getYearParams } = require("../../src/lib/tax/constants.ts");
const { parsePayments } = require("../../src/lib/tax/payments.ts");
const { readPublicRates } = require("../../src/lib/tax/zus-public.ts");
const entry = (amount, sale = true, date = "2026-03-05", extra = {}) => ({
  id: "d",
  source: "KSeF",
  supplier: "Zakład",
  number: "A1",
  sale,
  date,
  currency: "PLN",
  amount,
  pln: amount,
  gross: amount,
  status: "accepted",
  vatMonth: date.slice(0, 7),
  vat: 0,
  ...extra,
});
const book = (entries = [], period = "2026-03") => ({
  entries,
  period,
  company: "Firma",
  scans: 0,
  sheet: { status: "confirmed", params: getYearParams(Number(period.slice(0, 4))) },
});
const calc = (entries = [], options = {}, period) => statement(book(entries, period), { ...defaults(), ...options });
test("ZUS 2026: full, optional sickness, preference, start, holiday and custom base", () => {
  assert.equal(calc().social, 1926.76);
  assert.equal(calc([], { sickness: false }).social, 1788.29);
  assert.equal(calc([], { scheme: "preferential" }).social, 456.18);
  assert.equal(calc([], { scheme: "maly_zus_plus", customBase: 1441.8 }).social, 456.18);
  assert.ok(calc([], { scheme: "maly_zus_plus" }).issues.length);
  for (const options of [{ scheme: "ulga_na_start" }, { holiday: true }]) {
    assert.equal(calc([], options).social, 0);
    assert.equal(calc([], options).health, 432.54);
  }
  assert.equal(calc([], { scheme: "none" }).health, 0);
});
test("January minimum belongs to the preceding contribution year", () => {
  for (const mode of ["skala", "liniowy"]) {
    for (const [month, min] of [
      ["2025-01", 381.78],
      ["2025-02", 314.96],
      ["2026-01", 314.96],
      ["2026-02", 432.54],
    ]) {
      assert.equal(calc([], { mode, previous: 0 }, month).health, min);
    }
  }
  assert.throws(() => pitDraft(book([], "2026-01"), defaults()));
});
test("scale thresholds and optional deferral do not zero the annual tax", () => {
  assert.equal(calc([entry(30000)]).incomeTax, 0);
  assert.equal(calc([entry(120000)]).incomeTax, 10800);
  assert.equal(calc([entry(121000)]).incomeTax, 11120);
  assert.equal(calc([entry(35000)]).incomeTax, 600);
  const x = calc([entry(35000)], { defer: true });
  assert.equal(x.incomeTax, 0);
  assert.equal(x.result.pitTaxYtd, 600);
});
test("health uses prior income after losses, paid social and FP, never the current invoice", () => {
  const paid = defaults().paid;
  paid[1] = { social: 800, health: 600, fund: 200 };
  const rows = [entry(2000, false, "2026-01-03"), entry(13000, true, "2026-02-02"), entry(95000)];
  assert.equal(calc(rows, { paid }).health, 900);
  assert.equal(calc(rows, { mode: "liniowy", paid }).health, 490);
  assert.equal(calc(rows, { paid }).result.zusHealthDeductedYtd, 0);
  assert.equal(calc(rows).result.zusSocialDeductedYtd, 0);
});
test("linear caps, payments and annual loss", () => {
  const paid = defaults().paid;
  paid[0] = { social: 1000, health: 20000, fund: 100 };
  const result = calc([entry(100000), entry(10000, false)], { paid, mode: "liniowy", advances: 2000 });
  assert.equal(result.result.zusHealthDeductedYtd, 14100);
  assert.equal(result.incomeTax, 12212);
  assert.equal(calc([entry(850, false)], { paid }).result.zusSocialDeductedYtd, 0);
  assert.equal(
    calc([entry(150000, true, "2025-02-10")], { paid, mode: "liniowy" }, "2025-12").result.zusHealthDeductedYtd,
    12900,
  );
});
test("ryczalt health threshold at both boundaries, after payments", () => {
  const mode = "ryczalt";
  for (const [revenue, health] of [
    [60000, 498.35],
    [60000.01, 830.58],
    [300000, 830.58],
    [300000.01, 1495.04],
  ])
    assert.equal(calc([entry(revenue)], { mode }).health, health);
  const paid = defaults().paid;
  paid[0].social = 1;
  assert.equal(calc([entry(60001)], { paid, mode }).health, 498.35);
});
test("monthly flat tax excludes costs, carries unused deductions, no 1000 deferral", () => {
  const paid = defaults().paid;
  paid[1] = { social: 500, health: 400, fund: 100 };
  const r = calc([entry(6000), entry(50000, false), entry(200, true, "2026-02-03")], {
    mode: "ryczalt",
    paid,
    rate: 10,
    defer: true,
    advances: 350,
  });
  assert.equal(r.incomeTax, 550);
  assert.equal(r.result.pitBase, 5500);
  assert.equal(r.result.zusHealthDeductedYtd, 200);
});
test("unapproved, rejected, duplicate and foreign costs, VAT and PLN", async () => {
  const purchase = entry(100, false, undefined, { reference: "abc-123", nip: "PL1234567890", vat: 23 });
  const docs = [
    { ...purchase, id: "ocr", source: "OCR", reference: null, nip: "1234567890", supplier: "Inny zapis" },
    { ...purchase, id: "another", reference: "ABC123", source: "Wydatek", number: "Z" },
    purchase,
    ...["pending", "rejected"].map((status, i) => ({
      ...purchase,
      reference: null,
      status,
      id: status,
      number: "X" + i,
    })),
    { ...purchase, id: "fx", currency: "EUR", number: "F1", source: "OCR", reference: null, vat: 0 },
  ];
  const rows = await makeLedger(docs, async () => ({ date: "2026-03-04", table: "A", rate: 4.271 }));
  const r = calc(rows);
  assert.equal(r.costsNet, 527.1);
  assert.equal(r.duplicates, 2);
  assert.equal(r.vatBalance, -23);
  assert.throws(() => pitDraft(book(rows), defaults()));
  const unavailable = await makeLedger([docs.at(-1)], async () => null);
  assert.equal(unavailable[0].pln, null);
  assert.throws(() => pitDraft(book(unavailable), defaults()));
});
test("KSeF pending cannot be bypassed with a copy and conflicts block the draft", async () => {
  const original = entry(100, false, undefined, { status: "pending" });
  const rows = await makeLedger(
    [original, { ...original, id: "b", source: "OCR", status: "accepted" }],
    async () => null,
  );
  assert.equal(calc(rows).costsNet, 0);
  const bad = await makeLedger([entry(200, false), entry(201, false, undefined, { id: "e" })], async () => null);
  assert.ok(bad.some((x) => x.status === "conflict"));
  assert.throws(() => pitDraft(book(bad), defaults()));
});
test("paid CSV accepts Polish amounts and dates, excludes other periods and rejects duplicates", () => {
  const csv =
    'Data wpłaty;Kwota wpłaty;FUS;FUZ;FP i FS oraz FGŚP\n01.01.2026;2000;"1 000,50";900;99,50\n2026-04-04;500;300;100;100';
  const x = parsePayments(csv, "2026-03");
  assert.deepEqual(x.paid[0], { social: 1000.5, health: 900, fund: 99.5 });
  assert.equal(x.skipped, 1);
  for (const invalid of [
    csv + "\n" + csv.split("\n")[1],
    csv.replace("01.01", "31.02"),
    csv.replace("900", "-1"),
    csv.replace("FUS", "Kwota"),
  ])
    assert.throws(() => parsePayments(invalid, "2026-03"));
});
test("draft type, explicit special document amounts, no export after a ZUS change", () => {
  const b = book([entry(100, false, undefined, { review: "Środek trwały" })], "2026-12");
  assert.throws(() => pitDraft(b, defaults()));
  for (const [mode, form] of [
    ["skala", "PIT-36"],
    ["liniowy", "PIT-36L"],
    ["ryczalt", "PIT-28"],
  ]) {
    const draft = pitDraft(b, { ...defaults(), mode, overrides: { d: 20 } });
    assert.equal(draft.form, form);
    assert.equal(draft.rows[5][1], 20);
  }
  b.sheet.status = "changed";
  assert.throws(() => pitDraft(b, { ...defaults(), mode: "ryczalt" }));
});
test("ZUS parser rejects missing, stale or inconsistent tables", () => {
  const html =
    "Składki za styczeń – grudzień 2026 roku Podstawa wymiaru 5&nbsp;652 zł 19,52% 8% 1,67% 2,45% 1926,76 zł Podstawa wymiaru 1441,80 zł 456,18 zł 9 228,64 zł (100% przeciętnego miesięcznego wynagrodzenia) 60 000 zł 300 000 zł 498,35 zł 830,58 zł 1 495,04 zł 314,96 zł 432,54 zł 4 806 zł";
  assert.equal(readPublicRates(html).socialBaseFull, 5652);
  for (const fragment of [
    "",
    html.replace("2026", "2027"),
    html.replace("652", "653"),
    html.replace("432,54", "500,00"),
  ])
    assert.equal(readPublicRates(fragment), null);
});
