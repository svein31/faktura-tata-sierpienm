import type { Analysis, Tip } from "./analysis";
import { addCalendarDays } from "../scheduling";
const intents = {
  Termin: [
    "Kto nie zapłacił faktury",
    "Co jest po terminie",
    "Zaległe należności",
    "Opóźnione wpłaty",
    "Dłużnicy i zaległe faktury",
  ],
  "Brak dokumentu": [
    "Jakich dokumentów brakuje",
    "Brakujące faktury kosztowe",
    "Których faktur brakuje",
    "Przelewy bez dokumentu",
  ],
  Koszty: [
    "Które koszty wzrosły",
    "Co podrożało",
    "Abonamenty i subskrypcje",
    "Regularne opłaty",
    "Nietypowe wydatki",
  ],
  Kontrola: ["Możliwe duplikaty", "Powtórzone przelewy", "Co wymaga kontroli", "Koszty do sprawdzenia"],
  Księgowość: ["Dokumenty po zamknięciu miesiąca", "Spóźnione dokumenty księgowe"],
  prognoza: [
    "Ile pieniędzy zostanie",
    "Ile mogę wydać",
    "Jakie mam wpływy",
    "Prognoza płynności",
    "Ile mam do dyspozycji",
  ],
};
type Intent = keyof typeof intents;
// Local nearest-neighbour classifier on Polish character trigrams. Financial amounts never come from the classifier.
function vector(text: string) {
  const grams = new Set<string>();
  for (const word of text
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .match(/[a-z]{3,}/g) || []) {
    for (let i = 0; i < word.length - 2; i++) grams.add(word.slice(i, i + 3));
  }
  return grams;
}
const samples = (Object.keys(intents) as Intent[]).flatMap((intent) =>
  intents[intent].map((label) => ({ intent, grams: vector(label) })),
);
export function classify(question: string) {
  const query = vector(question.slice(0, 200));
  if (!query.size) return;
  const scores = new Map<Intent, number>();
  for (const { intent, grams } of samples) {
    const common = [...query].filter((g) => grams.has(g)).length;
    const score = common / Math.sqrt(grams.size * query.size);
    scores.set(intent, Math.max(score, scores.get(intent) || 0));
  }
  const [a, b] = Array.from(scores.entries()).sort((a, b) => b[1] - a[1]);
  if (a[1] > 0.41 && a[1] - b[1] > 0.065) return a[0];
}
export function risk(
  data: Pick<Analysis, "calendar" | "overdue"> & { today: string },
  starting: number,
  delay: number,
) {
  const amounts = new Map<string, number>();
  const add = (date: string, cents: number) => amounts.set(date, (amounts.get(date) || 0) + cents);
  for (const p of data.calendar) {
    add(p.date, -p.outgoing);
    const received = addCalendarDays(p.date, delay);
    if (received <= addCalendarDays(data.today, 90)) add(received, p.incoming);
  }
  let cash = Math.round(starting * 100),
    low = cash,
    first = cash < 0 ? data.today : "",
    day = data.today;
  for (const [date, value] of [...amounts].sort(([a], [b]) => a.localeCompare(b))) {
    cash += value;
    if (cash < 0 && !first) first = date;
    if (cash < low) {
      low = cash;
      day = date;
    }
  }
  return { first, day, minimum: low / 100 };
}

export function matchingTips(tips: Tip[], question: string) {
  const topic = classify(question);
  const q = question.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
  return tips.filter((t) => {
    if (t.kind !== topic) return false;
    if (topic === "Termin" && /(kto|zaplacil|dluzni|naleznos|wplat)/.test(q)) return !!t.reminderId;
    if (topic === "Koszty" && /(podroz|wzros|wzrost|drozej)/.test(q)) return t.signal === "rising";
    if (topic === "Kontrola" && /(duplik|powtor)/.test(q)) return t.signal === "duplicate";
    return true;
  });
}
