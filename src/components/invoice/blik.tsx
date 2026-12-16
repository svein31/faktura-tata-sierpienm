"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
export type BlikOffer = { due: number; version: number; test: boolean };
export function Blik({ offer, token }: { offer: BlikOffer; token: string }) {
  const [busy, lock] = useState(false),
    [error, tell] = useState("");
  async function start() {
    lock(true);
    tell("");
    try {
      const r = await fetch("/api/portal/" + token + "/blik", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(offer),
      });
      const d = await r.json();
      if (!r.ok || !d.url) throw Error(d.error || "Brak sesji.");
      const url = new URL(d.url);
      if (url.origin !== "https://checkout.stripe.com") throw Error("Nieprawidłowa odpowiedź operatora.");
      window.location.assign(url.href);
    } catch (e) {
      lock(false);
      tell(e instanceof Error ? e.message : "Sprawdź stan płatności przed ponowieniem.");
    }
  }
  return (
    <div className="min-w-0 max-w-xs">
      <Button type="button" disabled={busy} onClick={start}>
        {busy
          ? "Łączenie…"
          : (offer.test ? "Test BLIK" : "Zapłać BLIK") + " · " + (offer.due / 100).toFixed(2) + " zł"}
      </Button>
      {error && (
        <p role="alert" className="mt-1 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
