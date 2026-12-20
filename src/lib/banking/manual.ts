import { isIsoCalendarDate } from "../nbp";
export type ManualEntry = {
  date: string;
  direction: "in" | "out";
  amount: string;
  currency: string;
  name: string;
  title: string;
  reference: string;
};
export function manualStatement(entry: ManualEntry) {
  const { date, direction, currency, name, title, reference } = entry;
  const amount = entry.amount.trim().replace(",", ".");
  if (
    !isIsoCalendarDate(date) ||
    !["in", "out"].includes(direction) ||
    !/^\d{1,9}(\.\d{1,2})?$/.test(amount) ||
    Number(amount) <= 0 ||
    !/^[A-Z]{3}$/.test(currency) ||
    !title.trim() ||
    [title, name, reference].some((s) => s.length > 200 || /[\r\n\0]/.test(s))
  )
    return "";
  const row = [
    date,
    (direction === "out" ? "-" : "") + Number(amount).toFixed(2),
    currency,
    name,
    title,
    reference,
  ];
  return (
    "Data;Kwota;Waluta;Kontrahent;Tytuł;Referencja\n" +
    row.map((v) => '"' + v.trim().replaceAll('"', '""') + '"').join(";")
  );
}
