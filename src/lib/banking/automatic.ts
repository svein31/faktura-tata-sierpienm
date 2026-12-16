import type { reconcile } from "./reconciliation";
import { requireCron } from "../cron";
import { companyAccess } from "../company-write";
import { prisma } from "../db";
import { activeFeed } from "./consent";
import { readBankFeed } from "./feed";
import { ApiError } from "../api";
import { objectId } from "../company-scope";
export function exactReceipts(rows: ReturnType<typeof reconcile>) {
  return rows.flatMap((t) => {
    if (
      !t.externalReference ||
      !t.accountIban ||
      t.amount <= 0 ||
      t.reversal ||
      t.ambiguous ||
      t.confidence !== "exact" ||
      !t.matchedInvoiceId ||
      !t.matchedDocumentRevision ||
      t.candidates.length !== 1 ||
      !t.candidates[0].signals.includes("nip") ||
      !t.candidates[0].signals.includes("number") ||
      !t.candidates[0].signals.includes("amount")
    )
      return [];
    if (
      rows.some(
        (x) =>
          x !== t &&
          (x.externalReference === t.externalReference || x.candidates.some((c) => c.id === t.matchedInvoiceId)),
      )
    )
      return [];
    return [
      {
        transactionId: t.id,
        documentId: t.matchedInvoiceId,
        documentRevision: t.matchedDocumentRevision,
        amount: t.amount,
        kind: "invoice",
      },
    ];
  });
}
export async function scheduledFeed(req: Request) {
  if (!req.headers.has("x-fp-sync")) return;
  requireCron(req);
  const companyId = req.headers.get("x-fp-sync");
  if (!objectId(companyId)) throw new ApiError(400, "Nieznana firma.");
  const config = process.env.BANK_STATEMENT_FEEDS,
    feed = await activeFeed(companyId, config);
  const id = feed && JSON.parse(config!)[companyId]?.syncOwnerId;
  if (
    !feed ||
    !objectId(id) ||
    (await companyAccess(prisma, id, companyId, "canRecordPayments")).company.userId !== id
  )
    throw new ApiError(403, "Automatyczny import jest wyłączony.");
  const user = await prisma.user.findUniqueOrThrow({
    where: { id },
    select: { id: true, role: true, name: true, email: true },
  });
  const company = await prisma.companyProfile.findUniqueOrThrow({
    where: { id: companyId },
    select: { bankAccount: true },
  });
  const accounts = await prisma.companyBankAccount.findMany({
    where: { companyId },
    select: { accountNumber: true },
  });
  const content = await readBankFeed(feed, [...accounts.map((a) => a.accountNumber), company.bankAccount || ""]);
  const body: Record<string, unknown> = {
    companyId,
    content,
    format: "camt053",
    filename: "Automatyczny wyciąg",
    applyPayments: true,
    reviewMode: true,
  };
  return { user, body, reviewOnly: "provider" in feed };
}
