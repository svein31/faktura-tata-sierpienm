import { isIsoCalendarDate } from "../nbp";
import { getYearParams, EARLIEST_PARAMS_YEAR, isForecastPeriod } from "./constants";
import { round2 } from "./money";

// Dates are inclusive civil dates. A row is a period of stable terms, not a payslip.
// Actual payroll in art. 82(9b) must never be inferred from the full-month equivalent.
export type Job = { from: string; to: string; gross: number; basis: number };
export type Payroll = { month: string; actual: number; revenue: number; partial: "" | "exempt" | "due" };
export type History = { jobs: Job[]; payroll: Payroll[] };
const end = (j: Job) => j.to || "9999-12-31";
const inMonth = (j: Job, m: string) => j.from.slice(0, 7) <= m && end(j).slice(0, 7) >= m;
const fields = (x: unknown, keys: string[]) =>
  !!x &&
  typeof x === "object" &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k));
const amount = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1e9 && round2(n) === n;
const date = (d: string) => typeof d === "string" && d >= "1900-01-01" && isIsoCalendarDate(d);
export function validateHistory(v: unknown): string {
  const h = v as History;
  if (
    !fields(h, ["jobs", "payroll"]) ||
    !Array.isArray(h.jobs) ||
    !Array.isArray(h.payroll) ||
    h.jobs.length > 100 ||
    h.payroll.length > 120
  )
    return "Sprawdź dane historii zatrudnienia.";
  for (const row of h.jobs) {
    if (
      !fields(row, ["from", "to", "gross", "basis"]) ||
      !date(row.from) ||
      (row.to !== "" && (!date(row.to) || row.to < row.from))
    )
      return "Sprawdź początek i koniec każdego okresu zatrudnienia.";
    if (!amount(row.gross) || !amount(row.basis) || (row.gross === 0 && row.basis === 0))
      return "Podaj gwarantowane brutto i podstawę miesięczną w złotych z dokładnością do grosza.";
  }
  const sorted = [...h.jobs].sort((a, b) => a.from.localeCompare(b.from));
  if (sorted.some((r, i) => i > 0 && end(sorted[i - 1]) >= r.from))
    return "Okresy nie mogą się nakładać. Równoległe etaty skonsultuj z księgowością.";
  const seen = new Set<string>();
  for (const p of h.payroll) {
    if (
      !fields(p, ["month", "actual", "revenue", "partial"]) ||
      typeof p.month !== "string" ||
      !isForecastPeriod(p.month) ||
      seen.has(p.month) ||
      !amount(p.actual) ||
      !amount(p.revenue) ||
      !["", "due", "exempt"].includes(p.partial) ||
      !h.jobs.some((j) => inMonth(j, p.month))
    )
      return "Sprawdź dane ryczałtu. Wpisz jeden komplet kwot dla każdego potwierdzanego miesiąca etatu.";
    seen.add(p.month);
  }
  return "";
}
const daysIn = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
function calendar(jobs: Job[], m: string) {
  const min = getYearParams(+m.slice(0, 4)).minWage;
  const days = daysIn(m);
  const current = jobs.filter((j) => inMonth(j, m));
  let covered = 0,
    employed = 0;
  for (let d = 1; d <= days; d++) {
    const day = m + "-" + String(d).padStart(2, "0");
    const job = current.find((j) => j.from <= day && day <= end(j));
    if (job) {
      employed++;
      if (job.gross >= min || job.basis >= min) covered++;
    }
  }
  return { days, covered, employed, current, min };
}
export function employmentSnapshot(h: History, period: string, revision: number, owner: boolean) {
  const error = validateHistory(h);
  if (error || !isForecastPeriod(period)) throw Error(error || "Sprawdź okres.");
  const { days, covered, employed, current, min } = calendar(h.jobs, period);
  const year = +period.slice(0, 4);
  const checks = [] as {
    month: string;
    partial: boolean;
    lowBasis: boolean | null;
    revenue: number | null;
    verified: Payroll["partial"];
  }[];
  for (let i = 1; i <= +period.slice(5); i++) {
    const month = year + "-" + String(i).padStart(2, "0");
    const c = calendar(h.jobs, month);
    if (!c.employed) continue;
    const detail = h.payroll.find((p) => p.month === month);
    checks.push({
      month,
      partial: c.employed !== c.days,
      lowBasis: detail ? detail.actual <= min : null,
      revenue: detail?.revenue ?? null,
      verified: detail?.partial ?? "",
    });
  }
  // A compulsory insurance interruption ends voluntary sickness coverage.
  const before = h.jobs.some((j) => {
    for (let y = EARLIEST_PARAMS_YEAR; y <= year; y++) {
      const start = j.from > y + "-01-01" ? j.from : y + "-01-01";
      if (start < period + "-01" && start <= end(j) && Math.max(j.basis, j.gross) >= getYearParams(y).minWage)
        return true;
    }
    return false;
  });
  const firstCovered = current
    .filter((j) => Math.max(j.basis, j.gross) >= min)
    .map((j) => (j.from < period + "-01" ? 1 : Number(j.from.slice(-2))))
    .sort((a, b) => a - b)[0];
  const initialDays = before ? 0 : firstCovered === undefined ? days : firstCovered - 1;
  const resumed = days - covered > initialDays;
  const split = resumed && initialDays > 0;
  const fundBase = current.length === 1 && covered === 0 ? current[0].basis : 0;
  const yearHasJob = h.jobs.some((j) => j.from <= period + "-31" && end(j) >= year + "-01-01");
  return {
    period,
    revision,
    history: owner ? h : undefined,
    yearHasJob,
    days,
    covered,
    employed,
    checks,
    split,
    resumed,
    multiple: current.length > 1,
    combinedFund: round2(fundBase + getYearParams(year).socialBasePreferential) >= min,
  };
}
export type Employment = ReturnType<typeof employmentSnapshot>;
export type Adjustment = {
  days: number;
  socialDays: number;
  combinedFund: boolean;
  healthExempt: boolean;
  flatRevenue: number;
};
export function employmentPlan(
  e: Employment | undefined,
  months: { period: string; sales: number; social: number }[],
  flat: boolean,
) {
  const issues: string[] = [];
  let flatRevenue = 0;
  const exempt: string[] = [];
  for (const m of months) {
    const check = flat && e?.checks.find((p) => p.month === m.period);
    const limit = getYearParams(+m.period.slice(0, 4)).minWage / 2;
    if (check && m.sales <= limit) {
      if (m.sales < 0 || check.lowBasis === null || check.revenue !== m.sales) {
        issues.push(
          m.period + " · potwierdź rzeczywistą podstawę z etatu i przychód JDG do zdrowotnej w sekcji etatu.",
        );
      } else if (check.lowBasis) {
        if (check.partial && !check.verified)
          issues.push(m.period + " · ustal w ZUS zwolnienie za niepełny miesiąc etatu.");
        else if (!check.partial || check.verified === "exempt") {
          exempt.push(m.period);
          continue;
        }
      }
    }
    flatRevenue = round2(flatRevenue + m.sales - m.social);
  }
  return {
    issues,
    exempt,
    adjustment: e
      ? {
          days: e.days,
          socialDays: e.days - e.covered,
          combinedFund: e.combinedFund,
          healthExempt: exempt.includes(e.period),
          flatRevenue: Math.max(0, flatRevenue),
        }
      : undefined,
  };
}
export const annualJobWarning =
  "W tym roku był też etat. Podsumowanie obejmuje tylko JDG. Rozlicz PIT-36 razem z danymi z PIT-11 w serwisie MF.";
