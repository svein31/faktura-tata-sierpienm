"use client";
import { useEffect, useState } from "react";
import { events, evaluate, runRule, validBoard, type Board, type Rule, type Signal } from "@/lib/assistant/flows";
import { categories } from "@/lib/assistant/rules";
import { Button } from "@/components/ui/button";
import { Select, Input } from "@/components/ui/input";
import Link from "next/link";
const blank: Rule = { id: "test", enabled: true, type: "late", value: "", category: "inne" };
export function Flows({ id, list }: { id: string; list: Signal[] }) {
  const url = "/api/assistant/workspace?companyId=" + id;
  const [board, set] = useState<Board>(),
    [version, rev] = useState<string | null>(null),
    [draft, edit] = useState(blank),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [trial, test] = useState(false);
  const [stamp] = useState(() => new Date().toISOString());
  useEffect(() => {
    const c = new AbortController();
    fetch(url, { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        if (!c.signal.aborted) {
          set(d.data || { rules: [], history: [] });
          rev(d.version);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) warn("Nie udało się odczytać reguł. Odśwież asystenta.");
      });
    return () => c.abort();
  }, [url]);
  async function save(next: Board) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      const data = { rules: next.rules, history: evaluate(next, list, stamp).history };
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data, version }),
      });
      const d = await res.json();
      if (!res.ok) throw Error(d.error);
      set(data);
      rev(d.version);
      test(false);
    } catch (e) {
      warn(e instanceof Error ? e.message : "Błąd zapisu.");
    } finally {
      wait(false);
    }
  }
  const result = board ? evaluate(board, list, stamp) : null;
  useEffect(() => {
    if (board && result && !busy && !error && JSON.stringify(result.history) !== JSON.stringify(board.history))
      void save(board);
  }, [board, list, busy, error]);
  const valid = validBoard({ rules: [draft], history: [] });
  const preview = trial && valid ? runRule(draft, list) : [];
  function change(delta: Partial<Rule>) {
    edit({ ...draft, ...delta });
    test(false);
  }
  const pending = result?.tickets.filter((t) => !t.done) || [];
  return (
    <details className="surface-card space-y-4 p-5 text-sm">
      <summary className="cursor-pointer font-semibold">Automatyzacje · {pending.length} do sprawdzenia</summary>
      {error && <p role="alert">{error}</p>}
      {board && (
        <>
          <p>
            Reguły działają przy otwieraniu i odświeżaniu asystenta. Alerty i zadania widzi właściciel. Każdą
            wysyłkę i zmianę kosztu zatwierdzasz samodzielnie.
          </p>
          {result && result.total > 200 && <p>Pokazano 200 z {result.total} dopasowań. Zawęź reguły.</p>}
          <div className="max-h-72 overflow-auto">
            {pending.map((t) => (
              <div key={t.id} className="flex flex-wrap gap-2 border-b py-2">
                <Link className="flex-1 break-words text-primary underline" href={t.href}>
                  {t.title}
                </Link>
                <button
                  disabled={busy}
                  onClick={() =>
                    save({
                      ...board,
                      history: result!.history.map((h) => (h.id === t.id ? { ...h, done: true } : h)),
                    })
                  }
                >
                  Gotowe
                </button>
                {t.suggestion && (
                  <details className="w-full">
                    <summary className="cursor-pointer">Treść przypomnienia</summary>
                    <p className="my-2 text-xs">Sprawdź saldo i termin. Wiadomość nie została wysłana.</p>
                    <textarea
                      className="w-full rounded-lg border bg-background p-3"
                      aria-label="Szkic przypomnienia"
                      rows={6}
                      defaultValue={t.suggestion}
                      key={t.suggestion}
                    />
                  </details>
                )}
              </div>
            ))}
          </div>
          {board.rules.map((r) => (
            <div key={r.id} className="flex flex-wrap gap-3 border-t pt-2">
              <b>
                {events[r.type]} {r.value}{" "}
                {r.type === "large" ? "PLN" : r.type === "supplier" ? "→ " + r.category : ""}
              </b>
              <button
                disabled={busy}
                onClick={() =>
                  save({
                    ...board,
                    rules: board.rules.map((item) =>
                      item.id === r.id ? { ...item, enabled: !item.enabled } : item,
                    ),
                  })
                }
              >
                {r.enabled ? "Wstrzymaj" : "Wznów"}
              </button>
              <button
                disabled={busy}
                onClick={() => save({ ...board, rules: board.rules.filter((item) => item.id !== r.id) })}
              >
                Usuń regułę
              </button>
            </div>
          ))}
          <fieldset disabled={busy} className="space-y-3 rounded-xl bg-muted/50 p-4">
            <label className="block">
              Jeżeli
              <Select
                value={draft.type}
                onChange={(e) => change({ type: e.target.value as Rule["type"], value: "" })}
              >
                {Object.entries(events).map(([v, s]) => (
                  <option key={v} value={v}>
                    {s}
                  </option>
                ))}
              </Select>
            </label>
            {draft.type === "large" && (
              <label className="block">
                Próg brutto w PLN
                <Input
                  value={draft.value}
                  inputMode="decimal"
                  onChange={(e) => change({ value: e.target.value })}
                />
              </label>
            )}
            {draft.type === "supplier" && (
              <>
                <label className="block">
                  Pełna nazwa dostawcy
                  <Input maxLength={100} value={draft.value} onChange={(e) => change({ value: e.target.value })} />
                </label>
                <label className="block">
                  Proponuj kategorię
                  <Select value={draft.category} onChange={(e) => change({ category: e.target.value })}>
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </Select>
                </label>
              </>
            )}
            <p>
              {
                {
                  late: "Przygotuj przypomnienie do sprawdzenia",
                  large: "Pokaż alert właścicielowi",
                  supplier: "Podpowiedz kategorię przy przeglądaniu niezatwierdzonych zakupów",
                  account:"Zweryfikuj nowy rachunek odbiorcy",
                  duplicate:"Sprawdź powtórzone dokumenty i operacje",
                  closed:"Porównaj dokument z zamkniętym okresem",
                  missing: "Dodaj zadanie odnalezienia dokumentu",
                }[draft.type]
              }
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={!valid} onClick={() => test(true)}>
                Testuj regułę
              </Button>
              <Button
                disabled={
                  !trial ||
                  !valid ||
                  board.rules.length >= 20 ||
                  board.rules.some(
                    (r) => r.type === draft.type && r.value === draft.value && r.category === draft.category,
                  )
                }
                onClick={() => save({ ...board, rules: [...board.rules, { ...draft, id: crypto.randomUUID() }] })}
              >
                Włącz regułę
              </Button>
            </div>
            {trial && (
              <div role="status">
                Dopasowania · {preview.length}
                {preview.slice(0, 3).map((t) => (
                  <p key={t.id}>{t.title}</p>
                ))}
              </div>
            )}
          </fieldset>
          <details>
            <summary>Historia zadań ({board.history.length} z 200)</summary>
            <div className="max-h-64 overflow-auto">
              {board.history.map((t) => (
                <p key={t.id} className="border-t py-2">
                  {new Date(t.date).toLocaleDateString("pl-PL")} · {t.done ? "Obsłużono" : "Wykryto"} · {t.title}
                </p>
              ))}
            </div>
          </details>
        </>
      )}
    </details>
  );
}
