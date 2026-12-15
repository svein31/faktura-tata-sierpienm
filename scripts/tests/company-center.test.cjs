require("../register-ts.cjs");
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { historyRows, newRows } = require("../../src/lib/assistant/history.ts"),
  { cashPlan } = require("../../src/lib/assistant/plan.ts"),
  { inspect } = require("../../src/lib/assistant/analysis.ts"),
  { changes } = require("../../src/lib/assistant/preflight.ts"),
  { mailboxAuth } = require("../../src/lib/assistant/mailbox.ts");
const bill = {
  id: "0",
  kind: "expense",
  date: "2026-01-02",
  due: "2026-01-10",
  number: "A1",
  party: "Acme",
  currency: "PLN",
  gross: 100.23,
  paid: 50,
};
test("history validates all fields, strips unrelated metadata, rejects conflicts", () => {
  const a = historyRows([{ ...bill, extra: 123 }]);
  assert.deepEqual(a, [bill]);
  assert.deepEqual(newRows([bill, bill], []), a);
  assert.deepEqual(newRows(a, a), []);
  assert.throws(() => newRows([{ ...bill, paid: 80 }], a));
  for (const patch of [
    { date: "2026-02-31" },
    { gross: -3 },
    { paid: 101 },
    { kind: "other" },
    { currency: "PLN PLN" },
    { gross: 100.223 },
  ])
    assert.throws(() => historyRows([{ ...bill, ...patch }]));
});
test("reserve calculation excludes other currencies and does not double count late payments", () => {
  const x = inspect(
    [
      bill,
      { ...bill, number: "b", currency: "USD" },
      { ...bill, number: "c", due: "2026-02-01" },
      { ...bill, number: "d", kind: "sale", due: "2026-02-19" },
    ],
    [],
    "2026-01-20",
  );
  const plan = cashPlan(x, ["1000,46", "100", "100", "100"]);
  assert.equal(plan[0].available, 600);
  assert.equal(plan[1].projected, 650.23);
  assert.equal(cashPlan(x, ["1", "-1", "0", "0"]), null);
});
test("unknown mail relays fail closed", () => {
  assert.throws(() =>
    mailboxAuth(new Request("https://example.test", { headers: { "x-fp-inbox": "a".repeat(24) } })),
  );
});
test("preflight checks repeated prices and VAT against comparable units only", () => {
  const line = { name: "Serwis", unit: "h", netPrice: 100, vatRate: "23" };
  const past = Array(3).fill({
    lines: [line],
    bankAccountId: "old",
    issueDate: "2026-01-01",
    dueDate: "2026-01-10",
  });
  const next = {
    lines: [{ ...line, vatRate: "8", netPrice: 200 }],
    issueDate: "2026-01-01",
    dueDate: "2026-02-10",
  };
  assert.equal(changes(next, past, "new").length, 4);
  assert.deepEqual(changes(next, past.slice(1), "new"), []);
  assert.deepEqual(changes({ ...next, correction: true }, past, "new"), []);
});
