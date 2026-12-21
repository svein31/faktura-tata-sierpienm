"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, ArrowUpRight, FileCheck2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FilingGateway } from "@/components/assistant/filing-gateway";
import { warsawDate } from "@/lib/scheduling";
import { formatMoney } from "@/lib/format";
import { statement, type Book, type Scenario } from "@/lib/tax/statement";
import {differences} from "@/lib/tax/cross-check";
import {compareDra} from "@/lib/tax/review";
import { annualJobWarning } from "@/lib/tax/employment";
import { exemptDraNotice, draBlock, draTitles, draXml } from "@/lib/tax/dra";
import { annualXml, pitForms } from "@/lib/tax/pit-annual";

type Props = { book: Book; scenario: Scenario; companyId: string };
const link = "inline-flex items-center gap-1 font-medium text-primary hover:underline";
const grid = "grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3";
const muted = "text-sm text-muted-foreground";
const money = (n: number) => formatMoney(n, "PLN");
const zus = "https://www.zus.pl/ezus/logowanie?jezyk=pl";
const office = "https://www.podatki.gov.pl/twoj-e-pit/";
const snapshot = (b: Book) =>
  JSON.stringify([b.company, b.nip, b.period, b.entries, b.scans,b.registers,b.employment?.revision, b.sheet.status, b.sheet.params]);
