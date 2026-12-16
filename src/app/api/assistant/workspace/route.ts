import { requireRecentAuth } from "@/lib/security-policy";
import { prisma } from "@/lib/db";
import { companyAccess, companyWriteAccess } from "@/lib/company-write";
import { getSessionUser } from "@/lib/auth";
import { ApiError, json, handleApiError, readJson } from "@/lib/api";
import { validBoard, type Board } from "@/lib/assistant/flows";
import { createHash, randomBytes } from "node:crypto";
export async function GET(req: Request) {
  return handle(req, false);
}
export async function POST(req: Request) {
  return handle(req, true);
}
async function handle(req: Request, write: boolean) {
  try {
    const u = await getSessionUser();
    if (!u) throw new ApiError(401, "Zaloguj się.");
    const params = new URL(req.url).searchParams;
    const draft = params.get("slot") === "draft";
    const permission = draft ? "canIssueInvoices" : "canExport";
    const { company, role } = await companyAccess(prisma, u.id, params.get("companyId"), permission);
    if (!draft && role !== "owner") throw new ApiError(403, "Tylko właściciel może obsługiwać reguły.");
    const where = { companyId: company.id, userId: u.id, action: draft ? "draft.encrypted.v1" : "flows.v1" };
    if (!write) {
      const record = await prisma.workspaceCommand.findFirst({ where, select: { id: true, result: true } });
      return json({ version: record?.id ?? null, data: record?.result ?? null });
    }
    const { version, data } = await readJson(req);
    if (draft && data === null) await requireRecentAuth(u.id);
    const value = JSON.stringify(data);
    if (
      !value ||
      value.length > 175000 ||
      (draft
        ? data !== null && (typeof data !== "string" || !/^v1\.[A-Za-z0-9+/=]{16,174990}$/.test(data))
        : !validBoard(data as Board))
    )
      throw new ApiError(400, "Sprawdź dane i rozmiar zapisu.");
    return json(
      await prisma.$transaction(async (tx) => {
        const access = await companyWriteAccess(tx, u.id, company.id, permission);
        if (!draft && access.role !== "owner") throw new ApiError(403, "Brak uprawnień.");
        const old = await tx.workspaceCommand.findFirst({ where, select: { id: true } });
        if ((old?.id ?? null) !== version)
          throw new ApiError(409, "Zapis zmienił się na innym urządzeniu. Wczytaj aktualną wersję.");
        if (old) await tx.workspaceCommand.delete({ where: { id: old.id } });
        const id = data === null ? null : randomBytes(12).toString("hex");
        if (id)
          await tx.workspaceCommand.create({
            data: {
              ...where,
              id,
              payloadHash: createHash("sha256").update(value).digest("hex"),
              result: JSON.parse(value),
            },
          });
        return { version: id };
      }),
    );
  } catch (e) {
    return handleApiError(e);
  }
}
