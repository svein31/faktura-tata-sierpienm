import { employmentPlan, type Employment } from "./employment";
import { unusualAmounts } from "./review";
import type { TaxationForm, ZusScheme } from "../types";
import { calculateTaxes } from "./calculator";
import { emptyPayments, type Paid } from "./payments";
import { isForecastPeriod } from "./constants";
import type { Entry } from "./ledger";
import type { RateSheet } from "./zus-public";
import { round2, roundToZloty, sumMoney } from "./money";

export type Scenario = {
  resumedSickness?: boolean;
  combinedFund?: boolean;
  editingJob?: boolean;
  mode: TaxationForm | "cit";
  scheme: ZusScheme;
  rate: number;
  cit: number;
  paid: Paid[];
  advances: number;
  loss: number;
  previous: number | null;
  sickness: boolean;
  fund: boolean;
  accident: number;
  holiday: boolean;
  defer: boolean;
  customBase: number;
  overrides: Record<string, number>;
  exempt: boolean;
};
export function defaults(): Scenario {
  return {
    mode: "skala",
    scheme: "full",
    rate: 8.5,
    cit: 19,
    paid: emptyPayments(),
    advances: 0,
    loss: 0,
    previous: null,
    sickness: true,
    fund: true,
    accident: 1.67,
    holiday: false,
    defer: false,
    customBase: 0,
    overrides: {},
    exempt: false,
  };
}
export const rates = [2, 3, 5.5, 8.5, 10, 12, 12.5, 14, 15, 17];
export type Book = {
  employment?: Employment;
  registers?: Partial<Record<"PKPIR" | "EWP", import("./cross-check").Register>>;
  nip?: string;
  period: string;
  company: string;
  entries: Entry[];
  scans: number;
  sheet: RateSheet;
};

