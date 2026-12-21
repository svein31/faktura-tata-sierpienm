"use client";
import { taxDestination } from "@/lib/tax/navigation";
import {EmploymentPanel} from "@/components/accountant/employment-panel";
import {CheckPanel} from "@/components/accountant/check-panel";
import {IncomeRegister} from "@/components/accountant/income-register";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { needsReview, TaxOverview } from "@/components/accountant/tax-overview";
import { adjacentPeriod, EARLIEST_PARAMS_YEAR, LATEST_PARAMS_YEAR, isForecastPeriod } from "@/lib/tax/constants";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { EzusPreview } from "@/components/accountant/ezus-preview";
import { warsawDate } from "@/lib/scheduling";
import { TaxDocuments } from "@/components/accountant/tax-documents";
import Link from "next/link";
import {useSessionUser} from "@/lib/session-context";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "@/lib/store";
import { PageHeader } from "@/components/page-header";
import { Input, Select } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import { csvCell } from "@/lib/accountant-summary";
import { defaults, pitDraft, rates, statement, type Book, type Scenario } from "@/lib/tax/statement";
import { parsePayments, paymentTemplate, emptyPayments, type Paid } from "@/lib/tax/payments";
import { sumMoney } from "@/lib/tax/money";

const money = (n: number) => formatMoney(n, "PLN");
const link = "font-medium text-primary underline-offset-4 hover:underline";
const section = "min-w-0 space-y-3 rounded-xl border bg-card p-4";
const grid = "grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3";
const muted = "text-sm text-muted-foreground";

const statusLabel = {
  pending: "Do akceptacji",
  rejected: "Odrzucony",
  accepted: "Zatwierdzony",
  duplicate: "Duplikat",
  conflict: "Rozbieżność",
};

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function downloadPit(book: Book, s: Scenario) {
  const { form, rows } = pitDraft(book, s);
  const csv = rows
    .map((row) =>
      row.map((cell) => (typeof cell === "number" ? cell.toFixed(2).replace(".", ",") : csvCell(cell))).join(";"),
    )
    .join("\r\n");
  download(form + "-" + book.period + "-szkic.csv", csv);
}
function Amount({
  label,
  value,
  onChange,
  placeholder,
  negative = false,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  negative?: boolean;
}) {
  return (
    <label className="block min-w-0 text-sm">
      {label}
      <Input
        className="mt-1"
        type="number"
        step="0.01"
        min={negative ? -1e10 : 0}
        max={1e10}
        placeholder={placeholder}
        value={value ?? ""}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          if (e.target.value === "") onChange(null);
          else if (e.currentTarget.validity.valid) onChange(Number(e.target.value));
        }}
      />
    </label>
  );
}
function Check({ label, value, set }: { label: string; value: boolean; set: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 py-1 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-primary"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {label}
    </label>
  );
}

