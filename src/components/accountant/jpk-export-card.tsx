"use client";
import Link from "next/link";
import { ArrowRight, FileCheck2 } from "lucide-react";
import { Card } from "@/components/ui/card";

export function JpkExportCard({ currentMonth }: { currentMonth: string }) {
  return <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
    <div className="flex items-start gap-3">
      <FileCheck2 className="mt-1 shrink-0 text-primary" size={20} />
      <div>
        <h3 className="font-semibold">Rozliczenie VAT i JPK</h3>
        <p className="mt-1 text-sm text-muted-foreground">Sprawdź rejestry, kwoty deklaracji i dokumenty wymagające uwagi.</p>
      </div>
    </div>
    <Link href={"/jpk?month=" + encodeURIComponent(currentMonth)} className="inline-flex items-center gap-2 text-sm font-medium text-primary">
      Rozlicz {currentMonth}<ArrowRight size={16} />
    </Link>
  </Card>;
}
