"use client";
import {Decisions} from "@/components/assistant/decisions";
import { ViewControls, useLayoutPrefs } from "@/components/assistant/layout";
import { useEffect, useState } from "react";
import { useAppStore } from "@/lib/store";
import { Report } from "@/components/assistant/report";
import { Monthly } from "@/components/assistant/monthly";
import {Flows} from "@/components/assistant/flows";
import type {Signal} from "@/lib/assistant/flows";
import { Adviser } from "@/components/assistant/adviser";
import { Planning, MonthCheck } from "@/components/assistant/planning";
import { Trial } from "@/components/assistant/trial";
import { Button } from "@/components/ui/button";
import { RefreshCw, Sparkles, ListChecks, Wallet, ClipboardCheck, MessageCircle } from "lucide-react";
import type { Analysis } from "@/lib/assistant/analysis";
import { formatDate } from "@/lib/format";
type Result = Analysis & { signals?:Signal[]; since: string; today: string; banking: boolean; limited: boolean; total: number };
export default function Assistant() {
  const id = useAppStore((s) => s.selectedCompanyId);
  return id ? <Workspace key={id} id={id} /> : <p>Wybierz firmę.</p>;
}
function Workspace({ id }: { id: string }) {
  const { masked } = useLayoutPrefs();
  const [test, setTest] = useState(false),
    [revision, setRevision] = useState(0),
    [data, setData] = useState<Result>(),
    [error, setError] = useState("");
  useEffect(() => {
    if (test) return;
    const c = new AbortController();
    setData(undefined);
    setError("");
    fetch("/api/assistant?companyId=" + id, { cache: "no-store", signal: c.signal })
      .then(async (res) => {
        const d = await res.json();
        if (!res.ok) throw new Error(d.error);
        if (!c.signal.aborted) setData(d);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message || "Nie udało się odczytać danych.");
      });
    return () => c.abort();
  }, [id, revision, test]);
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Asystent firmy</h1>
        <div className="flex flex-wrap items-center gap-2">
          <ViewControls />
          <div className="inline-flex max-w-full rounded-xl border bg-card p-1 text-sm">
            {["Moja firma", "Próba z CSV"].map((t, i) => (
              <button
                key={i}
                aria-pressed={test === !!i}
                onClick={() => setTest(!!i)}
                className="min-h-10 rounded-lg px-3 font-medium text-muted-foreground aria-pressed:bg-primary/10 aria-pressed:text-primary"
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </header>
      {test ? (
        <Trial />
      ) : (
        <>
          {error ? (
            <div role="alert" className="surface-card space-y-3 p-5">
              <p>{error}</p>
              <Button variant="outline" onClick={() => setRevision((n) => n + 1)}>
                Spróbuj ponownie
              </Button>
            </div>
          ) : data ? (
            <>
              <section className="surface-card overflow-hidden bg-gradient-to-br from-primary/10 via-card to-teal-500/5 p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                    <Sparkles size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-semibold">Przegląd dokumentów</h2>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(data.since)} – {formatDate(data.today)}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Odśwież analizę"
                    onClick={() => setRevision((n) => n + 1)}
                  >
                    <RefreshCw size={16} />
                  </Button>
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-1 border-y py-3 text-xs sm:gap-4 sm:text-sm">
                  {[
                    [data.documents, "W analizie"],
                    [data.banking ? data.matched : "—", "Rozliczone wpłaty"],
                    [data.total, "Do przejrzenia"],
                  ].map(([n, label]) => (
                    <div
                      key={label}
                      className="flex min-w-0 flex-col-reverse justify-end gap-1 [overflow-wrap:anywhere]"
                    >
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="text-2xl font-semibold tabular-nums">{n}</dd>
                    </div>
                  ))}
                </dl>
                <details className="mt-3 text-xs leading-relaxed text-muted-foreground">
                  <summary className="cursor-pointer">Zakres analizy</summary>
                  <p className="mt-2">
                    Analiza obejmuje zwykłe faktury i zweryfikowane koszty, pomija korekty, proformy i szkice.{" "}
                    {data.banking
                      ? "Przelewy częściowo rozliczone i zwroty są poza porównaniem."
                      : "Brak dostępu do danych bankowych."}
                  </p>
                </details>
                <nav aria-label="Przejdź do sekcji" className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  {[
                    { id: "sprawy", label: "Sprawy", icon: ListChecks },
                    { id: "pytania", label: "Zapytaj", icon: MessageCircle },
                    { id: "srodki", label: "Płynność", icon: Wallet },
                    ...(!masked ? [{id:"decyzje",label:"Decyzje",icon:Sparkles}]:[]),
                    { id: "zamkniecie", label: "Zamknięcie", icon: ClipboardCheck },
                  ]
                    .filter((item) => !masked || item.id !== "pytania")
                    .map(({ id, label, icon: Icon }) => (
                      <a
                        key={id}
                        href={"#" + id}
                        className="flex min-h-10 items-center justify-center gap-1 rounded-lg border bg-card px-2 text-xs font-medium transition-colors hover:border-primary hover:text-primary sm:gap-2 sm:px-4 sm:text-sm"
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        {label}
                      </a>
                    ))}
                </nav>
                {(data.limited || data.total > data.tips.length) && (
                  <p role="status" className="mt-3 text-sm text-finance-warning">
                    {data.limited && "Wynik częściowy. Uwzględniono do 2001 ostatnich pozycji z każdego źródła. "}
                    {data.total > data.tips.length && "Pokazujemy pierwsze 300 spraw."}
                  </p>
                )}
              </section>
              {!masked && (
                <div id="pytania" className="scroll-mt-24">
                  <Adviser data={data} id={id} />
                </div>
              )}
              {!masked && data.signals && <Flows id={id} list={data.signals}/>}
              {!masked && <Decisions data={data} id={id} />}
              <Planning data={data} />
              <div id="zamkniecie" className="scroll-mt-24">
                <MonthCheck id={id} today={data.today} />
              </div>
              <Monthly data={data} />
              <div id="sprawy" className="scroll-mt-24">
                <Report data={data} />
              </div>
            </>
          ) : (
            <p role="status">Porównuję dokumenty i terminy…</p>
          )}
        </>
      )}
    </div>
  );
}
