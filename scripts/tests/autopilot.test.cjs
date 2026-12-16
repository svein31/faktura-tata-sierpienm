require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { inspect } = require("../../src/lib/assistant/analysis");
const { outlook, safeguards } = require("../../src/lib/assistant/outlook");
const { supplier } = require("../../src/lib/assistant/rules");
const { comparison, requestTopic, expensePrice, parsePln } = require("../../src/lib/assistant/advice");
const { aiSettings, aiContext, explain } = require("../../src/lib/assistant/explain");
const { mapping, convert } = require("../../src/lib/assistant/migration");
const { trial } = require("../../src/lib/assistant/trial");
const date = "2026-03-31";
const sale = {
  id: "a",
  party: "Private company",
  clientId: "private-id",
  number: "PRIVATE-123",
  date: "2026-03-01",
  due: "2026-04-04",
  kind: "sale",
  currency: "PLN",
  gross: 100.23,
  paid: 23,
};
const known = [3, 8, 7].map((n, i) => ({
  ...sale,
  id: "b" + i,
  number: "b" + i,
  paid: sale.gross,
  due: "2026-03-10",
  settledAt: "2026-03-1" + n,
}));
test("learned dates use median by client, payment record, currency and only residual amounts", () => {
  const view = outlook([sale, ...known, { ...sale, kind: "expense" }], date);
  assert.deepEqual(view.calendar, [
    { date: "2026-04-11", incoming: 7723, outgoing: 0 },
    { date: "2026-04-04", incoming: 0, outgoing: 7723 },
  ]);
  assert.equal(view.covered, 1);
  for (const patch of [
    { clientId: "other" },
    { currency: "EUR" },
    { paid: 23 },
    { settledAt: "2026-04-01" },
    { settledAt: undefined },
  ]) {
    const other = outlook([sale, ...known.slice(0, 2), { ...known[2], ...patch }], date);
    assert.equal(other.covered, 0);
    assert.equal(other.calendar[0].date, sale.due);
  }
  assert.equal(outlook([{ ...sale, due: "2026-06-29" }, ...known], date).calendar.length, 0);
});
test("comparison uses equal periods, separates previous month and ignores other currencies", () => {
  const data = comparison(
    [
      sale,
      { ...sale, date: "2026-03-29" },
      { ...sale, id: "c", date: "2026-02-28", gross: 120 },
      { ...sale, currency: "EUR" },
    ],
    date,
  );
  assert.deepEqual(
    data.periods.map((p) => p.sales),
    [10023, 12000],
  );
  assert.equal(data.customers[0].previous.id, "c");
  assert.equal(requestTopic("Przygotuj fakturę jak miesiąc temu"), "clone");
  assert.equal(requestTopic("Porównaj miesiące"), "compare");
  assert.equal(requestTopic("Najwięksi klienci"), "ranking");
  assert.equal(requestTopic("Co jeśli wydam 500 zł?"), "expense");
});
test("account anomaly requires stable older account and matching currency, discloses no account number", () => {
  const transfers = [1, 2, 3, 4].map((i) => ({
    date: "2026-03-0" + i,
    party: "Dostawca",
    iban: "PL" + "1".repeat(26),
    currency: "PLN",
    amount: -i,
    pending: false,
  }));
  transfers[3].iban = "2".repeat(26);
  const alerts = safeguards([], transfers);
  assert.equal(alerts[0].signal, "account");
  assert.ok(!JSON.stringify(alerts).includes(transfers[3].iban));
  assert.equal(safeguards([], transfers.slice(1)).length, 0);
  transfers[0].currency = "EUR";
  assert.equal(safeguards([], transfers).length, 0);
  const bill = { ...sale, kind: "expense" };
  assert.equal(safeguards([bill, { ...bill, gross: 99 }], [])[0].signal, "duplicate");
});
test("expense rules match exact company names or valid NIP without fuzzy fallback", () => {
  assert.equal(supplier("Firma  A", ""), supplier(" firma a ", ""));
  assert.notEqual(supplier("Firma A", ""), supplier("Firma B", ""));
  assert.equal(supplier("Firma A", "PL 525-000-10-03"), "nip:5250001003");
  assert.equal(supplier("Firma A", "5250001004"), "");
  assert.equal(supplier("Firma A", "0000000000"), "");
});
test("model receives no individual records or names and rejects incomplete output", async () => {
  const context = aiContext(inspect([sale], [], date), date, false);
  assert.doesNotMatch(JSON.stringify(context), /private/i);
  const cfg = { key: "synthetic", model: "model" };
  const result = await explain(cfg, "Pytanie", context, async (url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.store, false);
    assert.equal(request.tools, undefined);
    assert.doesNotMatch(request.input, /private/i);
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: "Wynik" }] }],
    });
  });
  assert.equal(result, "Wynik");
  await assert.rejects(explain(cfg, "Pytanie", context, async () => Response.json({ status: "incomplete" })));
  assert.equal(aiSettings("absent", "synthetic"), undefined);
});
test("CSV presets, custom mapping and ambiguous headers never silently reuse the same column", () => {
  for (const [i, n] of [
    "Numer",
    "invoice_number",
    "invoice_no",
    "Numer pełny",
    "Numer dowodu",
    "Nr dokumentu sprzedaży",
  ].entries()) {
    const input = mapping(
      n + ';Data wyst.;Brutto;Currency;Paid;Klient\nA;01.03.2026;123,34;PLN;0;"Firma; Analizy"',
      "sale",
      i,
    );
    const data = trial(convert(input, input.map), date, "sale");
    assert.equal(data.valid[0].party, "Firma; Analizy");
    assert.equal(data.valid[0].gross, 123.34);
  }
  const m = mapping("Numer;Nr;Kwota;Data;Waluta;Status\nA;1;2;2026-03-01;PLN;paid", "sale", 0);
  assert.equal(m.map[0], -1);
  assert.throws(() => convert(m, m.map));
  m.map[0] = 0;
  m.map[2] = 0;
  assert.throws(() => convert(m, m.map));
  m.map[2] = 2;
  assert.equal(trial(convert(m, m.map), date, "sale").valid[0].paid, 2);
});
test("offline quote totals use cents and produce supported dictation", async () => {
  const { line } = await import("../../mobile-app/quote.js");
  const { parseDictation } = require("../../src/lib/assistant/voice");
  const q = line("Projekt logo", "1,5", "10,31", "23", "h");
  assert.equal(q.net, 1547);
  assert.equal(q.gross, 1903);
  assert.equal(parseDictation(q.text).quantity, 1.5);
  assert.equal(line("Projekt", "-1", "12", "23", "h"), undefined);
});

