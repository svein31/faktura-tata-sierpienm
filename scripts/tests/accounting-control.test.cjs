require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spread, register, differences } = require("../../src/lib/tax/cross-check");
const { emptyRow } = require("../../src/lib/tax/income");
const { historyWindow, checkedDocument } = require("../../src/lib/ksef/history");
test("management schedules conserve every cent over 1–600 months and cross year boundaries", () => {
  for (const amount of [0, 1, 7, 101, 12345, 1234567])
    for (const count of [1, 2, 3, 7, 12, 24, 599, 600]) {
      const rows = spread(amount, "2026-12", count);
      assert.equal(
        rows.reduce((a, r) => a + r.value, 0),
        amount,
      );
      if (count > 1) assert.equal(rows[1].month, "2027-01");
    }
  for (const v of [-1, 0, 1.1, 601]) assert.deepEqual(spread(100, "2026-01", v), []);
});
test("annual comparison isolates manual, pending and later entries and distinguishes multiple rates", () => {
  const a = { ...emptyRow(), id: "a", value: "100,03", accepted: true, date: "2026-01-02", rate: "8.5" };
  const b = { ...a, id: "b", rate: "12", date: "2026-02-02" };
  const c = { ...a, id: "", column: "13", value: "700" };
  const work = { rows: [a, b, c, { ...a, id: "other", accepted: false }], start: "", end: "", assets: [] };
  const jan = register(work, "PKPIR", "2026-01", 1);
  assert.deepEqual([jan.sales, jan.costs, jan.pending, jan.manual], [10003, 70000, 1, 1]);
  const feb = register({ ...work, rows: [a, b] }, "EWP", "2026-02", 1);
  assert.deepEqual(feb.rates, { 8.5: 10003, 12: 10003 });
  const view = {
    revenueYtd: 200.06,
    costsYtd: 0,
    fundPaid: 0,
    documents: [a, b].map((r) => ({ ...r, sale: true, used: 100.03 })),
  };
  assert.equal(differences(feb, view, { mode: "ryczalt", rate: 12 }).issues.length, 1);
  assert.equal(differences(feb, view, { mode: "skala" }).issues.length, 0);
  assert.equal(differences(jan, view, { mode: "skala" }).costs, 70000);
});
const seller = "5260301706",
  buyer = "5250001003";
const header = {
  ksefNumber: "5260301706-20260101-000000000001-AF",
  invoiceNumber: "FV1",
  issueDate: "2026-01-01",
  netAmount: 100,
  vatAmount: 23,
  grossAmount: 123,
  currency: "PLN",
  seller: { nip: seller },
  buyer: { identifier: { type: "Nip", value: buyer } },
};
const xml = `<Faktura><Podmiot1><DaneIdentyfikacyjne><NIP>${seller}</NIP><Nazwa>Firma A</Nazwa></DaneIdentyfikacyjne><Adres><KodKraju>PL</KodKraju><AdresL1>Adres A</AdresL1></Adres></Podmiot1><Podmiot2><DaneIdentyfikacyjne><NIP>${buyer}</NIP><Nazwa>Firma B</Nazwa></DaneIdentyfikacyjne><Adres><KodKraju>PL</KodKraju><AdresL1>Adres B</AdresL1></Adres></Podmiot2><Fa><RodzajFaktury>VAT</RodzajFaktury><KodWaluty>PLN</KodWaluty><P_1>2026-01-01</P_1><P_2>FV1</P_2><P_13_1>100</P_13_1><P_14_1>23</P_14_1><P_15>123</P_15><FaWiersz><P_7>Pozycja</P_7><P_8B>1</P_8B><P_9A>100</P_9A><P_11>100</P_11><P_12>23</P_12></FaWiersz></Fa></Faktura>`;
test("KSeF review checks roles, dates, subject, XML, metadata, gross and MPP", () => {
  const q = { role: "Subject1", nip: seller, from: "2026-01-01", to: "2026-01-31" };
  assert.ok(historyWindow(q));
  assert.equal(historyWindow({ ...q, to: "2026-02-01" }), null);
  assert.equal(checkedDocument(xml, header, "Subject1", seller).party.nip, buyer);
  assert.equal(checkedDocument(xml, header, "Subject2", buyer).party.nip, seller);
  for (const role of ["Subject2", "Subject3", "SubjectAuthorized"])
    assert.throws(() => checkedDocument(xml, header, role, seller));
  for (const bad of [
    xml.replace("123", "124"),
    xml.replace("VAT", "KOR"),
    xml.replace("<Fa>", "<Fa><Adnotacje><P_18A>1</P_18A></Adnotacje>"),
    xml.replace("FV1", "FV2"),
  ])
    assert.throws(() => checkedDocument(bad, header, "Subject1", seller));
});
