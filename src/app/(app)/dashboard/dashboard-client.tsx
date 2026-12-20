"use client";
import {AccessEvents} from "@/components/access-events";
import {Day} from "@/components/assistant/day"
import {Board} from "@/components/assistant/layout";

import {preferredLinks,ViewControls, AddMenu,useLayoutPrefs,shown} from "@/components/assistant/layout"
import {useWorkspacePreference} from "@/lib/use-workspace-preference"
import {navigationForCompany} from "@/lib/navigation"
import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  Crown,
  Landmark,
  Star, Sparkles,
  RefreshCw,
  TrendingUp,
  FileText,
  ScanLine,
  Calculator,
  FolderOpen,
  CheckCircle2,
  ChevronRight,
  Clock3,
  CircleAlert,
  ListChecks,
  Receipt,
} from "lucide-react";
import {Budget} from "@/components/assistant/budget";
import { useOverview, type Overview, type OverviewSeed } from "@/lib/use-overview";
import { useAppStore } from "@/lib/store";
import { formatDate, formatMoney } from "@/lib/format";
import { DeferredRevenueChart } from "@/components/dashboard/deferred-revenue-chart";
import { OnboardingBanner } from "@/components/ui/onboarding-banner";
import { onboardingReadiness } from "@/components/onboarding/progress";
import { Button } from "@/components/ui/button";
import { LoadingReveal } from "@/components/ui/loading-reveal";
import { MonthPulse } from "@/components/dashboard/month-pulse";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";

const money = (amount: number, currency: string) => formatMoney(amount, currency as Parameters<typeof formatMoney>[1]);