test("expense simulation rejects ambiguous numbers, signs and fractional grosze", () => {
  assert.equal(requestTopic("Co jeśli wydam w tym miesiącu 500 zł?"), "expense");
  assert.equal(expensePrice("Co jeśli wydam 1 200,50 zł?"), 120050);
  assert.equal(expensePrice("Kupię za 19.9PLN"), 1990);
  assert.equal(parsePln("0,05"), 5);
  for (const amount of [
    "-100 zł",
    "− 50 zł",
    "500 zł lub 200 zł",
    "2.500 zł",
    "1,250.99 zł",
    "10 20 zł",
    "0 zł",
    "1.999 PLN",
    "99 złotówek",
    "5 EUR i 50 zł",
  ]) {
    assert.equal(expensePrice("Co jeśli wydam " + amount + "?"), null, amount);
  }
});
test("CSV refuses contradictory payment states and malformed amounts before archiving", () => {
  const csv = [
    "Numer;Data;Brutto;Waluta;Zapłacono;Status",
    "A;2026-03-01;50;PLN;50;unpaid",
    "B;2026-03-01;51;PLN;0;partial",
    "C;2026-03-01;55;PLN;25;credit note",
    "D;2026-03-01;2 50;PLN;0;issued",
    "E;2026-03-01;1 250,00;PLN;25;partial",
  ].join("\n");
  const input = mapping(csv, "sale", 0);
  const result = trial(convert(input, input.map), date, "sale");
  assert.equal(result.issues.length, 4);
  assert.deepEqual(
    result.valid.map((r) => [r.number, r.gross, r.paid]),
    [["E", 1250, 25]],
  );
});
