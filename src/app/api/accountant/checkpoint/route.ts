import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, handleApiError, json, readJson } from "@/lib/api";
import { companyAccess, companyWriteAccess } from "@/lib/company-write";
import { accountingWorkspaceId, type AccountingTask } from "@/lib/accounting-workspace";
import { accountingPeriodKey } from "@/lib/accounting-close";
import { recordAuditLog } from "@/lib/audit";
export const runtime = "nodejs";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
async function review(
  tx: Prisma.TransactionClient,
  userId: string,
  id: unknown,
  period: unknown,
  expected?: string,
  confirm?: boolean,
) {
  const access = expected === undefined ? companyAccess : companyWriteAccess;
  const {
    company: { id: companyId },
    role,
  } = await access(tx, userId, id, "canExport");
  if (!["owner", "admin", "accountant"].includes(role)) throw new ApiError(403, "Brak dostępu do podsumowania.");
  const { month, id: periodId } = accountingPeriodKey(companyId, period);
  const key = accountingWorkspaceId(companyId, month),
    issueDate = { startsWith: month + "-" };
  const [bills, costs, tasks, lock] = await Promise.all([
    tx.invoice.findMany({
      where: { sellerCompanyId: companyId, issueDate },
      select: { id: true, updatedAt: true, version: true },
      orderBy: { id: "asc" },
      take: 5001,
    }),
    tx.expense.findMany({
      where: { companyId, issueDate },
      select: { id: true, updatedAt: true },
      orderBy: { id: "asc" },
      take: 5001,
    }),
    tx.accountingWorkspace.findUnique({ where: { id: key }, select: { items: true, version: true } }),
    tx.accountingPeriod.findUnique({ where: { id: periodId }, select: { status: true, version: true } }),
  ]);
  if (bills.length > 5000 || costs.length > 5000)
    throw new ApiError(400, "Zbyt wiele dokumentów do wspólnego potwierdzenia.");
  const pending = ((tasks?.items || []) as unknown as AccountingTask[]).filter((t) => !t.done).length;
  const revision = digest(JSON.stringify([key, bills, costs, tasks?.version, lock?.version]));
  const action = "month.confirm." + role;
  const marker = digest(action + revision).slice(0, 24);
  const where = {
    companyId,
    payloadHash: revision,
    action: { in: ["month.confirm.owner", "month.confirm.accountant"] },
  };
  if (expected !== undefined) {
    if (!["owner", "accountant"].includes(role)) throw new ApiError(403, "Potwierdza właściciel lub księgowość.");
    if (expected !== revision || pending || lock?.status === "closed")
      throw new ApiError(409, "Zmieniono dokumenty, okres zamknięto lub są otwarte zadania. Odśwież podsumowanie.");
    const previous = await tx.workspaceCommand.findFirst({ where: { ...where, id: marker } });
    if (!!previous === confirm) return await review(tx, userId, companyId, month);
    if (previous && !confirm) await tx.workspaceCommand.delete({ where: { id: marker } });
    else if (!previous && confirm)
      await tx.workspaceCommand.create({
        data: { id: marker, action, userId, companyId, payloadHash: revision, result: { month } },
      });
    await recordAuditLog({
      client: tx,
      userId,
      companyId,
      entityType: "accountingWorkspace",
      entityId: key,
      action: previous ? "month.confirm.withdraw" : "month.confirm",
      details: { month, revision, role },
    });
  }
  const votes = await tx.workspaceCommand.findMany({ where, select: { action: true } });
  return {
    role,
    revision,
    pending,
    count: bills.length + costs.length,
    closed: lock?.status === "closed",
    owner: votes.some((v) => v.action.endsWith(".owner")),
    accountant: votes.some((v) => v.action.endsWith(".accountant")),
  };
}
export async function GET(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const q = new URL(req.url).searchParams;
    return json(await review(prisma, user.id, q.get("companyId"), q.get("month")));
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const body = await readJson(req);
    if (typeof body.revision !== "string" || typeof body.confirm !== "boolean") throw new ApiError(400, "Brak wersji.");
    const version = body.revision;
    return json(
      await prisma.$transaction((tx) =>
        review(tx, user.id, body.companyId, body.month, version, body.confirm === true),
      ),
    );
  } catch (e) {
    return handleApiError(e);
  }
}
