"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
export type BankState = { institution: string; status: "off" | "pending" | "linked" };
export function BankConsent({ id, initial }: { id: string; initial: BankState }) {
  const [bank, set] = useState(initial),
    [busy, lock] = useState(false),
    [note, tell] = useState("");
  async function run(action: string) {
    lock(true);
    tell("");
    try {
      const response = await fetch("/api/banking/feed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: id, action }),
      });
      const d = await response.json();
      if (!response.ok) throw Error(d.error);
      set(d.bank);
      if (d.link && new URL(d.link).origin === "https://ob.gocardless.com") window.location.assign(d.link);
    } catch (e) {
      tell(e instanceof Error ? e.message : "Brak odpowiedzi banku.");
    } finally {
      lock(false);
    }
  }
  return (
    <div className="rounded-xl border p-3 text-sm space-y-2">
      <strong>Bank · {bank.institution}</strong>
      <p>
        {bank.status === "linked"
          ? "Połączony. Wyciągi są dostępne w Bank i wpłaty."
          : bank.status === "pending"
            ? "Po wyrażeniu zgody w banku potwierdź wybrany rachunek."
            : "GoCardless przekieruje Cię do banku. Zezwól na odczyt jednego rachunku wpisanego w danych firmy. Po powrocie potwierdź połączenie."}
      </p>
      <div className="flex flex-wrap gap-2">
        {bank.status !== "linked" && (
          <Button disabled={busy} onClick={() => run(bank.status === "off" ? "start" : "finish")}>
            {bank.status === "off" ? "Przejdź do zgody bankowej" : "Potwierdź połączenie"}
          </Button>
        )}
        {bank.status !== "off" && (
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => {
              if (
                window.confirm(
                  "Odłączyć rachunek i zatrzymać kolejne importy? Zapisane operacje pozostaną w firmie.",
                )
              )
                run("disconnect");
            }}
          >
            Odłącz rachunek
          </Button>
        )}
      </div>
      <p role="status">{note}</p>
    </div>
  );
}
