import { createHash } from "node:crypto";
import { ApiError } from "@/lib/api";
import { isAccountingInvoice } from "@/lib/accountant-summary";
import { lineNet, lineVat } from "@/lib/format";
import { isIsoCalendarDate } from "@/lib/nbp";
import { warsawDate } from "@/lib/scheduling";
import { isValidNipFormat, normalizeNip } from "@/lib/validation";
import type { Contractor, Expense, Invoice } from "@/lib/types";
import { vatPeriod, type VatFields, type VatPeriod } from "./vat-period";

type Firm = { id: string; nip: string; companyName: string };
export type VatRow = {
  key: string; number: string; sale: boolean; period: string; issue: string; date: string;
  name: string; nip: string; ksef: string; tags: string[]; k: VatFields; net: number; vat: number;
};
export function parsePeriod(body: Record<string, unknown>, now = new Date()) {
  const { month, cycle } = body;
  if (typeof month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month) ||
      month < "2026-02" || month > warsawDate(now).slice(0, 7) || !["M", "K"].includes(String(cycle)) ||
      typeof cycle !== "string") {
    throw new ApiError(400, "Wybierz miesiąc od lutego 2026 do bieżącego i tryb rozliczeń.");
  }
  return vatPeriod(month, cycle === "M" ? "M" : "K");
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ApiError(422, message);
}
export function xmlText(s: string, limit: number) {
  return typeof s === "string" && s.trim().length > 0 && s.length <= limit && !/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(s);
}
function nipOk(n: string) {
  return /^[1-9](?:\d[1-9]|[1-9]\d)\d{7}$/.test(n) && isValidNipFormat(n);
}
export function cents(value: number) {
  const n = Math.round(value * 100);
  check(Number.isSafeInteger(n) && Math.abs(n) <= 1e14 && Math.abs(n / 100 - value) < 0.00001, "Sprawdź kwotę i liczbę miejsc po przecinku.");
  return n;
}
function add(k: VatFields, field: number, amount: number) {
  const result = (k[field] || 0) + amount;
  check(Number.isSafeInteger(result) && Math.abs(result) <= 1e14, "Kwota przekracza zakres obliczeń.");
  k[field] = result;
}
const rateField = new Map([["zw",10],["0",13],["5",15],["8",17],["23",19]]);
const ksefPattern = /^([1-9]((\d[1-9])|([1-9]\d))\d{7}|M\d{9}|[A-Z]{3}\d{7})-(20[2-9][0-9]|2[1-9][0-9]{2}|[3-9][0-9]{3})(0[1-9]|1[0-2])(0[1-9]|[1-2][0-9]|3[0-1])-([0-9A-F]{6})-?([0-9A-F]{6})-([0-9A-F]{2})$/;
function validDate(date: string) { return isIsoCalendarDate(date) && date >= "2006-01-01"; }

export function invoicePeriod(i: Invoice) {
  const fallback = i.type === "sale" ? i.taxPointDate || i.saleDate : i.issueDate;
  return i.vatRegisterPeriod || fallback.slice(0, 7);
}
export function expensePeriod(e: Expense) {
  return e.vatRegisterPeriod || (e.receivedAt || e.issueDate).slice(0, 7);
}

