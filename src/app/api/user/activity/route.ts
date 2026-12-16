import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { companyAccess } from "@/lib/company-write";
import { ApiError, handleApiError, json } from "@/lib/api";
export async function GET(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const userId = user.id,
      companyId = new URL(req.url).searchParams.get("companyId");
    if (companyId) {
      await companyAccess(prisma, userId, companyId, "canManageTeam");
      const changes = await prisma.auditLog.findMany({
        where: {
          companyId,
          entityType: "team",
          action: {
            in: [
              "team_permission_change",
              "team_revoke",
              "team_invite",
              "team_invite_revoke",
              "team_invite_accept",
            ],
          },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { action: true, userName: true, createdAt: true, details: true },
      });
      const entries = changes.map((c) => {
        const d = c.details as {
          newRole?: string;
          previousRole?: string;
          targetUserId?: string;
          changed?: string[];
        } | null;
        return {
          actor: c.userName,
          action: c.action,
          date: c.createdAt,
          previous: d?.previousRole,
          role: d?.newRole,
          changed: d?.changed,
          subject: d?.targetUserId,
        };
      });
      const people = await prisma.user.findMany({
        where: {
          id: {
            in: entries.flatMap((e) =>
              typeof e.subject === "string" && /^[a-f0-9]{24}$/i.test(e.subject) ? [e.subject] : [],
            ),
          },
          companyMemberships: { some: { companyId } },
        },
        select: { id: true, name: true },
      });
      return json({
        changes: entries.map(({ subject, ...rest }) => ({
          ...rest,
          name: people.find((p) => p.id === subject)?.name,
        })),
      });
    }
    const banner = new URL(req.url).searchParams.get("banner") === "1";
    if (banner) {
      const recent = await prisma.auditLog.findMany({
        where: {
          userId,
          entityType: "access",
          action: { in: ["access.failed", "access.new"] },
          createdAt: { gt: new Date(Date.now() - 86400000) },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, action: true },
      });
      const failed = recent.filter((e) => e.action === "access.failed");
      return json({
        failures: failed.length,
        alert: failed.length >= 3 ? failed[0].id : recent.find((e) => e.action === "access.new")?.id,
      });
    }
    const [log, mfa, count] = await Promise.all([
      prisma.auditLog.findMany({
        where: { userId, entityType: "access" },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, createdAt: true, action: true, description: true },
      }),
      prisma.userMfa.findUnique({ where: { userId }, select: { enabledAt: true } }),
      prisma.session.count({ where: { userId, expiresAt: { gt: new Date() } } }),
    ]);
    const recent = log.filter((e) => Date.now() - e.createdAt.getTime() < 86400000);
    const failures = recent.filter((e) => e.action === "access.failed");
    const newDevice = recent.find((e) => e.action === "access.new");
    return json({
      log,
      mfa: !!mfa?.enabledAt,
      count,
      failures: failures.length,
      alert: failures.length >= 3 ? failures[0].id : newDevice?.id,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
