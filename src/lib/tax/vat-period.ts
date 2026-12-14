import { nextPolishBusinessDay } from "@/lib/pl-tax-deadlines";

export type Cycle = "M" | "K";
export function vatPeriod(month: string, cycle: Cycle) {
  const [year, m] = month.split("-").map(Number);
  const quarter = Math.ceil(m / 3);
  const declaration = cycle === "M" || m % 3 === 0;
  const from = cycle === "K" && declaration ? year + "-" + String(m - 2).padStart(2, "0") : month;
  const end = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
  const due = nextPolishBusinessDay(year, m, 25);
  const deadline = [due.getFullYear(), due.getMonth() + 1, due.getDate()].map(x => String(x).padStart(2, "0")).join("-");
  return { month, year, m, quarter, from, end, cycle, declaration, deadline };
}
export type VatPeriod = ReturnType<typeof vatPeriod>;
export type VatFields = Record<number, number>;

// K values are integer grosze, P values are whole PLN. Round each field only once.
export function declarationFields(totals: VatFields, carry: number): VatFields {
  const p: VatFields = {};
  for (const [k, cents] of Object.entries(totals)) {
    p[Number(k)] = Math.sign(cents) * Math.floor((Math.abs(cents) + 50) / 100);
  }
  const sum = (...codes: number[]) => codes.reduce((a, k) => a + (p[k] || 0), 0);
  if ([10, 13, 15, 17, 19].some(k => k in p)) p[37] = sum(10, 13, 15, 17, 19);
  p[38] = sum(16, 18, 20);
  if (carry) p[39] = carry;
  if (carry || 41 in p || 43 in p) p[48] = sum(39, 41, 43);
  const balance = p[38] - (p[48] || 0);
  p[51] = Math.max(0, balance);
  if (balance < 0) p[53] = p[62] = -balance;
  return p;
}
