"use client";
import { useEffect, useRef, useState } from "react";
import { deviceKey, seal, unseal } from "@/lib/draft-lock";
import { useAppStore } from "@/lib/store";
import { useSessionUser } from "@/lib/session-context";
import type { FormState } from "./invoice-creator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export type Snapshot = {
  newContractorTaxIdType?: "nip" | "vat_eu" | "tin" | "none";
  form: FormState;
  numberMode: "auto" | "manual" | null;
  selectedBankAccountId: string;
};
type Item = { key: string; date: string; trash?: boolean; content: string };
const label = (s: Snapshot) =>
  [
    s.form.number || "Bez numeru",
    s.form.lines[0]?.name || "Bez nazwy",
    s.form.lines.length + " poz.",
    s.form.currency,
  ].join(" · ");
const meaningful = (f: FormState) =>
  !!(
    f.contractorId ||
    f.newContractor?.name ||
    f.notes ||
    f.lines.length > 1 ||
    f.lines[0]?.name ||
    f.lines[0]?.netPrice
  );
function validate(s: Snapshot, id: string) {
  const f = s?.form;
  if (
    !f ||
    f.sellerCompanyId !== id ||
    f.isCorrection ||
    !["purchase", "sale"].includes(f.type) ||
    !Array.isArray(f.lines) ||
    !f.lines.every(
      (l) => l && typeof l.name === "string" && typeof l.netPrice === "number" && typeof l.quantity === "number",
    ) ||
    typeof f.number !== "string" ||
    !f.newContractor ||
    typeof f.notes !== "string"
  )
    throw Error("Niezgodny dokument.");
  return s;
}
const labels: Partial<Record<keyof FormState, string>> = {
  number: "Numer",
  lines: "Pozycje",
  notes: "Uwagi",
  contractorId: "Nabywca",
  newContractor: "Dane kontrahenta",
  currency: "Waluta",
  paymentMethod: "Płatność",
  dueDate: "Termin",
  issueDate: "Wystawienie",
  saleDate: "Sprzedaż",
  recipient: "Odbiorca",
  type: "Rodzaj",
};
export function useDraftHistory(id: string, enabled: boolean, current: Snapshot, restore: (s: Snapshot) => void) {
  const nip = useAppStore((s) => s.company?.nip)?.replace(/[^0-9]/g, "");
  const [quick, showQuick] = useState("");
  useEffect(() => {
    try {
      showQuick(localStorage.getItem("fp:quick") || "");
    } catch {}
  }, [id]);
  async function importQuick() {
    if (
      !quick ||
      !nip ||
      current.form.type !== "sale" ||
      current.form.currency !== "PLN" ||
      meaningful(current.form)
    )
      return;
    try {
      const row = JSON.parse(await unseal("fp:quick:" + nip, password, quick));
      if (
        !row.name?.trim() ||
        !Number.isFinite(row.quantity) ||
        row.quantity <= 0 ||
        !Number.isFinite(row.netPrice) ||
        row.netPrice <= 0 ||
        !["23", "8", "5", "0"].includes(row.vatRate)
      )
        throw Error();
      const next = {
        ...current,
        form: {
          ...current.form,
          lines: [
            {
              id: crypto.randomUUID(),
              unit: "szt.",
              name: row.name,
              quantity: row.quantity,
              netPrice: row.netPrice,
              vatRate: row.vatRate,
            },
          ],
        },
      };
      if (!state || !device.current) return;
      const content = await seal(scope, device.current, JSON.stringify(next));
      write([{ key: crypto.randomUUID(), date: new Date().toISOString(), content }, ...state.items].slice(0, 20));
      last.current = JSON.stringify(next);
      restore(next);
      if (localStorage.getItem("fp:quick") === quick) localStorage.removeItem("fp:quick");
      showQuick("");
      notify("Wczytano pozycję offline. Wskaż nabywcę i sprawdź daty przed wystawieniem.");
    } catch {
      notify("Sprawdź hasło, NIP wybranej firmy i miejsce na urządzeniu. Zachowano szkic offline.");
    }
  }
  const scope = "fp:versions:" + useSessionUser().id + ":" + id;
  const legacy = "fakturo_local_draft_v3_" + id;
  const [state, update] = useState<{ scope: string; items: Item[]; prompt?: Snapshot }>();
  const [preview, view] = useState<Snapshot>(),
    [message, notify] = useState(""),
    [status, mark] = useState<"idle" | "saving" | "saved">("idle");
  const [password, secret] = useState(""),
    [remote, record] = useState<{ version: string | null; copy?: Snapshot }>(),
    [queued, queue] = useState(false),
    [busy, wait] = useState(false),
    [online, setOnline] = useState(true);
  const closed = useRef(false),
    before = useRef(""),
    last = useRef(""),
    device = useRef<CryptoKey | undefined>(undefined);
  const revision = useRef(0);
  const active = state?.scope === scope && enabled && !closed.current;
  const serialized = JSON.stringify(current);
  const url = "/api/assistant/workspace?slot=draft&companyId=" + id;
  function write(items: Item[]) {
    if ((localStorage.getItem(scope) || "") !== before.current)
      throw Error("Inna karta zmieniła szkic. Wczytaj stronę ponownie przed zapisem.");
    const value = JSON.stringify(items);
    localStorage.setItem(scope, value);
    before.current = value;
    update({ scope, items });
  }
  useEffect(() => {
    let alive = true;
    revision.current++;
    wait(false);
    mark("idle");
    update(undefined);
    view(undefined);
    secret("");
    record(undefined);
    queue(false);
    notify("");
    closed.current = false;
    before.current = "";
    last.current = "";
    device.current = undefined;
    if (!enabled) return;
    const setup = async () => {
      const key = await deviceKey(scope);
      if (!alive) return;
      device.current = key;
      const raw = localStorage.getItem(scope) || "";
      const rows: Item[] = JSON.parse(raw || "[]");
      const latest = rows.find((x) => !x.trash);
      const old = localStorage.getItem(legacy);
      if (!latest && old) {
        const parsed = JSON.parse(old);
        if (parsed.form?.sellerCompanyId === id && !parsed.form?.isCorrection && meaningful(parsed.form)) {
          const snap = validate(parsed, id);
          const content = await seal(scope, key, JSON.stringify(snap));
          if (!alive) return;
          before.current = raw;
          write([
            { key: crypto.randomUUID(), date: parsed.savedAt || new Date().toISOString(), content },
            ...rows,
          ]);
          if (localStorage.getItem(legacy) === old) localStorage.removeItem(legacy);
          update((prev) => prev && { ...prev, prompt: snap });
          return;
        }
      }
      const snap = latest ? validate(JSON.parse(await unseal(scope, key, latest.content)), id) : undefined;
      if (!alive) return;
      before.current = raw;
      update({ scope, items: rows, prompt: snap });
    };
    void setup().catch(() => {
      if (alive) notify("Nie można odczytać historii na tym urządzeniu. Autozapis wstrzymany.");
    });
    return () => {
      revision.current++;
      alive = false;
    };
  }, [scope, enabled, id, legacy]);
  useEffect(() => {
    if (!active || state?.prompt || !meaningful(current.form) || last.current === serialized || !device.current)
      return;
    let alive = true;
    mark("saving");
    const key = device.current;
    const timer = setTimeout(async () => {
      try {
        const content = await seal(scope, key, serialized);
        if (!alive || closed.current) return;
        const items = [
          { key: crypto.randomUUID(), content, date: new Date().toISOString() },
          ...state.items,
        ].slice(0, 20);
        write(items);
        last.current = serialized;
        mark("saved");
      } catch (e) {
        if (alive) {
          notify(e instanceof Error ? e.message : "Brak miejsca na zapis.");
          mark("idle");
        }
      }
    }, 650);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [scope, active, serialized, state]);
  function take(s: Snapshot) {
    if (!active || !state || s.form.sellerCompanyId !== id) return;
    restore(s);
    view(undefined);
    update({ ...state, prompt: undefined });
    notify("Wczytano do formularza. Sprawdź daty, numer, dane i rachunek.");
  }
  function move(item: Item, remove = false) {
    if (!state || !active) return;
    try {
      write(
        remove
          ? state.items.filter((t) => t.key !== item.key)
          : state.items.map((t) => (t.key === item.key ? { ...t, trash: !t.trash } : t)),
      );
      view(undefined);
      last.current = serialized;
      mark("idle");
    } catch (e) {
      notify(String(e));
    }
  }
  function finish() {
    if (!active || state?.prompt) return;
    closed.current = true;
    try {
      if (localStorage.getItem(scope) === before.current) localStorage.removeItem(scope);
    } catch {}
  }
  useEffect(() => {
    const report = () => setOnline(navigator.onLine);
    report();
    window.addEventListener("online", report);
    window.addEventListener("offline", report);
    return () => {
      window.removeEventListener("online", report);
      window.removeEventListener("offline", report);
    };
  }, []);
  async function sync(action: "check" | "save" | "delete") {
    if (!active || busy || !state) return;
    const start = revision.current;
    queue(false);
    wait(true);
    notify("");
    try {
      if (action === "check") {
        const res = await fetch(url, { cache: "no-store" });
        const d = await res.json();
        if (!res.ok) throw Error(d.error);
        const copy = d.data ? validate(JSON.parse(await unseal(scope, password, d.data)), id) : undefined;
        if (start !== revision.current || closed.current) return;
        record({ version: d.version, copy });
        notify(copy ? "Sprawdź wersję z serwera." : "Brak kopii na serwerze.");
      } else {
        if (!remote) return;
        const data = action === "delete" ? null : await seal(scope, password, serialized);
        if (closed.current || start !== revision.current) return;
        const r = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version: remote.version, data }),
        });
        const d = await r.json();
        if (start !== revision.current || closed.current) return;
        if (!r.ok) {
          if (r.status === 409) record(undefined);
          throw Error(d.error);
        }
        record({ version: d.version, copy: data ? current : undefined });
        notify(data ? "Zsynchronizowano szkic bez wystawiania dokumentu." : "Usunięto kopię z serwera.");
      }
    } catch (e) {
      if (start !== revision.current) return;
      notify(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Sprawdź połączenie i hasło do kopii. Nie zmieniono formularza.",
      );
    } finally {
      if (start === revision.current) wait(false);
    }
  }
  useEffect(() => {
    if (online && queued && active && !busy) void sync("save");
  }, [online, queued, active, busy]);
  const panel = enabled ? (
    <div className="space-y-2 text-sm">
      {!online && (
        <p role="status">Praca bez sieci · Pozostaw formularz otwarty. Wystawienie wymaga połączenia.</p>
      )}
      {active && state?.prompt && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
          <span>Odnaleziono szkic z tego urządzenia.</span>
          <Button type="button" size="sm" onClick={() => take(state.prompt!)}>
            Przywróć
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              try {
                write(state.items.map((x) => ({ ...x, trash: true })));
              } catch (e) {
                notify(String(e));
              }
            }}
          >
            Odrzuć
          </Button>
        </div>
      )}
      {active && state && (
        <details className="space-y-3 rounded-xl border p-3">
          <summary className="cursor-pointer font-medium">Historia szkicu i synchronizacja</summary>
          <p className="text-xs">
            Do 20 zaszyfrowanych wersji wraz z koszem w tym profilu przeglądarki. Po zapisaniu dokumentu lokalna
            historia tego szkicu jest usuwana. Współdzielisz urządzenie? Korzystaj z własnego profilu.
          </p>
          {state.prompt ? (
            <p>Przywróć szkic lub przenieś go do kosza, by kontynuować.</p>
          ) : (
            <>
              <div className="max-h-60 overflow-y-auto">
                {state.items.map((t) => (
                  <div key={t.key} className="flex flex-wrap items-center gap-3 border-t py-2">
                    <span>
                      {t.trash ? "Kosz · " : ""}
                      {new Date(t.date).toLocaleString("pl-PL")}
                    </span>
                    <button
                      type="button"
                      className="text-primary underline"
                      onClick={async () => {
                        try {
                          view(validate(JSON.parse(await unseal(scope, device.current!, t.content)), id));
                        } catch {
                          notify("Błąd odczytu wersji.");
                        }
                      }}
                    >
                      Porównaj
                    </button>
                    <button type="button" onClick={() => move(t)}>
                      {t.trash ? "Wyjmij z kosza" : "Do kosza"}
                    </button>
                    {t.trash && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm("Usunąć tę wersję bezpowrotnie?")) move(t, true);
                        }}
                      >
                        Usuń trwale
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {preview && (
                <div className="space-y-2 rounded-lg bg-muted p-3 break-words">
                  <b>{label(preview)}</b>
                  <p>
                    Zmiany względem formularza ·{" "}
                    {(Object.keys(labels) as (keyof FormState)[])
                      .filter((k) => JSON.stringify(preview.form[k]) !== JSON.stringify(current.form[k]))
                      .map((k) => labels[k])
                      .join(", ") || "brak w porównywanych polach"}
                  </p>
                  {preview.form.lines.map((l, i) => (
                    <p key={i}>
                      {l.name} · {l.quantity} × {l.netPrice} netto · VAT {l.vatRate}
                    </p>
                  ))}
                  <Button type="button" onClick={() => take(preview)}>
                    Wczytaj tę wersję
                  </Button>
                </div>
              )}
              <p>
                Jedna prywatna kopia między urządzeniami. Ustaw osobne hasło (min. 12 znaków). Nie można go
                odzyskać. Kopia pozostaje na serwerze do usunięcia.
              </p>
              <label className="block">
                {quick && (
                  <span className="block">
                    Wykryto szkic offline. Do wczytania wybierz pusty formularz sprzedaży w PLN i wpisz hasło
                    szkicu.
                  </span>
                )}
                Hasło do kopii
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  maxLength={160}
                  disabled={busy || queued}
                  onChange={(e) => {
                    secret(e.target.value);
                    record(undefined);
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!online || busy || queued || password.length < 12}
                  onClick={() => sync("check")}
                >
                  Sprawdź kopię
                </Button>
                {quick && (
                  <Button
                    type="button"
                    disabled={
                      busy ||
                      password.length < 12 ||
                      current.form.type !== "sale" ||
                      current.form.currency !== "PLN" ||
                      meaningful(current.form)
                    }
                    onClick={importQuick}
                  >
                    Wczytaj szkic offline
                  </Button>
                )}
                {remote?.copy && (
                  <>
                    <Button type="button" variant="outline" onClick={() => view(remote.copy)}>
                      Porównaj kopię
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || queued || !online}
                      onClick={() => {
                        if (confirm("Usunąć kopię z serwera?")) void sync("delete");
                      }}
                    >
                      Usuń kopię
                    </Button>
                  </>
                )}
                {remote && (
                  <Button
                    type="button"
                    disabled={busy || !meaningful(current.form)}
                    onClick={() => {
                      if (queued) {
                        queue(false);
                        return;
                      }
                      if (remote.copy && !confirm("Zastąpić ostatnią kopię na serwerze bieżącym szkicem?")) return;
                      if (!online) queue(true);
                      else void sync("save");
                    }}
                  >
                    {queued ? "Anuluj kolejkę" : online ? "Synchronizuj szkic" : "Wyślij po połączeniu"}
                  </Button>
                )}
              </div>
              {queued && <p>Po połączeniu ta karta prześle bieżący stan szkicu. Zostaw ją otwartą.</p>}
            </>
          )}
        </details>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  ) : null;
  return { panel, finish, autosaveStatus: active ? status : "idle" };
}
