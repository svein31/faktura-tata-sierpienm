"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowDown, ArrowUpRight, BriefcaseBusiness, Calculator, ChevronDown, FileCheck2, Files, ListChecks,
  ScanLine, SlidersHorizontal, Wallet, WalletCards,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import type { Book, Scenario, statement } from "@/lib/tax/statement";
import { remainingCash } from "@/lib/tax/reserve";

type Forecast = ReturnType<typeof statement>;
const money = (n: number) => formatMoney(n, "PLN");
const muted = "text-sm text-muted-foreground";
const action = "flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary";
const icon = "size-4 shrink-0 text-primary";

export function needsReview(d: Forecast["documents"][number]) {
  return d.status === "pending" || d.status === "conflict" || (d.status === "accepted" && d.used === null);
}

function Reserve({ total }: { total: number }) {
  const [balance, setBalance] = useState("");
  const [other, setOther] = useState("");
  const left = remainingCash(balance, other, total);
  return (
    <details className="group border-t">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium text-primary sm:px-5">
        <Wallet className="size-4" /> Ile zostanie na koncie?
        <ChevronDown className="ml-auto size-4 group-open:rotate-180" />
      </summary>
      <div className="space-y-3 px-4 pb-4 sm:px-5">
        <p className={muted}>
          Symulacja zakłada, że cała prognozowana kwota ({money(total)}) jest jeszcze do zapłaty.
          Pomiń ją w innych wydatkach. Wpisane salda pozostają tylko w tym widoku.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Saldo konta (zł)
            <Input autoComplete="off" inputMode="decimal" placeholder="Wpisz saldo" value={balance} onChange={e => setBalance(e.target.value)} />
          </label>
          <label>Inne wydatki do zapłaty (zł)
            <Input autoComplete="off" inputMode="decimal" placeholder="0,00" value={other} onChange={e => setOther(e.target.value)} />
          </label>
        </div>
        <p role="status" className="break-words font-semibold tabular-nums">
          {left !== null ? (left < 0 ? "Zabraknie " : "Zostanie ") + money(Math.abs(left))
            : balance || other ? "Podaj saldo i nieujemne wydatki w złotych, bez spacji, do dwóch miejsc po przecinku." : ""}
        </p>
      </div>
    </details>
  );
}

export function TaxOverview({ book, data, mode, onDocuments }: {
  book: Book;
  data: Forecast;
  mode: Scenario["mode"];
  onDocuments: (review: boolean) => void;
}) {
  const cit = mode === "cit";
  const flat = mode === "ryczalt";
  const review = data.documents.filter(needsReview).length;
  const blocked = data.issues.length > 0 || book.scans > 0;
  const parts: [string, number | null, string][] = [
    [flat ? "Ryczałt za miesiąc" : cit ? "Zaliczka CIT" : "Zaliczka PIT", data.incomeTax, "bg-blue-500"],
    ...(!cit ? [
      ["Społeczne z FP i FS", data.social, "bg-teal-500"],
      ["Zdrowotna", data.health, "bg-violet-500"],
    ] as [string, number | null, string][] : []),
    ["Saldo VAT orientacyjnie", data.vatBalance, "bg-amber-500"],
  ];
  const total = data.total;
  const tasks: [string, typeof Files, string][] = [
    ["Ustawienia prognozy", SlidersHorizontal, "tax-settings"],
    ...(!cit ? [
      ["JDG i umowa o pracę", BriefcaseBusiness, "etat"],
      ["Sprawdź wpłaty ZUS", WalletCards, "tax-paid"],
      ["Przejdź do deklaracji", FileCheck2, "tax-forms"],
    ] as [string, typeof Files, string][] : []),
    ...(data.steps.length ? [["Jak wyliczono kwoty?", Calculator, "tax-steps"] as [string, typeof Files, string]] : []),
  ];
  function jump(id: string) {
    const target = document.getElementById(id);
    if (!target) return;
    if (target instanceof HTMLDetailsElement) {
      target.open = true;
      target.querySelector("summary")?.focus({ preventScroll: true });
    } else {
      target.focus({ preventScroll: true });
    }
    target.scrollIntoView({ block: "start" });
  }
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(18rem,1fr)]">
      <Card className="overflow-hidden">
        <div className="space-y-4 bg-gradient-to-br from-primary/[0.08] to-transparent p-4 sm:p-5">
          <div className="space-y-1">
            <h2 className="font-medium text-muted-foreground">
              {total === null ? "Brak pełnej prognozy" : blocked ? "Suma częściowa" : "Prognozowana suma"} za {book.period}
            </h2>
            <p className="break-words text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
              {total === null ? (data.issues[0]?.includes("GUS")?"Brak podstawy GUS":"Uzupełnij dane") : money(total)}
            </p>
            <p className={muted}>{total === null ? "Sprawdź komunikat poniżej." : "Suma uwzględnia tylko dodatnie saldo VAT."}</p>
            {blocked && total !== null && <p className="font-medium text-finance-warning">
              {book.scans ? "Sprawdź skany w skrzynce OCR przed rozliczeniem." : "Uzupełnij dane przed rozliczeniem."}
            </p>}
          </div>
          {total !== null && total > 0 && (
            <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {parts.map(([name, value, color]) => value !== null && value > 0 &&
                <div key={name} className={color} style={{width: (value / total * 100) + "%"}} />)}
            </div>
          )}
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {parts.map(([name, value, color]) =>
              <div key={name} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
                <dt className="flex items-center gap-2"><span className={"size-2 shrink-0 rounded-full " + color} />{name}</dt>
                <dd className="break-words font-semibold tabular-nums">{value === null ? "—" : money(value)}</dd>
              </div>)}
          </dl>
          <dl className="grid grid-cols-2 gap-3 border-t pt-3">
            {([["Przychód", data.revenueNet], [flat ? "Koszty informacyjnie" : "Koszty", data.costsNet]] as const).map(([name,value]) =>
              <div key={name} className="min-w-0">
                <dt className={muted}>{name}</dt>
                <dd className="break-words text-base font-semibold tabular-nums">{money(value)}</dd>
              </div>)}
          </dl>
        </div>
        {total !== null && !blocked && <Reserve key={mode} total={total} />}
      </Card>
      <Card className="p-2 sm:p-3">
        <h2 className="flex items-center gap-2 px-2 py-2 text-base font-semibold">
          <ListChecks className="size-5 text-primary" /> Rozliczenie krok po kroku
        </h2>
        <button type="button" className={action} onClick={() => onDocuments(!!review)}>
          <Files className={icon} />
          <span className="grow">{review ? "Dokumenty do weryfikacji" : "Sprzedaż i koszty"}</span>
          <b className={review ? "text-finance-warning" : muted}>{review || data.documents.length}</b>
          <ArrowDown className="size-4 shrink-0" />
        </button>
        {book.scans > 0 && <Link className={action} href="/documents" target="_blank" rel="noopener noreferrer">
          <ScanLine className={icon} /><span className="grow">W skrzynce OCR</span>
          <b className="text-finance-warning">{book.scans}</b><ArrowUpRight className="size-4" />
        </Link>}
        {tasks.map(([label, Icon, id]) => <button key={id} type="button" className={action} onClick={() => jump(id)}>
          <Icon className={icon} /><span className="grow">{label}</span><ArrowDown className="size-4 shrink-0" />
        </button>)}
      </Card>
    </div>
  );
}
