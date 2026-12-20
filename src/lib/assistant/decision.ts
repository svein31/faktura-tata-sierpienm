import { invoiceNumberSeries } from "../invoice-numbering";
import type { Bill } from "./analysis";
import { round2 } from "../tax/money";
import { isIsoCalendarDate } from "../nbp";
import { addCalendarDays } from "../scheduling";

export const decisions = [
  "Zatrudnienie",
  "Zakup sprzętu lub auta",
  "Leasing",
  "Zmiana cen",
  "Utrata klienta",
  "Wzrost kosztów",
];
export function periods(today: string, offset: number) {
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 7);
}
export function history(docs: Bill[], today: string) {
  const months = [-3, -2, -1].map((n) => periods(today, n));
  const clients = new Map<string, { name: string; amount: number }>();
  let sales = 0,
    costs = 0;
  const coverage = new Set<string>();
  for (const d of docs) {
    const month = d.date.slice(0, 7);
    if (d.currency !== "PLN" || !months.includes(month) || d.review) continue;
    const amount = Math.round(d.gross * 100);
    coverage.add(month);
    if (d.kind !== "sale") {
      costs += amount;
      continue;
    }
    sales += amount;
    if (!d.clientId) continue;
    const item = clients.get(d.clientId) || { name: d.party || "Brak nazwy", amount: 0 };
    item.amount += amount;
    clients.set(d.clientId, item);
  }
  return {
    sales: Math.round(sales / 3) / 100,
    costs: Math.round(costs / 3) / 100,
    coverage: coverage.size,
    months,
    clients: [...clients.values()]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 30)
      .map((c) => ({
        ...c,
        amount: Math.round(c.amount / 3) / 100,
        share: sales > 0 ? Math.round((c.amount / sales) * 100) : 0,
      })),
  };
}
export function decision(today: string, kind: number, values: string[], start: number) {
  if (
    values.length !== 6 ||
    !Number.isInteger(start) ||
    start < 1 ||
    start > 12 ||
    !Number.isInteger(kind) ||
    !decisions[kind] ||
    values.some(
      (v, i) =>
        !(i === 0 || (kind === 3 && i === 3) ? /^-?\d{1,9}([,.]\d{1,2})?$/ : /^\d{1,9}([,.]\d{1,2})?$/).test(
          v.trim(),
        ),
    )
  )
    return null;
  const [opening, sales, costs, amount, upfront, reserve] = values.map((v) =>
    Math.round(Number(v.replace(",", ".")) * 100),
  );
  if ((kind === 3 && (amount < -10000 || amount > 100000)) || (kind === 4 && amount > sales)) return null;
  const monthly = kind === 3 ? Math.round((sales * amount) / 10000) : kind === 1 ? 0 : -amount;
  const single = kind === 1 ? amount : kind === 2 ? upfront : 0;
  let base = opening,
    after = opening;
  return Array.from({ length: 12 }, (_, i) => {
    const num = i + 1;
    base += sales - costs - reserve;
    after += sales - costs - reserve + (num >= start ? monthly : 0) - (num === start ? single : 0);
    return { month: periods(today, num), base: base / 100, after: after / 100, delta: (after - base) / 100 };
  });
}
export function gaps(invoices: Bill[], pattern?: string | null) {
  const series = new Map<string, Map<number, string>>();
  for (const b of invoices) {
    if (b.kind !== "sale") continue;
    if (pattern) {
      try {
        const { regex } = invoiceNumberSeries(pattern, b.date, "FV");
        const match = regex.exec(b.number);
        if (match && Number.isSafeInteger(Number(match[1]))) {
          const group = regex.source;
          if (!series.has(group)) series.set(group, new Map());
          series.get(group)!.set(Number(match[1]), b.number);
          continue;
        }
      } catch {
        continue;
      }
    }
    const m = b.number.match(/^([^0-9]*)(\d{2,7})([\/-]\d{4})$/);
    if (!m) continue;
    const group = m[1] + "#" + m[3];
    if (!series.has(group)) series.set(group, new Map());
    series.get(group)!.set(Number(m[2]), b.number);
  }
  return [...series.values()]
    .flatMap((list) => {
      const nums = [...list.keys()].sort((a, b) => a - b);
      return nums.slice(1).flatMap((n, i) => (n - nums[i] > 1 ? [list.get(nums[i]) + " – " + list.get(n)] : []));
    })
    .slice(0, 10);
}
export function paymentDelay(due: string | null, paid?: string) {
  return due && paid && isIsoCalendarDate(due) && isIsoCalendarDate(paid)
    ? Math.max(0, Math.round((Date.parse(paid) - Date.parse(due)) / 86400000))
    : null;
}
export function dailyBuffer(
  start: number,
  rows: { date: string; incoming: number; outgoing: number }[],
  today: string,
) {
  let amount = Math.round(start * 100);
  const days = Array.from({ length: 91 }, (_, i) => {
    const date = addCalendarDays(today, i);
    const row = rows.find((d) => d.date === date);
    amount += (row?.incoming ?? 0) - (row?.outgoing ?? 0);
    return { date, amount: amount / 100 };
  });
  return {
    first: days.find((d) => d.amount < 0),
    low: days.reduce((a, b) => (a.amount < b.amount ? a : b)),
    end: days[90],
  };
}
export type Segment = {
  id: string;
  name: string;
  revenue: number;
  cost: number;
  minutes: number;
  delays: number[];
  incomplete: boolean;
};
export function customers(parts: Segment[]) {
  const map = new Map<string, Segment>();
  for (const part of parts) {
    const item = map.get(part.id) ?? { ...part, revenue: 0, cost: 0, minutes: 0, delays: [] };
    item.revenue = round2(item.revenue + part.revenue);
    item.cost = round2(item.cost + part.cost);
    item.minutes += part.minutes;
    item.incomplete ||= part.incomplete;
    item.delays.push(...part.delays);
    map.set(part.id, item);
  }
  return [...map.values()]
    .map((item) => {
      const profit = round2(item.revenue - item.cost);
      const { delays, ...row } = item;
      return {
        ...row,
        profit,
        margin: item.revenue > 0 ? round2((profit / item.revenue) * 100) : null,
        delay: delays.length ? round2(delays.reduce((a, b) => a + b, 0) / delays.length) : null,
      };
    })
    .sort((a, b) => Number(a.incomplete) - Number(b.incomplete) || b.profit - a.profit);
}
