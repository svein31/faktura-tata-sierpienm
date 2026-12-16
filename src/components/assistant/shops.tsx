"use client";
import { useEffect, useState } from "react";
import type { Summary } from "@/lib/assistant/shops";
import { Button } from "@/components/ui/button";
export function ShopOrders({
  companyId,
  used,
  pick,
}: {
  companyId: string;
  used: string[];
  pick: (r: Summary) => void;
}) {
  const [list, set] = useState<string[]>([]),
    [orders, load] = useState<(Summary & { imported?: boolean; changed?: boolean })[]>(),
    [next, advance] = useState<{ shop: string; cursor: string }>(),
    [msg, tell] = useState(""),
    [busy, lock] = useState(false);
  const url = "/api/orders/shop?companyId=" + companyId;
  useEffect(() => {
    const c = new AbortController();
    fetch(url, { signal: c.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.list && !c.signal.aborted) set(d.list);
      })
      .catch(() => {});
    return () => c.abort();
  }, [url]);
  async function open(shop: string, cursor = "") {
    lock(true);
    tell("");
    if (!cursor) {
      load(undefined);
      advance(undefined);
    }
    try {
      const r = await fetch(url + "&shop=" + encodeURIComponent(shop) + "&cursor=" + encodeURIComponent(cursor), {
          cache: "no-store",
        }),
        d = await r.json();
      if (!r.ok) throw Error(d.error);
      load((old) => [...new Map([...(cursor ? old || [] : []), ...d.orders].map((o) => [o.number, o])).values()]);
      advance(d.next ? { shop, cursor: d.next } : undefined);
    } catch (e) {
      tell(e instanceof Error ? e.message : "Brak połączenia.");
    } finally {
      lock(false);
    }
  }
  if (!list.length) return null;
  return (
    <details className="surface-card space-y-3 p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Zamówienia ze sklepów</summary>
      <p>
        Pobierz kolejne partie zamówień w PLN, EUR lub USD. Porównaj kwoty, rabaty i status ze sklepem, a następnie
        wybierz kontrahenta. Zapis wymaga potwierdzenia.
      </p>
      <div className="flex flex-wrap gap-2">
        {list.map((s) => (
          <Button variant="outline" key={s} disabled={busy} onClick={() => open(s)}>
            {s}
          </Button>
        ))}
      </div>
      <p role="status">
        {busy ? "Pobieranie…" : msg || (orders && !orders.length ? "Brak obsługiwanych zamówień." : "")}
      </p>
      {orders?.map((o) => (
        <div
          key={o.number}
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 [overflow-wrap:anywhere]"
        >
          <span>
            {o.number} · {o.amount.toFixed(2)} {o.currency}{" "}
            {o.changed && (
              <strong className="text-finance-warning">Kwota lub waluta uległa zmianie. Sprawdź zlecenie.</strong>
            )}
          </span>
          <Button variant="outline" disabled={o.imported || used.includes(o.number)} onClick={() => pick(o)}>
            {o.imported || used.includes(o.number) ? "Na liście" : "Przygotuj zlecenie"}
          </Button>
        </div>
      ))}
      {next && (
        <Button variant="outline" disabled={busy} onClick={() => open(next.shop, next.cursor)}>
          Pobierz kolejną partię
        </Button>
      )}
    </details>
  );
}
