"use client";
import { useEffect, useRef, useState } from "react";
import { BriefcaseBusiness, Plus, Check } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import {
  employmentSnapshot,
  validateHistory,
  type Employment,
  type History,
  type Payroll,
} from "@/lib/tax/employment";
import type { Scenario, statement } from "@/lib/tax/statement";
const money = (n: number) => formatMoney(n, "PLN");
const parse = (v: string) =>
  /^\d{1,10}([,.]\d{1,2})?$/.test(v.trim()) ? Number(v.trim().replace(",", ".")) : NaN;
const blank = () => ({ from: "", to: "", gross: "", basis: "" });
// Only payroll confirmations for the same employment terms can be carried forward.
function terms(rows: History["jobs"], month: string) {
  const first = month + "-01";
  const last = month + "-" + new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  return JSON.stringify(
    rows
      .filter((j) => j.from <= last && (!j.to || j.to >= first))
      .map((j) => [j.from > first ? j.from : first, j.to && j.to < last ? j.to : last, j.gross, j.basis])
      .sort(),
  );
}
const hint = "text-sm text-muted-foreground";
const grid = "grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4";
type Props = {
  companyId: string;
  job: Employment;
  min: number;
  s: Scenario;
  data: ReturnType<typeof statement>;
  change: (patch: Partial<Scenario>) => void;
  finish: (job: Employment) => void;
};
function Decision({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: boolean;
  onChange: (b: boolean | undefined) => void;
}) {
  return (
    <label className="block space-y-1 font-medium">
      {label}
      <Select
        value={value === undefined ? "" : value ? "yes" : "no"}
        onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value === "yes")}
      >
        <option value="">Wybierz odpowiedź</option>
        <option value="yes">Tak</option>
        <option value="no">Nie</option>
      </Select>
    </label>
  );
}
export function EmploymentPanel({ companyId, job, min, s, data, change, finish }: Props) {
  const { period, history, revision } = job;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (location.hash !== "#etat" && new URLSearchParams(location.search).get("section") !== "etat") return;
    const frame = requestAnimationFrame(() => {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const [jobs, setJobs] = useState<ReturnType<typeof blank>[]>([]);
  const [pay, setPay] = useState<
    Record<string, { actual: string; revenue: string; partial: Payroll["partial"]; terms: string }>
  >({});
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const editing = s.editingJob;
  const active = !!job.employed;
  const ordinary = !["none", "ulga_na_start"].includes(s.scheme);
  function edit() {
    if (!history) return;
    setError("");
    setSaved(false);
    setJobs(
      history.jobs.length
        ? history.jobs.map((j) => ({ ...j, gross: String(j.gross), basis: String(j.basis) }))
        : [blank()],
    );
    setPay(
      Object.fromEntries(
        history.payroll.map((p) => [
          p.month,
          {
            actual: String(p.actual),
            revenue: String(p.revenue),
            partial: p.partial,
            terms: terms(history.jobs, p.month),
          },
        ]),
      ),
    );
    change({ editingJob: true });
  }
  function patch(i: number, field: string, value: string) {
    setJobs(jobs.map((j, k) => (k === i ? { ...j, [field]: value } : j)));
    setError("");
  }
  const rows = jobs.map((j) => ({ ...j, gross: parse(j.gross), basis: parse(j.basis) }));
  const invalid = validateHistory({ jobs: rows, payroll: [] });
  const preview = !invalid ? employmentSnapshot({ jobs: rows, payroll: [] }, period, revision, true) : null;
  const eligible =
    preview?.checks.filter((c) => data.months.some((m) => m.period === c.month && m.sales <= min / 2)) || [];
  async function save() {
    if (busy || !history) return;
    if (invalid) {
      setError(invalid);
      return;
    }
    const payroll: Payroll[] = [];
    for (const [month, p] of Object.entries(pay)) {
      if (p.terms !== terms(rows, month)) continue;
      if (!rows.some((j) => j.from.slice(0, 7) <= month && (!j.to || j.to.slice(0, 7) >= month))) continue;
      if (!p.actual.trim() && !p.revenue.trim() && !p.partial) continue;
      payroll.push({ month, actual: parse(p.actual), revenue: parse(p.revenue), partial: p.partial });
    }
    const update: History = { jobs: rows.sort((a, b) => a.from.localeCompare(b.from)), payroll };
    const problem = validateHistory(update);
    if (problem) {
      setError(problem);
      return;
    }
    if (
      history.jobs.length &&
      !confirm(
        "Zmiana historii przeliczy prognozy za objęte nią miesiące. Pobrane deklaracje pozostaną bez zmian. Zapisać?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/tax-estimate/employment", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, history: update, revision, period }),
      });
      const next = await res.json();
      if (!res.ok || next.revision !== revision + 1 || next.period !== period)
        throw Error(next.error || "Sprawdź zapis po odświeżeniu strony.");
      finish(next);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Brak potwierdzenia zapisu. Odśwież dane.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      id="etat"
      ref={panel}
      tabIndex={-1}
      className="min-w-0 scroll-mt-24 space-y-3 rounded-xl border bg-card p-4"
      aria-labelledby="jobTitle"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2 text-primary">
            <BriefcaseBusiness size={19} />
          </span>
          <div>
            <h2 className="text-base font-semibold" id="jobTitle">
              JDG i umowa o pracę
            </h2>
            <p className={hint}>
              {active
                ? "Etat przez " + job.employed + " z " + job.days + " dni · próg " + money(min)
                : "Bez etatu w wybranym miesiącu"}
            </p>
          </div>
        </div>
        {history && !editing && (
          <Button variant="outline" onClick={edit}>
            {history.jobs.length ? (
              "Historia etatu (" + history.jobs.length + ")"
            ) : (
              <>
                <Plus size={16} />
                Dodaj etat
              </>
            )}
          </Button>
        )}
      </header>
      {saved && (
        <p role="status" className="flex items-center gap-2 text-finance-positive">
          <Check size={16} />
          Zapisano historię i przeliczono prognozę.
        </p>
      )}
      {editing && history ? (
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <p>
            Wpisz okresy z jednakowymi warunkami umowy. Dzień końca wliczamy. Przy zmianie stawki zakończ
            poprzedni okres i dodaj kolejny. Przerwy bez ubezpieczenia pozostaw poza okresami.
          </p>
          {jobs.map((j, i) => (
            <div key={i} className="space-y-3 rounded-xl border bg-muted/25 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Okres {i + 1}</h3>
                <Button variant="ghost" onClick={() => setJobs(jobs.filter((_, k) => i !== k))}>
                  Usuń okres
                </Button>
              </div>
              <div className={grid}>
                <label>
                  Od dnia
                  <Input type="date" value={j.from} onChange={(e) => patch(i, "from", e.target.value)} />
                </label>
                <label>
                  Do dnia (opcjonalnie)
                  <Input type="date" min={j.from} value={j.to} onChange={(e) => patch(i, "to", e.target.value)} />
                </label>
                <label>
                  Gwarantowane brutto (zł)
                  <Input
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="np. 6000"
                    value={j.gross}
                    onChange={(e) => patch(i, "gross", e.target.value)}
                  />
                </label>
                <label>
                  Podstawa za pełny miesiąc (zł)
                  <Input
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Z ubezpieczeń społecznych"
                    value={j.basis}
                    onChange={(e) => patch(i, "basis", e.target.value)}
                  />
                </label>
              </div>
              <p className={hint}>
                Podaj podstawę etatu przeliczoną na cały miesiąc, także gdy praca zaczęła się w jego trakcie. Przy
                braku gwarantowanej kwoty brutto wpisz w jej polu 0.
              </p>
              {j.gross && (
                <Button variant="subtle" onClick={() => patch(i, "basis", j.gross)}>
                  Podstawa równa brutto
                </Button>
              )}
            </div>
          ))}
          {!jobs.length && (
            <p>
              Po zapisie historia zostanie wyczyszczona. Aby zachować poprzednie miesiące, wpisz datę końca
              zamiast usuwać okres.
            </p>
          )}
          <Button variant="outline" onClick={() => setJobs([...jobs, blank()])}>
            <Plus size={15} />
            Dodaj okres
          </Button>
          {s.mode === "ryczalt" && eligible.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-semibold">Ryczałt · sprawdź zwolnienie ze zdrowotnej</h3>
              <p className={hint}>
                Dla miesięcy z przychodem do {money(min / 2)} potwierdź dane z listy płac i ewidencji JDG. Użyj
                rzeczywistej podstawy z pracy, bez przeliczania na pełny miesiąc. Bez potwierdzenia prognoza
                będzie wstrzymana.
              </p>
              {eligible.map((c) => {
                const month = c.month,
                  item =
                    pay[month]?.terms === terms(rows, month)
                      ? pay[month]
                      : { actual: "", revenue: "", partial: "" as const, terms: terms(rows, month) };
                const sales = data.months.find((m) => m.period === month)!.sales;
                const set = (p: Partial<typeof item>) => setPay({ ...pay, [month]: { ...item, ...p } });
                return (
                  <div key={month} className="space-y-2 rounded-xl border p-3">
                    <b>
                      {month} · przychód w prognozie {money(sales)}
                    </b>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label>
                        Faktyczna podstawa etatu (zł)
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          value={item.actual}
                          onChange={(e) => set({ actual: e.target.value, partial: "" })}
                        />
                      </label>
                      <label>
                        Przychód JDG za miesiąc (zł)
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          value={item.revenue}
                          onChange={(e) => set({ revenue: e.target.value, partial: "" })}
                        />
                      </label>
                    </div>
                    {item.revenue && parse(item.revenue) !== sales && (
                      <p className="text-finance-warning">
                        Kwoty różnią się. Uzgodnij przychód z ewidencją i dokumentami przed rozliczeniem.
                      </p>
                    )}
                    {c.partial && parse(item.actual) <= min && (
                      <label>
                        Niepełny miesiąc · wynik weryfikacji z ZUS
                        <Select
                          value={item.partial}
                          onChange={(e) => set({ partial: e.target.value as Payroll["partial"] })}
                        >
                          <option value="">Do ustalenia</option>
                          <option value="due">Składka należna</option>
                          <option value="exempt">Potwierdzone zwolnienie</option>
                        </Select>
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {history.payroll.some((p) => terms(history.jobs, p.month) !== terms(rows, p.month)) && (
            <p role="status" className="text-finance-warning">
              Po zmianie warunków umowy trzeba ponownie potwierdzić dane ryczałtu za zmienione miesiące.
            </p>
          )}
          <p className={hint}>
            Historię zapisujesz dla tej firmy. Kwoty wynagrodzeń widzi tylko właściciel. Wariant ZUS i pozostałe
            założenia prognozy sprawdź osobno. Przy równoległych etatach, zasiłkach lub dobrowolnych społecznych z
            JDG skorzystaj z ePłatnika.
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={save}>{busy ? "Zapisywanie…" : "Zapisz historię"}</Button>
            <Button variant="outline" onClick={() => change({ editingJob: false })}>
              Anuluj
            </Button>
          </div>
        </fieldset>
      ) : (
        <>
          {job.resumed && ordinary && !active && (
            <p>
              Po zakończeniu etatu obowiązuje wybrany poniżej wariant JDG. Sprawdź zgłoszenie ZUS ZUA i podstawę
              składek.
            </p>
          )}
          {active && (
            <div className="space-y-2 rounded-lg border bg-primary/5 p-3">
              <strong>
                {!ordinary
                  ? s.scheme === "none"
                    ? "Sprawdź wariant ubezpieczeń"
                    : "Ulga na start jest niezależna od etatu"
                  : job.covered === job.days
                    ? "Brak obowiązkowych społecznych z JDG"
                    : "Społeczne z JDG za " + (job.days - job.covered) + " z " + job.days + " dni"}
              </strong>
              <p>
                Etat spełnia próg przez {job.covered} dni.{" "}
                {data.exemptMonths.includes(period)
                  ? "Zwolnienie ze zdrowotnej na ryczałcie. Nadal rozlicz składkę z ZUS."
                  : "Zdrowotnej nie dzielimy na dni."}
              </p>
              {ordinary && data.result && (
                <p>
                  Podstawa społecznych z JDG <b>{money(data.result.zusSocialBase)}</b> · zdrowotna{" "}
                  <b>{money(data.result.zusHealth)}</b>
                </p>
              )}
            </div>
          )}
          {job.yearHasJob && (
            <p className={hint}>
              Zestawienie PIT obejmuje tylko JDG. Sprawdź również dochód z etatu. Przy zmianie ubezpieczeń
              zweryfikuj ZWUA i zgłoszenie ZZA lub ZUA w eZUS.
            </p>
          )}
          {!history && <p className={hint}>Historię zatrudnienia uzupełnia właściciel firmy.</p>}
          {data.regain && (
            <p className={hint}>
              Jeżeli chorobowe wznowiono w trakcie miesiąca, rozlicz ten okres w ePłatniku. Sprawdź datę
              zgłoszenia i wariant społecznych po powrocie.
            </p>
          )}
          {data.regain && (
            <Decision
              label="Czy po przerwie zgłoszono chorobowe z JDG i obejmuje ono wszystkie dni podlegania po powrocie w tym miesiącu?"
              value={s.resumedSickness}
              onChange={(resumedSickness) => change({ resumedSickness })}
            />
          )}
          {data.manualFund && (
            <Decision
              label="Czy łączne obowiązkowe podstawy miesięczne osiągają próg FP i FS?"
              value={s.combinedFund}
              onChange={(combinedFund) => change({ combinedFund })}
            />
          )}
        </>
      )}
    </section>
  );
}
