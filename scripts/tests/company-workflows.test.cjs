require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { invoiceSpeech } = require("../../src/lib/assistant/voice");
const { evaluate, validBoard, runRule, signals } = require("../../src/lib/assistant/flows");
test("spoken document extracts Polish buyer, multiple lines, payment and due days without guessing", () => {
  const data = invoiceSpeech(
    "Wystaw fakturę dla firmy Kowalski za wykonanie strony, 3 500 zł netto, VAT 23%, następna pozycja Montaż 2 godziny po 30,05 zł netto VAT 8%, termin płatności 14 dni, przelewem.",
  );
  assert.equal(data.buyer, "Kowalski");
  assert.equal(data.method, "transfer");
  assert.equal(data.days, 14);
  assert.deepEqual(
    data.lines.map((l) => [l.quantity, l.netPrice, l.vatRate]),
    [
      [1, 3500, "23"],
      [2, 30.05, "8"],
    ],
  );
  assert.equal(invoiceSpeech("Dla A za serwis 30 zł netto VAT 23%").method, null);
  for (const x of [
    "20 zł brutto VAT 8%",
    "-50 netto VAT 5",
    "30,555 netto VAT 23%",
    "200 netto VAT 7%",
    "30 zł netto",
  ])
    assert.equal(invoiceSpeech("Dla A za serwis " + x).lines.length, 0);
});
const rule = { id: "reg", enabled: true, type: "large", value: "5000", category: "inne" };
const list = signals(
  [
    { id: "a", kind: "expense", gross: 5000, currency: "PLN", party: "A" },
    { id: "b", kind: "expense", gross: 5000.01, currency: "PLN", party: "Łąka", review: true },
    { id: "c", kind: "purchase", gross: 7000, currency: "EUR", party: "B" },
  ],
  [
    { title: "a", reminderId: "inv" },
    { title: "b", kind: "Brak dokumentu", sourceId: "m" },
  ],
);
test("rules match a strict PLN threshold, exact supplier, overdue sale and missing document", () => {
  assert.deepEqual(
    runRule(rule, list).map((t) => t.id),
    ["reg:b"],
  );
  assert.equal(runRule({ ...rule, type: "supplier", value: "ŁĄKA" }, list)[0].id, "reg:b");
  assert.equal(runRule({ ...rule, type: "late" }, list)[0].href, "/reminders?invoiceId=inv");
  assert.equal(runRule({ ...rule, type: "missing" }, list)[0].href, "/documents");
});
test("disabled rules have no effects and rereading does not duplicate or reopen tasks", () => {
  const board = { rules: [rule], history: [] };
  assert.ok(validBoard(board));
  assert.ok(!validBoard({ ...board, rules: [{ ...rule, value: "-1" }] }));
  const result = evaluate(board, list, "first");
  result.history[0].done = true;
  assert.deepEqual(evaluate({ ...board, history: result.history }, list, "last").history, result.history);
  assert.deepEqual(evaluate({ ...board, rules: [{ ...rule, enabled: false }] }, list, "last").tickets, []);
});
const { seal, unseal } = require("../../src/lib/draft-lock");
test("encrypted drafts are authenticated, scoped to company and user and reject tampering", async () => {
  const data = "private document reference",
    key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const value = await seal("company:user", key, data);
  assert.ok(!value.includes(data));
  assert.equal(await unseal("company:user", key, value), data);
  await assert.rejects(unseal("other:user", key, value));
  await assert.rejects(unseal("company:user", key, value.slice(0, -6) + "AA=="));
  const backup = await seal("company:user", "test-only-secret", data);
  assert.equal(await unseal("company:user", "test-only-secret", backup), data);
  await assert.rejects(unseal("company:user", "wrong-password", backup));
});
const { indexContractors, filterOffers } = require("../../src/lib/offer-index");
const { printConfig } = require("../../src/lib/pdf/print-config");
const { personalMessage } = require("../../src/lib/pdf/brand");
test("offer search spans every batch and uses the selected company's contractor index", () => {
  const items = Array.from({ length: 3000 }, (_, i) => ({
    number: "OF/" + i,
    title: "Test",
    status: i % 2 ? "sent" : "draft",
    contractorId: String(i),
  }));
  const indexed = indexContractors([{ id: "2999", name: "Firma Kraków" }]);
  assert.equal(filterOffers(items, indexed, "kraków", "sent")[0].number, "OF/2999");
  assert.equal(filterOffers(items, indexed, "kraków", "draft").length, 0);
  assert.equal(filterOffers(items, indexed, "", "all").length, 3000);
});
test("brand templates constrain input and substitute named fields once", () => {
  const cfg = {
    layout: "band",
    accentColor: "#112233",
    footerText: "Opis",
    signature: "Jan",
    message: "{firma} · {numer} · {termin}",
  };
  assert.deepEqual(printConfig(cfg), cfg);
  assert.throws(() => printConfig({ ...cfg, signature: "A\nB" }));
  assert.throws(() => printConfig({ ...cfg, message: "A".repeat(1201) }));
  assert.equal(
    personalMessage(cfg.message, cfg.signature, { firma: "A {numer}", numer: "123", termin: "01.03" }),
    "A {numer} · 123 · 01.03\n\nJan",
  );
});
