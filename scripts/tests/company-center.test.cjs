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
const { reconcile } = require("../../src/lib/banking/reconciliation.ts");
const { exactReceipts } = require("../../src/lib/banking/automatic.ts");
const { ordersFrom } = require("../../src/lib/assistant/shops.ts");
const { localPhone, recipientKey } = require("../../src/lib/assistant/sms.ts");
const { checkoutLink } = require("../../src/lib/assistant/checkout.ts");
test("bank automation requires unique external ID, exact match, invoice number and NIP", () => {
  const tx = {
    date: "2026-03-20",
    title: "FV/22/2026 5260301706",
    currency: "PLN",
    amount: 123,
    senderName: "Firma",
    accountIban: "PL1",
    externalReference: "123",
  };
  const candidate = {
    id: "i",
    kind: "invoice",
    number: "FV/22/2026",
    currency: "PLN",
    paidAmount: 0,
    totalGross: 123,
    contractorNip: "5260301706",
    documentRevision: "1",
    type: "sale",
  };
  const match = (t, c = [candidate]) => exactReceipts(reconcile(t, c));
  assert.equal(match([tx]).length, 1);
  for (const patch of [
    { externalReference: "" },
    { amount: 100 },
    { reversal: true },
    { title: "FV/22/2026" },
    { currency: "EUR" },
  ])
    assert.equal(match([{ ...tx, ...patch }]).length, 0);
  assert.equal(match([tx, tx]).length, 0);
  assert.equal(match([tx], [candidate, { ...candidate, id: "b" }]).length, 0);
});
test("order previews validate money, reject canceled orders and expose no buyer information", () => {
  const serialized = [{ number: "1", currency: "EUR", total: "33.50", email: "private" }];
  assert.deepEqual(ordersFrom("WooCommerce", serialized), [
    { number: "WooCommerce/1", currency: "EUR", amount: 33.5 },
  ]);
  assert.deepEqual(
    ordersFrom("Allegro", {
      checkoutForms: [{ id: "abc", summary: { totalToPay: { amount: "22.00", currency: "PLN" } } }],
    })[0].amount,
    22,
  );
  assert.deepEqual(
    ordersFrom("Shopify", {
      data: {
        orders: {
          nodes: [
            {
              name: "#3",
              cancelledAt: "2026-01-02",
              currentTotalPriceSet: { shopMoney: { amount: "50.00", currencyCode: "PLN" } },
            },
          ],
        },
      },
    }),
    [],
  );
  assert.equal(
    ordersFrom("BaseLinker", {
      orders: [
        {
          order_id: 11,
          currency: "PLN",
          products: [{ price_brutto: 12.34, quantity: 2 }],
          delivery_price: "2.00",
        },
      ],
    })[0].amount,
    26.68,
  );
});
test("SMS recipients are bound to a single contact and number", () => {
  assert.equal(localPhone("+48 500-000-001"), "48500000001");
  assert.equal(localPhone("500000001,500000002"), "");
  assert.notEqual(recipientKey("1", "48500000001"), recipientKey("2", "48500000001"));
});
test("merchant checkout requires exact outstanding amount, version, company, status and host", async () => {
  const inv = {
    id: "i",
    sellerCompanyId: "c",
    userId: "u",
    type: "sale",
    version: 2,
    issuedAt: new Date(),
    status: "issued",
    totalGross: 123,
    paidAmount: 23,
    currency: "PLN",
  };
  const cfg = JSON.stringify({ c: { readKey: "synthetic", sessions: { i: "cs_test_abc" }, ownerId: "u" } });
  const data = {
    id: "cs_test_abc",
    livemode: false,
    mode: "payment",
    currency: "pln",
    amount_total: 10000,
    metadata: { invoiceId: "i", companyId: "c", version: "2" },
    payment_status: "unpaid",
    status: "open",
    expires_at: Date.now() / 1000 + 120,
    url: "https://checkout.stripe.com/c/pay/cs_test_abc",
  };
  const check = (patch) => checkoutLink(inv, cfg, async () => Response.json({ ...data, ...patch }));
  assert.equal((await check({})).amount, 100);
  for (const patch of [
    { metadata: {} },
    { url: "https://invalid.example/c/pay/x" },
    { url: "https://checkout.stripe.com/c/pay/cs_live_other" },
    { livemode: true },
    { expires_at: 1 },
    { amount_total: 99 },
    { payment_status: "paid" },
    { status: "expired" },
  ])
    assert.equal(await check(patch), undefined);
});
test("local intent classifier recognises examples and abstains", () => {
  const { classify } = require("../../src/lib/assistant/adviser.ts");
  for (const [q, v] of Object.entries({
    "Kto nie zapłacił?": "Termin",
    "Jakich dokumentów brakuje?": "Brak dokumentu",
    "Co podrożało?": "Koszty",
    "Możliwe duplikaty": "Kontrola",
    pogoda: undefined,
  }))
    assert.equal(classify(q), v);
});
test("scenario shifts receipts only and ignores those outside horizon", () => {
  const { risk } = require("../../src/lib/assistant/adviser.ts");
  const data = {
    today: "2026-12-30",
    calendar: [
      { date: "2026-12-31", incoming: 100, outgoing: 0 },
      { date: "2027-01-01", incoming: 0, outgoing: 101 },
    ],
  };
  assert.equal(risk(data, 1, 0).first, "");
  assert.equal(risk(data, 1, 7).first, "2027-01-01");
  assert.equal(risk(data, 1, 7).minimum, -0.01);
});
test("portal history encrypts capability links and rejects invalid password and paths", async () => {
  const { openList } = require("../../src/lib/portal-history.ts");
  const password = "osobne haslo 2026",
    id = "z".repeat(43);
  const { seal } = await openList(password, null);
  const raw = await seal([id]);
  assert.ok(!raw.includes(id));
  assert.notEqual(raw, await seal([id]));
  assert.deepEqual((await openList(password, raw)).links, [id]);
  await assert.rejects(openList(password + "a", raw));
  await assert.rejects(seal(["../path"]));
});
test("native app only accepts production capture links", async () => {
  const { captureLink } = await import("../../mobile-app/validate.js");
  const ok = "https://fakturaprosto.pl/capture#" + "z".repeat(43);
  assert.equal(captureLink(ok), ok);
  for (const bad of [
    ok.replace(".pl", ".pl.example"),
    ok + "x",
    ok.replace("https", "http"),
    ok.replace("#", "?"),
  ])
    assert.equal(captureLink(bad), null);
});
test("dashboard normalizes corrupt preferences and preserves essential tasks", () => {
  const { normalizePanels, movePanel, widgets } = require("../../src/lib/assistant/widgets.ts");
  const panels = normalizePanels({ order: ["KSeF", "KSeF", "bad"], off: widgets, wide: [] });
  assert.equal(panels.order.length, widgets.length);
  assert.deepEqual(movePanel(panels.order, "KSeF", 1).slice(0, 2), ["Skróty", "KSeF"]);
  assert.ok(!panels.off.includes("Do załatwienia"));
});
test("monthly report separates currencies and periods, skips unresolved bills, prices recurring costs in cents", () => {
  const docs = ["2025-11-02", "2025-12-02", "2026-01-02"].map((date, i) => ({
    ...bill,
    id: String(i),
    date,
    number: "A" + i,
  }));
  const data = inspect(
    [...docs, { ...bill, number: "X", review: true }, { ...bill, number: "Y", kind: "sale", currency: "EUR" }],
    [],
    "2026-01-15",
  );
  assert.equal(data.months[1].month, "2025-12");
  assert.equal(data.months[0].rows.length, 2);
  assert.equal(data.months[0].rows[0].cost, 10023);
  assert.equal(data.months[0].rows[1].late, 5023);
  assert.equal(data.subscriptions[0].annual, 120276);
});
test("assistant separates unpaid customers from own bills and narrows duplicate and cost queries", () => {
  const { matchingTips } = require("../../src/lib/assistant/adviser.ts");
  const data = inspect([bill, { ...bill, id: "sale", kind: "sale", number: "S-1" }], [], "2026-01-19");
  const customers = matchingTips(data.tips, "Kto nie zapłacił?");
  assert.equal(customers.length, 1);
  assert.equal(customers[0].party, "Acme");
  assert.equal(customers[0].reminderId, "sale");
  assert.equal(
    matchingTips([{ kind: "Koszty" }, { kind: "Koszty", signal: "rising" }], "Co podrożało?").length,
    1,
  );
  assert.equal(
    matchingTips([{ kind: "Kontrola" }, { kind: "Kontrola", signal: "duplicate" }], "Możliwe duplikaty").length,
    1,
  );
});
