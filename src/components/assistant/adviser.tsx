"use client";
import { Answer, Explain } from "./answers";
import { requestTopic } from "@/lib/assistant/advice";
import { useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Analysis } from "@/lib/assistant/analysis";
import { classify, risk, matchingTips } from "@/lib/assistant/adviser";
import { useLayoutPrefs } from "./layout";
export function Adviser({
  data,
  id,
}: {
  id: string;
  data: Analysis & { aiEnabled?: boolean; total: number; limited: boolean };
}) {
  const [more, expand] = useState(false);
  const [query, edit] = useState(""),
    [question, ask] = useState("");
  const { masked } = useLayoutPrefs();
  const intent = classify(question);
  const list = matchingTips(data.tips, question);
  if (masked) return null;
  return (
    <section className="surface-card space-y-3 p-5 text-sm">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Sparkles size={18} className="text-primary" />
        Zapytaj o firmę
      </h2>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask(query.trim());
        }}
      >
        <input
          aria-label="Pytanie o firmę"
          autoComplete="off"
          maxLength={200}
          value={query}
          onChange={(e) => edit(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-lg border bg-background px-3"
          placeholder="Co podrożało?"
        />
        <Button type="submit" disabled={!query.trim()}>
          Zapytaj
        </Button>
      </form>
      <div className="flex flex-wrap gap-2">
        {[
          "Kto nie zapłacił?",
          "Jakich dokumentów brakuje?",
          "Co podrożało?",
          "Możliwe duplikaty",
          "Porównaj miesiące",
          "Najwięksi klienci",
          "Przygotuj fakturę",
          "Co jeśli wydam 500 zł?",
        ]
          .slice(0, more ? 8 : 3)
          .map((q) => (
            <button
              key={q}
              className="rounded-full border px-3 py-2 text-xs hover:bg-muted"
              onClick={() => {
                edit(q);
                ask(q);
              }}
            >
              {q}
            </button>
          ))}
        <button
          className="px-2 py-2 text-xs font-medium text-primary"
          aria-expanded={more}
          onClick={() => expand(!more)}
        >
          {more ? "Mniej pytań" : "Więcej pytań"}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Lokalne rozpoznawanie tematu. Pokazuję pasujące sprawy z analizy firmy. Przycisk „Zapytaj” analizuje
        pytanie lokalnie.
      </p>
      {question && (
        <div className="space-y-3 border-t pt-3" role="status">
          {requestTopic(question) ? (
            <Answer key={question} data={data} question={question} />
          ) : !intent ? (
            "Nie rozpoznaję tematu. Wybierz przykład powyżej."
          ) : intent === "prognoza" ? (
            <a className="text-primary underline" href="#srodki">
              Wpisz saldo i rezerwy w prognozie na 90 dni →
            </a>
          ) : (
            <>
              <b>
                {intent} · {list.length} w bieżącym zestawieniu
              </b>
              {list.slice(0, 5).map((t, i) => (
                <div className="break-words" key={i}>
                  <p className="font-medium">
                    {t.party && t.party + " · "}
                    {t.title}
                  </p>
                  <p>
                    {t.amount !== undefined &&
                      t.currency &&
                      t.amount.toLocaleString("pl-PL", { style: "currency", currency: t.currency }) + " · "}
                    {t.reason}{" "}
                    <Link href={t.href} className="text-primary underline">
                      {t.action}
                    </Link>
                  </p>
                </div>
              ))}
              {list.length > 5 && <p>Pokazano 5 spraw. Reszta w przeglądzie poniżej.</p>}
              {(data.limited || data.total > data.tips.length) && <p>Analiza obejmuje tylko część danych.</p>}
            </>
          )}
        </div>
      )}
      {data.aiEnabled && <Explain id={id} query={query} />}
    </section>
  );
}
export function Stress({ data, starting }: { data: Analysis & { today: string }; starting: number }) {
  const [delay, set] = useState(0);
  const history = delay === -1;
  const r = risk(history ? { ...data, calendar: data.outlook.calendar } : data, starting, history ? 0 : delay);
  return (
    <div className="space-y-3 border-t pt-4">
      <label className="flex flex-wrap items-center justify-between gap-2 font-medium">
        Opóźnienie wpływów{" "}
        <select
          className="rounded-lg border bg-background p-2"
          value={delay}
          onChange={(e) => set(Number(e.target.value))}
        >
          <option value="-1" disabled={!data.outlook.covered}>
            Według historii klientów
          </option>
          {[0, 7, 14, 30].map((n) => (
            <option key={n} value={n}>
              {n ? n + " dni" : "Terminowo"}
            </option>
          ))}
        </select>
      </label>
      {history ? (
        <div className="space-y-2 rounded-lg border p-3 text-xs">
          <p>
            Historia płatności dla {data.outlook.covered} z {data.outlook.total} przyszłych należności w PLN.
            Stosujemy medianę opóźnień z 3–12 pełnych rozliczeń klienta z ostatniego roku. Przy braku danych
            zostaje termin faktury. Wydatki bez zmian.
          </p>
          {data.outlook.adjustments.map((a) => (
            <Link className="block border-t pt-2 hover:underline" key={a.id} href={"/invoices/" + a.id}>
              <b>
                {a.party} · {a.number}
              </b>
              <br />
              {a.due} → {a.date} · +{a.delay} dni · próba {a.count}
            </Link>
          ))}
          <p>Pokazujemy do 20 przesunięć. Saldo w tym scenariuszu jest niezależne od tabeli terminowej poniżej.</p>
        </div>
      ) : data.outlook.covered > 0 ? (
        <p className="text-xs">Możesz też wybrać prognozę według historii klientów w polu powyżej.</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Prognoza według historii wymaga dostępu do płatności i co najmniej trzech rozliczeń klienta z przyszłą
          należnością.
        </p>
      )}
      <div
        role="status"
        className={"rounded-xl p-3 " + (r.first ? "border border-amber-500/60 bg-amber-500/5" : "bg-muted")}
      >
        <b>{r.first ? "Pierwszy niedobór · " + r.first : "Bez prognozowanego niedoboru przez 90 dni"}</b>
        <p>
          Najniższe saldo na koniec dnia {r.day} ·{" "}
          {r.minimum.toLocaleString("pl-PL", { style: "currency", currency: "PLN" })}.
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        Scenariusz przesuwa tylko przyszłe i dzisiejsze wpływy. Nie zakłada spłaty zaległych należności. Nie
        przewiduje nowych kosztów.
      </p>
    </div>
  );
}
