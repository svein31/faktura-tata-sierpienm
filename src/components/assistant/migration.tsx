"use client";
import { convert, fields, mapping, sources, matchProvider, csvCheck } from "@/lib/assistant/migration";
import { useState } from "react";
import { Button } from "@/components/ui/button";
export function Mapper({
  text,
  kind,
  apply,
  invalidate,
}: {
  text: string;
  kind: "sale" | "expense";
  apply: (t: string) => void;
  invalidate: () => void;
}) {
  const [source, pick] = useState(0);
  const input = mapping(text, kind, source);
  const [map, set] = useState(input.map);
  const suggested=matchProvider(input.headers);
  const preview=csvCheck(input,map);
  const [initialOpen] = useState(() => map.slice(0, 4).includes(-1) || (map[4] < 0 && map[5] < 0) || undefined);
  const [error, warn] = useState("");
  const control = "mt-1 h-10 w-full min-w-0 rounded-lg border bg-background px-2";
  return (
    <details className="space-y-3 rounded-xl border p-3" open={initialOpen}>
      <summary className="cursor-pointer font-medium">Dopasuj kolumny · {input.rows.length} wierszy</summary>
      {suggested>0&&source!==suggested&&<Button variant="subtle" onClick={()=>{pick(suggested);set(mapping(text,kind,suggested).map);invalidate();warn("")}}>Wypróbuj układ {sources[suggested]}</Button>}
      <label className="block">
        Źródło CSV
        <select
          aria-label="Źródło CSV"
          value={source}
          className={control}
          onChange={(e) => {
            const n = Number(e.target.value);
            pick(n);
            set(mapping(text, kind, n).map);
            invalidate();
            warn("");
          }}
        >
          {sources.map((s, i) => (
            <option value={i} key={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-muted-foreground">
        Sprawdź przypisanie na podstawie pierwszego wiersza. Nagłówki zależą od ustawień eksportu. Plik powinien
        zawierać tylko zwykłe faktury jednego rodzaju i jeden wiersz na dokument.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map((label, i) => (
          <label className="min-w-0" key={label}>
            {label}
            {i < 4 ? " *" : ""}
            <select
              aria-label={"Kolumna · " + label}
              value={map[i]}
              className={control}
              onChange={(e) => {
                invalidate();
                warn("");
                set(map.map((n, j) => (i === j ? Number(e.target.value) : n)));
              }}
            >
              <option value="-1">Pomiń</option>
              {input.headers.map((h, j) => (
                <option key={j} value={j}>
                  {j + 1}. {h.slice(0, 60)}
                </option>
              ))}
            </select>
            <span className="block truncate text-xs text-muted-foreground">
              {(input.rows[0][map[i]] || "—").slice(0, 72)}
            </span>
          </label>
        ))}
      </div>
      <div className="space-y-1 rounded-lg bg-muted/50 p-3 break-words">
        <p>Kontrola CSV · {preview.alerts.length} uwag</p>
        {!!preview.totals.length&&<p>Suma brutto odczytanych wierszy przed usunięciem powtórzeń · {preview.totals.join(" / ")}</p>}
        {preview.alerts.slice(0,5).map((text,i)=><p key={i} className="text-finance-warning">{text}</p>)}
      </div>
      <Button
        onClick={() => {
          try {
            warn("");
            apply(convert(input, map));
          } catch (e) {
            warn(e instanceof Error ? e.message : "Błąd danych.");
          }
        }}
      >
        Przelicz podgląd
      </Button>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
