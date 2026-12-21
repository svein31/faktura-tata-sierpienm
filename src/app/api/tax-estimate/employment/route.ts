import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, handleApiError, json, readJson } from "@/lib/api";
import { companyWriteAccess } from "@/lib/company-write";
import { recordAuditLog } from "@/lib/audit";
import { employmentSnapshot, validateHistory, type History } from "@/lib/tax/employment";
import { isForecastPeriod } from "@/lib/tax/constants";

export const runtime = "nodejs";
const conflict = "Historia etatu zmieniła się w innym oknie. Odśwież stronę i sprawdź zapis.";
export async function PUT(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const origin = req.headers.get("origin");
    const host = req.headers.get("host");
    const scheme = host && /^(localhost|127\.0\.0\.1):[0-9]+$/.test(host) ? "http" : "https";
    if (
      !host ||
      origin !== scheme + "://" + host ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      throw new ApiError(403, "Odśwież stronę.");
    const { history, revision, companyId, period } = await readJson(req);
    if (
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      typeof period !== "string" ||
      !isForecastPeriod(period)
    )
      throw new ApiError(400, "Sprawdź okres i wersję danych.");
    const error = validateHistory(history);
    if (error) throw new ApiError(400, error);
    const payload = history as History;
    const next = revision + 1;
    await prisma.$transaction(async (tx) => {
      const { company, role } = await companyWriteAccess(tx, user.id, companyId, "canExport");
      if (role !== "owner" || company.userId !== user.id)
        throw new ApiError(403, "Historię zmienia właściciel firmy.");
      const where = { companyId: company.id, ownerId: user.id };
      const data = { revision: next, payload };
      if (!revision) await tx.employmentHistory.create({ data: { ...where, ...data } });
      else if ((await tx.employmentHistory.updateMany({ where: { ...where, revision }, data })).count !== 1)
        throw new ApiError(409, conflict);
      await recordAuditLog({
        client: tx,
        userId: user.id,
        companyId: company.id,
        entityId: company.id,
        entityType: "company",
        action: "tax.employment.updated",
        details: { revision: next, periods: payload.jobs.length },
      });
    });
    return json(employmentSnapshot(payload, period, next, true));
  } catch (e) {
    if (["P2002", "P2034"].includes((e as { code: string }).code))
      return json({ error: conflict }, { status: 409 });
    return handleApiError(e);
  }
}
