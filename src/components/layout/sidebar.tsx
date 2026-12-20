"use client";
import {useLayoutPrefs,shown} from "@/components/assistant/layout";
import * as React from "react";
import { lockBodyScroll } from "@/lib/overlay-scroll";
import { containModalFocus } from "@/lib/overlay-focus";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  Search,
  Plus,
  Star,
  X,
  LayoutDashboard,
  FileText,
  Receipt,
  Users,
  Package,
  Briefcase,
  BookOpen,
  Settings,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "./theme-toggle";
import { useSessionUser } from "@/lib/session-context";
import { useAppStore } from "@/lib/store";
import { useWorkspacePreference } from "@/lib/use-workspace-preference";
import { currentNavigation, navigationForCompany } from "@/lib/navigation";
import { cn } from "@/lib/utils";
const icons: Record<string, typeof FileText> = {
  dashboard: LayoutDashboard,
  sales: FileText,
  expenses: Receipt,
  finances: Briefcase, reports:FileText,more:Users,
  contacts: Users,
  warehouse: Package,
  projects: Briefcase,
  accounting: BookOpen,
  settings: Settings,
};
// This search runs locally and only on the current company’s navigation.
const hints: Record<string, string> = {
  "/dashboard/assistant":"prognoza przelewy koszty duplikaty próbny import csv symulacja leasing rentowność klienci marża płynność",
  "/invoices": "dokumenty sprzedaż zakupy",
  "/documents": "skan wgraj zdjęcie plik pdf import rachunek koszt",
  "/tax-estimate": "PIT ZUS składki podatek podatki ryczałt liniowy skala B2B KPiR JPK_PKPIR JPK_EWP JPK_ST ewidencja środki trwałe DRA ePłatnik",
  "/accountant": "księgowa księgowej miesiąc paczka eksport",
  "/cost-reviews": "zatwierdź akceptacja kosztów",
  "/finances": "bank operacje transakcje ręczne wpłaty przelewy wyciągi płatności",
  "/settings/account": "hasło abonament subskrypcja pro plan bezpieczeństwo 2fa",
  "/ksef": "wysyłka upo token konfiguracja odbiór harmonogram certyfikat XAdES",
  "/settings/team": "zaproszenia dostęp pracownik",
};
const normalize = (text: string) =>
  text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ł", "l");

