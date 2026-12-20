const test = require("node:test");
const assert = require("node:assert/strict");
require("../register-ts.cjs");
process.env.MCP_SIGNING_SECRET = require("node:crypto").randomBytes(32).toString("hex");
const {
  registerClient,
  clientInfo,
  authRequest,
  single,
  sameOrigin,
  ticket,
  unpack,
  credential,
  credentialId,
  newId,
  hash,
  bounded,
} = require("../../src/lib/mcp/access");
const { totals, distinctCosts, cents } = require("../../src/lib/mcp/report");
const { lineItems } = require("../../src/lib/mcp/tools");

const base = "https://fakturaprosto.pl";
const chat = "https://chatgpt.com/connector_platform_oauth_redirect";
const claude = "https://claude.ai/api/mcp/auth_callback";
const p = {
  client_id: registerClient(chat, "none", base),
  redirect_uri: chat,
  state: "user-bound",
  code_challenge_method: "S256",
  code_challenge: hash("a".repeat(43)),
  response_type: "code",
  resource: base + "/mcp",
};

test("MCP registration binds the exact provider callback, issuer and authentication method", () => {
  for (const method of ["none", "client_secret_basic", "client_secret_post"]) {
    for (const redirect of [chat, claude, "https://chatgpt.com/connector/oauth/abc-123"]) {
      const id = registerClient(redirect, method, base);
      assert.equal(clientInfo(id, base).method, method);
      assert.equal(clientInfo(id, base).redirect, redirect);
      assert.throws(() => clientInfo(id, base + ".example"));
      assert.throws(() => clientInfo(id + "x", base));
    }
  }
  for (const uri of [chat + "?next=1", chat + "/", claude + "#q", chat.replace(".com", ".com.example")])
    assert.throws(() => registerClient(uri, "none", base));
});
test("MCP requires exact resource, scope, state and S256", () => {
  assert.equal(authRequest(p, base).name, "ChatGPT");
  for (const patch of [
    { redirect_uri: claude },
    { code_challenge_method: "plain" },
    { code_challenge: "abc" },
    { response_type: "token" },
    { scope: "invoices send" },
    { state: "" },
    { resource: base + "/other" },
  ]) {
    assert.throws(() => authRequest({ ...p, ...patch }, base));
  }
  assert.throws(() => single(new URLSearchParams("state=1&state=2")));
});
test("MCP consent is bound to the session and token classes are not interchangeable", () => {
  const signed = ticket("session", new URLSearchParams(p).toString());
  assert.deepEqual(unpack("session", signed, base).p, p);
  assert.throws(() => unpack("other", signed, base));
  assert.throws(() => unpack("session", signed + "a", base));
  for (const kind of ["access", "refresh", "code"]) {
    const id = newId(),
      token = credential(kind, id);
    assert.equal(credentialId(kind, token), id);
    assert.equal(credentialId(kind, token + "a"), null);
    assert.equal(credentialId(kind === "access" ? "refresh" : "access", token), null);
  }
});
test("MCP consent rejects foreign or absent Origin and oversize bodies", async () => {
  const request = (origin, body = "{}") =>
    new Request(base + "/api/mcp/access", {
      method: "POST",
      headers: { host: "fakturaprosto.pl", ...(origin ? { origin } : {}), "content-type": "application/json" },
      body,
    });
  assert.equal(sameOrigin(request(base), true), base);
  assert.throws(() => sameOrigin(request(null), true));
  assert.throws(() => sameOrigin(request(base + ".example"), true));
  await assert.rejects(bounded(request(base, "ą".repeat(32769))), { status: 413 });
});
const item = {
  id: "1",
  party: "Test",
  nip: "5250001003",
  number: "F1",
  date: "2026-03-01",
  due: "2026-03-10",
  net: 100,
  vat: 23,
  gross: 123,
  open: 12,
  accepted: true,
  original: true,
  currency: "PLN",
  reference: "K1",
  correction: false,
};
test("MCP totals isolate currencies and count only the remaining balance past its due date", () => {
  const rows = [item, { ...item, due: "2026-03-11", open: 123 }, { ...item, currency: "EUR", open: 0 }];
  const [eur, pln] = totals(rows, "2026-03-11");
  assert.equal(eur.currency, "EUR");
  assert.equal(eur.unpaid, 0);
  assert.equal(pln.gross, 2.46);
  assert.equal(pln.unpaid, 1.35);
  assert.equal(pln.overdue, 0.12);
  for (const n of [null, NaN, Infinity, Number.MAX_SAFE_INTEGER]) assert.throws(() => cents(n));
});
test("MCP expenses exclude duplicates and unapproved purchases", () => {
  const other = { ...item, id: "3", number: "F2", reference: "K2", accepted: false };
  const { rows, duplicates } = distinctCosts([{ ...item, id: "2", original: false }, other, item]);
  assert.equal(duplicates, 1);
  assert.deepEqual(rows, [item]);
});
test("MCP invoice proposals fail closed on invalid amount, VAT, extra fields or ambiguous text", () => {
  const line = { name: " Usługa ", unit: "godz.", netPrice: 11.92, quantity: 1.125, vatRate: "23" };
  assert.equal(lineItems([line])[0].name, "Usługa");
  for (const patch of [
    { netPrice: 0 },
    { netPrice: 1.001 },
    { netPrice: Infinity },
    { quantity: -1 },
    { quantity: 0.0001 },
    { vatRate: "zw" },
    { send: true },
    { name: "A\u202eB" },
  ])
    assert.throws(() => lineItems([{ ...line, ...patch }]));
  for (const rows of [[], [null], null, Array(21).fill(line)]) assert.throws(() => lineItems(rows));
});
