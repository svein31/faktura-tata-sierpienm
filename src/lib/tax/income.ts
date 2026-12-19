import { isIsoCalendarDate } from "../nbp";
import { normalizeNip, isValidNipFormat } from "../validation";
import offices from "../jpk-office-codes.json";
import type { Book } from "./statement";
import { header, xml, line } from "./filing-data";

export type Kind = "PKPIR" | "EWP";
export type RecordLine = {
  id: string;
  stamp: string;
  date: string;
  posted: string;
  number: string;
  ref: string;
  nip: string;
  name: string;
  address: string;
  note: string;
  value: string;
  column: string;
  rate: string;
  accepted: boolean;
};
export type Asset = {
  name: string;
  number: string;
  buy: string;
  use: string;
  code: string;
  cost: string;
  method: string;
  rate: string;
  yearly: string;
  overall: string;
};
export type Work = { rows: RecordLine[]; assets: Asset[]; start: string; end: string };
export type Owner = { first: string; last: string; birth: string; office: string };
export const columns: Record<string, string> = {
  "7": "Sprzedaż",
  "8": "Pozostałe przychody",
  "10": "Towary i materiały",
  "11": "Koszty uboczne zakupu",
  "12": "Wynagrodzenia",
  "13": "Pozostałe wydatki",
  omit: "Poza ewidencją",
};
export const flatRates = ["3", "5.5", "8.5", "10", "12", "12.5", "14", "15", "17"];
export const emptyAsset: Asset = {
  name: "",
  number: "",
  buy: "",
  use: "",
  code: "",
  cost: "",
  method: "L",
  rate: "",
  yearly: "",
  overall: "",
};
export function emptyRow(): RecordLine {
  return {
    id: "",
    stamp: "",
    date: "",
    posted: "",
    number: "",
    ref: "",
    nip: "",
    name: "",
    address: "",
    note: "",
    value: "",
    column: "7",
    rate: "",
    accepted: false,
  };
}
export function suggestions(book: Book, kind: Kind) {
  return book.entries
    .filter((d) => d.status === "accepted" && (kind === "PKPIR" || d.sale))
    .map((d) => {
      const row = {
        ...emptyRow(),
        id: d.id,
        date: d.date,
        number: d.number,
        ref: d.registry?.reference || "",
        nip: d.registry?.nip || "",
        name: d.supplier,
        address: d.registry?.address || "",
        note: d.review ? "" : d.sale ? "Sprzedaż" : "Zakup",
        value: d.pln?.toFixed(2) ?? "",
        column: d.sale ? "7" : "13",
      };
      return { ...row, stamp: JSON.stringify([row, d.amount, d.currency, d.vat, d.review]) };
    });
}
export function reconcile(book: Book, kind: Kind, previous?: Work): Work {
  const existing = new Map(previous?.rows.filter((r) => r.id).map((r) => [r.id, r]));
  const rows = suggestions(book, kind).map((row) => {
    const saved = existing.get(row.id);
    existing.delete(row.id);
    return saved?.stamp === row.stamp ? saved : row;
  });
  // Missing sources remain visible and require an explicit decision.
  for (const old of existing.values()) rows.push({ ...old, accepted: false, stamp: "missing" });
  return {
    rows: [...rows, ...(previous?.rows.filter((r) => !r.id) || [])],
    assets: previous?.assets || [],
    start: previous?.start || "",
    end: previous?.end || "",
  };
}
export function validWork(input: unknown): input is Work {
  const w = input as Work;
  const fields = (r: unknown, model: object) =>
    !!r &&
    typeof r === "object" &&
    !Array.isArray(r) &&
    Object.keys(r).length === Object.keys(model).length &&
    Object.entries(model).every(([k, v]) => {
      const value = (r as Record<string, unknown>)[k];
      return (
        typeof value === typeof v && (typeof value !== "string" || value.length <= (k === "stamp" ? 6000 : 256))
      );
    });
  return (
    !!w &&
    Object.keys(w).sort().join() === "assets,end,rows,start" &&
    [w.start, w.end].every((v) => typeof v === "string" && v.length < 20) &&
    Array.isArray(w.rows) &&
    w.rows.length <= 10000 &&
    w.rows.every((r) => fields(r, emptyRow())) &&
    Array.isArray(w.assets) &&
    w.assets.length <= 1000 &&
    w.assets.every((a) => fields(a, emptyAsset)) &&
    new Set(w.rows.filter((r) => r.id).map((r) => r.id)).size === w.rows.filter((r) => r.id).length
  );
}
export function cents(raw: string, signed = false) {
  const v = raw.trim().replace(",", ".");
  if (!/^-?\d{1,10}(\.\d{1,2})?$/.test(v) || (!signed && v.startsWith("-")))
    throw Error("Sprawdź kwotę lub stawkę. Wpisz maksymalnie dwa miejsca po przecinku.");
  return Math.round(Number(v) * 100);
}
const cash = (n: number) => (n / 100).toFixed(2);
export function totals(work: Work) {
  let sales = 0,
    costs = 0;
  for (const row of work.rows)
    if (row.column !== "omit") {
      const n = cents(row.value, true);
      if (["7", "8"].includes(row.column)) sales += n;
      else costs += n;
    }
  return { sales, costs };
}
export function incomeXml(
  book: Book,
  kind: Kind,
  w: Work,
  owner: Owner,
  assets: boolean,
  confirmed: boolean,
  now = new Date(),
) {
  const year = book.period.slice(0, 4),
    nip = normalizeNip(book.nip || "");
  if (
    !confirmed ||
    !validWork(w) ||
    !/^202[67]-12$/.test(book.period) ||
    !isValidNipFormat(nip) ||
    /^0+$/.test(nip) ||
    !offices.includes(owner.office)
  )
    throw Error("Sprawdź rok, NIP, kod urzędu i potwierdzenie.");
  if (
    !isIsoCalendarDate(owner.birth) ||
    owner.birth < "1900-01-01" ||
    owner.birth >= year + "-01-01" ||
    ![owner.first, owner.last].every((s) => /^\p{L}[\p{L} .’'-]*$/u.test(s))
  )
    throw Error("Sprawdź dane podatnika.");
  const flat = kind === "EWP";
  const code = assets ? "JPK_ST" : "JPK_" + kind,
    variant = assets ? 1 : flat ? 4 : 3;
  const path = assets ? "2024/11/26/11262" : flat ? "2024/10/30/10301" : "2024/10/30/10302";
  let out =
    header +
    '<JPK xmlns="http://jpk.mf.gov.pl/wzor/' +
    path +
    '/" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/01/05/eD/DefinicjeTypy/"><Naglowek><KodFormularza kodSystemowy="' +
    code +
    " (" +
    variant +
    ')" wersjaSchemy="' +
    (assets ? "1-2" : "1-0") +
    '">' +
    code +
    "</KodFormularza>" +
    xml("WariantFormularza", variant) +
    xml("CelZlozenia", 1) +
    xml("DataWytworzeniaJPK", now.toISOString().replace(/\.\d{3}Z$/, "Z")) +
    xml("DataOd", year + "-01-01") +
    xml("DataDo", year + "-12-31") +
    xml("KodUrzedu", owner.office) +
    '</Naglowek><Podmiot1 rola="Podatnik"><OsobaFizyczna>' +
    xml("etd:NIP", nip) +
    xml("etd:ImiePierwsze", line(owner.first, "Imię", 22)) +
    xml("etd:Nazwisko", line(owner.last, "Nazwisko", 31)) +
    xml("etd:DataUrodzenia", owner.birth) +
    "</OsobaFizyczna>" +
    (assets ? xml("ZnacznikST", flat ? 1 : 2) : "") +
    "</Podmiot1>";
  if (assets) {
    if (!w.assets.length) throw Error("Dodaj środek trwały.");
    out += "<" + kind + ">";
    w.assets.forEach((a, i) => {
      const cost = cents(a.cost),
        rate = cents(a.rate);
      if (
        !isIsoCalendarDate(a.buy) ||
        !isIsoCalendarDate(a.use) ||
        a.buy > a.use ||
        a.use > year + "-12-31" ||
        !cost ||
        rate > 10000 ||
        !["D", "L", "J", "I", "X"].includes(a.method)
      )
        throw Error("Sprawdź środek trwały nr " + (i + 1) + ".");
      const f = (n: number, v: string | number) => xml((flat ? "F_" : "G_") + n, v);
      out +=
        "<Wiersz>" +
        f(1, i + 1) +
        f(2, a.buy) +
        f(4, a.use) +
        f(5, line(a.number, "Dokument zakupu", 256)) +
        f(6, "F") +
        f(7, line(a.name, "Nazwa", 256)) +
        f(8, line(a.code, "KŚT", 256));
      if (flat) out += f(9, cash(rate)) + f(10, cash(cost)) + f(16, 2);
      else {
        const y = cents(a.yearly),
          all = cents(a.overall);
        if (y > all || all > cost || (a.method === "X" && (rate || all)))
          throw Error("Sprawdź odpisy i wartość początkową.");
        out +=
          f(9, a.method) + f(10, cash(rate)) + f(12, cash(cost)) + f(14, cash(y)) + f(15, cash(all)) + f(22, 2);
      }
      out += "</Wiersz>";
    });
    return out + "</" + kind + "></JPK>";
  }
  if (book.scans || book.entries.some((e) => e.status === "pending" || e.status === "conflict"))
    throw Error("Wyjaśnij konflikty, koszty i otwarte skany OCR.");
  const source = new Map(suggestions(book, kind).map((r) => [r.id, r]));
  for (const r of w.rows) {
    const original = source.get(r.id);
    if (
      !r.accepted ||
      (r.id &&
        (!original || r.stamp !== original.stamp || r.ref !== original.ref || r.number !== original.number))
    )
      throw Error("Sprawdź źródła i zatwierdź wszystkie pozycje.");
    if (r.id) source.delete(r.id);
    if (r.column === "omit") line(r.note, "Powód pominięcia", 256);
  }
  if (source.size) throw Error("Brak dokumentu w zestawieniu. Odśwież ewidencję.");
  const rows = w.rows
    .filter((r) => r.column !== "omit")
    .sort(
      (a, b) =>
        (flat ? a.posted.localeCompare(b.posted) : a.date.localeCompare(b.date)) ||
        a.number.localeCompare(b.number),
    );
  if (!rows.length) throw Error("Brak zapisów do eksportu.");
  const t = totals(w);
  if (!flat) {
    const start = cents(w.start),
      end = cents(w.end),
      adjusted = t.costs + start - end;
    out +=
      "<PKPIRInfo>" +
      xml("P_1", cash(start)) +
      xml("P_2", cash(end)) +
      xml("P_3", cash(adjusted)) +
      xml("P_4", cash(t.sales - adjusted)) +
      "</PKPIRInfo>";
  }
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const k = (n: string | number, v: string | number) => xml("K_" + n, v);
    const number = line(r.number, "Numer", 256),
      money = cash(cents(r.value, true)),
      firm = normalizeNip(r.nip);
    const key = [r.date, number.toUpperCase(), firm || r.name.toUpperCase(), flat ? r.rate : r.column].join("|");
    if (seen.has(key)) throw Error("Sprawdź powtórzony zapis " + number);
    seen.add(key);
    if (
      !isIsoCalendarDate(r.date) ||
      !r.date.startsWith(year + "-") ||
      !Object.hasOwn(columns, r.column) ||
      (r.nip && (!isValidNipFormat(firm) || /^0+$/.test(firm))) ||
      (r.ref &&
        !/^([1-9]((\d[1-9])|([1-9]\d))\d{7}|M\d{9}|[A-Z]{3}\d{7})-(20[2-9][0-9]|2[1-9][0-9]{2}|[3-9][0-9]{3})(0[1-9]|1[0-2])(0[1-9]|[1-2][0-9]|3[0-1])-([0-9A-F]{6})-?([0-9A-F]{6})-([0-9A-F]{2})$/.test(
          r.ref,
        ))
    )
      throw Error("Sprawdź datę, NIP, numer KSeF i kolumnę dla " + number);
    out += "<" + kind + "Wiersz>" + k(1, i + 1);
    if (flat) {
      if (
        !flatRates.includes(r.rate) ||
        !isIsoCalendarDate(r.posted) ||
        r.posted < r.date ||
        !r.posted.startsWith(year + "-") ||
        r.column !== "7"
      )
        throw Error("Sprawdź stawkę i datę wpisu dla " + number);
      out +=
        k(2, r.posted) +
        k(3, r.date) +
        k(4, number) +
        (r.ref ? k(5, r.ref) : "") +
        (firm ? k(6, "PL") + k(7, firm) : "") +
        k(8, money) +
        k(9, r.rate);
    } else {
      out +=
        k(2, r.date) +
        k("3A", number) +
        (r.ref ? k("3B", r.ref) : "") +
        (firm ? k("4A", "PL") + k("4B", firm) : "") +
        k("5A", line(r.name, "Kontrahent", 256)) +
        k("5B", line(r.address, "Adres", 256)) +
        k(6, line(r.note, "Opis", 256)) +
        k(r.column, money);
      if (+r.column < 9) out += k(9, money);
      if (+r.column >= 12) out += k(14, money);
    }
    out += "</" + kind + "Wiersz>";
  });
  return (
    out +
    "<" +
    kind +
    "Ctrl>" +
    xml("LiczbaWierszy", rows.length) +
    xml("SumaPrzychodow", cash(t.sales)) +
    "</" +
    kind +
    "Ctrl></JPK>"
  );
}
