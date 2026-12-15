"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import type { Analysis } from "@/lib/assistant/analysis";
import { useLayoutPrefs } from "./layout";
const money = (n: number, currency: string) => (n / 100).toLocaleString("pl-PL", { style: "currency", currency });
export function Monthly({ data }: { data: Analysis & { limited: boolean } }) {
  const { masked } = useLayoutPrefs();
  const section = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!masked && section.current && new URLSearchParams(location.search).get("report") === "month") {
      section.current.open = true;
      section.current.scrollIntoView({ block: "start" });
    }
  }, [masked]);
  if (masked) return null;
  return (
    <details ref={section} className="surface-card scroll-mt-24 space-y-4 p-5 text-sm">
      <summary className="cursor-pointer text-base font-semibold">Raport miesięczny i stałe opłaty</summary>
      <p className="text-muted-foreground">
        Kwoty brutto według daty wystawienia. Pomijamy korekty, niezatwierdzone koszty i wykryte powtórzenia.
        Zaległości dotyczą dokumentów z danego miesiąca według stanu na dziś.{" "}
        {data.limited && "Zestawienie jest częściowe."}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {data.months.map((m) => (
          <div key={m.month} className="rounded-xl border p-4">
            <h3 className="font-semibold">{m.month}</h3>
            {!m.rows.length && <p className="mt-2 text-muted-foreground">Brak dokumentów w tym okresie.</p>}
            {m.rows.map((r) => (
              <dl key={r.currency} className="mt-3 space-y-1 border-t pt-2 tabular-nums">
                {[
                  ["Sprzedaż", r.sales],
                  ["Zakupy", r.cost],
                  ["Klienci zalegają", r.late],
                  ["Zaległe zakupy", r.unpaid],
                ].map(([label, n]) => (
                  <div key={label} className="flex flex-wrap justify-between gap-1">
                    <dt>{label}</dt>
                    <dd className="font-medium">{money(Number(n), r.currency)}</dd>
                  </div>
                ))}
              </dl>
            ))}
          </div>
        ))}
      </div>
      <h3 className="font-semibold">Które opłaty nadal są potrzebne?</h3>
      <p className="text-muted-foreground">
        Trzy podobnie rozłożone zakupy mogą oznaczać abonament. Roczna kwota to 12 ostatnich miesięcznych stawek
        przy założeniu niezmienionej ceny. Sprawdź wykorzystanie usługi u dostawcy.
      </p>
      {!data.subscriptions.length && <p>Brak regularnych opłat do sprawdzenia.</p>}
      {data.subscriptions.map((s) => (
        <Link
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 hover:text-primary"
          key={s.href}
          href={s.href}
        >
          <span className="break-all">
            {s.party} · {s.date}
          </span>
          <b>{money(s.annual, s.currency)} / rok →</b>
        </Link>
      ))}
    </details>
  );
}
