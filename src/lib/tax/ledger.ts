import { isIsoCalendarDate } from "../nbp";
import { round2 } from "./money";

export type Entry = {
  id: string;
  source: "KSeF" | "OCR" | "Faktura" | "Wydatek";
  href: string;
  number: string;
  supplier: string;
  registry?: {nip:string;address:string;reference:string};
  date: string;
  currency: string;
  sale: boolean;
  status: "accepted" | "pending" | "rejected" | "duplicate" | "conflict";
  amount: number;
  pln: number | null;
  vat: number;
  vatMonth: string;
  note?: string;
  fx?: string;
  review?: string;
};
export type DocumentInput = Omit<Entry, "pln" | "fx"> & {
  reference?: string | null;
  nip?: string | null;
  gross: number;
};
type Quote = { rate: number; date: string; table: string };
export type Lookup = (currency: string, date: string) => Promise<Quote | null>;
const normalize = (s?: string | null) => (s || "").toUpperCase().replace(/[\s-]/g, "");
const supplierKey = (s?: string | null) => normalize(s).replace(/^PL(?=\d{10}$)/, "");

export async function makeLedger(input: DocumentInput[], lookup: Lookup): Promise<Entry[]> {
  const refs = new Map<string, DocumentInput>();
  const numbers = new Map<string, DocumentInput>();
  const rows: Entry[] = [];
  const quotes = new Map<string, Promise<Quote | null>>();
  // Prefer the actual KSeF purchase over its scanned copy, including outstanding approval.
  const rank = (r: DocumentInput) => (r.source === "KSeF" ? 0 : 4) + (r.status === "accepted" ? 0 : 1);
  for (const doc of [...input].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))) {
    const { reference, nip, gross, ...row } = doc;
    const ref = normalize(reference);
    const firm = supplierKey(nip);
    const name = normalize(row.supplier);
    const number = normalize(row.number);
    const prefix = row.date.slice(0, 4) + "/" + number + "/";
    const keys = !number ? [] : [firm && prefix + "id/" + firm, name && prefix + "name/" + name].filter(Boolean);
    if (!row.sale) {
      const match =
        (ref && refs.get(ref)) ||
        keys.map((k) => numbers.get(k)).find((m) => m && (!firm || !supplierKey(m.nip) || supplierKey(m.nip) === firm));
      if (match) {
        const same =
          match.currency === row.currency &&
          round2(match.gross) === round2(gross) &&
          round2(match.amount) === round2(row.amount) &&
          row.date === match.date &&
          (!ref || !match.reference || normalize(match.reference) === ref);
        row.status = same ? "duplicate" : "conflict";
        row.note = (same ? "Duplikat" : "Sprawdź rozbieżność") + " · " + match.source + " " + match.number;
      } else {
        if (ref) refs.set(ref, doc);
        for (const key of keys) numbers.set(key, doc);
      }
    }
    const result: Entry = { ...row, pln: null };
    rows.push(result);
    if (row.status !== "accepted") continue;
    if (!isIsoCalendarDate(row.date) || !Number.isFinite(row.amount)) {
      result.status = "conflict";
      result.note = "Popraw datę lub kwotę dokumentu";
      continue;
    }
    if (row.currency === "PLN") result.pln = round2(row.amount);
    else {
      const key = row.currency + row.date;
      if (!quotes.has(key))
        quotes.set(
          key,
          lookup(row.currency, row.date).catch(() => null),
        );
      const q = await quotes.get(key);
      if (q && Number.isFinite(q.rate) && q.rate > 0 && isIsoCalendarDate(q.date) && q.date < row.date) {
        result.pln = round2(row.amount * q.rate);
        result.fx = "NBP " + q.table + " · " + q.date + " · " + q.rate + " PLN";
      } else result.note = "Brak kursu NBP. Odśwież dane lub popraw dokument.";
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number));
}

// Request a date range so that a weekend/holiday does not generate repeated 404s.
// NBP Web API mid is quoted per one unit. No invoice or company identifiers leave the app.
const published = new Map<string, Quote>();
export function nbpLookup(): Lookup {
  const deadline = Date.now() + 8500;
  let requests = 0;
  return async (currency, date) => {
    if (!/^[A-Z]{3}$/.test(currency) || !isIsoCalendarDate(date)) return null;
    const key = currency + date;
    const cached = published.get(key);
    if (cached) return cached;
    if (++requests > 80) return null;
    const day = Date.parse(date);
    const back = (n: number) => new Date(day - n * 86400000).toISOString().slice(0, 10);
    for (const table of ["a", "b"]) {
      const timeout = Math.min(3500, deadline - Date.now());
      if (timeout <= 0) return null;
      const response = await fetch(
        "https://api.nbp.pl/api/exchangerates/rates/" +
          table +
          "/" +
          currency +
          "/" +
          back(15) +
          "/" +
          back(1) +
          "/?format=json",
        {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(timeout),
        },
      );
      if (response.status === 404) continue;
      if (!response.ok) return null;
      const data = await response.json();
      if (data.code !== currency || data.table !== table.toUpperCase() || !Array.isArray(data.rates)) return null;
      const latest = data.rates.sort((a: { effectiveDate: string }, b: { effectiveDate: string }) =>
        b.effectiveDate.localeCompare(a.effectiveDate),
      )[0];
      if (
        !latest ||
        !latest.no ||
        !isIsoCalendarDate(latest.effectiveDate) ||
        latest.effectiveDate >= date ||
        latest.effectiveDate < back(15) ||
        !(latest.mid > 0) ||
        !Number.isFinite(latest.mid)
      )
        return null;
      const q = { rate: latest.mid, date: latest.effectiveDate, table: String(latest.no) };
      if (published.size > 4096) published.clear();
      published.set(key, q);
      return q;
    }
    return null;
  };
}
