import type { ImportRow } from "../contractor-import-fields";
import { parseImportCsv } from "../csv-import";
import { isIsoCalendarDate } from "../nbp";
import { parseBankAmount } from "../banking/allocation";
import { inspect, type Bill } from "./analysis";

const clean = (s: string) => s.toLowerCase().trim().replace(/\s+/gu, " ");
export function trial(text: string, today: string, defaultKind: "sale" | "expense") {
  const { headers, rows } = parseImportCsv(text);
  const col = (...names: string[]) => {
    const matches = headers.flatMap((h, i) => (names.includes(clean(h)) ? [i] : []));
    if (matches.length > 1) throw new Error("Niejednoznaczna kolumna " + names[0]);
    return matches[0] ?? -1;
  };
  const number = col("numer", "nr faktury", "numer faktury", "number", "numer dokumentu");
  const gross = col("brutto", "wartość brutto", "kwota brutto", "suma brutto", "price_gross", "razem brutto");
  const date = col("data wystawienia", "data", "issue_date");
  const due = col("termin płatności", "payment_to"),
    party =
      defaultKind === "sale"
        ? col("kontrahent", "nabywca", "buyer_name", "nazwa kontrahenta")
        : col("kontrahent", "sprzedawca", "seller_name", "nazwa kontrahenta", "dostawca");
  const prefix = defaultKind === "sale" ? "buyer_" : "seller_";
  const nip = col(
    "nip kontrahenta",
    defaultKind === "sale" ? "nip nabywcy" : "nip sprzedawcy",
    prefix + "tax_no",
    prefix + "nip",
  );
  const street = col("ulica kontrahenta", prefix + "street"),
    city = col("miasto kontrahenta", prefix + "city"),
    postal = col("kod pocztowy kontrahenta", prefix + "post_code");
  const contacts: ImportRow[] = [];
  const currency = col("waluta", "currency"),
    paid = col("zapłacono", "kwota zapłacona", "paid"),
    status = col("status", "status płatności");
  if ([number, gross, date, currency].includes(-1))
    throw new Error("Potrzebne kolumny to Numer, Data wystawienia, Brutto i Waluta.");
  const parseDate = (s: string) => s.replace(/^(\d\d)[.\/-](\d\d)[.\/-](\d{4})$/, "$3-$2-$1");
  const amount = (s: string) => {
    if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(s)) return null;
    return parseBankAmount(s.replace(/\s/g, ""));
  };
  const valid: Bill[] = [],
    issues: string[] = [];
  rows.forEach((r, i) => {
    const total = amount(r[gross]),
      when = parseDate(r[date]),
      deadline = parseDate(r[due] || ""),
      ccy = r[currency].toUpperCase();
    const state = clean(r[status] || "");
    const settled = ["opłacona", "zapłacona", "paid", "opłacono"].includes(state);
    const unpaid = ["nieopłacona", "niezapłacona", "unpaid"].includes(state);
    const partial = ["częściowo opłacona", "częściowo zapłacona", "partial", "partially paid"].includes(state);
    const value = r[paid]
      ? amount(r[paid])
      : settled
        ? total
        : unpaid || ["wystawiona", "issued", "sent", "wysłana"].includes(state)
          ? 0
          : null;
    if (
      !r[number] ||
      !total ||
      !isIsoCalendarDate(when) ||
      (deadline && !isIsoCalendarDate(deadline)) ||
      !/^([A-Z]{3})$/.test(ccy) ||
      value == null ||
      value > total ||
      (settled && value !== total) ||
      (unpaid && value !== 0) ||
      (partial && (value === 0 || value === total)) ||
      /anul|korekt|szkic|pro[ -]?forma|cancel|draft|correction|credit[ _-]?note|void/.test(state)
    ) {
      issues.push("Wiersz " + (i + 2) + " · sprawdź numer, daty, walutę, kwoty i status płatności.");
      return;
    }
    if (r[nip] && r[party])
      contacts.push({
        name: r[party],
        nip: r[nip],
        street: r[street] || "",
        city: r[city] || "",
        postal: r[postal] || "",
        email: "",
        phone: "",
      });
    valid.push({
      id: String(i),
      number: r[number],
      kind: defaultKind,
      party: r[party] || "",
      date: when,
      due: deadline,
      currency: ccy,
      gross: total,
      paid: value,
    });
  });
  return { valid, issues, contacts, report: inspect(valid, [], today) };
}
