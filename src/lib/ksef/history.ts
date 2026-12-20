import { isIsoCalendarDate } from "../nbp";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import type { KsefInvoiceHeader } from "./client";
import { parseFa3IncomingInvoice } from "./incomingInvoice";
export const roles = ["Subject1", "Subject2", "Subject3", "SubjectAuthorized"] as const;
export type Search = {
  role: (typeof roles)[number];
  from: string;
  to: string;
  ref?: string;
  nip: string;
  environment: string;
};
export function historyWindow(q: Search) {
  if (
    !roles.includes(q.role) ||
    !isIsoCalendarDate(q.from) ||
    !isIsoCalendarDate(q.to) ||
    q.from > q.to ||
    Date.parse(q.to) - Date.parse(q.from) > 30 * 86400000 ||
    !/^\d{10}$/.test(q.nip)
  )
    return null;
  const from = new Date(q.from + "T00:00:00Z");
  const to = new Date(Math.min(Date.now(), Date.parse(q.to + "T23:59:59.999Z")));
  return from > to ? null : { from, to };
}
export function checkedDocument(xml: string, header: KsefInvoiceHeader, role: Search["role"], nip: string) {
  const fail = () => {
    throw Error("Wymagana osobna weryfikacja dokumentu w KSeF.");
  };
  if (
    !["Subject1", "Subject2"].includes(role) ||
    xml.length > 3000000 ||
    /<!/.test(xml) ||
    XMLValidator.validate(xml) !== true
  )
    return fail();
  const data = new XMLParser({
    removeNSPrefix: true,
    parseTagValue: false,
    processEntities: false,
    maxNestedTags: 40,
  }).parse(xml).Faktura;
  const seller = data?.Podmiot1?.DaneIdentyfikacyjne?.NIP,
    buyer = data?.Podmiot2?.DaneIdentyfikacyjne?.NIP;
  const sale = role === "Subject1";
  if (
    (sale ? seller : buyer) !== nip ||
    !/^\d{10}$/.test(seller) ||
    !/^\d{10}$/.test(buyer) ||
    seller === buyer ||
    header.seller?.nip !== seller ||
    header.buyer?.identifier?.type !== "Nip" ||
    header.buyer.identifier.value !== buyer ||
    data?.Fa?.RodzajFaktury !== "VAT" ||
    data.Fa.Adnotacje?.P_18A === "1" ||
    data.Fa.Platnosc?.Zaplacono === "1" ||
    data.Fa.Platnosc?.ZaplataCzesciowa ||
    data.Fa.Rozliczenie
  )
    return fail();
  const lines = Array.isArray(data.Fa.FaWiersz) ? data.Fa.FaWiersz : [data.Fa.FaWiersz];
  if (
    lines.some(
      (l: Record<string, string>) =>
        !l ||
        !["23", "8", "5", "0", "zw"].includes(l.P_12) ||
        !(Number(l.P_8B) > 0) ||
        !l.P_7 ||
        Number(l.P_11) < 0,
    ) ||
    data.Podmiot1.Adres?.KodKraju !== "PL" ||
    data.Podmiot2.Adres?.KodKraju !== "PL"
  )
    return fail();
  const row = parseFa3IncomingInvoice(xml, header.ksefNumber);
  const same = (a: number, b?: number) =>
    typeof b === "number" && Number.isFinite(b) && Math.round(a * 100) === Math.round(b * 100);
  if (
    row.number !== header.invoiceNumber ||
    row.issueDate !== header.issueDate ||
    row.currency !== header.currency ||
    row.currency !== "PLN" ||
    row.seller.nip !== seller ||
    !same(row.totalNet, header.netAmount) ||
    !same(row.totalVat, header.vatAmount) ||
    !same(row.totalGross, header.grossAmount) ||
    !same(row.totalNet + row.totalVat, row.totalGross) ||
    row.totalGross <= 0 ||
    row.totalGross >= 100000000 ||
    !row.lines.length ||
    row.lines.length !== lines.length ||
    !same(
      row.lines.reduce(
        (a, l) =>
          a +
          Math.round(
            (Math.round(l.quantity * l.netPrice * 100) / 100) * (l.vatRate === "zw" ? 0 : Number(l.vatRate)),
          ) /
            100,
        0,
      ),
      row.totalVat,
    ) ||
    !same(
      row.lines.reduce((a, l) => a + Math.round(l.quantity * l.netPrice * 100) / 100, 0),
      row.totalNet,
    )
  )
    return fail();
  const customer = data.Podmiot2.DaneIdentyfikacyjne.Nazwa,
    address = data.Podmiot2.Adres;
  if (
    sale &&
    (typeof customer !== "string" ||
      !customer.trim() ||
      address?.KodKraju !== "PL" ||
      typeof address?.AdresL1 !== "string")
  )
    return fail();
  const party = sale
    ? {
        nip: buyer,
        name: customer,
        address: {
          street: address.AdresL1,
          postal: "",
          city: typeof address.AdresL2 === "string" ? address.AdresL2 : "",
          country: "PL",
        },
      }
    : row.seller;
  return { row, party };
}
