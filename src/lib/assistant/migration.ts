import { parseImportCsv } from "../csv-import";
import { normalize } from "./advice";
export const sources = ["Automatycznie", "Fakturownia", "inFakt", "IFIRMA", "wFirma", "FakturaXL"];
const labels = {
  Numer: [
    "numer faktury",
    "nr faktury",
    "number",
    "numer dokumentu",
    "nr dokumentu",
    "invoice number",
    "nr fv",
    "nr",
    "numer faktury vat",
    "dok nr",
  ],
  "Data wystawienia": [
    "data",
    "issue_date",
    "invoice date",
    "data wyst",
    "data dokumentu",
    "wystawiono",
    "data wystawienia faktury",
    "date_of_issue",
  ],
  Brutto: [
    "wartość brutto",
    "kwota brutto",
    "suma brutto",
    "price_gross",
    "razem brutto",
    "brutto razem",
    "gross price",
    "gross amount",
    "wartość dokumentu brutto",
    "gross_value",
  ],
  Waluta: ["currency", "currency_code", "kod waluty", "waluta dokumentu"],
  Zapłacono: ["paid", "kwota zapłacona", "zapłacono kwota", "suma wpłat", "paid_amount", "wpłacono", "rozliczono"],
  Status: ["status płatności", "payment_status", "stan płatności", "stan rozliczenia"],
  "Termin płatności": ["payment_to", "due_date", "płatne do", "termin zapłaty", "payment_date_due", "termin"],
  Kontrahent: ["nazwa kontrahenta", "firma", "kontrahent nazwa", "nazwa firmy"],
  "NIP kontrahenta": ["nip", "tax_no", "kontrahent nip"],
  "Ulica kontrahenta": ["ulica", "ulica i numer"],
  "Miasto kontrahenta": ["miasto", "miejscowość"],
  "Kod pocztowy kontrahenta": ["kod pocztowy", "kod"],
};
export const fields = Object.keys(labels);
const match = (s: string) => normalize(s).replace(/[^a-z0-9]/g, "");
export function mapping(text: string, kind: "sale" | "expense", source: number) {
  const { headers, rows } = parseImportCsv(text);
  const buyer = kind === "sale";
  const prefix = buyer ? "buyer" : "seller";
  const side = buyer ? "nabywcy" : "sprzedawcy";
  const extra: Record<string, string[]> = {
    Kontrahent: [
      prefix + " name",
      buyer ? "nabywca" : "sprzedawca",
      buyer ? "klient" : "dostawca",
      "nazwa " + side,
    ],
    "NIP kontrahenta": ["nip " + side, prefix + " tax_no", prefix + " nip"],
    "Ulica kontrahenta": [prefix + " street", "ulica " + side],
    "Miasto kontrahenta": [prefix + " city", "miasto " + side],
    "Kod pocztowy kontrahenta": [prefix + " post_code", "kod pocztowy " + side],
  };
  const aliases: Record<string, string[]>[] = [
    {},
    { Numer: ["invoice_number"], Brutto: ["gross_price"] },
    { Numer: ["invoice_no"], "Data wystawienia": ["sale_invoice_date"], Brutto: ["gross_value_in_currency"] },
    { Numer: ["numer pełny"], Kontrahent: ["dane kontrahenta"] },
    { Numer: ["numer dowodu"], "Data wystawienia": ["data wystawienia dokumentu"] },
    { Numer: ["nr dokumentu sprzedaży"], Brutto: ["kwota brutto dokumentu"] },
  ];
  const map = Object.entries(labels).map(([field, alts]) => {
    const names = [field, ...alts, ...(extra[field] || []), ...(aliases[source]?.[field] || [])].map(match);
    const indexes = headers.flatMap((h, i) => (names.includes(match(h)) ? [i] : []));
    return indexes.length === 1 ? indexes[0] : -1;
  });
  return { headers, rows, map };
}
export function convert(input: ReturnType<typeof mapping>, map: number[]) {
  if (map.length !== fields.length || map.some((i) => !Number.isInteger(i) || i < -1 || i >= input.headers.length))
    throw Error("Niepoprawne kolumny.");
  if (map.slice(0, 4).includes(-1) || (map[4] < 0 && map[5] < 0))
    throw Error("Dopasuj numer, datę, kwotę brutto, walutę oraz kwotę wpłaty lub status.");
  const used = map.filter((i) => i >= 0);
  if (new Set(used).size !== used.length) throw Error("Każda kolumna może być użyta tylko raz.");
  const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
  return [fields.join(";"), ...input.rows.map((row) => map.map((i) => quote(row[i] ?? "")).join(";"))].join("\n");
}

// A unique provider-specific header is a hint, never permission to save an import.
export function matchProvider(headers:string[]) {
 const names=headers.map(match);
 const candidates=[["invoicenumber","grossprice"],["invoiceno","saleinvoicedate","grossvalueincurrency"],["numerpelny","danekontrahenta"],["numerdowodu","datawystawieniadokumentu"],["nrdokumentusprzedazy","kwotabruttodokumentu"]]
 .map((keys,i)=>keys.some(k=>names.includes(k))?i+1:0).filter(Boolean);
 return candidates.length===1?candidates[0]:0;
}
export function csvCheck(input:ReturnType<typeof mapping>,map:number[]){
 const totals=new Map<string,number>(),seen=new Set<string>();
 const alerts:string[]=[];
 if(map.slice(0,4).includes(-1))return {totals:[],alerts:["Najpierw wskaż cztery wymagane kolumny."]};
 for(const [index,row] of input.rows.entries()){
 const [number,date,raw,currency]=map.slice(0,4).map(n=>(row[n]||"").trim());
 const key=JSON.stringify([number,date,row[map[8]]||row[map[7]]||""]);
 if(seen.has(key))alerts.push("Wiersz "+(index+2)+" · możliwe powtórzenie dokumentu.");
 seen.add(key);
 const n=Math.round(Number(raw.replace(",","."))*100),next=(totals.get(currency)||0)+n;
 if(!number||!date||!/^\d+([.,]\d{1,2})?$/.test(raw)||!Number.isSafeInteger(next)||!/^[A-Z]{3}$/.test(currency))alerts.push("Wiersz "+(index+2)+" · sprawdź numer, datę, kwotę lub walutę.");
 else totals.set(currency,next);
 }
 return {totals:[...totals].map(([key,v])=>(v/100).toLocaleString("pl-PL",{minimumFractionDigits:2})+" "+key),alerts};
}
