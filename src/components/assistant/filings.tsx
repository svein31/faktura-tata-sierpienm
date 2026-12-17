"use client";
import { useState } from "react";
import { FilingGateway } from "./filing-gateway";
import Link from "next/link";
const offices = [
  ["JPK", "/jpk", "Klient JPK WEB", "https://e-mikrofirma.mf.gov.pl/jpk-client/"],
  ["PIT roczny", "/tax-estimate", "Twój e-PIT", "https://www.podatki.gov.pl/twoj-e-pit/"],
  ["ZUS DRA", "/tax-estimate", "eZUS", "https://www.zus.pl/ezus/logowanie?jezyk=pl"],
];
export function Filings({ month, companyId }: { month: string; companyId: string }) {
  const [note, set] = useState("");
  async function fingerprint(file?: File) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024 || !file.size) {
      set("Wybierz niepusty plik do 5 MB.");
      return;
    }
    try {
      const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      set(
        file.name +
          " · SHA-256 " +
          Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, "0")).join(""),
      );
    } catch {
      set("Przeglądarka nie odczytała pliku.");
    }
  }
  return (
    <details className="space-y-3 border-t pt-3">
      <summary className="cursor-pointer font-semibold">Deklaracje i potwierdzenia</summary>
      <p>
        Okres kontrolny {month}. Zweryfikuj firmę, okres i rodzaj deklaracji w wybranym serwisie. Program
        przygotowuje XML JPK, PIT roczny i ZUS DRA w obsługiwanych wariantach JDG. Podpis przygotuj poza aplikacją. ZUS DRA wyślij w eZUS. Do
        JPK możesz również użyć Klienta JPK WEB.
      </p>
      <FilingGateway key={companyId} companyId={companyId} />
      {offices.map(([name, href, action, url]) => (
        <div key={name} className="flex flex-wrap justify-between gap-2">
          <Link className="text-primary underline" href={href+"?month="+encodeURIComponent(month)}>
            {name} · sprawdź dane
          </Link>
          <a className="text-primary underline" href={url} target="_blank" rel="noopener noreferrer">
            {action} ↗
          </a>
        </div>
      ))}
      <label className="block">
        Oblicz sumę kontrolną pliku potwierdzenia
        <input
          type="file"
          className="mt-2 block w-full min-w-0"
          onChange={(e) => void fingerprint(e.target.files?.[0])}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        Plik pozostaje na urządzeniu. Suma pomaga porównać kopie, nie sprawdza poprawności ani złożenia deklaracji.
      </p>
      <p className="break-all font-mono text-xs" role="status">
        {note}
      </p>
    </details>
  );
}
