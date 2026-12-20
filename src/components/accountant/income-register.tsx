"use client";
import { useEffect, useState } from "react";
import {register} from "@/lib/tax/cross-check";
import { BookOpen } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { Book } from "@/lib/tax/statement";
import {
  emptyAsset,
  emptyRow,
  flatRates,
  columns,
  incomeXml,
  reconcile,
  totals,
  type Kind,
  type Work,
  type RecordLine,
  type Owner,
} from "@/lib/tax/income";
import { formatMoney } from "@/lib/format";
import { warsawDate } from "@/lib/scheduling";

type Props = { companyId: string; year: string; kind: Kind };
type Sheet = { work: Work; book: Book; edit: boolean; revision: number };
async function read(props: Props, signal?: AbortSignal): Promise<Sheet> {
  const query = new URLSearchParams({
    companyId: props.companyId,
    mode: "cit",
    view: "income",
    month: props.year + "-12",
  });
  const [book, stored] = await Promise.all(
    ["/api/tax-estimate?" + query, "/api/tax-estimate/income?" + new URLSearchParams(props)].map(async (u) => {
      const r = await fetch(u, { cache: "no-store", signal });
      const x = await r.json();
      if (!r.ok) throw Error(x.error);
      return x;
    }),
  );
  return { book, work: reconcile(book, props.kind, stored.work), edit: stored.edit, revision: stored.revision };
}
export function IncomeRegister(props: Props) {
  const [open, toggle] = useState(false);
  if (!["2026", "2027"].includes(props.year)) return null;
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) toggle(true);
      }}
      className="min-w-0 space-y-3 rounded-xl border bg-card p-4"
    >
      <summary className="cursor-pointer font-semibold">
        <BookOpen className="mr-2 inline size-4 text-primary" />
        {props.kind === "EWP" ? "Ewidencja przychodów" : "Księga przychodów i rozchodów"} · {props.year} · JPK i
        środki trwałe
      </summary>
      {open && <Editor key={[props.companyId, props.year, props.kind].join(":")} {...props} />}
    </details>
  );
}
const grid = "grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3";
function Editor(props: Props) {
  const flat = props.kind === "EWP";
  const { companyId, kind, year } = props;
  const [sheet, set] = useState<Sheet>(),
    [message, say] = useState(""),
    [page, move] = useState(0),
    [busy, wait] = useState(false),
    [confirmed, confirm] = useState(false),
    [dirty, mark] = useState(false),
    [refresh, reload] = useState(0);
  const [owner, identify] = useState<Owner>({ first: "", last: "", birth: "", office: "" });
  useEffect(() => {
    const ac = new AbortController();
    set(undefined);
    say("Pobieram dokumenty za cały rok…");
    read({ companyId, kind, year }, ac.signal)
      .then((result) => {
        if (!ac.signal.aborted) {
          set(result);
          mark(false);
          confirm(false);
          move(0);
          say("");
        }
      })
      .catch((e) => {
        if (!ac.signal.aborted) say(e.message);
      });
    return () => ac.abort();
  }, [companyId, kind, year, refresh]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  if (!sheet) return <div role="status">{message}</div>;
  const { book, work, revision, edit } = sheet;
  const pending = work.rows.filter((r) => !r.accepted).length;
  const count = book.entries.filter((d) => ["pending", "conflict"].includes(d.status)).length;
  const verified=register(work,kind,book.period,revision);
  const active = sheet;
  function update(patch: Partial<Work>) {
    confirm(false);
    mark(true);
    say("");
    set({ ...active, work: { ...work, ...patch } });
  }
  function change(i: number, patch: Partial<RecordLine>) {
    update({ rows: work.rows.map((r, j) => (i === j ? { ...r, accepted: false, ...patch } : r)) });
  }
  async function save() {
    wait(true);
    confirm(false);
    try {
      const r = await fetch("/api/tax-estimate/income?" + new URLSearchParams(props), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ work, revision }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      set({ ...active, revision: d.revision });
      mark(false);
      say("Zapisano arkusz firmy. Odśwież prognozę przed pobraniem deklaracji.");
    } catch (e) {
      say(e instanceof Error ? e.message : "Błąd zapisu.");
    } finally {
      wait(false);
    }
  }
  async function exportFile(assets: boolean) {
    if (!confirmed || busy) return;
    wait(true);
    confirm(false);
    try {
      const fresh = await read(props);
      if (fresh.revision !== revision || JSON.stringify(fresh.book) !== JSON.stringify(book))
        throw Error("Dane zmieniły się. Odśwież arkusz i sprawdź pozycje.");
      const xml = incomeXml(fresh.book, props.kind, work, owner, assets, confirmed);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
      a.download = "SZKIC-JPK_" + (assets ? "ST" : props.kind) + "-" + props.year + ".xml";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      say("Pobrano plik do weryfikacji. Nie został podpisany ani wysłany.");
    } catch (e) {
      say(e instanceof Error ? e.message : "Nie udało się przygotować XML.");
    } finally {
      wait(false);
    }
  }
  let summary = "Uzupełnij kwoty w wierszach.";
  try {
    const t = totals(work);
    summary =
      "Przychody " +
      formatMoney(t.sales / 100, "PLN") +
      (flat ? "" : " · Koszty przed remanentem " + formatMoney(t.costs / 100, "PLN"));
  } catch {}
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <p>
        Roczny arkusz roboczy JDG · {book.company} · {book.nip}. Propozycje bazują na dokumentach, bez ręcznych
        kwot z prognozy. Sprawdź każdy wpis. Zapis arkusza nie zmienia faktur ani zamkniętych okresów.
      </p>
      <div className="space-y-1 rounded-lg bg-muted/50 p-3">
        <strong>Cały arkusz · {summary}</strong>
        <p>Zaakceptowane · przychód {formatMoney(verified.sales/100,"PLN")} {flat?"":" · koszty "+formatMoney(verified.costs/100,"PLN")}</p>
        {flat&&Object.entries(verified.rates).map(([rate,value])=><p key={rate}>Stawka {rate}% · {formatMoney(value/100,"PLN")} · przed odliczeniami i zaokrągleniem podatku {formatMoney(Math.round(value*Number(rate)/100)/100,"PLN")}</p>)}
        {(verified.invalid>0||verified.manual>0)&&<p role="status">Ręczne wpisy · {verified.manual}. Niepoprawne dane · {verified.invalid}. Prognoza pomija ręczne wpisy.</p>}
        <p>
          Do sprawdzenia w arkuszu · {pending} z {work.rows.length}. Konflikty i oczekujące koszty · {count}.
          Skany OCR · {book.scans}.
        </p>
      </div>
      {!flat && (
        <div className={grid}>
          {(["start", "end"] as const).map((k) => (
            <label key={k}>
              Spis na {k === "start" ? "początek" : "koniec"} roku (zł)
              <Input inputMode="decimal" value={work[k]} onChange={(e) => update({ [k]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      {work.rows.slice(page * 15, page * 15 + 15).map((r, index) => {
        const i = page * 15 + index;
        const field = (k: keyof RecordLine, label: string, type = "text") => (
          <label>
            {label}
            <Input
              type={type}
              maxLength={256}
              disabled={!!r.id && (k === "number" || k === "ref")}
              value={String(r[k])}
              onChange={(e) => change(i, { [k]: e.target.value })}
            />
          </label>
        );
        const original = book.entries.find((e) => e.id === r.id);
        return (
          <details key={page + "-" + i} className="space-y-3 border-t pt-3">
            <summary className="cursor-pointer break-words">
              {r.accepted ? "✓" : "○"} {r.date} · {r.number || "Nowy wpis"} ·{" "}
              {r.column === "omit" ? "Pominięto" : r.value + " zł"} · {flat ? r.rate + "%" : columns[r.column]}
            </summary>
            {original && (
              <p>
                {original.source} · {original.supplier} · {original.amount} {original.currency} {original.fx}{" "}
                {original.review} {original.note}
              </p>
            )}
            {r.stamp === "missing" && (
              <p role="alert">Brak dokumentu w aktualnym zestawieniu. Usuń ten wiersz roboczy po sprawdzeniu.</p>
            )}
            <div className={grid}>
              {field("number", "Numer dowodu")}
              {field("date", flat ? "Data przychodu" : "Data zdarzenia", "date")}
              {field("value", "Kwota podatkowa (zł)")}
              <label>
                Klasyfikacja
                <Select value={r.column} onChange={(e) => change(i, { column: e.target.value })}>
                  {Object.entries(columns)
                    .filter(([k]) => !flat || k === "7" || k === "omit")
                    .map(([v, n]) => (
                      <option key={v} value={v}>
                        {n}
                      </option>
                    ))}
                </Select>
              </label>
              {flat && (
                <>
                  {field("posted", "Data wpisu", "date")}
                  <label>
                    Stawka
                    <Select value={r.rate} onChange={(e) => change(i, { rate: e.target.value })}>
                      <option value="">Wybierz</option>
                      {flatRates.map((v) => (
                        <option key={v} value={v}>
                          {v}%
                        </option>
                      ))}
                    </Select>
                  </label>
                </>
              )}
              {field("nip", "Polski NIP, jeśli nadany")}
              {field("ref", "Numer KSeF, jeśli nadany")}
              {!flat && (
                <>
                  {field("name", "Kontrahent")}
                  {field("address", "Adres kontrahenta")}
                </>
              )}
              {field("note", r.column === "omit" ? "Powód pominięcia" : "Opis zdarzenia")}
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={r.accepted}
                onChange={(e) => change(i, { accepted: e.target.checked })}
              />
              Sprawdziłem wpis
            </label>
            {(!r.id || r.stamp === "missing") && (
              <Button
                variant="outline"
                onClick={() => {
                  update({ rows: work.rows.filter((_, j) => j !== i) });
                  move(0);
                }}
              >
                Usuń wiersz roboczy
              </Button>
            )}
          </details>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={!page} onClick={() => move(page - 1)}>
          Wstecz
        </Button>
        <Button variant="outline" disabled={(page + 1) * 15 >= work.rows.length} onClick={() => move(page + 1)}>
          Dalej
        </Button>
        <Button
          variant="subtle"
          onClick={() => {
            update({ rows: [...work.rows, emptyRow()] });
            move(Math.floor(work.rows.length / 15));
          }}
        >
          Dodaj wpis
        </Button>
      </div>
      <details className="space-y-3 border-t pt-3">
        <summary className="cursor-pointer font-medium">Środki trwałe ({work.assets.length})</summary>
        <p>
          Tylko czynne środki rzeczowe z faktur VAT, bez zmian wartości, zbycia i reklasyfikacji. Zapis środka nie
          dodaje odpisu do kosztów.
        </p>
        {work.assets.map((a, i) => (
          <div key={i} className={grid}>
            {Object.entries({
              name: "Nazwa",
              number: "Numer faktury",
              code: "KŚT",
              buy: "Data zakupu",
              use: "Przyjęcie do używania",
              cost: "Wartość początkowa (zł)",
              rate: "Stawka (%)",
              ...(!flat ? { yearly: "Odpisy w roku (zł)", overall: "Odpisy narastająco (zł)" } : {}),
            }).map(([k, label]) => (
              <label key={k}>
                {label}
                <Input
                  type={["buy", "use"].includes(k) ? "date" : "text"}
                  value={a[k as keyof typeof a]}
                  onChange={(e) =>
                    update({ assets: work.assets.map((b, j) => (j === i ? { ...b, [k]: e.target.value } : b)) })
                  }
                />
              </label>
            ))}
            {!flat && (
              <label>
                Metoda
                <Select
                  value={a.method}
                  onChange={(e) =>
                    update({
                      assets: work.assets.map((b, j) => (j === i ? { ...b, method: e.target.value } : b)),
                    })
                  }
                >
                  {Object.entries({
                    L: "Liniowa",
                    D: "Degresywna",
                    J: "Jednorazowa",
                    I: "Inna",
                    X: "Bez amortyzacji",
                  }).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <Button variant="outline" onClick={() => update({ assets: work.assets.filter((_, j) => i !== j) })}>
              Usuń z arkusza
            </Button>
          </div>
        ))}
        <Button variant="outline" onClick={() => update({ assets: [...work.assets, emptyAsset] })}>
          Dodaj środek trwały
        </Button>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        {edit ? (
          <Button onClick={save}>Zapisz arkusz firmy</Button>
        ) : (
          <span>Zapis dostępny dla właściciela i księgowego.</span>
        )}
        <Button
          variant="outline"
          onClick={() => {
            if (!dirty || window.confirm("Odrzucić niezapisane zmiany?")) reload(refresh + 1);
          }}
        >
          Odśwież arkusz
        </Button>
        {dirty ? "Niezapisane zmiany" : "Wersja " + revision}
      </div>
      <details className="space-y-3 border-t pt-3">
        <summary className="cursor-pointer font-medium">Przygotuj XML do sprawdzenia</summary>
        <p>
          Pierwsze roczne rozliczenie jednej JDG. Standardowe wpisy krajowe, bez metody kasowej, B+R i
          działalności rolniczej. Jedna stawka na wpis ryczałtu. Dane osobowe do XML zostają w tej karcie.
        </p>
        {warsawDate().slice(0, 4) <= props.year && (
          <p className="text-finance-warning">
            Rok jeszcze trwa. Plik roboczy nie obejmuje przyszłych dokumentów.
          </p>
        )}
        <div className={grid}>
          {Object.entries({ office: "Kod urzędu", first: "Imię", last: "Nazwisko", birth: "Data urodzenia" }).map(
            ([k, t]) => (
              <label key={k}>
                {t}
                <Input
                  autoComplete="off"
                  type={k === "birth" ? "date" : "text"}
                  value={owner[k as keyof Owner]}
                  onChange={(e) => {
                    identify({ ...owner, [k]: e.target.value });
                    confirm(false);
                  }}
                />
              </label>
            ),
          )}
        </div>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
          Sprawdziłem zakres, kwoty i kompletność ewidencji. Pobieram szkic bez wysyłki.
        </label>
        <div className="flex flex-wrap gap-2">
          {[false, true].map((st) => (
            <Button key={String(st)} disabled={!confirmed || busy} onClick={() => exportFile(st)}>
              Pobierz JPK_{st ? "ST" : props.kind}
            </Button>
          ))}
        </div>
      </details>
      <p role="status" className="font-medium">
        {message}
      </p>
    </fieldset>
  );
}
