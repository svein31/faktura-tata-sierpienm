import Link from "next/link";
import { ArrowUpRight, Clock3, Files } from "lucide-react";
import { formatMoney } from "@/lib/format";
import type { Overview } from "@/lib/use-overview";
import { shown, useLayoutPrefs } from "@/components/assistant/layout";

export function MonthPulse({
  data,
  currency,
  canExport,
}: {
  data: Overview;
  currency: string;
  canExport: boolean;
}) {
  const { masked, view } = useLayoutPrefs();
  const money = (n: number) => formatMoney(n, currency as Parameters<typeof formatMoney>[1]);
  const total = data.currentMonth.find((t) => t.currency === currency)?.net ?? 0;
  const prev = data.previousMonth.find((t) => t.currency === currency)?.net ?? 0;
  const trend = data.months.map((m) => m.values.find((v) => v.currency === currency)?.net ?? 0);
  const max = Math.max(1, ...trend),
    min = Math.min(0, ...trend);
  const metrics = [
    { title: "Faktury po terminie", value: data.counts.overdue, href: "/invoices", icon: Clock3 },
    { title: "Koszty do sprawdzenia", value: data.counts.reviews, href: "/cost-reviews", icon: Files },
  ].filter((m) => shown(view, m.href) && (canExport || m.href === "/invoices"));
  return (
    <section
      aria-label="Firma w skrócie"
      className="surface-card grid grid-cols-2 overflow-hidden bg-gradient-to-r from-primary/[0.08] to-card sm:flex sm:items-stretch"
    >
      <div className="col-span-2 flex min-w-0 flex-1 items-center justify-between gap-3 p-4 sm:px-5">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Sprzedaż netto · ten miesiąc</p>
          <p className="text-xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere] lg:text-2xl">
            {masked ? "••••" : money(total)}
          </p>
          {!masked && (
            <p className="text-xs tabular-nums text-muted-foreground">Poprzedni miesiąc · {money(prev)}</p>
          )}
        </div>
        {!masked && trend.some(Boolean) && (
          <svg aria-hidden="true" className="hidden h-12 w-24 shrink-0 text-primary lg:block" viewBox="0 0 96 48">
            {trend.map((v, i) => (
              <rect
                key={i}
                x={(i * 96) / trend.length}
                y={2 + ((max - Math.max(0, v)) * 44) / (max - min)}
                width={70 / trend.length}
                height={Math.max(1, (Math.abs(v) * 44) / (max - min))}
                rx="2"
                fill="currentColor"
                opacity={i === trend.length - 1 ? 1 : 0.35}
              />
            ))}
          </svg>
        )}
      </div>
      {metrics.map(({ title, value, href, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          className="group min-w-0 border-t p-4 transition-colors hover:bg-primary/5 focus-visible:outline-offset-[-3px] sm:w-[26%] sm:border-l sm:border-t-0 sm:px-5"
        >
          <span className="flex items-center justify-between gap-1 text-xs font-medium text-muted-foreground">
            {title}
            <ArrowUpRight aria-hidden="true" size={15} className="shrink-0 group-hover:text-primary" />
          </span>
          <span className="mt-2 flex items-center gap-2 text-xl font-semibold tabular-nums">
            <Icon
              size={17}
              aria-hidden="true"
              className={value ? "text-finance-warning" : "text-muted-foreground"}
            />
            {value}
          </span>
        </Link>
      ))}
    </section>
  );
}
