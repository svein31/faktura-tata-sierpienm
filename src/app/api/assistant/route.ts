import { costApproval } from "@/lib/document-control";
import { DEFAULT_INVOICE_PATTERN } from "@/lib/invoice-numbering";
import { signals } from "@/lib/assistant/flows";
import { aiSettings, aiContext, explain } from "@/lib/assistant/explain";
import { rateLimitSubject } from "@/lib/rate-limit";
import { readJson } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, handleApiError, json } from "@/lib/api";
import { companyAccess } from "@/lib/company-write";
import { bankTransactionScope } from "@/lib/banking/scope";
import { PENDING_BANK_STATUSES } from "@/lib/banking/allocation";
import { isAccountingInvoice } from "@/lib/accountant-summary";
import { addCalendarDays, warsawDate } from "@/lib/scheduling";
import { inspect, type Bill } from "@/lib/assistant/analysis";
import { objectId } from "@/lib/company-scope";
export const runtime = "nodejs";
export async function GET(req: Request) {
  return run(req, false);
}
export async function POST(req: Request) {
  return run(req, true);
}
async function run(req: Request, ask: boolean) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const {
      company: { id: companyId, userId: owner },
    } = await companyAccess(prisma, user.id, new URL(req.url).searchParams.get("companyId"), "canExport");
    const model = owner === user.id ? aiSettings(companyId, user.id) : undefined;
    let question = "";
    if (ask) {
      if (!model) throw new ApiError(403, "Firma nie ma włączonych odpowiedzi AI.");
      const body = await readJson(req);
      if (
        body.confirm !== true ||
        typeof body.question !== "string" ||
        !body.question.trim() ||
        body.question.length > 300
      )
        throw new ApiError(400, "Potwierdź zakres pytania.");
      question = body.question.trim();
      if (
        !(await rateLimitSubject(user.id + ":" + companyId, { max: 12, windowMs: 3600000 }, "assistant-model"))
          .allowed
      )
        throw new ApiError(429, "Limit 12 zapytań na godzinę.");
    }
    let banking = true;
    try {
      await companyAccess(prisma, user.id, companyId, "canRecordPayments");
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 403) throw e;
      banking = false;
    }
    const today = warsawDate(),
      since = addCalendarDays(today, -365),
      take = 2001;
    const [invoices, expenses, transfers, periods] = await Promise.all([
      prisma.invoice.findMany({
        where: { sellerCompanyId: companyId, issueDate: { gte: since, lte: today } },
        orderBy: [{ issueDate: "desc" }, { id: "desc" }],
        take,
        select: {
          id: true,
          number: true,
          issueDate: true,
          dueDate: true,
          status: true,
          documentStatus: true,
          approvalStatus: true,
          ksef: true,
          nip: true,
          costReviewId: true,
          isProforma: true,
          issuedAt: true,
          isCorrection: true,
          type: true,
          contractorId: true,
          currency: true,
          totalGross: true,
          paidAmount: true,
          paymentStatus: true,
          ksefNumber: true,
          createdAt: true,
        },
      }),
      prisma.expense.findMany({
        where: { companyId, issueDate: { gte: since, lte: today } },
        orderBy: [{ issueDate: "desc" }, { id: "desc" }],
        take,
        select: {
          id: true,
          number: true,
          issueDate: true,
          dueDate: true,
          workflowStatus: true,
          contractorNip: true,
          nip: true,
          costReviewId: true,
          scanId: true,
          isKsefSource: true,
          contractorName: true,
          currency: true,
          totalGross: true,
          paymentStatus: true,
          ksefRefNumber: true,
          category: true,
          createdAt: true,
        },
      }),
      banking
        ? prisma.bankTransaction.findMany({
            where: {
              ...(await bankTransactionScope(prisma, companyId)),
              bookingDate: { gte: since, lte: today },
              matchStatus: { in: [...PENDING_BANK_STATUSES, "matched", "manual"] },
            },
            orderBy: [{ bookingDate: "desc" }, { id: "desc" }],
            take,
            select: {
              id: true,
              bookingDate: true,
              amount: true,
              currency: true,
              counterpartyName: true,
              counterpartyIban: true,
              matchStatus: true,
              matchSignals: true,
            },
          })
        : [],
      prisma.accountingPeriod.findMany({
        where: { companyId, month: { gte: since.slice(0, 7) }, status: "closed" },
        select: { month: true, closedAt: true },
      }),
    ]);
    const names = await prisma.contractor.findMany({
      where: { companyId, id: { in: [...new Set(invoices.map((i) => i.contractorId).filter(objectId))] } },
      select: { id: true, name: true, nip: true },
    });
    const parties = new Map(names.map((row) => [row.id, row]));
    const late = (date: string, created: Date) =>
      periods.some((p) => p.month === date.slice(0, 7) && p.closedAt && created > p.closedAt);
    const idsToReview = [...new Set([...invoices, ...expenses].map((d) => d.costReviewId).filter(objectId))];
    const decisions = idsToReview.length
      ? await prisma.costReview.findMany({
          where: { companyId, id: { in: idsToReview } },
          select: { id: true, status: true, documentId: true, documentType: true },
        })
      : [];
    const approval = costApproval(new Map(decisions.map((d) => [d.id, d])));
    const bills: Bill[] = invoices
      .filter(
        (i) => isAccountingInvoice(i) && !i.isCorrection && i.status !== "draft" && i.documentStatus !== "ready",
      )
      .map((i) => {
        const meta = i.ksef as { number?: unknown } | null;
        const state =
          i.type === "sale"
            ? "accepted"
            : approval(
                i.id,
                i.costReviewId,
                "invoice",
                i.approvalStatus === "approved",
                i.approvalStatus === "rejected",
              );
        return {
          id: i.id,
          number: i.number,
          kind: i.type === "sale" ? "sale" : "purchase",
          clientId: i.contractorId,
          party: parties.get(i.contractorId)?.name || "",
          nip: i.nip || parties.get(i.contractorId)?.nip,
          date: i.issueDate,
          due: i.dueDate,
          currency: i.currency,
          gross: i.totalGross || 0,
          paid: i.status === "paid" || i.paymentStatus === "paid" ? i.totalGross || 0 : i.paidAmount || 0,
          reference: i.ksefNumber || (typeof meta?.number === "string" ? meta.number : null),
          review: state === "pending",
          rejected: state === "rejected",
          late: late(i.issueDate, i.createdAt),
        };
      });
    for (const e of expenses) {
      const state = approval(
        e.id,
        e.costReviewId,
        "expense",
        ["verified", "sent_to_accountant"].includes(e.workflowStatus),
      );
      bills.push({
        id: e.id,
        number: e.number,
        kind: "expense",
        party: e.contractorName,
        nip: e.contractorNip || e.nip,
        date: e.issueDate,
        due: e.dueDate,
        currency: e.currency,
        gross: e.totalGross,
        paid: e.paymentStatus === "paid" ? e.totalGross : 0,
        reference: e.ksefRefNumber,
        ksefSource: !e.scanId && Boolean(e.isKsefSource || e.ksefRefNumber),
        review: state === "pending",
        rejected: state === "rejected",
        category: e.category,
        late: late(e.issueDate, e.createdAt),
      });
    }
    if (banking) {
      const ids = bills.filter((b) => b.kind === "sale" && b.paid === b.gross && b.gross > 0).map((b) => b.id);
      if (ids.length) {
        const payments = await prisma.paymentRecord.groupBy({
          by: ["invoiceId"],
          where: { invoiceId: { in: ids } },
          _max: { paidAt: true },
          _sum: { amount: true },
        });
        const dates = new Map(payments.map((p) => [p.invoiceId, p]));
        for (const bill of bills) {
          const p = dates.get(bill.id);
          if (
            bill.kind === "sale" &&
            p?._max.paidAt &&
            Math.round((p._sum.amount ?? 0) * 100) === Math.round(bill.gross * 100)
          )
            bill.settledAt = warsawDate(p._max.paidAt);
        }
      }
    }
    const report = inspect(
      bills,
      transfers
        .filter((t) => !t.matchSignals.includes("reversal") && t.matchStatus !== "partially_matched")
        .map((t) => ({
          id: t.id,
          date: t.bookingDate,
          amount: t.amount,
          currency: t.currency,
          iban: t.counterpartyIban,
          party: t.counterpartyName || "",
          pending: PENDING_BANK_STATUSES.includes(t.matchStatus),
        })),
      today,
      (
        await prisma.companyProfile.findUnique({
          where: { id: companyId },
          select: { invoiceNumberPattern: true },
        })
      )?.invoiceNumberPattern || DEFAULT_INVOICE_PATTERN,
    );
    // Keep urgent notifications visible even when the response reaches its display limit.
    const rank = { Termin: 0, Księgowość: 1, Kontrola: 2, "Brak dokumentu": 3, Koszty: 4 };
    report.tips.sort(
      (a, b) => (a.signal === "account" ? -1 : rank[a.kind]) - (b.signal === "account" ? -1 : rank[b.kind]),
    );
    const limited = [invoices, expenses, transfers].some((rows) => rows.length === take);
    if (ask && model) {
      const result = await explain(model, question, aiContext(report, today, limited));
      const current = await companyAccess(prisma, user.id, companyId, "canExport");
      if (current.company.userId !== user.id) throw new ApiError(403, "Zmieniono właściciela.");
      return json({ result });
    }
    return json({
      aiEnabled: !!model,
      signals: owner === user.id ? signals(bills, report.tips) : undefined,
      ...report,
      today,
      since,
      banking,
      limited,
      total: report.tips.length,
      tips: report.tips.slice(0, 300),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
