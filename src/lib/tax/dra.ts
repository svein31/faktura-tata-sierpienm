import { checked, amount, line, header, xml, type FilingInputs } from "./filing-data";
import { round2, sumMoney } from "./money";
export const exemptDraNotice =
  "Zwolnienie ze składki zdrowotnej wymaga wykazania podstawy i zerowej składki. Rozlicz je w ePłatniku.";
export type DraUser = { regon: string; pesel: string; shortName: string; title: string };
export const draTitles = { full: "051000", preferential: "057000", ulga_na_start: "054000" };
export function draBlock(period: string, s: FilingInputs["scenario"], job?: FilingInputs["book"]["employment"]) {
  if (s.editingJob) return "Zakończ edycję historii etatu.";
  if (job?.employed && (job.employed !== job.days || job.multiple))
    return "Zmiana w trakcie miesiąca lub kilka okresów etatu. Sprawdź prognozę i przygotuj deklarację w ePłatniku.";
  if (!period.startsWith("2026-")) return "Obsługiwane są rozliczenia miesięczne z 2026 r.";
  if (period === "2026-04")
    return "Rozliczenie kwietnia może wymagać rocznego rozliczenia składki zdrowotnej w bloku XII. Przygotuj je w ePłatniku.";
  if (s.holiday || !Object.hasOwn(draTitles, s.scheme))
    return "Ten wariant ubezpieczeń wymaga rozliczenia bezpośrednio w ePłatniku.";
  return "";
}
function identifiers(user: DraUser, birth: string) {
  const { pesel, regon } = user;
  const mod = (v: string, w: number[], m: number) => w.reduce((s, n, i) => s + n * Number(v[i]), 0) % m;
  if (
    !/^\d{9}$/.test(regon) ||
    /^0+$/.test(regon) ||
    mod(regon, [8, 9, 2, 3, 4, 5, 6, 7], 11) % 10 !== Number(regon[8])
  )
    throw Error("Sprawdź dziewięciocyfrowy REGON.");
  const expected =
    birth.slice(2, 4) +
    String(Number(birth.slice(5, 7)) + (birth >= "2000" ? 20 : 0)).padStart(2, "0") +
    birth.slice(8);
  if (
    !/^\d{11}$/.test(pesel) ||
    !pesel.startsWith(expected) ||
    mod(pesel, [1, 3, 7, 9, 1, 3, 7, 9, 1, 3, 1], 10) !== 0
  )
    throw Error("Sprawdź PESEL i zgodność daty urodzenia.");
}
export function draXml(o: FilingInputs, user: DraUser) {
  const { book, scenario: s, today } = o;
  const block = draBlock(book.period, s, book.employment);
  if (block) throw Error(block);
  const { nip, first, last, birth, data, r } = checked(o);
  if (data.exemptMonths.includes(book.period)) throw Error(exemptDraNotice);
  identifiers(user, birth);
  const title = draTitles[s.scheme as keyof typeof draTitles];
  if (user.title.replaceAll(" ", "") !== title)
    throw Error("Kod tytułu musi odpowiadać wybranemu wariantowi i zgłoszeniu ZUS.");
  const short = line(user.shortName.toUpperCase(), "Nazwa skrócona", 31);
  if (s.accident <= 0 || s.accident > 100 || round2(s.accident) !== s.accident)
    throw Error("Sprawdź stopę wypadkową.");
  const totalER = sumMoney([r.zusPension, r.zusDisability]),
    totalCW = sumMoney([r.zusSickness, r.zusAccident]),
    social = sumMoney([totalER, totalCW]);
  const fund = r.zusLabourFund,
    health = r.zusHealth,
    hb = r.zusHealthBase,
    sb = r.zusSocialBase;
  if (!health || sumMoney([social, fund, health]) !== r.zusTotal) throw Error("Niezgodna suma składek.");
  const p = (n: number, v: string | number) => xml("p" + n, v);
  // EWD 2.27, załącznik 1. Pomijamy pola niewypełniane i statusy nadawane przez ZUS.
  const section = (vals: Record<number, number>) =>
    Object.entries(vals)
      .filter(([, v]) => v !== 0)
      .map(([k, v]) => p(Number(k), amount(v)))
      .join("");
  const er = { 1: r.zusPension, 2: r.zusDisability, 3: totalER, 4: r.zusPension, 5: r.zusDisability, 6: totalER };
  const cw = {
    19: r.zusSickness,
    20: r.zusAccident,
    21: totalCW,
    22: r.zusSickness,
    23: r.zusAccident,
    24: totalCW,
  };
  const healthFields =
    s.mode === "ryczalt"
      ? p(12, "true") +
        p(13, amount(data.healthRevenue ?? Math.max(0, round2(r.revenueYtd - data.socialPaid)))) +
        p(16, amount(hb)) +
        p(17, amount(health))
      : s.mode === "skala"
        ? p(1, "true") + p(2, amount(data.previousMonthIncome)) + p(3, amount(hb)) + p(4, amount(health))
        : p(5, "true") + p(6, amount(data.previousMonthIncome)) + p(7, amount(hb)) + p(8, amount(health));
  const ns = "http://www.zus.pl/2026/KEDU_5_7";
  return (
    header +
    '<KEDU xmlns="' +
    ns +
    '" wersja_schematu="1">' +
    "<naglowek.KEDU><program><producent>FakturaProsto</producent><symbol>FakturaProsto</symbol><wersja>1.0</wersja></program>" +
    xml("data_utworzenia_KEDU", today) +
    "</naglowek.KEDU>" +
    '<ZUSDRA id_dokumentu="1"><I><p1>6</p1><p2><p1>01</p1>' +
    p(2, book.period) +
    "</p2></I>" +
    "<II>" +
    p(1, nip) +
    p(2, user.regon) +
    p(3, user.pesel) +
    p(6, short) +
    p(7, last.toUpperCase()) +
    p(8, first.toUpperCase()) +
    p(9, birth) +
    "</II>" +
    "<III>" +
    p(1, 1) +
    (sb ? p(3, amount(s.accident)) : "") +
    "</III>" +
    (sb ? "<IV>" + section({ ...er, ...cw, 37: social }) + "</IV>" : "") +
    "<VI>" +
    section({ 2: health, 5: health, 7: health }) +
    "</VI>" +
    (fund ? "<VII>" + section({ 1: fund, 3: fund }) + "</VII>" : "") +
    "<IX>" +
    section({ 2: r.zusTotal }) +
    "</IX>" +
    "<X><p1>" +
    p(1, title.slice(0, 4)) +
    p(2, 0) +
    p(3, 0) +
    "</p1>" +
    p(2, amount(sb)) +
    p(3, amount(r.zusSickness ? sb : 0)) +
    p(4, amount(sb)) +
    p(5, amount(hb)) +
    "</X>" +
    "<XI>" +
    healthFields +
    "</XI><XIII>" +
    p(1, today) +
    "</XIII></ZUSDRA></KEDU>"
  );
}