function invoiceRow(i: Invoice, b: Contractor | undefined, firm: Firm): VatRow {
  const sale = i.type === "sale";
  check(b && (!b.companyId || b.companyId === firm.id), "Brak kontrahenta w tej firmie.");
  check([b.country, b.address?.country, i.buyerCountry].every(x => !x || x === "PL") &&
    [b.taxIdType, i.buyerTaxIdType].every(x => !x || x === "nip"), "Wymagany krajowy kontrahent z NIP.");
  check(i.currency === "PLN", "Waluta obca wymaga osobnego rozliczenia.");
  check(i.documentStatus !== "ready" && i.status !== "draft", "Sprawdź status wystawienia.");
  check(!i.documentKind || i.documentKind === "vat", "Zaliczki i rozliczenia końcowe wymagają odrębnej kontroli.");
  check(!i.isCorrection || (i.originalInvoiceNumber && i.vatRegisterPeriod), "Wskaż numer faktury źródłowej i okres VAT korekty.");
  check(sale || i.approvalStatus === "approved", "Najpierw zaakceptuj fakturę zakupu lub wyjaśnij jej odrzucenie.");
  check(!i.isWstoEe && !i.jpkDocumentType && !i.isSplitPayment &&
    (i.jpkProcedures || []).every(x => sale && x === "TP") &&
    (i.gtuCodes || []).every(x => sale && /^GTU_(0[1-9]|1[0-3])$/.test(x)), "Nietypowy dokument, oznaczenie lub procedura VAT.");
  check(!["queued", "sending", "verify_needed", "rejected"].includes(i.ksefStatus || "") &&
    !(i.ksef?.environmentRecorded && i.ksef.environment !== "production"), "Sprawdź środowisko lub status KSeF.");
  const ksef = i.ksefNumber || i.ksef?.number || "";
  check(!i.isCorrection || !i.originalKsefNumber || Boolean(ksef),
    "Korekta faktury z KSeF nie ma własnego numeru KSeF. Uzgodnij jej status przed eksportem.");
  check(!(i.ksefNumber && i.ksef?.number && i.ksefNumber !== i.ksef.number) &&
    (ksef || i.ksefStatus !== "accepted"), "Niespójny numer KSeF.");
  check(validDate(i.saleDate) && (!i.taxPointDate || validDate(i.taxPointDate)), "Nieprawidłowa data sprzedaży lub obowiązku podatkowego.");
  check(i.lines.length, "Brak pozycji faktury.");
  const k: VatFields = {};
  let net = 0, vat = 0;
  for (const l of i.lines) {
    const field = rateField.get(l?.vatRate);
    check(field && Number.isFinite(l.quantity) && Number.isFinite(l.netPrice) &&
      l.settlementNet == null && l.settlementVat == null, "Nieobsługiwana stawka lub pozycja faktury.");
    const n = cents(lineNet(l)), v = cents(lineVat(l));
    check(i.isCorrection || (n >= 0 && v >= 0), "Kwota ujemna wymaga oznaczenia korekty.");
    net += n; vat += v;
    if (sale) {
      add(k, field, n);
      if (field >= 15) add(k, field + 1, v);
    }
  }
  check((i.totalNet == null || cents(i.totalNet) === net) && (i.totalVat == null || cents(i.totalVat) === vat) &&
    (i.totalGross == null || cents(i.totalGross) === net + vat), "Sumy faktury różnią się od pozycji. Sprawdź dokument źródłowy.");
  if (!sale) { k[42] = net; k[43] = vat; }
  return { key: "i" + i.id, number: i.number, sale, period: invoicePeriod(i), issue: i.issueDate,
    date: sale ? i.saleDate : "", name: b.name, nip: normalizeNip(b.nip), ksef, k, net, vat,
    tags: [...new Set([...(i.gtuCodes || []), ...(i.jpkProcedures || [])])].sort() };
}
function expenseRow(e: Expense): VatRow {
  check(["verified", "sent_to_accountant"].includes(e.workflowStatus), "Zweryfikuj koszt w zakładce Wydatki.");
  check(!e.purchaseDocType && !e.isImport && e.currency === "PLN", "Wymagana zwykła faktura krajowa w PLN.");
  check((e.vatDeductiblePercent ?? 100) === 100, "Częściowe odliczenie wymaga osobnej weryfikacji.");
  check(!e.isKsefSource || e.ksefRefNumber, "Brak numeru źródłowego KSeF.");
  const net = cents(e.totalNet), vat = cents(e.totalVat);
  check(net >= 0 && vat >= 0 && net + vat === cents(e.totalGross), "Niezgodne kwoty lub korekta kosztu.");
  check(!e.receivedAt || (validDate(e.receivedAt) && e.receivedAt >= e.issueDate &&
    e.receivedAt.slice(0,7) <= expensePeriod(e)), "Sprawdź datę wpływu i okres odliczenia.");
  return { key: "e" + e.id, number: e.number, sale: false, period: expensePeriod(e), issue: e.issueDate,
    date: e.receivedAt || "", name: e.contractorName, nip: normalizeNip(e.contractorNip || e.nip || ""),
    ksef: e.ksefRefNumber || "", tags: [], k: e.isFixedAsset ? {40:net,41:vat} : {42:net,43:vat}, net, vat };
}

