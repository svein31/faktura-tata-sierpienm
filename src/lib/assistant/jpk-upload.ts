import { filingEntry } from "./filing-access";
import { mfLiveCertificate, mfLiveFingerprint } from "./jpk-mf";
import { warsawDate } from "../scheduling";
import {
  constants,
  createCipheriv,
  createHash,
  createHmac,
  randomBytes,
  publicEncrypt,
  timingSafeEqual,
  X509Certificate,
  type KeyObject,
} from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { isDeepStrictEqual } from "node:util";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { ApiError } from "../api";
import { zipFiles } from "../zip";
import { isValidNipFormat } from "../validation";
import { boundedText } from "./provider-http";

type Options = { scope: string; live: boolean; nip: string; key: string; publicKey: KeyObject };
type Pack = {
  hash: string;
  form: string;
  year: string;
  payable: string | null;
  expires: number;
  manifest: string;
  cipher: string;
  seal: string;
};
const invalid = () => new ApiError(422, "Sprawdź JPK_V7M lub JPK_V7K w wersji 3, okres i NIP firmy.");
const mismatch = () =>
  new ApiError(409, "Pakiet wygasł lub nie zgadza się z podpisanymi metadanymi. Przygotuj go ponownie.");
const digest = (bytes: Buffer, method = "sha256") => createHash(method).update(bytes).digest("base64");
export function jpkOptions(
  id: string,
  owner: string,
  live: boolean,
  nip: string,
  raw = process.env.FP_EDEKLARACJE,
): Options | undefined {
  try {
    const item = filingEntry(id, owner, raw);
    if (
      !item ||
      item.ownerId !== owner ||
      item.mode !== (live ? "live" : "test") ||
      item.jpkSubmit !== true ||
      typeof item.jpkKey !== "string" ||
      item.jpkKey.length < 32 ||
      typeof item.jpkCertificate !== "string" ||
      (live && process.env.CONTEXT && process.env.CONTEXT !== "production")
    )
      return;
    const encoded = live && item.jpkCertificate === "MF-2025" ? mfLiveCertificate : item.jpkCertificate;
    const cert = new X509Certificate(Buffer.from(encoded, "base64"));
    const fingerprint = cert.fingerprint256.replaceAll(":", "").toLowerCase();
    if (
      cert.ca ||
      cert.publicKey.asymmetricKeyType !== "rsa" ||
      (cert.publicKey.asymmetricKeyDetails?.modulusLength || 0) < 2048 ||
      !(Date.parse(cert.validFrom) <= Date.now() && Date.parse(cert.validTo) > Date.now()) ||
      fingerprint !== item.jpkFingerprint?.toLowerCase() ||
      (live && fingerprint !== mfLiveFingerprint) ||
      (!live && fingerprint === mfLiveFingerprint)
    )
      return;
    return {
      live,
      nip,
      scope: JSON.stringify([id, owner, live, nip, cert.fingerprint256]),
      key: item.jpkKey,
      publicKey: cert.publicKey,
    };
  } catch {
    return;
  }
}
function parse(text: string, removeNSPrefix = true) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text) || XMLValidator.validate(text) !== true) throw invalid();
  return new XMLParser({
    processEntities: false,
    removeNSPrefix,
    parseTagValue: false,
    ignoreAttributes: false,
    maxNestedTags: 96,
  }).parse(text);
}
function seal(p: Omit<Pack, "seal">, o: Options) {
  return createHmac("sha256", o.key)
    .update(JSON.stringify([o.scope, p.hash, p.form, p.year, p.payable, p.expires, p.manifest, p.cipher]))
    .digest("hex");
}
export function prepareJpk(input: Buffer, o: Options): Pack {
  if (!input.length || input.length > 1500000 || !isValidNipFormat(o.nip)) throw invalid();
  const text = new TextDecoder("utf-8", { fatal: true }).decode(input);
  const root = parse(text, false).JPK,
    h = root?.Naglowek,
    info = h?.KodFormularza,
    person = root?.Podmiot1;
  const form = info?.["@_kodSystemowy"],
    month = String(h?.Miesiac ?? "").padStart(2, "0"),
    year = String(h?.Rok ?? "") + "-" + month;
  const ns = form === "JPK_V7M (3)" ? "14090" : form === "JPK_V7K (3)" ? "14089" : null;
  const q = ns === "14089",
    e = root?.Ewidencja,
    d = root?.Deklaracja;
  const needsDeclaration = !q || Number(month) % 3 === 0;
  const vat = d?.Naglowek;
  const rows = (items: unknown) => (Array.isArray(items) ? items.length : items === undefined ? 0 : 1);
  if (
    !ns ||
    root?.["@_xmlns"] !== "http://crd.gov.pl/wzor/2025/12/19/" + ns + "/" ||
    info?.["#text"] !== "JPK_VAT" ||
    info?.["@_wersjaSchemy"] !== "1-0E" ||
    h?.WariantFormularza !== "3" ||
    !/^(20\d\d)-(0[1-9]|1[0-2])$/.test(year) ||
    year < "2026-02" ||
    !person ||
    !!person.OsobaFizyczna === !!person.OsobaNiefizyczna ||
    (person.OsobaFizyczna?.["etd:NIP"] ?? person.OsobaNiefizyczna?.NIP) !== o.nip ||
    (h.CelZlozenia?.["#text"] ?? h.CelZlozenia) !== "1" ||
    year >= warsawDate().slice(0, 7) ||
    !e ||
    e.SprzedazCtrl?.LiczbaWierszySprzedazy !== String(rows(e.SprzedazWiersz)) ||
    e.ZakupCtrl?.LiczbaWierszyZakupow !== String(rows(e.ZakupWiersz)) ||
    !/^-?\d+(?:\.\d{1,2})?$/.test(e.SprzedazCtrl?.PodatekNalezny) ||
    !/^-?\d+(?:\.\d{1,2})?$/.test(e.ZakupCtrl?.PodatekNaliczony) ||
    (needsDeclaration
      ? d?.Pouczenia !== "1" ||
        !d.PozycjeSzczegolowe?.P_38 ||
        vat?.KodFormularzaDekl?.["#text"] !== (q ? "VAT-7K" : "VAT-7") ||
        vat?.WariantFormularzaDekl !== (q ? "17" : "23") ||
        (q && vat.Kwartal !== String(Number(month) / 3))
      : d !== undefined)
  )
    throw invalid();
  const payable = needsDeclaration ? d.PozycjeSzczegolowe.P_51 : null;
  if (needsDeclaration && (typeof payable !== "string" || !/^\d{1,14}$/.test(payable))) throw invalid();
  const filename = "JPK_" + year + ".xml",
    key = randomBytes(32),
    iv = randomBytes(16);
  const rsa = publicEncrypt({ key: o.publicKey, padding: constants.RSA_PKCS1_PADDING }, key);
  const aes = createCipheriv("aes-256-cbc", key, iv);
  key.fill(0);
  const body = Buffer.concat([
    aes.update(zipFiles([{ name: filename, data: input }], deflateRawSync)),
    aes.final(),
  ]);
  const manifest =
    '<?xml version="1.0" encoding="UTF-8"?><InitUpload xmlns="http://e-dokumenty.mf.gov.pl"><DocumentType>JPK</DocumentType><Version>01.02.01.20160617</Version>' +
    '<EncryptionKey algorithm="RSA" encoding="Base64" mode="ECB" padding="PKCS#1">' +
    rsa.toString("base64") +
    "</EncryptionKey><DocumentList><Document>" +
    '<FormCode schemaVersion="1-0E" systemCode="' +
    form +
    '">JPK_VAT</FormCode><FileName>' +
    filename +
    "</FileName><ContentLength>" +
    input.length +
    "</ContentLength>" +
    '<HashValue algorithm="SHA-256" encoding="Base64">' +
    digest(input) +
    '</HashValue><FileSignatureList filesNumber="1"><Packaging><SplitZip mode="zip" type="split"/></Packaging>' +
    '<Encryption><AES block="16" mode="CBC" padding="PKCS#7" size="256"><IV bytes="16" encoding="Base64">' +
    iv.toString("base64") +
    "</IV></AES></Encryption>" +
    "<FileSignature><OrdinalNumber>1</OrdinalNumber><FileName>" +
    filename +
    ".zip.aes</FileName><ContentLength>" +
    body.length +
    "</ContentLength>" +
    '<HashValue algorithm="MD5" encoding="Base64">' +
    digest(body, "md5") +
    "</HashValue></FileSignature></FileSignatureList></Document></DocumentList></InitUpload>";
  const pack = {
    hash: createHash("sha256").update(input).digest("hex"),
    form,
    year,
    payable,
    expires: Date.now() + 60 * 60 * 1000,
    manifest,
    cipher: body.toString("base64"),
  };
  return { ...pack, seal: seal(pack, o) };
}
export function verifyPackage(p: Pack, signed: Buffer, o: Options) {
  if (
    !p ||
    typeof p.seal !== "string" ||
    !/^[a-f0-9]{64}$/.test(p.seal) ||
    !timingSafeEqual(Buffer.from(p.seal), Buffer.from(seal(p, o))) ||
    p.expires <= Date.now() ||
    signed.length > 100000 ||
    !signed.length
  )
    throw mismatch();
  const text = new TextDecoder("utf-8", { fatal: true }).decode(signed),
    doc = parse(text);
  const sig = doc.Signature ?? doc.InitUpload?.Signature;
  const roots = [doc.InitUpload, ...[sig?.Object].flat().map((x) => x?.InitUpload)].filter(Boolean);
  if (
    roots.length !== 1 ||
    !sig?.SignatureValue ||
    !sig.SignedInfo ||
    !text.includes("http://uri.etsi.org/01903/") ||
    !text.includes("http://www.w3.org/2000/09/xmldsig#") ||
    !text.includes("http://e-dokumenty.mf.gov.pl")
  )
    throw mismatch();
  // MF 5.8.0 §1.3.1 requires both references. The gateway still verifies the actual signature.
  const refs = [sig.SignedInfo.Reference].flat();
  const target = doc.InitUpload ?? [sig.Object].flat().find((node) => node?.InitUpload);
  const targetId = target?.["@_Id"] || target?.["@_id"];
  const properties = [sig.Object]
    .flat()
    .map((node) => node?.QualifyingProperties?.SignedProperties?.["@_Id"])
    .filter(Boolean);
  if (
    properties.length !== 1 ||
    !refs.some(
      (r) =>
        r?.["@_URI"] === "#" + properties[0] && r?.["@_Type"] === "http://uri.etsi.org/01903#SignedProperties",
    ) ||
    !refs.some((r) => (doc.InitUpload && r?.["@_URI"] === "") || (targetId && r?.["@_URI"] === "#" + targetId))
  )
    throw mismatch();
  const data = { ...roots[0] };
  delete data.Signature;
  delete data["@_Id"];
  delete data["@_id"];
  if (!isDeepStrictEqual(data, parse(p.manifest).InitUpload)) throw mismatch();
  return {
    file: Buffer.from(p.cipher, "base64"),
    filename: "JPK_" + p.year + ".xml.zip.aes",
    signed,
    summary: { form: p.form, year: p.year, hash: p.hash },
  };
}
export async function uploadJpk(
  pack: ReturnType<typeof verifyPackage>,
  live: boolean,
  saveRef: (ref: string) => Promise<void>,
  transport = fetch,
) {
  const service = "https://" + (live ? "" : "test-") + "e-dokumenty.mf.gov.pl/api/Storage/";
  const fail = () => new ApiError(502, "Nie potwierdzono transmisji JPK. Sprawdź historię i status w MF.");
  const common = { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(21000) } as const;
  const init = await transport(service + "InitUploadSigned", {
    ...common,
    method: "POST",
    headers: { "Content-Type": "application/xml", Accept: "application/json" },
    body: new Uint8Array(pack.signed),
  });
  if (init.status !== 200) throw fail();
  const result = JSON.parse(await boundedText(init, 100000)),
    ref = String(result.ReferenceNumber || "").trim(),
    files = result.RequestToUploadFileList;
  if (!/^[a-f0-9]{32}$/i.test(ref)) throw fail();
  await saveRef(ref);
  if (!Array.isArray(files) || files.length !== 1) throw fail();
  const f = files[0],
    url = new URL(f.Url),
    blob = f.BlobName;
  const host = live
    ? /^taxdocumentstorage(0[1-9]|[1-9]\d)\.blob\.core\.windows\.net$/
    : /^taxdocumentstorage(0[1-9]|1\d|20)tst\.blob\.core\.windows\.net$/;
  const checksum = digest(pack.file, "md5");
  if (
    f.Method !== "PUT" ||
    f.FileName !== pack.filename ||
    !host.test(url.hostname) ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    typeof blob !== "string" ||
    !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(blob) ||
    url.pathname !== "/" + ref + "/" + blob ||
    !url.searchParams.get("sig") ||
    !Array.isArray(f.HeaderList) ||
    !f.HeaderList.some(
      (h: { Key: string; Value: string }) => h.Key.toLowerCase() === "x-ms-blob-type" && h.Value === "BlockBlob",
    ) ||
    f.HeaderList.some(
      (h: { Key: string; Value: string }) => h.Key.toLowerCase() === "content-md5" && h.Value !== checksum,
    )
  )
    throw fail();
  const put = await transport(url.href, {
    ...common,
    method: "PUT",
    headers: {
      "x-ms-blob-type": "BlockBlob",
      "Content-MD5": checksum,
      "Content-Type": "application/octet-stream",
    },
    body: new Uint8Array(pack.file),
  });
  if (put.status !== 201) throw fail();
  const finish = await transport(service + "FinishUpload", {
    ...common,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ReferenceNumber: ref, AzureBlobNameList: [blob] }),
  });
  if (finish.status !== 200) throw fail();
  return { ref, code: "Przekazano JPK", description: "Sprawdź status przetwarzania i pobierz UPO.", upo: "" };
}