export function statement(book: Book, s: Scenario) {
  const { period, sheet, entries } = book;
  const year = Number(period.slice(0, 4)),
    month = Number(period.slice(5));
  if (!isForecastPeriod(period) || sheet.params.year !== year)
    throw new RangeError("Sprawdź okres prognozy i rok stawek.");
  const flat = s.mode === "ryczalt",
    cit = s.mode === "cit";
  const issues: string[] = [];
  if (!cit && sheet.status === "changed")
    issues.push("Nie udało się potwierdzić zgodności nowych danych ZUS. Sprawdź stawki.");
  if (
    !cit &&
    s.scheme === "maly_zus_plus" &&
    (s.customBase < sheet.params.malyZusPlusMin || s.customBase > sheet.params.malyZusPlusMax)
  )
    issues.push("Uzupełnij prawidłową podstawę Małego ZUS Plus.");
  if (!cit && (s.accident <= 0 || s.accident > 100)) issues.push("Popraw stawkę wypadkową.");
  if (!cit && !flat && month === 1 && s.scheme !== "none" && s.previous === null)
    issues.push(
      "Uzupełnij dochód za grudzień do składki zdrowotnej. Przy rozpoczęciu działalności w styczniu wpisz 0.",
    );
  const months = s.paid.slice(0, month).map((p, i) => ({
    period: period.slice(0, 5) + String(i + 1).padStart(2, "0"),
    sales: 0,
    costs: cit || flat ? 0 : p.fund,
    social: cit ? 0 : p.social,
    health: cit ? 0 : p.health,
    fund: cit ? 0 : p.fund,
  }));
  let vatBalance = 0,
    pending = 0,
    conflicts = 0,
    missing = 0,
    review = 0,
    duplicates = 0;
  const documents = entries.map((row) => {
    if (row.status === "pending") pending++;
    if (row.status === "conflict") conflicts++;
    if (row.status === "duplicate") duplicates++;
    if (row.status !== "accepted") return { ...row, used: null };
    if (row.pln === null) {
      missing++;
      return { ...row, used: null };
    }
    if (row.vatMonth === period && !s.exempt) vatBalance += (row.sale ? 1 : -1) * row.vat;
    const override = s.overrides[row.id];
    const index = Number(row.date.slice(5, 7)) - 1;
    const bucket = months[index];
    if (!bucket || !row.date.startsWith(bucket.period)) return { ...row, used: null };
    if (row.review && override == null && (row.sale || !flat)) {
      review++;
      return { ...row, used: null };
    }
    const used = round2(override ?? row.pln + (s.exempt && !row.sale && row.currency === "PLN" ? row.vat : 0));
    if (row.sale) bucket.sales += used;
    else bucket.costs += used;
    return { ...row, used };
  });
  if (pending) issues.push("Koszty czekające na zatwierdzenie: " + pending + ".");
  if (conflicts) issues.push("Dokumenty z rozbieżnościami: " + conflicts + ".");
  if (missing) issues.push("Brak wartości w PLN dla " + missing + " dokumentów.");
  if (review) issues.push("Wpisz kwoty podatkowe dla dokumentów wymagających decyzji: " + review + ".");
  let previous = 0,
    accumulated = 0,
    recognized = 0,
    monthlyFlat = 0;
  let revenueYtd = 0,
    costsYtd = 0,
    social = 0,
    health = 0,
    applied = 0;
  for (const [i, m] of months.entries()) {
    m.sales = round2(m.sales);
    m.costs = round2(m.costs);
    revenueYtd = round2(revenueYtd + m.sales);
    costsYtd = round2(costsYtd + m.costs);
    social = round2(social + m.social);
    health = round2(health + m.health);
    if (i < month - 1) {
      accumulated = round2(accumulated + m.sales - m.costs - m.social);
      previous = Math.max(0, round2(accumulated - recognized));
      recognized = round2(recognized + previous);
    }
    // Undeducted payments may be used in a later month, never in an earlier one.
    const available = round2(social + round2(health / 2) + s.loss - applied);
    const deduction = Math.min(Math.max(0, m.sales), available);
    monthlyFlat = round2(Math.max(0, m.sales - deduction));
    applied = round2(applied + deduction);
  }
  const last = months[month - 1];
  const previousMonthIncome = s.previous ?? previous;
  vatBalance = round2(vatBalance);
  const revenueNet = last.sales,
    costsNet = last.costs;
  const job = cit ? undefined : book.employment;
  const plan = employmentPlan(job, months, flat);
  const insured = s.scheme !== "none" && s.scheme !== "ulga_na_start";
  const manualFund =
    !!job?.employed &&
    insured &&
    s.fund &&
    job.covered < job.days &&
    ((s.scheme === "maly_zus_plus" && s.customBase < sheet.params.minWage) ||
      (s.scheme === "preferential" && (job.multiple || (job.employed < job.days && job.covered === 0))));
  const regain = !!job?.resumed && insured;
  const blockers = [...plan.issues];
  if (plan.exempt.length && (missing || review || conflicts || pending || book.scans))
    blockers.push("Przed zastosowaniem zwolnienia ze zdrowotnej uzgodnij dokumenty i skany.");
  if (s.editingJob) blockers.push("Zapisz lub anuluj zmiany etatu, aby zobaczyć aktualne kwoty.");
  if (job && job.period !== period) blockers.push("Odśwież historię zatrudnienia dla tego miesiąca.");
  if (job?.employed && s.scheme === "none")
    blockers.push("Wskaż właściwy wariant JDG sprzed zbiegu tytułów. Etat nie oznacza braku ubezpieczeń.");
  if (job?.employed && s.holiday)
    blockers.push("Wakacje składkowe łącznie z etatem wymagają weryfikacji w ePłatniku.");
  if (manualFund && s.combinedFund === undefined) blockers.push("Potwierdź próg FP i FS dla kilku podstaw.");
  if (regain && job?.split && s.resumedSickness !== undefined && s.resumedSickness !== s.sickness)
    blockers.push("Chorobowe zmieniło się w obrębie miesiąca. Zweryfikuj odrębne okresy w ePłatniku.");
  if (regain && s.resumedSickness === undefined)
    blockers.push("Po przerwie potwierdź ponowne zgłoszenie do chorobowego albo jego brak.");
  const base = {
    manualFund,
    regain,
    exemptMonths: plan.exempt,
    healthRevenue: plan.adjustment?.flatRevenue,
    revenueNet,
    costsNet,
    revenueYtd,
    costsYtd,
    vatBalance,
    previousMonthIncome,
    documents,
    months,
    issues,
    duplicates,
    socialPaid: social,
    healthPaid: health,
    fundPaid: sumMoney(months.map((m) => m.fund)),
  };
  if (s.mode === "cit") {
    const income = roundToZloty(Math.max(0, revenueYtd - costsYtd - s.loss));
    const tax = roundToZloty((income * s.cit) / 100),
      incomeTax = Math.max(0, tax - s.advances);
    issues.push(...unusualAmounts(revenueYtd, incomeTax, 0, 0, vatBalance, s.advances));
    return {
      ...base,
      incomeTax,
      social: 0,
      health: 0,
      total: round2(incomeTax + Math.max(0, vatBalance)),
      result: null,
      steps: [
        { label: "Dochód CIT narastająco", value: income, formula: "Po odliczeniu straty" },
        { label: "CIT narastająco", value: tax, formula: s.cit + "%" },
      ],
      warnings: ["Klasyczny CIT. Zweryfikuj prawo do stawki 9% i wyodrębnij zyski kapitałowe."],
    };
  }
  if (blockers.length) {
    issues.unshift(...blockers);
    return {
      ...base,
      result: null,
      incomeTax: null,
      social: null,
      health: null,
      total: null,
      steps: [],
      warnings: [],
    };
  }
  if (flat && s.scheme !== "none" && sheet.params.enterpriseAverageWageQ4 == null) {
    issues.unshift(
      "Brakuje zweryfikowanej podstawy GUS za IV kwartał " +
        (year - 1) +
        " r. dla zdrowotnej na ryczałcie. Do jej uzupełnienia pokazujemy tylko dane z dokumentów.",
    );
    return {
      ...base,
      result: null,
      incomeTax: null,
      social: null,
      health: null,
      total: null,
      steps: [],
      warnings: [],
    };
  }
  const result = calculateTaxes({
    year,
    month,
    taxationForm: s.mode,
    params: sheet.params,
    ryczaltRate: s.rate,
    ryczaltMonthlyBase: monthlyFlat,
    revenueNet,
    costsNet,
    revenueYtd,
    costsYtd,
    previousMonthIncome,
    zusScheme: s.scheme,
    zusCustomSocialBase: s.customBase,
    employment: plan.adjustment && {
      ...plan.adjustment,
      combinedFund: manualFund ? !!s.combinedFund : s.scheme === "preferential" && plan.adjustment.combinedFund,
    },
    zusSickness: regain ? !!s.resumedSickness : s.sickness,
    zusLabourFund: s.fund,
    zusAccidentRate: s.accident,
    zusHolidayMonth: s.holiday ? month : null,
    socialInCosts: false,
    applyTaxReducingAmount: true,
    lossCarryForward: s.loss,
    paidAdvancesYtd: s.advances,
    healthPaidYtd: health,
    socialPaidYtd: social,
    vatDue: Math.max(0, vatBalance),
    deferSmallAdvance: s.defer,
  });
  issues.push(
    ...unusualAmounts(
      revenueYtd,
      result.pitAdvanceRounded,
      result.zusSocialTotal,
      result.zusHealth,
      vatBalance,
      s.advances,
    ),
  );
  return {
    ...base,
    result,
    incomeTax: result.pitAdvanceRounded,
    social: result.zusSocialTotal,
    health: result.zusHealth,
    total: result.totalDue,
    warnings: [
      ...(flat ? ["Jedna stawka ryczałtu. Koszty są informacyjne i nie obniżają podatku."] : []),
      ...(job?.yearHasJob
        ? ["PIT obejmuje wyłącznie działalność. Nie doliczamy wynagrodzeń, składek ani zaliczek z etatu."]
        : []),
      ...(plan.exempt.length
        ? [
            "W progu zdrowotnej pominięto przychody i wpłaty społeczne z miesięcy zwolnienia (" +
              plan.exempt.join(", ") +
              ").",
          ]
        : []),
      ...result.notes,
    ],
    steps: result.steps,
  };
}

