"use client";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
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
          {info.environment !== "demo" && (
            <History key={companyId + info.environment + info.nip} info={info} companyId={companyId} />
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
type HistoryRow = {
  number: string;
  ref: string;
  party: string;
  date: string;
  amount: number;
  currency: string;
  known?: string;
};
function History({ info, companyId }: { info: Info; companyId: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const [from, start] = useState(today.slice(0, 8) + "01"),
    [to, end] = useState(today),
    [role, choose] = useState("Subject2"),
    [rows, set] = useState<HistoryRow[]>(),
    [message, say] = useState(""),
    [busy, wait] = useState(false);
  const canImport = role === "Subject1" || role === "Subject2";
  async function query(row?: HistoryRow) {
    if (
      busy ||
      !window.confirm(
        (row
          ? "Dodać dokument " + row.number + " do rejestru " + (role === "Subject1" ? "sprzedaży" : "zakupów")
          : "Pobrać listę z KSeF") +
          " dla " +
          info.nip +
          " (" +
          info.environment +
          ")?",
      )
    )
      return;
    wait(true);
    say("");
    try {
      const r = await fetch("/api/ksef/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "history",
          confirm: true,
          nip: info.nip,
          environment: info.environment,
          companyId,
          from,
          to,
          role,
          ref: row?.ref,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      if (!row) {
        set(d.rows);
        say(
          "Dokumenty w KSeF · " +
            d.rows.length +
            " · bez powiązania w aplikacji · " +
            d.rows.filter((x: HistoryRow) => !x.known).length,
        );
      } else {
        set(undefined);
        say(
          d.imported
            ? "Zapisano dokument. Odśwież listę, aby ponowić porównanie."
            : "Sprawdź, czy dokument jest już w rejestrze.",
        );
      }
    } catch (e) {
      say(e instanceof Error ? e.message : "Błąd odczytu historii.");
    } finally {
      wait(false);
    }
  }
  return (
    <details className="space-y-3 border-t pt-3">
      <summary className="cursor-pointer font-medium">Historia i brakujące faktury</summary>
      <p>
        Data zapisu w KSeF w UTC · do 31 dni i 100 dokumentów. Możesz dodać pojedynczą zwykłą fakturę krajową w
        PLN. Sprzedaż trafi do rozliczeń, zakup do akceptacji. Operacja nie wystawia faktury ponownie.
      </p>
      {info.validUntil && (
        <p>
          Sesja odczytu wygasa {new Date(info.validUntil).toLocaleString("pl-PL")}. Termin ważności certyfikatu
          sprawdź w KSeF.
        </p>
      )}
      <fieldset
        className="grid gap-3 sm:grid-cols-3"
        disabled={busy}
        onChange={() => {
          set(undefined);
          say("");
        }}
      >
        <label>
          Rola firmy
          <Select value={role} onChange={(e) => choose(e.target.value)}>
            <option value="Subject2">Zakupy</option>
            <option value="Subject1">Sprzedaż</option>
            <option value="Subject3">Podmiot trzeci · podgląd</option>
            <option value="SubjectAuthorized">Upoważniony · podgląd</option>
          </Select>
        </label>
        <label>
          Od
          <Input type="date" max={to} value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          Do
          <Input type="date" min={from} max={today} value={to} onChange={(e) => end(e.target.value)} />
        </label>
      </fieldset>
      <Button variant="outline" disabled={busy || !from || !to} onClick={() => query()}>
        Porównaj z KSeF
      </Button>
      <p role="status">{busy ? "Sprawdzam…" : message}</p>
      <div className="max-h-96 divide-y overflow-auto">
        {rows?.map((r) => (
          <div key={r.ref} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0 break-words">
              <strong>
                {r.number} · {r.amount} {r.currency}
              </strong>
              <p>
                {r.party} · {r.date}
              </p>
              <p className="text-xs text-muted-foreground">{r.ref}</p>
            </div>
            {r.known ? (
              <a className="text-primary" href={"/invoices/" + r.known}>
                W rejestrze ↗
              </a>
            ) : canImport ? (
              <Button variant="outline" disabled={busy} onClick={() => query(r)}>
                Sprawdź i dodaj
              </Button>
            ) : null}
          </div>
        ))}
      </div>
    </details>
  );
}
