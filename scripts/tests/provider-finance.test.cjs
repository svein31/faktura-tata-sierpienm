require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { simulate, rankClients } = require("../../src/lib/assistant/decisions");
const { bankFeed, readBankFeed } = require("../../src/lib/banking/feed");
const { bookedStatement } = require("../../src/lib/banking/ais");
const { parseStatement } = require("../../src/lib/banking/statement-parser");
const { inspectPit, mfRequest, parseReply, filingConfig } = require("../../src/lib/assistant/filing");
const { reportId, reportState, authenticReport, smsSubmit } = require("../../src/lib/assistant/sms");
const { sessionBody, confirmed, openUrl, merchant, offerBlik } = require("../../src/lib/assistant/blik");
const { shopPage } = require("../../src/lib/assistant/shops");
const companyId = "a".repeat(24),
  ownerId = "b".repeat(24),
  invoiceId = "c".repeat(24);
function env(t, name, value) {
  let prev = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (prev === undefined) delete process.env[name];
    else process.env[name] = prev;
  });
}
test("12 months and 6 decisions use grosz precision and a one-off only once", () => {
  const change = (kind, a, b) => simulate("2026-12-16", kind, 3, ["-1,10", "2000", "1500", a, b]);
  for (const [k, a, b, delta] of [
    ["hire", "99.99", "100", -109990],
    ["buy", "1000", "2", -102000],
    ["lease", "20", "5", -20500],
    ["prices", "1.5", "1000", 15000],
    ["loss", "500", "200", -300000],
    ["costs", "10", "20", -2000],
  ]) {
    const rows = change(k, a, b);
    assert.equal(rows[0].month, "2027-01");
    assert.equal(rows[1].difference, 0);
    assert.equal(rows[11].month, "2027-12");
    assert.equal(rows[11].base, 599890);
    assert.equal(rows[11].difference, delta);
  }
  for (const v of ["1e5", "-1", "1.005", "Infinity", ""]) assert.equal(change("buy", v, "0"), undefined);
  assert.equal(change("prices", "10", "2001"), undefined);
  assert.equal(change("costs", "1.5", "1")[2].difference, -2);
});
test("client ranking separates currencies, mixed projects, costs, labour and payment delay", () => {
  const sale = {
    id: 1,
    contractorId: "a",
    totalNet: 15000,
    status: "paid",
    currency: "PLN",
    dueDate: "2026-11-12",
    payments: [{ paidAt: new Date("2026-11-14T23:03:00Z") }],
  };
  const totals = [{ currency: "PLN", totalCost: 4000, time: 1000, minutes: 120 }];
  const r = rankClients(
    [
      sale,
      { ...sale, id: 2, contractorId: "b", totalNet: 500 },
      { ...sale, id: 3, currency: "EUR", payments: [] },
    ],
    [
      { clients: ["a"], totals },
      { clients: ["a", "b"], totals },
    ],
    new Set([1, 2]),
    new Map([
      ["a", "A"],
      ["b", "B"],
    ]),
  );
  assert.equal(r.rows.length, 3);
  assert.equal(r.undated, 1);
  assert.equal(r.unallocated, 1);
  assert.equal(r.rows[1].profit, 1100000);
  assert.equal(r.rows[1].delay, 3);
  assert.equal(r.rows[1].minutes, 120);
  assert.equal(r.rows[1].missing, true);
  assert.equal(r.rows[0].cost, 0);
});
const iban = "PL61109010140000071219812874",
  accountId = "00000000-0000-0000-0000-000000000000";
