"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Download, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import { warsawDate } from "@/lib/scheduling";
import { declarationFields, type Cycle } from "@/lib/tax/vat-period";
import type { VatPreview } from "@/lib/tax/vat-settlement";

const pln = (n: number) => formatMoney(n, "PLN");
class ConfirmationRequired extends Error {}

function ConfirmIdentity({ onSuccess }: { onSuccess: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/step-up", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form)))
      });
      if (!response.ok) throw new Error((await response.json()).error || "Sprawdź dane logowania.");
      form.reset();
      onSuccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Błąd potwierdzenia tożsamości.");
    } finally { setBusy(false); }
  }
  return <Card className="p-5">
    <form className="max-w-lg space-y-3" onSubmit={confirm}>
      <h2 className="font-semibold">Potwierdź dostęp do rejestru VAT</h2>
      <p>Potwierdzenie jest ważne przez 10 minut. Po potwierdzeniu możesz pobrać plik.</p>
      <label className="block">Hasło konta<Input type="password" autoComplete="current-password" name="password" maxLength={128} required/></label>
      <label className="block">Kod 2FA lub odzyskiwania, jeśli używasz 2FA<Input name="code" autoComplete="one-time-code" maxLength={128}/></label>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button type="submit" loading={busy}>Potwierdź tożsamość</Button>
    </form>
  </Card>;
}
async function request(data: object, signal: AbortSignal) {
  const response = await fetch("/api/jpk/vat", {
    method: "POST", cache: "no-store", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
  });
  if (response.status === 428) throw new ConfirmationRequired();
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || "Nie udało się odczytać rejestru VAT.");
  return response;
}
export function VatWorkspace({ companyId, initialMonth }: { companyId: string; initialMonth: string }) {
  const [month, setMonth] = useState(initialMonth);
  const [cycle, setCycle] = useState<Cycle>("M");
  const [refresh, setRefresh] = useState(0);
  const [preview, setPreview] = useState<VatPreview | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error,setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError(""); setPreview(null); setConfirm(false);
    const timer = setTimeout(async () => {
      try {
        const response = await request({ action: "preview", companyId, month, cycle }, controller.signal);
        const data = await response.json();
        if (!controller.signal.aborted) setPreview(data);
      } catch (e) {
        if (controller.signal.aborted) return;
        if (e instanceof ConfirmationRequired) setConfirm(true);
        else setError(e instanceof Error ? e.message : "Błąd odczytu.");
      }
    }, 180);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [companyId, month, cycle, refresh]);
  return <section className="space-y-4 text-sm">
    <Card className="grid items-end gap-4 p-5 sm:grid-cols-[1fr_1.5fr_auto]">
      <label className="space-y-1"><span>Miesiąc ewidencji</span>
        <Input type="month" min="2026-02" max={warsawDate().slice(0,7)} value={month} onChange={e => setMonth(e.target.value)}/>
      </label>
      <label className="space-y-1"><span>Tryb VAT</span>
        <Select aria-label="Tryb VAT" value={cycle} onChange={e => setCycle(e.target.value as Cycle)}>
          <option value="M">Miesięczny · JPK_V7M</option><option value="K">Kwartalny · JPK_V7K</option>
        </Select>
      </label>
      <Button variant="outline" onClick={() => setRefresh(x => x + 1)}><RefreshCw size={15}/>Odśwież</Button>
    </Card>
    {confirm ? <ConfirmIdentity onSuccess={() => setRefresh(x => x + 1)} /> :
      error ? <Card className="space-y-3 p-5" role="alert"><p>{error}</p></Card>
      : preview && preview.period.month === month && preview.period.cycle === cycle
        ? <Review key={preview.revision} data={preview}/> : <p role="status">Sprawdzam faktury i wydatki…</p>}
  </section>;
}

