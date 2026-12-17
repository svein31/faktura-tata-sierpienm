const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("../tax-fixtures.cjs");
const { annualXml } = require("../../src/lib/tax/pit-annual");
const { draXml } = require("../../src/lib/tax/dra");
const { XMLParser } = require("fast-xml-parser");
const parser = new XMLParser({ parseTagValue: false, ignoreAttributes: false });
const parseDra = (o, dra) => parser.parse(draXml(o, dra)).KEDU.ZUSDRA;
const parseAnnual = (o, a) => parser.parse(annualXml(o, a)).Deklaracja;

test("DRA May 2026: sum the actual insurance components in grosz, without unfilled fields or agency statuses", () => {
  const { o, dra } = fixture();
  o.book.period = "2026-05";
  o.scenario.previous = 10000;
  const x = parseDra(o, dra);
  assert.equal(x.I.p1, "6");
  assert.deepEqual(x.I.p2, { p1: "01", p2: "2026-05" });
  assert.equal(x.II.p6, "TEST & SYN");
  assert.equal(x.IV.p1, "1103.27");
  assert.equal(x.IV.p2, "452.16");
  assert.equal(x.IV.p19, "138.47");
  assert.equal(x.IV.p20, "94.39");
  assert.equal(x.IV.p37, "1788.29");
  assert.equal(x.IV.p13, undefined);
  assert.equal(x.VI.p6, undefined);
  assert.equal(x.VI.p7, "900.00");
  assert.equal(x.VII.p3, "138.47");
  assert.equal(x.IX.p2, "2826.76");
  assert.equal(x.X.p2, "5652.00");
  assert.deepEqual(x.XI, { p1: "true", p2: "10000.00", p3: "10000.00", p4: "900.00" });
  assert.doesNotMatch(draXml(o, dra), /status_(kontroli|weryfikacji)/);
});
test("DRA: minimum changes in February, linear rate and startup health only", () => {
  const { o, dra } = fixture("liniowy", "ulga_na_start");
  o.book.period = "2026-01";
  o.book.entries = [];
  assert.throws(() => draXml(o, dra), /grudzień/);
  o.scenario.previous = 0;
  const x = parseDra(o, dra);
  assert.equal(x.IV, undefined);
  assert.equal(x.VII, undefined);
  assert.equal(x.X.p1.p1, "0540");
  assert.equal(x.IX.p2, "314.96");
  o.book.period = "2026-02";
  assert.equal(parseDra(o, dra).IX.p2, "432.54");
  o.scenario.previous = 10000;
  assert.equal(parseDra(o, dra).XI.p8, "490.00");
});
test("DRA: current-year lump-sum thresholds use paid social contributions and not expenses", () => {
  const { o, dra } = fixture("ryczalt", "preferential");
  for (const [v, health] of [
    [60000, "498.35"],
    [60000.01, "830.58"],
    [300000, "830.58"],
    [300000.01, "1495.04"],
  ]) {
    o.book.entries[0].pln = v + 1600;
    const x = parseDra(o, dra);
    assert.equal(x.XI.p13, v.toFixed(2));
    assert.equal(x.XI.p17, health);
    assert.equal(x.X.p2, "1441.80");
    assert.equal(x.VII, undefined);
  }
});
test("DRA: unsupported cases, invalid company and conflicting identifiers fail closed", () => {
  const { o, dra } = fixture();
  for (const patch of [{ title: "057000" }, { regon: "123456784" }, { pesel: "90010100000" }, { shortName: "" }])
    assert.throws(() => draXml(o, { ...dra, ...patch }));
  for (const patch of [
    { period: "2026-04" },
    { period: "2025-12" },
    { nip: "5260301700" },
    { scans: 1 },
    { sheet: { ...o.book.sheet, status: "changed" } },
  ])
    assert.throws(() => draXml({ ...o, book: { ...o.book, ...patch } }, dra));
  for (const patch of [{ scheme: "none" }, { scheme: "maly_zus_plus" }, { holiday: true }, { accident: 0 }])
    assert.throws(() => draXml({ ...o, scenario: { ...o.scenario, ...patch } }, dra));
  assert.throws(() => draXml({ ...o, person: { ...o.person, birth: "2000-01-01" } }, dra), /PESEL/);
});
test("PIT-36: annual tax, due versus paid advances and PIT/B totals reconcile", () => {
  const { o, annual } = fixture();
  const form = parseAnnual(o, annual),
    p = form.PozycjeSzczegolowe;
  assert.equal(form.Naglowek.WariantFormularza, "32");
  assert.equal(p.P_87, "150021.26");
  assert.equal(p.P_88, "30243.14");
  assert.equal(p.P_89, "119778.12");
  assert.equal(p.P_208, "1600.00");
  assert.equal(p.P_295, "118178");
  assert.equal(p.P_306, "10581");
  assert.equal(p.P_308, "7581");
  assert.equal(p.P_340, "3000");
  assert.equal(p.P_361, "2400");
  assert.equal(p.P_433, "8181.00");
  assert.equal(p.P_435, undefined);
  const b = form.Zalaczniki.Zalacznik_PIT_B.PozycjeSzczegolowe;
  assert.equal(b.P_32, p.P_89);
  assert.equal(b.P_7, p.P_87);
});
test("PIT-36L: health deduction and loss branch with an overpayment", () => {
  const { o, annual } = fixture("liniowy");
  const p = parseAnnual(o, annual).PozycjeSzczegolowe;
  assert.equal(p.P_41, "605.02");
  assert.equal(p.P_73, "117573");
  assert.equal(p.P_81, "22339");
  o.scenario.paid[5].health = 15000;
  assert.equal(parseAnnual(o, annual).PozycjeSzczegolowe.P_41, "14100.00");
  o.book.entries[1].pln = 160000;
  const loss = parseAnnual(o, annual).PozycjeSzczegolowe;
  assert.equal(loss.P_30, "0.00");
  assert.equal(loss.P_31, "10098.74");
  assert.equal(loss.P_81, "0");
  assert.equal(loss.P_146, "2400.00");
  assert.equal(loss.P_145, undefined);
});
test("PIT-28: 8.5% business, not private lease, with half the health insurance", () => {
  const { o, annual } = fixture("ryczalt");
  const p = parseAnnual(o, annual).PozycjeSzczegolowe;
  assert.equal(p.P_55, "150021.26");
  assert.equal(p.P_54, undefined);
  assert.equal(p.P_79, "100.00");
  assert.equal(p.P_105, "302.51");
  assert.equal(p.P_200, "148119");
  assert.equal(p.P_232, "12590");
  assert.equal(p.P_237, "10190");
  assert.equal(p.P_250, "250");
});
test("PIT: explicit completeness checks for periods, unresolved documents and deposits", () => {
  const { o, annual } = fixture();
  for (const patch of [
    { confirmed: false },
    { today: "2026-12-31" },
    { book: { ...o.book, period: "2026-11" } },
    { scenario: { ...o.scenario, loss: 20 } },
  ])
    assert.throws(() => annualXml({ ...o, ...patch }, annual));
  for (const patch of [
    { office: "0000" },
    { paid: [] },
    { due: Array(12).fill("") },
    { paid: Array(12).fill("250") },
    { postal: "12345" },
  ])
    assert.throws(() => annualXml(o, { ...annual, ...patch }));
  o.book.entries[1].status = "pending";
  assert.throws(() => annualXml(o, annual), /zatwierdzenie/);
});
