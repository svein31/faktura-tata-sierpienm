import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { CostIndex, isTrainingDocument } from "../document-control";
import { isAccountingInvoice } from "../accountant-summary";
import { moneyCents } from "./allocation";
import { catalogWhere } from "../company-scope";
import { ApiError } from "../api";

const digest = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const accountKey = (s: string) =>
  s
    .toUpperCase()
    .replace(/\s/g, "")
    .replace(/^PL(?=\d{26}$)/, "");
export async function payables(tx: Prisma.TransactionClient, companyId: string, owner: string) {
  const take = 5001;
  const [invoices, costs, accounts] = await Promise.all([
    tx.invoice.findMany({
      where: { sellerCompanyId: companyId, type: "purchase" },
      select: {
        id: true,
        number: true,
        issueDate: true,
        dueDate: true,
        type: true,
        contractorId: true,
        nip: true,
        status: true,
        documentStatus: true,
        issuedAt: true,
        isProforma: true,
        approvalStatus: true,
        isCorrection: true,
        isSplitPayment: true,
        ksef: true,
        ksefNumber: true,
        costReviewId: true,
        totalGross: true,
        totalNet: true,
        totalVat: true,
        paidAmount: true,
        paymentStatus: true,
        currency: true,
        version: true,
        documentKind: true,
      },
      take,
    }),
    tx.expense.findMany({
      where: { companyId },
      select: {
        id: true,
        number: true,
        issueDate: true,
        dueDate: true,
        contractorName: true,
        contractorNip: true,
        nip: true,
        ksefRefNumber: true,
        workflowStatus: true,
        costReviewId: true,
        totalGross: true,
        totalNet: true,
        totalVat: true,
        paymentStatus: true,
        currency: true,
        updatedAt: true,
      },
      take,
    }),
    tx.companyBankAccount.findMany({
      where: { companyId },
      select: { id: true, accountName: true, accountNumber: true },
    }),
  ]);
  if (invoices.length >= take || costs.length >= take)
    throw new ApiError(
      413,
      "Rejestr przekracza zakres bezpiecznej kontroli duplikatów. Przygotuj przelewy w banku.",
    );
  const contacts = await tx.contractor.findMany({
    where: { ...catalogWhere(owner, [companyId]), id: { in: [...new Set(invoices.map((i) => i.contractorId))] } },
    select: { id: true, name: true, iban: true, nip: true },
  });
  const parties = new Map(contacts.map((c) => [c.id, c]));
  const reviewIds = [...invoices, ...costs].flatMap((d) => (d.costReviewId ? [d.costReviewId] : []));
  const reviews = new Map(
    (reviewIds.length
      ? await tx.costReview.findMany({
          where: { companyId, id: { in: reviewIds } },
          select: { id: true, status: true, documentId: true, documentType: true, snapshot: true },
        })
      : []
    ).map((r) => [r.id, r]),
  );
  const seen = new CostIndex<{
    id: string;
    date: string;
    party: string;
    number: string;
    nip?: string | null;
    reference?: string | null;
  }>();
  const blocked = new Set<string>();
  const candidates = [];
  for (const d of [...invoices, ...costs]) {
    const invoice = "contractorId" in d;
    if (
      invoice &&
      (isTrainingDocument(d) || !isAccountingInvoice(d) || d.status === "draft" || d.documentStatus === "ready")
    )
      continue;
    const kind = invoice ? "invoice" : "expense",
      contact = invoice ? parties.get(d.contractorId) : null;
    const recipient = invoice ? contact?.name || "" : d.contractorName;
    const key = kind + d.id;
    const meta = invoice ? (d.ksef as { number?: unknown } | null) : null;
    const prior = seen.add({
      id: key,
      party: recipient,
      nip: invoice ? d.nip || contact?.nip : d.contractorNip || d.nip,
      date: d.issueDate,
      number: d.number,
      reference: invoice
        ? d.ksefNumber || (typeof meta?.number === "string" ? meta.number : null)
        : d.ksefRefNumber,
    });
    if (prior) {
      blocked.add(prior.id);
      blocked.add(key);
    }
    if (
      !["unpaid", "partially_paid", "overdue"].includes(d.paymentStatus || "") ||
      !recipient.trim() ||
      !d.number.trim()
    )
      continue;
    if (
      invoice
        ? d.approvalStatus !== "approved" ||
          d.isCorrection ||
          d.isSplitPayment ||
          d.status === "paid" ||
          (d.nip && contact?.nip && accountKey(d.nip) !== accountKey(contact.nip)) ||
          ["proforma", "advance_final"].includes(d.documentKind || "")
        : !["verified", "sent_to_accountant"].includes(d.workflowStatus) || d.paymentStatus !== "unpaid"
    )
      continue;
    if (d.costReviewId) {
      const r = reviews.get(d.costReviewId);
      const snap = r?.snapshot as Record<string, unknown> | null;
      if (
        !r ||
        r.status !== "approved" ||
        r.documentId !== d.id ||
        r.documentType !== kind ||
        !snap ||
        (["number", "issueDate", "currency", "totalNet", "totalGross", "totalVat"] as const).some(
          (k) => snap[k] !== d[k],
        )
      )
        continue;
    }
    let amount: number;
    try {
      const paid = moneyCents(invoice ? (d.paidAmount ?? 0) : 0);
      if (paid < 0 || !d.totalGross) continue;
      amount = (moneyCents(d.totalGross) - paid) / 100;
    } catch {
      continue;
    }
    if (amount <= 0 || amount >= 100000000) continue;
    candidates.push({
      kind,
      id: d.id,
      number: d.number,
      currency: d.currency,
      recipient,
      iban: contact?.iban || "",
      amount,
      due: d.dueDate || d.issueDate,
      revision: invoice ? d.version : d.updatedAt,
    });
  }
  const safe = candidates
    .filter((r) => !blocked.has(r.kind + r.id))
    .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
  const page = safe.slice(0, 100);
  const logs = page.length
    ? await tx.auditLog.findMany({
        where: { companyId, action: "transfer_file_item", documentId: { in: page.map((r) => r.id) } },
        select: { documentId: true, id: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      })
    : [];
  const rows = page.map((r) => {
    const last = logs.find((l) => l.documentId === r.id);
    return { ...r, previous: last?.createdAt.toISOString(), original: r.iban, stamp: digest([r, last?.id]) };
  });
  return {
    rows,
    accounts: accounts.map((a) => ({ ...a, stamp: digest(a) })),
    truncated: safe.length > 100,
    duplicates: blocked.size,
  };
}
