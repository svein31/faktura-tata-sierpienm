"use client";
import { useState, useEffect } from "react";
import { openList } from "@/lib/portal-history";
const storage = "fp:portal:v1";
const action = "rounded-lg border px-3 py-2 hover:bg-muted disabled:opacity-50";
function Entry({ token }: { token: string }) {
  const [title, set] = useState("Sprawdzam dostęp…");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/portal/" + token, {
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const { type, document: d } = await res.json();
        const status =
          type === "offer"
            ? ({ accepted: "przyjęta", rejected: "odrzucona", sent: "do decyzji" } as Record<string, string>)[
                d.status
              ] || "oferta"
            : (
                {
                  paid: "opłacona",
                  partially_paid: "częściowo opłacona",
                  overdue: "po terminie",
                  unpaid: "nieopłacona",
                } as Record<string, string>
              )[d.paymentStatus] || "faktura";
        set(d.number + " · " + d.totalGross + " " + d.currency + " · " + status);
      })
      .catch(() => {
        if (!controller.signal.aborted) set("Dokument niedostępny");
      });
    return () => controller.abort();
  }, [token]);
  return (
    <a className="text-primary underline" href={"/portal/" + token} referrerPolicy="no-referrer">
      {title}
    </a>
  );
}
export function PortalHistory({ token }: { token: string }) {
  const [vault, update] = useState<Awaited<ReturnType<typeof openList>> & { raw: string | null }>();
  const [error, warn] = useState(""),
    [busy, set] = useState(false);
  useEffect(() => {
    if (!vault) return;
    const lock = () => update(undefined);
    const timer = setTimeout(lock, 300000);
    window.addEventListener("pagehide", lock);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", lock);
    };
  }, [vault]);
  async function change(links: string[]) {
    if (!vault || busy) return;
    set(true);
    warn("");
    try {
      const raw = await vault.seal(links);
      if (localStorage.getItem(storage) !== vault.raw) {
        update(undefined);
        throw Error();
      }
      localStorage.setItem(storage, raw);
      update({ ...vault, links, raw });
    } catch {
      warn("Nie udało się zapisać. Otwórz ponownie historię i sprawdź pamięć przeglądarki.");
    } finally {
      set(false);
    }
  }
  return (
    <details className="no-print surface-card mb-4 space-y-3 p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Moje faktury i oferty na tym urządzeniu</summary>
      <p>
        Zapisuj tylko własne linki. Historia mieści 20 dokumentów, jest szyfrowana w przeglądarce i blokuje się po
        5 minutach. Hasła nie można odzyskać.
      </p>
      {!vault ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const form = e.currentTarget;
            const password = String(new FormData(form).get("password"));
            form.reset();
            set(true);
            warn("");
            try {
              const raw = localStorage.getItem(storage);
              update({ ...(await openList(password, raw)), raw });
            } catch {
              warn("Sprawdź hasło i dostęp do pamięci przeglądarki.");
            } finally {
              set(false);
            }
          }}
        >
          <input
            type="password"
            name="password"
            required
            minLength={12}
            maxLength={150}
            className="min-w-0 flex-1 rounded-lg border bg-background p-2"
            aria-label="Osobne hasło historii"
            placeholder="Osobne hasło historii, min. 12 znaków"
            autoComplete="off"
          />
          <button className={action} disabled={busy}>
            Utwórz lub odblokuj
          </button>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              className={action}
              disabled={busy || vault.links.includes(token) || vault.links.length >= 20}
              onClick={() => change([token, ...vault.links])}
            >
              {vault.links.includes(token) ? "Zapisano ten dokument" : "Dodaj bieżący dokument"}
            </button>
            <button disabled={busy} className={action} onClick={() => update(undefined)}>
              Zablokuj
            </button>
          </div>
          {vault.links.map((t) => (
            <div key={t} className="flex items-center justify-between gap-2 border-t pt-2">
              <Entry token={t} />
              <button
                className={action}
                disabled={busy}
                onClick={() => change(vault.links.filter((x) => x !== t))}
              >
                Usuń z listy
              </button>
            </div>
          ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
