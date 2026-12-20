import { cents, flatRates, type Work, type Kind } from "./income";
import { isIsoCalendarDate } from "../nbp";
import type { statement, Scenario } from "./statement";

export function register(work: Work, kind: Kind, period: string, revision: number) {
  const amounts = new Map<string, { value: number; sale: boolean; date: string }>();
  const rates: Record<string, number> = {};
  let sales = 0,
    costs = 0,
    pending = 0,
    invalid = 0,
    manual = 0;
  for (const r of work.rows) {
    if (!isIsoCalendarDate(r.date) || !r.date.startsWith(period.slice(0, 4))) {
      invalid++;
      continue;
    }
    if (r.date.slice(0, 7) > period) continue;
    if (!r.accepted) {
      pending++;
      continue;
    }
    if (r.column === "omit") continue;
    const sale = ["7", "8"].includes(r.column);
    if (
      (kind === "EWP" && (!sale || !flatRates.includes(r.rate))) ||
      (!sale && !["10", "11", "12", "13"].includes(r.column))
    ) {
      invalid++;
      continue;
    }
    try {
      const value = cents(r.value, true);
      if (!r.id) manual++;
      else amounts.set(r.id, { sale, value, date: r.date });
      if (sale) sales += value;
      else costs += value;
      if (kind === "EWP") rates[r.rate] = (rates[r.rate] || 0) + value;
    } catch {
      invalid++;
    }
  }
  if (!Number.isSafeInteger(sales) || !Number.isSafeInteger(costs)) invalid++;
  return { revision, sales, costs, rates, pending, invalid, manual, amounts: [...amounts] };
}
export type Register = ReturnType<typeof register>;
export function differences(saved: Register, view: ReturnType<typeof statement>, scenario: Scenario) {
  const flat = scenario.mode === "ryczalt",
    issues: string[] = [];
  const amounts = new Map(saved.amounts);
  const changes: string[] = [];
  for (const d of view.documents) {
    if (d.used === null || (flat && !d.sale)) continue;
    const row = amounts.get(d.id);
    amounts.delete(d.id);
    if (!row || row.sale !== d.sale || row.value !== Math.round(d.used * 100) || row.date !== d.date)
      changes.push(d.number);
  }
  const sales = saved.sales - Math.round(view.revenueYtd * 100);
  const costs = flat ? 0 : saved.costs - Math.round((view.costsYtd - view.fundPaid) * 100);
  if (saved.pending || saved.invalid)
    issues.push("Do sprawdzenia w ewidencji · " + (saved.pending + saved.invalid));
  if (saved.manual || amounts.size)
    issues.push("Wpisy ręczne lub bez odpowiednika w prognozie · " + (saved.manual + amounts.size));
  if (changes.length)
    issues.push(
      "Różne lub brakujące pozycje · " + changes.slice(0, 5).join(", ") + (changes.length > 5 ? " …" : ""),
    );
  if (flat && Object.keys(saved.rates).some((r) => Number(r) !== scenario.rate))
    issues.push("Stawki EWP różnią się od jednej stawki prognozy.");
  if (sales || costs) issues.push("Sumy w ewidencji i prognozie różnią się.");
  return { issues, sales, costs };
}

// Management schedules only. Spread integer cents with a deterministic residual.
export function spread(value: number, first: string, count: number) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    !/^\d{4}-(0[1-9]|1[012])$/.test(first) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 600
  )
    return [];
  const [y, m] = first.split("-").map(Number);
  if (y < 1900 || y > 9900) return [];
  return Array.from({ length: count }, (_, i) => ({
    month: new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7),
    value: Math.floor(value / count) + (i < value % count ? 1 : 0),
  }));
}
