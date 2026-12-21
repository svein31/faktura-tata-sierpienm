require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { NextRequest } = require("next/server");
const { middleware } = require("../../src/middleware");
const { taxDestination } = require("../../src/lib/tax/navigation");

function login(query) {
  const res = middleware(new NextRequest("https://fakturaprosto.pl/tax-estimate?" + query));
  assert.equal(res.status, 307);
  const loc = new URL(res.headers.get("location"));
  assert.equal(loc.origin, "https://fakturaprosto.pl");
  assert.equal(loc.pathname, "/login");
  assert.deepEqual([...loc.searchParams.keys()], ["next"]);
  return loc.searchParams.get("next");
}
test("resume only the requested tax view, never payroll or another destination", () => {
  assert.equal(
    login("section=etat&mode=ryczalt&month=2026-11&gross=7000&next=https://example.com&nip=123&companyId=5"),
    "/tax-estimate?month=2026-11&mode=ryczalt&section=etat",
  );
  assert.equal(login("mode=skala&month=2025-01"), "/tax-estimate?month=2025-01&mode=skala");
  assert.equal(login("mode=cit&section=etat"), "/tax-estimate?mode=cit");
  assert.equal(login("ezus=podglad&month=2027-01&section=etat"), "/tax-estimate?ezus=podglad");
});
test("unsupported, duplicate and malformed tax navigation fields are ignored", () => {
  for (const bad of [
    "month=2026-00",
    "month=2026-13",
    "month=1980-12",
    "month=2026-11&month=2026-12",
    "mode=abc",
    "mode=skala&mode=liniowy",
    "section=unknown",
    "mode=skala%26section%3Detat",
    "month=2026-11%0D%0A",
  ])
    assert.equal(login(bad), "/tax-estimate", bad);
});
test("only fixed internal destinations pass to the expired session check", () => {
  const response = middleware(
    new NextRequest("https://fakturaprosto.pl/tax-estimate?month=2026-11&mode=liniowy&section=etat&salary=5000", {
      headers: { cookie: "auth_session=expired", "x-fp-tax-return": "https://example.com" },
    }),
  );
  const destination = response.headers.get("x-middleware-request-x-fp-tax-return");
  assert.equal(destination, "/tax-estimate?month=2026-11&mode=liniowy&section=etat");
  assert.equal(taxDestination(new URL(destination, "https://fakturaprosto.pl").searchParams), destination);
});
