import { moneyCents } from "../banking/allocation";
import { isIsoCalendarDate } from "../nbp";
import { warsawDate } from "../scheduling";

export const scenarios = {
  hire: ["Zatrudnienie", "Miesięczny koszt pracodawcy", "Koszt wdrożenia"],
  buy: ["Zakup auta lub sprzętu", "Koszt zakupu", "Miesięczne utrzymanie"],
  lease: ["Leasing", "Miesięczna rata", "Wpłata początkowa"],
  prices: ["Podwyżka cen", "Podwyżka w %", "Wpływy objęte zmianą / mies."],
  loss: ["Utrata klienta", "Utracone wpływy / mies.", "Oszczędzone koszty / mies."],
  costs: ["Wzrost kosztów", "Wzrost w %", "Wydatki objęte zmianą / mies."],
};
export type Scenario = keyof typeof scenarios;
export function simulate(today: string, kind: Scenario, start: number, values: string[]) {
  if (
    !Object.hasOwn(scenarios, kind) ||
    !isIsoCalendarDate(today) ||
    !Number.isInteger(start) ||
    start < 1 ||
    start > 12 ||
    values.length !== 5 ||
    values.some((v, i) => !(i === 0 ? /^-?\d{1,9}([,.]\d{1,2})?$/ : /^\d{1,9}([,.]\d{1,2})?$/).test(v.trim()))
  )
    return;
  const [opening, income, cost, a, b] = values.map((v) => moneyCents(Number(v.replace(",", "."))));
  const percent = kind === "prices" || kind === "costs";
  if (
    !a ||
    (percent && (!b || a > 100000 || b > (kind === "prices" ? income : cost))) ||
    (kind === "loss" && (a > income || b > cost))
  )
    return;
  const rate = percent ? Number((BigInt(a) * BigInt(b) + BigInt(5000)) / BigInt(10000)) : 0;
  const [recurring, once] =
    kind === "prices"
      ? [rate, 0]
      : kind === "costs"
        ? [-rate, 0]
        : kind === "loss"
          ? [b - a, 0]
          : kind === "buy"
            ? [-b, -a]
            : [-a, -b];
  const date = new Date(today.slice(0, 7) + "-01T00:00:00Z");
  return Array.from({ length: 12 }, (_, i) => {
    const index = i + 1,
      base = opening + (income - cost) * index,
      difference = index < start ? 0 : once + recurring * (index - start + 1);
    date.setUTCMonth(date.getUTCMonth() + 1);
    return { month: date.toISOString().slice(0, 7), base, balance: base + difference, difference };
  });
}
type Sale = {
  id: string;
  contractorId: string;
  currency: string;
  totalNet: number | null;
  dueDate: string;
  status: string;
  paymentStatus: string | null;
  isCorrection: boolean | null;
  payments: { paidAt: Date }[];
};
type Allocation = {
  clients: string[];
  missing: boolean;
  totals: { currency: string; minutes: number; totalCost: number; time: number }[];
};
export function rankClients(
  sales: Sale[],
  projects: Allocation[],
  linked: Set<string>,
  names: Map<string, string>,
) {
  type Row = {
    id: string;
    name: string;
    currency: string;
    revenue: number;
    cost: number;
    minutes: number;
    time: number;
    missing: boolean;
    days: number;
    paid: number;
    count: number;
  };
  const rows = new Map<string, Row>();
  let skipped = 0,
    unallocated = 0,
    undated = 0;
  function row(id: string, currency: string) {
    const key = id + ":" + currency;
    if (!rows.has(key))
      rows.set(key, {
        id,
        name: names.get(id) || "Nieznany klient",
        currency,
        revenue: 0,
        cost: 0,
        minutes: 0,
        time: 0,
        missing: !names.has(id),
        days: 0,
        paid: 0,
        count: 0,
      });
    return rows.get(key)!;
  }
  for (const s of sales) {
    if (!s.contractorId || !s.currency || s.totalNet === null || !Number.isFinite(s.totalNet)) {
      skipped++;
      continue;
    }
    const r = row(s.contractorId, s.currency);
    r.revenue += moneyCents(s.totalNet);
    r.count++;
    if (!linked.has(s.id)) r.missing = true;
    if (!s.isCorrection && (s.status === "paid" || s.paymentStatus === "paid")) {
      const last = s.payments[0]?.paidAt;
      if (!last || !isIsoCalendarDate(s.dueDate)) {
        undated++;
        continue;
      }
      r.days += Math.max(0, (Date.parse(warsawDate(last)) - Date.parse(s.dueDate)) / 86400000);
      r.paid++;
    }
  }
  for (const p of projects) {
    const ids = new Set(p.clients);
    if (ids.size !== 1 || p.missing) {
      unallocated++;
      for (const r of rows.values()) if (ids.has(r.id)) r.missing = true;
      continue;
    }
    for (const t of p.totals) {
      const r = row(p.clients[0], t.currency);
      r.cost += moneyCents(t.totalCost);
      r.minutes += t.minutes;
      r.time += moneyCents(t.time);
    }
  }
  const total = new Map<string, number>();
  for (const r of rows.values()) total.set(r.currency, (total.get(r.currency) || 0) + Math.max(0, r.revenue));
  return {
    skipped,
    undated,
    unallocated,
    rows: [...rows.values()]
      .map((r) => {
        const profit = r.revenue - r.cost;
        const share = total.get(r.currency) ? (100 * Math.max(0, r.revenue)) / total.get(r.currency)! : 0;
        if (![r.revenue, r.cost, r.time, profit, total.get(r.currency)].every(Number.isSafeInteger))
          throw Error("Przekroczono zakres raportu.");
        return {
          ...r,
          profit,
          share,
          margin: r.revenue > 0 ? (100 * profit) / r.revenue : null,
          delay: r.paid ? r.days / r.paid : null,
          missing: r.missing || !r.count || !r.cost,
        };
      })
      .sort(
        (a, b) =>
          a.currency.localeCompare(b.currency) || b.profit - a.profit || a.name.localeCompare(b.name, "pl"),
      ),
  };
}
