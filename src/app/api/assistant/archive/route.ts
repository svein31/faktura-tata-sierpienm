import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, json, handleApiError, readJson } from "@/lib/api";
import { companyAccess, companyWriteAccess } from "@/lib/company-write";
import { historyRows, newRows } from "@/lib/assistant/history";
import { objectId } from "@/lib/company-scope";
import { recordAuditLog } from "@/lib/audit";
const action = "archive.csv.v1";
async function identity() {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "Zaloguj się.");
  return user.id;
}
export async function GET(req: Request) {
  try {
    const uid = await identity(),
      params = new URL(req.url).searchParams;
    const { company, role } = await companyAccess(prisma, uid, params.get("companyId"), "canExport");
    const where = { companyId: company.id, action },
      id = params.get("id");
    if (id) {
      if (!objectId(id)) throw new ApiError(400, "Nieprawidłowa partia.");
      const batch = await prisma.workspaceCommand.findFirst({ where: { ...where, id }, select: { result: true } });
      if (!batch) throw new ApiError(404, "Partia niedostępna.");
      return json({ rows: batch.result });
    }
    const list = await prisma.workspaceCommand.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, createdAt: true },
    });
    return json({ list, write: role === "owner" });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const userId = await identity(),
      body = await readJson(req);
    const result = await prisma.$transaction(
      async (tx) => {
        const {
          company: { id: companyId },
          role,
        } = await companyWriteAccess(tx, userId, body.companyId, "canExport");
        if (role !== "owner") throw new ApiError(403, "Archiwum zmienia właściciel firmy.");
        const where = { companyId, action };
        if (body.action === "undo" && objectId(body.id)) {
          const removed = await tx.workspaceCommand.updateMany({
            where: { ...where, id: body.id },
            data: { action: "archive.undone", result: [] },
          });
          if (!removed.count) throw new ApiError(409, "Import był już wycofany lub niedostępny.");
          await recordAuditLog({
            client: tx,
            userId,
            companyId,
            entityType: "company",
            entityId: companyId,
            action: "archive.undone",
            details: { batch: body.id },
          });
          return { undone: true };
        }
        if (body.action !== "save") throw new ApiError(400, "Nieznane działanie.");
        const batches = await tx.workspaceCommand.findMany({ where, take: 50, select: { result: true } });
        if (batches.length >= 50) throw new ApiError(409, "Archiwum zawiera już 50 partii.");
        let rows;
        try {
          rows = newRows(
            historyRows(body.rows),
            batches.flatMap((b) => historyRows(b.result)),
          );
        } catch (e) {
          throw new ApiError(400, e instanceof Error ? e.message : "Błąd danych.");
        }
        if (!rows.length) return { added: 0 };
        const id = randomBytes(12).toString("hex");
        await tx.workspaceCommand.create({
          data: {
            id,
            companyId,
            userId,
            action,
            payloadHash: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
            result: JSON.parse(JSON.stringify(rows)),
          },
        });
        await recordAuditLog({
          client: tx,
          userId,
          companyId,
          entityType: "company",
          entityId: companyId,
          action,
          details: { batch: id, count: rows.length },
        });
        return { added: rows.length };
      },
      { timeout: 15000 },
    );
    return json(result);
  } catch (e) {
    return handleApiError(e);
  }
}