function Field({
  label,
  name,
  type = "text",
  max = 36,
  optional = false,
  numeric = false,
  hint,
}: {
  label: string;
  name: string;
  type?: string;
  max?: number;
  optional?: boolean;
  numeric?: boolean;
  hint?: string;
}) {
  return (
    <label className="block min-w-0 space-y-1">
      <span>
        {label}
        {optional ? " (opcjonalnie)" : ""}
      </span>
      <Input
        name={name}
        type={type}
        required={!optional}
        autoComplete="off"
        maxLength={max}
        inputMode={numeric ? "numeric" : undefined}
        placeholder={hint}
      />
    </label>
  );
}
function Schedule({ flat }: { flat: boolean }) {
  return (
    <div className="space-y-2">
      <h4 className="font-semibold">{flat ? "Ryczałt należny" : "Zaliczki miesięczne"}</h4>
      <p className={muted}>
        Przepisz kwoty za poszczególne miesiące w pełnych złotych. Brak kwoty oznacz zerem.{" "}
        {flat ? "Sumę wpłat pobieramy z ustawień powyżej." : "Sprawdzimy zgodność wpłat z sumą w ustawieniach."}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {[
          "Styczeń",
          "Luty",
          "Marzec",
          "Kwiecień",
          "Maj",
          "Czerwiec",
          "Lipiec",
          "Sierpień",
          "Wrzesień",
          "Październik",
          "Listopad",
          "Grudzień",
        ].map((m, i) => (
          <div key={m} className="min-w-0 space-y-1 rounded-lg bg-muted/40 p-3">
            <strong>{m}</strong>
            <div className="flex gap-2">
              <Field name={"due" + i} label="Należne" numeric max={8} />
              {!flat && <Field name={"paid" + i} label="Wpłacone" numeric max={8} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
function DocumentForm({ book, scenario: s, companyId, pit }: { pit: boolean } & Props) {
  const [confirmed, confirm] = useState(false);
  const [actual,enter]=useState(["","",""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  if (s.mode === "cit") return null;
  const period = book.period;
  const today = warsawDate();
  const [form, variant] = pitForms[s.mode];
  const name = pit ? form : "ZUS DRA";
  const flat = s.mode === "ryczalt";
  const data = statement(book, s);
  const r = data.result;
  const difference=!pit&&r?compareDra([r.zusSocialTotal-r.zusLabourFund,r.zusLabourFund,r.zusHealth],actual):null;
  const saved=book.registers?.[flat?"EWP":"PKPIR"];
  const conflict=saved&&differences(saved,data,s).issues.length;
  const block =
    (pit&&s.mode==="skala"&&book.employment?.yearHasJob?annualJobWarning:"") ||
    (conflict?"Uzgodnij ewidencję z prognozą i odśwież dane przed pobraniem XML.":"") ||
    (period.startsWith("2027-") && "Prognoza na 2027 r. Eksport XML " + name + " za ten rok jest niedostępny.") ||
    (pit
      ? period !== "2026-12"
        ? "Wybierz grudzień 2026, aby sprawdzić pełny rok."
        : s.loss || (flat && s.rate === 2)
          ? "Ten wariant rozlicz w serwisie MF."
          : ""
      : draBlock(period, s,book.employment) || (data.exemptMonths.includes(period) && exemptDraNotice)) ||
    (period >= today.slice(0, 7)
      ? pit
        ? "Podgląd za 2026 r. Eksport XML będzie dostępny po zakończeniu roku."
        : "Wybierz zakończony miesiąc, aby pobrać DRA."
      : "") ||
    data.issues[0] ||
    (book.scans ? "Dokończ przetwarzanie skanów w skrzynce OCR." : "");
  const title = draTitles[s.scheme as keyof typeof draTitles];
  const totals: [string, number][] = !r
    ? []
    : pit
      ? [
          ["Przychód", r.revenueYtd],
          ["Podstawa PIT", r.pitBase],
          ["Podatek za okres", r.pitTaxYtd],
          ["Wpłacono", s.advances],
          [r.pitTaxYtd >= s.advances ? "Do zapłaty" : "Nadpłata", Math.abs(r.pitTaxYtd - s.advances)],
        ]
      : [
          ["Społeczne", r.zusSocialTotal - r.zusLabourFund],
          ["FP i FS", r.zusLabourFund],
          ["Zdrowotna", r.zusHealth],
          ["Łącznie", r.zusTotal],
        ];
  async function download(formElement: HTMLFormElement) {
    if (active.current || block || difference || !confirmed) return;
    const controller = (active.current = new AbortController());
    const values = new FormData(formElement);
    const get = (name: string) => String(values.get(name) ?? "").trim();
    const monthly = (key: string) => Array.from({ length: 12 }, (_, i) => get(key + i));
    setBusy(true);
    setError("");
    setDone(false);
    try {
      const inputs = {
        person: { first: get("first"), last: get("last"), birth: get("birth") },
        book,
        scenario: s,
        confirmed,
        today: warsawDate(),
      };
      const xml = pit
        ? annualXml(inputs, {
            office: get("office"),
            province: get("province"),
            county: get("county"),
            municipality: get("municipality"),
            street: get("street"),
            house: get("house"),
            unit: get("unit"),
            city: get("city"),
            postal: get("postal"),
            due: monthly("due"),
            paid: monthly("paid"),
          })
        : draXml(inputs, {
            shortName: get("shortName"),
            title: get("title"),
            pesel: get("pesel"),
            regon: get("regon"),
          });
      const q = new URLSearchParams({ companyId, month: period, mode: "skala", view: "book" });
      const res = await fetch("/api/tax-estimate?" + q, { cache: "no-store", signal: controller.signal });
      if (!res.ok) throw Error("Nie udało się potwierdzić dostępu do danych. Spróbuj ponownie.");
      if (snapshot(await res.json()) !== snapshot(book))
        throw Error("Dane firmy, dokumenty lub stawki zmieniły się. Odśwież stronę i sprawdź kwoty ponownie.");
      if (controller.signal.aborted) return;
      const a = document.createElement("a");
      a.download = pit ? form + "-2026.xml" : "ZUS-DRA-" + period + ".xml";
      const url = URL.createObjectURL(new Blob([xml], { type: "application/xml;charset=UTF-8" }));
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 20000);
      setDone(true);
      formElement.reset();
      confirm(false);
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e instanceof Error ? e.message : "Błąd eksportu. Spróbuj ponownie.");
        confirm(false);
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div className="space-y-4 border-t pt-4">
      <div>
        <h3 className="font-semibold">
          {name} {period.startsWith("2027-") ? "· prognoza" : pit ? "(" + variant + ") " + (flat ? "" : "z PIT/B (23)") : "· KEDU 5.7"}
        </h3>
        <p className={muted}>
          {book.company} · NIP {book.nip || "do uzupełnienia"} · {pit ? "od stycznia do " : ""}
          {period}
        </p>
      </div>
      {!!totals.length && <dl className="grid gap-3 rounded-xl bg-muted/50 p-3 sm:grid-cols-2 lg:grid-cols-4">
        {totals.map(([title, n]) => (
          <div key={title} className="min-w-0">
            <dt className={muted}>{title}</dt>
            <dd className="break-words font-semibold tabular-nums">{money(n)}</dd>
          </div>
        ))}
      </dl>}
      {!pit&&r&&<details className="space-y-3">
        <summary className="cursor-pointer font-medium">Porównaj z kwotami z ePłatnika</summary>
        <p>Wpisz kwoty za ten sam miesiąc. Różnice pokazują kwotę z ePłatnika pomniejszoną o prognozę. Aby zrezygnować z porównania, wyczyść wszystkie trzy pola.</p>
        <div className={grid}>{actual.map((value,i)=><label key={i}>{totals[i][0]} z ePłatnika (zł)<Input inputMode="decimal" autoComplete="off" disabled={busy} value={value} onChange={e=>{confirm(false);enter(actual.map((v,j)=>i===j?e.target.value:v))}}/></label>)}</div>
        {difference===""&&<p role="status">Wszystkie trzy kwoty są zgodne.</p>}
      </details>}
      <p>
        {pit
          ? "Pierwsze zeznanie indywidualne. Tylko jedna polska JDG, pełny rok, rozliczenia miesięczne, bez innych dochodów, ulg i zmian remanentu. " +
            (flat ? "Jedna stawka dla całej działalności." : "Składki społeczne odliczane poza kosztami.")
          : "Pierwsza deklaracja (01) za pełny miesiąc, tylko za siebie. Sprawdź chorobowe, fundusze, stopę wypadkową oraz podstawę zdrowotnej. Pracowników, zasiłki, przerwy i korekty rozlicz w ePłatniku."}
      </p>
      {!pit&&book.employment?.employed ? <p className="rounded-lg border p-3">Etat nie zmienia automatycznie kodu tytułu JDG. Sprawdź kod ze zgłoszenia i okresy w eZUS. {title && "Kod dla wybranego wariantu bez emerytury i niepełnosprawności to "+title+"."}</p> : null}
      {difference && <p role="status" className="rounded-lg border p-3 text-finance-warning">Porównanie z ePłatnikiem · {difference}. Wyjaśnij różnice przed pobraniem XML.</p>}
      {block ? (
        <p role="status" className="rounded-lg border p-3">
          {block}
        </p>
      ) : (
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void download(e.currentTarget);
          }}
          onInput={(e) => {
            if ((e.target as HTMLInputElement).name !== "confirm") confirm(false);
            setDone(false);
            setError("");
          }}
        >
          <fieldset className="min-w-0 space-y-4" disabled={busy}>
            <legend className="font-semibold">Dane {pit ? "podatnika" : "płatnika"}</legend>
            <p className={muted}>
              Pola tego formularza służą wyłącznie do przygotowania XML na tym urządzeniu. Plik zawiera dane
              osobowe. Zachowaj go w bezpiecznym miejscu.
            </p>
            <div className={grid}>
              <Field label="Pierwsze imię" name="first" max={22} />
              <Field label="Nazwisko" name="last" max={31} />
              <Field label="Data urodzenia" name="birth" type="date" />
              {pit ? (
                <>
                  <Field name="office" label="Kod urzędu skarbowego" numeric max={4} hint="4 cyfry" />
                  {s.mode !== "liniowy" && (
                    <>
                      <Field name="province" label="Województwo" />
                      <Field name="county" label="Powiat" />
                      <Field name="municipality" label="Gmina" />
                      <Field name="city" label="Miejscowość" />
                      <Field name="postal" label="Kod pocztowy" max={6} hint="00-000" />
                      <Field name="street" label="Ulica" optional max={65} />
                      <Field name="house" label="Nr domu" max={9} />
                      <Field name="unit" label="Nr lokalu" optional max={9} />
                    </>
                  )}
                </>
              ) : (
                <>
                  <Field label="Nazwa skrócona z ZUS" name="shortName" max={31} />
                  <Field label="REGON" name="regon" numeric max={9} />
                  <Field label="PESEL" name="pesel" numeric max={11} />
                  <Field label="Kod tytułu ubezpieczenia" name="title" numeric hint={title} max={6} />
                </>
              )}
            </div>
            {pit && <Schedule flat={flat} />}
            <a
              className={link}
              href={
                pit
                  ? "https://www.gov.pl/web/finanse/" + form.toLowerCase()
                  : "https://www.zus.pl/pl/wzory-formularzy/firmy/dokumenty-zgloszeniowe-i-rozliczeniowe"
              }
              target="_blank"
              rel="noopener noreferrer"
            >
              Wzór i pouczenia {name}
              <ArrowUpRight size={16} />
            </a>
            <label className="flex items-start gap-3">
              <input
                className="mt-1 h-4 w-4 shrink-0"
                name="confirm"
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
              />
              <span>
                Potwierdzam zakres rozliczenia i znajomość pouczeń. Dane, składki, kwoty i wpłaty są kompletne i
                zgodne z ewidencją. Nie rozliczam żadnej pozycji dwukrotnie.
              </span>
            </label>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={!confirmed || busy || !!difference}>
              <Download size={16} />
              {busy ? "Sprawdzam dane…" : "Pobierz " + name + " XML"}
            </Button>
            {done && (
              <p role="status" className="text-finance-positive">
                Przygotowano plik. Nie wysłano deklaracji.{" "}
                {pit
                  ? "Porównaj wartości z formularzem MF przed podpisem."
                  : "Zaimportuj XML do programu Płatnik i uruchom weryfikację przed podpisem."}
              </p>
            )}
          </fieldset>
        </form>
      )}
      <a className={link} href={pit ? office : zus} target="_blank" rel="noopener noreferrer">
        {pit ? "Otwórz Twój e-PIT" : "Przejdź do eZUS"}
        <ArrowUpRight size={16} />
      </a>
    </div>
  );
}
export function TaxDocuments(props: Props) {
  const [tab, setTab] = useState("");
  return (
    <section id="tax-forms" tabIndex={-1} className="min-w-0 scroll-mt-24 space-y-3 rounded-xl border bg-card p-4">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <FileCheck2 size={19} className="text-primary" />
        Dokumenty do sprawdzenia
      </h2>
      <p className={muted}>Wybierz dokument. Pobranie XML nie podpisuje go ani nie wysyła.</p>
      <div className="flex flex-wrap items-center gap-2">
        <a className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 font-medium text-primary hover:bg-muted"
          href="/tax-estimate?ezus=podglad" target="_blank" rel="noopener noreferrer">
          Saldo eZUS · tylko odczyt <ArrowUpRight size={16} />
        </a>
        {["ZUS DRA", "PIT roczny"].map((label) => (
          <Button
            key={label}
            type="button"
            aria-expanded={tab === label}
            variant={tab === label ? "primary" : "outline"}
            onClick={() => setTab(tab === label ? "" : label)}
          >
            {label}
          </Button>
        ))}
        <Link className={link + " p-2"} href={"/jpk?month=" + props.book.period}>
          JPK VAT <ArrowUpRight size={16} />
        </Link>
      </div>
      {tab && <DocumentForm key={tab + props.book.employment?.revision + JSON.stringify(props.scenario)} {...props} pit={tab === "PIT roczny"} />}
      <details>
        <summary className="cursor-pointer font-medium">Podpisane dokumenty i potwierdzenia MF</summary>
        <div className="mt-3 space-y-2">
          <FilingGateway key={props.companyId} companyId={props.companyId} />
          <a href={office} target="_blank" rel="noopener noreferrer" className={link}>
            Serwis podatkowy MF ↗
          </a>
        </div>
      </details>
    </section>
  );
}
