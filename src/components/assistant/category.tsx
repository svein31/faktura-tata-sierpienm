"use client";
import { useEffect, useState } from "react";
import { categories, supplier } from "@/lib/assistant/rules";
import { Button } from "@/components/ui/button";
type Meta = {
  version: string | null;
  write: boolean;
  category: string | null;
  prediction?: { category: string; count: number; total: number };
};
export function CategoryHint({
  companyId,
  fields,
  accept,
}: {
  companyId: string;
  fields: Record<string, string | number>;
  accept: (category: string) => void;
}) {
  const { contractorName, nip, totalGross, currency, category } = fields;
  const key = supplier(String(contractorName || ""), String(nip || ""));
  const [state, set] = useState<Meta>();
  const [message, tell] = useState(""),
    [busy, wait] = useState(Boolean(key));
  async function check(action: string, signal?: AbortSignal) {
    wait(true);
    tell("");
    try {
      const r = await fetch("/api/assistant/category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          contractorName,
          nip,
          currency,
          totalGross,
          category,
          action,
          version: state?.version ?? null,
        }),
        signal,
      });
      const d = await r.json();
      if (signal?.aborted) return;
      if (!r.ok) throw Error(d.error);
      set(d);
      if (action === "delete") tell("Usunięto regułę.");
      if (action === "set") tell("Zapisano regułę firmy.");
      if (action === "predict" && !d.category && !d.prediction) tell("Za mało zgodnych przykładów.");
    } catch (e) {
      if (!signal?.aborted && action !== "lookup") tell(e instanceof Error ? e.message : "Błąd odczytu.");
    } finally {
      if (!signal?.aborted) wait(false);
    }
  }
  useEffect(() => {
    if (!key) return;
    const c = new AbortController();
    const timer = setTimeout(() => void check(/^\d{10}$/.test(String(nip||"").replace(/\D/g,"")) ? "suggest" : "lookup", c.signal), 400);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
    // The parent keys this form by company and input values.
  }, [key, companyId, nip]);
  if (!contractorName) return null;
  const suggestion = state?.category || state?.prediction?.category;
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">
      {suggestion && (
        <p>
          {state?.category
            ? "Reguła firmy"
            : "Zgodne dokumenty · " + state?.prediction?.count + " z " + state?.prediction?.total}{" "}
          · <strong>{suggestion}</strong>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {suggestion && suggestion !== category && (
          <Button type="button" disabled={busy} onClick={() => accept(suggestion)}>
            Użyj „{suggestion}”
          </Button>
        )}
        {!state?.category && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => check("predict")}>
            Podpowiedz kategorię kosztu
          </Button>
        )}
        {state?.write && categories.includes(String(category)) && category !== state.category && (
          <button type="button" disabled={busy} className="text-primary underline" onClick={() => check("set")}>
            {state.category ? "Zmień regułę na" : "Zapamiętaj"} „{category}” dla{" "}
            {key.startsWith("nip:") ? "NIP " + key.slice(4) : "tej nazwy"}
          </button>
        )}
        {state?.write && state.category && (
          <button
            type="button"
            className="text-muted-foreground underline"
            disabled={busy}
            onClick={() => check("delete")}
          >
            Usuń regułę
          </button>
        )}
      </div>
      {state?.write && (
        <p className="text-xs text-muted-foreground">
          Reguła obowiązuje od razu. Każdy koszt zatwierdzasz oddzielnie.
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