export function settleVat(firm: Firm, period: VatPeriod, invoices: Invoice[], contacts: Contractor[], expenses: Expense[]) {
  const company = { id: firm.id, nip: normalizeNip(firm.nip), companyName: firm.companyName };
  const rows: VatRow[] = [], problems: string[] = [], notes: string[] = [];
  if (!nipOk(company.nip) || !xmlText(company.companyName, 240)) problems.push("Sprawdź nazwę i NIP wybranej firmy.");
  const buyers = new Map(contacts.map(c => [c.id, c]));
  const references = new Map<string, VatRow>(), documents = new Map<string, VatRow>();
  const inPeriod = (p: string) => p >= period.from && p <= period.month;
  const outside = new Set<string>();
  const excluded = new Set<string>();
  const documentKey = (sale: boolean, nip: string, number: string) =>
    [sale, normalizeNip(nip), number.trim().toUpperCase()].join("|");
  function remember(set: Set<string>, sale: boolean, nip: string, number: string, ref?: string | null) {
    if (ref) set.add(ref.replace(/-/g,""));
    if (nip) set.add(documentKey(sale, nip, number));
  }
  for (const i of invoices) {
    if (i.sellerCompanyId !== firm.id || !isAccountingInvoice(i) || inPeriod(invoicePeriod(i))) continue;
    remember(outside, i.type === "sale", buyers.get(i.contractorId)?.nip || "", i.number, i.ksefNumber || i.ksef?.number);
  }
  for (const e of expenses) {
    if (e.companyId !== firm.id) continue;
    const target = !inPeriod(expensePeriod(e)) ? outside :
      e.vatDeductible === false || e.vatDeductiblePercent === 0 ? excluded : null;
    if (target) remember(target, false, e.contractorNip || e.nip || "", e.number, e.ksefRefNumber);
  }
  const collect = (number: string, build: () => VatRow) => {
    try {
      const row = build();
      check(xmlText(row.number, 256) && xmlText(row.name, 512) && nipOk(row.nip), "Sprawdź numer, nazwę oraz NIP kontrahenta.");
      check(validDate(row.issue) && (row.sale || row.issue.slice(0,7) <= row.period), "Sprawdź datę wystawienia i okres VAT.");
      check(!row.ksef || ksefPattern.test(row.ksef), "Sprawdź format numeru KSeF.");
      const key = documentKey(row.sale, row.nip, row.number);
      const ref = row.ksef.replace(/-/g,"");
      check(!outside.has(key) && !outside.has(ref), "Ten dokument występuje też w innym okresie VAT. Uzgodnij rejestry.");
      check(!excluded.has(key) && !excluded.has(ref), "Rozbieżne prawo do odliczenia.");
      const match = ref ? references.get(ref) : undefined;
      if (match && row.key.startsWith("e") && match.key.startsWith("i") && !match.sale &&
        documents.get(key) === match && row.net === match.net && row.vat === match.vat &&
        row.issue === match.issue && row.period === match.period && row.k[42] != null) {
        check(!match.date || row.date === match.date, "Różne daty wpływu w kopiach KSeF.");
        match.date = row.date;
        notes.push(number + " – identyczny zakup z KSeF ujęto raz.");
        return;
      }
      check(!match && !documents.has(key), "Możliwy duplikat lub różne dane tego samego dokumentu. Uzgodnij rejestry.");
      if (ref) references.set(ref, row);
      documents.set(key, row);
      if (!row.sale && !row.vat) { notes.push(number + " – zakup bez VAT do odliczenia."); return; }
      rows.push(row);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      problems.push(number + " – " + e.message);
    }
  };
  for (const i of invoices) {
    if (i.sellerCompanyId !== firm.id || !isAccountingInvoice(i)) continue;
    const p = invoicePeriod(i);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) { problems.push(i.number + " – brak poprawnego okresu VAT."); continue; }
    if (inPeriod(p)) collect(i.number, () => invoiceRow(i, buyers.get(i.contractorId), firm));
    else if (inPeriod(i.issueDate.slice(0, 7))) notes.push(i.number + " – okres VAT " + p + ".");
  }
  for (const e of expenses) {
    if (e.companyId !== firm.id) continue;
    const p = expensePeriod(e);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) { problems.push(e.number + " – sprawdź okres VAT."); continue; }
    if (!inPeriod(p)) { if (inPeriod(e.issueDate.slice(0, 7))) notes.push(e.number + " – okres VAT " + p + "."); continue; }
    if (e.vatDeductible === false || e.vatDeductiblePercent === 0) {
      notes.push(e.number + " – wyłączono z odliczenia VAT.");
      continue;
    }
    collect(e.number, () => expenseRow(e));
  }
  const totals: VatFields = {}, monthly: VatFields = {};
  for (const r of rows) {
    for (const [field, value] of Object.entries(r.k)) {
      add(totals, Number(field), value);
      if (r.period === period.month) add(monthly, Number(field), value);
    }
  }
  const result = { company, period, rows, problems, notes, totals, monthly };
  const revision = createHash("sha256").update(JSON.stringify(result)).digest("hex");
  return { ...result, revision };
}
export type VatPreview = ReturnType<typeof settleVat>;
