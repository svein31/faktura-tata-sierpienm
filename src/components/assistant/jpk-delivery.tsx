"use client";
import { jpkConfirmation } from "@/lib/assistant/jpk-confirm";
import { useState } from "react";
import { Button } from "@/components/ui/button";

type Pack = {
  year: string;
  payable: string | null;
  hash: string;
  form: string;
  manifest: string;
  expires: number;
};
type Props = {
  url: string;
  live: boolean;
  busy: boolean;
  lock: (v: boolean) => void;
  reset: () => void;
  received: (result: { code: string; ref: string; description: string; upo: string }) => void;
};
const field = "mt-1 block w-full min-w-0 max-w-full rounded-lg border bg-background p-3";
export function JpkDelivery({ live, url, busy, lock, received, reset }: Props) {
  const [pack, save] = useState<Pack>(),
    [source, choose] = useState<File>(),
    [signature, sign] = useState<File>(),
    [confirmation, confirm] = useState(""),
    [error, tell] = useState("");
  const phrase = pack ? jpkConfirmation(pack, live) : "";
  function clear() {
    save(undefined);
    sign(undefined);
    confirm("");
    tell("");
  }
  function download() {
    if (!pack) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([pack.manifest], { type: "application/xml" }));
    a.download = (live ? "" : "TEST-") + "InitUpload-" + pack.year + ".xml";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  async function run(send: boolean) {
    const file = send ? signature : source;
    if (!file || busy) return;
    lock(true);
    tell("");
    reset();
    if (!send) clear();
    try {
      if (!file.size || file.size > (send ? 100000 : 1500000))
        throw Error(send ? "Podpisany XML musi mieć do 100 kB." : "Wybierz XML JPK do 1,5 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.slice(i, i + 8192));
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          live,
          action: send ? "sendJpk" : "prepareJpk",
          document: btoa(binary),
          ...(send ? { pack, hash: pack?.hash, confirm: confirmation } : {}),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Sprawdź historię i status dokumentu.");
      if (send) {
        clear();
        received(d);
      } else save(d);
    } catch (e) {
      tell(
        e instanceof Error && !(e instanceof SyntaxError || e instanceof TypeError)
          ? e.message
          : "Brak potwierdzenia. Przed ponowieniem sprawdź historię i status w MF.",
      );
    } finally {
      lock(false);
      confirm("");
    }
  }
  return (
    <details className="min-w-0 space-y-3">
      <summary className="cursor-pointer">Wyślij JPK_V7M lub JPK_V7K · wersja 3</summary>
      <p>
        Wybierz sprawdzony XML. Serwer aplikacji przygotuje zaszyfrowaną paczkę. Do podpisu pobierzesz tylko
        metadane. Nie zamykaj tej karty do zakończenia operacji.
      </p>
      <label className="block">
        1. Plik JPK do 1,5 MB
        <input
          type="file"
          accept=".xml"
          className={field}
          disabled={busy}
          onChange={(e) => {
            clear();
            choose(e.target.files?.[0]);
          }}
        />
      </label>
      <Button disabled={!source || busy} variant="outline" type="button" onClick={() => run(false)}>
        Przygotuj paczkę
      </Button>
      {pack && (
        <div className="space-y-3">
          <p className="font-semibold">
            {pack.form} · {pack.year}
          </p>
          <div className="rounded-lg border bg-muted p-3">
            <strong>
              {pack.payable === null
                ? "Tylko ewidencja · bez części deklaracyjnej"
                : "VAT do zapłaty z pliku (P_51) · " + Number(pack.payable).toLocaleString("pl-PL") + " zł"}
            </strong>
            <p>Porównaj okres i kwotę z rozliczeniem VAT. Jeśli coś się nie zgadza, przerwij wysyłkę.</p>
          </div>
          <p className="break-all text-xs">SHA-256 pliku JPK · {pack.hash}</p>
          <p>
            2. Pobierz i podpisz plik InitUpload poza aplikacją w formacie XAdES-BES z podpisem wewnętrznym lub
            otaczającym. Paczka jest ważna godzinę. Po ponownym przygotowaniu podpisz nowe metadane.
          </p>
          <Button disabled={busy} type="button" variant="outline" onClick={download}>
            Pobierz InitUpload.xml
          </Button>
          <label className="block">
            3. Podpisane metadane do 100 kB
            <input
              type="file"
              className={field}
              disabled={busy}
              onChange={(e) => {
                sign(e.target.files?.[0]);
                confirm("");
              }}
            />
          </label>
          <label className="block">
            4. Aby przekazać JPK do {live ? "MF" : "bramki testowej MF"}, wpisz{" "}
            <strong className="break-words">{phrase}</strong>
            <input
              autoComplete="off"
              disabled={busy || !signature}
              value={confirmation}
              className={field}
              onChange={(e) => confirm(e.target.value)}
            />
          </label>
          <Button disabled={busy || !signature || confirmation !== phrase} type="button" onClick={() => run(true)}>
            {live ? "Wyślij JPK do MF" : "Wyślij testowy JPK"}
          </Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
