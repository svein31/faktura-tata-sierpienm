"use client";
import { useEffect, useState } from "react";
import { useSessionUser } from "@/lib/session-context";
export function VatPreference({ companyId }: { companyId: string }) {
  const uid = useSessionUser().id;
  const [value, set] = useState("");
  useEffect(() => {
    try {
      set(JSON.parse(localStorage.getItem("fp:setup:" + uid + ":" + companyId) || "{}").vat || "");
    } catch {
      set("");
    }
  }, [uid, companyId]);
  if (value !== "zwolniony" && value !== "czynny") return null;
  return (
    <p className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
      W konfiguracji wybrano{" "}
      {value === "zwolniony"
        ? "zwolnienie z VAT. Sprawdź podstawę zwolnienia i stawki na pozycjach."
        : "status czynnego podatnika VAT. Sprawdź stawki pozycji."}{" "}
      Formularz nie zmienia stawek automatycznie.
    </p>
  );
}
