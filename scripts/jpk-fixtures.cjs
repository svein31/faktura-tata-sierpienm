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
const example = Buffer.from(
  '<JPK xmlns="http://crd.gov.pl/wzor/2025/12/19/14090/"><Naglowek><KodFormularza kodSystemowy="JPK_V7M (3)" wersjaSchemy="1-0E">JPK_VAT</KodFormularza><WariantFormularza>3</WariantFormularza><Rok>2026</Rok><Miesiac>4</Miesiac></Naglowek><Podmiot1><OsobaFizyczna><NIP>5260301706</NIP></OsobaFizyczna></Podmiot1><Ewidencja><Test>1</Test></Ewidencja></JPK>',
);
const signedExample = (manifest) =>
  Buffer.from(
    manifest.replace(
      "</InitUpload>",
      '<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"><ds:SignedInfo>fixture</ds:SignedInfo><ds:SignatureValue>SYNTHETIC</ds:SignatureValue></ds:Signature></InitUpload>',
    ),
  );
module.exports = { example, signedExample, testJpk };
