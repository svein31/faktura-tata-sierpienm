"use client";
import { useAppStore } from "@/lib/store";
import type { ImportRow, ImportResult } from "@/lib/contractor-import-fields";
import { useState, useRef } from "react";
import { trial } from "@/lib/assistant/trial";
import { warsawDate } from "@/lib/scheduling";
import { Report } from "./report";
import {Archive} from "./archive"
import { Button } from "@/components/ui/button";
import Link from "next/link";
export function Trial() {
  const [kind, setKind] = useState<"sale" | "expense">("sale"),
    [result, setResult] = useState<ReturnType<typeof trial>>(),
    [error, setError] = useState("");
  const seq = useRef(0);
  const reset = () => {
    seq.current++;
    setResult(undefined);
    setError("");
  };
  async function read(file?: File) {
    reset();
    if (!file) return;
    const ticket = seq.current;
    try {
      if (file.size > 262144) throw new Error("Plik przekracza 256 KB.");
      const parsed = trial(
        new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()),
        warsawDate(),
        kind,
      );
      if (ticket === seq.current) setResult(parsed);
    } catch (e) {
      if (ticket === seq.current) setError(e instanceof Error ? e.message : "Błąd odczytu CSV.");
    }
  }
  return (
    <div className="space-y-5">
      <section className="surface-card space-y-4 p-5 text-sm">
        <h2 className="text-lg font-semibold">Sprawdź dane z innego programu</h2>
        <p>
          Analiza odbywa się w przeglądarce. Oryginał pliku pozostaje na urządzeniu. Nic nie zapisze się w rozliczeniach ani nie
          zostanie wysłane do KSeF lub klientów.
        </p>
        <p className="text-muted-foreground">
          Wybierz CSV w UTF-8 z maksymalnie 200 zwykłymi fakturami jednego rodzaju, bez korekt i proform. Wymagane
          kolumny to Numer, Data wystawienia, Brutto, Waluta oraz Zapłacono (kwota) lub Status. Dodaj Termin płatności i
          Kontrahenta, aby rozszerzyć analizę.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <select
            className="rounded-lg border bg-card p-2"
            aria-label="Rodzaj pliku"
            value={kind}
            onChange={(e) => {
              reset();
              setKind(e.target.value === "expense" ? "expense" : "sale");
            }}
          >
            <option value="sale">Sprzedaż</option>
            <option value="expense">Zakupy</option>
          </select>
          <input
            aria-label="Próbny import CSV"
            type="file"
            accept=".csv,text/csv"
            className="max-w-full file:mr-3 file:rounded-lg file:bg-primary file:px-4 file:py-2 file:text-primary-foreground"
            onChange={(e) => {
              void read(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <a className="text-primary underline" href="/proba-faktur.csv" download>
            Pobierz przykład
          </a>
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {result && (
          <div className="space-y-2">
            <p role="status">
              Rozpoznane wiersze · {result.valid.length} &nbsp; Pominięte · {result.issues.length}
            </p>
            {!!result.issues.length && (
              <details>
                <summary>Sprawdź pominięte wiersze</summary>
                {result.issues.map((m) => (
                  <p key={m}>{m}</p>
                ))}
              </details>
            )}
            <Contacts key={seq.current} rows={result.contacts} />
            <Button variant="outline" onClick={reset}>
              Wyczyść próbę
            </Button>
          </div>
        )}
      </section>
      <Archive rows={result?.valid??[]} />
      {result && <Report key={seq.current} data={result.report} trial />}
      <div className="surface-card space-y-2 p-5 text-sm">
        <h2 className="font-semibold">Przenieś dane na stałe</h2>
        <p>Zaimportuj kartoteki w odpowiednim module. Przed zapisem sprawdź mapowanie kolumn.</p>
        <div className="flex flex-wrap gap-4 text-primary">
          <Link href="/contractors">Kontrahenci →</Link>
          <Link href="/products">Produkty i usługi →</Link>
        </div>
      </div>
    </div>
  );
}

function Contacts({ rows }: { rows: ImportRow[] }) {
  const company = useAppStore((s) => s.company);
  const [results, setResults] = useState<ImportResult[]>(),
    [selected, select] = useState<number[]>([]);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [count, setCount] = useState<number>();
  const saving = useRef(false);
  if (!company || !(company.currentUserRole === "owner" || company.currentUserPermissions?.canIssueInvoices))
    return null;
  const companyId = company.id;
  async function send(action: "preview" | "import") {
    if (saving.current || companyId !== useAppStore.getState().selectedCompanyId) return;
    const chosen = action === "preview" ? rows : rows.filter((_, i) => selected.includes(i));
    if (!chosen.length) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/contractors/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, action, rows: chosen }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      if (action === "preview") setResults(d.results);
      else setCount(d.created);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <details className="space-y-3 rounded-xl border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Przenieś kontrahentów z tego pliku</summary>
      {!rows.length ? (
        <p>Potrzebne są kolumny Kontrahent oraz NIP kontrahenta. Import dotyczy polskich firm.</p>
      ) : count !== undefined ? (
        <p role="status">
          Dodano do kartoteki · {count}. Pominięto · {selected.length - count}.
        </p>
      ) : (
        <>
          <p>
            Po kliknięciu „Sprawdź w kartotece” wyślesz na serwer nazwy, NIP i adresy kontrahentów do porównania z
            kartoteką firmy <strong>{company.companyName}</strong>. Import kontaktów nie przesyła kwot ani faktur.
          </p>
          {!results ? (
            <Button variant="outline" disabled={busy} onClick={() => send("preview")}>
              Sprawdź w kartotece
            </Button>
          ) : (
            <>
              <div className="max-h-64 divide-y overflow-auto">
                {results.map((r, i) => (
                  <label key={i} className="flex items-start gap-3 py-3 [overflow-wrap:anywhere]">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0"
                      disabled={busy || r.status !== "ready"}
                      checked={selected.includes(i)}
                      onChange={(e) => select(e.target.checked ? [...selected, i] : selected.filter((n) => n !== i))}
                    />
                    <span>
                      {r.name} · {r.nip}
                      <span className="block text-xs text-muted-foreground">
                        {[rows[i].street, rows[i].postal, rows[i].city].filter(Boolean).join(" ")} {r.reason}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <Button disabled={busy || !selected.length} onClick={() => send("import")}>
                Zapisz wybranych ({selected.length})
              </Button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </details>
  );
}
