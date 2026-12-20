import { isTrainingDocument } from "@/lib/document-control";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { getApiSessionUser } from "@/lib/auth";
import { requireRecentAuth } from "@/lib/security-policy";
import { requireCompanyAccess } from "@/lib/permissions";
import { catalogWhere, objectId } from "@/lib/company-scope";
import { ApiError, handleApiError, json, readJson } from "@/lib/api";
import { invoiceToDto, contractorToDto, expenseToDto } from "@/lib/dto";
import { isAccountingInvoice } from "@/lib/accountant-summary";
import { parsePeriod, settleVat } from "@/lib/tax/vat-settlement";
import { vatXml } from "@/lib/tax/vat-xml";
import { recordAuditLog } from "@/lib/audit";

export const runtime = "nodejs";
const limit = 10000;
export async function POST(req: Request) {
  try {
    const user = await getApiSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się ponownie.");
    const body = await readJson(req);
    const { companyId, action } = body;
    if (!objectId(companyId) || (action !== "preview" && action !== "export")) throw new ApiError(400, "Sprawdź firmę i rodzaj operacji.");
    await requireRecentAuth(user.id);
    const access = await requireCompanyAccess(user.id, companyId, "canExport");
    if (!access.ok) throw new ApiError(access.status, access.error);
    const period = parsePeriod(body);
    const dates = { gte: period.from + "-01", lte: period.end };
    const register = { gte: period.from, lte: period.month };
    const company = access.membership.company;
    // A single snapshot covers explicit register overrides and rows issued outside the period.
    const preview = await prisma.$transaction(async tx => {
      const invoices = await tx.invoice.findMany({
        where: { sellerCompanyId: companyId, OR: [{ vatRegisterPeriod: register }, { issueDate: dates },
          { saleDate: dates }, { taxPointDate: dates }] },
        omit: { ksefXml: true, upoXml: true, qrCodeI: true, qrCodeII: true },
        take: limit + 1, orderBy: { id: "asc" }
      });
      if (invoices.length > limit) throw new ApiError(413, "Zakres przekracza 10 000 dokumentów.");
      const expenses = await tx.expense.findMany({
        where: { companyId, OR: [{ vatRegisterPeriod: register }, { issueDate: dates }, { receivedAt: dates }] },
        take: limit + 1 - invoices.length, orderBy: { id: "asc" }
      });
      if (invoices.length + expenses.length > limit) throw new ApiError(413, "Zakres przekracza 10 000 dokumentów.");
      if (invoices.some(i => !["sale","purchase"].includes(i.type))) throw new ApiError(422, "Nieznany typ faktury w rejestrze.");
      // Copies of an import can have different issue and receipt dates. Check both
      // spellings of a KSeF identifier even outside the selected date range.
      const invoiceRows = invoices.filter(i=>!isTrainingDocument(i)).map(i => invoiceToDto({ ...i, ksefXml: null,
        upoXml: null, qrCodeI: null, qrCodeII: null }));
      const refs = new Set<string>();
      for (const ref of [...invoiceRows.filter(isAccountingInvoice).map(i => i.ksefNumber || i.ksef?.number),
        ...expenses.map(e => e.ksefRefNumber)]) {
        if (!ref) continue;
        refs.add(ref);
        const joined = ref.replace(/-([A-F0-9]{6})-([A-F0-9]{6})-/, "-$1$2-");
        refs.add(joined);
        refs.add(joined.replace(/-([A-F0-9]{6})([A-F0-9]{6})-/, "-$1-$2-"));
      }
      if (refs.size) {
        const conflict = " – ten sam numer KSeF widnieje także poza okresem. Uzgodnij rejestry.";
        const otherExpense = await tx.expense.findFirst({
          where: { companyId, ksefRefNumber: { in: [...refs] }, id: { notIn: expenses.map(e => e.id) } },
          select: { number: true }
        });
        if (otherExpense) throw new ApiError(422, otherExpense.number + conflict);
        const otherInvoices = await tx.invoice.findMany({
          where: { sellerCompanyId: companyId, ksefNumber: { in: [...refs] }, id: { notIn: invoices.filter(i=>!isTrainingDocument(i)).map(i => i.id) } },
          select: { number: true, type: true, currency: true, status: true, documentStatus: true, issuedAt: true, ksef: true, isProforma: true },
          take: limit + 1
        });
        if (otherInvoices.length > limit) throw new ApiError(413, "Zbyt wiele powiązanych faktur.");
        const otherInvoice = otherInvoices.find(isAccountingInvoice);
        if (otherInvoice) throw new ApiError(422, otherInvoice.number + conflict);
      }
      const ids = [...new Set(invoices.filter(i=>!isTrainingDocument(i)).map(i => i.contractorId).filter(objectId))];
      const contacts = await tx.contractor.findMany({
        where: { id: { in: ids }, ...catalogWhere(company.userId, [company.id]) }
      });
      return settleVat(company, period, invoiceRows, contacts.map(contractorToDto), expenses.map(expenseToDto));
    }, { timeout: 20000 });
    if (action === "preview") return json(preview);
    const xml = vatXml(preview, body);
    const format = "JPK_V7" + period.cycle + "3";
    const checksum = createHash("sha256").update(xml).digest("hex");
    await recordAuditLog({ userId: user.id, companyId, action: "jpk_exported", entityType: "export", entityId: companyId,
      details: { format, month: period.month, declaration: period.declaration, checksum, revision: preview.revision } });
    return new Response(xml, { headers: {
      "Cache-Control": "no-store", "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": 'attachment; filename="' + format + '-' + period.month + '.xml"'
    } });
  } catch (e) { return handleApiError(e); }
}
