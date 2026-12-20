import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/api";
import { objectId } from "@/lib/company-scope";
import { isAccountingInvoice } from "@/lib/accountant-summary";
import { CostIndex, costApproval, costOrder, normalizeKey } from "@/lib/document-control";
import { isIsoCalendarDate } from "@/lib/nbp";
import { addCalendarDays, warsawDate } from "@/lib/scheduling";

export type Args = Record<string, unknown>;
export function check(ok: unknown, message = "Sprawdź parametry narzędzia."): asserts ok {
  if (!ok) throw new ApiError(400, message);
}
export function fields(a: Args, keys: string[], required = keys) {
  check(Object.keys(a).every((k) => keys.includes(k)) && required.every((k) => Object.hasOwn(a, k)));
}
export function pageOffset(value: unknown) {
  if (value === undefined) return 0;
  check(typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 5000);
  return value;
}
export function phrase(value: unknown) {
  check(typeof value === "string" && value.trim().length && value.length <= 100 && !/[\x00-\x1f]/.test(value));
  return value.trim();
}
function dates(a: Args) {
  const { from, to } = a;
  if (from === undefined && to === undefined) return undefined;
  check(
    typeof from === "string" &&
      typeof to === "string" &&
      isIsoCalendarDate(from) &&
      isIsoCalendarDate(to) &&
      from <= to &&
      Date.parse(to) - Date.parse(from) <= 365 * 86400000,
    "Podaj poprawny zakres dat do 366 dni.",
  );
  return { gte: from, lte: to };
}
export function cents(v: number | null) {
  check(
    typeof v === "number" && Number.isFinite(v) && Number.isSafeInteger(Math.round(v * 100)),
    "Nie można uzgodnić kwot. Sprawdź dokumenty.",
  );
  return Math.round(v * 100);
}
type Item = {
  id: string;
  party: string;
  nip: string | null;
  number: string;
  date: string;
  due: string | null;
  currency: string;
  net: number;
  vat: number;
  gross: number;
  open: number;
  source: string;
  correction: boolean;
  reference?: string | null;
  accepted: boolean;
  original: boolean;
};
export function distinctCosts(items: Item[]) {
  const index = new CostIndex<Item>();
  const rank = (d: Item) => costOrder(d.original, d.accepted);
  const rows: Item[] = [];
  let duplicates = 0;
  for (const d of [...items].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))) {
    if (index.add(d)) {
      duplicates++;
      continue;
    }
    if (d.accepted) rows.push(d);
  }
  return { rows, duplicates };
}
async function documents(companyId: string, purchase: boolean, issueDate?: { gte: string; lte: string }) {
  const take = 5001;
  const invoices = await prisma.invoice.findMany({
    where: { sellerCompanyId: companyId, type: purchase ? "purchase" : "sale", issueDate },
    take,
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
      isCorrection: true,
      currency: true,
      totalNet: true,
      totalVat: true,
      totalGross: true,
      paidAmount: true,
      paymentStatus: true,
      approvalStatus: true,
      costReviewId: true,
      ksef: true,
      ksefNumber: true,
    },
  });
  const expenses = purchase
    ? await prisma.expense.findMany({
        where: { companyId, issueDate },
        take,
        select: {
          id: true,
          number: true,
          issueDate: true,
          dueDate: true,
          contractorName: true,
          contractorNip: true,
          nip: true,
          currency: true,
          totalNet: true,
          totalVat: true,
          totalGross: true,
          paymentStatus: true,
          workflowStatus: true,
          costReviewId: true,
          ksefRefNumber: true,
          isKsefSource: true,
          scanId: true,
        },
      })
    : [];
  check(
    invoices.length + expenses.length < take,
    "Ponad 5000 dokumentów. Wybierz krótszy okres i użyj zestawienia.",
  );
  const ids = [...new Set(invoices.map((i) => i.contractorId).filter(objectId))];
  const contacts = ids.length
    ? await prisma.contractor.findMany({
        where: { companyId, id: { in: ids } },
        select: { id: true, name: true, nip: true },
      })
    : [];
  const names = new Map(contacts.map((c) => [c.id, c]));
  const reviewIds = purchase
    ? [...new Set([...invoices, ...expenses].map((i) => i.costReviewId).filter(objectId))]
    : [];
  const decisions = reviewIds.length
    ? await prisma.costReview.findMany({
        where: { companyId, id: { in: reviewIds } },
        select: { id: true, documentId: true, documentType: true, status: true },
      })
    : [];
  const approval = costApproval(new Map(decisions.map((d) => [d.id, d])));
  const rows: Item[] = [];
  for (const i of invoices) {
    if (
      !isAccountingInvoice(i) ||
      i.documentStatus === "ready" ||
      i.status === "draft" ||
      i.status === "cancelled"
    )
      continue;
    const accepted =
      !purchase ||
      approval(
        i.id,
        i.costReviewId,
        "invoice",
        i.approvalStatus === "approved",
        i.approvalStatus === "rejected",
      ) === "accepted";
    const contact = names.get(i.contractorId),
      meta = i.ksef as { number?: unknown } | null;
    const reference = i.ksefNumber || (typeof meta?.number === "string" ? meta.number : null);
    const gross = cents(i.totalGross);
    const paid = i.status === "paid" || i.paymentStatus === "paid" ? gross : cents(i.paidAmount ?? 0);
    rows.push({
      id: i.id,
      number: i.number,
      party: contact?.name || "",
      nip: i.nip || contact?.nip || null,
      date: i.issueDate,
      due: i.dueDate,
      currency: i.currency,
      net: cents(i.totalNet),
      vat: cents(i.totalVat),
      gross,
      open: Math.max(0, gross - paid),
      source: reference ? "KSeF" : "Faktura",
      correction: !!i.isCorrection,
      reference,
      accepted,
      original: !!reference,
    });
  }
  for (const e of expenses) {
    const original = !e.scanId && !!(e.ksefRefNumber || e.isKsefSource);
    rows.push({
      id: e.id,
      party: e.contractorName,
      nip: e.contractorNip || e.nip,
      number: e.number,
      date: e.issueDate,
      due: e.dueDate,
      currency: e.currency,
      net: cents(e.totalNet),
      vat: cents(e.totalVat),
      gross: cents(e.totalGross),
      open: e.paymentStatus === "paid" ? 0 : Math.max(0, cents(e.totalGross)),
      source: original ? "KSeF" : e.scanId ? "OCR" : "Wydatek",
      reference: e.ksefRefNumber,
      accepted:
        approval(
          e.id,
          e.costReviewId,
          "expense",
          ["verified", "sent_to_accountant"].includes(e.workflowStatus),
        ) === "accepted",
      original,
      correction: false,
    });
  }
  return purchase ? distinctCosts(rows) : { rows, duplicates: 0 };
}
const overdue = (r: Item, today: string) => r.open > 0 && !!r.due && isIsoCalendarDate(r.due) && r.due < today;
function sum(rows: Item[], value: (d: Item) => number) {
  let total = 0;
  for (const row of rows) {
    total += value(row);
    check(Number.isSafeInteger(total), "Przekroczono limit sumowania. Skróć okres.");
  }
  return total / 100;
}
export function totals(rows: Item[], today: string) {
  return Array.from(new Set(rows.map((r) => r.currency)))
    .sort()
    .map((currency) => {
      const docs = rows.filter((r) => r.currency === currency);
      return {
        currency,
        count: docs.length,
        net: sum(docs, (r) => r.net),
        vat: sum(docs, (r) => r.vat),
        gross: sum(docs, (r) => r.gross),
        unpaid: sum(docs, (r) => r.open),
        overdue: sum(docs, (r) => (overdue(r, today) ? r.open : 0)),
        correctionsToCheck: docs.filter((r) => r.correction).length,
      };
    });
}
export async function report(name: string, a: Args, ids: string[], today = warsawDate()) {
  const range = dates(a);
  const note =
    "Według dat wystawienia i zapisanych płatności, bez synchronizacji z bankiem. Sprawdź wpływ korekt. Kwoty nie są deklaracją ani saldem konta.";
  if (name === "get_sales_summary" || name === "get_expense_summary") {
    check(range);
    const all: Item[] = [];
    const companies = [];
    for (const companyId of ids) {
      const { rows, duplicates } = await documents(companyId, name === "get_expense_summary", range);
      all.push(...rows);
      companies.push({ companyId, totals: totals(rows, today), omittedDuplicates: duplicates });
    }
    return { period: range, asOf: today, companies, combined: totals(all, today), note };
  }
  const companyId = ids[0];
  if (name === "get_cashflow") {
    const days = a.days;
    check(typeof days === "number" && Number.isInteger(days) && days >= 1 && days <= 90);
    const end = addCalendarDays(today, days - 1);
    const result = [];
    for (const purchase of [false, true]) {
      const { rows, duplicates } = await documents(companyId, purchase);
      const open = rows.filter((r) => r.open > 0);
      const amounts = (subset: Item[]) =>
        totals(subset, today).map(({ currency, unpaid }) => ({ currency, amount: unpaid }));
      result.push({
        direction: purchase ? "expenses" : "income",
        overdue: amounts(open.filter((r) => overdue(r, today))),
        dueInPeriod: amounts(
          open.filter((r) => r.due && isIsoCalendarDate(r.due) && r.due >= today && r.due <= end),
        ),
        unknownDate: amounts(open.filter((r) => !r.due || !isIsoCalendarDate(r.due))),
        omittedDuplicates: duplicates,
      });
    }
    return { companyId, from: today, to: end, result, note };
  }
  const kind = a.kind === undefined ? "sale" : a.kind,
    payment = a.payment === undefined ? "all" : a.payment,
    offset = pageOffset(a.offset);
  check(
    (kind === "sale" || kind === "purchase") && ["all", "unpaid", "paid", "overdue"].some((p) => p === payment),
  );
  const q = a.query === undefined ? "" : normalizeKey(phrase(a.query));
  const { rows, duplicates } = await documents(companyId, kind === "purchase", range);
  const hits = rows
    .filter(
      (r) =>
        (!q || [r.number, r.party, r.nip].some((v) => normalizeKey(v).includes(q))) &&
        (payment === "all" ||
          (payment === "overdue" ? overdue(r, today) : payment === "paid" ? r.open === 0 : r.open > 0)),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  return {
    companyId,
    kind,
    asOf: today,
    count: hits.length,
    totals: totals(hits, today),
    omittedDuplicates: duplicates,
    nextOffset: hits.length > offset + 25 ? offset + 25 : null,
    items: hits.slice(offset, offset + 25).map((r) => ({
      number: r.number,
      contractor: r.party,
      date: r.date,
      due: r.due,
      currency: r.currency,
      net: r.net / 100,
      vat: r.vat / 100,
      gross: r.gross / 100,
      unpaid: r.open / 100,
      overdue: overdue(r, today),
      correction: r.correction,
      source: r.source,
    })),
    note,
  };
}
