import type { VatRate } from "../types";
export function parseDictation(text: string) {
  const match = text
    .trim()
    .replace(/[.,!?]$/, "")
    .match(
      /^(.{1,160}?)\s*[,;]?\s+(?:ilość\s+)?(\d{1,6}(?:[.,]\d{1,3})?)\s*(sztuk(?:a|i)?|szt\.?|godzin(?:a|y)?|h)?\s+po\s+(\d{1,8}(?:[.,]\d{1,2})?)\s*(?:zł(?:otych|ote|oty)?\s*)?netto[, ]+vat\s*(23|8|5|0)\s*(?:%|procent)?$/iu,
    );
  if (!match) return null;
  const [, name, qty, unit, price, vat] = match;
  const quantity = Number(qty.replace(",", ".")),
    netPrice = Number(price.replace(",", "."));
  if (!quantity || !netPrice || !name.trim() || /\bbrutto\b/i.test(name)) return null;
  return {
    name: name.trim(),
    quantity,
    unit: /^(h|godz)/i.test(unit) ? "godz." : "szt.",
    netPrice,
    vatRate: vat as VatRate,
  };
}

export function invoiceSpeech(text: string) {
  const clean = text
    .trim()
    .replace(/[.!?]$/, "")
    .replace(/\s+/gu, " ");
  const match = clean.match(
    /^(?:(?:wystaw|przygotuj|utwórz|zrób) )?(?:faktur[ęae] )?dla (?:firmy )?(.{1,160}?)\s*[,]? za (.+)$/iu,
  );
  if (!match) return null;
  let description = match[2];
  const method = description.match(/[, ]+(?:płatność )?(przelewem|przelew|gotówką|gotówka|kartą|karta)$/iu);
  if (method) description = description.slice(0, method.index);
  const term = description.match(
    /[, ]+(?:termin(?: płatności)?|płatność za|płatne w ciągu) (\d{1,3}) (?:dni|dzień)$/iu,
  );
  if (term) description = description.slice(0, term.index);
  const days = term ? Number(term[1]) : null;
  const lines = description.split(/\s*(?:;|,? (?:następna|kolejna) pozycja )\s*/iu).map((part) => {
    const normalized = part.trim().replace(/(\d)[ \u00a0](\d{3}(?:[.,]\d{1,2})?\s*(?:zł|netto))/iu, "$1$2");
    if (/(?:^|\s)(?:minus|ujemn[aey]|[-−])\s*\d/iu.test(normalized)) return null;
    const explicit = parseDictation(normalized);
    if (explicit) return explicit;
    const single = normalized.match(
      /^(.+?)\s*[,]?\s+(\d{1,8}(?:[.,]\d{1,2})?\s*(?:zł(?:ote|oty|otych)?\s*)?netto[, ]+vat\s*(?:23|8|5|0)\s*(?:%|procent)?)$/iu,
    );
    if (!single || /(?:\d|[.,+−-])$|\b(?:netto|vat|po|minus|brutto)\b/iu.test(single[1])) return null;
    return parseDictation(single[1] + " 1 sztuka po " + single[2]);
  });
  return {
    buyer: match[1].trim(),
    days: days !== null && days <= 365 ? days : null,
    method: method
      ? ((/^prz/i.test(method[1]) ? "transfer" : /^got/i.test(method[1]) ? "cash" : "card") as
          "cash" | "card" | "transfer")
      : null,
    lines: lines.length <= 12 && lines.every(Boolean) ? lines.filter((x): x is NonNullable<typeof x> => !!x) : [],
  };
}
