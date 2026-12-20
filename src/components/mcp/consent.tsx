"use client";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StepUpConfirmation } from "@/components/security-controls";

export function Consent({
  provider,
  companies,
  ticket,
  verify,
  email,
}: {
  provider: string;
  companies: { id: string; companyName: string; nip: string }[];
  ticket: string;
  verify: boolean;
  email: string;
}) {
  const [selected, select] = useState<string[]>([]),
    [drafts, setDrafts] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [step, setStep] = useState(verify);
  async function decide(allow: boolean) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/mcp/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: allow ? "allow" : "deny", ticket, companies: selected, drafts }),
      });
      const data = await res.json();
      if (res.status === 428) setStep(true);
      if (!res.ok || !data.redirect) throw Error(data.error || "Nie udało się potwierdzić połączenia.");
      window.location.replace(data.redirect);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd połączenia");
      setBusy(false);
    }
  }
  return (
    <section className="surface-card space-y-5 p-5 text-sm sm:p-7">
      <div>
        <p className="mb-2 flex items-center gap-2 font-semibold text-primary">
          <ShieldCheck size={18} /> Dostęp do FakturaProsto
        </p>
        <h1 className="text-2xl font-bold">Połącz z {provider}</h1>
        <p className="break-all text-muted-foreground">{email}</p>
      </div>
      <p>
        Kontynuuj, tylko jeśli samodzielnie rozpoczynasz połączenie w {provider}. Wybrane dane trafią do
        zewnętrznej usługi AI i mogą pozostać w historii rozmowy.
      </p>
      <fieldset className="space-y-2">
        <legend className="font-semibold">Wybierz własne firmy · do 10</legend>
        {!companies.length && <p>Najpierw dodaj własną firmę w FakturaProsto.</p>}
        {companies.map((c) => (
          <label
            key={c.id}
            className="flex items-center gap-3 rounded-xl border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5"
          >
            <input
              type="checkbox"
              className="size-4 shrink-0"
              checked={selected.includes(c.id)}
              onChange={(e) =>
                select(e.target.checked ? [...selected, c.id] : selected.filter((id) => id !== c.id))
              }
            />
            <span className="break-words font-medium">
              {c.companyName}
              <small className="block text-muted-foreground">NIP {c.nip}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <p>
        <strong>Odczyt</strong> obejmuje nazwy i NIP firm, kartotekę kontrahentów, numery, daty, kwoty i statusy
        płatności wystawionych faktur, podsumowania sprzedaży oraz zatwierdzone koszty.
      </p>
      <label className="flex items-start gap-3 rounded-xl border p-3">
        <input
          type="checkbox"
          className="mt-1 size-4 shrink-0"
          checked={drafts}
          onChange={(e) => setDrafts(e.target.checked)}
        />
        <span>
          <strong>Zezwól też na przygotowanie szkiców</strong>
          <span className="mt-1 block text-muted-foreground">
            Szkice czekają na sprawdzenie w ustawieniach integracji. Brak uprawnień do wystawiania, wysyłania,
            płatności i zmian w księgach.
          </span>
        </span>
      </label>
      <p className="text-xs text-muted-foreground">
        Dostęp wygasa wraz z sesją, najpóźniej po 30 dniach. Odłączysz go w Ustawieniach → API i integracje.
        Odłączenie usunie oczekujące szkice tego połączenia.
      </p>
      {step && <StepUpConfirmation />}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="outline" disabled={busy} onClick={() => decide(false)}>
          Odmów
        </Button>
        <Button disabled={!selected.length || selected.length > 10 || busy} onClick={() => decide(true)}>
          Połącz wybrane firmy ({selected.length})
        </Button>
      </div>
    </section>
  );
}
