"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
export function CategoryHint({
  companyId,
  fields,
  accept,
}: {
  companyId: string;
  fields: Record<string, string | number>;
  accept: (category: string) => void;
}) {
  const { contractorName, nip, totalGross, currency } = fields;
  const [result, set] = useState<{ category: string; count: number; total: number }>();
  const [message, tell] = useState(""),
    [busy, wait] = useState(false);
  async function check() {
    wait(true);
    tell("");
    set(undefined);
    try {
      const r = await fetch("/api/assistant/category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, contractorName, nip, currency, totalGross }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      if (d.prediction) set(d.prediction);
      else tell("Za mało zgodnych przykładów. Wybierz kategorię samodzielnie.");
    } catch (e) {
      tell(e instanceof Error ? e.message : "Błąd klasyfikacji.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-2 text-sm">
      <Button variant="outline" disabled={busy || !contractorName} onClick={check}>
        Podpowiedz kategorię kosztu
      </Button>
      {message && <p role="status">{message}</p>}
      {result && (
        <div className="rounded-xl border p-3">
          <p>
            Propozycja na podstawie podobnych, zatwierdzonych kosztów firmy ({result.count} z {result.total})
          </p>
          <Button
            variant="ghost"
            onClick={() => {
              accept(result.category);
              set(undefined);
            }}
          >
            Użyj „{result.category}”
          </Button>
        </div>
      )}
    </div>
  );
}
