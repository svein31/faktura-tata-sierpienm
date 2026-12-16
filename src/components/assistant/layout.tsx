"use client";
import {QuickSetup} from "@/components/onboarding/setup-lazy";
import { useEffect, useState, useContext, createContext, type ReactNode } from "react";
import { SlidersHorizontal, EyeOff, Eye, RotateCcw, Plus } from "lucide-react";
import Link from "next/link";
import { useSessionUser } from "@/lib/session-context";
import { useAppStore } from "@/lib/store";
import { navigationForCompany } from "@/lib/navigation";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { normalizePanels, movePanel, type Panels } from "@/lib/assistant/widgets";
const industries = {
  standard: { label: "Uniwersalny", links: [] as string[] },
  service: { label: "Usługi", links: ["/orders", "/projects", "/offers"] },
  trade: { label: "Handel", links: ["/warehouse", "/products", "/cost-reviews"] },
  solo: { label: "Freelancer", links: ["/recurring", "/offers", "/reminders"] },
};
export const preferredLinks = (view: Layout) => industries[view.industry ?? "standard"].links;
type Layout = {
  industry?: keyof typeof industries;
  panels?: Panels;
  simple: boolean;
  accounting?: boolean;
  hidden: string[];
};
const defaults: Layout = { simple: false, hidden: [] };
const compact = [
  "/dashboard",
  "/dashboard/assistant",
  "/contractors",
  "/invoices",
  "/expenses",
  "/documents",
  "/finances",
  "/tax-estimate",
  "/accountant",
  "/accountant/portal",
  "/settings/account",
  "/settings/companies",
  "/settings/appearance",
  "/help",
];
const office = [
  ...compact.filter((path) => path !== "/dashboard/assistant"),
  "/dashboard/assistant",
  "/ksef",
  "/audit",
  "/jpk",
  "/cost-reviews",
  "/calendar",
  "/settings/team",
];
const included = (view: Layout, href: string) =>
  view.simple ? compact.includes(href) : !view.accounting || office.includes(href);
const essential = ["/dashboard", "/accountant/portal", "/settings/appearance", "/settings/account"];
function readLayout(raw: unknown): Layout {
  const v = raw as Layout;
  return {
    industry: v?.industry && Object.hasOwn(industries, v.industry) ? v.industry : "standard",
    panels: v?.panels ? normalizePanels(v.panels) : undefined,
    simple: v?.simple === true,
    accounting: v?.accounting === true && !v?.simple,
    hidden: Array.isArray(v?.hidden)
      ? v.hidden.filter((p) => typeof p === "string" && !essential.includes(p)).slice(0, 60)
      : [],
  };
}
const Context = createContext({
  view: defaults,
  masked: false,
  undo: false,
  save: (_next: Layout | null) => {},
  toggle: () => {},
  volatile: false,
});
export const useLayoutPrefs = () => useContext(Context);
export const shown = (view: Layout, href: string) =>
  essential.includes(href) || (!view.hidden.includes(href) && included(view, href));
