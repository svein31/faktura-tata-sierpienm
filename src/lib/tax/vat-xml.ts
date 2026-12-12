import { ApiError, cleanStr } from "@/lib/api";
import { xmlEscape } from "@/lib/jpk";
import offices from "@/lib/jpk-office-codes.json";
import { isValidEmail } from "@/lib/email/validation";
import { isIsoCalendarDate } from "@/lib/nbp";
import { warsawDate } from "@/lib/scheduling";
import { declarationFields, type VatFields } from "./vat-period";
import { xmlText, type VatPreview, type VatRow } from "./vat-settlement";

const tag = (k: string, value: string | number) => "<" + k + ">" + xmlEscape(value) + "</" + k + ">";
const money = (c: number) => (c / 100).toFixed(2);
const fields = (prefix: "P" | "K", values: VatFields) => Object.entries(values)
  .map(([id,n]) => tag(prefix + "_" + id, prefix === "K" ? money(n) : n)).join("");
function dict(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : {};
}

export function vatXml(preview: VatPreview, body: Record<string, unknown>, now = new Date()) {
  const { company, rows, period, totals, monthly } = preview;
  if (preview.revision !== body.revision) throw new ApiError(409, "Dokumenty zmieniły się. Odśwież podgląd i sprawdź kwoty ponownie.");
  if (preview.problems.length) throw new ApiError(422, "Wyjaśnij problemy w rejestrze VAT.");
  if (period.end >= warsawDate(now)) throw new ApiError(422, "Eksport dostępny po zakończeniu miesiąca.");
  if (body.reviewed !== true || body.domestic !== true || (period.declaration && body.acknowledged !== true)) {
    throw new ApiError(400, "Sprawdź zakres, dokumenty i pouczenia przed pobraniem.");
  }
  if (body.entity !== "jdg" && body.entity !== "company") throw new ApiError(400, "Wybierz rodzaj podatnika.");
  const email = cleanStr(body.email, 255, "e-mail"), office = cleanStr(body.office, 4, "kod urzędu");
  if (!offices.includes(office) || !isValidEmail(email)) throw new ApiError(400, "Sprawdź kod urzędu i e-mail podatnika.");
  let taxpayer = "<OsobaNiefizyczna>" + tag("NIP", company.nip) + tag("PelnaNazwa", company.companyName) + tag("Email", email) + "</OsobaNiefizyczna>";
  if (body.entity === "jdg") {
    const first = cleanStr(body.firstName, 30, "imię"), last = cleanStr(body.lastName, 81, "nazwisko");
    const birth = cleanStr(body.birthDate, 10, "data urodzenia");
    if (!xmlText(first, 30) || !xmlText(last, 81) || !isIsoCalendarDate(birth) || birth < "1900-01-01" || birth > period.end) {
      throw new ApiError(400, "Sprawdź imię, nazwisko i datę urodzenia.");
    }
    taxpayer = "<OsobaFizyczna>" + tag("etd:NIP", company.nip) + tag("etd:ImiePierwsze", first) +
      tag("etd:Nazwisko", last) + tag("etd:DataUrodzenia", birth) + tag("Email", email) + "</OsobaFizyczna>";
  }
  const quarterly = period.cycle === "K";
  const variant = quarterly ? "17" : "23", form = quarterly ? "VAT-7K" : "VAT-7";
  const kind = "JPK_V7" + period.cycle, ns = quarterly ? "14089" : "14090";
  const root = '<?xml version="1.0" encoding="UTF-8"?><JPK xmlns="http://crd.gov.pl/wzor/2025/12/19/' + ns +
    '/" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/">';
  const header = '<Naglowek><KodFormularza kodSystemowy="' + kind + ' (3)" wersjaSchemy="1-0E">JPK_VAT</KodFormularza>' +
    tag("WariantFormularza", 3) + tag("DataWytworzeniaJPK", now.toISOString()) + tag("NazwaSystemu","FakturaProsto") +
    '<CelZlozenia poz="P_7">1</CelZlozenia>' + tag("KodUrzedu",office) + tag("Rok",period.year) + tag("Miesiac",period.m) +
    '</Naglowek><Podmiot1 rola="Podatnik">' + taxpayer + "</Podmiot1>";
  let declaration = "";
  if (period.declaration) {
    if (typeof body.carry !== "number" || !Number.isSafeInteger(body.carry) || body.carry < 0 || body.carry > 1e12) {
      throw new ApiError(400, "P_39 wymaga nieujemnej kwoty w pełnych złotych.");
    }
    const p = declarationFields(totals, body.carry);
    declaration = '<Deklaracja><Naglowek><KodFormularzaDekl kodSystemowy="' + form + ' (' + variant +
      ')" kodPodatku="VAT" rodzajZobowiazania="Z" wersjaSchemy="1-0E">' + form + '</KodFormularzaDekl>' +
      tag("WariantFormularzaDekl",variant) + (quarterly ? tag("Kwartal",period.quarter) : "") +
      "</Naglowek><PozycjeSzczegolowe>" + fields("P",p) + "</PozycjeSzczegolowe><Pouczenia>1</Pouczenia></Deklaracja>";
  }
  const markers = dict(body.markers), receipts = dict(body.receipts);
  function reference(r: VatRow) {
    if (r.ksef) return tag("NrKSeF",r.ksef);
    const code = markers[r.key];
    if (code !== "BFK" && code !== "OFF") throw new ApiError(400, r.number + " – wybierz oznaczenie faktury bez numeru KSeF.");
    return tag(code, 1);
  }
  const current = rows.filter(r => r.period === period.month);
  const sales = current.filter(r => r.sale), purchases = current.filter(r => !r.sale);
  const country = tag("KodKrajuNadaniaTIN","PL");
  const saleRows = sales.map((r,i) => "<SprzedazWiersz>" + tag("LpSprzedazy",i+1) + country +
    tag("NrKontrahenta",r.nip) + tag("NazwaKontrahenta",r.name) + tag("DowodSprzedazy",r.number) +
    tag("DataWystawienia",r.issue) + (r.date !== r.issue ? tag("DataSprzedazy",r.date) : "") +
    reference(r) + r.tags.map(t => tag(t,1)).join("") + fields("K",r.k) + "</SprzedazWiersz>").join("");
  const purchaseRows = purchases.map((r,i) => {
    const received = r.date || receipts[r.key];
    if (typeof received !== "string" || !isIsoCalendarDate(received) || received < r.issue || received > period.end) {
      throw new ApiError(400, r.number + " – podaj poprawną datę wpływu w okresie od wystawienia do końca miesiąca odliczenia.");
    }
    return "<ZakupWiersz>" + tag("LpZakupu",i+1) + country + tag("NrDostawcy",r.nip) +
      tag("NazwaDostawcy",r.name) + tag("DowodZakupu",r.number) + tag("DataZakupu",r.issue) +
      (received !== r.issue ? tag("DataWplywu",received) : "") + reference(r) + fields("K",r.k) + "</ZakupWiersz>";
  }).join("");
  const control = (type: "Sprzedaz" | "Zakup", n: number, codes: number[]) => {
    const sale = type === "Sprzedaz";
    return "<" + type + "Ctrl>" + tag(sale ? "LiczbaWierszySprzedazy" : "LiczbaWierszyZakupow", n) +
      tag(sale ? "PodatekNalezny" : "PodatekNaliczony", money(codes.reduce((s,k) => s + (monthly[k] || 0), 0))) +
      "</" + type + "Ctrl>";
  };
  return root + header + declaration + "<Ewidencja>" + saleRows + control("Sprzedaz", sales.length, [16,18,20]) +
    purchaseRows + control("Zakup", purchases.length, [41,43]) + "</Ewidencja></JPK>";
}