function Payments({ period, paid, update }: { period: string; paid: Paid[]; update: (p: Paid[]) => void }) {
  const [preview, setPreview] = useState<ReturnType<typeof parsePayments> | null>(null);
  const [message, setMessage] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const count = Number(period.slice(5));
  const totals = (payments: Paid[]) =>
    money(sumMoney(payments.slice(0, count).map((m) => m.social + m.health + m.fund)));
  async function read(file: File) {
    setPreview(null);
    setMessage("");
    try {
      if (file.size > 500000) throw new Error("Wybierz CSV do 500 kB.");
      const bytes = await file.arrayBuffer();
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        text = new TextDecoder("windows-1250").decode(bytes);
      }
      setPreview(parsePayments(text, period));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Sprawdź plik.");
    }
  }
  return (
    <details id="tax-paid" className={section + " scroll-mt-24"}>
      <summary className="cursor-pointer font-semibold">Wpłaty ZUS · {totals(paid)}</summary>
      <p className={muted}>
        W eZUS wybierz konto płatnika i sprawdź podział wpłat. Wczytaj CSV lub wpisz kwoty według daty zapłaty. Użyj
        wyłącznie własnych składek z działalności, których jeszcze nie ujęto w kosztach. Pomiń pracowników, odsetki i
        zwroty.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <a className={link} href="https://www.zus.pl/ezus/logowanie?jezyk=pl" target="_blank" rel="noopener noreferrer">
          Otwórz eZUS ↗
        </a>
        <Button variant="outline" onClick={() => download("wplaty-ZUS.csv", paymentTemplate)}>
          Pobierz wzór CSV
        </Button>
        <input
          ref={inputRef}
          aria-label="CSV z wpłatami"
          type="file"
          accept=".csv,.tsv,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void read(file);
          }}
        />
        <Button variant="secondary" onClick={() => inputRef.current?.click()}>
          Wczytaj wpłaty
        </Button>
      </div>
      <p className={muted}>
        Kolumny „Data wpłaty”, „FUS”, „FUZ” i opcjonalnie „FP i FS”. Daty RRRR-MM-DD lub DD.MM.RRRR. Plik pozostaje w
        przeglądarce. Po zmianie firmy, miesiąca lub opuszczeniu strony wczytaj dane ponownie.
      </p>
      {message && <p role="status">{message}</p>}
      {preview && (
        <div className="space-y-2 rounded-lg border p-3">
          <p>
            Wpłaty w okresie · {preview.count} za {totals(preview.paid)}. Poza okresem · {preview.skipped}.
          </p>
          <p>
            {(["social", "health", "fund"] as const)
              .map((key, i) => ["FUS", "FUZ", "FP/FS"][i] + " " + money(sumMoney(preview.paid.map((m) => m[key]))))
              .join(" · ")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                update(preview.paid);
                setMessage("Zastosowano wpłaty. Sprawdź miesiące poniżej.");
                setPreview(null);
              }}
            >
              Zastąp wpłaty z tabeli
            </Button>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Anuluj
            </Button>
          </div>
        </div>
      )}
      {paid.slice(0, count).map((m, index) => (
        <div className="grid items-end gap-2 border-t pt-2 sm:grid-cols-[5rem_1fr_1fr_1fr]" key={index}>
          <strong className="pb-2">{period.slice(0, 5) + String(index + 1).padStart(2, "0")}</strong>
          {(["social", "health", "fund"] as const).map((key, i) => (
            <Amount
              key={key}
              label={["Społeczne", "Zdrowotne", "FP i FS"][i]}
              value={m[key]}
              onChange={(v) => {
                setMessage("");
                update(paid.map((item, k) => (k === index ? { ...item, [key]: v ?? 0 } : item)));
              }}
            />
          ))}
        </div>
      ))}
      <Button
        variant="outline"
        onClick={() => {
          update(emptyPayments());
          setPreview(null);
          setMessage("Wyczyszczono wpłaty w kalkulatorze.");
        }}
      >
        Wyczyść tabelę
      </Button>
    </details>
  );
}

export default function TaxEstimatePage() {
  return <Suspense fallback={<p role="status">Wczytuję widok…</p>}><TaxView /></Suspense>;
}

function TaxView() {
  const params = useSearchParams();
  return params.get("ezus") === "podglad" ? <EzusPreview /> : <Estimate />;
}

