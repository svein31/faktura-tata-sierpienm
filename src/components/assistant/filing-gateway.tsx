"use client";
import { JpkDelivery } from "./jpk-delivery";
import { useState } from "react";
import { Button } from "@/components/ui/button";
type Reply = { code: string; description: string; ref: string | null; upo: string };
type Config = {
  enabled: boolean;
  allOwners?: boolean;
  setup?: string;
  jpkSetup?: string;
  live: boolean;
  submit: boolean;
  jpkSubmit: boolean;
  history: { form: string; year: string; code: string; ref: string | null; date: string }[];
};
type Check = { form: string; year: string; hash: string; document: string };
const field = "mt-1 block w-full min-w-0 rounded-lg border bg-background p-3";
export function FilingGateway({ companyId }: { companyId: string }) {
  const [cfg, config] = useState<Config>(),
    [file, choose] = useState<File>(),
    [summary, check] = useState<Check>(),
    [ref, reference] = useState(""),
    [channel, setChannel] = useState("pit"),
    [reply, show] = useState<Reply>(),
    [error, tell] = useState(""),
    [busy, lock] = useState(false),
    [confirmation, confirm] = useState("");
  const phrase = cfg?.live ? "WYŚLIJ DO MF" : "TEST";
  const url = "/api/assistant/filings?companyId=" + companyId;
  async function run(action: "load" | "check" | "send" | "status") {
    lock(true);
    tell("");
    if (action === "load") config(undefined);
    show(undefined);
    try {
      let document = action === "send" ? summary?.document : undefined;
      if (action === "check") {
        check(undefined);
        if (!file?.size || file.size > 1500000) throw Error("Wybierz podpisany XML do 1,5 MB.");
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.slice(i, i + 8192));
        document = btoa(binary);
      }
      const response = await fetch(
        url,
        action === "load"
          ? { cache: "no-store" }
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action,
                channel,
                live: cfg?.live,
                document,
                hash: summary?.hash,
                confirm: confirmation,
                ref,
              }),
            },
      );
      const d = await response.json();
      if (!response.ok) throw Error(d.error || "Nie udało się potwierdzić operacji.");
      if (action === "load") config(d);
      else if (action === "check") check({ ...d, document });
      else {
        show(d);
        if (action === "send") setChannel("pit");
        if (d.ref) reference(d.ref);
      }
    } catch (e) {
      tell(e instanceof Error ? e.message : "Brak odpowiedzi. Przed ponowieniem sprawdź status w MF.");
    } finally {
      if (action === "send" || action === "load") {
        check(undefined);
        confirm("");
      }
      lock(false);
    }
  }
  function save() {
    if (!reply?.upo) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([reply.upo], { type: "application/xml" }));
    a.download = (cfg?.live ? "" : "TEST-") + "UPO-" + reply.ref + ".xml";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  return (
    <div className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Bramka MF · PIT i JPK</strong>
        <Button type="button" disabled={busy} variant="outline" onClick={() => run("load")}>
          {cfg ? "Odśwież historię" : "Otwórz bramkę MF"}
        </Button>
      </div>
      {cfg && !cfg.enabled && (
        <>
          <p>Bramka dla tej firmy jest wyłączona. Skorzystaj z serwisu urzędowego poniżej.</p>
          {cfg.setup && (
            <details className="space-y-2 text-sm">
              <summary className="cursor-pointer">Konfiguracja dla właściciela firmy</summary>
              <p>
                Ten wpis do FP_EDEKLARACJE pozwala po wdrożeniu sprawdzać status i pobierać UPO. Wysyłka PIT i JPK
                pozostaje wyłączona. Przekaż wpis wyłącznie administratorowi serwisu.
              </p>
              <code
                aria-label="Konfiguracja bramki MF"
                className="block select-all break-all rounded-lg bg-muted p-3"
              >
                {cfg.setup}
              </code>
            </details>
          )}
        </>
      )}
      {cfg?.enabled && (
        <>
          <p className="rounded-lg bg-muted p-3 font-semibold">
            {cfg.live ? "Produkcja · rzeczywiste deklaracje" : "Test MF · używaj tylko danych fikcyjnych"}
          </p>
          {cfg.allOwners && (
            <p className="text-sm text-muted-foreground">
              Bramka dostępna dla właścicieli firm. Każdą wysyłkę potwierdzasz osobno dla wybranej firmy.
            </p>
          )}
          <p>
            {cfg.submit
              ? "PIT · wysyłka podpisanego XML po osobnym potwierdzeniu"
              : "PIT · tylko sprawdzanie statusu i pobieranie UPO"}
          </p>
          <p>
            Potwierdź tożsamość w ustawieniach konta w ciągu 10 minut przed operacją. Sprawdzamy podstawowe pola
            XML. Podpis i poprawność rozliczenia wymagają niezależnej kontroli.
          </p>
          {cfg.jpkSetup && (
            <details className="space-y-2 text-sm">
              <summary className="cursor-pointer">JPK · wysyłka wyłączona</summary>
              <p>
                Wzór konfiguracji dla administratora dotyczy tylko tej firmy. Wymaga uzupełnienia klucza po stronie
                serwera. Nie wpisuj tu hasła ani danych podpisu.
              </p>
              <code
                aria-label="Wzór konfiguracji JPK"
                className="block select-all break-all rounded-lg bg-muted p-3"
              >
                {cfg.jpkSetup}
              </code>
            </details>
          )}
          {cfg.jpkSubmit && (
            <JpkDelivery
              key={companyId + String(cfg.live)}
              url={url}
              live={cfg.live}
              busy={busy}
              lock={lock}
              reset={() => {
                tell("");
                show(undefined);
              }}
              received={(result) => {
                setChannel("jpk");
                reference(result.ref);
                show(result);
              }}
            />
          )}
          {cfg.submit && (
            <details className="space-y-3">
              <summary className="cursor-pointer">Podpisany PIT-28, PIT-36 lub PIT-36L</summary>
              <p>
                Wybierz XML z podpisem XAdES wewnątrz deklaracji. Kontrola przesyła plik do serwera aplikacji.
                Wysyłka do MF wymaga odrębnego potwierdzenia.
              </p>
              <input
                className="w-full"
                aria-label="Podpisana deklaracja"
                type="file"
                accept=".xml"
                disabled={busy}
                onChange={(e) => {
                  check(undefined);
                  confirm("");
                  choose(e.target.files?.[0]);
                  show(undefined);
                }}
              />
              <Button disabled={busy || !file} variant="outline" onClick={() => run("check")}>
                Sprawdź dane pliku
              </Button>
              {summary && (
                <div className="space-y-2 border-t pt-2">
                  <strong>
                    {summary.form} · rok {summary.year}
                  </strong>
                  <p className="break-all text-xs">SHA-256 {summary.hash}</p>
                  <label className="block">
                    Sprawdź firmę, rok i treść. Wpisz „{phrase}”, aby potwierdzić wysyłkę.
                    <input
                      autoComplete="off"
                      disabled={busy}
                      className={field}
                      value={confirmation}
                      onChange={(e) => confirm(e.target.value)}
                    />
                  </label>
                  <Button disabled={busy || confirmation !== phrase} onClick={() => run("send")}>
                    {cfg.live ? "Wyślij deklarację do MF" : "Wyślij do testowej bramki"}
                  </Button>
                </div>
              )}
            </details>
          )}
          <label className="block">
            Sprawdź dokument
            <select
              className={field}
              disabled={busy}
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                show(undefined);
                reference("");
              }}
            >
              <option value="pit">PIT · e-Deklaracje</option>
              <option value="jpk">JPK · bramka MF</option>
            </select>
          </label>
          <label className="block">
            Numer referencyjny MF
            <input
              className={field}
              disabled={busy}
              maxLength={32}
              value={ref}
              onChange={(e) => {
                reference(e.target.value.trim());
                show(undefined);
              }}
            />
          </label>
          <Button variant="outline" disabled={busy || !/^[a-f0-9]{32}$/i.test(ref)} onClick={() => run("status")}>
            Sprawdź status i UPO
          </Button>
          {reply && (
            <div role="status">
              <p>
                {reply.code} · {reply.description}
                {reply.code === "423" && channel === "jpk" && (
                  <span className="block">
                    Sprawdź dane identyfikacyjne w certyfikacie podpisu. Skontaktuj się z wystawcą podpisu.
                  </span>
                )}
              </p>
              {reply.ref && <p className="break-all">Numer referencyjny · {reply.ref}</p>}
              {reply.upo ? (
                <Button variant="outline" onClick={save}>
                  Pobierz XML UPO
                </Button>
              ) : (
                <p>Brak UPO w tej odpowiedzi. Zachowaj numer referencyjny i sprawdź status w MF.</p>
              )}
            </div>
          )}
          <details>
            <summary className="cursor-pointer">Ostatnie wysyłki · status początkowy</summary>
            {cfg.history.map((r, i) => (
              <div key={i} className="break-all border-t py-2">
                {new Date(r.date).toLocaleDateString("pl-PL")} · {r.form} {r.year} · {r.code}{" "}
                {r.ref && (
                  <button
                    disabled={busy}
                    className="break-all text-left text-primary underline"
                    onClick={() => {
                      setChannel(r.form.startsWith("JPK") ? "jpk" : "pit");
                      reference(r.ref!);
                      show(undefined);
                    }}
                  >
                    {r.ref}
                  </button>
                )}
              </div>
            ))}
          </details>
        </>
      )}
      {busy && <p role="status">Czekam na odpowiedź…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
