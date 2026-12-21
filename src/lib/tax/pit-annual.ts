import { annualJobWarning } from "./employment";
import offices from "../jpk-office-codes.json";
import { amount, checked, header, line, xml, type FilingInputs } from "./filing-data";
import { pitScaleTax } from "./calculator";
import { sumMoney, round2, roundToZloty } from "./money";

export type AnnualFields = {
  office: string;
  province: string;
  county: string;
  municipality: string;
  street: string;
  house: string;
  unit: string;
  city: string;
  postal: string;
  due: string[];
  paid: string[];
};
export const pitForms = {
  skala: ["PIT-36", 32, "2026/10/13/14405", "PIT-36 (32)", "PIT", "3-1E"],
  liniowy: ["PIT-36L", 21, "2026/09/17/14379", "PIT36L (21)", "PPL", "2-0E"],
  ryczalt: ["PIT-28", 28, "2026/09/14/14369", "PIT-28 (28)", "PPE", "1-1E"],
} as const;
const field = (id: number, value: number | string) => xml("P_" + id, value);
const cash = (id: number, value: number) => field(id, amount(value));
function home(a: AnnualFields) {
  if (!/^\d{2}-\d{3}$/.test(a.postal)) throw Error("Kod pocztowy wpisz w formacie 00-000.");
  return (
    '<AdresZamieszkania rodzajAdresu="RAD"><AdresPol><KodKraju>PL</KodKraju>' +
    xml("Wojewodztwo", line(a.province, "Województwo", 36)) +
    xml("Powiat", line(a.county, "Powiat", 36)) +
    xml("Gmina", line(a.municipality, "Gmina", 36)) +
    (a.street.trim() ? xml("Ulica", line(a.street, "Ulica", 65)) : "") +
    xml("NrDomu", line(a.house, "Numer domu", 9)) +
    (a.unit.trim() ? xml("NrLokalu", line(a.unit, "Numer lokalu", 9)) : "") +
    xml("Miejscowosc", line(a.city, "Miejscowość", 56)) +
    xml("KodPocztowy", a.postal) +
    "</AdresPol></AdresZamieszkania>"
  );
}
function attachment(linear: boolean, person: string, revenue: number, cost: number) {
  const result = round2(revenue - cost);
  const group = (start: number) =>
    cash(start, revenue) + cash(start + 1, cost) + cash(start + (result >= 0 ? 2 : 3), Math.abs(result));
  return (
    '<Zalaczniki><Zalacznik_PIT_B xmlns="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2026/08/27/eD/PITB36' +
    (linear ? "X" : "") +
    '/">' +
    '<Naglowek><KodFormularza kodSystemowy="PIT/B (23)" wersjaSchemy="1-0E">PIT/B</KodFormularza><WariantFormularza>23</WariantFormularza></Naglowek>' +
    (linear ? "" : "<Podmiot1>" + person + "</Podmiot1>") +
    "<PozycjeSzczegolowe>" +
    group(7) +
    group(22) +
    group(30) +
    "</PozycjeSzczegolowe></Zalacznik_PIT_B></Zalaczniki>"
  );
}
function months(input: string[]) {
  if (input.length !== 12 || Array.from(input).some((x) => typeof x !== "string" || !/^\d{1,8}$/.test(x)))
    throw Error("Uzupełnij wszystkie miesiące w pełnych złotych. Brak zaliczki wpisz jako 0.");
  return input.map(Number);
}
function advanceSchedule(linear: boolean, due: number[], paid: number[]) {
  const list = due
    .map((v, i) => {
      const first = linear ? 85 : 310,
        offset = i < 6 ? 0 : 18;
      return field(first + offset + i, v) + field(first + offset + i + (i < 6 ? 18 : 21), paid[i]);
    })
    .join("");
  return list + field(linear ? 115 : 340, sumMoney(due)) + field(linear ? 136 : 361, sumMoney(paid));
}
// Positions in PIT-28(28) distinguish business income from private leases, even at the same percentage.
function flatFields(
  rate: number,
  sales: number,
  social: number,
  health: number,
  base: number,
  tax: number,
  paid: number,
  due: number[],
) {
  const index = [3, 5.5, 8.5, 10, 12, 12.5, 14, 15, 17].indexOf(rate);
  if (index < 0 || sales <= 0) throw Error("PIT-28 wymaga przychodu z JDG z jedną obsługiwaną stawką (3–17%).");
  const slot = [1, 2, 4, 5, 6, 8, 9, 10, 11][index];
  const net = round2(sales - social - health);
  const before = round2((base * rate) / 100);
  if (roundToZloty(before) !== tax) throw Error("Sprawdź zaokrąglenie ryczałtu w formularzu MF.");
  return (
    cash(26 + index, sales) +
    cash(35, sales) +
    cash(51 + slot, sales) +
    cash(63, sales) +
    field(75 + slot, "100.00") +
    cash(98, social) +
    cash(100, round2(sales - social)) +
    cash(102, round2(sales - social)) +
    cash(104, social) +
    cash(105, health) +
    cash(107, health) +
    cash(108 + slot, social) +
    cash(121 + index, health) +
    cash(131 + slot, net) +
    cash(144, net) +
    cash(173 + index, net) +
    cash(183, net) +
    field(196 + slot, base) +
    cash(211 + slot, before) +
    cash(224, before) +
    cash(228, before) +
    cash(230, before) +
    field(232, tax) +
    field(235, 3) +
    field(236, paid) +
    (tax >= paid ? field(237, tax - paid) : field(238, paid - tax)) +
    due.map((n, i) => field(239 + i, n)).join("")
  );
}
export function annualXml(o: FilingInputs, a: AnnualFields) {
  const { scenario: s, book } = o;
  if (s.mode==="skala"&&book.employment?.yearHasJob)throw Error(annualJobWarning);
  if (book.period !== "2026-12") throw Error("Roczne zeznanie wymaga pełnego roku. Wybierz grudzień 2026.");
  if (s.loss !== 0 || s.mode === "cit")
    throw Error("Dla innego źródła lub straty z lat ubiegłych skorzystaj z pełnego formularza MF.");
  const { nip, first, last, birth, r } = checked(o);
  if (!offices.includes(a.office)) throw Error("Sprawdź czterocyfrowy kod urzędu skarbowego.");
  const linear = s.mode === "liniowy",
    flat = s.mode === "ryczalt";
  const [name, variant, path, code, kind, schema] = pitForms[s.mode];
  const due = months(a.due),
    paid = flat ? [] : months(a.paid),
    paidTotal = s.advances,
    dueTotal = sumMoney(due);
  if (
    !Number.isSafeInteger(paidTotal) ||
    paidTotal < 0 ||
    paidTotal > 999999999 ||
    (!flat && sumMoney(paid) !== paidTotal)
  )
    throw Error("Suma wpłat musi zgadzać się z wpłaconym podatkiem w ustawieniach rozliczenia.");
  const {
    revenueYtd: sales,
    costsYtd: costs,
    zusSocialDeductedYtd: social,
    zusHealthDeductedYtd: health,
    pitBase: base,
    pitTaxYtd: tax,
  } = r;
  const net = round2(sales - costs),
    income = Math.max(0, net),
    loss = Math.max(0, -net),
    adjusted = round2(Math.max(0, income - social - health));
  const calculated = linear ? round2(base * 0.19) : pitScaleTax(base, true);
  if (!flat && (roundToZloty(adjusted) !== base || roundToZloty(calculated) !== tax))
    throw Error("Rozbieżność z podstawą podatku. Sprawdź dane.");
  const id = (prefix: string) =>
    xml(prefix + "NIP", nip) + xml(prefix + "ImiePierwsze", first) + xml(prefix + "Nazwisko", last);
  const who =
    "<OsobaFizyczna>" +
    id("") +
    '<DataUrodzenia poz="P_' +
    (s.mode === "skala" ? 14 : 10) +
    '">' +
    birth +
    "</DataUrodzenia></OsobaFizyczna>" +
    (linear ? "" : home(a));
  const biz = (n: number) =>
    cash(n, sales) +
    cash(n + 1, costs) +
    cash(n + 2, income) +
    (loss ? cash(n + 3, loss) : "") +
    field(n + 4, dueTotal);
  const settle = (n: number) => (tax >= dueTotal ? field(n, tax - dueTotal) : field(n + 1, dueTotal - tax));
  const balance = (n: number, m: number) =>
    tax >= paidTotal ? cash(n, tax - paidTotal) : cash(m, paidTotal - tax);
  const schedule = flat ? "" : advanceSchedule(linear, due, paid);
  const content = flat
    ? flatFields(s.rate, sales, social, health, base, tax, paidTotal, due)
    : linear
      ? biz(28) +
        cash(40, social) +
        cash(41, health) +
        cash(50, adjusted) +
        cash(67, adjusted) +
        cash(70, adjusted) +
        cash(72, adjusted) +
        field(73, base) +
        cash(74, calculated) +
        cash(78, calculated) +
        cash(80, calculated) +
        field(81, tax) +
        field(82, dueTotal) +
        settle(83) +
        schedule +
        field(137, paidTotal) +
        balance(145, 146) +
        field(178, 1)
      : field(6, 1) +
        biz(87) +
        cash(135, sales) +
        cash(136, costs) +
        cash(137, income) +
        field(138, dueTotal) +
        cash(208, social) +
        cash(232, adjusted) +
        cash(280, adjusted) +
        cash(286, adjusted) +
        cash(290, adjusted) +
        cash(292, adjusted) +
        field(295, base) +
        cash(296, calculated) +
        cash(301, calculated) +
        cash(304, calculated) +
        field(306, tax) +
        field(307, dueTotal) +
        settle(308) +
        schedule +
        field(419, paidTotal) +
        balance(433, 435) +
        field(516, 1);
  const annex = flat ? "" : attachment(linear, id("etd:") + xml("etd:DataUrodzenia", birth), sales, costs);
  return (
    header +
    '<Deklaracja xmlns="http://crd.gov.pl/wzor/' +
    path +
    '/" xmlns:etd="http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/">' +
    '<Naglowek><KodFormularza kodSystemowy="' +
    code +
    '" kodPodatku="' +
    kind +
    '" rodzajZobowiazania="Z" wersjaSchemy="' +
    schema +
    '">' +
    name +
    "</KodFormularza>" +
    xml("WariantFormularza", variant) +
    '<CelZlozenia poz="P_' +
    (s.mode === "skala" ? 10 : 6) +
    '">1</CelZlozenia><Rok>2026</Rok>' +
    xml("KodUrzedu", a.office) +
    "</Naglowek>" +
    '<Podmiot1 rola="Podatnik">' +
    who +
    "</Podmiot1><PozycjeSzczegolowe>" +
    content +
    "</PozycjeSzczegolowe>" +
    (linear ? annex : "") +
    (s.mode === "skala" ? "<Oswiadczenie>1</Oswiadczenie>" : "") +
    "<Pouczenia>1</Pouczenia>" +
    (!linear ? annex : "") +
    "</Deklaracja>"
  );
}
