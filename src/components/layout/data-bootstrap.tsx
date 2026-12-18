"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAppStore } from "@/lib/store";
import { AppLoadingSkeleton } from "./app-loading-skeleton";
import { LoadingReveal } from "@/components/ui/loading-reveal";
import { dataLoadPolicy } from "@/lib/data-load-policy";

/**
 * Jednorazowy bootstrap danych zalogowanego użytkownika (GET /api/data).
 * Renderuje elegancki Apple-style skeleton do czasu zakończenia; przy 401
 * (wygasła sesja) kieruje na /login.
 *
 * Po udanym boostrapie rewaliduje dane w tle przy powrocie na stronę
 * (visibilitychange) — SWR-style, bez pokazywania loadera.
 */
export function DataBootstrap({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // Ekrany korzystające z własnych zapytań dostają tylko katalogi, bez wszystkich faktur.
  const selectedCompanyId = useAppStore(s => s.selectedCompanyId);
  const temporaryCompany = selectedCompanyId?.startsWith("temp_") ?? false;
  const { mode, companyId } = dataLoadPolicy(pathname, selectedCompanyId);
  const dataMode = useAppStore(s => s.dataMode);
  const dataCompanyId = useAppStore(s => s.dataCompanyId);
  const ready = dataMode === mode && (temporaryCompany || mode === "shell" || dataCompanyId === (companyId ?? null));
  const hydrated = useAppStore((s) => s.hydrated);
  const authError = useAppStore((s) => s.authError);

  const [error, setError] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    if (temporaryCompany) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setError(false);
    const boot = async (automaticRetry: boolean) => {
      const state = useAppStore.getState();
      if (state.hydrated && state.dataMode === mode && (mode === "shell" || state.dataCompanyId === (companyId ?? null))) return;
      try {
        await useAppStore.getState().bootstrap(mode, companyId);
      } catch {
        if (cancelled) return;
        if (automaticRetry) retry = setTimeout(() => void boot(false), 2000);
        else setError(true);
      }
    };
    void boot(true);
    return () => { cancelled = true; clearTimeout(retry); };
  }, [attempt, mode, companyId, temporaryCompany]);

  // SWR-style: cicha rewalidacja w tle przy powrocie na stronę
  React.useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && useAppStore.getState().dataMode === mode) {
        void useAppStore.getState().revalidate();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [mode]);

  React.useEffect(() => {
    if (authError) {
      const url = new URL("/login", window.location.href);
      url.searchParams.set("expired", "1");
      router.replace(url.toString());
    }
  }, [authError, router]);

  if ((!hydrated || !ready) && error) return (
    <div role="alert" className="rounded-2xl border border-border p-6 space-y-3">
      <h2 className="font-semibold">Nie udało się wczytać danych</h2>
      <p className="text-sm text-muted-foreground">Sprawdź połączenie z internetem i spróbuj ponownie.</p>
      <button className="rounded-xl bg-primary px-4 py-2 text-primary-foreground" onClick={() => setAttempt(n => n + 1)}>Spróbuj ponownie</button>
    </div>
  );
  // Give the streamed route its own hydration boundary. A suspended page can
  // then resume without replaying hydration of the shell and loading wrapper.
  return (
    <LoadingReveal key={mode} loading={!hydrated || !ready} fallback={<AppLoadingSkeleton />}>
      <React.Suspense fallback={<AppLoadingSkeleton />}>{children}</React.Suspense>
    </LoadingReveal>
  );
}
