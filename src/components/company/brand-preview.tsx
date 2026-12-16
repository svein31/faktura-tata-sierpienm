"use client";
import Link from "next/link";
import { useAppStore } from "@/lib/store";
import { styles, personalMessage } from "@/lib/pdf/brand";
import type { PrintConfig } from "@/lib/pdf/print-config";
import { Input, Textarea } from "@/components/ui/input";
export function BrandPreview({ config, set }: { config: PrintConfig; set: (c: PrintConfig) => void }) {
  const company = useAppStore((s) => s.company);
  const name = company?.companyName || "Twoja firma";
  const line = config.layout === "frame",
    band = config.layout === "band";
  return (
    <div className="space-y-4 sm:col-span-2">
      <div className="flex flex-wrap gap-2">
        {styles.map((style) => (
          <button
            type="button"
            key={style.layout}
            aria-pressed={style.layout === config.layout}
            onClick={() => set({ ...config, layout: style.layout, accentColor: style.accentColor })}
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm aria-pressed:ring-2 aria-pressed:ring-primary"
          >
            <span className="size-3 rounded-full" style={{ background: style.accentColor }} />
            {style.name}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <label className="block">
            Podpis firmy
            <Input
              value={config.signature || ""}
              maxLength={70}
              onChange={(e) => set({ ...config, signature: e.target.value })}
            />
          </label>
          <label className="block">
            Wiadomość do faktury
            <Textarea
              value={config.message || ""}
              maxLength={1200}
              rows={5}
              onChange={(e) => set({ ...config, message: e.target.value })}
              placeholder="Dzień dobry, przesyłamy dokument {numer}. Termin płatności przypada na {termin}."
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Dostępne pola {"{numer}, {firma}, {termin}"}. Wstawisz szablon w oknie wysyłki.
          </p>
          <Link href="/settings/companies" className="text-sm font-semibold text-primary underline">
            Zmień logo w danych firmy
          </Link>
        </div>
        <aside className="min-w-0 space-y-3 text-sm">
          <b>Podgląd poglądowy</b>
          <div className="space-y-4 rounded-xl border bg-white p-4 text-slate-800 [overflow-wrap:anywhere]">
            <div
              className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3"
              style={{
                border: line ? "2px solid " + config.accentColor : undefined,
                borderTop: band ? "7px solid " + config.accentColor : undefined,
              }}
            >
              {company?.logoUrl?.startsWith("data:image/") ? (
                <img src={company.logoUrl} alt="Logo firmy" className="max-h-12 max-w-24 object-contain" />
              ) : (
                <b>{name}</b>
              )}
              <b style={{ color: config.accentColor }}>Faktura FV/001</b>
            </div>
            <p
              className={"flex justify-between gap-2 border-b " + (config.layout === "compact" ? "py-1" : "py-4")}
            >
              <span>Usługa</span>
              <strong>1 230,00 zł</strong>
            </p>
            <p className="text-xs">
              {config.footerText} {config.signature}
            </p>
          </div>
          {config.message && (
            <p className="whitespace-pre-line rounded-xl bg-muted p-3 [overflow-wrap:anywhere]">
              {personalMessage(config.message, config.signature || "", {
                firma: name,
                numer: "FV/001",
                termin: "15.01.2027",
              })}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
