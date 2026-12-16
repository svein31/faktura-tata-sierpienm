import type { Prisma } from "@prisma/client";
import { ApiError } from "../api";
import { projectSource, invoiceSelect, expenseSelect, materialSelect } from "../projects";
import { projectSummary, type ProjectAmount } from "../project-summary";
import { isAccountingInvoice } from "../accountant-summary";
import { round2 } from "../format";
import { rankClients } from "./decisions";
export async function clientReport(tx: Prisma.TransactionClient, companyId: string) {
  const [sales, entries] = await Promise.all([
    tx.invoice.findMany({
      where: { sellerCompanyId: companyId, type: "sale" },
      take: 5001,
      select: {
        ...invoiceSelect,
        contractorId: true,
        isCorrection: true,
        dueDate: true,
        paymentStatus: true,
        payments: { orderBy: { paidAt: "desc" }, take: 1, select: { paidAt: true } },
      },
    }),
    tx.projectEntry.findMany({ where: { companyId }, take: 10001 }),
  ]);
  if (sales.length > 5000 || entries.length > 10000)
    throw new ApiError(
      422,
      "Raport obejmuje maksymalnie 5000 faktur i 10 000 wpisów. Zatrzymano obliczenie, by nie pominąć danych.",
    );
  const valid = sales.filter(
    (s) => isAccountingInvoice(s) && s.status !== "draft" && s.documentStatus !== "ready",
  );
  const byId = new Map(valid.map((s) => [s.id, s]));
  const ids = (kind: string) => entries.filter((e) => e.kind === kind && e.sourceId).map((e) => e.sourceId!);
  const [names, projects, invoices, expenses, materials] = await Promise.all([
    tx.contractor.findMany({
      where: {
        companyId,
        id: { in: [...new Set(valid.map((s) => s.contractorId).filter((id) => /^[a-f0-9]{24}$/i.test(id)))] },
      },
      select: { id: true, name: true },
    }),
    tx.project.findMany({
      where: { companyId, id: { in: [...new Set(entries.map((e) => e.projectId))] } },
      select: { id: true, materialBasis: true },
    }),
    tx.invoice.findMany({
      where: { sellerCompanyId: companyId, id: { in: ids("invoice") } },
      select: invoiceSelect,
    }),
    tx.expense.findMany({ where: { companyId, id: { in: ids("expense") } }, select: expenseSelect }),
    tx.stockDocument.findMany({
      where: { warehouse: { companyId }, id: { in: ids("material") } },
      select: materialSelect,
    }),
  ]);
  const sources = {
    invoices: new Map(invoices.map((i) => [i.id, i])),
    expenses: new Map(expenses.map((i) => [i.id, i])),
    materials: new Map(materials.map((i) => [i.id, i])),
  };
  const basis = new Map(projects.map((p) => [p.id, p.materialBasis]));
  const groups = new Map<string, { clients: string[]; amounts: ProjectAmount[]; missing: boolean }>(),
    linked = new Set<string>(),
    seen = new Set<string>();
  for (const e of entries) {
    const p = groups.get(e.projectId) ?? {
      clients: [] as string[],
      amounts: [] as ProjectAmount[],
      missing: !basis.has(e.projectId),
    };
    groups.set(e.projectId, p);
    if (e.kind === "time") {
      if (!e.minutes || e.hourlyCost == null || !e.currency) {
        p.missing = true;
        continue;
      }
      p.amounts.push({
        category: "time",
        currency: e.currency,
        minutes: e.minutes,
        amount: round2((e.minutes / 60) * e.hourlyCost),
      });
      continue;
    }
    const source = await projectSource(tx, companyId, e.kind, e.sourceId!, sources);
    const sale = e.kind === "invoice" && byId.get(e.sourceId!);
    if (sale && sale.contractorId) {
      p.clients.push(sale.contractorId);
      linked.add(sale.id);
    }
    if (
      !source.amount ||
      (source.amount.category === "revenue" && !sale) ||
      (source.identity && seen.has(source.identity))
    ) {
      p.missing = true;
      continue;
    }
    if (source.identity) seen.add(source.identity);
    p.amounts.push({ ...source.amount, materialPurchase: e.materialPurchase });
  }
  return rankClients(
    valid,
    [...groups].map(([id, p]) => ({
      ...p,
      totals: projectSummary(p.amounts, basis.get(id) === "consumption" ? "consumption" : "documents"),
    })),
    linked,
    new Map(names.map((n) => [n.id, n.name])),
  );
}
