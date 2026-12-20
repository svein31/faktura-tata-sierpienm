import { CostIndex,isTrainingDocument } from "@/lib/document-control";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { ApiError, cleanStr } from "@/lib/api";
import { companyWriteAccess } from "@/lib/company-write";
import { periodKeys } from "@/lib/accounting-period";
import { accountingWorkspaceId, type AccountingTask } from "@/lib/accounting-workspace";
import { effectiveDocumentStatus, isAccountingInvoice, monthlySummary } from "@/lib/accountant-summary";
import { recordAuditLog } from "@/lib/audit";

export function accountingPeriodKey(companyId: string, month: unknown) {
  accountingWorkspaceId(companyId, month); // validates the whole month, not a prefix
  return periodKeys([{ companyId, issueDate: `${month}-01` }])[0];
}

export async function accountingReadiness(tx: Prisma.TransactionClient, companyId: string, month: string) {
  const [invoices, expenses, workspace, stocktakings] = await Promise.all([
    tx.invoice.findMany({ where: { sellerCompanyId: companyId, issueDate: { startsWith: `${month}-` } }, select: { id: true, nip:true, issueDate:true, contractorId:true, number: true, issuedAt: true, upoXml: true, type: true, status: true, documentStatus: true, ksef: true, isProforma: true, approvalStatus: true, ksefStatus: true, referenceNumber: true, ksefNumber: true, currency: true, totalNet: true, totalVat: true, totalGross: true } }),
    tx.expense.findMany({ where: { companyId, issueDate: { startsWith: `${month}-` } }, select: { id: true, number: true, nip:true, contractorName:true,contractorNip:true,issueDate:true,workflowStatus: true, ksefRefNumber: true, currency: true, totalNet: true, totalVat: true, totalGross: true } }),
    tx.accountingWorkspace.findUnique({ where: { id: accountingWorkspaceId(companyId, month) }, select: { items: true } }),
    tx.stocktaking.count({ where: { warehouse: { companyId }, countDate: { startsWith: `${month}-` }, status: { in: ["open", "counting"] } } }),
  ]);
  const active = invoices.filter(i=>!isTrainingDocument(i)).map(i => ({ ...i, documentStatus: effectiveDocumentStatus(i) })).filter(i => !i.isProforma && (i.documentStatus || i.status) !== "cancelled");
  const posted = active.filter(isAccountingInvoice);
  const purchases = posted.filter(i => i.type === "purchase");
  const refs = new Set(purchases.map(i => i.ksefNumber).filter(Boolean));
  const uniqueExpenses = expenses.filter(e => !e.ksefRefNumber || !refs.has(e.ksefRefNumber));
  const costs = [...purchases, ...uniqueExpenses], sales = posted.filter(i => i.type === "sale");
  const currencies = [...new Set([...sales, ...costs].map(i => i.currency))].sort();
  const suppliers = new Map((purchases.length?await tx.contractor.findMany({
    where:{companyId,id:{in:[...new Set(purchases.map(p=>p.contractorId))]}},
    select:{id:true,nip:true,name:true}
  }):[]).map(c=>[c.id,c]));
  const seen=new CostIndex<{id:string;party:string;number:string;date:string;reference?:string|null;nip?:string|null}>();
  const duplicates=[];
  for(const d of costs){
    const bill="contractorId" in d;
    const contact=bill?suppliers.get(d.contractorId):null;
    const match=seen.add({id:d.id,date:d.issueDate,party:bill?contact?.name||"":d.contractorName,number:d.number,nip:bill?d.nip||contact?.nip:d.contractorNip||d.nip,reference:bill?d.ksefNumber:d.ksefRefNumber});
    if(match)duplicates.push({id:d.id,label:"Porównaj "+match.number+" i "+d.number,href:bill?"/invoices/"+d.id:"/expenses?expenseId="+d.id});
  }
  const blockers = {
    duplicates:duplicates.length,
    drafts: active.filter(i => i.documentStatus === "draft" || i.status === "draft").length,
    ksef: active.filter(i => ["queued", "sending", "verify_needed", "rejected"].includes(i.ksefStatus || "") || i.documentStatus === "ready" || i.documentStatus === "rejected" || (!!i.referenceNumber && !i.ksefNumber)).length,
    upo: active.filter(i => i.ksefStatus === "accepted" && i.ksefNumber && !i.upoXml).length,
    purchases: purchases.filter(i => i.approvalStatus !== "approved").length,
    expenses: expenses.filter(e => !["verified", "sent_to_accountant"].includes(e.workflowStatus)).length,
    tasks: ((workspace?.items || []) as unknown as AccountingTask[]).filter(i => !i.done).length,
    stocktakings,
  };
  const invoiceItem = (i: { id: string; number: string }) => ({ id: i.id, label: i.number, href: "/invoices/" + i.id });
  const details = {
    duplicates:duplicates.slice(0,10),
    drafts: active.filter(i => i.documentStatus === "draft" || i.status === "draft").slice(0, 10).map(invoiceItem),
    ksef: active.filter(i => ["queued", "sending", "verify_needed", "rejected"].includes(i.ksefStatus || "") || ["ready", "rejected"].includes(i.documentStatus || "") || (!!i.referenceNumber && !i.ksefNumber)).slice(0, 10).map(invoiceItem),
    upo: active.filter(i => i.ksefStatus === "accepted" && i.ksefNumber && !i.upoXml).slice(0, 10).map(invoiceItem),
    purchases: purchases.filter(i => i.approvalStatus !== "approved").slice(0, 10).map(invoiceItem),
    expenses: expenses.filter(e => !["verified", "sent_to_accountant"].includes(e.workflowStatus)).slice(0, 10).map(e => ({ id: e.id, label: e.number, href: "/expenses?expenseId=" + e.id })),
    tasks: ((workspace?.items || []) as unknown as AccountingTask[]).filter(i => !i.done).slice(0, 10).map(i => ({ id: i.id, label: i.title, href: "/accountant?month=" + month })),
    stocktakings: stocktakings ? [{ id: "stocktaking", label: "Sprawdź otwarte remanenty", href: "/warehouse?tab=stocktakings" }] : [],
  };
  const completedChecks = Object.values(blockers).filter(count => count === 0).length;
  return { blockers, details, progress: { completed: completedChecks, total: Object.keys(blockers).length }, canClose: Object.values(blockers).every(n => n === 0), summary: currencies.map(currency => ({ currency, ...monthlySummary(sales, costs, currency) })) };
}

