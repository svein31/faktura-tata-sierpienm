import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, handleApiError, json, readJson } from "@/lib/api";
import { companyAccess, companyWriteAccess } from "@/lib/company-write";
import { objectId } from "@/lib/company-scope";
import { paymentExport, type Transfer } from "@/lib/banking/payment-export";
import { payables, accountKey } from "@/lib/banking/payables";
import { recordAuditLog } from "@/lib/audit";
import { randomUUID } from "node:crypto";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const { company } = await companyAccess(
      prisma,
      user.id,
      new URL(req.url).searchParams.get("companyId"),
      "canRecordPayments",
    );
    return json(await payables(prisma, company.id, company.userId));
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const b = await readJson(req);
    const exported = await prisma.$transaction(
      async (tx) => {
        const { company } = await companyWriteAccess(tx, user.id, b.companyId, "canRecordPayments");
        const items = b.items;
        if (
          !objectId(b.bankAccountId) ||
          !Array.isArray(items) ||
          !items.length ||
          items.length > 100 ||
          !["pain001", "csv", "elixir"].includes(String(b.format)) ||
          b.confirm !== true
        )
          throw new ApiError(400, "Sprawdź i potwierdź paczkę.");
        const { rows, accounts } = await payables(tx, company.id, company.userId);
        const account = accounts.find((a) => a.id === b.bankAccountId);
        if (!account || account.stamp !== b.accountStamp) throw new ApiError(409, "Odśwież rachunek firmy.");
        const transfers: Transfer[] = items.map((item) => {
          const d = rows.find((r) => r.kind === item?.kind && r.id === item?.id);
          if (!d || d.stamp !== item.stamp)
            throw new ApiError(409, "Koszt jest nieaktualny, niezatwierdzony lub powtórzony. Odśwież listę.");
          if (
            typeof item.iban !== "string" ||
            item.iban.length > 64 ||
            ((d.previous || accountKey(item.iban) !== accountKey(d.iban)) && item.checked !== true)
          )
            throw new ApiError(409, "Potwierdź rachunek i sprawdź wcześniejsze eksporty.");
          return {
            id: d.kind + "-" + d.id,
            recipient: d.recipient,
            iban: item.iban,
            amount: d.amount,
            currency: d.currency,
            title: d.number,
          };
        });
        const debtor = await tx.companyProfile.findUniqueOrThrow({
          where: { id: company.id },
          select: { companyName: true },
        });
        const messageId = randomUUID();
        let file;
        try {
          file = paymentExport({
            debtor: debtor.companyName,
            debtorIban: account.accountNumber,
            executionDate: String(b.executionDate || ""),
            format: b.format as "csv" | "pain001" | "elixir",
            messageId,
            transfers,
          });
        } catch (e) {
          throw new ApiError(400, e instanceof Error ? e.message : "Nieprawidłowa paczka.");
        }
        await tx.auditLog.createMany({
          data: items.map((item) => ({
            userId: user.id,
            companyId: company.id,
            documentId: item.id,
            entityId: item.id,
            entityType: item.kind,
            action: "transfer_file_item",
            details: { messageId },
          })),
        });
        await recordAuditLog({
          client: tx,
          companyId: company.id,
          userId: user.id,
          action: "bank_transfer_pack_exported",
          entityType: "company",
          entityId: company.id,
          details: { count: items.length, format: b.format, executionDate: b.executionDate, messageId },
        });
        return file;
      },
      { timeout: 20000 },
    );
    return new Response(exported.content, {
      headers: {
        "Content-Type": exported.mime,
        "Content-Disposition": `attachment; filename="przelewy-${b.executionDate}.${exported.extension}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
