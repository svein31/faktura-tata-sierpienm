require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { reconcile, incomeXml, emptyAsset, validWork } = require("../../src/lib/tax/income.ts");
const { challengeXml, signedRequest, receiptRange } = require("../../src/lib/ksef/receipt-policy.ts");
const person = { first: "Jan", last: "Kowalski", birth: "1990-01-01", office: "0202" };
const sample = {
  id: "1",
  sale: true,
  status: "accepted",
  supplier: "Firma & Syn",
  number: "1/26",
  date: "2026-03-10",
  pln: 400.23,
  registry: { nip: "5250001003", address: "Polna 2, Poznań", reference: "" },
};
const book = {
  nip: "5260301706",
  period: "2026-12",
  entries: [sample, { ...sample, id: "2", number: "A", sale: false, pln: 120.12 }],
  scans: 0,
};
for (const kind of ["PKPIR", "EWP"]) {
  const w = reconcile(book, kind);
  w.rows.forEach((r) => Object.assign(r, { accepted: true, posted: r.date, rate: "8.5" }));
  w.start = "200";
  w.end = "100";
  w.assets.push({
    ...emptyAsset,
    name: "Maszyna",
    number: "FV 14",
    buy: "2025-02-01",
    use: "2025-02-02",
    cost: "25000",
    yearly: "5000",
    overall: "8000",
    method: "L",
    rate: "20",
    code: "491",
  });
  test(kind + " signed amounts, guards, missing sources and stale review", () => {
    assert.ok(validWork(w));
    const generate = (b = book, d = w) => incomeXml(b, kind, d, person, false, true);
    const xml = generate();
    assert.match(xml, /SumaPrzychodow>400.23</);
    if (kind === "PKPIR") assert.match(xml, /<P_4>180.11<\/P_4>/);
    assert.throws(() => generate({ ...book, scans: 1 }));
    assert.throws(() => generate(book, { ...w, rows: [] }));
    assert.throws(() => generate({ ...book, entries: [{ ...sample, pln: 401 }] }));
    assert.throws(() => incomeXml(book, kind, w, person, false, false));
    assert.equal(reconcile({ ...book, entries: [] }, kind, w).rows[0].accepted, false);
  });
  for (const st of [true, false])
    test(kind + " " + (st ? "ST" : "books") + " validates against MF XSD", () => {
      const xml = incomeXml(book, kind, w, person, st, true);
      const schema = st ? "st1" : kind === "EWP" ? "ewp4" : "pkpir3";
      const validation = spawnSync(
        "python3",
        [
          "-c",
          "from lxml import etree as x;import sys;s=x.XMLSchema(x.parse(sys.argv[1]));s.assertValid(x.fromstring(sys.stdin.buffer.read()))",
          "scripts/schemas/jpk/jpk-" + schema + ".xsd",
        ],
        { input: xml, encoding: "utf8" },
      );
      assert.equal(validation.status, 0, validation.stderr);
    });
}
test("challenge is bound to the exact firm and XML context; zero external requests", () => {
  const id = "20261219-CR-0123456789-0123456789-AA",
    nip = book.nip;
  const xml = challengeXml(nip, id);
  const signed = xml.replace(
    "</AuthTokenRequest>",
    "<Signature><SignedInfo>dummy</SignedInfo><SignatureValue>fixture</SignatureValue><QualifyingProperties/></Signature></AuthTokenRequest>",
  );
  assert.ok(!signedRequest(xml, nip, id));
  assert.ok(signedRequest(signed, nip, id));
  assert.ok(!signedRequest(signed, "5250001003", id));
  assert.ok(!signedRequest(signed, nip, id.slice(0, -2) + "AB"));
  assert.ok(!signedRequest("<!DOCTYPE x>" + signed, nip, id));
  const now = new Date("2026-12-19T13:00:00Z");
  assert.equal(receiptRange(null, now).from.toISOString(), "2026-11-19T13:00:00.000Z");
  assert.equal(receiptRange(new Date("2026-12-16T13:00Z"), now).from.toISOString(), "2026-12-16T12:55:00.000Z");
});
test("DRA detects compensating differences and an extraordinary tax blocks the draft", () => {
  const { compareDra, unusualAmounts } = require("../../src/lib/tax/review.ts");
  assert.equal(compareDra([5, 6, 7], ["5,00", "6", "7"]), "");
  assert.match(compareDra([5, 6, 7], ["6", "5", "7"]), /FP i FS/);
  assert.equal(compareDra([5, 6, 7], ["", "", ""]), null);
  assert.ok(unusualAmounts(3000, 999000000, 0, 0, 0, 0).length);
});
