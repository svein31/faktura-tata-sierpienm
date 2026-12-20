import { CostIndex, costOrder } from "../document-control";
import { history, gaps } from "./decision";
import { safeguards, outlook } from "./outlook";
import { comparison } from "./advice";
import { addCalendarDays } from "../scheduling";
import { isIsoCalendarDate } from "../nbp";

export type Bill = {
  id: string;
  number: string;
  kind: "sale" | "purchase" | "expense";
  settledAt?: string;
  clientId?: string;
  nip?: string | null;
  party: string;
  date: string;
  due?: string | null;
  currency: string;
  gross: number;
  paid: number;
  reference?: string | null;
  review?: boolean;
  rejected?: boolean;
  ksefSource?: boolean;
  category?: string;
  late?: boolean;
};
export type Movement = {
  id: string;
  amount: number;
  currency: string;
  date: string;
  party: string;
  iban?: string | null;
  pending: boolean;
};
export type Tip = {
  kind: "Termin" | "Brak dokumentu" | "Kontrola" | "Koszty" | "Księgowość";
  title: string;
  reason: string;
  href: string;
  action: string;
  party?: string;
  signal?: "rising" | "duplicate" | "account";
  sourceId?: string;
  reminderId?: string;
  amount?: number;
  currency?: string;
};
const key = (x: string) => x.trim().toLocaleLowerCase("pl").replace(/\s+/gu, " ");
const cents = (n: number) => Math.round(n * 100);
function group<T>(rows: T[], identify: (r: T) => string) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const id = identify(row);
    if (!id) continue;
    const list = map.get(id) || [];
    list.push(row);
    map.set(id, list);
  }
  return map;
}
const age = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
export function inspect(bills: Bill[], bank: Movement[], today: string, pattern?: string | null) {
  const tips: Tip[] = safeguards(bills.filter(b => !b.rejected), bank);
  const documents: Bill[] = [];
  const seenCosts = new CostIndex<Bill>();
  const rank = (b: Bill) => costOrder(b.ksefSource ?? Boolean(b.reference), !b.review && !b.rejected);
  const duplicates = new Set<Bill>();
  for (const item of bills.filter(b => b.kind !== "sale").sort((a,b) => rank(a)-rank(b) || a.id.localeCompare(b.id))) {
    if (seenCosts.add(item)) duplicates.add(item);
  }
  const known = new Map<string, Bill>();
  const signature = new Map<string, Bill>();
  let unknown = 0;
  for (const b of bills) {
    const href = b.kind === "expense" ? "/expenses?expenseId=" + b.id : "/invoices/" + b.id;
    const id = b.reference?.trim() ? b.reference.trim() : "";
    const shape = JSON.stringify([
      b.kind === "sale",
      key(b.party),
      key(b.number),
      b.date,
      b.currency,
      cents(b.gross),
    ]);
    const before =
      b.kind !== "sale"
        ? duplicates.has(b)
        : (id ? known.get(id) : undefined) || (b.party && b.number ? signature.get(shape) : undefined);
    if (before) {
      tips.push({
        kind: "Kontrola",
        signal: "duplicate",
        sourceId: b.id,
        title: "Możliwy duplikat · " + b.number,
        reason:
          "Identyfikator KSeF lub dane dokumentu powtarzają się. Sprawdź źródło i zatwierdzenie kosztu. Kopię pominięto.",
        href,
        action: "Porównaj",
      });
      continue;
    }
    if (b.rejected) continue;
    if (id && b.kind === "sale") known.set(id, b);
    signature.set(shape, b);
    if (b.late)
      tips.push({
        kind: "Księgowość",
        sourceId: b.id,
        title: b.number + " · po zamknięciu miesiąca",
        reason:
          "Dokument dodano po zamknięciu okresu " +
          b.date.slice(0, 7) +
          ". Uzgodnij dalsze kroki z księgowością.",
        href: "/accountant?month=" + b.date.slice(0, 7),
        action: "Sprawdź okres",
      });
    if (b.review) {
      tips.push({
        kind: "Kontrola",
        title: "Sprawdź koszt · " + b.number,
        reason: "Dokument oczekuje na weryfikację. Pominięty w prognozie.",
        href,
        action: "Sprawdź",
      });
      continue;
    }
    if (
      !/^[A-Z]{3}$/.test(b.currency) ||
      !isIsoCalendarDate(b.date) ||
      !Number.isSafeInteger(cents(b.gross)) ||
      !Number.isSafeInteger(cents(b.paid)) ||
      b.gross <= 0 ||
      b.paid < 0 ||
      cents(b.paid) > cents(b.gross)
    ) {
      tips.push({
        kind: "Kontrola",
        title: "Sprawdź dane · " + b.number,
        reason: "Zweryfikuj datę, kwotę lub nadpłatę. Dokument poza prognozą.",
        href,
        action: "Otwórz",
      });
      continue;
    }
    documents.push(b);
    if (cents(b.paid) >= cents(b.gross)) continue;
    if (!b.due || !isIsoCalendarDate(b.due)) {
      unknown++;
      continue;
    }
    if (b.due < today)
      tips.push({
        kind: "Termin",
        party: b.party,
        title:
          b.number +
          " · " +
          age(today, b.due) +
          (age(today, b.due) === 1 ? " dzień po terminie" : " dni po terminie"),
        reason:
          b.kind === "sale"
            ? b.paid
              ? "Wpłata częściowa. Sprawdź saldo przed przypomnieniem."
              : "Sprawdź ostatnie wpłaty przed przypomnieniem."
            : "Sprawdź płatność za zakup.",
        reminderId: b.kind === "sale" ? b.id : undefined,
        amount: (cents(b.gross) - cents(b.paid)) / 100,
        currency: b.currency,
        href,
        action: b.kind === "sale" ? "Otwórz fakturę" : "Sprawdź zakup",
      });
  }
  const costs = documents.filter((b) => b.kind !== "sale");
  const byVendor = group(costs, (b) =>
    b.party ? JSON.stringify([key(b.party), b.currency, b.category || ""]) : "",
  );
  const recurring: Bill[] = [];
  const subscriptions: { party: string; date: string; annual: number; currency: string; href: string }[] = [];
  for (const rows of byVendor.values()) {
    rows.sort((a, b) => a.date.localeCompare(b.date));
    if (rows.length < 3) continue;
    const last = rows.at(-1)!,
      prev = rows.at(-2)!,
      old = rows.at(-3)!;
    const monthly = [age(last.date, prev.date), age(prev.date, old.date)].every(
      (days) => days >= 25 && days <= 35,
    );
    const base = cents(prev.gross),
      delta = cents(last.gross) - base;
    const up = base > 0 && delta >= base * 0.1 && base === cents(old.gross);
    if (monthly && age(today, last.date) >= 0 && age(today, last.date) <= 38)
      subscriptions.push({
        party: last.party,
        date: last.date,
        annual: cents(last.gross) * 12,
        currency: last.currency,
        href: last.kind === "expense" ? "/expenses?expenseId=" + last.id : "/invoices/" + last.id,
      });
    if (monthly && age(today, last.date) <= 38 && last.category && last.category !== "inne") recurring.push(last);
    const previous = rows
      .slice(-7, -1)
      .map((r) => cents(r.gross))
      .sort((a, b) => a - b);
    const midpoint = Math.floor(previous.length / 2);
    const median = previous.length % 2 ? previous[midpoint] : (previous[midpoint - 1] + previous[midpoint]) / 2;
    if (previous.length >= 4 && cents(last.gross) >= 2 * median && !up) {
      tips.push({
        kind: "Koszty",
        title: last.party + " · nietypowa kwota",
        reason:
          "Wydatek jest co najmniej dwa razy wyższy od mediany ostatnich zakupów w tej kategorii u tego dostawcy. Porównaj liczbę pozycji i cenę.",
        amount: last.gross,
        currency: last.currency,
        href: last.kind === "expense" ? "/expenses?expenseId=" + last.id : "/invoices/" + last.id,
        action: "Otwórz dokument",
      });
    }
    if (monthly || up)
      tips.push({
        kind: "Koszty",
        signal: up ? "rising" : undefined,
        title: last.party + (up ? " · wyższy wydatek" : " · regularny wydatek"),
        reason: up
          ? `Kwota wzrosła z ${prev.gross.toFixed(2)} do ${last.gross.toFixed(2)} ${last.currency}. ` +
            (monthly
              ? `Przy tej samej częstotliwości różnica wyniesie ${((delta * 12) / 100).toFixed(2)} ${last.currency} rocznie.`
              : "Porównaj zakres zakupów.")
          : "Trzy zakupy w odstępach około miesiąca. Sprawdź, czy nadal korzystasz z usługi.",
        href: last.kind === "expense" ? "/expenses?expenseId=" + last.id : "/invoices/" + last.id,
        action: "Porównaj koszty",
      });
    if (monthly && age(today, last.date) > 38 && age(today, last.date) < 75)
      tips.push({
        kind: "Brak dokumentu",
        sourceId: last.id,
        title: last.party + " · przerwa w zakupach",
        reason: "Brakuje kolejnego dokumentu w miesięcznym cyklu. Sprawdź, czy umowa nadal trwa.",
        href: "/documents",
        action: "Dodaj dokument",
      });
  }
  for (const rows of group(recurring, (b) => JSON.stringify([b.category, b.currency])).values()) {
    if (rows.length < 2) continue;
    tips.push({
      kind: "Koszty",
      title: "Regularne opłaty w jednej kategorii · " + rows[0].category,
      reason:
        rows
          .slice(0, 4)
          .map((r) => r.party)
          .join(", ") +
        ". Sprawdź, czy zakres usług się nie pokrywa. Widoczna kwota to suma ostatnich opłat w tej grupie.",
      amount: rows.reduce((n, r) => n + cents(r.gross), 0) / 100,
      currency: rows[0].currency,
      href: "/expenses",
      action: "Porównaj dostawców",
    });
  }
  const outgoing = bank.filter((t) => t.amount < 0 && /^[A-Z]{3}$/.test(t.currency));
  const amounts = group(
    bills.filter((b) => b.kind !== "sale" && !b.rejected && !duplicates.has(b)),
    (b) => b.currency + cents(b.gross),
  );
  for (const t of outgoing) {
    if (!t.pending) continue;
    const possible = amounts.get(t.currency + cents(-t.amount))?.some((b) => Math.abs(age(b.date, t.date)) <= 45);
    tips.push({
      kind: possible ? "Kontrola" : "Brak dokumentu",
      sourceId: t.id,
      title: t.party || "Wydatek z " + t.date,
      reason:
        t.date +
        (possible
          ? " · Jest dokument na taką kwotę. Sprawdź przypisanie przelewu."
          : " · Brak rozliczenia i dokumentu na tę kwotę w ciągu 45 dni od płatności. To może być też przelew prywatny lub zbiorczy."),
      amount: -t.amount,
      currency: t.currency,
      href: possible ? "/finances" : "/documents",
      action: possible ? "Rozlicz" : "Dodaj dokument",
    });
  }
  for (const rows of group(outgoing, (t) =>
    t.party ? JSON.stringify([key(t.party), t.currency, cents(t.amount)]) : "",
  ).values()) {
    rows.sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < rows.length; i++) {
      const t = rows[i];
      if (age(t.date, rows[i - 1].date) <= 3)
        tips.unshift({
          kind: "Kontrola",
          signal: "duplicate",
          sourceId: t.id,
          title: "Podobne przelewy · " + t.party,
          reason:
            "Ta sama kwota i odbiorca " +
            rows[i - 1].date +
            " oraz " +
            t.date +
            ". Sprawdź, czy płatność się nie powtórzyła.",
          href: "/finances",
          action: "Porównaj",
          amount: -t.amount,
          currency: t.currency,
        });
    }
  }
  const forecast = Array.from(new Set(documents.map((b) => b.currency)))
    .sort()
    .map((currency) => ({
      currency,
      periods: [30, 60, 90].map((days) => {
        let incoming = 0,
          outgoing = 0;
        const end = addCalendarDays(today, days);
        for (const b of documents) {
          if (b.currency !== currency || !b.due || !isIsoCalendarDate(b.due) || b.due < today || b.due > end)
            continue;
          const value = cents(b.gross) - cents(b.paid);
          if (b.kind === "sale") incoming += value;
          else outgoing += value;
        }
        return { days, incoming: incoming / 100, outgoing: outgoing / 100, net: (incoming - outgoing) / 100 };
      }),
    }));
  const overdueCosts = documents.filter(
    (b) => b.kind !== "sale" && b.due && isIsoCalendarDate(b.due) && b.due < today && b.gross > b.paid,
  );
  const overdue = forecast.map(({ currency }) => ({
    currency,
    amount:
      overdueCosts
        .filter((b) => b.currency === currency)
        .reduce((sum, b) => sum + cents(b.gross) - cents(b.paid), 0) / 100,
  }));
  const days = new Map<string, { date: string; incoming: number; outgoing: number }>();
  const until = addCalendarDays(today, 90);
  for (const d of documents) {
    if (d.currency !== "PLN" || !d.due || !isIsoCalendarDate(d.due) || d.due < today || d.due > until) continue;
    const row = days.get(d.due) ?? { date: d.due, incoming: 0, outgoing: 0 };
    row[d.kind === "sale" ? "incoming" : "outgoing"] += cents(d.gross) - cents(d.paid);
    days.set(d.due, row);
  }
  const calendar = Array.from(days.values());
  const months = [today, addCalendarDays(today.slice(0, 7) + "-01", -1)].map((date) => {
    const month = date.slice(0, 7);
    const totals = new Map<
      string,
      { currency: string; sales: number; cost: number; late: number; unpaid: number }
    >();
    for (const d of documents) {
      if (!d.date.startsWith(month + "-") || d.date > today) continue;
      const row = totals.get(d.currency) ?? { currency: d.currency, sales: 0, cost: 0, late: 0, unpaid: 0 };
      row[d.kind === "sale" ? "sales" : "cost"] += cents(d.gross);
      if (d.due && isIsoCalendarDate(d.due) && d.due < today)
        row[d.kind === "sale" ? "late" : "unpaid"] += cents(d.gross) - cents(d.paid);
      totals.set(d.currency, row);
    }
    return { month, rows: [...totals.values()] };
  });
  const compared = comparison(documents, today),
    comparisonEnd = compared.periods[0].to;
  return {
    outlook: outlook(documents, today),
    history: history(documents, today),
    numbering: gaps(documents, pattern),
    comparison: compared,
    sources: documents
      .filter((d) => d.currency === "PLN" && d.date >= today.slice(0, 7) + "-01" && d.date <= comparisonEnd)
      .map((d) => ({ kind: d.kind, id: d.id, number: d.number, gross: d.gross, party: d.party, date: d.date })),
    months,
    subscriptions: subscriptions.slice(0, 100),
    calendar,
    tips,
    forecast,
    overdue,
    unknown,
    documents: documents.length,
    matched: bank.filter((t) => !t.pending).length,
  };
}
export type Analysis = ReturnType<typeof inspect>;