export default function DashboardClient({ initialOverview }: { initialOverview?: OverviewSeed }) {
  const {masked,view}=useLayoutPrefs()
  const { data, error, companyId, reload } = useOverview(6, initialOverview);
  const company = useAppStore((s) => s.company);
  const ksef = useAppStore((s) => s.ksef);
  const { companyReady, savedDocument, canCreate } = onboardingReadiness(company, ksef, data?.onboardingDocument);
  const canExport = company?.currentUserRole === "owner" || !!company?.currentUserPermissions?.canExport;
  const [showUpgrade, setShowUpgrade] = React.useState(false);
  React.useEffect(() => {
    const controller = new AbortController();
    fetch("/api/subscription", { cache: "no-store", signal: controller.signal })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!controller.signal.aborted)
          setShowUpgrade(result?.subscription?.isPro === false && result?.quota?.tier === "free");
      })
      .catch(() => {
        if (!controller.signal.aborted) setShowUpgrade(false);
      });
    return () => controller.abort();
  }, []);
  const [selectedCurrency, setSelectedCurrency] = React.useState("PLN");
  const [gateway, setGateway] = React.useState<"idle" | "loading" | "ok" | "error">("idle");
  React.useEffect(() => {
    setSelectedCurrency("PLN");
    setGateway("idle");
  }, [companyId]);
  const currency = data?.currencies.includes(selectedCurrency) ? selectedCurrency : data?.currencies[0] || "PLN";
  const current = data?.currentMonth.find((v) => v.currency === currency);
  const previous = data?.previousMonth.find((v) => v.currency === currency);
  const comparison = previous?.gross ? ((current?.gross || 0) / previous.gross - 1) * 100 : null;
  const checkGateway = async () => {
    if (!companyId) return;
    setGateway("loading");
    try {
      const response = await fetch("/api/ksef/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, environment: ksef?.environment || "demo", gatewayOnly: true }),
        signal: AbortSignal.timeout(30000),
      });
      const result = await response.json();
      setGateway(response.ok && result.ok ? "ok" : "error");
    } catch {
      setGateway("error");
    }
  };

  const showGuide = !companyReady || !savedDocument;
  const queueProblems =
    data?.ksefQueue.filter((t) => t.status === "failed" || t.status === "verify_needed").length ?? 0;
  return (
    <div className="space-y-5">
      <AccessEvents banner/>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight lg:text-[28px]">Przegląd</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            prefetch={false}
            href="/calendar"
            aria-label="Terminarz"
            title="Terminarz"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border/70 bg-card px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
          >
            <CalendarDays aria-hidden="true" className="size-4" />
            <span className="hidden sm:inline">Terminarz</span>
          </Link>
          <Button
            variant="outline"
            size="icon"
            onClick={reload}
            aria-label="Odśwież przegląd"
            className="min-h-10 min-w-10"
          >
            <RefreshCw aria-hidden="true" className="size-4" />
          </Button>
          <ViewControls/><AddMenu canCreate={canCreate} canExport={canExport}/>
        </div>
      </div>
      {data && !view.panels?.off?.includes("Przychody") && <MonthPulse data={data} currency={currency} canExport={canExport} />}
      {companyId&&data&&canExport&&currency==="PLN"&&!view.panels?.off?.includes("Przychody")&&<Budget key={companyId} companyId={companyId} checked={data.checkedAt}/>}
      {data && showGuide && <OnboardingBanner key={companyId} savedDocument={savedDocument} />}
      {!companyId && <p className="rounded-xl border p-4 text-sm">Wybierz firmę, aby zobaczyć podsumowanie.</p>}
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm">
          {error}{" "}
          <button onClick={reload} className="ml-2 text-primary underline">
            Spróbuj ponownie
          </button>
        </div>
      )}
      <LoadingReveal
        key={companyId || "none"}
        loading={Boolean(companyId && !data && !error)}
        fallback={<DashboardSkeleton />}
      >
        {data && (
          <div className="space-y-5">
            <Board items={{
              "Skróty": <QuickLinks canExport={canExport} canCreate={canCreate} />,
              Asystent: canExport&&shown(view,"/dashboard/assistant")&&<Link prefetch={false} href="/dashboard/assistant" className="surface-card flex items-center gap-3 bg-gradient-to-r from-primary/10 to-card p-4 hover:border-primary/40"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"><Sparkles size={19}/></span><span className="min-w-0 flex-1"><strong className="block text-[15px]">Asystent firmy</strong><span className="text-[13px] text-muted-foreground">Dostępne środki, koszty i zamknięcie miesiąca</span></span><ArrowRight size={17}/></Link>,
              "Do załatwienia": <Tasks data={data} />,
              "Ostatnie dokumenty": <details className="surface-card">
                <summary className="cursor-pointer rounded-xl px-5 py-4 text-base font-semibold transition-colors hover:bg-muted/30 sm:px-6">
                  Ostatnie dokumenty
                </summary>
                <div className="divide-y divide-border/50 border-t border-border/60">
                  {data.recent.map((inv) => (
                    <Link
                      prefetch={false}
                      key={inv.id}
                      href={`/invoices/${inv.id}`}
                      className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-5 py-3 text-sm transition-colors hover:bg-muted/40 sm:px-6"
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere] font-medium">{inv.number}</span>
                      <span className="min-w-0 [overflow-wrap:anywhere] tabular-nums text-muted-foreground">
                        {masked?"••••":money(inv.gross || 0, inv.currency)}
                      </span>
                    </Link>
                  ))}
                  {data.recent.length === 0 && (
                    <p className="px-5 py-5 text-sm text-muted-foreground sm:px-6">Brak dokumentów.</p>
                  )}
                </div>
              </details>,
              KSeF: <section aria-label="Stan KSeF" data-tone="office" className="surface-card space-y-3 p-4 sm:px-5">
                <div className="flex items-center gap-3">
                  <Landmark aria-hidden="true" size={20} className="shrink-0 text-finance-office" />
                  <div>
                    <h2 className="font-semibold">
                      KSeF ·{" "}
                      {ksef?.environment === "production"
                        ? "Produkcja"
                        : ksef?.environment === "test"
                          ? "Test"
                          : "Demo"}
                    </h2>
                    <p className={queueProblems ? "text-sm text-finance-warning" : "text-sm text-muted-foreground"}>
                      {!data.ksefQueue.length
                        ? "Brak widocznych zadań"
                        : `Do sprawdzenia wśród ostatnich 20 zadań: ${queueProblems}`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                  <span
                    role="status"
                    className={`text-[13px] ${gateway === "ok" ? "text-finance-income" : gateway === "error" ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {gateway === "ok"
                      ? "Bramka dostępna"
                      : gateway === "error"
                        ? "Błąd bramki"
                        : gateway === "loading"
                          ? "Sprawdzam połączenie…"
                          : "Nie sprawdzono połączenia"}
                  </span>
                  <Button variant="outline" size="sm" onClick={checkGateway} disabled={gateway === "loading"}>
                    {gateway === "loading" ? "Sprawdzam…" : "Sprawdź"}
                  </Button>
                </div>
                <Link
                  prefetch={false}
                  href="/ksef"
                  className="inline-flex min-h-10 items-center gap-2 text-[13px] font-medium text-primary hover:underline"
                >
                  Stan i komunikaty <ArrowRight aria-hidden="true" className="size-4" />
                </Link></section>,
              Przychody: <section
              aria-label="Przychody"
              data-tone="income"
              className="surface-card min-w-0 self-start p-4 sm:p-6 xl:col-start-1 xl:row-start-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <TrendingUp aria-hidden="true" className="size-4 text-muted-foreground" />
                    <h2 className="font-medium">Przychód brutto · ten miesiąc</h2>
                  </div>
                  <p className="mt-3 [overflow-wrap:anywhere] text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                    {masked?"••••":money(current?.gross || 0, currency)}
                  </p>
                  <p className="mt-1 text-[13px] tabular-nums text-muted-foreground">
                    Netto {masked?"••••":money(current?.net || 0, currency)} · Liczba faktur: {current?.count || 0}
                  </p>
                  {!masked && comparison !== null && (
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {comparison >= 0 ? "+" : ""}
                      {comparison.toFixed(1)}% względem poprzedniego miesiąca
                    </p>
                  )}
                </div>
                <div
                  role="group"
                  className="flex max-w-full flex-wrap gap-1 rounded-xl border border-border/60 bg-muted/30 p-1"
                  aria-label="Waluta"
                >
                  {data.currencies.map((c) => (
                    <button
                      key={c}
                      onClick={() => setSelectedCurrency(c)}
                      aria-pressed={currency === c}
                      className={`min-h-8 rounded-lg px-2.5 text-xs font-medium transition-colors ${currency === c ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
              {masked?<p className="my-8 text-sm text-muted-foreground">Kwoty ukryte na pulpicie i w asystencie.</p>:<DeferredRevenueChart months={data.months} currency={currency} />}
              <Link
                prefetch={false}
                href="/analytics"
                className="mt-3 inline-flex min-h-9 items-center gap-2 text-[13px] font-medium text-primary transition-colors hover:text-foreground"
              >
                Analityka <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </section>
            }}/>
            {!showGuide && (
              <div className="col-span-full empty:hidden">
                <OnboardingBanner key={companyId} savedDocument={savedDocument} />
              </div>
            )}
          </div>
        )}
      </LoadingReveal>
      <div className="flex justify-end">
        <Link
          prefetch={false}
          href="/settings/account?tab=billing"
          aria-hidden={!showUpgrade || undefined}
          tabIndex={showUpgrade ? undefined : -1}
          inert={!showUpgrade || undefined}
          className={`inline-flex min-h-10 items-center gap-2 rounded-md px-2 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted ${!showUpgrade ? "invisible" : ""}`}
        >
          <Crown aria-hidden="true" className="size-4 text-muted-foreground" />
          <span className="relative">Kup Pro</span>
        </Link>
      </div>
    </div>
  );
}