function Estimate() {
  const uid=useSessionUser().id;
  const companyId = useAppStore((s) => s.selectedCompanyId);
  const [period, setPeriod] = useState("");
  const [current, setCurrent] = useState("");
  const dirty = useRef(false);
  const editingJob = useRef(false);
  const [basis,setBasis]=useState<{company:string;scheme:Scenario["scheme"]}|null>(null);
  const closed = adjacentPeriod(current, -1);
  const prev = adjacentPeriod(period, -1);
  const next = adjacentPeriod(period, 1);
  function allowReset() {
    if ((dirty.current || editingJob.current) && !window.confirm("Zmiana wyczyści niezapisane dane z widoku. Zapisana historia etatu pozostanie. Kontynuować?")) return false;
    editingJob.current = false;
    dirty.current = false;
    return true;
  }
  // Keep the visible period on refresh. Only the month and form go into the
  // address, never the entered amounts or dates of employment.
  function rememberView(month: string, form: Scenario["mode"]) {
    if (!isForecastPeriod(month)) return;
    const params = new URLSearchParams({ month, mode: form });
    window.history.replaceState(null, "", taxDestination(params));
  }
  function selectPeriod(target: string | null) {
    if (target !== null && target !== period && allowReset()) {
      setPeriod(target);
      rememberView(target, mode);
    }
  }
  const [mode, setMode] = useState<Scenario["mode"]>("skala");
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const requested = q.get("month") || "";
    dirty.current = false;
    editingJob.current = false;
    setCurrent(warsawDate().slice(0, 7));
    setPeriod(requested || warsawDate().slice(0, 7));
    let tax=q.get("mode");
    if(!tax)try{tax=JSON.parse(localStorage.getItem("fp:setup:"+uid+":"+companyId)||"{}").tax}catch{}
    setMode("skala");
    if (tax === "cit" || tax === "liniowy" || tax === "ryczalt" || tax === "skala") setMode(tax);
  }, [companyId,uid]);
  return (
    <div className="min-w-0 space-y-4 text-sm">
      <PageHeader
        title="Prognoza podatków B2B"
        description="Prognoza na podstawie sprzedaży i zatwierdzonych kosztów od początku roku."
      />
      <Card className="grid items-end gap-3 p-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_auto]">
        <div className="min-w-0 space-y-1">
          <label htmlFor="tax-period">Miesiąc</label>
          <div className="flex items-center gap-1">
            <Button size="icon" className="h-10 shrink-0" variant="outline" aria-label="Poprzedni miesiąc"
              disabled={!prev} onClick={() => selectPeriod(prev)}><ChevronLeft size={17} /></Button>
            <Input id="tax-period" type="month" min={EARLIEST_PARAMS_YEAR + "-01"} max={LATEST_PARAMS_YEAR + "-12"}
              value={period} onChange={(e) => selectPeriod(e.target.value)} />
            <Button size="icon" className="h-10 shrink-0" variant="outline" aria-label="Następny miesiąc"
              disabled={!next} onClick={() => selectPeriod(next)}><ChevronRight size={17} /></Button>
          </div>
        </div>
        <label className="min-w-0 space-y-1">
          Opodatkowanie
          <Select value={mode} onChange={(e) => {
            const target = e.target.value as Scenario["mode"];
            if (((mode === "cit") === (target === "cit") && (mode === "ryczalt") === (target === "ryczalt")) || allowReset()) {
              setMode(target);
              rememberView(period, target);
            }
          }}>
            <option value="skala">JDG — skala</option>
            <option value="liniowy">JDG — liniowy 19%</option>
            <option value="ryczalt">JDG — ryczałt</option>
            <option value="cit">Spółka — klasyczny CIT</option>
          </Select>
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-1">
          <Button variant="subtle" aria-label="Bieżący miesiąc" disabled={period === current || !isForecastPeriod(current)}
            onClick={() => selectPeriod(current)}>Teraz</Button>
          {mode !== "cit" && current > "2026-12" ? (
            <Button variant="outline" disabled={period === "2026-12"}
              onClick={() => selectPeriod("2026-12")}>PIT · grudzień 2026</Button>
          ) : (
            <Button variant="outline" disabled={!closed || period === closed}
              onClick={() => selectPeriod(closed)}>Ostatni pełny miesiąc</Button>
          )}
        </div>
      </Card>
      {!companyId ? (
        <p>Wybierz firmę w górnym pasku.</p>
      ) : !isForecastPeriod(period) ? (
        <p role="alert">Wybierz miesiąc z lat {EARLIEST_PARAMS_YEAR}–{LATEST_PARAMS_YEAR}.</p>
      ) : (
        <div className="min-w-0 space-y-4" onChangeCapture={(event) => { if(!(event.target as Element).closest("#etat fieldset")) dirty.current = true; }}>
          <Report
            scheme={basis?.company===companyId?basis.scheme:"full"}
            keepScheme={scheme=>setBasis({company:companyId,scheme})}
            markEdited={(editing) => { if(editing===undefined)dirty.current = true; else editingJob.current=editing; }}
            key={companyId + period + (mode === "cit" ? "cit" : "jdg")}
            companyId={companyId}
            period={period}
            mode={mode}
          />
        </div>
      )}
    </div>
  );
}