export function SidebarContent({ onNavigate, navLayoutId }: { onNavigate?: () => void; navLayoutId?: string }) {
  const pathname = usePathname(),
    router = useRouter(),
    user = useSessionUser(),
    company = useAppStore((s) => s.company),
    groups = navigationForCompany(company);
  const {view}=useLayoutPrefs();
  const active = currentNavigation(pathname, groups);
  const [expanded, setExpanded] = React.useState<string | undefined>(active?.group.id);
  const [query, setQuery] = React.useState("");
  const search = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    setExpanded(active?.group.id);
    setQuery("");
  }, [active?.group.id, pathname, company?.id]);
  const term = normalize(query)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const visible = term
    ? groups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) =>
            term.split(/\s+/).every((word) =>
              normalize([group.label, item.label, hints[item.href]].join(" "))
                .split(/[^a-z0-9]+/)
                .some((token) => token.startsWith(word)),
            ),
          ),
        }))
        .filter((group) => group.items.length)
    : groups.map(g=>({...g,items:g.items.filter(i=>shown(view,i.href)||active?.item.href===i.href)})).filter(g=>g.items.length);
  const navigate = () => {
    setQuery("");
    setExpanded(active?.group.id);
    onNavigate?.();
  };
  const prefs = useWorkspacePreference<string[]>("favorites"),
    favorites = Array.isArray(prefs.value) ? prefs.value : [];
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
  const canIssue = company?.currentUserPermissions?.canIssueInvoices ?? company?.currentUserRole !== "accountant";
  const prefetchRoute = (href: string) => {
    if (!["/dashboard", "/invoices", "/invoices/new"].includes(href)) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
      .connection;
    if (connection?.saveData || /^(slow-)?2g$/.test(connection?.effectiveType || "")) return;
    router.prefetch(href);
  };
  const prefetchInvoice = () => prefetchRoute("/invoices/new");
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between border-b px-5">
        <Logo />
        <button onClick={onNavigate} aria-label="Zamknij menu" className="rounded-lg p-2 hover:bg-muted lg:hidden">
          <X size={18} />
        </button>
      </div>
      {canIssue && (
        <div className="p-3 pb-2">
          <Link
            href="/invoices/new"
            prefetch={false}
            onPointerEnter={prefetchInvoice}
            onFocus={prefetchInvoice}
            onClick={() => {
              useAppStore.getState().setDraft(null, true);
              onNavigate?.();
            }}
            className="flex min-h-10 items-center justify-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors duration-150 hover:bg-muted"
          >
            <Plus size={16} />
            Wystaw fakturę
          </Link>
        </div>
      )}
      <nav aria-label="Menu główne" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-3">
        <div className="sticky top-0 z-10 bg-card pb-2 pt-1">
          <div className="flex items-center gap-2 rounded-lg border bg-background px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
            <Search aria-hidden="true" size={16} className="shrink-0" />
            <input
              ref={search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  event.stopPropagation();
                  setQuery("");
                }
                if (event.key === "Enter" && term && visible.length === 1 && visible[0].items.length === 1) {
                  event.preventDefault();
                  router.push(visible[0].items[0].href);
                  navigate();
                }
              }}
              placeholder="Znajdź w menu"
              aria-label="Znajdź w menu"
              autoComplete="off"
              className="min-h-10 min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button
                type="button"
                aria-label="Wyczyść wyszukiwanie w menu"
                onClick={() => {
                  setQuery("");
                  search.current?.focus();
                }}
                className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-muted"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>
        {term && !visible.length && (
          <p role="status" className="p-3 text-sm text-muted-foreground">
            Brak wyników. Spróbuj np. „OCR” lub „ZUS”.
          </p>
        )}
        {visible.map((group) => {
          const Icon = icons[group.id],
            open = !!term || expanded === group.id,
            selected = active?.group.id === group.id;
          return (
            <div key={group.id}>
              {term ? (
                <p className="px-3 pt-2 text-xs font-medium text-muted-foreground">{group.label}</p>
              ) : (
                <button
                  aria-expanded={open}
                  aria-controls={open ? (navLayoutId || "desktop") + "-" + group.id : undefined}
                  onClick={() => setExpanded(open ? undefined : group.id)}
                  className={cn(
                    "sidebar-section flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-muted",
                    selected ? "bg-muted/60 text-foreground" : "text-foreground/85",
                  )}
                >
                  <Icon size={18} className="shrink-0" />
                  <span className="min-w-0 flex-1 break-words">{group.label}</span>
                  <ChevronDown size={14} className={cn("shrink-0 transition-transform", open && "rotate-180")} />
                </button>
              )}
              {open && (
                <div
                  id={(navLayoutId || "desktop") + "-" + group.id}
                  className="sidebar-links my-1 ml-5 space-y-0.5 border-l border-border pl-2"
                >
                  {group.items.map((item) => (
                    <div key={item.href} className="group flex min-w-0 items-center">
                      <Link
                        href={item.href}
                        prefetch={false}
                        onPointerEnter={() => prefetchRoute(item.href)}
                        onFocus={() => prefetchRoute(item.href)}
                        onClick={navigate}
                        aria-current={active?.item.href === item.href ? "page" : undefined}
                        className={cn(
                          "sidebar-link min-w-0 flex-1 rounded-md px-3 py-2 text-[13px] leading-5 transition-colors duration-150 hover:bg-muted",
                          active?.item.href === item.href ? "font-semibold text-primary" : "text-muted-foreground",
                        )}
                      >
                        {item.label}
                      </Link>
                      <button
                        disabled={!prefs.ready || prefs.saving}
                        aria-label={`${favorites.includes(item.href) ? "Usuń z" : "Dodaj do"} ulubionych: ${item.label}`}
                        aria-pressed={favorites.includes(item.href)}
                        onClick={() =>
                          void prefs.save(
                            favorites.includes(item.href)
                              ? favorites.filter((p) => p !== item.href)
                              : [...favorites, item.href],
                          )
                        }
                        className={cn(
                          "rounded-lg p-2 hover:bg-muted",
                          !favorites.includes(item.href) &&
                            "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                        )}
                      >
                        <Star
                          size={13}
                          className={
                            favorites.includes(item.href) ? "fill-primary text-primary" : "text-muted-foreground"
                          }
                        />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {prefs.error && (
          <p role="alert" className="p-2 text-xs text-destructive">
            {prefs.error}
          </p>
        )}
      </nav>
      <div className="flex shrink-0 items-center gap-2 border-t p-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs text-foreground">
          {initials || "?"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </div>
        <ThemeToggle />
      </div>
    </div>
  );
}
export function Sidebar() {
  return (
    <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-64 border-r bg-card app-sidebar lg:block">
      <SidebarContent />
    </aside>
  );
}
export function MobileSidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;
  React.useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const unlock = lockBodyScroll(),
      releaseFocus = containModalFocus(ref.current, () => closeRef.current());
    return () => {
      unlock();
      releaseFocus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 lg:hidden">
      <button
        type="button"
        aria-label="Zamknij menu — tło"
        tabIndex={-1}
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Nawigacja"
        tabIndex={-1}
        className="absolute inset-y-0 left-0 w-72 max-w-[90vw] border-r bg-card shadow-2xl"
      >
        <SidebarContent onNavigate={onClose} navLayoutId="mobile" />
      </div>
    </div>
  );
}
