"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { parseBankAmount } from "@/lib/banking/allocation";
import { formatMoney } from "@/lib/format";
import { useLayoutPrefs } from "./layout";
type Pulse = { period: string; sales: number; costs: number; excluded: number; scans: number; review: number };
export function Budget({ companyId, checked }: { companyId: string; checked: string }) {
  const [state, set] = useState<Pulse | null>(),
    [reserve, type] = useState("");
  const { masked } = useLayoutPrefs();
  useEffect(() => {
    const ac = new AbortController();
    set(undefined);
    fetch("/api/tax-estimate?mode=cit&view=pulse&companyId=" + companyId, {
      signal: ac.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const v = await r.json();
        if (!ac.signal.aborted) set(v);
      })
      .catch(() => {
        if (!ac.signal.aborted) set(null);
      });
    return () => ac.abort();
  }, [companyId, checked]);
  if (!state)
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {state === null ? "Podsumowanie kosztów jest niedostępne. Odśwież pulpit." : "Sprawdzam koszty…"}
      </p>
    );
  const money = (v: number) => (masked ? "••••" : formatMoney(v / 100, "PLN"));
  const left = state.sales - state.costs,
    amount = parseBankAmount(reserve);
  const lines = [
    ["Przychód", money(state.sales)],
    ["Koszty", money(state.costs)],
    ["Wynik", money(left)],
    ["Po rezerwie", amount === null ? "—" : money(left - Math.round(amount * 100))],
  ];
  return (
    <section className="surface-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Wynik na dokumentach · {state.period}</h2>
        <Link prefetch={false} href={"/tax-estimate?month=" + state.period} className="text-sm font-medium text-primary">
          Sprawdź składniki ↗
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {lines.map(([label, value], i) => (
          <div key={label} className={"min-w-0 rounded-xl p-3 " + (i === 2 ? "bg-primary/10" : "bg-muted/50")}>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 break-words text-lg font-semibold tracking-tight tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <div>
          Netto w PLN według dat z prognozy. Wynik nie określa salda konta.
          <br />
          Pominięte · {state.excluded} · Do weryfikacji · {state.review} · Skany w skrzynce · {state.scans}
        </div>
        {!masked && (
          <label className="flex items-center gap-2">
            Twoja rezerwa w zł
            <Input
              className="max-w-32"
              inputMode="decimal"
              placeholder="0,00"
              value={reserve}
              onChange={(e) => type(e.target.value)}
            />
          </label>
        )}
      </div>
    </section>
  );
}
