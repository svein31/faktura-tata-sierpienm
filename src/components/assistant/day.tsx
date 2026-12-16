"use client";
import { useEffect, useState } from "react";
import { ListChecks, ArrowRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import type { Overview } from "@/lib/use-overview";
import { useAppStore } from "@/lib/store";
import { useSessionUser } from "@/lib/session-context";
import { warsawDate } from "@/lib/scheduling";
import { useLayoutPrefs } from "./layout";

export function Day({ data }: { data: Overview }) {
  const company = useAppStore((s) => s.selectedCompanyId);
  const uid = useSessionUser().id;
  const [date, setDate] = useState("");
  useEffect(() => {
    const update = () => setDate(warsawDate());
    update();
    const t = setInterval(update, 60000);
    return () => clearInterval(t);
  }, []);
  if (!company || !date || !data.actions.length) return null;
  const scope = ["fp:daily", uid, company, date].join(":");
  return <Queue key={scope} scope={scope} data={data} />;
}
function Queue({ scope, data }: { scope: string; data: Overview }) {
  const { masked } = useLayoutPrefs();
  const [skipped, set] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(sessionStorage.getItem(scope) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });
  const [open, show] = useState(false);
  const [local, warn] = useState(false);
  function save(ids: string[]) {
    set(ids);
    try {
      sessionStorage.setItem(scope, JSON.stringify(ids));
    } catch {
      warn(true);
    }
  }
  const ordered = [...data.actions].sort(
    (a, b) => a.priority - b.priority || a.detail.localeCompare(b.detail, "pl"),
  );
  const pending = ordered.filter((a) => a.priority <= 1 || !skipped.includes(a.id));
  const top = pending[0];
  const deferred = ordered.length - pending.length;
  const style = "rounded-lg border bg-background px-3 py-2 hover:bg-muted";
  return (
    <div className="space-y-3 border-b bg-primary/5 px-4 py-3 text-sm sm:px-5">
      <button
        className="flex w-full items-center justify-between gap-2 text-left font-semibold text-primary"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        <ListChecks size={17} />
        <span className="flex-1">
          Plan na dziś · {pending.length} z {ordered.length}
        </span>
        {open ? "Zwiń" : "Po kolei →"}
      </button>
      {open && (
        <>
          {top ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {top.priority === 0 ? "Pilne · " : "Następny krok · "}
                {top.kind}
              </p>
              <p className="font-semibold [overflow-wrap:anywhere]">
                {masked && top.kind === "Bank" ? "Sprawdź transakcję" : top.label}
              </p>
              {(!masked || top.kind !== "Bank") && <p className="[overflow-wrap:anywhere]">{top.detail}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  prefetch={false}
                  href={top.href}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground"
                >
                  Otwórz sprawę <ArrowRight size={14} />
                </Link>
                {top.priority > 1 && (
                  <button className={style} onClick={() => save([...skipped, top.id])}>
                    Odłóż na dziś
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p>Odłożono wszystkie sprawy z tej listy.</p>
          )}
          {deferred > 0 && (
            <button className="flex items-center gap-2 text-primary underline" onClick={() => save([])}>
              <RotateCcw size={14} /> Przywróć odłożone ({deferred})
            </button>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Odłożenie dotyczy tylko planu w tej karcie. Po wykonaniu zadania odśwież pulpit.
            {data.actionTotal > ordered.length && " Pozostałe sprawy znajdziesz we wszystkich kategoriach."}
            {local && " Pamięć sesji jest niedostępna."}
          </p>
        </>
      )}
    </div>
  );
}
