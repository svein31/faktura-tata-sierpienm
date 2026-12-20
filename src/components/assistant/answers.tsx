"use client";
import { useState } from "react";
import Link from "next/link";
import type { Analysis } from "@/lib/assistant/analysis";
import { normalize, requestTopic, expensePrice, parsePln } from "@/lib/assistant/advice";
import { useAppStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
const pln = (cents: number) => (cents / 100).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
export function Answer({ data, question }: { data: Analysis; question: string }) {
  const company = useAppStore((s) => s.company);
  const canIssue = company?.currentUserRole === "owner" || company?.currentUserPermissions?.canIssueInvoices;
  const [search, edit] = useState("");
  const [balance, set] = useState("");
  const [start, previous] = data.comparison.periods;
  const topic = requestTopic(question);
  const price = expensePrice(question);
  const cost = parsePln(balance);
  if (topic === "expense")
    return price === null ? (
      <p>Podaj jedną dodatnią kwotę z walutą, np. „Co jeśli wydam 500 zł?”.</p>
    ) : (
      <div className="space-y-2">
        <label>
          Wolne środki przed zakupem w PLN
          <input
            className="ml-1 max-w-full rounded-lg border bg-background p-2"
            value={balance}
            onChange={(e) => set(e.target.value)}
            inputMode="decimal"
          />
        </label>
        <p>
          {cost === null
            ? "Wpisz saldo po rezerwach."
            : pln(cost) + " − " + pln(price) + " = " + pln(cost - price)}{" "}
          · Jednorazowy wydatek, bez efektów podatkowych.
        </p>
      </div>
    );
  if (topic === "compare")
    return (
      <div className="space-y-2">
        <b>Sprzedaż i zakupy brutto · PLN</b>
        <details data-money><summary className="cursor-pointer">Źródła z bieżącego miesiąca · {data.sources.length}</summary><div className="max-h-64 divide-y overflow-auto">{data.sources.map(d=><Link className="block break-words py-2 text-primary" key={d.id} href={d.kind==="expense"?"/expenses?expenseId="+d.id:"/invoices/"+d.id}>{d.date} · {d.number} · {d.party} · {d.kind==="sale"?"+":"−"}{pln(Math.round(d.gross*100))}</Link>)}</div></details>
        {[start, previous].map((p) => (
          <div key={p.from} className="rounded-lg bg-muted p-3">
            <p>
              {p.from} – {p.to} · {p.count} dok.
            </p>
            <p>
              {pln(p.sales)} − {pln(p.costs)} = <strong>{pln(p.difference)}</strong>
            </p>
          </div>
        ))}
        <p>
          {start.count && previous.count
            ? "Zmiana sprzedaży " +
              pln(start.sales - previous.sales) +
              ", zmiana zakupów " +
              pln(start.costs - previous.costs) +
              ". Różnica po kosztach zmieniła się o " +
              pln(start.difference - previous.difference) +
              "."
            : "Brak dokumentów w jednym z okresów. Porównanie jest niepełne."}
        </p>
        <p className="text-xs">
          Porównanie takich samych części miesięcy według dat wystawienia. Nie uwzględnia korekt ani podatków.{" "}
          <Link className="text-primary underline" href="/invoices">
            Faktury
          </Link>{" "}
          ·{" "}
          <Link className="text-primary underline" href="/expenses">
            Wydatki
          </Link>
        </p>
      </div>
    );
  const rows = data.comparison.customers;
  if (topic === "ranking") {
    const ranked = rows
      .filter((c) => c.gross > 0)
      .sort((a, b) => b.gross - a.gross)
      .slice(0, 5);
    return (
      <div className="space-y-2">
        <b>Największa sprzedaż brutto w PLN w bieżącym miesiącu</b>
        {ranked.map((c) => (
          <Link
            className="flex flex-wrap justify-between gap-1 border-t pt-2 hover:underline"
            key={c.id}
            href={"/invoices/" + c.id}
          >
            <span>{c.name}</span>
            <b>{pln(c.gross)}</b>
          </Link>
        ))}
        {!ranked.length && <p>Brak sprzedaży do porównania.</p>}
        <p className="text-xs">
          Do 500 ostatnich klientów. Kliknij, aby zobaczyć ostatni dokument klienta. Rentowność zależy też od
          kosztów.
        </p>
      </div>
    );
  }
  if (topic !== "clone") return null;
  const lastMonth = /poprzedni|miesiac temu|zeszl/.test(normalize(question));
  const matches = rows.filter((c) => (!lastMonth || c.previous) && normalize(c.name).includes(normalize(search)));
  const named = matches.filter(
    (c) => normalize(c.name).length >= 3 && normalize(question).includes(normalize(c.name)),
  );
  return (
    <div className="space-y-3">
      <b>Wybierz wzór {lastMonth ? "z poprzedniego miesiąca" : "z ostatniej sprzedaży"}</b>
      <input
        aria-label="Wyszukaj klienta"
        value={search}
        onChange={(e) => edit(e.target.value)}
        placeholder="Nazwa klienta"
        className="block w-full rounded-lg border bg-background p-2"
      />
      {!(named.length || matches.length) && (
        <p>
          Brak pasujących faktur.{" "}
          <Link href="/invoices" className="underline">
            Otwórz dokumenty
          </Link>
        </p>
      )}
      {(named.length && !search ? named : matches).slice(0, 6).map((c) => {
        const src = lastMonth ? c.previous! : c;
        return (
          <div key={src.id} className="flex flex-wrap justify-between gap-2 border-t pt-2">
            <Link className="underline" href={"/invoices/" + src.id}>
              {c.name} · {src.number}
            </Link>
            {canIssue && (
              <Link
                className="font-semibold text-primary"
                prefetch={false}
                href={"/invoices/new?cloneFrom=" + encodeURIComponent(src.id)}
              >
                Przygotuj kopię →
              </Link>
            )}
          </div>
        );
      })}
      <p className="text-xs">
        Kopia otworzy się w formularzu. Sprawdź daty, ceny i odbiorcę przed samodzielnym wystawieniem.
      </p>
    </div>
  );
}
export function Explain({ id, query }: { id: string; query: string }) {
  const [busy, wait] = useState(false),
    [reply, set] = useState(""),
    [sent, ask] = useState("");
  return (
    <details className="space-y-2 border-t pt-3">
      <summary className="cursor-pointer font-medium">Dodatkowa analiza AI</summary>
      <p className="text-xs text-muted-foreground">
        Kliknięcie poniżej wyśle do OpenAI treść pytania, sumy sprzedaży i zakupów PLN, prognozę oraz liczbę spraw.
        Pomiń dane osobowe i numery faktur. Model może się pomylić. Sprawdź liczby w raporcie.
      </p>
      <Button
        disabled={busy || !query.trim()}
        onClick={async () => {
          wait(true);
          ask(query);
          set("");
          try {
            const res = await fetch("/api/assistant?companyId=" + encodeURIComponent(id), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ question: query, confirm: true }),
            });
            const result = await res.json();
            set(res.ok ? result.result : result.error || "Brak odpowiedzi");
          } catch {
            set("Połączenie przerwane.");
          } finally {
            wait(false);
          }
        }}
      >
        {busy ? "Analizuję…" : "Wyślij pytanie i zestawienie do AI"}
      </Button>
      {reply && (
        <div role="status" className="space-y-2 rounded-xl bg-muted p-3 [overflow-wrap:anywhere]">
          <b>{sent}</b>
          <p className="whitespace-pre-line">{reply}</p>
        </div>
      )}
    </details>
  );
}
