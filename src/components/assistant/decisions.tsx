"use client";
import { useState } from "react";
import { ChartNoAxesCombined, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { simulate, scenarios, type Scenario, type rankClients } from "@/lib/assistant/decisions";
const amount = (n: number, currency = "PLN") => (n / 100).toLocaleString("pl-PL", { style: "currency", currency });
const field = "mt-1 block w-full min-w-0 h-11 rounded-lg border bg-background px-3 text-sm";
export function Decisions({ id, today }: { id: string; today: string }) {
  const [kind, pick] = useState<Scenario>("hire"),
    [start, begin] = useState(1),
    [values, edit] = useState(["", "", "", "", "0"]);
  const [report, set] = useState<ReturnType<typeof rankClients>>(),
    [message, tell] = useState(""),
    [busy, lock] = useState(false),
    [filter, search] = useState(""),
    [limit, more] = useState(20);
  const rows = simulate(today, kind, start, values),
    final = rows?.[11],
    loss = rows?.find((r) => r.balance < 0);
  const max = Math.max(1, ...(rows || []).flatMap((r) => [Math.abs(r.balance), Math.abs(r.base)]));
  const filtered = report?.rows.filter((r) =>
    r.name.toLocaleLowerCase("pl").includes(filter.trim().toLocaleLowerCase("pl")),
  );
  async function load() {
    lock(true);
    tell("");
    set(undefined);
    try {
      const response = await fetch("/api/projects?report=clients&companyId=" + id, { cache: "no-store" }),
        data = await response.json();
      if (!response.ok) throw Error(data.error || "Nie udało się obliczyć rankingu.");
      set(data);
      more(20);
    } catch (e) {
      tell(e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      lock(false);
    }
  }
  return (
    <section className="surface-card min-w-0 divide-y px-4 text-sm sm:px-5">
      <details className="group py-4">
        <summary className="cursor-pointer font-semibold">
          <ChartNoAxesCombined className="mr-2 inline text-primary" size={18} />
          Symulator decyzji · 12 miesięcy
        </summary>
        <p className="my-3 text-muted-foreground">
          Wpisz własny plan w PLN od początku kolejnego miesiąca. Kwoty miesięczne są stałe. Uwzględnij podatki i
          raty w wydatkach. Symulacja nie zapisuje zmian w księdze.
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          <label>
            Decyzja
            <select
              className={field}
              value={kind}
              onChange={(e) => {
                pick(e.target.value as Scenario);
                edit([...values.slice(0, 3), "", "0"]);
              }}
            >
              {Object.entries(scenarios).map(([k, [name]]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Pierwszy miesiąc zmiany
            <select className={field} value={start} onChange={(e) => begin(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}. miesiąc
                </option>
              ))}
            </select>
          </label>
          {["Saldo początkowe", "Wpływy miesięczne", "Wydatki miesięczne", ...scenarios[kind].slice(1)].map(
            (s, i) => (
              <label key={s}>
                {s}
                <input
                  className={field}
                  inputMode={i ? "decimal" : "text"}
                  value={values[i]}
                  placeholder="0,00"
                  onChange={(e) => edit(values.map((v, j) => (i === j ? e.target.value : v)))}
                />
              </label>
            ),
          )}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Koszt jednorazowy przypada na pierwszy miesiąc zmiany. Raty i inne kwoty miesięczne trwają do końca
          symulacji. Podwyżka cen zakłada stałą sprzedaż. Zmiana procentowa dotyczy tylko wskazanej części
          miesięcznej kwoty.
        </p>
        {!rows || !final ? (
          <p className="mt-3" role="status">
            Uzupełnij wszystkie kwoty, także zera. Zmiana nie może obejmować więcej niż wpisane wpływy lub wydatki.
            Podaj do dwóch miejsc po przecinku.
          </p>
        ) : (
          <>
            <div className="mt-4 grid gap-2 sm:grid-cols-3" aria-live="polite">
              {[
                ["Bez zmian", amount(final.base)],
                ["Po decyzji", amount(final.balance)],
                ["Różnica po roku", amount(final.difference)],
              ].map(([label, v]) => (
                <div key={label} className="rounded-xl border bg-muted/40 p-3">
                  <p className="text-muted-foreground">{label}</p>
                  <strong className="text-lg tabular-nums [overflow-wrap:anywhere]">{v}</strong>
                </div>
              ))}
            </div>
            {loss && (
              <p className="mt-3 font-semibold text-finance-warning">
                Pierwsze ujemne saldo po decyzji · {loss.month}
              </p>
            )}
            <svg
              className="mt-4 h-28 w-full"
              viewBox="0 0 360 110"
              preserveAspectRatio="none"
              aria-label="Saldo w kolejnych miesiącach. Linia przerywana pokazuje plan bez zmian."
              role="img"
            >
              <path d="M0 55H360" stroke="currentColor" opacity=".22" />
              {(["base", "balance"] as const).map((k) => (
                <polyline
                  key={k}
                  points={rows.map((r, i) => 5 + (i * 350) / 11 + "," + (55 - (49 * r[k]) / max)).join(" ")}
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray={k === "base" ? "5 4" : undefined}
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                  className={k === "balance" ? "text-primary" : "text-muted-foreground"}
                />
              ))}
            </svg>
            <p className="text-xs text-muted-foreground">
              Linia ciągła przedstawia saldo po decyzji, przerywana plan bez zmian.
            </p>
            <details className="mt-3">
              <summary className="cursor-pointer">Pokaż miesiąc po miesiącu</summary>
              {rows.map((r) => (
                <div className="grid grid-cols-2 gap-1 border-b py-2 tabular-nums md:grid-cols-4" key={r.month}>
                  <strong>{r.month}</strong>
                  <span>Plan {amount(r.base)}</span>
                  <span>Wynik {amount(r.balance)}</span>
                  <span>Zmiana {amount(r.difference)}</span>
                </div>
              ))}
            </details>
          </>
        )}
      </details>
      <details className="py-4">
        <summary className="cursor-pointer font-semibold">
          <UsersRound size={18} className="mr-2 inline text-primary" />
          Rentowność klientów
        </summary>
        <p className="my-3 text-muted-foreground">
          Cała historia firmy, osobno dla każdej waluty. Przychody netto z faktur sprzedaży pomniejszamy o
          przypisane koszty projektów i czas pracy. Pomijamy koszty ogólne oraz projekty bez jednoznacznego
          klienta.
        </p>
        <Button variant="outline" type="button" disabled={busy} onClick={load}>
          {busy ? "Obliczanie…" : report ? "Odśwież ranking" : "Oblicz ranking"}
        </Button>
        <p role="status">{message}</p>
        {report && (
          <>
            <p className="my-3 text-xs text-muted-foreground">
              Pominięte faktury z brakami · {report.skipped}. Projekty bez rozliczenia · {report.unallocated}.
              Opłacone faktury bez daty · {report.undated}. Średnie opóźnienie obejmuje spłacone faktury z datą
              ostatniej wpłaty, w tym terminowe jako 0 dni. Próg koncentracji to 30% dodatnich przychodów.
            </p>
            <input
              aria-label="Filtruj ranking"
              className={field}
              placeholder="Znajdź klienta"
              value={filter}
              onChange={(e) => {
                search(e.target.value);
                more(20);
              }}
            />
            {!filtered?.length && <p className="mt-3">Brak pasujących faktur sprzedaży.</p>}
            {filtered?.slice(0, limit).map((r) => (
              <article
                key={r.currency + r.id}
                className="mt-3 min-w-0 space-y-2 rounded-xl border p-4 [overflow-wrap:anywhere]"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>
                    {r.name} · {r.currency}
                  </strong>
                  <span className="text-muted-foreground">{r.share.toFixed(1)}% przychodów</span>
                </div>
                <dl className="grid grid-cols-2 gap-2 tabular-nums md:grid-cols-4">
                  {[
                    ["Przychód", amount(r.revenue, r.currency)],
                    ["Koszty", amount(r.cost, r.currency)],
                    ["Wynik", amount(r.profit, r.currency)],
                    ["Marża", r.margin === null ? "—" : r.margin.toFixed(1) + "%"],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-muted-foreground">{k}</dt>
                      <dd className="font-semibold">{v}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  Praca {(r.minutes / 60).toFixed(1)} h · w kosztach {amount(r.time, r.currency)} · średnie
                  opóźnienie{" "}
                  {r.delay === null ? "brak danych" : r.delay.toFixed(1) + " dni (" + r.paid + " fakt.)"}
                </p>
                {r.share >= 30 && <p className="text-finance-warning">Duża zależność od jednego klienta.</p>}
                {r.missing && (
                  <p className="text-finance-warning">
                    Niepełne dane. Sprawdź przypisanie faktur, czasu i kosztów w projektach.
                  </p>
                )}
              </article>
            ))}
            {filtered && filtered.length > limit && (
              <Button className="mt-3" variant="outline" onClick={() => more(limit + 20)}>
                Pokaż więcej
              </Button>
            )}
          </>
        )}
      </details>
    </section>
  );
}