export function LayoutPrefs({ children }: { children: ReactNode }) {
  const uid = useSessionUser().id,
    id = useAppStore((s) => s.selectedCompanyId);
  const key = "fp:layout:v1:" + uid + ":" + id;
  const [state, set] = useState({ key: "", stack: [defaults], volatile: false });
  const [masked, setMasked] = useState(false);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "[]");
      set({
        key,
        stack: Array.isArray(raw) && raw.length ? raw.slice(-10).map(readLayout) : [defaults],
        volatile: false,
      });
    } catch {
      set({ key, stack: [defaults], volatile: true });
    }
  }, [key]);
  const stack = key === state.key ? state.stack : [defaults];
  const save = (value: Layout | null) => {
    const next = value ? [...stack, value].slice(-10) : stack.length > 1 ? stack.slice(0, -1) : stack;
    let volatile = false;
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      volatile = true;
    }
    set({ key, stack: next, volatile });
  };
  return (
    <Context.Provider
      value={{
        view: stack.at(-1)!,
        masked,
        undo: stack.length > 1,
        save,
        toggle: () => setMasked((x) => !x),
        volatile: state.volatile,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function ViewControls() {
  const company = useAppStore((s) => s.company);
  const { view, save, undo, masked, toggle, volatile } = useLayoutPrefs();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="icon"
        variant="outline"
        aria-pressed={masked}
        title={masked ? "Pokaż kwoty" : "Ukryj kwoty na pulpicie i w asystencie"}
        aria-label={masked ? "Pokaż kwoty" : "Ukryj kwoty na pulpicie i w asystencie"}
        onClick={toggle}
      >
        {masked ? <Eye size={16} /> : <EyeOff size={16} />}
      </Button>
      <Button
        variant="outline"
        size="icon"
        title="Dostosuj widok"
        aria-label="Dostosuj widok"
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={16} />
      </Button>
      <Dialog
        open={open}
        title="Dostosuj widok"
        onClose={() => setOpen(false)}
        description="Zmiany dotyczą menu i skrótów tej firmy w tej przeglądarce. Wyszukiwarka nadal znajduje ukryte strony."
      >
        <div className="space-y-4 pb-2">
          <QuickSetup/>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {["Prosty", "Biznes", "Księgowy"].map((label, i) => (
              <Button
                key={i}
                variant={(view.simple ? 0 : view.accounting ? 2 : 1) === i ? "primary" : "outline"}
                aria-pressed={(view.simple ? 0 : view.accounting ? 2 : 1) === i}
                onClick={() => save({ ...view, simple: i === 0, accounting: i === 2 })}
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {view.simple
              ? "Podstawowe dokumenty, wydatki i rozliczenia."
              : view.accounting
                ? "Dokumenty, KSeF, kontrole i zamknięcie miesiąca."
                : "Pełne menu firmy, w tym magazyn i projekty."}{" "}
            Zmiana widoku zachowuje uprawnienia. Gwiazdka przypina skrót do pulpitu.
          </p>
          {!view.simple && !view.accounting && company?.currentUserRole !== "accountant" && (
            <label className="block text-sm font-medium">
              Skróty branżowe
              <select
                className="mt-1 block w-full rounded-lg border bg-background p-2"
                value={view.industry ?? "standard"}
                onChange={(e) => save({ ...view, industry: e.target.value as keyof typeof industries })}
              >
                {Object.entries(industries).map(([id, i]) => (
                  <option value={id} key={id}>
                    {i.label}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                Wybrane skróty pojawią się za ulubionymi na pulpicie.
              </span>
            </label>
          )}
          <WidgetEditor />
          {navigationForCompany(company).map((g) => {
            const items = g.items.filter((i) => !essential.includes(i.href) && included(view, i.href));
            return items.length ? (
              <fieldset key={g.id} className="grid gap-1 border-t pt-2 sm:grid-cols-2">
                <legend className="pr-3 text-sm font-semibold">{g.label}</legend>
                {items.map((i) => (
                  <label key={i.href} className="flex min-h-10 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-primary"
                      checked={shown(view, i.href)}
                      onChange={(e) =>
                        save({
                          ...view,
                          hidden: e.target.checked
                            ? view.hidden.filter((p) => p !== i.href)
                            : [...view.hidden, i.href],
                        })
                      }
                    />
                    {i.label}
                  </label>
                ))}
              </fieldset>
            ) : null;
          })}
          {volatile && <p role="status">Ustawienia są dostępne do odświeżenia strony.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!undo} onClick={() => save(null)}>
              <RotateCcw size={15} /> Cofnij zmianę
            </Button>
            <Button variant="outline" onClick={() => save(defaults)}>
              Przywróć domyślne
            </Button>
            <Button onClick={() => setOpen(false)}>Gotowe</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
export function AddMenu({ canCreate, canExport }: { canCreate: boolean; canExport: boolean }) {
  const [open, setOpen] = useState(false);
  if (!canCreate && !canExport) return null;
  const links = [
    ...(canCreate
      ? [
          ["/invoices/new", "Nowa faktura"],
          ["/contractors", "Kontrahent"],
        ]
      : []),
    ["/documents", "Zdjęcie lub PDF"],
    ["/expenses", "Wydatek"],
  ];
  return (
    <>
      <Button className="gap-1" onClick={() => setOpen(true)}>
        <Plus size={16} /> Dodaj
      </Button>
      <Dialog open={open} title="Co chcesz dodać?" onClose={() => setOpen(false)}>
        <div className="grid gap-2 sm:grid-cols-2">
          {links.map(([href, label]) => (
            <Link
              className="rounded-xl border p-4 text-sm font-medium hover:bg-muted"
              key={href}
              href={href}
              onClick={() => {
                if (href === "/invoices/new") useAppStore.getState().setDraft(null, true);
                setOpen(false);
              }}
            >
              {label} →
            </Link>
          ))}
        </div>
      </Dialog>
    </>
  );
}

function WidgetEditor() {
  const { view, save } = useLayoutPrefs();
  const panels = normalizePanels(view.panels);
  const { order, wide, off } = panels;
  const change = (patch: Partial<Panels>) => save({ ...view, panels: { ...panels, ...patch } });
  const flip = (list: string[], name: string) =>
    list.includes(name) ? list.filter((x) => x !== name) : [...list, name];
  const style = "rounded-md border px-2 py-1 hover:bg-muted disabled:opacity-40";
  return (
    <details className="rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Układ pulpitu</summary>
      <p className="my-3 text-xs text-muted-foreground">
        Przeciągnij karty lub użyj strzałek. Szerokość zmienia się na dużym ekranie. Lista zadań zostaje widoczna.
      </p>
      {order.map((name, i) => (
        <div
          key={name}
          draggable
          onDragStart={(e) => e.dataTransfer.setData("application/x-panel", name)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            change({ order: movePanel(order, e.dataTransfer.getData("application/x-panel"), i) });
          }}
          className="flex cursor-grab flex-wrap items-center gap-2 border-t py-2"
        >
          <label className="mr-auto flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={!off.includes(name)}
              disabled={name === "Do załatwienia"}
              onChange={() => change({ off: flip(off, name) })}
            />
            {name}
          </label>
          <button
            className={style}
            aria-pressed={wide.includes(name)}
            aria-label={"Pełna szerokość · " + name}
            onClick={() => change({ wide: flip(wide, name) })}
          >
            {wide.includes(name) ? "Pełna" : "Połowa"}
          </button>
          <button
            className={style}
            aria-label={"W górę · " + name}
            disabled={!i}
            onClick={() => change({ order: movePanel(order, name, i - 1) })}
          >
            ↑
          </button>
          <button
            className={style}
            aria-label={"W dół · " + name}
            disabled={i === order.length - 1}
            onClick={() => change({ order: movePanel(order, name, i + 1) })}
          >
            ↓
          </button>
        </div>
      ))}
      <button className="mt-2 text-primary underline" onClick={() => save({ ...view, panels: undefined })}>
        Przywróć układ pulpitu
      </button>
    </details>
  );
}
export function Board({ items }: { items: Record<string, ReactNode> }) {
  const { view } = useLayoutPrefs();
  const p = view.panels;
  if (!p)
    return (
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        {items["Skróty"]}
        <div className="min-w-0 space-y-4 xl:col-start-2 xl:row-start-2">
          {items.Asystent}
          {items["Do załatwienia"]}
          {items["Ostatnie dokumenty"]}
          {items.KSeF}
        </div>
        {items.Przychody}
      </div>
    );
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
      {p.order
        .filter((name) => !p.off.includes(name) && items[name])
        .map((name) => (
          <div key={name} className={"min-w-0 empty:hidden " + (p.wide.includes(name) ? "col-span-full" : "")}>
            {items[name]}
          </div>
        ))}
    </div>
  );
}