export function pitDraft(book: Book, s: Scenario) {
  const view = statement(book, s);
  const r = view.result;
  if (!r || view.issues.length) throw new Error("Sprawdź dane przed pobraniem szkicu.");
  const flat = s.mode === "ryczalt";
  const form = flat ? "PIT-28" : s.mode === "liniowy" ? "PIT-36L" : "PIT-36";
  const year = book.period.slice(0, 4);
  const rows: (string | number)[][] = [
    [form, book.period.endsWith("-12") ? "Szkic roczny JDG" : "Szkic częściowy JDG", book.company],
    ["Od", year + "-01", "Do", book.period],
    ["Kwoty w PLN", "Do sprawdzenia. Nie wysłano do urzędu."],
    ["Forma", flat ? "Ryczałt " + s.rate + "%" : s.mode === "skala" ? "Skala" : "Liniowy 19%"],
    ["Przychód z działalności", r.revenueYtd],
    [flat ? "Koszty informacyjnie (bez odliczenia)" : "Koszty uzyskania przychodu", r.costsYtd],
    ...(!flat
      ? [
          ["Dochód z działalności", Math.max(0, r.incomeYtd)],
          ["Strata bieżąca", Math.max(0, -r.incomeYtd)],
        ]
      : []),
    ["Strata z lat ubiegłych wykorzystana", Math.min(s.loss, Math.max(0, flat ? r.revenueYtd : r.incomeYtd))],
    ["Odliczone składki społeczne", r.zusSocialDeductedYtd],
    ["Odliczone składki zdrowotne", r.zusHealthDeductedYtd],
    ["Podstawa", r.pitBase],
    ["Podatek narastająco", r.pitTaxYtd],
    ["Wpłacony podatek za ten rok", s.advances],
    ["Pozostało", Math.max(0, r.pitTaxYtd - s.advances)],
    ["Możliwa nadpłata", Math.max(0, s.advances - r.pitTaxYtd)],
    ["Wyłącznie ta działalność. Sprawdź inne dochody, ulgi, remanent i korekty. To nie jest formularz urzędowy."],
    [],
    ["Okres", "Przychód", "Koszty", "FUS zapłacone", "FUZ zapłacone", "FP/FS zapłacone"],
    ...view.months.map((m) => [m.period, m.sales, m.costs, m.social, m.health, m.fund]),
    [],
    ["Data", "Źródło", "Rodzaj", "Numer", "Waluta", "Netto", "Kurs", "Kwota w PLN", "Uwagi"],
    ...view.documents.map((d) => [
      d.date,
      d.source,
      d.sale ? "Sprzedaż" : "Zakup",
      d.number,
      d.currency,
      d.amount,
      d.fx ?? "",
      d.used ?? "",
      d.note ?? (d.status === "rejected" ? "Odrzucony" : s.overrides[d.id] != null ? "Kwota ręczna" : ""),
    ]),
  ];
  return { form, rows };
}
