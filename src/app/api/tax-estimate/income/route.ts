import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, handleApiError, json, readJson } from "@/lib/api";
import { companyAccess, companyWriteAccess } from "@/lib/company-write";
import { recordAuditLog } from "@/lib/audit";
import { validWork } from "@/lib/tax/income";
export const runtime = "nodejs";
async function scope(req: Request) {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "Zaloguj się.");
  const q = new URL(req.url).searchParams;
  const { company, role } = await companyAccess(prisma, user.id, q.get("companyId"), "canExport");
  const year = q.get("year"),
    kind = q.get("kind");
  if (!["2026", "2027"].includes(year || "") || !["PKPIR", "EWP"].includes(kind || ""))
    throw new ApiError(400, "Nieprawidłowa ewidencja.");
  return {
    user,
    companyId: company.id,
    id: [company.id, year, kind].join(":"),
    edit: ["owner", "accountant"].includes(role),
  };
}
export async function GET(req: Request) {
  try {
    const { companyId, id, edit } = await scope(req);
    const doc = await prisma.incomeWorksheet.findFirst({ where: { id, companyId } });
    return json({ edit, revision: doc?.revision || 0, work: doc?.payload });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function PUT(req: Request) {
  try {
    const { user, companyId, id, edit } = await scope(req);
    if (!edit) throw new ApiError(403, "Zapis wymaga roli właściciela lub księgowego.");
    const { work, revision } = await readJson(req);
    if (
      !validWork(work) ||
      JSON.stringify(work).length > 3000000 ||
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      throw new ApiError(400, "Sprawdź dane arkusza i jego rozmiar.");
    const next = revision + 1;
    await prisma.$transaction(async (tx) => {
      const access = await companyWriteAccess(tx, user.id, companyId, "canExport");
      if (!["owner", "accountant"].includes(access.role)) throw new ApiError(403, "Brak uprawnień.");
      const data = { editorId: user.id, payload: work, revision: next };
      if (!revision) await tx.incomeWorksheet.create({ data: { ...data, id, companyId } });
      else if (!(await tx.incomeWorksheet.updateMany({ where: { id, companyId, revision }, data })).count)
        throw new ApiError(409, "Ktoś zmienił arkusz. Odśwież dane.");
      await recordAuditLog({
        client: tx,
        companyId,
        userId: user.id,
        entityType: "company",
        entityId: companyId,
        action: "income.worksheet.saved",
        details: { id, revision: next, rows: work.rows.length },
      });
    });
    return json({ revision: next });
  } catch (e) {
    if (["P2002", "P2034"].includes((e as { code: string }).code))
      return json({ error: "Konflikt wersji. Odśwież arkusz." }, { status: 409 });
    return handleApiError(e);
  }
}
