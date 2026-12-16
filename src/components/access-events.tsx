"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAppStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
type Entry = { id: string; action: string; description: string; createdAt: string };
type Info = { log: Entry[]; count: number; mfa: boolean; failures: number; alert?: string };
type Change = {
  actor: string;
  action: string;
  date: string;
  role?: string;
  previous?: string;
  name?: string;
  changed?: string[];
};
const labels: Record<string, string> = {
  "access.new": "Nowa przeglądarka",
  "access.failed": "Nieudana próba",
  "access.ok": "Zalogowano",
  team_permission_change: "Zmiana uprawnień",
  team_revoke: "Odebrano dostęp",
  team_invite: "Zaproszenie",
  team_invite_revoke: "Cofnięto zaproszenie",
  team_invite_accept: "Przyjęto zaproszenie",
};
const perms: Record<string, string> = {
  canIssueInvoices: "fakturowanie",
  canCreateCorrections: "korekty",
  canRecordPayments: "wpłaty",
  canExport: "eksport",
  canSendKsef: "wysyłka KSeF",
  canManageBankAccounts: "rachunki",
  canManageTeam: "zespół",
  canManageIntegrations: "integracje",
};
export function AccessEvents({ banner = false }: { banner?: boolean }) {
  const company = useAppStore((s) => s.company);
  const team =
    !banner && (company?.currentUserRole === "owner" || company?.currentUserPermissions?.canManageTeam)
      ? company.id
      : "";
  const [data, set] = useState<Info>(),
    [changes, show] = useState<Change[]>([]),
    [error, fail] = useState(false),
    [reload, retry] = useState(0),
    [hidden, hide] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    const read = async (url: string) => {
      const r = await fetch(url, { signal: c.signal, cache: "no-store" });
      if (!r.ok) throw Error();
      return r.json();
    };
    fail(false);
    show([]);
    read(banner ? "/api/user/activity?banner=1" : "/api/user/activity")
      .then((d) => {
        if (c.signal.aborted) return;
        set(d);
        try {
          hide(sessionStorage.getItem("fp:access-alert") === d.alert);
        } catch {}
      })
      .catch(() => {
        if (!c.signal.aborted) fail(true);
      });
    if (team)
      read("/api/user/activity?companyId=" + team)
        .then((d) => {
          if (!c.signal.aborted) show(d.changes);
        })
        .catch(() => {
          if (!c.signal.aborted) fail(true);
        });
    return () => c.abort();
  }, [team, reload, banner]);
  const msg =
    data && data.failures >= 3
      ? "Kilka nieudanych prób logowania w ciągu ostatniej doby."
      : "Wykryto logowanie w nowej przeglądarce w ciągu ostatniej doby.";
  if (banner)
    return data?.alert && !hidden ? (
      <div role="status" className="flex flex-wrap gap-3 rounded-xl border bg-muted p-3 text-sm">
        {msg}
        <Link href="/settings/account" prefetch={false} className="font-semibold underline">
          Sprawdź aktywność
        </Link>
        <button
          className="ml-auto"
          onClick={() => {
            hide(true);
            try {
              sessionStorage.setItem("fp:access-alert", data.alert!);
            } catch {}
          }}
        >
          Ukryj
        </button>
      </div>
    ) : null;
  return (
    <section className="mb-5 space-y-3 rounded-xl border p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Aktywność konta</h2>
        <Button size="sm" variant="outline" onClick={() => retry(reload + 1)}>
          Odśwież aktywność
        </Button>
      </div>
      {error && <p role="alert">Nie udało się pobrać części historii.</p>}
      {data && (
        <>
          <p>
            {data.mfa ? "2FA aktywne" : "Zalecane włączenie 2FA"} · Aktywne sesje {data.count} · Nieudane próby w
            ostatniej dobie {data.failures}
          </p>
          {data.alert && (
            <p className="rounded-lg bg-muted p-3">
              {msg} Jeśli nie rozpoznajesz logowania, sprawdź sesje i zmień hasło.
            </p>
          )}
          <details>
            <summary>Logowania hasłem ({data.log.length})</summary>
            <p className="py-2 text-muted-foreground">
              Ostatnie 50 zdarzeń. Usunięcie plików cookie może spowodować alert nowej przeglądarki.
            </p>
            <ul className="max-h-64 overflow-auto">
              {data.log.map((e) => (
                <li className="border-t py-2" key={e.id}>
                  {new Date(e.createdAt).toLocaleString("pl-PL")} · {labels[e.action]} · {e.description}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {team && (
        <details>
          <summary>Historia uprawnień zespołu ({changes.length})</summary>
          {changes.map((e, i) => (
            <div key={i} className="border-t py-2">
              {new Date(e.date).toLocaleString("pl-PL")} · {e.actor} · {labels[e.action]} {e.name} {e.previous}{" "}
              {e.role && " → " + e.role} {e.changed?.map((p) => perms[p]).join(", ")}
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
