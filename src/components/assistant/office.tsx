"use client";
import { useEffect, useState } from "react";
import { useAppStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { ViewControls } from "./layout";
type Summary = {
  owner: boolean;
  accountant: boolean;
  role: "owner" | "admin" | "accountant";
  revision: string;
  pending: number;
  count: number;
  closed: boolean;
};
function CompanyRow({ id, name, month, active }: { id: string; name: string; month: string; active: boolean }) {
  const [report, setReport] = useState<Summary>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const change = useAppStore((s) => s.setSelectedCompanyId);
  useEffect(() => {
    const c = new AbortController();
    setError("");
    setReport(undefined);
    fetch("/api/accountant/checkpoint?" + new URLSearchParams({ companyId: id, month }), {
      signal: c.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        if (!c.signal.aborted) setReport(d);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [id, month, refresh]);
  async function vote() {
    if (!report || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/accountant/checkpoint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: id,
          month,
          revision: report.revision,
          confirm: report.role === "owner" ? !report.owner : !report.accountant,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setReport(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd zapisu.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 border-t py-3 text-sm">
      <h3 className="break-words font-semibold">{name}</h3>
      {report && (
        <>
          <p>
            {report.count} dokumentów · Otwarte zadania {report.pending} ·{" "}
            {report.closed ? "Okres zamknięty" : "Okres otwarty"}
          </p>
          <p className="text-muted-foreground">
            Właściciel {report.owner ? "✓ potwierdzono" : "· oczekuje"} &nbsp; Księgowość{" "}
            {report.accountant ? "✓ potwierdzono" : "· oczekuje"}
          </p>
          {!active ? (
            <Button variant="outline" onClick={() => change(id)}>
              Przejdź do firmy
            </Button>
          ) : report.role !== "admin" && !report.closed && !report.pending ? (
            <Button disabled={busy} variant="outline" onClick={vote}>
              {report[report.role] ? "Wycofaj potwierdzenie" : "Potwierdzam komplet dokumentów"}
            </Button>
          ) : null}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="ml-2 min-h-9 text-primary" onClick={() => setRefresh((n) => n + 1)}>
        Odśwież
      </button>
    </div>
  );
}
export function Office({ month, active }: { month: string; active: string }) {
  const companies = useAppStore((s) => s.companies);
  const [open, setOpen] = useState(false),
    [limit, more] = useState(5);
  const list = companies
    .filter(
      (c) =>
        c.id === active ||
        c.currentUserRole === "owner" ||
        (c.currentUserPermissions?.canExport && ["admin", "accountant"].includes(c.currentUserRole || "")),
    )
    .sort((a, b) => Number(b.id === active) - Number(a.id === active));
  return (
    <div className="flex items-start gap-2">
      <details className="surface-card min-w-0 flex-1 p-4" onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-semibold">Firmy i potwierdzenia za {month}</summary>
        <p className="my-3 text-sm text-muted-foreground">
          Obie strony potwierdzają aktualną listę faktur i kosztów. Edycja dokumentów lub zadań wymaga ponownego
          potwierdzenia. Zamknięcie miesiąca jest osobną czynnością.
        </p>
        {open &&
          list
            .slice(0, limit)
            .map((c) => (
              <CompanyRow key={c.id + month} id={c.id} name={c.companyName} active={c.id === active} month={month} />
            ))}
        {list.length > limit && (
          <Button variant="outline" onClick={() => more((n) => n + 5)}>
            Więcej firm
          </Button>
        )}
      </details>
      <ViewControls />
    </div>
  );
}
