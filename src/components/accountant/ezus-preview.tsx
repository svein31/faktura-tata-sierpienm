"use client";
import { ArrowUpRight, Download, ShieldCheck } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { isValidNipFormat, normalizeNip } from "@/lib/validation";

export function EzusPreview() {
  const company = useAppStore((s) => s.companies.find((c) => c.id === s.selectedCompanyId));
  const nip = normalizeNip(company?.nip || "");
  const ready = isValidNipFormat(nip) && !/^0+$/.test(nip);
  return (
    <section aria-labelledby="ezus-title" className="mx-auto max-w-3xl space-y-5 text-sm leading-relaxed">
      <div className="space-y-2">
        <div className="flex items-center gap-2 font-semibold text-finance-positive">
          <ShieldCheck size={18} /> Tylko odczyt
        </div>
        <h1 id="ezus-title" className="text-2xl font-semibold">
          Saldo i wpłaty eZUS
        </h1>
        <p>
          Ten podgląd nie zmienia podatków, nie składa deklaracji i nie zleca płatności. Dane z portalu pozostają
          na tym urządzeniu.
        </p>
      </div>
      {ready && company ? (
        <div key={company.id} className="space-y-4 rounded-xl border bg-card p-5">
          <div className="break-words">
            <h2 className="font-semibold" data-ezus-payer={nip}>
              {company.companyName}
            </h2>
            <p className="text-muted-foreground">NIP {nip} · Sprawdź, czy w eZUS wybrano tego samego płatnika.</p>
          </div>
          <ol className="list-decimal space-y-4 border-t pl-5 pt-4 marker:font-semibold">
            <li className="space-y-2 pl-1">
              <strong>Dodaj rozszerzenie do Chrome na komputerze</strong>
              <p>Pomiń ten krok, jeśli masz już wersję 0.2.0. Usuń wcześniejszą wersję przed instalacją.</p>
              <a
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground"
                href="/FakturaProsto-eZUS-0.2.0.zip"
                download
              >
                <Download size={16} /> Pobierz dodatek ZIP
              </a>
              <details>
                <summary className="cursor-pointer font-medium text-primary">Jak zainstalować dodatek?</summary>
                <p className="mt-2 break-words">
                  Rozpakuj ZIP. Wpisz w pasku Chrome <code>chrome://extensions</code>, włącz tryb programisty i
                  wybierz „Załaduj rozpakowane”. Wskaż folder z plikiem manifest.json.
                </p>
              </details>
            </li>
            <li className="pl-1">
              <strong>Połącz tę kartę</strong>
              <p>
                W menu rozszerzeń kliknij FakturaProsto i wybierz „Połącz tę kartę na 10 minut”. Pozostaw ją
                otwartą.
              </p>
            </li>
            <li className="space-y-2 pl-1">
              <strong>Otwórz saldo w drugiej karcie</strong>
              <p>
                Po zalogowaniu wybierz Składki i salda → Należne składki i wpłaty → Ogółem. Kliknij dodatek, zezwól
                na odczyt i wróć tutaj.
              </p>
              <a
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                href="https://www.zus.pl/ezus/logowanie?jezyk=pl"
                target="_blank"
                rel="noopener noreferrer"
              >
                Przejdź do eZUS <ArrowUpRight size={16} />
              </a>
              <p className="rounded-lg bg-muted p-3">
                W eZUS przyciski płatności i wysyłki są prawdziwe. Podczas testu niczego nie podpisuj, nie wysyłaj
                i nie klikaj „Zapłać”.
              </p>
            </li>
          </ol>
        </div>
      ) : (
        <p role="status">Wybierz firmę z poprawnym polskim NIP w górnym pasku.</p>
      )}
      <p className="text-muted-foreground">
        Wersja testowa. Porównaj dzień salda i widoczne wpłaty z eZUS. Zmiana strony tabeli zastąpi poprzednią
        listę. Jeśli dane się różnią, rozłącz dodatek.
      </p>
    </section>
  );
}
