import { Skeleton } from "@/components/ui/skeleton";

export function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Wczytywanie przeglądu" className="space-y-5">
      <Skeleton className="h-40 w-full rounded-xl xl:h-28" />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="surface-card space-y-4 p-4 xl:col-start-2 xl:row-start-1">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="surface-card space-y-4 p-4 sm:p-6 xl:col-start-1 xl:row-start-1">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-[260px] w-full" />
        </div>
      </div>
      <Skeleton className="h-16 w-full rounded-xl" />
      <span className="sr-only">Wczytywanie przeglądu…</span>
    </div>
  );
}
