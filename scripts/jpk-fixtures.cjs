const { spawnSync } = require("node:child_process");
const { randomBytes, X509Certificate } = require("node:crypto");
const { devNull } = require("node:os");
function testJpk() {
  const r = spawnSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=Local Example",
    "-addext",
    "basicConstraints=critical,CA:false",
    "-keyout",
    devNull,
    "-outform",
    "DER",
  ]);
  if (r.status !== 0) throw Error("OpenSSL is required for the local JPK scenarios.");
  const cert = new X509Certificate(r.stdout);
  return {
    jpkSubmit: true,
    jpkCertificate: cert.raw.toString("base64"),
    jpkKey: randomBytes(32).toString("hex"),
    jpkFingerprint: cert.fingerprint256.replaceAll(":", ""),
  };
}
require("./register-ts.cjs");
function vatFile(month = "2026-04", cycle = "M") {
  const { vatPeriod } = require("../src/lib/tax/vat-period");
  const { vatXml } = require("../src/lib/tax/vat-xml");
  const xml = vatXml(
    {
      company: { nip: "5260301706", companyName: "Fikcyjna" },
      rows: [],
      problems: [],
      revision: "1",
      period: vatPeriod(month, cycle),
      totals: {},
      monthly: {},
    },
    {
      revision: "1",
      reviewed: true,
      domestic: true,
      acknowledged: true,
      entity: "jdg",
      email: "test@example.org",
      office: "0202",
      firstName: "Jan",
      lastName: "Testowy",
      birthDate: "1990-01-01",
      carry: 0,
    },
    new Date("2026-12-17"),
  );
  return Buffer.from(xml);
}
const example = vatFile();
const signedExample = (manifest) =>
  Buffer.from(
    manifest.replace(
      "</InitUpload>",
      '<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"><ds:SignedInfo><ds:Reference URI=""/><ds:Reference URI="#props" Type="http://uri.etsi.org/01903#SignedProperties"/></ds:SignedInfo><ds:SignatureValue>SYNTHETIC</ds:SignatureValue><ds:Object><xades:QualifyingProperties><xades:SignedProperties Id="props"/></xades:QualifyingProperties></ds:Object></ds:Signature></InitUpload>',
    ),
  );
module.exports = { vatFile, example, signedExample, testJpk };
