import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { expect } from "@playwright/test";

// Run by assistant-browser against its own Mongo replica and loopback Next server.
// The two callback domains are intercepted before any external request can leave.
export async function checkMcp({ page, errors, api, companyId, owner, other, base, db, buyer, date, context }) {
  assert.equal(new URL(base).hostname, "127.0.0.1");
  const second = await db.companyProfile.create({
    data: { userId: owner.id, nip: "5250001003", companyName: "Druga firma" },
  });
  const outsider = await db.companyProfile.create({
    data: { userId: other.id, nip: "5260301706", companyName: "Prywatna firma" },
  });
  const foreignBuyer = await db.contractor.create({
    data: { userId: other.id, companyId: outsider.id, nip: "5260301706", name: "Niewidoczny", address: {} },
  });
  const random = () => randomBytes(32).toString("base64url");
  const main = base + "/mcp";
  const call = async (method, params, token, extra = {}) =>
    fetch(main, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(token ? { authorization: "Bearer " + token } : {}),
        ...extra,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method, id: 17, params }),
    });
  const post = (path, obj) =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(obj),
    });
  const tokenPost = (p) =>
    fetch(base + "/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(p),
    });
  const unauthorized = await call("initialize", {});
  assert.equal(unauthorized.status, 401);
  const resource = unauthorized.headers.get("www-authenticate").match(/resource_metadata="([^"]+)"/)[1];
  assert.equal(resource, base + "/.well-known/oauth-protected-resource/mcp");
  const discovery = await fetch(resource);
  assert.equal(discovery.status, 200);
  const metadata = await discovery.json();
  assert.equal(metadata.resource, main);
  const oauth = await (await fetch(base + "/.well-known/oauth-authorization-server")).json();
  assert.equal(oauth.issuer, base);
  assert.equal(
    (await post("/oauth/register", { redirect_uris: ["https://example.invalid/callback"] })).status,
    400,
  );
  assert.equal((await call("tools/list", {}, null, { Origin: "https://example.invalid" })).status, 403);
  await api(other, "/api/mcp/access?companyId=" + companyId, null, 403);
  await context.route(/^https:\/\//, (r) =>
    r.fulfill({ status: 200, contentType: "text/plain", body: "Local callback" }),
  );
  await page.setViewportSize({ width: 320, height: 780 });
  async function connect(provider, drafts, deny = false) {
    const uri =
      provider === "ChatGPT"
        ? "https://chatgpt.com/connector_platform_oauth_redirect"
        : "https://claude.ai/api/mcp/auth_callback";
    const client = await post("/oauth/register", { redirect_uris: [uri], token_endpoint_auth_method: "none" });
    assert.equal(client.status, 201);
    const { client_id } = await client.json();
    const verifier = random(),
      state = random();
    const auth = new URLSearchParams({
      client_id,
      redirect_uri: uri,
      response_type: "code",
      resource: main,
      state,
      scope: "invoices",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    const url = base + "/oauth/authorize?" + auth;
    const anon = await fetch(url, { redirect: "manual" });
    assert.equal(anon.status, 307);
    assert.ok(anon.headers.get("location").includes("/login?next="));
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "Połącz z " + provider })).toBeVisible();
    assert.equal(await page.getByText("Prywatna firma").count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const submit = page.getByRole("button", { name: /Połącz wybrane/ });
    await expect(submit).toBeDisabled();
    await page.getByRole("checkbox", { name: /Pracownia Aurora/ }).check();
    if (drafts) {
      await page.getByRole("checkbox", { name: /Druga firma/ }).check();
      await page.getByRole("checkbox", { name: /Zezwól też/ }).check();
    }
    await Promise.all([
      page.waitForURL((u) => u.origin + u.pathname === uri),
      deny ? page.getByRole("button", { name: "Odmów" }).click() : submit.click(),
    ]);
    const callback = new URL(page.url()).searchParams;
    assert.equal(callback.get("state"), state);
    assert.equal(callback.get("iss"), base);
    if (deny) {
      assert.equal(callback.get("error"), "access_denied");
      assert.ok(!callback.has("code"));
      return;
    }
    const form = {
      client_id,
      grant_type: "authorization_code",
      code: callback.get("code"),
      code_verifier: verifier,
      redirect_uri: uri,
      resource: main,
    };
    assert.equal((await tokenPost({ ...form, code_verifier: random() })).status, 400);
    assert.equal((await tokenPost({ ...form, resource: "https://example.invalid/mcp" })).status, 400);
    const redemption = await Promise.all([tokenPost(form), tokenPost(form)]);
    assert.deepEqual(redemption.map((x) => x.status).sort(), [200, 400]);
    const credentials = await redemption.find((x) => x.ok).json();
    assert.ok(credentials.access_token && credentials.refresh_token);
    return { client_id, ...credentials };
  }
  await connect("Claude", false, true);
  assert.equal(await db.mcpConnection.count(), 0);
  const read = await connect("Claude", false);
  const list = async (token) => (await (await call("tools/list", {}, token)).json()).result.tools;
  const tools = await list(read.access_token);
  assert.equal(tools.length, 6);
  assert.ok(tools.every((t) => t.annotations.readOnlyHint));
  const run = async (token, name, args) => {
    const r = await call("tools/call", { name, arguments: args }, token);
    assert.equal(r.status, 200);
    return (await r.json()).result;
  };
  const args = {
    companyId,
    contractorId: buyer.id,
    paymentTermDays: 14,
    lines: [{ name: "Próbna usługa", quantity: 2, netPrice: 100, unit: "szt.", vatRate: "23" }],
  };
  assert.ok((await run(read.access_token, "create_invoice_draft", args)).isError);
  for (const id of [second.id, outsider.id])
    assert.ok((await run(read.access_token, "list_invoices", { companyId: id })).isError);
  console.log("PASS OAuth consent, deny, S256, resource, single use and isolation");
  const full = await connect("ChatGPT", true);
  const token = full.access_token;
  const init = await (await call("initialize", { protocolVersion: "2025-11-25" }, token)).json();
  assert.equal(init.result.protocolVersion, "2025-11-25");
  const modern = "2026-07-28";
  const discover = await call(
    "server/discover",
    { _meta: { "io.modelcontextprotocol/protocolVersion": modern } },
    token,
    { "mcp-protocol-version": modern, "mcp-method": "server/discover" },
  );
  assert.ok((await discover.json()).result.supportedVersions.includes(modern));
  assert.equal((await list(token)).length, 7);
  async function invoke(name, args = {}) {
    const result = await run(token, name, args);
    assert.equal(result.isError, false, result.content[0].text.slice(0, 200));
    return result.structuredContent;
  }
  assert.equal((await invoke("list_companies")).companies.length, 2);
  const contacts = await invoke("search_contractors", { companyId, query: "kosmos" });
  assert.deepEqual(
    contacts.items.map((c) => c.id),
    [buyer.id],
  );
  assert.ok(!JSON.stringify(contacts).includes("address"));
  const sale = await invoke("list_invoices", { companyId, payment: "unpaid" });
  assert.equal(sale.count, 1);
  assert.equal(sale.items[0].gross, 1230);
  const summary = await invoke("get_sales_summary", { companyIds: [companyId, second.id], from: date, to: date });
  assert.equal(summary.combined[0].gross, 1230);
  const costs = await invoke("get_expense_summary", { companyId, from: date, to: date });
  assert.equal(costs.combined[0].gross, 123);
  assert.equal((await invoke("get_cashflow", { companyId, days: 30 })).result.length, 2);
  assert.ok((await run(token, "create_invoice_draft", { ...args, contractorId: foreignBuyer.id })).isError);
  assert.ok((await run(token, "create_invoice_draft", { ...args, send: true })).isError);
  const count = await db.invoice.count();
  const draft = await invoke("create_invoice_draft", args);
  assert.equal(draft.gross, 246);
  assert.equal(draft.vat, 46);
  assert.equal((await invoke("create_invoice_draft", args)).proposalId, draft.proposalId);
  assert.equal(count, await db.invoice.count());
  const storage = JSON.stringify(await db.mcpConnection.findMany());
  assert.ok(!storage.includes(token) && !storage.includes(full.refresh_token));
  const refresh = {
    grant_type: "refresh_token",
    client_id: full.client_id,
    refresh_token: full.refresh_token,
    resource: main,
  };
  const rotated = await tokenPost(refresh);
  assert.equal(rotated.status, 200);
  assert.equal((await tokenPost(refresh)).status, 400);
  assert.equal((await call("tools/list", {}, token)).status, 401);
  const active = (await rotated.json()).access_token;
  assert.equal((await list(active)).length, 7);
  console.log("PASS tools, isolation, rotation, no invoice or tax write");
  await page.goto("/settings/integrations#ai");
  const widget = page.locator("#ai");
  await expect(widget.getByText(/Szkice AI w tej firmie/)).toBeVisible();
  await widget.locator("summary").filter({ hasText: buyer.name }).click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await widget.getByRole("button", { name: "Otwórz w kreatorze" }).click();
  await expect(page.getByRole("textbox", { name: "Nazwa pozycji 1", exact: true })).toHaveValue("Próbna usługa");
  await expect(page.locator("#invoice-contractorId")).toContainText(buyer.name);
  assert.equal(count, await db.invoice.count());
  await page.goto("/settings/integrations#ai");
  await expect(widget.getByText(/Już otwierano/)).toBeVisible();
  const [g] = (await api(owner, "/api/mcp/access?companyId=" + companyId)).connections;
  await api(owner, "/api/mcp/access", { action: "open", companyId, id: g.id, proposalId: draft.proposalId }, 409);
  await db.contractor.update({ where: { id: buyer.id }, data: { name: "Zmieniony kontrahent" } });
  await api(
    owner,
    "/api/mcp/access",
    {
      action: "open",
      companyId,
      id: g.id,
      proposalId: draft.proposalId,
      confirmOpenedAt: g.proposals[0].openedAt,
    },
    409,
  );
  assert.equal(count, await db.invoice.count());
  page.once("dialog", (d) => d.accept());
  await widget.getByRole("button", { name: "Odłącz", exact: true }).first().click();
  await expect(widget.getByRole("button", { name: "Odłącz", exact: true })).toHaveCount(1);
  assert.equal((await call("tools/list", {}, active)).status, 401);
  await db.session.deleteMany({ where: { userId: owner.id } });
  assert.equal((await call("tools/list", {}, read.access_token)).status, 401);
  assert.deepEqual(errors, []);
  console.log("PASS mobile UI, transfer to invoice creator, revoke and logout");
}