/** Caller supplies the same transaction used for the period mutex, readiness check and immutable event. */
export async function changeAccountingPeriod(tx: Prisma.TransactionClient, actor: { id: string; name?: string | null; email?: string | null }, body: Record<string, unknown>) {
  const { company, role } = await companyWriteAccess(tx, actor.id, body.companyId, "canExport");
  if (!["close", "reopen"].includes(String(body.action))) throw new ApiError(400, "Wybierz zamknięcie lub ponowne otwarcie.");
  if (role !== "owner" && (role !== "accountant" || body.action === "reopen")) throw new ApiError(403, "Okres zamyka właściciel lub księgowość. Ponowne otwarcie wymaga właściciela.");
  const reason = cleanStr(body.reason, 1000, "uzasadnienie");
  if (!reason) throw new ApiError(400, "Podaj uzasadnienie zmiany okresu.");
  const key = accountingPeriodKey(company.id, body.month);
  const current = await tx.accountingPeriod.upsert({ where: { id: key.id }, create: { ...key, operationKey: randomUUID() }, update: { operationKey: randomUUID() } });
  if (current.version !== body.version) throw new ApiError(409, "Stan miesiąca został zmieniony. Odśwież dane.");
  const status = body.action === "close" ? "closed" : "open";
  if (current.status !== (body.action === "close" ? "open" : "closed")) throw new ApiError(409, "Miesiąc nie ma stanu wymaganego dla tej operacji.");
  if (body.action === "close") {
    // Legacy payments update `status`. Freeze the existing document classification before closing,
    // so paying a historically cancelled invoice cannot reintroduce it into the closed register.
    const legacy = await tx.invoice.findMany({ where: { sellerCompanyId: company.id, issueDate: { startsWith: `${key.month}-` }, OR: [{ documentStatus: null }, { documentStatus: { isSet: false } }, { documentStatus: "" }] }, select: { id: true, status: true, version: true } });
    for (const invoice of legacy) await tx.invoice.update({ where: { id: invoice.id }, data: { documentStatus: invoice.status === "cancelled" ? "cancelled" : invoice.status === "draft" ? "draft" : "issued", version: (invoice.version || 1) + 1 } });
  }
  const readiness = await accountingReadiness(tx, company.id, key.month);
  if (body.action === "close" && !readiness.canClose) throw new ApiError(409, "Najpierw zakończ zadania, akceptację kosztów i obsługę faktur oczekujących na rozstrzygnięcie.");
  const period = await tx.accountingPeriod.update({ where: { id: key.id, version: current.version }, data: { status, version: { increment: 1 }, closedAt: status === "closed" ? new Date() : null, closedBy: status === "closed" ? actor.id : null } });
  const event = await tx.accountingPeriodEvent.create({ data: { periodId: key.id, companyId: company.id, userId: actor.id, authorName: actor.name || actor.email || "Użytkownik", action: String(body.action), reason, version: period.version, snapshot: readiness } });
  await recordAuditLog({ client: tx, companyId: company.id, userId: actor.id, userName: actor.name, userEmail: actor.email, action: `accountant.period.${body.action}`, entityType: "accountingPeriod", entityId: key.id, details: { month: key.month, reason, version: period.version, eventId: event.id, snapshot: readiness } });
  return { period, readiness };
}
