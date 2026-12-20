import type { reconcile } from "./reconciliation";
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
