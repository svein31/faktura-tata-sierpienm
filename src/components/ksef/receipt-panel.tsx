"use client";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
type Info = {
  nip: string;
  environment: string;
  ready: boolean;
  hasToken: boolean;
  interval: number;
  outcome: string;
  lastOk?: string;
  validUntil?: string;
  nextRun?: string;
};
export function ReceiptPanel({ companyId }: { companyId: string }) {
  const [info, set] = useState<Info>(),
    [hours, choose] = useState(2),
    [busy, wait] = useState(false),
    [message, say] = useState(""),
    [file, select] = useState<File>(),
    [rev, reload] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    fetch("/api/ksef/receipts?companyId=" + companyId, { signal: ac.signal, cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (r.status === 403) {
          if (!ac.signal.aborted) say("Harmonogram i logowanie certyfikatem ustawia właściciel firmy.");
          return;
        }
        if (!r.ok) throw Error(d.error);
        if (!ac.signal.aborted) {
          set(d);
          choose(d.interval || 2);
        }
      })
      .catch((e) => {
        if (!ac.signal.aborted) say(e.message);
      });
    return () => ac.abort();
  }, [companyId, rev]);
  async function act(action: string, interval?: number) {
    if (!info || busy) return;
    const what =
      action === "challenge"
        ? "Pobrać wyzwanie z KSeF"
        : action === "login"
          ? "Przekazać podpisane wyzwanie do KSeF"
          : interval
            ? "Włączyć pobieranie zakupów po wylogowaniu co " + interval + " godz."
            : "Wyłączyć odbiór w tle";
    if (!window.confirm(what + " dla NIP " + info.nip + " (" + info.environment + ")?")) return;
    wait(true);
    say("");
    try {
      if (action === "login" && (!file || file.size > 150000)) throw Error("Wybierz XML do 150 kB.");
      const r = await fetch("/api/ksef/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          action,
          interval,
          confirm: true,
          nip: info.nip,
          environment: info.environment,
          xml: action === "login" ? await file?.text() : undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      if (d.xml) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([d.xml], { type: "application/xml" }));
        a.download = "KSeF-logowanie.xml";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
      say(
        d.xml
          ? "Podpisz i wczytaj plik w ciągu 9 minut."
          : action === "login"
            ? "KSeF potwierdził sesję odbioru."
            : "Zapisano ustawienia firmy.",
      );
      reload((n) => n + 1);
    } catch (e) {
      say(e instanceof Error ? e.message : "Sprawdź połączenie.");
    } finally {
      wait(false);
    }
  }
  return (
    <Card className="space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Odbiór zakupów dla firmy</h2>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => reload((v) => v + 1)}>
          Odśwież stan
        </Button>
      </div>
      {info && (
        <>
          <p>
            NIP {info.nip} · {info.environment} ·{" "}
            {info.interval ? "Co " + info.interval + " godz." : "Odbiór po wylogowaniu wyłączony"}
          </p>
          {info.interval > 0 &&
            (!info.ready ||
              !info.hasToken ||
              (info.nextRun && new Date(info.nextRun).getTime() < Date.now() - 600000)) && (
              <p role="alert">
                Brak potwierdzenia działania harmonogramu. Sprawdź token, konfigurację serwera i datę ostatniego
                odbioru.
              </p>
            )}
          {info.lastOk && <p>Ostatni poprawny odbiór {new Date(info.lastOk).toLocaleString("pl-PL")}</p>}
          {info.outcome === "error" || info.outcome === "config" ? (
            <p role="alert">
              Sprawdź uprawnienia, token, otwarte miesiące i konfigurację firmy. Odbiór wymaga weryfikacji.
            </p>
          ) : null}
          <details className="space-y-3 border-t pt-3">
            <summary className="cursor-pointer font-medium">Harmonogram serwerowy</summary>
            <p>
              Pierwszy import obejmuje ostatnie 30 dni. Nowe zakupy trafią do akceptacji. Odbiór działa bez
              otwartej karty i nie wysyła e-maili.
            </p>
            {info.environment === "demo" || !info.hasToken || !info.ready ? (
              <p>
                Potrzebne są zapisane środowisko testowe lub produkcyjne, token firmy i konfiguracja harmonogramu
                na serwerze.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <label>
                  Odbieraj co
                  <Select value={hours} onChange={(e) => choose(Number(e.target.value))}>
                    {[1, 2, 10, 24].map((h) => (
                      <option key={h} value={h}>
                        {h} godz.
                      </option>
                    ))}
                  </Select>
                </label>
                <Button className="self-end" disabled={busy} onClick={() => act("schedule", hours)}>
                  Potwierdź harmonogram
                </Button>
              </div>
            )}
            {!!info.interval && (
              <Button disabled={busy} variant="outline" onClick={() => act("schedule", 0)}>
                Wyłącz odbiór w tle
              </Button>
            )}
          </details>
          <details className="space-y-3 border-t pt-3">
            <summary className="cursor-pointer font-medium">Sesja odbioru z certyfikatem KSeF</summary>
            <p>
              Pobierz wyzwanie, podpisz je lokalnie certyfikatem uwierzytelniającym jako XAdES wewnątrz XML.
              Wczytaj wyłącznie podpisany dokument. Klucz prywatny zostaje u Ciebie.
            </p>
            <p>Po zalogowaniu użyj pobierania zakupów. Sesja jest czasowa i nie zastępuje tokena harmonogramu.</p>
            {info.validUntil && <p>Sesja ważna do {new Date(info.validUntil).toLocaleString("pl-PL")}</p>}
            {info.environment === "demo" ? (
              <p>Wybierz i zapisz środowisko testowe lub produkcyjne.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" disabled={busy} onClick={() => act("challenge")}>
                  Pobierz wyzwanie XML
                </Button>
                <input
                  className="max-w-full"
                  type="file"
                  accept=".xml"
                  aria-label="Podpisane wyzwanie KSeF"
                  onChange={(e) => select(e.target.files?.[0])}
                />
                <Button disabled={!file || busy} onClick={() => act("login")}>
                  Zaloguj do odbioru
                </Button>
              </div>
            )}
          </details>
        </>
      )}
      <p role="status">{busy ? "Sprawdzam połączenie…" : message}</p>
    </Card>
  );
}
