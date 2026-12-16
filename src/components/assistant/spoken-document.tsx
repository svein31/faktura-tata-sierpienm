"use client";
import { useState } from "react";
import { normalize } from "@/lib/assistant/advice";
import { invoiceSpeech } from "@/lib/assistant/voice";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
type Method = "transfer" | "cash" | "card";
export type SpeechProps = {
  buyers: { id: string; name: string; nip?: string | null }[];
  apply: (
    buyer: string,
    days: number,
    method: Method,
    lines: NonNullable<ReturnType<typeof invoiceSpeech>>["lines"],
  ) => void;
};
export function SpokenDocument({
  buyers,
  apply,
  text,
  disabled,
}: SpeechProps & { text: string; disabled: boolean }) {
  const parsed = invoiceSpeech(text);
  const [q, setQ] = useState(parsed?.buyer ?? "");
  const [selected, pick] = useState("");
  const [days, edit] = useState(String(parsed?.days ?? ""));
  const [method, choose] = useState<Method | "">(parsed?.method ?? "");
  const matches = buyers.filter((b) => normalize(b.name).includes(normalize(q)) || b.nip?.includes(q));
  const exact = matches.filter((b) => normalize(b.name) === normalize(q) || b.nip === q);
  const id = selected || (q && exact.length === 1 ? exact[0].id : "");
  const valid = !!id && !!method && !!parsed?.lines.length && /^\d{1,3}$/.test(days) && Number(days) <= 365;
  return (
    <div className="space-y-3">
      {!parsed?.lines.length && (
        <p role="status">
          Podaj odbiorcę po „dla”, a po „za” nazwę usługi, cenę netto i VAT. Kolejną pozycję poprzedź słowami
          „następna pozycja”.
        </p>
      )}
      {parsed?.lines.map((l, i) => (
        <div key={i} className="rounded-xl bg-muted p-3 break-words">
          <b>{l.name}</b> · {l.quantity} {l.unit} × {formatMoney(l.netPrice)} netto · VAT {l.vatRate}%
        </div>
      ))}
      <label className="block">
        Nazwa lub NIP nabywcy
        <Input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            pick("");
          }}
        />
      </label>
      <label className="block">
        Wybierz nabywcę z kartoteki
        <Select value={id} onChange={(e) => pick(e.target.value)}>
          <option value="">Wybierz firmę</option>
          {matches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} · {b.nip || "bez NIP"}
            </option>
          ))}
        </Select>
      </label>
      {!matches.length && <p>Brak dopasowania. Zmień wyszukiwanie lub dodaj kontrahenta w formularzu.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Termin w dniach (0–365)
          <Input inputMode="numeric" value={days} onChange={(e) => edit(e.target.value)} />
        </label>
        <label>
          Forma płatności
          <Select value={method} onChange={(e) => choose(e.target.value as Method)}>
            <option value="">Wybierz</option>
            <option value="transfer">Przelew</option>
            <option value="cash">Gotówka</option>
            <option value="card">Karta</option>
          </Select>
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        Pozycje w PLN, termin od daty wystawienia. Sprawdź dane w podglądzie przed wystawieniem.
      </p>
      <Button
        type="button"
        disabled={!valid || disabled}
        onClick={() => {
          if (valid && parsed && method) apply(id, Number(days), method, parsed.lines);
        }}
      >
        Wypełnij fakturę
      </Button>
    </div>
  );
}