function QuickLinks({ canExport, canCreate }: { canExport: boolean; canCreate: boolean }) {
  const company=useAppStore(s=>s.company)
  const {view}=useLayoutPrefs()
  const {value}=useWorkspacePreference<string[]>("favorites")
  const favorites=Array.isArray(value)?value:[]
  const standard = [
    {
      href: "/invoices",
      title: "Faktury",
      hint: "Sprzedaż i zakupy",
      icon: FileText,
      color: "bg-primary/10 text-primary",
    },
    {
      href: "/expenses",
      title: "Koszty",
      hint: "Lista wydatków",
      icon: Receipt,
      color: "bg-success/10 text-finance-income",
    },
    ...(canCreate || canExport
      ? [
          {
            href: "/documents",
            title: "Skaner OCR",
            hint: "Zdjęcia i pliki PDF",
            icon: ScanLine,
            color: "bg-info/10 text-finance-office",
          },
        ]
      : []),
    {
      href: "/finances",
      title: "Bank i wpłaty",
      hint: "Rozlicz przelewy",
      icon: Landmark,
      color: "bg-primary/10 text-primary",
    },
    ...(canExport
      ? [
          {
            href: "/tax-estimate",
            title: "PIT, ZUS i CIT",
            hint: "Prognoza obciążeń",
            icon: Calculator,
            color: "bg-warning/10 text-finance-warning",
          },
          {
            href: "/accountant",
            title: "Dla księgowej",
            hint: "Zamknięcie i eksport",
            icon: FolderOpen,
            color: "bg-primary/10 text-primary",
          },
        ]
      : []),
  ];
  const industry=view.simple||view.accounting?[]:preferredLinks(view)
  const custom=navigationForCompany(company).flatMap(g=>g.items).filter(i=>(industry.includes(i.href)||favorites.includes(i.href))&&!standard.some(s=>s.href===i.href)&&!["/dashboard","/dashboard/assistant"].includes(i.href)).map(i=>({title:i.label,href:i.href,hint:favorites.includes(i.href)?"Ulubione":"Branżowe",icon:Star,color:"bg-primary/10 text-primary"}))
  const weight=(href:string)=>favorites.includes(href)?2:industry.includes(href)?1:0
  const links=[...standard,...custom].filter(i=>shown(view,i.href)).sort((a,b)=>weight(b.href)-weight(a.href)).slice(0,view.simple?6:undefined)
  if(!links.length)return null
  return (
    <nav
      aria-label="Skróty na pulpicie"
      className={`surface-card col-span-full grid grid-cols-2 gap-1 p-1.5 ${canExport ? "sm:grid-cols-3 xl:grid-cols-6" : "sm:grid-cols-[repeat(auto-fit,minmax(135px,1fr))]"}`}
    >
      {links.map(({ href, title, hint, icon: Icon, color }) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          className="group flex min-h-12 min-w-0 items-center gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:p-3 xl:flex-col xl:items-start"
        >
          <span className={`grid size-8 shrink-0 place-items-center rounded-lg sm:size-9 ${color}`}>
            <Icon size={18} aria-hidden="true" />
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="block text-[13px] font-semibold group-hover:text-primary sm:text-sm">{title}</span>
            <span className="mt-0.5 hidden text-xs text-muted-foreground sm:block">{hint}</span>
          </span>
        </Link>
      ))}
    </nav>
  );
}

