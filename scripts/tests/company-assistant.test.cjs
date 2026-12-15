require("../register-ts.cjs");
const test = require("node:test"),
  assert = require("node:assert/strict");
const { inspect } = require("../../src/lib/assistant/analysis");
const { parseDictation } = require("../../src/lib/assistant/voice");
const { trial } = require("../../src/lib/assistant/trial");
const { classify } = require("../../src/lib/assistant/classification");
const { bankFeed, readBankFeed } = require("../../src/lib/banking/feed");
const today = "2026-12-14";
const bill = {
  id: "1",
  number: "1",
  kind: "sale",
  party: "A",
  gross: 110.22,
  paid: 10.21,
  date: "2026-12-01",
  due: "2027-01-13",
  currency: "PLN",
};
test("horizons are cumulative, separate currencies and exclude unreviewed, paid, overdue and duplicate rows", () => {
  const data = inspect(
    [
      bill,
      { ...bill, id: "2" },
      { ...bill, number: "2", currency: "EUR" },
      { ...bill, number: "3", paid: 110.22 },
      { ...bill, number: "4", kind: "expense", due: "2027-01-14" },
      { ...bill, number: "5", review: true },
      { ...bill, number: "6", due: "2026-12-13" },
      { ...bill, number: "7", due: null },
    ],
    [],
    today,
  );
  assert.equal(data.unknown, 1);
  assert.equal(data.forecast.length, 2);
  assert.deepEqual(
    data.forecast[1].periods.map((p) => p.net),
    [100.01, 0, 0],
  );
  assert.equal(data.forecast[0].periods[2].net, 100.01);
  assert.equal(data.tips.length, 3);
});
test("repeated purchases detect changes without claiming savings", () => {
  const costs = ["2026-08-03", "2026-09-04", "2026-10-04"].map((date, i) => ({
    ...bill,
    id: String(i),
    number: String(i),
    kind: "expense",
    date,
    gross: i === 2 ? 125 : 100,
  }));
  const { tips } = inspect(costs, [], today);
  assert.ok(tips.some((t) => t.kind === "Koszty" && t.reason.includes("300.00")));
  assert.ok(tips.some((t) => t.kind === "Brak dokumentu"));
});
test("unmatched operations only suggest a check, counterparty and currency isolate repeated payments", () => {
  const t = { id: "x", date: "2026-12-14", amount: -30, party: "B", currency: "PLN", pending: true };
  const report = inspect(
    [],
    [t, { ...t, id: "y", date: "2026-12-11" }, { ...t, id: "z", currency: "EUR", pending: false }],
    today,
  );
  assert.equal(report.matched, 1);
  assert.equal(report.tips.filter((t) => t.kind === "Kontrola").length, 1);
  assert.equal(report.tips.filter((t) => t.kind === "Brak dokumentu").length, 2);
  assert.deepEqual(report.forecast, []);
});
test("trial accepts UTF-8 exports, rejects ambiguous columns and does not invent payments", () => {
  const r = trial(
    "Numer;Data;Brutto;Waluta;Zapłacono\nFV1;14.12.2026;100,05;PLN;10\nFV2;2026-11-31;150;PLN;0\nFV3;2026-10-01;149;PLN;",
    today,
    "sale",
  );
  assert.equal(r.valid.length, 1);
  assert.equal(r.valid[0].gross, 100.05);
  assert.equal(r.issues.length, 2);
  assert.throws(() => trial("Numer;Numer;Brutto;Waluta;Data\n1;2;3;PLN;2026-10-01", today, "sale"));
});
test("voice parser requires explicit VAT and unit net price", () => {
  assert.deepEqual(parseDictation("Projekt logo 2 godziny po 150 zł netto VAT 23 procent."), {
    name: "Projekt logo",
    quantity: 2,
    unit: "godz.",
    netPrice: 150,
    vatRate: "23",
  });
  assert.equal(parseDictation("Test 2 po 150 brutto VAT 23%"), null);
  assert.equal(parseDictation("Test 2 po 150 netto"), null);
});
test("local classification abstains on scarce, inconsistent or unrelated evidence", () => {
  const sample = {
    contractorName: "Studio Omega",
    nip: "1231231231",
    totalGross: 200,
    currency: "PLN",
    category: "projekt",
  };
  assert.equal(classify(sample, [sample, sample]), null);
  assert.equal(classify(sample, [sample, sample, { ...sample, category: "inne" }]), null);
  assert.equal(classify(sample, [sample, sample, sample]).category, "projekt");
  assert.equal(classify({ ...sample, nip: "9999999999" }, [sample, sample, sample]), null);
});
test("statement feed only consumes configured HTTPS endpoints with company-owned accounts", async (t) => {
  const id = "a".repeat(24);
  const config = (url) => JSON.stringify({ [id]: { url, token: "test" } });
  assert.equal(bankFeed(id, config("http://example.invalid")), undefined);
  assert.equal(bankFeed("b".repeat(24), config("https://example.invalid")), undefined);
  const feed = bankFeed(id, config("https://example.invalid"));
  const xml =
    '<Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>PL123</IBAN></Id></Acct><Ntry><Amt Ccy="PLN">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-10-12</Dt></BookgDt></Ntry></Stmt></BkToCstmrStmt></Document>';
  t.mock.method(global, "fetch", async (_url, opts) => {
    assert.equal(opts.redirect, "error");
    return new Response(xml);
  });
  await assert.rejects(readBankFeed(feed, ["444"]), /rachunku/);
  assert.equal(await readBankFeed(feed, ["123"]), xml);
});
test("trial chooses the correct party on exports containing buyer and seller and never sends financial fields to the catalog", () => {
  const csv =
    "Numer;Data;Brutto;Waluta;Zapłacono;buyer_name;buyer_tax_no;seller_name;seller_tax_no\nFV1;14.12.2026;100,05;PLN;10;Firma A;5260301706;Firma B;5250001003";
  assert.deepEqual(trial(csv, today, "sale").contacts, [
    { name: "Firma A", nip: "5260301706", street: "", city: "", postal: "", email: "", phone: "" },
  ]);
  assert.equal(trial(csv, today, "expense").contacts[0].name, "Firma B");
});
test("compares regular services only within one currency and category", () => {
  const rows = ["X", "Y", "Z"].flatMap((p) =>
    ["2026-10-10", "2026-11-10", "2026-12-10"].map((date, i) => ({
      ...bill,
      id: p + i,
      number: p + i,
      kind: "expense",
      date,
      gross: 100,
      party: p,
      category: "IT",
      currency: p === "Z" ? "USD" : "PLN",
    })),
  );
  const alerts = inspect(rows, [], today).tips.filter((t) => t.title.startsWith("Regularne opłaty"));
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].amount, 200);
});
test("anomaly threshold uses the two middle observations for an even sample", () => {
  const costs = [40, 50, 100, 150, 155].map((gross, i) => ({
    ...bill,
    id: String(i),
    number: String(i),
    date: "2026-12-0" + (i + 1),
    gross,
    kind: "expense",
  }));
  assert.ok(inspect(costs, [], today).tips.some((t) => t.title.includes("nietypowa kwota")));
});
