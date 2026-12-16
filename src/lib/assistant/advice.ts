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
  if (/porownaj|mniej|wiecej|sprzedaz|zarob|zmienil|miesiac|wynik/.test(x)) return "compare";
  if (/wydam|kupie|zakup za|zaplac[eę] za/.test(x)) return "expense";
}