function Report({ companyId, period, mode, markEdited,scheme,keepScheme }: { scheme: Scenario["scheme"];keepScheme:(value:Scenario["scheme"])=>void;markEdited: (editing?:boolean) => void; companyId: string; period: string; mode: Scenario["mode"] }) {
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [settings, setSettings] = useState(()=>({...defaults(),scheme}));
  const [confirmation, setConfirmation] = useState("");
  const docsRef = useRef<HTMLDetailsElement>(null);
  const [filter, setFilter] = useState("cost");
  const [limit, setLimit] = useState(30);
  const cit = mode === "cit",
    flat = mode === "ryczalt";
  const s = useMemo(() => ({ ...settings, mode }), [settings, mode]);
  const data = useMemo(() => (book ? statement(book, s) : null), [book, s]);
  const change = (patch: Partial<Scenario>) => {
    if(patch.scheme)keepScheme(patch.scheme);
    markEdited(patch.editingJob);
    setConfirmation("");
    setSettings((prev) => ({ ...prev, ...patch }));
  };
  function refresh() {
    if(settings.editingJob && !window.confirm("Odświeżenie wyczyści niezapisane zmiany etatu. Kontynuować?"))return;
    markEdited(false);
    setBook(null);
    setError("");
    setConfirmation("");
    setSettings(prev => ({ ...prev, overrides: {}, editingJob:false, resumedSickness:undefined,combinedFund:undefined }));
    setRevision((n) => n + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    const q = new URLSearchParams({ companyId, month: period, mode: cit ? "cit" : "skala", view: "book" });
    fetch("/api/tax-estimate?" + q, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Nie udało się pobrać danych.");
        if (!controller.signal.aborted) setBook(body);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [companyId, period, cit, revision]);
  if (error)
    return (
      <div role="alert" className="space-y-2">
        <p>{error}</p>
        <Button variant="outline" onClick={refresh}>
          Spróbuj ponownie
        </Button>
      </div>
    );
  if (!data || !book) return <p role="status">Pobieram dokumenty i sprawdzam stawki…</p>;
  const r = data.result;
  const rows = data.documents.filter(
    (d) =>
      filter === "all" ||
      (filter === "sale" && d.sale) ||
      (filter === "cost" && !d.sale) ||
      (filter === "review" && needsReview(d)),
  );
  function showDocuments(review: boolean) {
    setFilter(review ? "review" : "all");
    setLimit(30);
    const list = docsRef.current;
    if (!list) return;
    list.open = true;
    list.querySelector("summary")?.focus({ preventScroll: true });
    list.scrollIntoView({ block: "start" });
  }
  const year = period.slice(0, 4);
  const sheet = book.sheet;
  const form = flat ? "PIT-28" : mode === "skala" ? "PIT-36" : "PIT-36L";
  const insured = !["ulga_na_start", "none"].includes(s.scheme);
  return (
    <>
      <TaxOverview book={book} data={data} mode={mode} onDocuments={showDocuments} />
      {data.issues.length > 0 && (
        <div role="alert" className="space-y-1 rounded-xl border border-amber-500/60 bg-amber-500/5 p-4">
          <strong>Wynik częściowy · sprawdź przed rozliczeniem</strong>
          {data.issues.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
      )}
      {!cit && book.employment && <EmploymentPanel job={book.employment} companyId={companyId} min={sheet.params.minWage} s={s} data={data} change={change}
        finish={employment=>{
          setBook(current=>current?{...current,employment}:current);
          change({editingJob:false,resumedSickness:undefined,combinedFund:undefined});
        }} />}
      <Card id="tax-settings" tabIndex={-1} className="scroll-mt-24 space-y-4 p-4">
        <h2 className="text-base font-semibold">Założenia prognozy</h2>
        <div className={grid}>
          {cit ? (
            <label>
              Stawka CIT
              <Select value={s.cit} onChange={(e) => change({ cit: Number(e.target.value) })}>
                <option value="19">19%</option>
                <option value="9">9% po potwierdzeniu warunków</option>
              </Select>
            </label>
          ) : (
            <label>
              Wariant ZUS
              <Select
                value={s.scheme}
                onChange={(e) => change({ scheme: e.target.value as Scenario["scheme"], holiday: false, combinedFund:undefined,resumedSickness:undefined })}
              >
                <option value="full">Pełny ZUS</option>
                <option value="preferential">Preferencyjny</option>
                <option value="ulga_na_start">Ulga na start (bez społecznych)</option>
                <option value="maly_zus_plus">Mały ZUS Plus</option>
                <option value="none">Bez społecznych i zdrowotnej</option>
              </Select>
            </label>
          )}
          {flat && (
            <label>
              Jedna stawka ryczałtu
              <Select value={s.rate} onChange={(e) => change({ rate: Number(e.target.value) })}>
                {rates.map((n) => (
                  <option key={n} value={n}>
                    {String(n).replace(".", ",")}%
                  </option>
                ))}
              </Select>
            </label>
          )}
          {!cit && s.scheme === "maly_zus_plus" && (
            <Amount
              label={"Podstawa od " + sheet.params.malyZusPlusMin + " do " + sheet.params.malyZusPlusMax + " zł"}
              value={s.customBase || null}
              onChange={(v) => change({ customBase: v ?? 0 })}
            />
          )}
          {!cit && !flat && s.scheme !== "none" && (
            <Amount
              label="Dochód do zdrowotnej z poprzedniego miesiąca"
              value={s.previous}
              onChange={(v) => change({ previous: v })}
              placeholder={
                period.endsWith("-01") ? "Podaj grudzień" : "Z dokumentów · " + money(data.previousMonthIncome)
              }
            />
          )}
          <Amount
            label="Podatek wpłacony za ten rok przed rozliczeniem"
            value={s.advances}
            onChange={(v) => change({ advances: v ?? 0 })}
          />
        </div>
        <details className="space-y-2">
          <summary className="cursor-pointer font-medium">Dodatkowe ustawienia podatku i składek</summary>
          <div className={grid}>
            <Amount
              label="Strata z lat ubiegłych do odliczenia"
              value={s.loss}
              onChange={(v) => change({ loss: v ?? 0 })}
            />
            {!cit && insured && (
              <Amount label="Stopa wypadkowa (%)" value={s.accident} onChange={(v) => change({ accident: v ?? 0 })} />
            )}
          </div>
          <Check
            label="Zwolnienie z VAT — uwzględnij krajowe zakupy brutto"
            value={s.exempt}
            set={(exempt) => change({ exempt })}
          />
          {!cit && insured && (
            <>
              {(!data.regain || book.employment?.split) && (!book.employment || book.employment.covered<book.employment.days) && <Check label={book.employment?.split?"Dobrowolne chorobowe przed przerwą":"Dobrowolne chorobowe"} value={s.sickness} set={(sickness) => change({ sickness })} />}
              <Check
                label="Fundusz Pracy i FS, gdy podstawa osiąga minimum"
                value={s.fund}
                set={(fund) => change({ fund })}
              />
              <Check
                label="ZUS przyznał wakacje składkowe za ten miesiąc"
                value={s.holiday}
                set={(holiday) => change({ holiday })}
              />
            </>
          )}
          {!cit && !flat && (
            <Check
              label="Odrocz wpłatę zaliczki do 1000 zł, jeśli spełniam warunki"
              value={s.defer}
              set={(defer) => change({ defer })}
            />
          )}
        </details>
        {!cit && (
          <p className={muted}>
            <a className={link} href={sheet.source} target="_blank" rel="noopener noreferrer">
              {sheet.status === "statutory" ? "Podstawa składek 2027 ↗" : "Stawki ZUS ↗"}
            </a>{" "}
            ·{" "}
            {sheet.status === "confirmed"
              ? "Potwierdzone " + new Date(sheet.checkedAt!).toLocaleString("pl-PL")
              : sheet.status === "statutory"
                ? "Prognoza na 2027 r. na podstawie ogłoszonych parametrów. Sprawdź zasady przed rozliczeniem."
              : sheet.status === "archive"
                ? "Tabela archiwalna 2025"
                : sheet.status === "offline"
                  ? "ZUS niedostępny. Użyto lokalnej tabeli " + year + ". Sprawdź ją przed eksportem."
                  : "Rozbieżność ze źródłem. Wynik tymczasowy."}
          </p>
        )}
      </Card>
      <CheckPanel key={companyId+period+mode} scenario={s} view={data} book={book}/>
      {!cit && <TaxDocuments companyId={companyId} book={book} scenario={s} />}
      {!cit && <IncomeRegister companyId={companyId} year={year} kind={flat ? "EWP":"PKPIR"} />}
      {!cit && <Compare book={book} scenario={s}/>}
      {!cit && <Payments period={period} paid={s.paid} update={(paid) => change({ paid })} />}
      <Card className="min-w-0 space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Dokumenty od stycznia</h2>
          <Button variant="outline" onClick={refresh}>
            Odśwież dane
          </Button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <Link className={link} href="/ksef" target="_blank">
            Pobierz z KSeF ↗
          </Link>
          <Link className={link} href="/documents" target="_blank">
            Wgraj i sprawdź OCR ({book.scans} w skrzynce) ↗
          </Link>
          <Link className={link} href="/cost-reviews" target="_blank">
            Akceptacje ↗
          </Link>
          <Link className={link} href="/expenses" target="_blank">
            Koszty ↗
          </Link>
        </div>
        <p className={muted}>
          Otwórz dokument, sprawdź oryginał i zatwierdź go. Po powrocie odśwież dane. To wyczyści kwoty ręczne
          dokumentów. Pominięte duplikaty · {data.duplicates}.
        </p>
        <details ref={docsRef} className="scroll-mt-24 space-y-3">
          <summary className="cursor-pointer font-medium">
            Przejrzyj sprzedaż i koszty ({data.documents.length})
          </summary>
          <Select
            aria-label="Filtr dokumentów"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setLimit(30);
            }}
          >
            <option value="cost">Koszty</option>
            <option value="review">Do sprawdzenia</option>
            <option value="sale">Sprzedaż</option>
            <option value="all">Wszystkie</option>
          </Select>
          {!rows.length && <p>Brak dokumentów w tym widoku.</p>}
          {rows.slice(0, limit).map((d) => (
            <div key={d.id} className="grid min-w-0 gap-2 border-t pt-3 sm:grid-cols-[1fr_auto]">
              <div className="min-w-0 space-y-1 break-words">
                <Link href={d.href} target="_blank" className={link}>
                  {d.number} ↗
                </Link>
                <p>
                  {d.date} · {d.source} · {d.sale ? "Sprzedaż" : statusLabel[d.status]} {d.supplier}
                </p>
                <p className={muted}>
                  {d.amount.toFixed(2)} {d.currency} netto {d.fx && " · " + d.fx}
                </p>
                {d.note && <p>{d.note}</p>}
                {d.status === "accepted" && d.review && <p>{d.review}</p>}
              </div>
              <div className="min-w-0 space-y-1 sm:max-w-56 sm:text-right">
                <strong>{d.used === null ? "Pominięto" : money(d.used)}</strong>
                {d.status === "accepted" && d.pln !== null && (d.sale || !flat) && (
                  <details open={!!d.review || undefined}>
                    <summary className="cursor-pointer text-sm">{d.review ? "Potwierdź kwotę" : "Zmień kwotę"}</summary>
                    <Amount
                      label={d.sale ? "Przychód w PLN" : "Koszt w PLN (0 wyklucza)"}
                      negative
                      value={s.overrides[d.id] ?? null}
                      placeholder={money(d.pln)}
                      onChange={(v) => {
                        const overrides = { ...s.overrides };
                        if (v === null) delete overrides[d.id];
                        else overrides[d.id] = v;
                        change({ overrides });
                      }}
                    />
                  </details>
                )}
              </div>
            </div>
          ))}
          {limit < rows.length && (
            <Button variant="secondary" onClick={() => setLimit((n) => n + 30)}>
              Pokaż kolejne pozycje
            </Button>
          )}
        </details>
      </Card>
      {r && (
        <Card className="min-w-0 space-y-3 p-4">
          <h2 className="text-base font-semibold">
            {form} · {period.endsWith("-12") ? "szkic roczny za " + year : "szkic częściowy do " + period}
          </h2>
          <p className={muted}>
            {book.company} · Wyłącznie ta działalność. Szkic zawiera dane do zeznania, zestawienie miesięcy i dokumenty.
            Nie jest deklaracją urzędową. Niczego nie wysyłamy do urzędu.
          </p>
          {(
            [
              ["Przychód", r.revenueYtd],
              [flat ? "Koszty informacyjnie" : "Koszty z wpłaconym FP i FS", r.costsYtd],
              ["Podstawa opodatkowania", r.pitBase],
              ["Podatek narastająco", r.pitTaxYtd],
              [
                r.pitTaxYtd >= s.advances ? "Pozostało po wpłatach" : "Możliwa nadpłata",
                Math.abs(r.pitTaxYtd - s.advances),
              ],
            ] as [string, number][]
          ).map(([label, v]) => (
            <div key={label} className="flex flex-wrap justify-between gap-1">
              <span>{label}</span>
              <strong>{money(v)}</strong>
            </div>
          ))}
          {data.issues.length > 0 ? (
            <p>Przed pobraniem rozwiąż wskazane wyżej problemy.</p>
          ) : (
            <Check
              label="Sprawdziłem formę opodatkowania, stawki, wpłaty, okresy i kompletność dokumentów, w tym skrzynkę OCR."
              value={confirmation === mode}
              set={(v) => setConfirmation(v ? mode : "")}
            />
          )}
          <Button disabled={confirmation !== mode || !!data.issues.length} onClick={() => downloadPit(book, s)}>
            Pobierz szkic {form} (CSV)
          </Button>
        </Card>
      )}
      <details id="tax-steps" className={section + " scroll-mt-24"}>
        <summary className="cursor-pointer font-medium">Sprawdź obliczenia</summary>
        {data.total === null && <p>{data.issues[0]}</p>}
        {data.steps.map((step, i) => (
          <div className="border-t pt-2" key={i}>
            <p className="flex flex-wrap justify-between gap-2">
              <span>{step.label}</span>
              <strong>{money(step.value)}</strong>
            </p>
            <p className={muted}>{step.formula}</p>
          </div>
        ))}
      </details>
      <details className={section}>
        <summary className="cursor-pointer font-medium">Założenia i ograniczenia prognozy</summary>
        <p>
          Rozliczenie miesięczne jednej działalności, bez metody kasowej, innych dochodów, ulg podatkowych ani
          remanentu. Dochód do składki zdrowotnej można skorygować ręcznie. Sprawdź osobno roczne rozliczenie
          zdrowotnej.
        </p>
        <p>
          Zakupy według daty wystawienia. Sprzedaż według wcześniejszej daty sprzedaży lub wystawienia. Dla walut obcych
          stosujemy poprzedni opublikowany kurs średni NBP. Sprawdź szczególne momenty powstania przychodu i różnice
          kursowe.
        </p>
        <p>
          Kwota ręczna zastępuje kwotę PIT lub CIT tylko w tej prognozie. Saldo VAT zakłada pełne odliczenie z faktur
          zakupowych i procent odliczenia z wydatków. Pomija zagraniczny VAT bez przeliczenia, przeniesienia i
          szczególne procedury.
        </p>
        {data.warnings.map((t) => (
          <p key={t}>{t}</p>
        ))}
      </details>
      {period >= "2026-02" && (
        <Link className={link} href={{ pathname: "/jpk", query: { month: period } }}>
          Sprawdź rejestr VAT i rozlicz JPK za {period} →
        </Link>
      )}
    </>
  );
}

function Compare({book,scenario}:{book:Book,scenario:Scenario}){
 const [open,set]=useState(false)
 const modes=["skala","liniowy","ryczalt"] as const
 return <details className={section} onToggle={e=>set(e.currentTarget.open)}>
 <summary className="cursor-pointer font-semibold">Porównaj trzy formy opodatkowania JDG</summary>
 <p className={muted}>Symulacja dla tego samego zestawu dokumentów, wpłat i założeń. Wpłacone zaliczki i odroczenia pomijamy w porównaniu. Zweryfikuj stawkę ryczałtu, składki, odliczenia i prawo do danej formy z księgową. Wybór pozostaje bez zmian.</p>
 {open&&<div className={grid}>{modes.map((mode,i)=>{
 const sim=statement(book,{...scenario,mode,advances:0,defer:false})
 return <section key={mode} className={"space-y-2 rounded-xl border p-4 "+(scenario.mode===mode?"border-primary bg-primary/5":"")}>
 <h3 className="font-semibold">{["Skala","Liniowy","Ryczałt · "+scenario.rate+"%"][i]}</h3>
 {sim.issues.length||!sim.result?<p className="text-sm text-finance-warning">{sim.issues[0]||"Sprawdź dane"}</p>:<>
 <p className={muted}>PIT od początku roku</p><p className="text-xl font-semibold tabular-nums">{money(sim.result.pitTaxYtd)}</p>
 <p className={muted}>Zdrowotna za miesiąc</p><b>{money(sim.health)}</b>
 <p className={muted}>Społeczne z FP i FS za miesiąc</p><b>{money(sim.social)}</b></>}
 </section>
 })}</div>}
 </details>
}