function Tasks({ data }: { data: Overview }) {
  const {masked}=useLayoutPrefs();
  const { counts, actions, actionTotal } = data;
  const [expanded, setExpanded] = React.useState(false);
  const shown = expanded ? actions : actions.slice(0, 3);
  const categories = [
    ["Po terminie", counts.overdue, "/invoices"],
    ["Szkice", counts.drafts, "/invoices"],
    ["Niedopasowane wpłaty", counts.unmatched, "/finances"],
    ["Koszty do akceptacji", counts.reviews, "/cost-reviews"],
    ["Zadania księgowe", counts.tasks, "/accountant"],
    ["KSeF do sprawdzenia", counts.rejected + counts.uncertain, "/ksef"],
    ["Brak UPO", counts.missingUpo, "/ksef"],
    ["Dokumenty offline", counts.offline, "/ksef"],
  ] as const;
  return (
    <section aria-label="Sprawy wymagające działania" className="surface-card min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-4 sm:px-5">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          Do załatwienia{" "}
          <span className="rounded-md bg-primary/10 px-2 py-0.5 text-sm tabular-nums text-primary">{actionTotal}</span>
        </h2>
        {actionTotal > shown.length && (
          <span className="text-xs text-muted-foreground">
            Widoczne: {shown.length} z {actionTotal}
          </span>
        )}
      </div>
      <Day data={data}/>
      {actions.length ? (
        <ul className="divide-y">
          {shown.map((action) => {
            const overdue = action.kind === "Po terminie";
            const Icon = action.priority === 0 ? CircleAlert : overdue ? Clock3 : ListChecks;
            return (
              <li key={action.id}>
                <Link
                  href={action.href}
                  prefetch={false}
                  className="group flex items-start gap-3 px-4 py-3.5 hover:bg-muted/50 sm:px-5"
                >
                  <Icon
                    aria-hidden="true"
                    className={`mt-0.5 size-[18px] shrink-0 ${action.priority === 0 ? "text-destructive" : overdue ? "text-finance-warning" : "text-primary"}`}
                  />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block text-sm font-semibold">{masked&&action.kind==="Bank"?"Transakcja bankowa":action.label}</span>
                    <span className="mt-1 block text-[13px] leading-5 text-muted-foreground">
                      <span className={overdue ? "text-finance-warning" : ""}>{action.kind}</span> ·{" "}
                      {masked&&action.kind==="Bank"?"Kwota ukryta":overdue && /^Termin: \d{4}-\d{2}-\d{2}$/.test(action.detail)
                        ? formatDate(action.detail.slice(8))
                        : action.detail}
                    </span>
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 self-center text-muted-foreground group-hover:text-primary"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
          <CheckCircle2 className="shrink-0 text-finance-income" size={18} aria-hidden="true" />
          Brak pilnych spraw dla tej firmy.
        </p>
      )}
      {actions.length > 3 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((old) => !old)}
          className="flex min-h-11 w-full items-center border-t px-4 text-left text-[13px] font-medium text-primary hover:bg-muted/50 sm:px-5"
        >
          {expanded ? "Zwiń listę" : `Pokaż więcej (+${actions.length - 3})`}
        </button>
      )}
      <details className="border-t">
        <summary className="cursor-pointer rounded-lg px-4 py-3.5 text-[13px] font-medium text-primary hover:bg-muted/50 sm:px-5">
          Wszystkie kategorie
        </summary>
        <div className="px-3 pb-3">
          {categories.map(([label, count, href]) => (
            <Link
              key={label}
              prefetch={false}
              href={href}
              className="flex min-h-10 items-center justify-between gap-3 rounded-lg px-2 text-sm hover:bg-muted"
            >
              <span>{label}</span>
              <span className="font-semibold tabular-nums">{count}</span>
            </Link>
          ))}
        </div>
      </details>
    </section>
  );
}
