import { supplier, categories } from "@/lib/assistant/rules";
import { createHash, randomBytes } from "node:crypto";
import { companyWriteAccess } from "@/lib/company-write";
import { recordAuditLog } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ApiError, handleApiError, json, readJson } from "@/lib/api";
import { companyAccess } from "@/lib/company-write";
import { classify } from "@/lib/assistant/classification";
export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const b = await readJson(req);
    const { company, role } = await companyAccess(prisma, user.id, b.companyId, "canExport");
    const key = supplier(String(b.contractorName || ""), String(b.nip || ""));
    const payloadHash = createHash("sha256")
      .update(company.id + "|" + key)
      .digest("hex");
    const where = { companyId: company.id, action: "expense.rule.v1", payloadHash };
    const rule = key
      ? await prisma.workspaceCommand.findFirst({ where, select: { id: true, result: true } })
      : null;
    if (b.action === "set" || b.action === "delete") {
      if (!key || role !== "owner")
        throw new ApiError(403, "Tylko właściciel może zapisać regułę dla poprawnego dostawcy.");
      const category = b.category;
      const remove = b.action === "delete";
      if (!remove && (typeof category !== "string" || !categories.includes(category)))
        throw new ApiError(400, "Wybierz kategorię z listy.");
      return json(
        await prisma.$transaction(async (tx) => {
          const access = await companyWriteAccess(tx, user.id, company.id, "canExport");
          if (access.role !== "owner") throw new ApiError(403, "Brak uprawnień.");
          const current = await tx.workspaceCommand.findFirst({ where, select: { id: true } });
          if ((current?.id ?? null) !== b.version || (!current && remove))
            throw new ApiError(409, "Reguła zmieniła się. Sprawdź propozycję ponownie.");
          if (current) await tx.workspaceCommand.delete({ where: { id: current.id } });
          const version = remove ? null : randomBytes(12).toString("hex");
          if (version)
            await tx.workspaceCommand.create({
              data: { ...where, userId: user.id, id: version, result: String(category) },
            });
          await recordAuditLog({
            client: tx,
            userId: user.id,
            companyId: company.id,
            entityType: "company",
            entityId: company.id,
            action: remove ? "expense.rule.removed" : "expense.rule.saved",
            details: { rule: version || current?.id },
          });
          return { version, write: true, category: remove ? null : category };
        }),
      );
    }
    const meta = { write: role === "owner" && !!key, version: rule?.id ?? null, category: rule?.result ?? null };
    if (rule || b.action === "lookup") return json(meta);
    const verifiedNip=String(b.nip||"").replace(/\D/g,"");
    const automatic=b.action==="suggest";
    if(automatic&&!/^\d{10}$/.test(verifiedNip))return json(meta);
    const examples = await prisma.expense.findMany({
      where: { companyId: company.id,...(automatic?{OR:[{nip:verifiedNip},{contractorNip:verifiedNip}]}:{}), workflowStatus: { in: ["verified", "sent_to_accountant"] } },
      select: { contractorName: true, nip: true, contractorNip:true,totalGross: true, currency: true, category: true },
      orderBy: { issueDate: "desc" },
      take: 500,
    });
    return json({
      ...meta,
      prediction: classify(
        {
          contractorName: String(b.contractorName || "").slice(0, 160),
          nip: String(b.nip || "").slice(0, 20),
          currency: String(b.currency || ""),
          totalGross: Number(String(b.totalGross || "").replace(",", ".")),
        },
        examples.map(e=>({...e,nip:e.contractorNip||e.nip})),
      ),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
