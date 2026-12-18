import { filingEntry } from "./filing-access";
import { warsawDate } from "../scheduling";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { ApiError } from "../api";
import { normalizeNip, isValidNipFormat } from "../validation";
import { boundedText } from "./provider-http";
import { createHash } from "node:crypto";

type RecordMap = Record<string, unknown>;
function object(v: unknown): RecordMap {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as RecordMap) : {};
}
function xml(text: string) {
  if (!text.trim() || /<!DOCTYPE|<!ENTITY/i.test(text) || XMLValidator.validate(text) !== true)
    throw new ApiError(400, "Nieprawidłowy plik XML.");
  return new XMLParser({
    processEntities: false,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: false,
    ignoreAttributes: true,
    maxNestedTags: 96,
  }).parse(text);
}
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
export function inspectPit(bytes: Uint8Array, nip: string) {
  if (!bytes.length || bytes.length > 1500000) throw new ApiError(400, "Plik musi mieć do 1,5 MB.");
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const parsed = xml(source);
  const wrapped = [object(parsed.Signature).Object]
    .flat()
    .map((x) => object(x).Deklaracja)
    .filter(Boolean);
  if (wrapped.length > 1 || (wrapped.length && parsed.Deklaracja))
    throw new ApiError(400, "Nie można przesłać kilku deklaracji naraz.");
  const d = object(parsed.Deklaracja ?? wrapped[0]),
    h = object(d.Naglowek),
    who = object(d.Podmiot1);
  const id = str(object(who.OsobaFizyczna).NIP) || str(who.NIP);
  const form = str(h.KodFormularza),
    year = str(h.Rok);
  if (
    !/^PIT-(28|36|36L)$/.test(form) ||
    !/^202[56]$/.test(year) ||
    year >= warsawDate().slice(0, 4) ||
    str(h.CelZlozenia) !== "1" ||
    str(h.WariantFormularza) !==
      (form === "PIT-36" ? "32" : form === "PIT-36L" ? "21" : year === "2025" ? "27" : "28") ||
    !Object.keys(object(d.PozycjeSzczegolowe)).length ||
    str(d.Pouczenia) !== "1" ||
    !object(object(d.Signature ?? parsed.Signature).SignedInfo).Reference ||
    !isValidNipFormat(id) ||
    normalizeNip(nip) !== id ||
    !str(object(d.Signature ?? parsed.Signature).SignatureValue) ||
    !source.includes("http://uri.etsi.org/01903/") ||
    !source.includes("http://www.w3.org/2000/09/xmldsig#")
  )
    throw new ApiError(
      422,
      "Wymagana jest pierwsza deklaracja za zakończony rok 2025 lub 2026, PIT-28, PIT-36 lub PIT-36L z NIP firmy i podpisem XAdES wewnątrz XML.",
    );
  return { form, year, hash: createHash("sha256").update(bytes).digest("hex") };
}
export function parseReply(input: string, op: "requestUPO" | "sendDocument", nip: string, reference?: string) {
  const response = object(xml(input).Envelope?.Body?.[op + "Response"]);
  const code = str(response.status),
    ref = str(response.refId) || reference;
  if (
    !/^[1-4]\d{2}$/.test(code) ||
    (ref && !/^[a-f0-9]{32}$/i.test(ref)) ||
    (reference && ref !== reference) ||
    (op === "sendDocument" && code.startsWith("3") && !ref)
  )
    throw new ApiError(502, "Niepełna odpowiedź MF. Zweryfikuj status w serwisie urzędowym.");
  const result = { code, ref: ref || null, description: str(response.statusOpis).slice(0, 320), upo: "" };
  if (code !== "200" || op !== "requestUPO") return result;
  const raw = response.upo;
  if (typeof raw !== "string" || !raw.trim()) throw new ApiError(502, "Brak dokumentu UPO w odpowiedzi MF.");
  const upo = raw.trimStart().startsWith("&lt;")
    ? raw.replace(
        /&(lt|gt|amp|quot|apos);/g,
        (_, s: string) => ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" })[s]!,
      )
    : raw;
  verifyReceipt(upo, nip, reference);
  return { ...result, upo };
}
function verifyReceipt(upo: string, nip: string, reference?: string) {
  const signature = object(xml(upo).Signature);
  const proofs = [signature.Object]
    .flat()
    .map((x) => object(object(x).Potwierdzenie))
    .filter((p) => p.NumerReferencyjny);
  const p = proofs[0];
  if (
    proofs.length !== 1 ||
    !str(signature.SignatureValue) ||
    !reference ||
    str(p.NumerReferencyjny).toLowerCase() !== reference.toLowerCase() ||
    str(p.NIP1) !== normalizeNip(nip) ||
    !["true", "1"].includes(str(p.Przyjeto))
  )
    throw new ApiError(
      409,
      "Nie potwierdzono zgodności UPO z numerem referencyjnym i firmą. Sprawdź dokument w MF.",
    );
}
export async function mfRequest(
  live: boolean,
  nip: string,
  request: { reference: string } | { document: Uint8Array },
  transport = fetch,
) {
  const action = "reference" in request ? "requestUPO" : "sendDocument";
  let value: string;
  if ("reference" in request) {
    if (!/^[a-f0-9]{32}$/i.test(request.reference)) throw new ApiError(400, "Sprawdź numer referencyjny.");
    value = "<x:refId>" + request.reference + "</x:refId><x:language>pl</x:language>";
  } else {
    inspectPit(request.document, nip);
    value = "<x:document>" + Buffer.from(request.document).toString("base64") + "</x:document>";
  }
  const url = live
    ? "https://bramka.e-deklaracje.mf.gov.pl/uslugi/dokumenty"
    : "https://test-bramka.edeklaracje.gov.pl/uslugi/dokumenty";
  const body =
    '<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" xmlns:x="https://bramka.e-deklaracje.mf.gov.pl/xsd"><s:Body><x:' +
    action +
    ">" +
    value +
    "</x:" +
    action +
    "></s:Body></s:Envelope>";
  const r = await transport(url, {
    method: "POST",
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '"urn:' + action + '"' },
    body,
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
    redirect: "error",
  });
  if (!r.ok) throw new ApiError(502, "Brak potwierdzenia połączenia z MF.");
  return parseReply(await boundedText(r), action, nip, "reference" in request ? request.reference : undefined);
}
export function filingConfig(company: string, owner: string, raw = process.env.FP_EDEKLARACJE) {
  try {
    const item = filingEntry(company, owner, raw);
    if (
      item?.ownerId === owner &&
      ["test", "live"].includes(item.mode) &&
      !(item.mode === "live" && process.env.CONTEXT && process.env.CONTEXT !== "production")
    )
      return { live: item.mode === "live", submit: item.submit === true };
  } catch {}
}

export async function jpkStatus(live: boolean, nip: string, ref: string, transport = fetch) {
  if (!/^[a-f0-9]{32}$/i.test(ref)) throw new ApiError(400, "Niepoprawny numer referencyjny JPK.");
  const root = live ? "https://e-dokumenty.mf.gov.pl" : "https://test-e-dokumenty.mf.gov.pl";
  const r = await transport(root + "/api/Storage/Status/" + ref, {
    cache: "no-store",
    redirect: "error",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new ApiError(502, "Brak odpowiedzi bramki JPK.");
  const d = JSON.parse(await boundedText(r)),
    code = String(d.Code);
  if (!/^[1-4]\d{2}$/.test(code)) throw new ApiError(502, "Nieznany status JPK.");
  const upo = code === "200" && typeof d.Upo === "string" ? d.Upo : "";
  if (code === "200") verifyReceipt(upo, nip, ref);
  return { code, ref, description: str(d.Description).slice(0, 320), upo };
}
