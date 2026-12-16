import type { Bill, Movement, Tip } from "./analysis";
import { isIsoCalendarDate } from "../nbp";
import { addCalendarDays } from "../scheduling";
const norm = (x: string) => x.toLowerCase().replace(/\s+/gu, " ").trim();
const cents = (n: number) => Math.round(n * 100);
export function safeguards(bills: Bill[], movements: Movement[]) {
  const alerts: Tip[] = [];
  const seen = new Map<string, Bill>();
  for (const b of bills) {
    if (!b.number || !b.party || b.kind === "sale") continue;
    const key = JSON.stringify([norm(b.party), norm(b.number).replace(/\s+/g, ""), b.date.slice(0, 4)]);
    const previous = seen.get(key);
    if (
      previous &&
      (previous.currency !== b.currency || cents(previous.gross) !== cents(b.gross) || previous.date !== b.date)
    ) {
      alerts.push({
        kind: "Kontrola",
        signal: "duplicate",
        title: "Rozbieżne wersje · " + b.number,
        reason:
          "Ten sam dostawca i numer, ale inna data, kwota lub waluta. Sprawdź obie wersje przed zapłatą. Kwoty mogą się powtarzać w prognozie.",
        href: b.kind === "expense" ? "/expenses?expenseId=" + b.id : "/invoices/" + b.id,
        action: "Porównaj dokument",
      });
    }
    seen.set(key, b);
  }
  const accounts = new Map<string, { day: string; iban: string }[]>();
  const alerted = new Set<string>();
  for (const t of [...movements].sort((a, b) => a.date.localeCompare(b.date))) {
    const iban = t.iban
      ?.toUpperCase()
      .replace(/\s/g, "")
      .replace(/^PL(?=\d{26}$)/, "");
    if (t.amount >= 0 || !t.party || !iban || !/^[A-Z0-9]{15,34}$/.test(iban)) continue;
    const who = norm(t.party);
    if (who.length < 4) continue;
    const key = JSON.stringify([who, t.currency]);
    const history = accounts.get(key) ?? [];
    const recent = history.filter((h) => h.day < t.date).slice(-3);
    if (
      recent.length === 3 &&
      recent.every((x) => x.iban === recent[0].iban) &&
      iban !== recent[0].iban &&
      !alerted.has(key)
    ) {
      alerts.push({
        kind: "Kontrola",
        signal: "account",
        title: "Inny rachunek · " + t.party,
        reason:
          "W przelewie z " +
          t.date +
          " rachunek odbiorcy różni się od trzech poprzednich. Potwierdź zmianę u dostawcy przed kolejną płatnością.",
        href: "/finances",
        action: "Sprawdź przelewy",
      });
      alerted.add(key);
    }
    if (!t.pending) {
      history.push({ day: t.date, iban });
      accounts.set(key, history);
    }
  }
  return alerts;
}
export function outlook(docs: Bill[], today: string) {
  const key = (b: Bill) => (b.clientId && b.kind === "sale" ? JSON.stringify([b.clientId, b.currency]) : "");
  const histories = new Map<string, { date: string; delay: number }[]>();
  for (const b of docs) {
    if (
      !key(b) ||
      !b.due ||
      !b.settledAt ||
      !isIsoCalendarDate(b.due) ||
      !isIsoCalendarDate(b.settledAt) ||
      b.settledAt > today ||
      b.settledAt < b.date ||
      cents(b.paid) !== cents(b.gross)
    )
      continue;
    const rows = histories.get(key(b)) ?? [];
    rows.push({
      date: b.settledAt,
      delay: Math.max(0, Math.round((Date.parse(b.settledAt) - Date.parse(b.due)) / 86400000)),
    });
    histories.set(key(b), rows);
  }
  const models = new Map<string, { delay: number; count: number }>();
  for (const [client, rows] of histories) {
    const values = rows
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 12)
      .map((x) => x.delay)
      .sort((a, b) => a - b);
    const n = values.length;
    if (n >= 3)
      models.set(client, {
        count: n,
        delay: Math.ceil((values[Math.floor(n / 2)] + values[Math.floor((n - 1) / 2)]) / 2),
      });
  }
  const days = new Map<string, { date: string; incoming: number; outgoing: number }>();
  const until = addCalendarDays(today, 90);
  const adjustments: {
    id: string;
    number: string;
    party: string;
    due: string;
    date: string;
    delay: number;
    count: number;
  }[] = [];
  let covered = 0,
    total = 0;
  for (const d of docs) {
    if (
      d.currency !== "PLN" ||
      !d.due ||
      !isIsoCalendarDate(d.due) ||
      d.due < today ||
      d.due > until ||
      cents(d.paid) >= cents(d.gross)
    )
      continue;
    const model = models.get(key(d));
    const date = addCalendarDays(d.due, model?.delay ?? 0);
    if (d.kind === "sale") total++;
    if (model) {
      covered++;
      if (model.delay)
        adjustments.push({ id: d.id, number: d.number, party: d.party, due: d.due, date, ...model });
    }
    if (date > until) continue;
    const row = days.get(date) ?? { date, incoming: 0, outgoing: 0 };
    row[d.kind === "sale" ? "incoming" : "outgoing"] += cents(d.gross) - cents(d.paid);
    days.set(date, row);
  }
  return {
    calendar: Array.from(days.values()),
    covered,
    total,
    adjustments: adjustments.sort((a, b) => a.due.localeCompare(b.due)).slice(0, 20),
  };
}
