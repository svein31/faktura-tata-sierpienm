import { categories } from "./rules";
import { normalize } from "./advice";
import type { Bill, Tip } from "./analysis";
export const events = {
  late: "Faktura po terminie",
  large: "Koszt powyżej progu",
  supplier: "Zakup u dostawcy",
  missing: "Brak dokumentu",
  duplicate: "Podejrzenie duplikatu",
  account: "Zmiana rachunku odbiorcy",
  closed: "Dokument po zamknięciu miesiąca",
};
export type EventName = keyof typeof events;
export type Rule = { id: string; type: EventName; value: string; enabled: boolean; category: string };
export type Signal = {
  suggestion?: string;
  type: EventName;
  id: string;
  label: string;
  href: string;
  amount?: number;
  party?: string;
};
export type Ticket = { id: string; title: string; date: string; done: boolean };
export type Board = { rules: Rule[]; history: Ticket[] };
export function validBoard(b: Board) {
  return (
    !!b &&
    Array.isArray(b.rules) &&
    b.rules.length <= 20 &&
    Array.isArray(b.history) &&
    b.history.length <= 200 &&
    new Set(b.rules.map((r) => r?.id)).size === b.rules.length &&
    b.rules.every(
      (r) =>
        r &&
        typeof r.id === "string" &&
        /^[a-z0-9-]{1,48}$/i.test(r.id) &&
        typeof r.type === "string" &&
        Object.hasOwn(events, r.type) &&
        typeof r.enabled === "boolean" &&
        typeof r.value === "string" &&
        r.value.length <= 100 &&
        typeof r.category === "string" &&
        categories.includes(r.category) &&
        (r.type !== "large" || /^\d{1,9}([,.]\d{1,2})?$/.test(r.value)) &&
        (r.type !== "supplier" || r.value.trim().length >= 3),
    ) &&
    b.history.every(
      (t) =>
        t &&
        typeof t.id === "string" &&
        t.id.length <= 160 &&
        typeof t.title === "string" &&
        t.title.length <= 360 &&
        typeof t.date === "string" &&
        t.date.length <= 30 &&
        typeof t.done === "boolean",
    )
  );
}
export function signals(bills: Bill[], tips: Tip[]) {
  const list: Signal[] = [];
  const byId = new Map(bills.filter((b) => b.kind === "sale").map((b) => [b.id, b]));
  for (const t of tips) {
    if (t.reminderId)
      list.push({
        type: "late",
        id: t.reminderId,
        label: t.title,
        suggestion:
          byId.has(t.reminderId) && t.amount && t.currency
            ? [
                "Dzień dobry,",
                "przypominamy o płatności za fakturę " +
                  byId.get(t.reminderId)!.number +
                  " z terminem " +
                  byId.get(t.reminderId)!.due +
                  ". Według naszych danych pozostało do zapłaty " +
                  t.amount.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
                  " " +
                  t.currency +
                  ".",
                "Jeśli należność została już uregulowana, prosimy o zignorowanie tej wiadomości.",
              ].join("\n\n")
            : undefined,
        href: "/reminders?invoiceId=" + encodeURIComponent(t.reminderId),
      });
    const event =
      t.signal === "account" || t.signal === "duplicate"
        ? t.signal
        : t.kind === "Księgowość" && t.sourceId
          ? "closed"
          : null;
    if (event && t.sourceId) list.push({ type: event, id: t.sourceId, label: t.title, href: t.href });
    if (t.kind === "Brak dokumentu")
      list.push({ type: "missing", id: t.sourceId || t.title.slice(0, 90), label: t.title, href: "/documents" });
  }
  for (const b of bills) {
    if (b.kind === "sale") continue;
    const s = {
      id: b.id,
      party: b.party,
      label: b.number + " · " + b.party + " · " + b.gross + " " + b.currency,
      href:
        b.kind === "expense"
          ? "/expenses?expenseId=" + encodeURIComponent(b.id)
          : "/invoices/" + encodeURIComponent(b.id),
    };
    if (b.currency === "PLN") list.push({ ...s, type: "large", amount: b.gross });
    if (b.party && b.review) list.push({ ...s, type: "supplier" });
  }
  return list;
}
export function runRule(rule: Rule, list: Signal[]) {
  return list
    .filter(
      (s) =>
        s.type === rule.type &&
        (s.type !== "large" ||
          Math.round((s.amount || 0) * 100) > Math.round(Number(rule.value.replace(",", ".")) * 100)) &&
        (s.type !== "supplier" || normalize(s.party || "") === normalize(rule.value)),
    )
    .map((s) => ({
      id: rule.id + ":" + s.id,
      href: s.href,
      suggestion: s.suggestion,
      title: (
        (s.type === "supplier"
          ? "Propozycja · " + rule.category
          : s.type === "late"
            ? "Przygotuj przypomnienie"
            : s.type === "large"
              ? "Alert kosztowy"
              : s.type === "missing"
                ? "Znajdź dokument"
                : "Sprawdź") +
        " · " +
        s.label
      ).slice(0, 360),
    }));
}
export function evaluate(board: Board, list: Signal[], now: string) {
  const all = board.rules.filter((r) => r.enabled).flatMap((r) => runRule(r, list));
  const live = [...new Map(all.map((a) => [a.id, a])).values()];
  const known = new Map(board.history.map((t) => [t.id, t]));
  const tickets = live.map((t) => ({
    ...t,
    date: known.get(t.id)?.date || now,
    done: known.get(t.id)?.done || false,
  }));
  const history = [
    ...tickets.map(({ id, date, title, done }) => ({ id, date, title, done })),
    ...board.history.filter((t) => !tickets.some((v) => t.id === v.id)),
  ].slice(0, 200);
  return { tickets: tickets.slice(0, 200), total: tickets.length, history };
}
