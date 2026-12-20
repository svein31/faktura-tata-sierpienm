"use client";
import { Input, Select } from "@/components/ui/input";
import type { ManualEntry } from "@/lib/banking/manual";
export function ManualTransaction({ entry, change }: { entry: ManualEntry; change: (e: ManualEntry) => void }) {
  const field = (k: keyof ManualEntry) => ({
    value: entry[k],
    onChange: (e: { target: { value: string } }) => change({ ...entry, [k]: e.target.value }),
  });
  return (
    <div className="grid gap-4 py-3 text-sm sm:grid-cols-2">
      <label>
        Rodzaj operacji
        <Select {...field("direction")}>
          <option value="in">Wpływ</option>
          <option value="out">Wydatek</option>
        </Select>
      </label>
      <label>
        Data księgowania
        <Input type="date" {...field("date")} />
      </label>
      <label>
        Kwota bez znaku
        <Input inputMode="decimal" placeholder="0,00" {...field("amount")} />
      </label>
      <label>
        Waluta
        <Input
          maxLength={3}
          value={entry.currency}
          onChange={(e) => change({ ...entry, currency: e.target.value.toUpperCase() })}
        />
      </label>
      <label className="sm:col-span-2">
        Tytuł operacji
        <Input maxLength={200} placeholder="Np. zapłata za FV 12/2026" {...field("title")} />
      </label>
      <label>
        Kontrahent (opcjonalnie)
        <Input maxLength={200} {...field("name")} />
      </label>
      <label>
        ID operacji z banku (opcjonalnie)
        <Input maxLength={200} {...field("reference")} />
      </label>
      <p className="sm:col-span-2 text-muted-foreground">
        Przepisz ID z wyciągu, aby ułatwić wykrycie powtórzeń. Nie dodawaj ponownie tej samej operacji z pliku.
      </p>
    </div>
  );
}
