"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Wallet, ClipboardCheck } from "lucide-react";
import { Stress } from "./adviser";
import { Filings } from "./filings";
import { useLayoutPrefs } from "./layout";
import type { Analysis } from "@/lib/assistant/analysis";
import { cashPlan } from "@/lib/assistant/plan";
const pln = (n: number) => n.toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
export function Planning({ data }: { data: Analysis & { limited: boolean; today: string } }) {
  const [values, set] = useState(["", "", "", ""]);
  const { masked } = useLayoutPrefs();
  const plan = cashPlan(data, values);
  return (
    <section className="surface-card scroll-mt-24 space-y-4 p-5 text-sm" id="srodki">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Wallet className="text-primary" size={19} />
        Ile zostanie na koncie?
      </h2>
      {masked ? (
        <p>Kwoty są ukryte.</p>
      ) : (
        <>
          <p className="text-muted-foreground">
            Wpisz dzisiejsze saldo PLN i niezapłacone rezerwy poza fakturami. Wpisz 0, jeśli nie dotyczą firmy.
            Dane zostają tylko w otwartym widoku.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {["Saldo konta", "VAT", "PIT lub CIT", "ZUS"].map((label, i) => (
              <label className="min-w-0 space-y-1 font-medium" key={label}>
                {label} · zł
                <input
                  inputMode={i ? "decimal" : "text"}
                  autoComplete="off"
                  className="block h-11 w-full rounded-lg border bg-background px-3 tabular-nums"
                  placeholder="0,00"
                  value={values[i]}
                  onChange={(e) => set(values.map((v, j) => (i === j ? e.target.value : v)))}
                />
              </label>
            ))}
          </div>
          {plan ? (
            <>
              <p>
                Od salda odejmujemy rezerwy, zaległe koszty ({pln(plan[0].late)}) i koszty z terminem w danym
                okresie. Prognoza z wpływami zakłada terminowe wpłaty.
              </p>
              <Stress data={data} starting={plan[0].available + plan[0].cost} />
              <div className="grid gap-3 lg:grid-cols-3" aria-live="polite">
                {plan.map((p) => (
                  <div
                    key={p.days}
                    className="min-w-0 space-y-1 rounded-xl border bg-primary/5 p-4 [overflow-wrap:anywhere]"
                  >
                    <p className="text-xs font-medium text-muted-foreground">Po kosztach · {p.days} dni</p>
                    <p className="text-xl font-semibold tabular-nums">{pln(p.available)}</p>
                    <p className="text-xs">
                      Koszty {pln(p.cost)} · wpływy {pln(p.revenue)}
                    </p>
                    <p>
                      Z wpływami <strong>{pln(p.projected)}</strong>
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : values.every(Boolean) ? (
            <p role="alert">
              Sprawdź kwoty. Wpisz maksymalnie 10 cyfr i 2 miejsca po przecinku. Tylko saldo może być ujemne.
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Szacunek na podstawie ostatnich 365 dni. Pomija korekty, inne waluty, koszty przed akceptacją i
            dokumenty bez terminu ({data.unknown}).{" "}
            {data.limited ? "Osiągnięto limit danych. Wynik może być niepełny." : ""}{" "}
            <Link href="/tax-estimate" className="text-primary underline">
              Sprawdź rezerwy
            </Link>
          </p>
        </>
      )}
    </section>
  );
}
const checks: Record<string, string> = {
  drafts: "Szkice",
  ksef: "KSeF",
  upo: "Potwierdzenia UPO",
  purchases: "Zakupy",
  expenses: "Wydatki",
  tasks: "Zadania",
  stocktakings: "Remanenty",
};
type State = {
  period: { status: string };
  readiness: {
    blockers: Record<string, number>;
    details: Record<string, { href: string; label: string }[]>;
    progress: { completed: number; total: number };
  };
};
export function MonthCheck({ id, today }: { id: string; today: string }) {
  const [month, change] = useState(today.slice(0, 7)),
    [state, set] = useState<State>(),
    [error, fail] = useState("");
  useEffect(() => {
    const c = new AbortController();
    if (month)
      fetch("/api/accountant/period?" + new URLSearchParams({ companyId: id, month }), {
        signal: c.signal,
        cache: "no-store",
      })
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw Error(d.error);
          if (!c.signal.aborted) set(d);
        })
        .catch((e) => {
          if (!c.signal.aborted) fail(e.message);
        });
    return () => c.abort();
  }, [id, month]);
  return (
    <section className="surface-card space-y-4 p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <ClipboardCheck className="text-primary" size={19} />
          Zamknięcie miesiąca
        </h2>
        <input
          aria-label="Miesiąc do kontroli"
          type="month"
          className="max-w-full rounded-lg border bg-background px-3 py-2"
          value={month}
          onChange={(e) => {
            set(undefined);
            fail("");
            change(e.target.value);
          }}
        />
      </div>
      {state ? (
        <>
          <p>
            {state.period.status === "closed" ? "Miesiąc zamknięty" : "Okres otwarty"} · ukończone kontrole{" "}
            {state.readiness.progress.completed} z {state.readiness.progress.total}
          </p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(state.readiness.blockers).map(([k, n]) =>
              n ? (
                <Link
                  className="rounded-lg border border-amber-500/60 px-3 py-2 underline"
                  key={k}
                  href={state.readiness.details[k]?.[0]?.href ?? "/accountant?month=" + month}
                >
                  {checks[k]} · {n} do sprawdzenia
                </Link>
              ) : (
                <span className="rounded-lg bg-muted px-3 py-2" key={k}>
                  ✓ {checks[k]}
                </span>
              ),
            )}
          </div>
          <p className="text-muted-foreground">
            Sprawdź też{" "}
            <Link href="/documents" className="underline">
              skrzynkę kosztów
            </Link>{" "}
            i{" "}
            <Link href="/finances" className="underline">
              wpłaty
            </Link>
            . Kontrole nie potwierdzają kompletności dokumentów.
          </p>
          <Link className="inline-block font-semibold text-primary" href={"/accountant?month=" + month}>
            Przejdź do rozliczenia →
          </Link>
          <Filings companyId={id} key={month} month={month} />
        </>
      ) : (
        <p role="status">{error || (month ? "Sprawdzam okres…" : "Wybierz miesiąc.")}</p>
      )}
    </section>
  );
}
