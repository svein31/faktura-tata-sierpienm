import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./db";
import { ApiError } from "./api";
import { inboxAccess } from "./document-inbox";
const action = "capture.waiting",
  lifetime = 180000;
const fresh = () => ({ gt: new Date(Date.now() - lifetime) });
function identify(token: string) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) throw new ApiError(410, "Kod wygasł lub został użyty.");
  const payloadHash = createHash("sha256")
    .update("phone-capture-v1:" + token)
    .digest("hex");
  return { id: payloadHash.slice(0, 24), payloadHash };
}
export async function beginCapture(userId: string, id: unknown) {
  const companyId = await inboxAccess(userId, id, true);
  const token = randomBytes(32).toString("base64url"),
    createdAt = new Date();
  const where = { companyId, userId, action: { in: [action, "capture.used"] } };
  await prisma.workspaceCommand.deleteMany({ where: { ...where, createdAt: { lte: fresh().gt } } });
  if ((await prisma.workspaceCommand.count({ where })) >= 6)
    throw new ApiError(429, "Poczekaj chwilę przed utworzeniem następnego kodu.");
  const row = await prisma.workspaceCommand.create({
    data: { ...identify(token), createdAt, companyId, userId, action, result: {} },
  });
  return { id: row.id, token, expires: createdAt.getTime() + lifetime };
}
export async function claimCapture(token: string) {
  const where = { ...identify(token), action, createdAt: fresh() };
  const row = await prisma.workspaceCommand.findFirst({ where });
  if (!row) throw new ApiError(410, "Kod wygasł lub został użyty.");
  await inboxAccess(row.userId, row.companyId, true);
  const claimed = await prisma.workspaceCommand.updateMany({ where, data: { action: "capture.used" } });
  if (!claimed.count) throw new ApiError(410, "Kod wygasł lub został użyty.");
  return row;
}
