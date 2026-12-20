"use client";
import { useState } from "react";
import Link from "next/link";
import { Input, Select } from "@/components/ui/input";
import { differences, spread } from "@/lib/tax/cross-check";
import type { Book, Scenario, statement } from "@/lib/tax/statement";
import { formatMoney } from "@/lib/format";
import { parseBankAmount } from "@/lib/banking/allocation";
const money = (n: number) => formatMoney(n, "PLN");
export function CheckPanel({
  book,
  view,
  scenario,
}: {
  book: Book;
  view: ReturnType<typeof statement>;
  scenario: Scenario;
}) {
  const flat = scenario.mode === "ryczalt",
    saved = book.registers?.[flat ? "EWP" : "PKPIR"];
  const diff = saved && differences(saved, view, scenario);
  const risks = view.documents.filter(
    (x) =>
      x.status === "pending" ||
      x.status === "conflict" ||
      x.status === "duplicate" ||
      x.review ||
      x.currency !== "PLN" ||
      (x.used === null && x.status === "accepted"),
  );
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <h2 className="font-semibold">Kontrola przed zamknięciem · {book.period}</h2>
      {diff ? (
        <div
          className={diff.issues.length ? "rounded-lg border border-amber-500/60 p-3" : "text-muted-foreground"}
        >
          <p>
            Zapisana ewidencja minus prognoza od stycznia · przychody {money(diff.sales / 100)}
            {!flat && " · koszty bez FP i FS " + money(diff.costs / 100)}
          </p>
          {diff.issues.map((x) => (
            <p key={x}>{x}</p>
          ))}
          {!diff.issues.length && "Kwoty i źródła porównanych wpisów są zgodne."}
        </div>
      ) : (
        scenario.mode !== "cit" && (
          <p>Brak zapisanego arkusza do porównania. Ręczne wpisy roczne nie zmieniają prognozy.</p>
        )
      )}
      <details>
        <summary className="cursor-pointer">
          Dokumenty do sprawdzenia od stycznia · {risks.length} · skany w skrzynce · {book.scans}
        </summary>
        <div className="max-h-64 divide-y overflow-auto">
          {risks.map((d) => (
            <Link prefetch={false} className="block break-words py-2 text-primary" key={d.id} href={d.href}>
              {d.number} · {d.supplier} · {formatMoney(d.amount, d.currency)} ·{" "}
              {d.note || d.review || d.fx || "Sprawdź status"}
            </Link>
          ))}
        </div>
      </details>
      <div className="flex flex-wrap gap-4 text-primary">
        <Link prefetch={false} href="/cost-reviews">Akceptacje</Link>
        <Link prefetch={false} href="/documents">Skrzynka OCR</Link>
        <Link prefetch={false} href={"/jpk?month=" + book.period}>VAT i JPK</Link>
        <Link prefetch={false} href={"/accountant?month=" + book.period}>Zamknięcie i korekty</Link>
      </div>
      <Planner book={book} />
    </section>
  );
}
function Planner({ book }: { book: Book }) {
  const [kind, pick] = useState("Rozliczenie w czasie"),
    [source, choose] = useState(""),
    [amount, enter] = useState(""),
    [length, months] = useState("12"),
    [first, start] = useState(book.period),
    [share, percent] = useState("100"),
    [quote, exchange] = useState(""),
    [paid, payment] = useState("");
  const doc = book.entries.find((x) => x.id === source),
    value = parseBankAmount(amount),
    portion = parseBankAmount(share);
  const foreign = ["WNT", "WDT", "Import usług"].includes(kind);
  const valid = value !== null && portion !== null && portion <= 100;
  const plan = valid ? spread(Math.round(value * portion), first, Number(length)) : [];
  const rate = (s: string) => (/^\d{1,5}([.,]\d{1,6})?$/.test(s) ? Number(s.replace(",", ".")) : 0);
  const a = rate(quote),
    b = rate(paid);
  return (
    <details className="space-y-3 border-t pt-3">
      <summary className="cursor-pointer font-medium">Plan kosztów, auto i waluty</summary>
      <p className="text-muted-foreground">
        Symulacja robocza bez zapisu do ksiąg. Ustal z księgowością limity, podstawę i okres. Deklaracje pozostaną
        bez zmian.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Operacja
          <Select
            value={kind}
            onChange={(e) => {
              pick(e.target.value);
              choose("");
              enter("");
              percent("100");
              exchange("");
              payment("");
            }}
          >
            {["Rozliczenie w czasie", "Samochód", "Amortyzacja liniowa", "WNT", "WDT", "Import usług"].map(
              (k) => (
                <option key={k}>{k}</option>
              ),
            )}
          </Select>
        </label>
        <label>
          Źródło kwoty
          <Select
            value={source}
            onChange={(e) => {
              const d = book.entries.find((x) => x.id === e.target.value);
              choose(d?.id || "");
              enter(String((foreign ? d?.amount : d?.pln) ?? ""));
              start(d?.date.slice(0, 7) || book.period);
              exchange("");
              payment("");
            }}
          >
            <option value="">Wpis ręczny</option>
            {book.entries
              .filter(
                (d) =>
                  d.status === "accepted" &&
                  (foreign ? d.currency !== "PLN" && d.sale === (kind === "WDT") : !d.sale && d.pln !== null),
              )
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.number} · {d.supplier}
                </option>
              ))}
          </Select>
        </label>
        <label>
          {foreign ? "Kwota w walucie " + (doc?.currency || "dokumentu") : "Podstawa do podziału w PLN"}
          <Input inputMode="decimal" value={amount} onChange={(e) => enter(e.target.value)} />
        </label>
        {foreign ? (
          <>
            <label>
              Kurs dokumentu w PLN
              <Input inputMode="decimal" value={quote} onChange={(e) => exchange(e.target.value)} />
            </label>
            <label>
              Kurs zapłaty w PLN
              <Input inputMode="decimal" value={paid} onChange={(e) => payment(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <label>
              Udział w kosztach (%)
              <Input inputMode="decimal" value={share} onChange={(e) => percent(e.target.value)} />
            </label>
            <label>
              Pierwszy miesiąc
              <Input type="month" value={first} onChange={(e) => start(e.target.value)} />
            </label>
            <label>
              Liczba miesięcy
              <Input type="number" min={1} max={600} value={length} onChange={(e) => months(e.target.value)} />
            </label>
          </>
        )}
      </div>
      {foreign ? (
        <>
          <p>
            {doc?.fx} Sprawdź datę obowiązku podatkowego, miejsce opodatkowania, dowody i obowiązek VAT-UE. Ta
            symulacja nie tworzy VAT-UE ani zapisów JPK.
          </p>
          {value !== null && a > 0 && b > 0 && Number.isSafeInteger(Math.round(value * Math.max(a, b) * 100)) ? (
            <p>
              Dokument · {money(value * a)}. Zapłata · {money(value * b)}. Zmiana wartości w PLN (zapłata minus
              dokument) · {money((Math.round(value * b * 100) - Math.round(value * a * 100)) / 100)}
            </p>
          ) : (
            <p>Wpisz kwotę i oba dodatnie kursy.</p>
          )}
        </>
      ) : plan.length ? (
        <div className="max-h-52 divide-y overflow-auto">
          {plan.map((r) => (
            <p className="flex justify-between py-1 tabular-nums" key={r.month}>
              {r.month}
              <strong>{money(r.value / 100)}</strong>
            </p>
          ))}
        </div>
      ) : (
        <p>Sprawdź podstawę, udział od 0 do 100% i liczbę miesięcy od 1 do 600.</p>
      )}
    </details>
  );
}
