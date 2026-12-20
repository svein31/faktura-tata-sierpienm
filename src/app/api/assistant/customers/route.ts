import { getSessionUser } from "@/lib/auth";
import { companyAccess } from "@/lib/company-write";
import { prisma } from "@/lib/db";
import { ApiError, handleApiError, json } from "@/lib/api";
import { isAccountingInvoice } from "@/lib/accountant-summary";
import { allProjectDetails } from "@/lib/projects";
import { customers, paymentDelay, type Segment } from "@/lib/assistant/decision";
import { warsawDate } from "@/lib/scheduling";
import { catalogWhere } from "@/lib/company-scope";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const { company } = await companyAccess(
      prisma,
      user.id,
      new URL(req.url).searchParams.get("companyId"),
      "canExport",
    );
    const companyId = company.id;
    let payments = true;
    try {
      await companyAccess(prisma, user.id, companyId, "canRecordPayments");
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 403) throw e;
      payments = false;
    }
    const projects = await allProjectDetails(prisma, companyId);
    const assigned = new Set(
      projects.flatMap((p) => p.entries.flatMap((e) => (e.kind === "invoice" && e.sourceId ? [e.sourceId] : []))),
    );
    const invoices = await prisma.invoice.findMany({
      where: { sellerCompanyId: companyId, type: "sale", currency: "PLN" },
      take: 10001,
      select: {
        id: true,
        contractorId: true,
        dueDate: true,
        totalNet: true,
        totalGross: true,
        type: true,
        documentStatus: true,
        status: true,
        issuedAt: true,
        currency: true,
        ksef: true,
        isProforma: true,
      },
    });
    if (invoices.length > 10000) throw new ApiError(413, "Ranking obejmuje do 10 000 faktur w PLN.");
    const docs = invoices.filter(
      (d) => isAccountingInvoice(d) && d.status !== "draft" && d.documentStatus !== "ready",
    );
    const sales = new Map(docs.map((i) => [i.id, i]));
    const firms = await prisma.contractor.findMany({
      where: {
        ...catalogWhere(company.userId, [companyId]),
        id: { in: [...new Set(docs.map((i) => i.contractorId))] },
      },
      select: { id: true, name: true },
    });
    const names = new Map(firms.map((c) => [c.id, c.name]));
    const dates =
      payments && docs.length
        ? await prisma.paymentRecord.groupBy({
            by: ["invoiceId"],
            where: { invoiceId: { in: docs.map((d) => d.id) } },
            _max: { paidAt: true },
            _sum: { amount: true },
          })
        : [];
    const paid = new Map(dates.map((p) => [p.invoiceId, p]));
    const parts: Segment[] = [];
    let omitted = 0;
    for (const p of projects) {
      const rows = p.entries.filter((e) => e.amount?.category === "revenue");
      const clients = new Set(rows.map((r) => sales.get(r.sourceId!)?.contractorId));
      const id = [...clients][0];
      const pln = p.summary.find((r) => r.currency === "PLN");
      if (!pln || !id || clients.size !== 1 || !names.has(id) || p.summary.length !== 1) {
        omitted++;
        continue;
      }
      const delays = rows.flatMap((r) => {
        const doc = sales.get(r.sourceId!)!,
          pay = paid.get(doc.id);
        if (
          !pay?._max.paidAt ||
          !doc.totalGross ||
          doc.totalGross < 0 ||
          Math.round((pay._sum.amount || 0) * 100) !== Math.round(doc.totalGross * 100)
        )
          return [];
        const days = paymentDelay(doc.dueDate, warsawDate(pay._max.paidAt));
        return days === null ? [] : [days];
      });
      parts.push({
        id,
        name: names.get(id)!,
        cost: pln.totalCost,
        revenue: pln.revenue,
        minutes: pln.minutes,
        delays,
        incomplete: p.entries.some((e) => !!e.reason) || !pln.totalCost,
      });
    }
    let standalone = 0;
    for (const d of docs) {
      if (assigned.has(d.id) || !names.has(d.contractorId) || d.totalNet === null) continue;
      const payment = paid.get(d.id);
      const delay =
        payment?._max.paidAt &&
        d.totalGross &&
        d.totalGross > 0 &&
        Math.round(d.totalGross * 100) === Math.round((payment._sum.amount || 0) * 100)
          ? paymentDelay(d.dueDate, warsawDate(payment._max.paidAt))
          : null;
      parts.push({
        id: d.contractorId,
        name: names.get(d.contractorId)!,
        revenue: d.totalNet,
        cost: 0,
        minutes: 0,
        delays: delay === null ? [] : [delay],
        incomplete: true,
      });
      standalone++;
    }
    return json({
      clients: customers(parts),
      omitted,
      limited: false,
      projects: parts.length - standalone,
      standalone,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
