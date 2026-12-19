import { getSessionUser } from "@/lib/auth";
import { companyAccess } from "@/lib/company-write";
import { prisma } from "@/lib/db";
import { ApiError, handleApiError, json } from "@/lib/api";
import { projectDetails } from "@/lib/projects";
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
    const list = await prisma.project.findMany({
      where: { companyId },
      select: { id: true },
      orderBy: { updatedAt: "desc" },
      take: 31,
    });
    const projects = [];
    for (let i = 0; i < Math.min(30, list.length); i += 5) {
      projects.push(
        ...(await Promise.all(
          list.slice(i, Math.min(i + 5, 30)).map((p) => projectDetails(prisma, companyId, p.id)),
        )),
      );
    }
    const ids = projects.flatMap((p) =>
      p.entries.flatMap((e) => (e.amount?.category === "revenue" && e.sourceId ? [e.sourceId] : [])),
    );
    const docs = await prisma.invoice.findMany({
      where: { sellerCompanyId: companyId, id: { in: ids }, type: "sale" },
      select: { id: true, contractorId: true, dueDate: true, totalGross: true, currency: true },
    });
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
    return json({ clients: customers(parts), omitted, limited: list.length > 30, projects: parts.length });
  } catch (e) {
    return handleApiError(e);
  }
}
