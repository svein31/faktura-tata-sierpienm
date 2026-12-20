"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAppStore } from "@/lib/store";
import { useSessionUser } from "@/lib/session-context";
import { useLayoutPrefs } from "@/components/assistant/layout";
import { normalizePanels, widgets } from "@/lib/assistant/widgets";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
const titles = [
  "Dane firmy",
  "Rodzaj działalności",
  "Forma opodatkowania",
  "Status VAT",
  "Dokumenty",
  "Funkcje",
  "Pulpit",
  "Pierwsza faktura",
];
const modules = [
  ["/offers", "Oferty"],
  ["/projects", "Projekty"],
  ["/warehouse", "Magazyn"],
  ["/recurring", "Faktury cykliczne"],
  ["/reminders", "Przypomnienia"],
];
export function QuickSetup() {
  const company = useAppStore((s) => s.company),
    uid = useSessionUser().id;
  const { view, save } = useLayoutPrefs();
  const [open, show] = useState(false),
    [step, go] = useState(0),
    [tax, setTax] = useState(""),
    [vat, setVat] = useState(""),
    [done, finish] = useState(false),
    [volatile, warn] = useState(false);
  const key = "fp:setup:" + uid + ":" + company?.id;
  useEffect(() => {
    show(false);
    warn(false);
    try {
      const d = JSON.parse(localStorage.getItem(key) || "{}");
      go(Number.isInteger(d.step) && d.step >= 0 && d.step < 8 ? d.step : 0);
      setTax(["skala", "ryczalt", "liniowy", "cit"].includes(d.tax) ? d.tax : "");
      setVat(["czynny", "zwolniony"].includes(d.vat) ? d.vat : "");
      finish(d.done === true);
    } catch {
      go(0);
      setTax("");
      setVat("");
      finish(false);
      warn(true);
    }
  }, [key]);
  if (!company?.id) return null;
  function persist(at: number, t = tax, v = vat, end = false) {
    go(at);
    setTax(t);
    setVat(v);
    finish(end);
    try {
      localStorage.setItem(key, JSON.stringify({ step: at, tax: t, vat: v, done: end }));
    } catch {
      warn(true);
    }
  }
  const panels = normalizePanels(view.panels);
  const link = "inline-block py-2 font-semibold text-primary underline";
  const canIssue = company.currentUserRole === "owner" || company.currentUserPermissions?.canIssueInvoices;
  return (
    <>
      <button
        type="button"
        className="text-sm font-semibold text-primary underline underline-offset-4"
        onClick={() => show(true)}
      >
        {done ? "Wróć do konfiguracji" : "Konfiguracja krok po kroku"}
      </button>
      <Dialog
        open={open}
        onClose={() => show(false)}
        title="Konfiguracja firmy"
        description="Wybory dotyczą tej firmy i Twojego profilu przeglądarki. Możesz pominąć krok i wrócić przez Dostosuj widok."
      >
        <div className="space-y-4 pb-4 text-sm">
          <div className="flex gap-1">
            {titles.map((title, i) => (
              <button
                key={title}
                aria-label={"Przejdź do kroku " + (i + 1)}
                title={title}
                className="flex-1 py-3"
                onClick={() => persist(i)}
              >
                <span className={"block h-1.5 rounded-full " + (i <= step ? "bg-primary" : "bg-muted")} />
              </button>
            ))}
          </div>
          <h3 className="text-lg font-semibold">
            {step + 1} z 8 · {titles[step]}
          </h3>
          {step === 0 && (
            <>
              <p>
                {company.companyName} · {company.nip}
                <br />
                {company.street} {company.postalCode} {company.city}
              </p>
              <Link className={link} href="/settings/companies">
                Uzupełnij dane i rachunek
              </Link>
              <p className="text-muted-foreground">Transakcje możesz później wpisać w Finansach lub wczytać z pliku. Nie podawaj loginu do banku.</p>
              {canIssue&&company.companyName&&company.nip&&company.street&&company.city&&company.postalCode&&<Button variant="outline" type="button" onClick={()=>persist(7)}>Dane są poprawne · przejdź do faktury</Button>}
            </>
          )}
          {step === 1 && (
            <label className="block">
              Wybierz skróty odpowiednie dla działalności
              <Select
                value={view.industry || "standard"}
                onChange={(e) => save({ ...view, industry: e.target.value as typeof view.industry })}
              >
                <option value="standard">Uniwersalne</option>
                <option value="service">Usługi</option>
                <option value="trade">Handel</option>
                <option value="solo">Freelancer</option>
              </Select>
            </label>
          )}
          {step === 2 && (
            <>
              <label className="block">
                Domyślny wariant prognozy
                <Select value={tax} onChange={(e) => persist(step, e.target.value)}>
                  <option value="">Wybiorę później</option>
                  <option value="skala">Skala podatkowa</option>
                  <option value="ryczalt">Ryczałt</option>
                  <option value="liniowy">Liniowy</option>
                  <option value="cit">Klasyczny CIT</option>
                </Select>
              </label>
              <p>To ustawienie służy wyłącznie do prognoz. Potwierdź wariant z księgowością.</p>
            </>
          )}
          {step === 3 && (
            <>
              <label className="block">
                Status do sprawdzenia przy konfiguracji
                <Select value={vat} onChange={(e) => persist(step, tax, e.target.value)}>
                  <option value="">Ustalę później</option>
                  <option value="czynny">Czynny podatnik VAT</option>
                  <option value="zwolniony">Zwolnienie z VAT</option>
                </Select>
              </label>
              <p>
                Wybrany status pojawi się jako przypomnienie na nowej fakturze. Stawkę każdej pozycji potwierdź na
                fakturze.
                {vat === "zwolniony" && " Sprawdź również podstawę zwolnienia."}
              </p>
              <Link href="/settings/account" className={link}>
                Ustawienia fakturowania
              </Link>
            </>
          )}
          {step === 4 && (
            <>
              <p>Numeracja · {company.invoiceNumberPattern || "ustalisz w formularzu faktury"}</p>
              <Link className={link} href="/settings/pdf-templates">
                Dopasuj wydruk, podpis i wiadomość
              </Link>
            </>
          )}
          {step === 5 && (
            <>
              <p>Wybierz funkcje do pokazania w menu. Dostęp zależy też od Twoich uprawnień.</p>
              {modules.map(([path, label]) => (
                <label key={path} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!view.simple && !view.accounting && !view.hidden.includes(path)}
                    onChange={(e) =>
                      save({
                        ...view,
                        simple: false,
                        accounting: false,
                        hidden: e.target.checked
                          ? view.hidden.filter((h) => h !== path)
                          : [...new Set([...view.hidden, path])],
                      })
                    }
                  />
                  {label}
                </label>
              ))}
              <p>Zmiana włącza profil Biznes.</p>
            </>
          )}
          {step === 6 &&
            widgets
              .filter((w) => w !== "Do załatwienia")
              .map((w) => (
                <label key={w} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!panels.off.includes(w)}
                    onChange={(e) =>
                      save({
                        ...view,
                        panels: {
                          ...panels,
                          off: e.target.checked ? panels.off.filter((h) => h !== w) : [...panels.off, w],
                        },
                      })
                    }
                  />
                  {w}
                </label>
              ))}
          {step === 7 && (
            <>
              <p>Sprawdź dane sprzedawcy, termin płatności i pozycje w podglądzie. Możesz zacząć od szkicu.</p>
              {canIssue ? (
                <Link href="/invoices/new" className={link} onClick={() => persist(7, tax, vat, true)}>
                  Przygotuj pierwszą fakturę
                </Link>
              ) : (
                <p>O dostęp do fakturowania poproś właściciela.</p>
              )}
            </>
          )}
          {volatile && <p role="status">Nie można zapamiętać postępu w tej przeglądarce.</p>}
          <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
            <Button variant="outline" type="button" disabled={!step} onClick={() => persist(step - 1)}>
              Wstecz
            </Button>
            {step < 7 && (
              <Button variant="ghost" type="button" onClick={() => persist(step + 1)}>
                Pomiń krok
              </Button>
            )}
            <Button
              type="button"
              onClick={() => {
                if (step < 7) persist(step + 1);
                else {
                  persist(7, tax, vat, true);
                  show(false);
                }
              }}
            >
              {step === 7 ? "Zakończ" : "Dalej"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
