import type { PreflightInput, PreflightIssue } from "../invoice-preflight";
type Previous = { lines: unknown; bankAccountId: string | null; issueDate: string; dueDate: string };
const label = (v: string) => v.trim().toLowerCase().replace(/\s+/gu, " ");
export function changes(input: PreflightInput, history: Previous[], account: unknown) {
  const out: PreflightIssue[] = [];
  const add = (code: string, message: string) => out.push({ code, severity: "warning", message });
  if (history.length < 3 || input.correction) return out;
  const last = history.slice(0, 3);
  if (
    account !== undefined &&
    last.every((h) => h.bankAccountId === last[0].bankAccountId) &&
    last[0].bankAccountId !== account
  )
    add("history.bank", "Wybrano inny rachunek niż na trzech poprzednich fakturach. Sprawdź dane do przelewu.");
  const days = (r: { dueDate: string; issueDate: string }) =>
    (Date.parse(r.dueDate) - Date.parse(r.issueDate)) / 86400000;
  if (days(input) > Math.max(...last.map(days)) + 14)
    add("history.due", "Termin płatności jest o ponad dwa tygodnie dłuższy niż na trzech ostatnich fakturach.");
  for (const line of input.lines) {
    if (typeof line.name !== "string" || !line.name.trim() || typeof line.netPrice !== "number") continue;
    const samples = history
      .flatMap((h) => {
        if (!Array.isArray(h.lines)) return [];
        const items = h.lines.filter(
          (l) =>
            typeof l?.name === "string" &&
            label(l.name) === label(line.name) &&
            l.unit === (line as { unit?: string }).unit &&
            Number.isFinite(l.netPrice) &&
            l.netPrice > 0,
        );
        return items.length === 1 ? [items[0]] : [];
      })
      .slice(0, 5);
    if (samples.length < 3) continue;
    const prices = samples.map((s) => s.netPrice as number).sort((a, b) => a - b);
    const median = (prices[Math.floor(prices.length / 2)] + prices[Math.floor((prices.length - 1) / 2)]) / 2;
    const name = line.name.slice(0, 60);
    if (Math.abs(line.netPrice - median) >= median * 0.5)
      add(
        "history.price." + out.length,
        name +
          " — cena netto odbiega o co najmniej 50% od mediany " +
          median.toFixed(2) +
          " " +
          input.currency +
          ".",
      );
    if (samples.every((s) => s.vatRate && s.vatRate === samples[0].vatRate) && line.vatRate !== samples[0].vatRate)
      add(
        "history.vat." + out.length,
        name + " — stawka VAT różni się od poprzednich faktur. Sprawdź ją przed zapisem.",
      );
    if (out.length >= 8) break;
  }
  return out;
}
