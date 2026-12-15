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
