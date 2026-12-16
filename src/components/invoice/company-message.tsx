"use client";
import { useState } from "react";
import { personalMessage } from "@/lib/pdf/brand";
import type { Invoice } from "@/lib/types";
export function CompanyMessage({
  invoice,
  companyName,
  apply,
}: {
  invoice: Invoice;
  companyName: string;
  apply: (v: string) => void;
}) {
  const [msg, note] = useState(""),
    [busy, wait] = useState(false);
  if (!invoice.sellerCompanyId) return null;
  return (
    <div className="text-xs">
      <button
        className="font-semibold text-primary underline"
        type="button"
        disabled={busy}
        onClick={async () => {
          const id = invoice.sellerCompanyId!;
          wait(true);
          note("");
          try {
            const r = await fetch("/api/pdf-templates?companyId=" + encodeURIComponent(id) + "&active=1", {
              cache: "no-store",
            });
            if (!r.ok) throw Error();
            const { config } = await r.json();
            if (!config?.message) {
              note("Ustaw treść w Szablonach PDF.");
              return;
            }
            const text = personalMessage(config.message, config.signature || "", {
              firma: companyName,
              numer: invoice.number,
              termin: invoice.dueDate || "—",
            });
            if (confirm("Zastąpić treść wiadomości szablonem firmy?")) apply(text);
          } catch {
            note("Nie udało się pobrać szablonu.");
          } finally {
            wait(false);
          }
        }}
      >
        Wstaw wiadomość firmy
      </button>{" "}
      <span role="status">{msg}</span>
    </div>
  );
}
