"use client";
import { useEffect, useState } from "react";
import { useAppStore } from "@/lib/store";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
type Row = {
  stamp: string;
  previous?: string;
  original: string;
  id: string;
  kind: string;
  number: string;
  recipient: string;
  iban: string;
  currency: string;
  amount: number;
};
type Data = {
  duplicates: number;
  rows: Row[];
  accounts: { stamp: string; id: string; accountName: string; accountNumber: string }[];
  truncated: boolean;
};
export function TransferPack() {
  const companyId = useAppStore((s) => s.selectedCompanyId),
    [data, setData] = useState<Data | null>(null),
    [selected, setSelected] = useState<string[]>([]),
    [accountId, setAccountId] = useState(""),
    [format, setFormat] = useState("pain001"),
    [executionDate, setExecutionDate] = useState(new Date().toISOString().slice(0, 10)),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0),
    [confirm, check] = useState(false),
    [extra, ack] = useState(false);
  const chosen = data?.rows.filter((r) => selected.includes(r.kind + r.id)) || [];
  const changed = chosen.some((r) => r.previous || r.iban !== r.original);
  const currencies = new Set(chosen.map((r) => r.currency));
  const reset = () => {
    check(false);
    ack(false);
  };
  useEffect(() => {
    const controller = new AbortController();
    reset();
    setData(null);
    setSelected([]);
    setAccountId("");
    setError("");
    if (companyId)
      fetch("/api/banking/transfers?companyId=" + companyId, { signal: controller.signal })
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.error);
          return d;
        })
        .then((d: Data) => {
          if (controller.signal.aborted) return;
          setData(d);
          setAccountId(d.accounts[0]?.id || "");
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    return () => controller.abort();
  }, [companyId, revision]);
  async function download() {
    const snapshot = companyId;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/banking/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: snapshot,
          confirm,
          accountStamp: data?.accounts.find((a) => a.id === accountId)?.stamp,
          bankAccountId: accountId,
          format,
          executionDate,
          items: data?.rows
            .filter((r) => selected.includes(r.kind + r.id))
            .map((r) => ({ id: r.id, kind: r.kind, iban: r.iban, stamp: r.stamp, checked: extra })),
        }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      const blob = await response.blob();
      if (useAppStore.getState().selectedCompanyId !== snapshot) return;
      const url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download =
        "przelewy-" + executionDate + (format === "pain001" ? ".xml" : format === "csv" ? ".csv" : ".txt");
      a.click();
      URL.revokeObjectURL(url);
      reload((v) => v + 1);
    } catch (e) {
      if (useAppStore.getState().selectedCompanyId === snapshot)
        setError(e instanceof Error ? e.message : "Błąd eksportu.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-4 p-5">
      <h2 className="font-semibold">Paczka przelewów kosztowych</h2>
      <p className="text-sm text-muted-foreground">
        Wybierz koszty i sprawdź rachunki odbiorców. Pobranie pliku nie zmienia statusu płatności. Bank może
        wymagać własnego profilu importu. Przelewy podatkowe i MPP przygotuj w bankowości. Widoczne są koszty po
        akceptacji. Historia pobrań obejmuje pliki utworzone od uruchomienia kontroli.
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div onChange={reset} className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          Rachunek firmy
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Wybierz rachunek</option>
            {data?.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.accountName}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-sm">
          Format
          <Select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="pain001">ISO 20022 pain.001 XML</option>
            <option value="csv">CSV</option>
            <option value="elixir">Elixir-O · PLN</option>
          </Select>
        </label>
        <label className="text-sm">
          Data wykonania
          <Input type="date" value={executionDate} onChange={(e) => setExecutionDate(e.target.value)} />
        </label>
      </div>
      <div onChange={reset} className="max-h-96 space-y-3 overflow-y-auto">
        {data?.rows.map((row) => {
          const key = row.kind + row.id;
          return (
            <div key={key} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2">
              <label className="flex min-w-0 items-start gap-2 text-sm">
                <input
                  className="mt-1 h-4 w-4 shrink-0"
                  type="checkbox"
                  checked={selected.includes(key)}
                  onChange={(e) =>
                    setSelected((s) => (e.target.checked ? [...s, key] : s.filter((k) => k !== key)))
                  }
                />
                <span className="break-words">
                  {row.number} · {row.recipient}
                  <br />
                  {formatMoney(row.amount, row.currency)}
                </span>
              </label>
              <Input
                aria-label={"IBAN odbiorcy " + row.number}
                placeholder="IBAN odbiorcy"
                value={row.iban}
                onChange={(e) =>
                  setData(
                    (d) =>
                      d && {
                        ...d,
                        rows: d.rows.map((r) => (r.kind + r.id === key ? { ...r, iban: e.target.value } : r)),
                      },
                  )
                }
              />
            </div>
          );
        })}
      </div>
      {data && !data.rows.length && <p className="text-sm">Brak zatwierdzonych kosztów do eksportu.</p>}
      {data?.truncated && <p className="text-sm">Wyświetlono pierwszych 100 kosztów.</p>}
      {!!data?.duplicates && (
        <p role="status">
          Wyłączone dokumenty z możliwym duplikatem · {data.duplicates}. Porównaj zakupy i wydatki.
        </p>
      )}
      {chosen.length > 0 && (
        <div className="space-y-3 rounded-xl border p-4 text-sm">
          <strong>
            {currencies.size === 1
              ? "Suma · " +
                formatMoney(
                  chosen.reduce((sum, r) => sum + Math.round(r.amount * 100), 0) / 100,
                  chosen[0].currency,
                )
              : "Wybierz jedną walutę"}
          </strong>
          {chosen.map((r) => (
            <p className="break-words" key={r.kind + r.id}>
              {r.number} · {r.recipient} · {formatMoney(r.amount, r.currency)}
              <br />
              {r.iban || "Brak rachunku"} {r.previous && " · Plik utworzono " + r.previous.slice(0, 10)}{" "}
              {r.iban !== r.original && " · Nowy rachunek"}
            </p>
          ))}
          {changed && (
            <label className="block">
              <input type="checkbox" checked={extra} onChange={(e) => ack(e.target.checked)} /> Potwierdzam nowe
              rachunki i wykluczam powtórną płatność.
            </label>
          )}
          <label className="block">
            <input type="checkbox" checked={confirm} onChange={(e) => check(e.target.checked)} /> Sprawdziłem
            odbiorców, rachunki i kwoty. Pobieram tylko plik.
          </label>
        </div>
      )}
      <Button variant="outline" disabled={busy} onClick={() => reload((v) => v + 1)}>
        Odśwież koszty
      </Button>
      <Button
        loading={busy}
        disabled={
          !confirm ||
          (changed && !extra) ||
          currencies.size !== 1 ||
          chosen.some((r) => !r.iban.trim()) ||
          !accountId ||
          !selected.length ||
          selected.length > 100
        }
        onClick={download}
      >
        Pobierz paczkę ({selected.length})
      </Button>
    </Card>
  );
}
