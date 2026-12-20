require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  decision,
  history,
  customers,
  gaps,
  paymentDelay,
  dailyBuffer,
} = require("../../src/lib/assistant/decision.ts");
const { mapping, csvCheck, matchProvider } = require("../../src/lib/assistant/migration.ts");
test("12 months, one-off expense, delayed lease, recurring outlay, price, lost customer and reserve", () => {
  const run = (i, x = "500", start = 2) =>
    decision("2026-12-19", i, ["-5", "1000", "900", x, "100", "20"], start);
  assert.equal(run(0)[0].month, "2027-01");
  assert.equal(run(0)[11].month, "2027-12");
  assert.equal(run(1)[0].delta, 0);
  assert.equal(run(1)[11].delta, -500);
  assert.equal(run(2)[1].delta, -600);
  assert.equal(run(2)[11].delta, -5600);
  assert.equal(run(3, "-10")[11].delta, -1100);
  assert.equal(run(3, "5,25")[11].delta, 577.5);
  assert.equal(run(3, "-101"), null);
  assert.equal(run(4, "1001"), null);
  for (const i of [0, 4, 5]) assert.equal(run(i)[11].delta, -5500);
  assert.equal(run(1)[11].base, 955);
  assert.equal(run(0, "1e7"), null);
});
test("historical averages do not mix currencies, partial month or pending costs", () => {
  const row = { date: "2026-12-01", kind: "sale", currency: "PLN", clientId: "c", party: "C", gross: 300 };
  const h = history(
    [row, { ...row, kind: "expense", review: true }, { ...row, currency: "EUR" }, { ...row, date: "2027-01-02" }],
    "2027-01-12",
  );
  assert.equal(h.sales, 100);
  assert.equal(h.coverage, 1);
  assert.equal(h.costs, 0);
  assert.equal(h.clients[0].share, 100);
  assert.deepEqual(
    gaps([
      { ...row, number: "FV01/2026" },
      { ...row, number: "FV03/2026" },
    ]),
    ["FV01/2026 – FV03/2026"],
  );
  assert.equal(
    dailyBuffer(100, [{ date: row.date, outgoing: 10001, incoming: 0 }], row.date).first.amount,
    -0.01,
  );
});
test("client rollup weights profit by revenue and computes delay only for known dates", () => {
  const a = { id: "c", name: "C", revenue: 100, cost: 130, minutes: 60, delays: [0, 12], incomplete: false };
  const result = customers([a, { ...a, revenue: 300, cost: 70, minutes: 120, delays: [3] }])[0];
  assert.equal(result.margin, 50);
  assert.equal(result.profit, 200);
  assert.equal(result.delay, 5);
  assert.equal(result.minutes, 180);
  assert.equal(paymentDelay("2026-02-20", "2026-02-25"), 5);
  assert.equal(paymentDelay(null), null);
});
test("migration preview recognizes ambiguous templates and checks duplicates before import", () => {
  const row = "FV;2026-01-02;250,80;PLN;0";
  const m = mapping("invoice_no;Data;Brutto;Waluta;paid\n" + row + "\n" + row, "sale", 2);
  assert.equal(matchProvider(m.headers), 2);
  assert.equal(matchProvider([...m.headers, "numer dowodu"]), 0);
  assert.equal(csvCheck(m, m.map).alerts.length, 1);
  assert.equal(csvCheck(m, m.map).totals[0], "501,60 PLN");
});
test("all numbering templates, literal digits and independent months",()=>{
 const {INVOICE_NUMBER_PRESETS,invoiceNumberSeries}=require("../../src/lib/invoice-numbering");
 for(const {pattern} of [...INVOICE_NUMBER_PRESETS,{pattern:"R2-{MM}-{NNNN}-{YYYY}"}]){
 const series=invoiceNumberSeries(pattern,"2026-12-05","FV");
 const docs=[1,30].map(n=>({date:"2026-12-05",kind:"sale",number:series.format(n)}));
 assert.equal(gaps(docs,pattern).length,1,pattern);
 }
});
test("training markers and supplier keys distinguish other suppliers",()=>{
 const {isTrainingDocument,CostIndex}=require("../../src/lib/document-control");
 for(const environment of ["test","demo"])assert.equal(isTrainingDocument({ksef:{environment}}),true);
 assert.equal(isTrainingDocument({ksef:{environment:"demo",environmentRecorded:false}}),false);
 const index=new CostIndex(),d={number:"FV 3",date:"2026-09-10",party:"A",nip:"PL1234567890"};
 assert.equal(index.add(d),undefined);
 assert.equal(index.add({...d,nip:"1234567899"}),undefined);
 assert.equal(index.add({...d,party:"B",nip:"1234567890"}),d);
});