const tx = {
  transactionId: "abc",
  bookingDate: "2026-10-10",
  transactionAmount: { amount: "-1.10", currency: "PLN" },
  creditorName: "A & B",
  remittanceInformationUnstructured: "X</Ustrd>",
};
test("linked bank pulls booked transactions only, refuses a foreign account and duplicates", async (t) => {
  const feed = bankFeed(
    companyId,
    JSON.stringify({ [companyId]: { provider: "gocardless", refresh: "r".repeat(50), accountId } }),
  );
  const payload = { transactions: { pending: [tx], booked: [tx] } };
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.ok(url.startsWith("https://bankaccountdata.gocardless.com/api/v2/"));
    return Response.json(
      url.endsWith("refresh/")
        ? { access: "synthetic" }
        : url.endsWith(accountId + "/")
          ? { id: accountId, status: "READY", iban }
          : payload,
    );
  });
  await assert.rejects(readBankFeed(feed, ["PL000"]), /rachunku/);
  const result = parseStatement(await readBankFeed(feed, [iban.slice(2)])).transactions;
  assert.equal(result.length, 1);
  assert.equal(result[0].amount, -1.1);
  assert.equal(result[0].accountIban, iban);
  assert.throws(() => bookedStatement(iban, { transactions: { booked: [tx, tx] } }));
  assert.throws(() => bookedStatement(iban, { transactions: { booked: [{ ...tx, transactionId: null }] } }));
});
test("SMS delivery reports are signed per event and never infer delivery from acceptance", async (t) => {
  const secret = "r".repeat(40),
    key = reportId(invoiceId, secret, "ev");
  assert.equal(authenticReport(invoiceId, secret, "ev", key), true);
  assert.equal(authenticReport(invoiceId, secret, "x", key), false);
  assert.equal(reportState("404"), "sms_delivered");
  assert.equal(reportState("405"), "sms_failed");
  assert.equal(reportState("410"), undefined);
  env(t, "APP_URL", "https://example.invalid");
  t.mock.method(global, "fetch", async (u, o) => {
    assert.equal(o.body.get("idx"), key);
    assert.equal(o.body.get("notify_url"), "https://example.invalid/api/due-reminders/report");
    return Response.json({ list: [{ id: "xyz" }] });
  });
  assert.equal(
    (
      await smsSubmit(
        { token: "dummy", from: "Test", reportKey: secret },
        "48000000000",
        "FV",
        "2026-12-16",
        "ev",
        invoiceId,
      )
    ).messageId,
    "xyz",
  );
});
test("shop pagination supports all four protocols without changing order totals", async (t) => {
  env(
    t,
    "FP_SHOPS",
    JSON.stringify({
      [companyId]: Object.fromEntries(
        ["Allegro", "WooCommerce", "BaseLinker", "Shopify"].map((k) => [
          k,
          { token: "fake", key: "fake", site: k === "Shopify" ? "store.myshopify.com" : "https://shop.invalid" },
        ]),
      ),
    }),
  );
  t.mock.method(global, "fetch", async (u, o) => {
    if (u.includes("allegro")) {
      assert.ok(u.includes("offset=30"));
      return Response.json({ checkoutForms: [] });
    }
    if (u.includes("shop.invalid")) {
      assert.ok(u.includes("page=2"));
      return Response.json([{ number: "1", total: "4.50", currency: "PLN" }], {
        headers: { "X-WP-TotalPages": "3" },
      });
    }
    if (u.includes("baselinker")) {
      assert.equal(JSON.parse(o.body.get("parameters")).id_from, 105);
      return Response.json({ orders: [] });
    }
    assert.equal(JSON.parse(o.body).variables.after, "aa==");
    return Response.json({ data: { orders: { pageInfo: { hasNextPage: true, endCursor: "bbbb" }, nodes: [] } } });
  });
  assert.equal((await shopPage("WooCommerce", companyId, "2")).next, "3");
  assert.equal((await shopPage("Allegro", companyId, "2")).next, null);
  await shopPage("BaseLinker", companyId, "105");
  assert.equal((await shopPage("Shopify", companyId, "aa==")).next, "bbbb");
  await assert.rejects(shopPage("Allegro", companyId, "-12"));
});
const attempt = {
  companyId,
  invoiceId,
  live: false,
  account: "acct_0000000",
  due: 10300,
  nonce: "nonce",
  version: 2,
  session: "cs_test_session",
};
const session = {
  id: attempt.session,
  livemode: false,
  mode: "payment",
  amount_total: 10300,
  currency: "pln",
  metadata: { companyId, invoiceId, version: "2", fpAttempt: "nonce" },
  payment_method_types: ["blik"],
  status: "open",
  payment_status: "unpaid",
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  url: "https://checkout.stripe.com/c/pay/cs_test_session",
};
const config = {
  origin: "https://example.invalid",
  account: attempt.account,
  key: "sk_test_" + "x".repeat(30),
  webhook: "whsec_" + "f".repeat(24),
  ownerId,
  live: false,
};
test("BLIK session uses merchant, verified net outstanding amount and invoice revision", (t) => {
  env(t, "FP_BLIK", JSON.stringify({ [companyId]: config }));
  const i = {
    id: invoiceId,
    userId: ownerId,
    sellerCompanyId: companyId,
    shareToken: "dummy",
    type: "sale",
    status: "issued",
    issuedAt: new Date(),
    version: 2,
    paymentMethod: "blik",
    currency: "PLN",
    lines: [{ quantity: 1, netPrice: 100, vatRate: "23" }],
    totalGross: 123,
    paidAmount: 20,
  };
  assert.equal(offerBlik(i).due, 10300);
  for (const field of [
    { userId: invoiceId },
    { totalGross: 321 },
    { paidAmount: 123 },
    { isCorrection: true },
    { status: "draft" },
    { currency: "EUR" },
  ])
    assert.equal(offerBlik({ ...i, ...field }), undefined);
  const body = sessionBody(merchant(companyId), attempt, 1234);
  assert.equal(body.get("payment_method_types[0]"), "blik");
  assert.equal(body.get("line_items[0][price_data][unit_amount]"), "10300");
  assert.equal(openUrl(session, attempt), session.url);
  for (const wrong of [
    { url: "https://example.invalid" },
    { amount_total: 10400 },
    { metadata: {} },
    { livemode: true },
    { payment_status: "paid" },
    { status: "expired" },
  ])
    assert.equal(openUrl({ ...session, ...wrong }, attempt), undefined);
});
test("BLIK refuses unverified or refunded payments", () => {
  const charge = {
    id: "ch_abcd",
    paid: true,
    refunded: false,
    amount_refunded: 0,
    disputed: false,
    amount: 10300,
    currency: "pln",
    created: 1700000000,
  };
  const paid = {
    ...session,
    status: "complete",
    payment_status: "paid",
    payment_intent: { status: "succeeded", amount_received: 10300, currency: "pln", latest_charge: charge },
  };
  assert.equal(confirmed(paid, attempt).id, charge.id);
  for (const x of [{ disputed: true }, { amount_refunded: 1 }, { refunded: true }, { paid: false }])
    assert.equal(
      confirmed(
        { ...paid, payment_intent: { ...paid.payment_intent, latest_charge: { ...charge, ...x } } },
        attempt,
      ),
      undefined,
    );
  assert.equal(confirmed(session, attempt), undefined);
});
const ref = "1".repeat(32),
  nip = "5260301706";
