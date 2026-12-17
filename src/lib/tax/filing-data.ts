import { isIsoCalendarDate } from "../nbp";
import { normalizeNip, isValidNipFormat } from "../validation";
import { statement, type Scenario, type Book } from "./statement";

export type Taxpayer = { first: string; last: string; birth: string };
export type FilingInputs = { book: Book; scenario: Scenario; today: string; person: Taxpayer; confirmed: boolean };
export const header = '<?xml version="1.0" encoding="UTF-8"?>';
export function xml(label: string, value: string | number) {
  return (
    "<" +
    label +
    ">" +
    String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") +
    "</" +
    label +
    ">"
  );
}
export function line(value: string, name: string, limit: number) {
  const str = value.normalize("NFC").trim();
  if (!str || str.length > limit || /[\u0000-\u001f\ufffe\uffff\ud800-\udfff]/u.test(str))
    throw Error("Sprawdź pole „" + name + "” (do " + limit + " znaków).");
  return str;
}
export function amount(n: number) {
  if (!Number.isFinite(n) || n < 0 || n > 999999999.99 || Math.abs(n * 100 - Math.round(n * 100)) > 0.0001)
    throw Error("Kwota poza zakresem. Sprawdź wartości w złotych i groszach.");
  return n.toFixed(2);
}
export function checked(o: FilingInputs) {
  const { book, scenario: s, person: p, today } = o;
  if (!o.confirmed) throw Error("Przeczytaj pouczenia i potwierdź zgodność danych.");
  if (!isIsoCalendarDate(today) || !/^2026-(0[1-9]|1[012])$/.test(book.period) || book.period >= today.slice(0, 7))
    throw Error("Eksport wymaga zakończonego okresu z 2026 r.");
  if (!["skala", "liniowy", "ryczalt"].includes(s.mode) || s.paid.length !== 12)
    throw Error("Wybierz prawidłowe rozliczenie JDG.");
  for (const m of s.paid) for (const v of [m.social, m.health, m.fund]) amount(v);
  for (const n of Object.values(s.overrides)) amount(n);
  const nip = normalizeNip(book.nip || "");
  if (!isValidNipFormat(nip) || /^0+$/.test(nip)) throw Error("Sprawdź NIP w danych firmy.");
  const first = line(p.first, "Imię", 22),
    last = line(p.last, "Nazwisko", 31),
    birth = p.birth;
  if (
    ![first, last].every((v) => /^\p{L}[\p{L} .’'-]*$/u.test(v)) ||
    !isIsoCalendarDate(birth) ||
    birth < "1900-01-01" ||
    birth >= book.period + "-01"
  )
    throw Error("Sprawdź imię, nazwisko i datę urodzenia podatnika.");
  if (
    book.entries.some(
      (row) =>
        row.status === "accepted" &&
        (!isIsoCalendarDate(row.date) ||
          !row.date.startsWith("2026-") ||
          row.date.slice(0, 7) > book.period ||
          (row.pln !== null && !Number.isFinite(row.pln))),
    )
  )
    throw Error("Sprawdź daty i wartości dokumentów w ewidencji.");
  const data = statement(book, s);
  if (!data.result || data.issues.length || book.scans)
    throw Error(data.issues[0] || "Sprawdź nieprzetworzone skany i dane księgowe.");
  return { nip, first, last, birth, data, r: data.result };
}
