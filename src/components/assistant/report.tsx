"use client";
import { useLayoutPrefs } from "./layout";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Search, CalendarDays, ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { formatMoney } from "@/lib/format";
import type { Analysis } from "@/lib/assistant/analysis";
import { Button } from "@/components/ui/button";
export function Report({ data, trial = false }: { data: Analysis; trial?: boolean }) {
  const { masked } = useLayoutPrefs();
  const [step, move] = useState<number | null>(null);
  const [currency, setCurrency] = useState(""),
    [filter, setFilter] = useState(""),
    [limit, setLimit] = useState(6);
  const chosen =
    data.forecast.find((x) => x.currency === currency) ||
    data.forecast.find((x) => x.currency === "PLN") ||
    data.forecast[0];
  const filtered = data.tips.filter((t) => !filter || t.kind === filter);
  const max = Math.max(1, ...(chosen?.periods || []).flatMap((p) => [p.incoming, p.outgoing]));
  return (
    <div className={"grid items-start gap-5 xl:grid-cols-[1.25fr_1fr] " + (masked ? "[&_[data-money]]:invisible" : "")}>
      <section className="surface-card min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="font-semibold">
            Sprawy do przejrzenia{" "}
            <span className="ml-1 rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{filtered.length}</span>
          </h2>
          {!!data.tips.length && (
            <select
              aria-label="Rodzaj sprawy"
              className="max-w-full rounded-lg border bg-card px-3 py-2 text-sm"
              value={filter}
              onChange={(e) => {
                move(null);
                setFilter(e.target.value);
                setLimit(6);
              }}
            >
              <option value="">Wszystkie</option>
              {Array.from(new Set(data.tips.map((t) => t.kind))).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          )}
        </div>
        {filtered.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 px-5 pb-4 text-sm">
            {step === null ? (
              <Button variant="outline" size="sm" onClick={() => move(0)}>
                Przejrzyj po kolei
              </Button>
            ) : (
              <>
                <span aria-live="polite" className="mr-auto">
                  {step + 1} z {filtered.length}
                </span>
                <Button variant="outline" size="sm" disabled={step === 0} onClick={() => move(step - 1)}>
                  Wstecz
                </Button>
                <Button size="sm" onClick={() => move(step + 1 < filtered.length ? step + 1 : null)}>
                  {step + 1 < filtered.length ? "Następna" : "Wróć do listy"}
                </Button>
                {step + 1 < filtered.length && (
                  <button className="min-h-9 text-primary" onClick={() => move(null)}>
                    Lista
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {!filtered.length && (
          <p className="flex items-center gap-2 border-t p-5 text-sm text-muted-foreground">
            <CheckCircle2 className="size-5 shrink-0 text-finance-income" />
            Brak dodatkowych sygnałów w analizowanych danych.
          </p>
        )}
        {(step === null ? filtered.slice(0, limit) : filtered.slice(step, step + 1)).map((tip, i) => (
          <article key={i} className="space-y-2 border-t p-5 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                {tip.kind === "Termin" ? <CalendarDays size={14} /> : <Search size={14} />}
                {tip.kind}
              </span>
              {tip.amount !== undefined && (
                <strong data-money className="text-sm tabular-nums">
                  {formatMoney(tip.amount, tip.currency)}
                </strong>
              )}
            </div>
            <h3 className="text-[15px] font-semibold">{tip.title}</h3>
            <p
              data-money={tip.kind === "Koszty" || undefined}
              className="text-sm leading-relaxed text-muted-foreground"
            >
              {tip.reason}
            </p>
            {!trial && tip.reminderId && (
              <Link
                className="mr-4 inline-flex min-h-9 items-center text-sm text-primary hover:underline"
                prefetch={false}
                href={"/reminders?invoiceId=" + encodeURIComponent(tip.reminderId)}
              >
                Sprawdź przypomnienie
              </Link>
            )}
            {!trial && (
              <Link
                href={tip.href}
                prefetch={false}
                className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                {tip.action}
                <ArrowRight size={15} />
              </Link>
            )}
          </article>
        ))}
        {step === null && limit < filtered.length && (
          <Button variant="outline" className="m-4" onClick={() => setLimit((n) => n + 10)}>
            Pokaż kolejne
          </Button>
        )}
      </section>
      <div className="min-w-0 space-y-4">
        <section className="surface-card space-y-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Prognoza przepływów</h2>
            {chosen && (
              <select
                aria-label="Waluta prognozy"
                className="rounded-lg border bg-card p-2 text-sm"
                value={chosen.currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {data.forecast.map((f) => (
                  <option key={f.currency}>{f.currency}</option>
                ))}
              </select>
            )}
          </div>
          {chosen ? (
            chosen.periods.map((p) => (
              <div key={p.days} className="space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">Do {p.days} dni</span>
                  <strong data-money className="text-lg tabular-nums [overflow-wrap:anywhere]">
                    {formatMoney(p.net, chosen.currency)}
                  </strong>
                </div>
                <div data-money className="space-y-1 overflow-hidden rounded-sm" aria-hidden="true">
                  <div className="h-1.5 rounded-r-full bg-teal-500" style={{ width: (p.incoming / max) * 100 + "%" }} />
                  <div
                    className="h-1.5 rounded-r-full bg-indigo-400"
                    style={{ width: (p.outgoing / max) * 100 + "%" }}
                  />
                </div>
                <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <ArrowDownLeft size={14} className="text-teal-600" />
                    Wpływy <span data-money>{formatMoney(p.incoming, chosen.currency)}</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <ArrowUpRight size={14} className="text-indigo-500" />
                    Wydatki <span data-money>{formatMoney(p.outgoing, chosen.currency)}</span>
                  </span>
                </div>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">Brak dokumentów do prognozy.</p>
          )}
          <p className="border-t pt-4 text-xs leading-relaxed text-muted-foreground">
            Każdy okres zaczyna się dziś. To różnica między spodziewanymi wpływami i wydatkami brutto według terminów
            dokumentów, bez salda konta, zaległości i przyszłych podatków. Pominięte otwarte dokumenty bez terminu
            płatności · {data.unknown}.
          </p>
        </section>
        {!trial && (
          <section className="surface-card space-y-2 p-5 text-sm">
            <h2 className="font-semibold">Jak czytać wyniki?</h2>
            <p className="leading-relaxed text-muted-foreground">
              Wskazówki powstają z porównania kwot, dat i kontrahentów. Przelew może dotyczyć kilku zakupów. Każdy
              sygnał wymaga sprawdzenia.
            </p>
            <Link className="inline-block py-2 font-medium text-primary" href="/reminders">
              Ustaw przypomnienia o zapłacie →
            </Link>
          </section>
        )}
      </div>
    </div>
  );
}