type Choices = Record<string,string>;
function Review({ data }: { data: VatPreview }) {
  const { company, rows, period, totals, monthly, problems, notes } = data;
  const [carry, setCarry] = useState("0");
  const [entity,setEntity] = useState("");
  const [markers,setMarkers] = useState<Choices>({});
  const [receipts,setReceipts] = useState<Choices>({});
  const [query,setQuery] = useState("");
  const [limit,setLimit] = useState(20);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [done,setDone] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const current = rows.filter(r => r.period === period.month);
  const missing = current.filter(r => (!r.ksef && !markers[r.key]) || (!r.sale && !r.date && !receipts[r.key]));
  const validCarry = /^\d{1,13}$/.test(carry) && Number(carry) <= 1e12;
  const p = declarationFields(totals, validCarry ? Number(carry) : 0);
  const openMonth = period.end >= warsawDate();
  const filtered = rows.filter(r => [r.number,r.name,r.nip,r.period].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const metrics: ReadonlyArray<readonly [string,number]> = period.declaration ? [
    ["VAT należny · P_38",p[38]],["Do odliczenia · P_48",p[48] || 0],
    p[62] ? ["Do przeniesienia · P_62",p[62]] : ["Do zapłaty · P_51",p[51]]
  ] as const : [
    ["VAT sprzedaży",((monthly[16] || 0)+(monthly[18] || 0)+(monthly[20] || 0))/100],
    ["VAT zakupów",((monthly[41] || 0)+(monthly[43] || 0))/100]
  ] as const;

  async function download(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || confirm) return;
    const form = new FormData(event.currentTarget);
    const control = new AbortController();
    pending.current = control;
    setError(""); setDone(false); setBusy(true);
    try {
      const response = await request({ ...Object.fromEntries(form), action: "export", month: period.month, cycle: period.cycle,
        companyId: company.id, revision: data.revision, carry: Number(carry), entity, markers, receipts,
        reviewed: form.has("reviewed"), domestic: form.has("domestic"), acknowledged: form.has("acknowledged")
      }, control.signal);
      const blob = await response.blob();
      if (control.signal.aborted) return;
      if (!blob.type.startsWith("application/xml")) throw new Error("Nie otrzymano pliku XML.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "JPK_V7" + period.cycle + "3-" + period.month + ".xml";
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      setDone(true);
    } catch (e) {
      if (control.signal.aborted) return;
      if (e instanceof ConfirmationRequired) setConfirm(true);
      else setError(e instanceof Error ? e.message : "Błąd eksportu.");
    } finally { setBusy(false); }
  }
  return <div className="space-y-4">
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 break-words"><h2 className="text-base font-semibold">{company.companyName}</h2>
          <p className="text-muted-foreground">NIP {company.nip} · JPK_V7{period.cycle}(3) · {current.length} dok. w ewidencji za {period.month}</p></div>
        <span className="rounded-md bg-muted px-3 py-1.5 text-xs font-medium">Termin JPK {period.deadline.split("-").reverse().join(".")}</span>
      </div>
      {period.cycle === "K" && <p>{period.declaration
        ? "Deklaracja VAT-7K za cały kwartał od " + period.from + ". Ewidencja obejmuje tylko ostatni miesiąc. Porównaj poprzednie miesiące z wysłanymi plikami."
        : "Za ten miesiąc pobierzesz samą ewidencję. Deklaracja obejmie cały kwartał w trzecim miesiącu."}</p>}
      {problems.length ? <div role="alert" className="space-y-2 rounded-lg border border-destructive/40 p-4">
        <h3 className="flex items-center gap-2 font-semibold text-destructive"><AlertTriangle size={17}/>Do wyjaśnienia ({problems.length})</h3>
        <ul className="max-h-60 list-disc space-y-1 overflow-y-auto break-words pl-5">{problems.map((e,i)=><li key={i}>{e}</li>)}</ul>
        <p>Po poprawieniu danych odśwież rejestr. Do tego czasu kwoty i eksport są zablokowane.</p>
        <div className="flex gap-4 font-medium text-primary"><Link href="/invoices">Faktury</Link><Link href="/expenses">Wydatki</Link></div>
      </div> : <>
        <div className="grid gap-3 sm:grid-cols-3">{metrics.map(([label, amount],i) =>
          <div className={i === 2 ? "rounded-lg bg-primary/10 p-4" : "rounded-lg bg-muted/50 p-4"} key={label}>
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className="mt-1 break-words text-xl font-semibold tabular-nums">{pln(amount)}</p>
          </div>)}</div>
        {period.declaration && <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="space-y-1"><span>Nadwyżka z poprzedniej deklaracji · P_39 (zł)</span>
            <Input type="number" step={1} min={0} max={1e12} value={carry} onChange={e => setCarry(e.target.value)} />
          </label>
          <details className="min-w-0 flex-1 rounded-md border p-3 sm:min-w-64">
            <summary className="cursor-pointer font-medium">Pola deklaracji w pełnych złotych</summary>
            {Object.entries(p).map(([field,value]) => <div key={field} className="mt-2 flex justify-between gap-3 tabular-nums"><span>P_{field}</span><span>{value} zł</span></div>)}
          </details>
        </div>}
        {period.declaration && !validCarry && <p role="alert">Podaj P_39 w pełnych złotych.</p>}
        {openMonth && <p>To wstępne kwoty. Eksport będzie dostępny po zakończeniu miesiąca.</p>}
      </>}
      <Link className="inline-flex items-center gap-1 font-medium text-primary" href={"/tax-estimate?month=" + period.month + (entity === "company" ? "&mode=cit" : "")}>Sprawdź też prognozę PIT, ZUS lub CIT <ArrowRight size={14}/></Link>
    </Card>

    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Dokumenty w obliczeniach ({rows.length})</h2>
        {rows.length > 0 && <Input className="sm:max-w-64" aria-label="Szukaj w rejestrze" placeholder="Numer, kontrahent lub NIP" value={query} onChange={e=>{setQuery(e.target.value); setLimit(20);}}/>}
      </div>
      {!rows.length && !problems.length && <p>Brak dokumentów do wykazania. Upewnij się, że okres jest kompletny przed pobraniem zerowej ewidencji.</p>}
      {notes.length > 0 && <details className="rounded-md bg-muted/60 p-3"><summary className="cursor-pointer">Uzgodnienia i pominięcia ({notes.length})</summary>
        {notes.map((n,i) => <p key={i} className="mt-2 break-words">{n}</p>)}</details>}
      {missing.length > 0 && <p className="break-words rounded-md bg-muted p-3">Uzupełnij oznaczenia bez KSeF lub daty wpływu. Pozostało {missing.length} dok. <button className="underline" type="button" onClick={()=>{setQuery(missing[0].number);setLimit(20);}}>Pokaż {missing[0].number}</button></p>}
      <div className="divide-y">{filtered.slice(0,limit).map(r =>
        <div key={r.key} className="grid min-w-0 gap-3 py-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] md:items-center">
          <div className="min-w-0 break-words">
            <p className="font-medium">{r.number} · {r.sale ? "Sprzedaż" : "Zakup"}</p>
            <p className="text-xs text-muted-foreground">{r.name} · {r.nip}</p>
            <p className="text-xs text-muted-foreground">Wyst. {r.issue} · VAT {r.period}{r.tags.length ? " · " + r.tags.join(", ") : ""}</p>
          </div>
          <div className="min-w-0 space-y-2 text-xs">
            {r.period !== period.month ? <span>Wcześniejsza ewidencja kwartału</span> : <>
              {r.ksef ? <span className="break-all">KSeF {r.ksef}</span> :
                <Select aria-label={"Oznaczenie " + r.number} display="dropdown" value={markers[r.key] || ""} onChange={e=>setMarkers({...markers,[r.key]:e.target.value})}>
                  <option value="">Brak numeru KSeF · wybierz</option><option value="BFK">BFK · faktura poza KSeF</option>
                  <option value="OFF">OFF · awaria, art. 106nf ust. 1</option>
                </Select>}
              {!r.sale && (r.date ? <p>Wpływ {r.date}</p> : <label className="block">Data wpływu
                <Input type="date" min={r.issue} max={period.end} value={receipts[r.key] || ""} onChange={e=>setReceipts({...receipts,[r.key]:e.target.value})}/></label>)}
            </>}
          </div>
          <details className="min-w-0 break-words tabular-nums md:text-right"><summary className="cursor-pointer font-medium">VAT {pln(r.vat/100)}</summary>
            {Object.entries(r.k).map(([k,v]) => <p className="mt-1 text-xs" key={k}>K_{k} · {pln(v / 100)}</p>)}</details>
        </div>)}</div>
      {filtered.length > limit && <Button variant="outline" onClick={()=>setLimit(l=>l+30)}>Pokaż więcej</Button>}
    </Card>

    {!problems.length && !openMonth && <Card className="p-5">
      <form className="space-y-4" onSubmit={download}>
        <h2 className="text-base font-semibold">Dane podatnika i eksport</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>Podatnik<Select aria-label="Podatnik" display="dropdown" value={entity} onChange={e=>setEntity(e.target.value)}>
            <option value="">Wybierz rodzaj</option><option value="jdg">JDG</option><option value="company">Spółka z o.o.</option></Select></label>
          <label>Kod urzędu skarbowego<Input name="office" required maxLength={4} pattern="[0-9]{4}" inputMode="numeric" placeholder="4 cyfry"/></label>
          <label>E-mail podatnika<Input name="email" type="email" maxLength={255} required/></label>
          {entity === "jdg" && <><label>Pierwsze imię<Input name="firstName" required maxLength={30}/></label>
            <label>Nazwisko<Input name="lastName" required maxLength={81}/></label>
            <label>Data urodzenia<Input name="birthDate" type="date" required max={period.end}/></label></>}
        </div>
        <fieldset key={JSON.stringify([carry,entity,markers,receipts])} className="space-y-3 leading-relaxed">
          <label className="block"><input type="checkbox" name="domestic" required/> Rozliczam zwykłe faktury krajowe w PLN, bez metody kasowej, marży, importu, szczególnych procedur i ulg. Potwierdzam pełne odliczenie wykazanego VAT zakupów oraz oznaczenia GTU i TP.</label>
          <label className="block"><input type="checkbox" name="reviewed" required/> To pierwsze złożenie za ten okres. Sprawdziłem kompletność rejestrów, okresy VAT, kwoty i daty wpływu.{period.declaration && " Potwierdzam P_39 i przeniesienie całej ewentualnej nadwyżki na następny okres bez wniosku o zwrot."}</label>
          {period.declaration && <div className="space-y-2 rounded-md bg-muted/60 p-3">
            <p className="text-xs leading-relaxed">Jeśli podatek nie zostanie zapłacony w całości w terminie, deklaracja może być podstawą wystawienia tytułu wykonawczego, również wobec członka grupy VAT. Nieprawdziwe lub pominięte dane narażające podatek na uszczuplenie grożą odpowiedzialnością karną skarbową.</p>
            <label className="block"><input type="checkbox" required name="acknowledged"/> Zapoznałem się z <a className="underline" target="_blank" rel="noreferrer" href="https://www.podatki.gov.pl/media/wgbkrejs/broszura-jpk_vat-z-deklaracj%C4%85-od-1-lutego-2026-r.pdf#page=68">pouczeniami MF</a> i akceptuję je.</label>
          </div>}
        </fieldset>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {done && <p role="status">Pobrano plik do sprawdzenia. Wysyłka i odbiór UPO odbywają się osobno.</p>}
        <Button type="submit" loading={busy} disabled={confirm || !entity || missing.length > 0 || !validCarry}><Download size={16}/>Pobierz JPK_V7{period.cycle}(3) w XML</Button>
      </form>
    </Card>}
    {confirm && <ConfirmIdentity onSuccess={() => setConfirm(false)}/>}
  </div>;
}
