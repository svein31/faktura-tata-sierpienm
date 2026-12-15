import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, json, handleApiError, readJson } from "@/lib/api";
import { beginCapture } from "@/lib/phone-capture";
import { inboxAccess } from "@/lib/document-inbox";
import { objectId } from "@/lib/company-scope";
export const runtime = "nodejs";
export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const body = await readJson(req);
    if (body.action === "create") return json(await beginCapture(user.id, body.companyId));
    const companyId = await inboxAccess(user.id, body.companyId, true);
    if (!objectId(body.id)) throw new ApiError(400, "Nieprawidłowy kod.");
    const where = { id: body.id, companyId, userId: user.id, action: { in: ["capture.waiting", "capture.used"] } };
    if (body.action === "cancel") {
      await prisma.workspaceCommand.deleteMany({ where });
      return json({ ok: true });
    }
    const row = await prisma.workspaceCommand.findFirst({ where });
    if (!row) throw new ApiError(410, "Kod wygasł.");
    return json(row.result);
  } catch (e) {
    return handleApiError(e);
  }
}
