"use client";
import { useState, useEffect } from "react";
import type { Bill } from "@/lib/assistant/analysis";
import { useAppStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { useLayoutPrefs } from "./layout";
const api = "/api/assistant/archive";
async function request(path: string, body?: object) {
  const r = await fetch(api + path, {
    cache: "no-store",
    ...(body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Nie udało się odczytać danych.");
  return data;
}
function Rows({ rows }: { rows: Bill[] }) {
  const [q, set] = useState("");
  const { masked } = useLayoutPrefs();
  return (
    <div className="space-y-2">
      <input
        className="w-full rounded-lg border bg-background p-2"
        aria-label="Filtruj historię"
        value={q}
        placeholder="Numer lub kontrahent"
        onChange={(e) => set(e.target.value)}
      />
      <div className="max-h-64 divide-y overflow-auto">
        {rows
          .filter((r) => (r.number + " " + r.party).toLowerCase().includes(q.toLowerCase()))
          .map((r) => (
            <div key={r.id} className="flex flex-wrap justify-between gap-2 py-2 [overflow-wrap:anywhere]">
              <div>
                <b>{r.number}</b> · {r.party}
                <p className="text-xs">
                  {r.kind === "sale" ? "Sprzedaż" : "Zakup"} · {r.date} · termin {r.due || "—"}
                </p>
              </div>
              <div className="tabular-nums">
                {masked ? (
                  "••••"
                ) : (
                  <>
                    {r.gross.toFixed(2)} {r.currency}
                    <p className="text-xs">Zapłacono {r.paid.toFixed(2)}</p>
                  </>
                )}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
export function Archive({ rows }: { rows: Bill[] }) {
  const {masked}=useLayoutPrefs();
  const company = useAppStore((s) => s.company),
    companyId = useAppStore((s) => s.selectedCompanyId);
  const [list, set] = useState<{ id: string; createdAt: string }[]>([]),
    [write, allow] = useState(false),
    [busy, lock] = useState(false),
    [message, notify] = useState(""),
    [active, select] = useState<{ id: string; rows: Bill[] }>(),
    [rev, reload] = useState(0);
  useEffect(() => {
    let live = true;
    request("?companyId=" + companyId)
      .then((d) => {
        if (live) {
          set(d.list);
          allow(d.write);
        }
      })
      .catch((e) => {
        if (live) notify(e.message);
      });
    return () => {
      live = false;
    };
  }, [companyId, rev]);
  async function send(action: string, id?: string) {
    if (busy || !companyId) return;
    if (action === "undo" && !confirm("Usunąć wybraną partię z archiwum? Oryginalny plik pozostanie u Ciebie."))
      return;
    lock(true);
    notify("");
    try {
      if (action === "view" && id) {
        const d = await request("?companyId=" + companyId + "&id=" + id);
        select({ id, rows: d.rows });
        return;
      }
      const d = await request("", { companyId, action, id, rows: action === "save" ? rows : undefined });
      notify(
        d.undone
          ? "Wycofano import."
          : "Zapisano " + d.added + " · pominięto duplikaty " + (rows.length - d.added) + ".",
      );
      select(undefined);
      reload((v) => v + 1);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      lock(false);
    }
  }
  return (
    <section className="surface-card space-y-3 p-5 text-sm">
      <h2 className="text-lg font-semibold">Archiwum z poprzedniego programu</h2>
      <p>
        Tylko wyraźny zapis przenosi rozpoznane dane do archiwum firmy <b>{company?.companyName}</b>. Osoby z
        prawem eksportu mogą je czytać. Zestawienie nie tworzy faktur, nie zmienia numeracji ani podatków i nie
        trafia do KSeF.
      </p>
      {write && rows.length > 0 && (
        <details className="space-y-3">
          <summary className="cursor-pointer text-primary">Sprawdź i zapisz partię ({rows.length})</summary>
          {!masked&&Array.from(new Set(rows.map(r=>r.currency))).map(currency=>{
           const items=rows.filter(r=>r.currency===currency);
           const sum=(k:"paid"|"gross")=>(items.reduce((a,r)=>a+Math.round(r[k]*100),0)/100).toFixed(2);
           return <p key={currency}>{currency} · {items.length} dok. · brutto {sum("gross")} · zapłacono {sum("paid")}</p>
          })}
          <Rows rows={rows} />
          <Button disabled={busy} onClick={() => send("save")}>
            Zapisz w archiwum ({rows.length})
          </Button>
        </details>
      )}
      <p role="status">{message}</p>
      <div className="max-h-52 divide-y overflow-auto">
        {list.map((b) => (
          <div key={b.id} className="flex flex-wrap justify-between gap-2 py-2">
            <button
              className="text-left text-primary underline"
              disabled={busy}
              onClick={() => send("view", b.id)}
            >
              {new Date(b.createdAt).toLocaleString("pl-PL")} · {b.id.slice(-6)}
            </button>
            {write && (
              <button disabled={busy} onClick={() => send("undo", b.id)}>
                Wycofaj import
              </button>
            )}
          </div>
        ))}
      </div>
      {active && (
        <>
          <h3>Partia {active.id.slice(-6)}</h3>
          <Rows key={active.id} rows={active.rows} />
        </>
      )}
    </section>
  );
}
