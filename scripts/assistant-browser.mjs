/** Run against a local build and a disposable MongoDB replica set only. */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { PrismaClient } from "@prisma/client";
import { chromium, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import { grantComplimentaryPro } from "./ops/grant-complimentary-pro.mjs";
const mongo = await MongoMemoryReplSet.create({
  replSet: { count: 1 },
  instanceOpts: process.platform === "win32" ? [] : [{ args: ["--nounixsocket"] }],
});
const uri = mongo.getUri("vat_isolated_integration");
const db = new PrismaClient({ datasources: { db: { url: uri } } });
const native = await MongoClient.connect(uri);
const socket = createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port,
  base = "http://127.0.0.1:" + port;
await new Promise((r) => socket.close(r));
const env = {
  ...process.env,
  DATABASE_URL: uri,
  NEXTAUTH_URL: base,
  APP_URL: base,
  COOKIE_SECURE: "false",
  KSEF_PAUSE_DISPATCH: "true",
  SUPPORT_OPERATOR_EMAIL: "existing@example.invalid",
  NEXTAUTH_SECRET: randomBytes(32).toString("hex"),
  NODE_ENV: "production",
  NODE_OPTIONS: "--require=" + resolve("scripts/performance/loopback-only.cjs"),
};
let server,
  browser,
  logs = "";
try {
  const push = spawn(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], {
    env: { ...process.env, DATABASE_URL: uri },
    stdio: ["ignore", "ignore", "inherit"],
    timeout: 60000,
  });
  assert.equal((await once(push, "exit"))[0], 0);
  console.log("Created isolated DB");
  const terms = (await readFile("src/lib/legal/config.ts", "utf8")).match(/terms:\s*"([^"]+)"/)[1];
  async function actor(name) {
    const user = await db.user.create({
      data: {
        name,
        email: name + "@example.invalid",
        password: "unusable",
        termsAcceptedAt: new Date(),
        termsAcceptedVersion: terms,
        emailVerifiedAt: new Date(),
      },
    });
    const token = randomBytes(32).toString("base64url");
    await db.session.create({
      data: {
        userId: user.id,
        sessionToken: "sha256:" + createHash("sha256").update(token).digest("hex"),
        authenticatedAt: new Date(),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    return { ...user, token };
  }
  const owner = await actor("owner"),
    other = await actor("other");
  const password = randomBytes(30).toString("base64url");
  await db.user.update({ where: { id: owner.id }, data: { password: await bcrypt.hash(password, 6) } });
  const company = await db.companyProfile.create({
    data: {
      userId: owner.id,
      nip: "5260301706",
      companyName: "Pracownia Aurora",
      street: "Testowa 1",
      city: "Warszawa",
      postalCode: "00-001",
      isDefault: true,
    },
  });
  const buyer = await db.contractor.create({
    data: {
      userId: owner.id,
      companyId: company.id,
      name: "Studio Kosmos",
      nip: "5250001003",
      address: { country: "PL" },
    },
  });
  const date = process.argv.includes("--filings") || process.argv.includes("--employment") ? "2026-09-10" : new Date(Date.now() - 86400000 * 10).toISOString().slice(0, 10);
  const portalToken = randomBytes(32).toString("base64url");
  const mailSecret = randomBytes(32).toString("hex");
  env.FP_INBOXES = JSON.stringify({
    [company.id]: { address: "koszty@example.invalid", token: mailSecret, ownerId: owner.id, ocr: false },
  });
  const invoice = await db.invoice.create({
    data: {
      userId: owner.id,
      sellerCompanyId: company.id,
      contractorId: buyer.id,
      number: "FV/09/1",
      shareToken: portalToken,
      type: "sale",
      status: "issued",
      documentStatus: "issued",
      issuedAt: new Date(date),
      issueDate: date,
      saleDate: date,
      dueDate: date,
      currency: "PLN",
      totalNet: 1000,
      totalVat: 230,
      totalGross: 1230,
      lines: [{ id: "l", name: "Usługa", quantity: 1, unit: "szt.", netPrice: 1000, vatRate: "23" }],
    },
  });
  await db.expense.create({
    data: {
      userId: owner.id,
      companyId: company.id,
      contractorName: buyer.name,
      nip: buyer.nip,
      number: "FZ/09/7",
      issueDate: date,
      workflowStatus: "verified",
      totalNet: 100,
      totalVat: 23,
      totalGross: 123,
      ksefRefNumber: "5250001003-20260910-000000000001-AF",
      receivedAt: date,
    },
  });
  console.log("Created fixtures");
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  server.stdout.on("data", (d) => (logs += d));
  server.stderr.on("data", (d) => (logs += d));
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs);
    try {
      if ((await fetch(base + "/api/health")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  async function api(actor, path, data, status = 200, method = data ? "POST" : "GET") {
    console.log("Request", path, status);
    const res = await fetch(base + path, {
      signal: AbortSignal.timeout(20000),
      method,
      headers: { Origin: base, "Content-Type": "application/json", Cookie: "auth_session=" + actor.token },
      body: data ? JSON.stringify(data) : undefined,
    });
    const text = await res.text();
    assert.equal(res.status, status, path + " " + text.slice(0, 400));
    assert.match(res.headers.get("cache-control"), /no-store/);
    return res.headers.get("content-type").includes("xml") ? text : JSON.parse(text);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined });
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 940 } });
  const version = (await readFile("src/lib/cookie-consent.ts", "utf8")).match(
    /COOKIE_CONSENT_VERSION\s*=\s*"([^"]+)"/,
  )[1];
  await context.addCookies([
    { name: "auth_session", value: owner.token, url: base },
    {
      name: "fakturo_consent",
      value: encodeURIComponent(JSON.stringify({ version, analytics: false })),
      url: base,
    },
  ]);
  const page = await context.newPage();

  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);

  const companyId = company.id,
    month = date.slice(0, 7);
  if(process.argv.includes("--employment")){
    const {checkEmployment}=await import("./employment-browser.mjs")
    await checkEmployment({page,errors,api,companyId,owner,other,db,password})
  }else if(process.argv.includes("--mcp")){
    const {checkMcp}=await import("./mcp-browser.mjs")
    await checkMcp({page,errors,api,companyId,owner,other,base,db,buyer,date,context})
  }else if(process.argv.includes("--ezus")){
    const {checkEzus}=await import("./ezus-browser.mjs")
    await checkEzus({page,errors})
  }else if(process.argv.includes("--filings")){
    const {checkFilings}=await import("./filing-browser.mjs")
    await checkFilings({page,errors,api,companyId,owner,other})
  }else if(process.argv.includes("--workflows")){
    const {checkWorkflows}=await import("./workflow-checks.mjs")
    await checkWorkflows({api,base,context,owner,other,companyId,company,password,page,db,errors})
  }else{
  const assistant = "/api/assistant?companyId=" + companyId;
  await api(other, assistant, null, 403);
  await api(other, "/api/assistant/archive?companyId=" + companyId, null, 403);
  const report = await api(owner, assistant);
  assert.equal(report.documents, 2);
  const cp = "/api/accountant/checkpoint";
  const path = cp + "?companyId=" + companyId + "&month=" + month;
  const draft = await api(owner, path);
  const vote = { companyId, month, revision: draft.revision, confirm: true };
  assert.equal((await api(owner, cp, vote)).owner, true);
  await api(other, cp, vote, 403);
  await db.companyMember.create({
    data: {
      companyId,
      userId: other.id,
      role: "accountant",
      canIssueInvoices: false,
      canExport: true,
      canRecordPayments: false,
    },
  });
  assert.equal((await api(other, assistant)).banking, false);
  const category = "/api/assistant/category";
  const rule = {
    companyId,
    contractorName: "Studio Kosmos",
    nip: "5250001003",
    category: "marketing",
    action: "set",
    version: null,
  };
  await api(other, category, rule, 403);
  const savedRule = await api(owner, category, rule);
  assert.ok(savedRule.version);
  await api(owner, category, rule, 409);
  const hint = await api(other, category, { ...rule, action: "lookup" });
  assert.equal(hint.category, "marketing");
  assert.equal(hint.write, false);
  await api(owner, category, { ...rule, version: savedRule.version, action: "delete" });
  assert.equal((await api(owner, category, { ...rule, action: "lookup" })).category, null);
  await api(other, assistant, { confirm: true, question: "Pytanie" }, 403);
  const both = await api(other, cp, vote);
  assert.ok(both.owner && both.accountant);
  await db.invoice.update({ where: { id: invoice.id }, data: { version: { increment: 1 } } });
  await api(owner, cp, vote, 409);
  assert.equal((await api(owner, path)).owner, false);
  const pair = "/api/documents/pair";
  const generate = () => api(owner, pair, { companyId, action: "create" });
  const upload = async (token) => {
    const form = new FormData();
    form.set("file", new Blob([Buffer.from([255, 216, 255, 1, 2, 3])], { type: "image/jpeg" }), "phone.jpg");
    return fetch(base + "/api/documents", {
      method: "POST",
      headers: { Origin: base, "x-capture-code": token },
      body: form,
    });
  };
  const expired = await generate();
  await db.workspaceCommand.update({
    where: { id: expired.id },
    data: { createdAt: new Date(Date.now() - 181000) },
  });
  assert.equal((await upload(expired.token)).status, 410);
  const code = await generate();
  const receipts = await Promise.all([upload(code.token), upload(code.token)]);
  assert.deepEqual(receipts.map((r) => r.status).sort(), [200, 410]);
  const receipt = await api(owner, pair, { action: "poll", id: code.id, companyId });
  assert.ok(receipt.documentId);
  assert.equal(await db.expenseScan.count({ where: { companyId } }), 1);
  await api(other, pair, { action: "poll", id: code.id, companyId }, 410);
  assert.equal((await upload(code.token)).status, 410);
  for (const [url, name] of [
    ["/dashboard", "dashboard"],
    ["/dashboard/assistant", "assistant"],
    ["/documents", "documents"],
    ["/accountant/portal?month=" + month, "accountant"],
    ["/invoices/new", "invoice"],
  ]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    console.log("Checking", url);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 980 });
      await page.waitForTimeout(300);
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
      console.log(width, scroll);
      if (process.env.SCREENSHOTS) await page.screenshot({ path: "../app-" + name + width + ".png" });
      assert.ok(scroll <= width + 1);
    }
    await page.setViewportSize({ width: 1280, height: 940 });
    if (name === "dashboard") {
      await page.getByRole("button", { name: "Dostosuj widok" }).first().click();
      await page.getByLabel("Skróty branżowe").selectOption("service");
      await page.getByRole("button", { name: "Gotowe", exact: true }).click();
      await expect(
        page
          .getByRole("navigation", { name: "Skróty na pulpicie" })
          .getByRole("link", { name: /Zlecenia i czas/ }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Dostosuj widok" }).first().click();
      await page.getByLabel("Skróty branżowe").selectOption("standard");
      await page.getByText("Układ pulpitu", { exact: true }).click();
      await page.getByRole("button", { name: "W dół · Skróty" }).click();
      await page.getByRole("button", { name: "Pełna szerokość · Przychody" }).click();
      await page.getByText("Przywróć układ pulpitu", { exact: true }).click();
      await page.getByRole("button", { name: "Prosty", exact: true }).click();
      await page.getByRole("button", { name: "Gotowe", exact: true }).click();
      await page.reload();
      await expect(page.getByRole("button", { name: "Magazyn i usługi", exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Dostosuj widok" }).first().click();
      await page.getByRole("button", { name: "Cofnij zmianę" }).click();
      await page.getByRole("button", { name: "Gotowe", exact: true }).click();
      await page
        .getByRole("button", { name: /Ukryj kwoty/ })
        .first()
        .click();
      await expect(page.getByText("Kwoty ukryte", { exact: false })).toBeVisible();
      await page.getByRole("button", { name: "Pokaż kwoty" }).first().click();
    }
    if (name === "assistant") {
      await expect(page.getByText("Prognoza przepływów")).toBeVisible();
      await page.getByRole("button", { name: "Kto nie zapłacił?" }).click();
      await expect(page.getByText(/Termin · .*w bieżącym zestawieniu/)).toBeVisible();
      await page.getByRole("button", { name: "Więcej pytań" }).click();
      await page.getByRole("button", { name: "Przygotuj fakturę" }).click();
      await expect(page.getByRole("link", { name: "Przygotuj kopię →" })).toHaveAttribute(
        "href",
        "/invoices/new?cloneFrom=" + invoice.id,
      );
      await page.getByRole("button", { name: "Porównaj miesiące" }).click();
      await expect(page.getByText("Sprzedaż i zakupy brutto · PLN")).toBeVisible();
      await page.getByRole("button", { name: "Co jeśli wydam 500 zł?" }).click();
      await page.getByLabel("Wolne środki przed zakupem w PLN").fill("700");
      await expect(page.getByText(/200,00.*Jednorazowy wydatek/)).toBeVisible();
      for (const field of ["Saldo konta", "VAT", "PIT lub CIT", "ZUS"])
        await page.getByLabel(field + " · zł", { exact: true }).fill("100");
      await page.getByLabel("Opóźnienie wpływów").selectOption("7");
      await expect(page.getByText(/Pierwszy niedobór/)).toBeVisible();
      await page.getByText("Raport miesięczny i stałe opłaty").click();
      await expect(page.getByText("Które opłaty nadal są potrzebne?")).toBeVisible();
      await page.getByRole("button", { name: "Próba z CSV" }).click();
      await page.getByLabel("Próbny import CSV").setInputFiles("public/proba-faktur.csv");
      await expect(page.getByText(/Rozpoznane wiersze · 2/)).toBeVisible();
      await page.getByText(/Dopasuj kolumny/).click();
      await page.getByLabel("Źródło CSV").selectOption({ label: "Fakturownia" });
      await expect(page.getByText(/Rozpoznane wiersze/)).toHaveCount(0);
      await page.getByRole("button", { name: "Przelicz podgląd" }).click();
      await page.getByText("Sprawdź i zapisz partię (2)").click();
      await page.getByRole("button", { name: "Zapisz w archiwum (2)" }).click();
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Wycofaj import" }).click();
      await expect(page.getByText("Wycofano import.")).toBeVisible();
      const original = await db.contractor.count({ where: { companyId } });
      const catalogPosts = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/api/contractors/import")) catalogPosts.push(r.postDataJSON());
      });
      await page.getByLabel("Próbny import CSV").setInputFiles({
        name: "faktury.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          "Numer;Data;Termin płatności;Brutto;Waluta;Zapłacono;Kontrahent;NIP kontrahenta;Ulica kontrahenta;Miasto kontrahenta;Kod pocztowy kontrahenta\nA;2025-01-03;2025-01-20;250;PLN;0;Test CSV;1234563218;Testowa 1;Poznań;60-001\nB;2025-01-05;2025-01-15;100;PLN;0;Test CSV;1234563218;Testowa 1;Poznań;60-001",
        ),
      });
      await page.getByRole("button", { name: "Przejrzyj po kolei" }).click();
      await page.getByRole("button", { name: "Następna", exact: true }).click();
      await expect(page.getByText("2 z 2", { exact: true })).toBeVisible();
      await page.getByText("Przenieś kontrahentów z tego pliku").click();
      assert.equal(catalogPosts.length, 0);
      await page.getByRole("button", { name: "Sprawdź w kartotece" }).click();
      await page
        .getByRole("checkbox", { name: /Test CSV/ })
        .first()
        .check({ timeout: 8000 });
      assert.equal(await db.contractor.count({ where: { companyId } }), original);
      assert.equal(catalogPosts.length, 1);
      assert.equal(catalogPosts[0].action, "preview");
      assert.ok(!JSON.stringify(catalogPosts[0]).includes("250"));
      await page.getByRole("button", { name: "Zapisz wybranych (1)" }).click();
      await expect(page.getByText(/Dodano do kartoteki · 1/)).toBeVisible();
      assert.equal(await db.contractor.count({ where: { companyId } }), original + 1);
      assert.equal(await db.invoice.count({ where: { sellerCompanyId: companyId } }), 1);
    }
    if (name === "documents") {
      let value;
      page.on("response", async (r) => {
        if (r.url().includes(pair)) {
          try {
            const d = await r.json();
            if (d.token) value = d.token;
          } catch {}
        }
      });
      await page.getByRole("button", { name: "Skanuj telefonem" }).click();
      await expect.poll(() => Boolean(value)).toBeTruthy();
      const phone = await browser.newPage({ viewport: { width: 375, height: 720 } });
      await phone.goto(base + "/capture#" + value);
      await phone.getByLabel("Zdjęcie dokumentu").setInputFiles({
        name: "photo.jpg",
        mimeType: "image/jpeg",
        buffer: Buffer.from([255, 216, 255, 5, 4, 3]),
      });
      await phone.getByRole("button", { name: "Prześlij do skrzynki" }).click();
      await expect(phone.getByText("Zdjęcie przekazane")).toBeVisible();
      await expect(page.getByText(/Zdjęcie z telefonu odebrane/)).toBeVisible({ timeout: 12000 });
      await phone.close();
    }
    if (name === "accountant") {
      await page.getByText("Pytanie lub odpowiedź do dokumentu").first().click();
      await page.getByRole("button", { name: "Tak", exact: true }).first().click();
      await expect.poll(() => db.documentComment.count({ where: { message: "Tak" } })).toBe(1);
    }
    if (name === "invoice") {
      await page.getByRole("button", { name: "Podyktuj", exact: true }).first().click();
      await page.getByLabel("Treść pozycji").fill("Projekt logo 2 godziny po 150 zł netto VAT 23 procent");
      await page.getByRole("button", { name: "Dodaj do formularza" }).click();
      assert.ok(
        await page.evaluate(() =>
          [...document.querySelectorAll("input,textarea")].some((el) => el.value === "Projekt logo"),
        ),
      );
    }
  }
  console.log("Checking additional company workflows");
  await api(other, "/api/assistant/archive?companyId=" + companyId);
  await api(other, "/api/assistant/archive", { companyId, action: "save", rows: [] }, 403);
  await api(other, "/api/orders/shop?companyId=" + companyId, null, 403);
  await api(owner, "/api/orders/shop?companyId=" + companyId);
  const mail = async (secret) => {
    const form = new FormData();
    form.set("file", new Blob([Buffer.from([255, 216, 255, 1, 2, 7])], { type: "image/jpeg" }), "mail.jpg");
    return fetch(base + "/api/documents", {
      method: "POST",
      headers: { "x-fp-inbox": companyId, authorization: "Bearer " + secret },
      body: form,
    });
  };
  assert.ok([401, 403].includes((await mail("invalid")).status));
  const received = await mail(mailSecret);
  assert.equal(received.status, 201);
  assert.deepEqual(await received.json(), { received: true, queued: false });
  await page.goto("/orders");
  const create = page.getByRole("button", { name: "Nowe zlecenie", exact: true });
  await create.click();
  const title = page.getByRole("dialog").getByRole("textbox").first();
  await title.fill("Robocze zlecenie 123");
  await expect(page.getByText("Szkic w tej karcie", { exact: true })).toBeVisible();
  await page.reload();
  await create.click();
  await page.getByRole("button", { name: "Przywróć szkic" }).click();
  await expect(title).toHaveValue("Robocze zlecenie 123");
  console.log("PASS order recovery");
  await page.goto("/tax-estimate");
  await page.getByText("Porównaj trzy formy opodatkowania JDG").click();
  await expect(page.getByRole("heading", { name: "Liniowy", exact: true })).toBeVisible();
  console.log("PASS tax comparison");
  await page.goto("/portal/" + portalToken);
  const unlock = async () => {
    await page.getByText("Moje faktury i oferty na tym urządzeniu").click();
    await page.getByLabel("Osobne hasło historii").fill("Synthetic-only 1234");
    await page.getByRole("button", { name: "Utwórz lub odblokuj" }).click();
  };
  await unlock();
  await page.getByRole("button", { name: "Dodaj bieżący dokument" }).click();
  await expect(page.getByRole("link", { name: /FV\/09\/1/ })).toBeVisible();
  const saved = await page.evaluate(() => localStorage.getItem("fp:portal:v1"));
  assert.ok(saved && !saved.includes(portalToken));
  await page.reload();
  await unlock();
  await page.getByRole("button", { name: "Usuń z listy" }).click();
  await expect(page.getByRole("button", { name: "Dodaj bieżący dokument" })).toBeEnabled();
  console.log("PASS portal history");
  assert.deepEqual(errors, []);
  console.log("PASS company assistant");
  }
} catch (err) {
  console.error(logs.slice(-1500));
  throw err;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
  await native.close();
  await db.$disconnect();
  await mongo.stop();
}
