import { addCalendarDays } from "../scheduling";
import type { Bill } from "./analysis";

export function comparison(docs: Bill[], today: string) {
  const start = today.slice(0, 7) + "-01",
    lastEnd = addCalendarDays(start, -1),
    previous = lastEnd.slice(0, 7) + "-01";
  const days = Math.min(Number(today.slice(-2)), Number(lastEnd.slice(-2)));
  const periods = [start, previous].map((from) => {
    const to = addCalendarDays(from, days - 1);
    const items = docs.filter((b) => b.currency === "PLN" && b.date >= from && b.date <= to);
    const sum = (sale: boolean) =>
      items.filter((b) => (b.kind === "sale") === sale).reduce((s, b) => s + Math.round(b.gross * 100), 0);
    const sales = sum(true),
      costs = sum(false);
    return { from, to, sales, costs, difference: sales - costs, count: items.length };
  });
  const recent = docs
    .filter((d) => d.kind === "sale" && d.party && d.clientId && d.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date));
  const customers = new Map<
    string,
    {
      name: string;
      gross: number;
      id: string;
      number: string;
      date: string;
      previous?: { id: string; number: string };
    }
  >();
  for (const b of recent) {
    const row = customers.get(b.clientId!) ?? {
      name: b.party,
      gross: 0,
      id: b.id,
      number: b.number,
      date: b.date,
      previous: undefined,
    };
    if (!row.previous && b.date >= previous && b.date <= lastEnd) row.previous = { id: b.id, number: b.number };
    if (b.currency === "PLN" && b.date >= start) row.gross += Math.round(b.gross * 100);
    customers.set(b.clientId!, row);
  }
  return { periods, customers: [...customers.values()].slice(0, 500) };
}
export function normalize(text: string) {
  return text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "").trim();
}
export function requestTopic(q: string) {
  const x = normalize(q);
  if (/faktur/.test(x) && /(przygotuj|wystaw|utworz|zrob|ponow|skopiuj|powtorz)/.test(x)) return "clone";
  if (/klien|kontrahen|nabywc/.test(x) && /sprzed|najw|lider|przychod|obrot/.test(x)) return "ranking";
  if (/wydam|kupie|zakup za|zaplac[eę] za/.test(x)) return "expense";
  if (/porownaj|mniej|wiecej|sprzedaz|zarob|zmienil|miesiac|wynik/.test(x)) return "compare";
}

export function parsePln(raw: string) {
  const match = raw.trim().match(/^(\d{1,10}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,3})(?:[,.](\d{1,2}))?$/);
  if (!match) return null;
  const whole = match[1].replace(/\s/g, "");
  return whole.length > 10 ? null : Number(whole) * 100 + Number((match[2] || "").padEnd(2, "0"));
}
export function expensePrice(q: string) {
  // Avoid accepting a numeric suffix (e.g. interpreting "2.500 zł" as "500 zł").
  const match = q.match(/^[^\d+\-−]*?(\d[\d., \u00a0\u202f]*)\s*(?:zł|pln)(?![\p{L}\d])[^\d]*$/iu);
  return match ? parsePln(match[1]) || null : null;
}
