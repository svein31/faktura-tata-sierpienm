"use client";
import { useState } from "react";
import Link from "next/link";
import { ChartNoAxesCombined, TrendingUp, Users, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import type { Analysis } from "@/lib/assistant/analysis";
import { decision, decisions, customers, dailyBuffer } from "@/lib/assistant/decision";
const money = (n: number) => formatMoney(n, "PLN");
type Ranking = { standalone:number; clients: ReturnType<typeof customers>; limited: boolean; omitted: number; projects: number };
const grid = "grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3";
const muted = "text-sm text-muted-foreground";
const tabStyle = "flex min-h-11 items-center gap-2 rounded-lg px-3 text-left font-medium hover:bg-primary/10";
export function Decisions({ data, id }: { data: Analysis & { today: string; limited: boolean }; id: string }) {
  const [tab, open] = useState(0),
    [kind, pick] = useState(0),
    [start, begin] = useState(1);
  const h = data.history;
  const [values, set] = useState(["", String(h.sales), String(h.costs), "0", "0", "0"]);
  const [rank, show] = useState<Ranking>(),
    [message, say] = useState("");
  const [pending, wait] = useState(false);
  const result = decision(data.today, kind, values, start);
  const last = result?.[11],
    loss = result?.find((r) => r.after < 0);
  const max = Math.max(...(result || []).flatMap((r) => [Math.abs(r.base), Math.abs(r.after)]), 1);
  const highest = h.clients[0];
  const reserve = Number(values[5].replace(",", "."));
  const buffer = result
    ? dailyBuffer(
        Number(values[0].replace(",", ".")) -
          reserve -
          (data.overdue.find((v) => v.currency === "PLN")?.amount ?? 0),
        data.outlook.calendar,
        data.today,
      )
    : null;
  function update(i: number, v: string) {
    set(values.map((s, k) => (k === i ? v : s)));
  }
  async function load() {
    if (pending) return;
    wait(true);
    say("");
    show(undefined);
    try {
      const r = await fetch("/api/assistant/customers?companyId=" + id, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      show(d);
    } catch (e) {
      say(e instanceof Error ? e.message : "Brak danych.");
    } finally {
      wait(false);
    }
  }
  return (
    <Card id="decyzje" className="scroll-mt-24 space-y-4 p-4 text-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <ChartNoAxesCombined className="size-5 text-primary" />
          Decyzje finansowe
        </h2>
        <div className="flex flex-wrap gap-1">
          {["Symulacja", "Rentowność", "Kontrola"].map((t, i) => {
            const Icon = [TrendingUp, Users, ShieldCheck][i];
            return (
              <button
                type="button"
                className={tabStyle + (tab === i ? " bg-primary/10 text-primary" : " text-muted-foreground")}
                aria-pressed={tab === i}
                key={t}
                onClick={() => {
                  open(i);
                  if (i === 1 && !rank) void load();
                }}
              >
                <Icon className="size-4" />
                {t}
              </button>
            );
          })}
        </div>
      </div>
      {data.limited && (
        <p className="text-finance-warning">Lista dokumentów jest niepełna. Zweryfikuj założenia ręcznie.</p>
      )}
      {tab === 0 && (
        <>
          <p className={muted}>
            12 miesięcy od kolejnego miesiąca. Kwoty w PLN. Domyślne wpływy i wydatki to średnia brutto z
            dokumentów za {h.months[0]} – {h.months[2]}, bez korekt. Uzupełnij koszty spoza faktur i uwzględnij
            terminy płatności.
          </p>
          {h.coverage < 3 && (
            <p className="text-finance-warning">
              Miesiące z dokumentami · {h.coverage} z 3. Puste miesiące liczymy jako zero.
            </p>
          )}
          <div className={grid}>
            <label>
              Co planujesz?
              <Select
                value={kind}
                onChange={(e) => {
                  pick(Number(e.target.value));
                  set(values.map((v, i) => ([3, 4].includes(i) ? "0" : v)));
                }}
              >
                {decisions.map((v, i) => (
                  <option value={i} key={v}>
                    {v}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Od miesiąca
              <Select value={start} onChange={(e) => begin(Number(e.target.value))}>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}. miesiąc
                  </option>
                ))}
              </Select>
            </label>
            {[
              "Saldo początkowe",
              "Wpływy miesięczne",
              "Wydatki miesięczne",
              [
                "Miesięczny koszt pracodawcy",
                "Cena zakupu",
                "Rata leasingu",
                "Zmiana cen (%)",
                "Utracone wpływy miesięczne",
                "Dodatkowy koszt miesięczny",
              ][kind],
              "Opłata wstępna",
              "Miesięczna rezerwa poza wydatkami",
            ].map((label, i) =>
              i === 4 && kind !== 2 ? null : (
                <label key={i}>
                  {label}
                  <Input
                    autoComplete="off"
                    inputMode="decimal"
                    value={values[i]}
                    onChange={(e) => update(i, e.target.value)}
                    placeholder="Wpisz kwotę"
                  />
                </label>
              ),
            )}
          </div>
          {kind === 4 && h.clients.length > 0 && (
            <label className="block">
              Przenieś średnie wpływy z dokumentów klienta
              <Select
                value=""
                onChange={(e) => {
                  if (e.target.value) update(3, e.target.value);
                }}
              >
                <option value="">Wybierz klienta</option>
                {h.clients.map((c, i) => (
                  <option key={i} value={c.amount}>
                    {c.name} · {money(c.amount)}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {result && last && buffer ? (
            <>
              <div className={grid}>
                {(
                  [
                    ["Bez zmiany", last.base],
                    ["Po zmianie", last.after],
                    ["Różnica po roku", last.delta],
                  ] as const
                ).map(([name, value]) => (
                  <div key={name} className="min-w-0 rounded-lg bg-muted/50 p-3">
                    <p className={muted}>{name}</p>
                    <p
                      className={
                        "break-words text-xl font-semibold tabular-nums " +
                        (value < 0 ? "text-finance-warning" : "")
                      }
                    >
                      {money(value)}
                    </p>
                  </div>
                ))}
              </div>
              {loss && (
                <p className="font-medium text-finance-warning">
                  Pierwsze ujemne saldo na koniec miesiąca · {loss.month} · {money(loss.after)}
                </p>
              )}
              <div
                aria-hidden="true"
                className="grid h-32 grid-cols-12 gap-1 rounded-xl border bg-muted/20 p-2 sm:gap-3"
              >
                {result.map((r) => (
                  <div key={r.month} className="relative flex items-center justify-center">
                    <div className="absolute inset-x-0 top-1/2 border-t" />
                    {[r.base, r.after].map((n, i) => (
                      <span
                        key={i}
                        className={
                          "absolute w-[38%] rounded-sm " +
                          (i ? "right-[9%] bg-primary" : "left-[9%] bg-muted-foreground/50")
                        }
                        style={{ height: (Math.abs(n) * 48) / max + "%", [n < 0 ? "top" : "bottom"]: "50%" }}
                      />
                    ))}
                  </div>
                ))}
              </div>
              <p className={muted}>
                Szary słupek pokazuje saldo bez zmiany, kolorowy po zmianie. Linia oznacza zero.
              </p>
              <details>
                <summary className="cursor-pointer font-medium">Pokaż 12 miesięcy</summary>
                {result.map((r) => (
                  <div key={r.month} className="flex flex-wrap justify-between gap-2 border-b py-2 tabular-nums">
                    <b>{r.month}</b>
                    <span>Bez zmiany {money(r.base)}</span>
                    <span>Po zmianie {money(r.after)}</span>
                  </div>
                ))}
              </details>
              <div className="space-y-1 rounded-lg border p-3">
                <h3 className="font-semibold">Najbliższe 90 dni według terminów dokumentów</h3>
                <p>
                  {buffer.first ? "Pierwszy niedobór " + buffer.first.date : "Bez prognozowanego niedoboru"} ·
                  minimum {money(buffer.low.amount)} w dniu {buffer.low.date}.
                </p>
                <p className={muted}>
                  Osobna prognoza od dziś. Od salda odejmujemy zaległe zobowiązania i jedną rezerwę. Uwzględniamy
                  historyczne opóźnienia wpływów, bez planowanej decyzji i zaległych należności.
                </p>
              </div>
            </>
          ) : (
            <p role="status">
              Uzupełnij saldo i kwoty do dwóch miejsc po przecinku. Utrata wpływów nie może przekraczać
              miesięcznych wpływów. Zmiana ceny od −100% do +1000%.
            </p>
          )}
          <p className={muted}>
            Stały wolumen sprzedaży i miesięczne przepływy. Rezerwa pomniejsza dostępne środki co miesiąc. Bez
            automatycznego naliczania podatków i odsetek. Pola symulacji pozostają w tej karcie.
          </p>
        </>
      )}
      {tab === 1 && (
        <>
          <p className={muted}>
            Sprzedaż netto w PLN z projektów jednego klienta i faktur poza projektami. Przy niepełnych kosztach wynik jest orientacyjny. Koszty obejmują
            zarejestrowany czas i materiały zgodnie z ustawieniem projektu. Marża dotyczy wyłącznie powiązanych
            danych.
          </p>
          {highest && (
            <p className={highest.share >= 40 ? "text-finance-warning" : ""}>
              {highest.name} · {highest.share}% sprzedaży brutto w PLN z trzech pełnych miesięcy.{" "}
              {highest.share >= 40 ? "Duża zależność od jednego odbiorcy." : ""}
            </p>
          )}
          {pending && <p role="status">Analizuję projekty…</p>}
          {message && <p role="alert">{message}</p>}
          {rank && (
            <>
              <p>
                Uwzględnione projekty · {rank.projects}. Pominięte · {rank.omitted} (różne waluty, brak lub wielu
                klientów). Faktury bez projektu · {rank.standalone}.
              </p>
              {rank.clients.map((row) => (
                <div key={row.id} className="space-y-2 border-t pt-3">
                  <h3 className="break-words font-semibold">
                    {row.name} {row.incomplete && "· niepełne koszty lub dokumenty"}
                  </h3>
                  <div className={grid}>
                    <span>Przychód {money(row.revenue)}</span>
                    <span>Koszty {money(row.cost)}</span>
                    <strong className={row.profit < 0 ? "text-finance-warning" : ""}>
                      Wynik {money(row.profit)}
                    </strong>
                    <span>Marża {row.incomplete||row.margin === null ? "—" : row.margin + "%"}</span>
                    {row.minutes>0&&<span>Przychód na godzinę {money(row.revenue*60/row.minutes)}</span>}<span>Czas {(row.minutes / 60).toFixed(1)} godz.</span>
                    <span>Śr. opóźnienie {row.delay === null ? "brak danych" : row.delay + " dni"}</span>
                  </div>
                </div>
              ))}
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/projects" className="font-medium text-primary">
              Przypisz faktury, koszty i czas w projektach →
            </Link>
            <Button variant="outline" onClick={load} disabled={pending}>
              Odśwież ranking
            </Button>
          </div>
        </>
      )}
      {tab === 2 && (
        <>
          <p className={muted}>
            Sprawdź numery sprzedaży pomiędzy wskazanymi dokumentami. Zmiana serii, anulowanie lub korekta
            też mogą powodować lukę.
          </p>
          {data.numbering.length ? (
            data.numbering.map((s) => (
              <p key={s} className="break-words text-finance-warning">
                {s}
              </p>
            ))
          ) : (
            <p>Brak wykrytych luk w obsługiwanym formacie.</p>
          )}
          <Link href="/invoices" className="block text-primary">
            Przejrzyj sprzedaż →
          </Link>
          <p>
            Pozycje bez kompletnych danych · {data.unknown}. Sygnały do weryfikacji · {data.tips.length}.
          </p>
          {data.tips.slice(0, 5).map((t, i) => (
            <Link key={i} href={t.href} className="block space-y-1 break-words border-t pt-3">
              <strong>{t.title}</strong>
              <p className={muted}>{t.reason}</p>
              <span className="text-primary">{t.action} →</span>
            </Link>
          ))}
        </>
      )}
    </Card>
  );
}