const pit = Buffer.from(
  '<Deklaracja xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:x="http://uri.etsi.org/01903/v1.3.2#"><Naglowek><KodFormularza>PIT-36L</KodFormularza><Rok>2025</Rok></Naglowek><Podmiot1><OsobaFizyczna><NIP>' +
    nip +
    "</NIP></OsobaFizyczna></Podmiot1><ds:Signature><ds:SignatureValue>SYNTHETIC</ds:SignatureValue></ds:Signature></Deklaracja>",
);
const envelope = (v) =>
  '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' + v + "</s:Body></s:Envelope>";
test("PIT: test endpoint uses unchanged bytes, reference is not receipt", async () => {
  assert.equal(inspectPit(pit, nip).form, "PIT-36L");
  assert.throws(() => inspectPit(pit, "1234567890"));
  assert.throws(() => inspectPit(Buffer.from("<!DOCTYPE a><a/>"), nip));
  assert.equal(filingConfig(companyId, ownerId, "{}"), undefined);
  const sent = await mfRequest(false, nip, { document: pit }, async (u, o) => {
    assert.equal(new URL(u).hostname, "test-bramka.edeklaracje.gov.pl");
    assert.ok(o.body.includes(pit.toString("base64")));
    return new Response(
      envelope("<sendDocumentResponse><refId>" + ref + "</refId><status>301</status></sendDocumentResponse>"),
    );
  });
  assert.equal(sent.upo, "");
  assert.equal(sent.ref, ref);
});
test("UPO: only a matching receipt and status 200 produce a download", () => {
  const upo =
    "<Signature><SignatureValue>synthetic</SignatureValue><Object><Potwierdzenie><NumerReferencyjny>" +
    ref +
    "</NumerReferencyjny><NIP1>" +
    nip +
    "</NIP1><Przyjeto>true</Przyjeto></Potwierdzenie></Object></Signature>";
  const msg = envelope(
    "<requestUPOResponse><status>200</status><upo><![CDATA[" + upo + "]]></upo></requestUPOResponse>",
  );
  assert.equal(parseReply(msg, "requestUPO", nip, ref).upo, upo);
  assert.throws(() => parseReply(msg, "requestUPO", "1111111111", ref));
  assert.throws(() => parseReply(msg, "requestUPO", nip, "a".repeat(32)));
  assert.equal(parseReply(msg.replace("200</status>", "419</status>"), "requestUPO", nip, ref).upo, "");
});
test("JPK status requires a valid reference, matching receipt and accepted status", async () => {
  const { jpkStatus } = require("../../src/lib/assistant/filing");
  const upo =
    "<Signature><SignatureValue>synthetic</SignatureValue><Object><Potwierdzenie><NumerReferencyjny>" +
    ref +
    "</NumerReferencyjny><NIP1>" +
    nip +
    "</NIP1><Przyjeto>true</Przyjeto></Potwierdzenie></Object></Signature>";
  const request = (Code, Upo) => async (url) => {
    assert.equal(url, "https://test-e-dokumenty.mf.gov.pl/api/Storage/Status/" + ref);
    return Response.json({ Code, Description: "test", Upo });
  };
  assert.equal((await jpkStatus(false, nip, ref, request(301, upo))).upo, "");
  await assert.rejects(jpkStatus(false, nip, ref, request(200, "bad")));
  await assert.rejects(jpkStatus(false, "1234567890", ref, request(200, upo)));
  await assert.rejects(jpkStatus(false, nip, "../", request(200, upo)), /referencyjny/);
  assert.equal((await jpkStatus(false, nip, ref, request(200, upo))).upo, upo);
});
test("Consent must point to the official consent page", () => {
  const { bankUrl } = require("../../src/lib/banking/consent");
  const url = "https://ob.gocardless.com/psd2/start/test";
  assert.equal(bankUrl(url), url);
  for (const candidate of [
    url.replace("com/", "com.example.com/"),
    url.replace("https", "http"),
    url.replace("psd2", "other"),
  ])
    assert.throws(() => bankUrl(candidate));
});
const { prepareJpk, verifyPackage, uploadJpk, jpkOptions } = require("../../src/lib/assistant/jpk-upload");
const { example, signedExample } = require("../jpk-fixtures.cjs");
const { generateKeyPairSync, createHash } = require("node:crypto");
const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const opts = { scope: "test-only", nip, live: false, publicKey, key: "x".repeat(36) };
test("JPK single deflated ZIP loads back, packages are randomized and bound to XML, owner and environment", () => {
  const z = require("../../src/lib/zip").zipFiles(
    [{ name: "sample.xml", data: example }],
    require("node:zlib").deflateRawSync,
  );
  assert.equal(z.readUInt16LE(8), 8);
  assert.deepEqual(require("node:zlib").inflateRawSync(z.subarray(40, 40 + z.readUInt32LE(18))), example);
  assert.equal(jpkOptions(companyId, ownerId, false, nip, "{}"), undefined);
  assert.throws(() => prepareJpk(example, { ...opts, nip: "5250001003" }));
  const p = prepareJpk(example, opts);
  assert.equal(p.year, "2026-04");
  assert.notEqual(prepareJpk(example, opts).cipher, p.cipher);
  assert.ok(!p.manifest.includes(nip));
  assert.ok(p.manifest.includes(createHash("sha256").update(example).digest("base64")));
  const signed = signedExample(p.manifest);
  for (const changed of [
    { cipher: p.cipher.slice(17) },
    { hash: "a".repeat(64) },
    { year: "2026-05" },
    { manifest: "test" },
  ])
    assert.throws(() => verifyPackage({ ...p, ...changed }, signed, opts));
  assert.throws(() => verifyPackage(p, signed, { ...opts, scope: "different" }));
  assert.throws(() => verifyPackage(p, signedExample(p.manifest.replace("JPK_VAT", "other")), opts));
  assert.throws(() => verifyPackage(p, Buffer.from(p.manifest), opts));
  assert.equal(verifyPackage(p, signed, opts).summary.hash, p.hash);
});
test("JPK three-step upload uses only the designated storage, persists reference before PUT and stops after failure", async () => {
  const p = prepareJpk(example, opts),
    verified = verifyPackage(p, signedExample(p.manifest), opts);
  const blob = "11356588-fe89-49ba-a21d-c91d7f0ffeff",
    sum = createHash("md5").update(verified.file).digest("base64");
  const root = "https://test-e-dokumenty.mf.gov.pl/api/Storage/";
  for (const mode of ["success", "host", "checksum", "interrupted"]) {
    const log = [];
    const put = "https://taxdocumentstorage01tst.blob.core.windows.net/" + ref + "/" + blob + "?sig=example";
    const task = uploadJpk(
      verified,
      false,
      async (id) => {
        assert.equal(id, ref);
        log.push("persist");
      },
      async (url, o) => {
        assert.equal(o.redirect, "error");
        if (url === root + "InitUploadSigned") {
          log.push("init");
          assert.deepEqual(Buffer.from(o.body), verified.signed);
          return Response.json({
            ReferenceNumber: ref,
            RequestToUploadFileList: [
              {
                Method: "PUT",
                Url: mode === "host" ? put.replace(".net/", ".net.example/") : put,
                BlobName: blob,
                FileName: verified.filename,
                HeaderList: [
                  { Key: "x-ms-blob-type", Value: "BlockBlob" },
                  { Key: "Content-MD5", Value: mode === "checksum" ? "bad" : sum },
                ],
              },
            ],
          });
        }
        if (url === put) {
          log.push("put");
          assert.equal(o.method, "PUT");
          assert.equal(o.headers["Content-MD5"], sum);
          assert.deepEqual(Buffer.from(o.body), verified.file);
          return new Response(null, { status: mode === "interrupted" ? 500 : 201 });
        }
        log.push("finish");
        assert.equal(url, root + "FinishUpload");
        assert.deepEqual(JSON.parse(o.body), { ReferenceNumber: ref, AzureBlobNameList: [blob] });
        return new Response(null, { status: 200 });
      },
    );
    if (mode === "success") {
      assert.equal((await task).ref, ref);
      assert.deepEqual(log, ["init", "persist", "put", "finish"]);
    } else {
      await assert.rejects(task);
      assert.deepEqual(log, mode === "interrupted" ? ["init", "persist", "put"] : ["init", "persist"]);
    }
  }
});
