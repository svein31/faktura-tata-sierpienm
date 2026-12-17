const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const ext = path.resolve(__dirname, "../../integrations/ezus");
const read = require(ext + "/read.js");
const nip = "5260301706";
function account(nip) {
  const base = "60000002026001" + nip;
  return String(98n - (BigInt(base + "252100") % 97n)).padStart(2, "0") + base;
}
const txt = `Składki i salda
Numer rachunku składkowego: ${account(nip)}
Salda Należne składki i wpłaty Ogółem FUS UZ
Saldo miesięczne: 2026-10 Do zapłaty bez odsetek (Winien) Nadpłata (Ma) 7 677,05 zł 0,00 zł
Saldo bieżące na dzień: 17.12.2026 Data ostatnich obrotów: 15.12.2026
Do zapłaty bez odsetek (Winien) Nadpłata (Ma)
0,00 zł 51,36 zł Zapłać
Należne składki
Wpłaty
w okresie od 01.01.2026 r. do 17.12.2026 r.
Data wpłaty   Kwota   Sposób płatności
2026-12-15 2 359,30 PLN Inne
14.11.2026 1 200,34 zł Inne`;
test("eZUS • saldo bieżące, nie miesięczne, dwa formaty dat, grosze", () => {
  const a = read(txt, nip);
  assert.deepEqual(a, {
    asof: "2026-12-17",
    due: 0,
    credit: 5136,
    rows: [
      { date: "2026-12-15", amount: 235930 },
      { date: "2026-11-14", amount: 120034 },
    ],
  });
  assert.equal(read(txt.replace("Nadpłata (Ma)\n0,00 zł", "12,13 Nadpłata (Ma)"), nip).due, 1213);
  assert.equal(read(txt.replace("14.11.2026", "2026-12-15"), nip).rows.length, 2);
});
test("eZUS • nie ujawnia danych obcej firmy i nie przyjmuje zer za brakujące wartości", () => {
  assert.throws(() => read(txt, "5250001003"), /NIP/);
  for (const [a, b] of [
    [account(nip), "00" + account(nip).slice(2)],
    ["51,36", "—"],
    ["14.11.2026", "31.11.2026"],
    ["2 359,30", "-100,00"],
    ["Data wpłaty", "Inna kolumna"],
    ["2026-12-15", "nieznana data"],
    ["Ogółem", "FUS"],
    ["1 200,34", "N/D"],
    ["Numer rachunku", "Ukryte"],
  ])
    assert.throws(() => read(txt.replace(a, b), nip));
  assert.throws(() => read(txt + txt, nip));
});
test("eZUS • pusta tabela wymaga wyraźnego komunikatu, saldo pozostaje dostępne", () => {
  const header = txt.split("2026-12-15")[0];
  assert.throws(() => read(header, nip));
  const result = read(header + "Brak wpłat", nip);
  assert.deepEqual(result.rows, []);
  assert.equal(result.credit, 5136);
});
test("eZUS • uprawnienia ograniczone do wybranej karty, bez stałych hostów", () => {
  const manifest = require(ext + "/manifest.json");
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "storage"]);
  for (const key of ["host_permissions", "content_scripts", "externally_connectable", "optional_host_permissions"])
    assert.equal(key in manifest, false);
});
test("eZUS • tylko sparowane dokumenty, bez utrwalania salda, rozłączenie i limit czasu", async () => {
  let call,
    session = {},
    now = 1,
    delivered = [];
  const context = {
    Date: { now: () => now },
    URL,
    chrome: {
      runtime: { getURL: (n) => "chrome-extension://local/" + n, onMessage: { addListener: (fn) => (call = fn) } },
      tabs: {
        onRemoved: { addListener() {} },
        sendMessage: async (tab, m, o) => {
          delivered.push([tab, m, o]);
          return m.type === "check" ? nip : true;
        },
      },
      storage: {
        session: {
          get: async () => structuredClone(session),
          set: async (p) => {
            session = structuredClone(p);
          },
          remove: async () => {
            session = {};
          },
        },
      },
    },
  };
  vm.runInNewContext(fs.readFileSync(ext + "/worker.js", "utf8"), context);
  const fp = "https://fakturaprosto.pl/tax-estimate?ezus=podglad",
    zus = "https://www.zus.pl/portal/payer";
  const run = (type, url, tab, doc = "primary", body = null) =>
    new Promise((resolve) =>
      call(
        { type, id: String(tab), body },
        { origin: new URL(url).origin, url, tab: { id: tab }, documentId: doc, frameId: 0 },
        resolve,
      ),
    );
  assert.equal(await run("start", "https://example.org/tax-estimate", 1), null);
  assert.equal(await run("start", fp.split("?")[0], 1), null);
  assert.ok(await run("start", fp, 1));
  assert.equal(await run("attach", "https://www.zus.pl.example.org/portal", 2), null);
  assert.equal((await run("attach", zus, 2)).nip, nip);
  assert.equal(await run("update", zus, 3), null);
  assert.equal(await run("update", zus, 2, "new"), null);
  assert.ok(await run("update", zus, 2, "primary", read(txt, nip)));
  assert.equal(delivered.at(-1)[0], 1);
  assert.equal(delivered.at(-1)[1].body.credit, 5136);
  assert.ok(!JSON.stringify(session).includes("5136"));
  await run("end", fp, 1);
  assert.equal(await run("update", zus, 2), null);
  await run("start", fp, 1);
  await run("attach", zus, 2);
  now = 600001;
  assert.equal(await run("update", zus, 2), null);
  assert.deepEqual(Object.keys(session), []);
});

test("eZUS • nietypowa kwota blokuje podgląd bez obcinania wartości", () => {
  for (const large of ["999 000 000,00", "1 000 000,00", "1000000.00"]) {
    assert.throws(() => read(txt.replace("51,36", large), nip), /mln/);
    assert.throws(() => read(txt.replace("2 359,30", large), nip), /mln/);
  }
  assert.throws(() => read(txt.replace("2 359,30", "999 000,00"), nip), /Suma/);
  assert.equal(read(txt.replace("51,36", "999 999,99"), nip).credit, 99999999);
});
