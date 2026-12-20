"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, Copy, FilePenLine, Plug, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/lib/store";
import { formatMoney } from "@/lib/format";
import { warsawDate, addCalendarDays } from "@/lib/scheduling";
import type { Connection, Proposal } from "@/lib/mcp/model";

const endpoint = "https://fakturaprosto.pl/mcp";
const date = (v: string) => new Date(v).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" });
export default function Connections({ companyId }: { companyId: string }) {
  const router = useRouter();
  const [rows, setRows] = useState<Connection[] | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [version, reload] = useState(0),
    [copied, copy] = useState(false),
    [blocked, block] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setError("");
    setRows(null);
    fetch("/api/mcp/access?companyId=" + encodeURIComponent(companyId), {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        const value = await r.json();
        if (abort.signal.aborted) return;
        block(r.status === 403);
        if (!r.ok) throw Error(value.error || "Nie udało się odczytać połączeń.");
        setRows(value.connections);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [companyId, version]);
  async function remove(row: Connection, p?: Proposal) {
    if (
      busy ||
      !window.confirm(
        p
          ? "Usunąć ten szkic z listy AI?"
          : "Odłączyć " + row.provider + " od wszystkich firm tego połączenia i usunąć jego szkice?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/mcp/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, id: row.id, action: p ? "discard" : "revoke", proposalId: p?.id }),
      });
      if (!r.ok) throw Error((await r.json()).error || "Ponów próbę.");
      reload((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      setBusy(false);
    }
  }
  async function open(row: Connection, preview: Proposal) {
    if (busy || useAppStore.getState().selectedCompanyId !== companyId) return;
    if (
      preview.openedAt &&
      !window.confirm("Ten szkic już otwarto. Sprawdź faktury, aby uniknąć duplikatu. Otworzyć go ponownie?")
    )
      return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/mcp/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          id: row.id,
          action: "open",
          proposalId: preview.id,
          confirmOpenedAt: preview.openedAt,
        }),
      });
      const result = await r.json();
      if (!r.ok || !result.proposal) throw Error(result.error || "Nie można otworzyć szkicu.");
      const p: Proposal = result.proposal;
      const store = useAppStore.getState();
      if (companyId !== store.selectedCompanyId || companyId !== p.companyId) return;
      const today = warsawDate();
      store.setDraft(
        {
          id: "",
          number: "",
          type: "sale",
          status: "draft",
          documentStatus: "draft",
          sellerCompanyId: companyId,
          contractorId: p.contractorId,
          issueDate: today,
          saleDate: today,
          dueDate: addCalendarDays(today, p.term),
          paymentTermDays: p.term,
          paymentMethod: "transfer",
          language: "PL",
          currency: "PLN",
          lines: p.lines,
          createdAt: new Date().toISOString(),
        },
        true,
      );
      router.push("/invoices/new");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd połączenia.");
      setBusy(false);
    }
  }
  if (blocked)
    return (
      <p className="surface-card p-4 text-sm" role="status">
        {error}
      </p>
    );
  return (
    <section id="ai" className="surface-card scroll-mt-24 space-y-4 overflow-hidden p-4 text-sm sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2.5 text-primary">
            <Plug size={20} />
          </span>
          <div>
            <h2 className="text-lg font-semibold">ChatGPT i Claude</h2>
            <p className="text-muted-foreground">
              Pytaj o sprzedaż, sprawdzaj zaległości i przygotowuj szkice faktur.
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={() => reload((v) => v + 1)} disabled={busy}>
          <RefreshCw size={15} />
          Odśwież
        </Button>
      </header>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {rows === null && !error && <p role="status">Sprawdzam połączenia…</p>}
      {rows?.map((row) => (
        <div key={row.id} className="space-y-3 rounded-xl border p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <strong>{row.provider}</strong>
              <span className="ml-2 inline-flex rounded-md bg-muted px-2 py-1 text-xs">
                {!row.active ? "Sesja zakończona" : row.drafts ? "Odczyt i szkice" : "Tylko odczyt"}
              </span>
              <p className="mt-1 break-words">{row.companies.join(" · ")}</p>
              <p className="text-xs text-muted-foreground">
                {row.lastUsed ? "Ostatnia aktywność " + date(row.lastUsed) + " · " : ""}
                {row.active
                  ? "Dostęp najpóźniej do " + date(row.expiresAt)
                  : "Połącz ponownie w ustawieniach asystenta"}
              </p>
            </div>
            <Button variant="outline" disabled={busy} onClick={() => remove(row)}>
              Odłącz
            </Button>
          </div>
          {row.drafts && (
            <p className="flex items-center gap-2 font-semibold">
              <FilePenLine size={16} />
              Szkice AI w tej firmie ({row.proposals.length})
            </p>
          )}
          {row.proposals.map((p) => (
            <details key={p.id} className="rounded-lg bg-muted/50 p-3">
              <summary className="cursor-pointer break-words font-medium">
                {p.openedAt ? "Już otwierano · " : ""}
                {p.buyer} · {formatMoney(p.gross)} brutto · {date(p.createdAt)}
              </summary>
              <ul className="my-3 divide-y">
                {p.lines.map((l) => (
                  <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="break-all">{l.name}</span>
                    <span>
                      {l.quantity} {l.unit} × {formatMoney(l.netPrice)} netto · VAT {l.vatRate}%
                    </span>
                  </li>
                ))}
              </ul>
              <p>
                {p.buyerNip && <>NIP {p.buyerNip} · </>}Netto {formatMoney(p.net)} · VAT {formatMoney(p.vat)} ·
                Termin {p.term} dni
              </p>
              <p className="my-2 text-xs text-muted-foreground">
                Sprawdź nabywcę, stawki i daty. Kreator podstawi dzisiejszą datę. Po użyciu usuń szkic z tej
                listy, aby nie wystawić faktury ponownie.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => open(row, p)}>
                  Otwórz w kreatorze
                </Button>
                <Button disabled={busy} variant="ghost" onClick={() => remove(row, p)}>
                  Usuń szkic
                </Button>
              </div>
            </details>
          ))}
        </div>
      ))}
      <div className="rounded-xl border bg-muted/25 p-4">
        <h3 className="font-semibold">
          {rows?.length ? "Dodaj kolejne połączenie" : "Połącz asystenta z firmą"}
        </h3>
        <p className="mt-2">1. Skopiuj adres serwera MCP.</p>
        <div className="my-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-2">
          <code className="break-all pl-1">{endpoint}</code>
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(endpoint);
                copy(true);
                setTimeout(() => copy(false), 2300);
              } catch {
                setError("Zaznacz adres i skopiuj go ręcznie.");
              }
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Skopiowano" : "Kopiuj adres"}
          </Button>
        </div>
        <p>
          2. Otwórz ustawienia swojego asystenta w nowej karcie. W ChatGPT wybierz „+” i „Add custom MCP server”.
          W Claude wybierz „Add custom connector”.
        </p>
        <div className="my-3 flex flex-wrap gap-2">
          {[
            ["ChatGPT", "https://chatgpt.com/plugins"],
            ["Claude", "https://claude.ai/customize/connectors"],
          ].map(([label, url]) => (
            <a
              key={label}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border bg-background px-4 font-medium hover:bg-muted"
              href={url}
            >
              Otwórz {label}
              <ArrowUpRight size={16} />
            </a>
          ))}
        </div>
        <p>
          3. Wklej adres i wybierz <strong>OAuth</strong> oraz rejestrację automatyczną <strong>DCR</strong>.
          Zaloguj się do FakturaProsto, zaznacz firmy i potwierdź dostęp. Szkice są opcjonalne.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Opcje mogą zależeć od planu i ustawień organizacji. Jeśli asystent nie obsługuje integracji, nie wklejaj
          do czatu kluczy ani haseł.
        </p>
      </div>
      <div className="flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck size={17} className="shrink-0 text-primary" />
        <span>
          Połączenie działa do wylogowania lub wygaśnięcia sesji. Zewnętrzny asystent otrzymuje dane wybranych
          firm. Nie może wystawiać, wysyłać ani opłacać dokumentów.
        </span>
      </div>
    </section>
  );
}
