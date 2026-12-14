"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppStore } from "@/lib/store";
import { currentNavigation, navigationForCompany } from "@/lib/navigation";

export function WorkspaceNavigation() {
  const pathname = usePathname(),
    company = useAppStore((s) => s.company),
    active = currentNavigation(pathname, navigationForCompany(company));
  // The desktop sidebar already exposes these links. Keep the mobile
  // shortcuts near the page without pushing its controls down by several rows.
  if (!active || active.group.items.length < 2 || pathname === "/dashboard") return null;
  return (
    <nav aria-label={`Zakładki: ${active.group.label}`} className="mb-4 border-b lg:hidden">
      <details key={pathname}>
        <summary className="cursor-pointer pb-3 text-[13px] font-medium text-primary">
          {active.group.label} · więcej opcji
        </summary>
        <div className="grid gap-1 pb-3 sm:grid-cols-2">
          {active.group.items.map((item) => (
            <Link
              prefetch={false}
              key={item.href}
              href={item.href}
              aria-current={active.item.href === item.href ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-lg px-3 py-2 text-sm ${active.item.href === item.href ? "bg-primary/10 font-medium text-primary" : "text-foreground hover:bg-muted"}`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </details>
    </nav>
  );
}
