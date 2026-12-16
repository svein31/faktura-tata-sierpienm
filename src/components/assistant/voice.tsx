"use client";
import { useEffect, useRef, useState } from "react";
import { SpokenDocument, type SpeechProps } from "./spoken-document";
import { Mic } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseDictation } from "@/lib/assistant/voice";
import { formatMoney } from "@/lib/format";
type Recognition = {
  lang: string;
  start: () => void;
  abort: () => void;
  onresult: (e: { results: { transcript: string }[][] }) => void;
  onerror: () => void;
  onend: () => void;
};
type Engine = new () => Recognition;
export function Voice({
  add,
  document,
  disabled,
}: {
  document?: SpeechProps;
  add?: (line: NonNullable<ReturnType<typeof parseDictation>>) => void;
  disabled?: boolean;
}) {
  const ref = useRef<Recognition | undefined>(undefined);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [text, setText] = useState(""),
    [error, setError] = useState("");
  const result = parseDictation(text);
  function stop() {
    const r = ref.current;
    ref.current = undefined;
    r?.abort();
  }
  useEffect(() => stop, []);
  function record() {
    const browser = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
    const Engine = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Engine) {
      setError("Ta przeglądarka nie obsługuje dyktowania. Wpisz pozycję poniżej.");
      return;
    }
    try {
      const r = new Engine();
      ref.current = r;
      r.lang = "pl-PL";
      r.onresult = (e) => {
        if (ref.current === r) setText(e.results[0][0].transcript);
      };
      r.onerror = () => {
        if (ref.current === r) {
          setError("Nie udało się rozpoznać mowy. Sprawdź dostęp do mikrofonu lub wpisz tekst.");
          setBusy(false);
        }
      };
      r.onend = () => {
        if (ref.current === r) {
          setBusy(false);
          ref.current = undefined;
        }
      };
      setText("");
      setBusy(true);
      setError("");
      r.start();
    } catch {
      setError("Nie udało się rozpocząć nagrywania.");
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={disabled}
        onClick={() => {
          setOpen(true);
          setText("");
          setError("");
          setBusy(false);
        }}
      >
        <Mic size={15} /> {document ? "Podyktuj fakturę" : "Podyktuj"}
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          stop();
          setOpen(false);
        }}
        title={document ? "Podyktuj fakturę" : "Podyktuj pozycję"}
        description={
          document
            ? "Wystaw fakturę dla firmy Kowalski za projekt logo 3500 zł netto, VAT 23%, termin płatności 14 dni, przelewem"
            : "Powiedz na przykład „Projekt logo 2 godziny po 150 zł netto VAT 23 procent”."
        }
      >
        <div className="space-y-4 pb-3 text-sm">
          <p className="text-muted-foreground">
            Przeglądarka może przekazać nagranie dostawcy rozpoznawania mowy. Pomiń dane osobowe i poufne.
          </p>
          <Button type="button" variant="outline" disabled={busy} onClick={record}>
            <Mic size={16} />
            {busy ? "Słucham…" : "Włącz mikrofon"}
          </Button>
          {error && <p role="status">{error}</p>}
          <label className="block">
            {document ? "Treść polecenia" : "Treść pozycji"}
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={document ? 1200 : 260}
              placeholder={document ? "Faktura dla… za…" : "Projekt logo 2 godziny po 150 zł netto VAT 23%"}
            />
          </label>
          {document ? (
            <SpokenDocument
              key={text}
              text={text}
              buyers={document.buyers}
              disabled={busy || !!disabled}
              apply={(...values) => {
                document.apply(...values);
                stop();
                setOpen(false);
              }}
            />
          ) : (
            <>
              {text &&
                (result ? (
                  <p className="rounded-xl bg-muted p-4 break-words">
                    {result.name} · {result.quantity} {result.unit} × {formatMoney(result.netPrice)} netto · VAT{" "}
                    {result.vatRate}%
                  </p>
                ) : (
                  <p>Sprawdź kolejność danych. Użyj cyfr, określenia „netto” i stawki VAT.</p>
                ))}
              <Button
                type="button"
                disabled={!result || busy || disabled}
                onClick={() => {
                  if (result && add) {
                    add(result);
                    setOpen(false);
                  }
                }}
              >
                Dodaj do formularza
              </Button>
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}
