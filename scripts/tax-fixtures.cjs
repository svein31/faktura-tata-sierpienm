require("./register-ts.cjs");
const { defaults } = require("../src/lib/tax/statement");
const { getYearParams } = require("../src/lib/tax/constants");
const { annualXml } = require("../src/lib/tax/pit-annual");
const { draXml, draTitles } = require("../src/lib/tax/dra");
function fixture(mode = "skala", scheme = "full", rate = 8.5, cost = 30123.14) {
  const scenario = { ...defaults(), mode, scheme, rate, advances: 2400 };
  scenario.paid[5] = { social: 1600, health: 605.02, fund: 120 };
  const entries = [true, false].map((sale, i) => ({
    id: String(i),
    number: "TEST" + i,
    source: "Faktura",
    date: "2026-03-16",
    status: "accepted",
    currency: "PLN",
    amount: sale ? 150021.26 : cost,
    pln: sale ? 150021.26 : cost,
    vat: 0,
    vatMonth: "2026-03",
    sale,
  }));
  const book = {
    period: "2026-12",
    nip: "5260301706",
    company: "Test",
    entries,
    scans: 0,
    sheet: { status: "confirmed", params: getYearParams(2026) },
  };
  const o = {
    book,
    scenario,
    today: "2027-01-02",
    person: { first: "Jan", last: "Testowy", birth: "1990-01-01" },
    confirmed: true,
  };
  const annual = {
    office: "0202",
    province: "MAZOWIECKIE",
    county: "Warszawa",
    municipality: "Warszawa",
    city: "Warszawa",
    street: "Testowa",
    house: "7",
    unit: "3",
    postal: "00-001",
    due: Array(12).fill("250"),
    paid: Array(12).fill("200"),
  };
  const dra = { shortName: "TEST & SYN", pesel: "90010100009", regon: "123456785", title: draTitles[scheme] };
  return { o, annual, dra };
}
module.exports = { fixture };
if (require.main === module) {
  const fs = require("node:fs"),
    path = require("node:path"),
    out = process.argv[2];
  const write = (name, doc) => fs.writeFileSync(path.join(out, name + ".xml"), doc);
  for (const [name, mode] of [
    ["new28", "ryczalt"],
    ["new36", "skala"],
    ["new36l", "liniowy"],
  ]) {
    for (const scheme of Object.keys(draTitles)) {
      const { o, dra } = fixture(mode, scheme);
      write("kedu-" + scheme + "-" + mode, draXml(o, dra));
      if (scheme !== "ulga_na_start") {
        const { employmentSnapshot } = require("../src/lib/tax/employment");
        const jobs = [{ from: "2026-03-01", to: "2026-03-31", gross: 6000, basis: 6000 }];
        o.book.period = "2026-03";
        o.book.employment = employmentSnapshot({ jobs, payroll: [] }, o.book.period, 1, true);
        write("kedu-etat-" + scheme + "-" + mode, draXml(o, dra));
      }
    }
    for (const rate of mode === "ryczalt" ? [3, 5.5, 8.5, 10, 12, 12.5, 14, 15, 17] : [8.5]) {
      const { o, annual } = fixture(mode, "full", rate);
      write(name + "-" + rate, annualXml(o, annual));
    }
    const { o, annual } = fixture(mode, "full", 8.5, 180000);
    o.scenario.advances = 36000;
    annual.paid.fill("3000");
    write(name + "-overpaid", annualXml(o, annual));
  }
  const { vatFile } = require("./jpk-fixtures.cjs");
  write("jpk-M", vatFile());
  write("jpk-K", vatFile("2026-06", "K"));
  write("jpk-K-register", vatFile("2026-05", "K"));
}
