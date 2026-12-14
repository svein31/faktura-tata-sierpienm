import { isIsoCalendarDate } from "../nbp";
import { round2 } from "./money";

export type Paid = { social: number; health: number; fund: number };
export function emptyPayments(): Paid[] {
  return Array.from({ length: 12 }, () => ({ social: 0, health: 0, fund: 0 }));
}
export const paymentTemplate = "Data wpłaty;FUS;FUZ;FP i FS\r\n";
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");

function fields(line: string, separator: string) {
  const values: string[] = [];
  let value = "",
    quote = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') {
      if (quote && line[i + 1] === '"') {
        value += '"';
        i++;
      } else quote = !quote;
    } else if (line[i] === separator && !quote) {
      values.push(value.trim());
      value = "";
    } else value += line[i];
  }
  if (quote) throw new Error("Niedomknięty cudzysłów w pliku.");
  return [...values, value.trim()];
}

export function parsePayments(text: string, period: string) {
  if (text.length > 500000) throw new Error("Maksymalny rozmiar CSV to 500 kB.");
  const lines = text
    .trim()
    .split(/\r?\n/)
    .filter((s) => s.trim());
  if (lines.length < 2 || lines.length > 2001) throw new Error("Potrzebny jest nagłówek i od 1 do 2000 wpłat.");
  const sep = lines[0].includes(";") ? ";" : lines[0].includes("\t") ? "\t" : ",";
  const header = fields(lines[0], sep).map(normalize);
  function column(aliases: string[], optional = false) {
    const ids = header.map((v, i) => (aliases.includes(v) ? i : -1)).filter((i) => i >= 0);
    if (ids.length > 1 || (!optional && !ids.length))
      throw new Error("Sprawdź nagłówki. Wymagane są Data wpłaty, FUS i FUZ. FP i FS są opcjonalne.");
    return ids[0] ?? -1;
  }
  const dateCol = column(["data", "datawplaty", "datazaplaty"]);
  const social = column(["fus", "spoleczne", "skladkispoleczne", "ubezpieczeniaspoleczne"]);
  const health = column(["fuz", "zdrowotne", "zdrowotna", "skladkazdrowotna", "ubezpieczeniezdrowotne"]);
  const fund = column(["fp", "fpifs", "fpfs", "fpifsorazfgsp", "fpifgsp", "fpfsfgsp", "fpifsifgsp"], true);
  const seen = new Set<string>();
  const paid = emptyPayments();
  let count = 0,
    skipped = 0;
  lines.slice(1).forEach((line, i) => {
    const values = fields(line, sep);
    const bad = new Error("Błędna data, liczba kolumn lub kwota w wierszu " + (i + 2) + ".");
    if (values.length !== header.length) throw bad;
    const date = values[dateCol].replace(/^(\d\d)[./-](\d\d)[./-](\d{4})$/, "$3-$2-$1");
    if (!isIsoCalendarDate(date)) throw bad;
    if (date.slice(0, 4) !== period.slice(0, 4) || date.slice(0, 7) > period) {
      skipped++;
      return;
    }
    function amount(col: number) {
      if (col < 0) return 0;
      const str = values[col].replace(/\s*(PLN|zł)$/i, "").trim();
      if (!/^(?:\d{1,9}|\d{1,3}(?:[ \u00a0]\d{3}){1,2})(?:[,.]\d{1,2})?$/.test(str)) throw bad;
      return Number(str.replace(/\s/g, "").replace(",", "."));
    }
    const a = amount(social),
      b = amount(health),
      c = amount(fund);
    const key = [date, a, b, c].join("/");
    if (seen.has(key)) throw new Error("Powtórzona wpłata z dnia " + date + ". Sprawdź plik przed importem.");
    seen.add(key);
    const row = paid[Number(date.slice(5, 7)) - 1];
    row.social = round2(row.social + a);
    row.health = round2(row.health + b);
    row.fund = round2(row.fund + c);
    count++;
  });
  if (!count) throw new Error("Brak wpłat dla wybranego okresu.");
  return { paid, count, skipped };
}
