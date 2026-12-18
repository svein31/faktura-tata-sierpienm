require("../register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { inspectPit, mfRequest, parseReply, filingConfig } = require("../../src/lib/assistant/filing");
const companyId = "a".repeat(24),
  ownerId = "b".repeat(24);
const ref = "1".repeat(32),
  nip = "5260301706";
const pit = Buffer.from(
  '<Deklaracja xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:x="http://uri.etsi.org/01903/v1.3.2#"><Naglowek><KodFormularza>PIT-36L</KodFormularza><WariantFormularza>21</WariantFormularza><CelZlozenia>1</CelZlozenia><Rok>2025</Rok></Naglowek><Podmiot1><OsobaFizyczna><NIP>' +
    nip +
    "</NIP></OsobaFizyczna></Podmiot1><PozycjeSzczegolowe><P_28>0</P_28></PozycjeSzczegolowe><Pouczenia>1</Pouczenia><ds:Signature><ds:SignedInfo><ds:Reference>TEST</ds:Reference></ds:SignedInfo><ds:SignatureValue>SYNTHETIC</ds:SignatureValue></ds:Signature></Deklaracja>",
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
test("JPK from VAT workspace: both quarterly layouts, wrong counts, incomplete files and corrections", () => {
  const { vatFile } = require("../jpk-fixtures.cjs");
  const q = vatFile("2026-06", "K");
  for (const file of [vatFile("2026-04", "K"), q]) assert.equal(prepareJpk(file, opts).form, "JPK_V7K (3)");
  for (const [pattern, replacement] of [
    [/<Deklaracja>.*<\/Deklaracja>/, ""],
    [/<Ewidencja>.*<\/Ewidencja>/, ""],
    ["<Kwartal>2", "<Kwartal>1"],
    ["<LiczbaWierszyZakupow>0", "<LiczbaWierszyZakupow>1"],
    [">1</CelZlozenia>", ">2</CelZlozenia>"],
    ["2026</Rok>", "2999</Rok>"],
  ])
    assert.throws(() => prepareJpk(Buffer.from(q.toString().replace(pattern, replacement)), opts));
});
test("PIT: incomplete, future and correction documents cannot be submitted", () => {
  for (const [pattern, replacement] of [
    ["<Pouczenia>1", "<Pouczenia>0"],
    ["2025", "2099"],
    ["<CelZlozenia>1", "<CelZlozenia>2"],
    ["<WariantFormularza>21", "<WariantFormularza>19"],
    ["SYNTHETIC", ""],
  ])
    assert.throws(() => inspectPit(Buffer.from(pit.toString().replace(pattern, replacement)), nip));
});

test("JPK production requires the selected company, owner, current MF key, pin, server secret and explicit grant", () => {
  const { mfLiveCertificate, mfLiveFingerprint } = require("../../src/lib/assistant/jpk-mf");
  const { testJpk } = require("../jpk-fixtures.cjs");
  const original = process.env.CONTEXT;
  const cfg = {
    ownerId,
    mode: "live",
    jpkSubmit: true,
    jpkCertificate: "MF-2025",
    jpkFingerprint: mfLiveFingerprint,
    jpkKey: require("node:crypto").randomBytes(32).toString("hex"),
  };
  const lookup = (update = {}, id = companyId, actor = ownerId) =>
    jpkOptions(id, actor, true, nip, JSON.stringify({ [companyId]: { ...cfg, ...update } }));
  try {
    process.env.CONTEXT = "production";
    const cert = new (require("node:crypto").X509Certificate)(Buffer.from(mfLiveCertificate, "base64"));
    const valid = Date.now() >= Date.parse(cert.validFrom) && Date.now() < Date.parse(cert.validTo);
    assert.equal(!!lookup(), valid);
    assert.equal(
      createHash("sha256").update(cert.raw).digest("hex"),
      "048ebc26cf1bfccb9e2fb57533cd317fb3bcbb6f2fe4457b811efd46e8371c5d",
    );
    assert.equal(lookup({}, ownerId), undefined);
    assert.equal(lookup({}, companyId, companyId), undefined);
    for (const bad of [
      { jpkSubmit: false },
      { jpkKey: "" },
      { jpkFingerprint: "0".repeat(64) },
      { mode: "test" },
      testJpk(),
    ]) {
      assert.equal(lookup(bad), undefined);
    }
    process.env.CONTEXT = "deploy-preview";
    assert.equal(lookup(), undefined);
  } finally {
    if (original === undefined) delete process.env.CONTEXT;
    else process.env.CONTEXT = original;
  }
});
test("JPK live confirmation binds the P_51 amount or register-only period and requires both signature references", () => {
  const { jpkConfirmation } = require("../../src/lib/assistant/jpk-confirm");
  const { vatFile } = require("../jpk-fixtures.cjs");
  const file = (v) => Buffer.from(example.toString().replace("<P_51>0</P_51>", v));
  for (const bad of ["", "<P_51>1.3</P_51>", "<P_51>-1</P_51>", "<P_51>1</P_51><P_51>2</P_51>"])
    assert.throws(() => prepareJpk(file(bad), opts));
  const p = prepareJpk(file("<P_51>999000000</P_51>"), opts);
  assert.equal(jpkConfirmation(p, true), "WYŚLIJ JPK DO MF 2026-04 999000000 PLN");
  assert.equal(
    jpkConfirmation(prepareJpk(vatFile("2026-04", "K"), opts), true),
    "WYŚLIJ JPK DO MF 2026-04 EWIDENCJA",
  );
  assert.equal(jpkConfirmation(p, false), "TEST");
  const signed = signedExample(p.manifest);
  assert.throws(() => verifyPackage({ ...p, payable: "0" }, signed, opts));
  for (const ref of ['URI=""', 'URI="#props"'])
    assert.throws(() => verifyPackage(p, Buffer.from(signed.toString().replace(ref, 'URI="#wrong"')), opts));
});

test("MF default for current and future owners isolates companies, preserves overrides and fails closed", (t) => {
  const keys = ["FP_MF_ALL_OWNERS_KEY", "APP_MF_PRODUCTION", "CONTEXT"];
  const saved = keys.map((k) => process.env[k]);
  t.after(() => keys.forEach((k, i) => {
    if (saved[i] === undefined) delete process.env[k];
    else process.env[k] = saved[i];
  }));
  t.mock.method(Date, "now", () => Date.parse("2026-12-18T12:00:00Z"));
  const other = "c".repeat(24), nextOwner = "d".repeat(24);
  const grant = (id = companyId, who = ownerId, raw = "{}") => filingConfig(id, who, raw);
  const options = (id = companyId, who = ownerId, raw = "{}") => jpkOptions(id, who, true, nip, raw);
  const seed = require("node:crypto").randomBytes(32).toString("hex");
  process.env.APP_MF_PRODUCTION = "yes";
  process.env.CONTEXT = "production";
  for (const bad of ["", "0".repeat(64), "bad", seed.slice(1)]) {
    process.env.FP_MF_ALL_OWNERS_KEY = bad;
    assert.equal(grant(), undefined);
    assert.equal(options(), undefined);
  }
  process.env.FP_MF_ALL_OWNERS_KEY = seed;
  for (const [id, who] of [[companyId, ownerId], [other, ownerId], [other, nextOwner]]) {
    assert.deepEqual(grant(id, who), { live: true, submit: true });
    assert.notEqual(options(id, who).key, seed);
    assert.equal(jpkOptions(id, who, false, nip, "{}"), undefined);
  }
  assert.notEqual(options().key, options(other).key);
  assert.notEqual(options(other).key, options(other, nextOwner).key);
  const pack = prepareJpk(example, options());
  const signed = signedExample(pack.manifest);
  assert.equal(verifyPackage(pack, signed, options()).summary.hash, pack.hash);
  assert.throws(() => verifyPackage(pack, signed, options(other)));
  assert.throws(() => verifyPackage(pack, signed, options(companyId, nextOwner)));
  const override = JSON.stringify({ [companyId]: { ownerId, mode: "live", submit: false, jpkSubmit: false } });
  assert.deepEqual(grant(companyId, ownerId, override), { live: true, submit: false });
  assert.equal(options(companyId, ownerId, override), undefined);
  assert.equal(grant(companyId, nextOwner, override), undefined);
  assert.equal(options(companyId, nextOwner, override), undefined);
  assert.deepEqual(grant(other, nextOwner, override), { live: true, submit: true });
  assert.ok(options(other, nextOwner, override));
  for (const raw of ["", "{", "null", "[]", JSON.stringify({ [companyId]: null })]) {
    assert.equal(grant(companyId, ownerId, raw), undefined);
    assert.equal(options(companyId, ownerId, raw), undefined);
  }
  assert.equal(grant("*"), undefined);
  assert.equal(options(companyId, ""), undefined);
  process.env.CONTEXT = "deploy-preview";
  assert.equal(grant(), undefined);
  assert.equal(options(), undefined);
  delete process.env.CONTEXT;
  assert.ok(options());
  process.env.APP_MF_PRODUCTION = "no";
  assert.equal(grant(), undefined);
  assert.equal(options(), undefined);
});
