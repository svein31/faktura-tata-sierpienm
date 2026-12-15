"use client";
import { useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/button";
export function BankFeed({
  companyId,
  receive,
  disabled,
}: {
  companyId: string;
  receive: (s: string) => void;
  disabled: boolean;
}) {
  const url = "/api/banking/feed?companyId=" + companyId;
  const [available, setAvailable] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const c = new AbortController();
    controller.current = c;
    fetch(url, { signal: c.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!c.signal.aborted) setAvailable(!!d?.available);
      })
      .catch(() => {});
    return () => c.abort();
  }, [url]);
  async function read() {
    setError("");
    setBusy(true);
    const signal = controller.current?.signal;
    try {
      const res = await fetch(url + "&read=1", { signal, cache: "no-store" }),
        data = await res.json();
      if (!data.content || !res.ok) throw new Error(data.error || "Źródło nie jest dostępne.");
      if (!signal?.aborted) receive(data.content);
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : "Błąd połączenia.");
    } finally {
      setBusy(false);
    }
  }
  return available ? (
    <div className="space-y-2">
      <Button disabled={busy || disabled} onClick={read} variant="outline">
        {busy ? "Pobieranie…" : "Pobierz wyciąg z banku"}
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  ) : null;
}
