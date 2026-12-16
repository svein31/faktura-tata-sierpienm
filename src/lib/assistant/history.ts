import { isIsoCalendarDate } from "../nbp";
import type { Bill } from "./analysis";
const validMoney = (x: unknown): x is number =>
  typeof x === "number" && x >= 0 && x < 1e12 && Math.round(x * 100) / 100 === x;
export function historyRows(input: unknown): Bill[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 200) throw Error("Wybierz od 1 do 200 wierszy.");
  return input.map((r, i) => {
    if (
      !r ||
      !["sale", "expense"].includes(r.kind) ||
      typeof r.number !== "string" ||
      !r.number.trim() ||
      r.number.length > 150 ||
      typeof r.party !== "string" ||
      r.party.length > 300 ||
      typeof r.date !== "string" ||
      !isIsoCalendarDate(r.date) ||
      typeof r.due !== "string" ||
      (r.due && !isIsoCalendarDate(r.due)) ||
      typeof r.currency !== "string" ||
      !/^[A-Z]{3}$/.test(r.currency) ||
      !validMoney(r.gross) ||
      !r.gross ||
      !validMoney(r.paid) ||
      r.paid > r.gross
    )
      throw Error("Sprawdź dane w pozycji " + (i + 1) + ".");
    return {
      id: String(i),
      number: r.number.trim(),
      party: r.party.trim(),
      date: r.date,
      due: r.due,
      kind: r.kind,
      currency: r.currency,
      gross: r.gross,
      paid: r.paid,
    };
  });
}
export function archiveKey(r: Bill) {
  const norm = (s: string) => s.toLocaleLowerCase("pl").normalize("NFC").replace(/\s+/gu, " ").trim();
  return JSON.stringify([r.kind, norm(r.number), r.date, r.kind === "sale" ? "" : norm(r.party)]);
}
export function newRows(rows: Bill[], previous: Bill[]) {
  const map = new Map(previous.map((r) => [archiveKey(r), r]));
  return rows.filter((r) => {
    const k = archiveKey(r),
      old = map.get(k);
    if (
      old &&
      (r.gross !== old.gross ||
        r.currency !== old.currency ||
        r.paid !== old.paid ||
        r.due !== old.due ||
        r.party !== old.party)
    )
      throw Error("Rozbieżne dane dla " + r.number + ". Sprawdź plik przed zapisem.");
    map.set(k, r);
    return !old;
  });
}
