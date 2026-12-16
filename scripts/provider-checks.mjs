import jpkFixtures from "./jpk-fixtures.cjs";
/** Only invoked by assistant-browser against its own temporary replica. No external credentials or network. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import Stripe from "stripe";
import { expect } from "@playwright/test";
export async function providers({
  api,
  page,
  owner,
  other,
  companyId,
  invoice,
  portalToken,
  buyer,
  uri,
  db,
  errors,
  base,
}) {
  assert.equal(new URL(base).hostname, "127.0.0.1");
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/vat_isolated_integration/);
  const ref = "/api/projects?report=clients&companyId=" + companyId;
  await api(other, ref, null, 403);
  await api(other, "/api/assistant/filings?companyId=" + companyId, null, 403);
  const project = await db.project.create({ data: { companyId, name: "Projekt testowy" } });
  const entries = [
    { kind: "invoice", sourceId: invoice.id },
    { kind: "time", currency: "PLN", minutes: 60, hourlyCost: 50, workDate: invoice.issueDate },
    { kind: "expense", sourceId: (await db.expense.findFirstOrThrow({ where: { companyId } })).id },
  ];
  for (const item of entries)
    await db.projectEntry.create({
      data: {
        id: randomBytes(12).toString("hex"),
        companyId,
        projectId: project.id,
        createdBy: owner.id,
        ...item,
      },
    });
  const first = await api(owner, ref);
  assert.equal(first.rows[0].cost, 15000);
  assert.equal(first.rows[0].profit, 85000);
  console.log("PASS client report for sale, expense, labour and cross-company denial");
  const order = {
    companyId,
    number: "WooCommerce/12",
    title: "Test",
    contractorId: buyer.id,
    totalNet: 100,
    totalGross: 123,
    currency: "PLN",
  };
  await api(owner, "/api/orders", order, 201);
  await api(owner, "/api/orders", order, 409);
  await api(owner, "/api/orders", { ...order, number: "Allegro/123", totalNet: undefined }, 400);
  console.log("PASS shop order repeat and explicit net value");
  const mf = "/api/assistant/filings?companyId=" + companyId;
  assert.equal((await api(owner, mf)).live, false);
  await api(owner, mf, { live: true, action: "status" }, 409);
  await api(owner, mf, { live: false, action: "check", document: Buffer.from("<bad/>").toString("base64") }, 422);
  const input = { live: false, action: "prepareJpk", document: jpkFixtures.example.toString("base64") };
  const pack = await api(owner, mf, input);
  assert.equal(pack.year, "2026-04");
  const signed = jpkFixtures.signedExample(pack.manifest);
  const post = {
    live: false,
    action: "sendJpk",
    pack,
    document: signed.toString("base64"),
    hash: pack.hash,
    confirm: "",
  };
  await api(owner, mf, post, 400);
  await api(owner, mf, { ...post, confirm: "TEST", pack: { ...pack, year: "2026-03" } }, 409);
  assert.equal((await api(owner, mf)).history.length, 0);
  console.log("PASS MF owner, mode, confirmation and JPK package boundaries");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dashboard/assistant");
    await page.getByText("Symulator decyzji · 12 miesięcy", { exact: true }).click();
    await page.getByLabel("Saldo początkowe").fill("1000");
    await page.getByLabel("Wpływy miesięczne").fill("2000");
    await page.getByLabel("Wydatki miesięczne").fill("1900");
    await page.getByLabel("Miesięczny koszt pracodawcy").fill("400");
    await expect(page.getByText("Różnica po roku")).toBeVisible();
    await page.getByText("Pokaż miesiąc po miesiącu").click();
    await page.getByText("Rentowność klientów", { exact: true }).click();
    await page.getByRole("button", { name: "Oblicz ranking" }).click();
    await expect(page.getByText("Studio Kosmos · PLN", { exact: true })).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (width === 320) {
      await page.getByText("Deklaracje i potwierdzenia", { exact: true }).click();
      await page.getByRole("button", { name: "Otwórz bramkę MF" }).click();
      await page.getByText("Wyślij JPK_V7M lub JPK_V7K · wersja 3", { exact: true }).click();
      await page
        .getByLabel("1. Plik JPK")
        .setInputFiles({ name: "sample.xml", mimeType: "application/xml", buffer: jpkFixtures.example });
      await page.getByRole("button", { name: "Przygotuj paczkę" }).click();
      await expect(page.getByText("JPK_V7M (3) · 2026-04", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Wyślij testowy JPK" })).toBeDisabled();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      console.log("PASS JPK mobile package, send remains locked");
    }
    console.log("PASS finance " + width);
  }
  assert.deepEqual(errors, []);
  const require = createRequire(import.meta.url);
  require("./register-ts.cjs");
  const key = "sk_" + "live_" + randomBytes(20).toString("hex"),
    webhook = "whsec_" + randomBytes(18).toString("hex");
  const cfg = {
    live: true,
    key,
    webhook,
    account: "acct_fixture",
    ownerId: owner.id,
    origin: "https://example.invalid",
  };
  Object.assign(process.env, {
    DATABASE_URL: uri,
    CONTEXT: "local-simulation",
    FP_MERCHANT_SESSIONS: "{}",
    FP_BLIK: JSON.stringify({ [companyId]: cfg }),
  });
  const original = globalThis.fetch;
  globalThis.prisma = db;
  const { POST: pay } = require("../src/app/api/portal/[token]/blik/route.ts");
  const { POST: hook } = require("../src/app/api/webhooks/blik/route.ts");
  const { offerBlik } = require("../src/lib/assistant/blik.ts");
  const updated = await db.invoice.update({ where: { id: invoice.id }, data: { paymentMethod: "blik" } });
  assert.equal(offerBlik(updated), undefined);
  process.env.CONTEXT = "production";
  let session,
    creates = 0;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer " + key);
    if (url === "https://api.stripe.com/v1/account") return Response.json({ id: cfg.account });
    if (url === "https://api.stripe.com/v1/checkout/sessions") {
      creates++;
      const p = options.body;
      const id = "cs_live_fixture";
      session = {
        id,
        mode: "payment",
        payment_method_types: ["blik"],
        status: "open",
        payment_status: "unpaid",
        url: "https://checkout.stripe.com/c/pay/" + id,
        amount_total: 123000,
        expires_at: Number(p.get("expires_at")),
        livemode: true,
        currency: "pln",
        metadata: Object.fromEntries(
          ["invoiceId", "companyId", "fpAttempt", "version"].map((k) => [k, p.get("metadata[" + k + "]")]),
        ),
      };
    }
    assert.ok(url.startsWith("https://api.stripe.com/v1/checkout/sessions"));
    return Response.json(session);
  };
  try {
    const start = () =>
      pay(
        new Request("https://example.invalid/api/portal/" + portalToken + "/blik", {
          method: "POST",
          body: JSON.stringify(offerBlik(updated)),
        }),
        { params: Promise.resolve({ token: portalToken }) },
      );
    const r = await start();
    assert.equal(r.status, 200, await r.text());
    assert.equal((await start()).status, 200);
    assert.equal(creates, 1);
    session.status = "complete";
    session.payment_status = "paid";
    session.payment_intent = {
      amount_received: 123000,
      currency: "pln",
      status: "succeeded",
      latest_charge: {
        id: "ch_synthetic",
        amount: 123000,
        currency: "pln",
        refunded: false,
        amount_refunded: 0,
        disputed: false,
        paid: true,
        created: Math.floor(Date.now() / 1000),
      },
    };
    const body = JSON.stringify({
      id: "evt_fixture",
      object: "event",
      type: "checkout.session.completed",
      livemode: true,
      data: { object: session },
    });
    const send = (secret) =>
      hook(
        new Request("https://example.invalid/api/webhooks/blik?companyId=" + companyId, {
          method: "POST",
          body,
          headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret }) },
        }),
      );
    assert.equal((await send("bad")).status, 400);
    assert.equal(await db.paymentRecord.count(), 0);
    assert.equal((await send(webhook)).status, 200);
    assert.equal((await send(webhook)).status, 200);
    assert.equal(await db.paymentRecord.count(), 1);
    assert.equal((await db.invoice.findUnique({ where: { id: invoice.id } })).paidAmount, 1230);
    console.log("PASS two Checkout requests, rejected signature and repeated Stripe event produce one payment");
    const { reportId } = require("../src/lib/assistant/sms.ts"),
      { GET: report } = require("../src/app/api/due-reminders/report/route.ts");
    const reportKey = randomBytes(28).toString("hex");
    process.env.FP_SMS = JSON.stringify({
      [companyId]: { from: "Test", token: randomBytes(25).toString("hex"), reportKey },
    });
    const d = await db.dueReminderDelivery.create({
      data: {
        settingId: invoice.id,
        companyId,
        eventKey: "test",
        channel: "smsapi-v1",
        stage: "before",
        dueDate: invoice.dueDate,
        status: "sent",
        messageId: "msg1",
      },
    });
    const callback = async (secret, code) =>
      report(
        new Request(
          "https://example.invalid/?MsgId=msg1&idx=" + reportId(d.id, secret, d.eventKey) + "&status=" + code,
        ),
      );
    const getDelivery = async () =>
      (await db.dueReminderDelivery.findUniqueOrThrow({ where: { id: d.id } })).status;
    await callback("wrong", "404");
    assert.equal(await getDelivery(), "sent");
    await callback(reportKey, "404");
    await callback(reportKey, "403");
    assert.equal(await getDelivery(), "sms_delivered");
    console.log("PASS SMS status correlation and late callback");
    const { changeConsent, activeFeed } = require("../src/lib/banking/consent.ts");
    const institutionId = "EXAMPLE_PL",
      origin = "https://example.invalid",
      iban = "PL61109010140000071219812874";
    const rid = "65ec11d3-af3c-49cc-a928-265601245c11",
      aid = "ee4aaed3-b64c-4ccb-911a-cedfde44639f";
    const link = "https://ob.gocardless.com/psd2/start/fixture";
    process.env.BANK_STATEMENT_FEEDS = JSON.stringify({
      [companyId]: { provider: "gocardless", refresh: "r".repeat(32), institutionId, ownerId: owner.id, origin },
    });
    let reference;
    globalThis.fetch = async (url, options) => {
      const prefix = "https://bankaccountdata.gocardless.com/api/v2/";
      assert.ok(url.startsWith(prefix));
      const path = url.slice(prefix.length);
      if (path === "token/refresh/") return Response.json({ access: "sample" });
      assert.equal(options.headers.Authorization, "Bearer sample");
      if (path === "requisitions/") {
        const body = JSON.parse(options.body);
        assert.equal(body.redirect, origin + "/settings/integrations");
        reference = body.reference;
        return Response.json({ id: rid, reference, institution_id: institutionId, link });
      }
      if (path === "requisitions/" + rid + "/") {
        if (options.method === "DELETE") return new Response(null, { status: 204 });
        return Response.json({ id: rid, reference, institution_id: institutionId, status: "LN", accounts: [aid] });
      }
      if (path === "accounts/" + aid + "/") return Response.json({ status: "READY", id: aid, iban });
      throw Error("Unexpected bank service");
    };
    const consent = (a) => changeConsent(companyId, owner.id, a, origin);
    assert.equal(await activeFeed(companyId), undefined);
    assert.equal((await consent("start")).link, link);
    assert.equal(await activeFeed(companyId), undefined);
    await db.companyProfile.update({
      where: { id: companyId },
      data: { bankAccount: "PL0012345678901234567890123456" },
    });
    await assert.rejects(consent("finish"), /Rachunek nie jest gotowy/);
    await db.companyProfile.update({ where: { id: companyId }, data: { bankAccount: iban } });
    assert.equal((await consent("finish")).bank.status, "linked");
    assert.equal((await activeFeed(companyId)).accountId, aid);
    assert.equal((await consent("disconnect")).bank.status, "off");
    assert.equal(await activeFeed(companyId), undefined);
    console.log("PASS bank consent, IBAN mismatch, activation and cancellation");
  } finally {
    globalThis.fetch = original;
    await (await globalThis.authRateLimitClient)?.close();
  }
}
