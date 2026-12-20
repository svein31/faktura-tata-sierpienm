import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { requireRecentAuth } from "@/lib/security-policy";
import { objectId } from "@/lib/company-scope";
import { ApiError, json, handleApiError } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { sameOrigin, bounded, live, owner, unpack, hash, credential } from "@/lib/mcp/access";
import type { Proposal } from "@/lib/mcp/model";

async function session() {
  const s = await getSession(undefined, false);
  if (!s) throw new ApiError(401, "Zaloguj się.");
  return s;
}
export async function GET(req: Request) {
  try {
    const { user } = await session();
    const companyId = new URL(req.url).searchParams.get("companyId");
    if (!objectId(companyId)) throw new ApiError(400, "Wybierz firmę.");
    await owner(prisma, user.id, companyId);
    const grants = await prisma.mcpConnection.findMany({
      where: { userId: user.id, companies: { has: companyId }, codeHash: null },
      orderBy: { createdAt: "desc" },
      take: 40,
    });
    const own = await prisma.companyProfile.findMany({
      where: { userId: user.id },
      select: { id: true, companyName: true },
    });
    const connections = await Promise.all(
      grants.map(async (g) => ({
        id: g.id,
        provider: g.provider,
        drafts: g.drafts,
        active: await live(g),
        lastUsed: g.lastUsed,
        expiresAt: g.expiresAt,
        companies: g.companies.map((id) => own.find((c) => c.id === id)?.companyName || "Firma niedostępna"),
        proposals: (g.proposals as Proposal[]).filter((p) => p.companyId === companyId),
      })),
    );
    return json({ connections });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const base = sameOrigin(req, true);
    const { user, sessionId } = await session();
    const input = JSON.parse(await bounded(req));
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new ApiError(400, "Nieprawidłowe dane.");
    const userId = user.id;
    if (["revoke", "discard", "open"].includes(input.action)) {
      if (!objectId(input.companyId) || typeof input.id !== "string")
        throw new ApiError(400, "Sprawdź połączenie.");
      const companyId = input.companyId;
      const current = await prisma.$transaction(async (tx) => {
        const g = await tx.mcpConnection.findUnique({ where: { id: input.id } });
        if (!g || g.userId !== userId || !g.companies.includes(companyId))
          throw new ApiError(404, "Połączenie niedostępne.");
        let opened: Proposal | null = null;
        if (input.action === "revoke") await tx.mcpConnection.delete({ where: { id: g.id } });
        else {
          await owner(tx, userId, companyId, true);
          const existing = g.proposals as Proposal[];
          const target = existing.find((p) => p.companyId === companyId && p.id === input.proposalId);
          if (!target) throw new ApiError(404, "Brak szkicu. Odśwież listę.");
          let proposals = existing.filter((p) => p !== target);
          if (input.action === "open") {
            if (!g.drafts || g.expiresAt <= new Date()) throw new ApiError(403, "Połączenie wygasło.");
            const buyer = await tx.contractor.findFirst({
              where: { id: target.contractorId, companyId },
              select: { name: true, nip: true },
            });
            if (!buyer || buyer.name !== target.buyer || buyer.nip !== target.buyerNip)
              throw new ApiError(409, "Zmieniono kontrahenta. Sprawdź jego dane i przygotuj nowy szkic.");
            if (target.openedAt && input.confirmOpenedAt !== target.openedAt)
              throw new ApiError(
                409,
                "Ten szkic już otwarto. Odśwież listę i sprawdź, czy faktura już istnieje.",
              );
            opened = { ...target, openedAt: new Date().toISOString() };
            proposals = [opened, ...proposals];
          }
          await tx.mcpConnection.update({ where: { id: g.id }, data: { proposals, revision: { increment: 1 } } });
        }
        await recordAuditLog({
          client: tx,
          companyId,
          userId,
          action: "mcp." + input.action,
          entityId: g.id,
          entityType: "company",
          details: { provider: g.provider },
        });
        return opened;
      });
      return json({ ok: true, proposal: current });
    }
    if (!["allow", "deny"].includes(input.action) || typeof input.ticket !== "string")
      throw new ApiError(400, "Nieprawidłowa decyzja.");
    const { id, client, p } = unpack(sessionId, input.ticket, base);
    const redirect = new URL(client.redirect);
    redirect.searchParams.set("state", p.state);
    redirect.searchParams.set("iss", base);
    if (input.action === "deny") {
      redirect.searchParams.set("error", "access_denied");
      return json({ redirect: redirect.href });
    }
    await requireRecentAuth(userId);
    if (user.emailVerificationRequiredAt && !user.emailVerifiedAt)
      throw new ApiError(403, "Najpierw potwierdź adres e-mail.");
    if (
      !Array.isArray(input.companies) ||
      !input.companies.length ||
      input.companies.length > 10 ||
      !input.companies.every(objectId) ||
      typeof input.drafts !== "boolean"
    )
      throw new ApiError(400, "Wybierz od 1 do 10 firm.");
    const companies = [...new Set<string>(input.companies)].sort();
    const code = credential("code", id);
    const now = Date.now();
    await prisma.mcpConnection.deleteMany({
      where: {
        userId,
        OR: [
          { expiresAt: { lte: new Date() } },
          { codeHash: { not: null }, codeUntil: { lt: new Date(now - 600000) } },
        ],
      },
    });
    await prisma.$transaction(
      async (tx) => {
        const current = await tx.session.findUnique({
          where: { id: sessionId },
          select: { expiresAt: true, userId: true },
        });
        if (current?.userId !== userId || current.expiresAt.getTime() <= now)
          throw new ApiError(401, "Zaloguj się ponownie.");
        if (
          (await tx.mcpConnection.count({
            where: {
              userId,
              expiresAt: { gt: new Date() },
              OR: [{ codeHash: null }, { codeUntil: { gt: new Date() } }],
            },
          })) >= 30
        )
          throw new ApiError(409, "Odłącz nieużywane integracje i spróbuj ponownie.");
        for (const companyId of companies) {
          await owner(tx, userId, companyId, true);
          await recordAuditLog({
            client: tx,
            userId,
            companyId,
            action: "mcp.consent",
            entityType: "company",
            entityId: id,
            details: { provider: client.name, drafts: input.drafts },
          });
        }
        await tx.mcpConnection.create({
          data: {
            id,
            userId,
            sessionId,
            companies,
            client: p.client_id,
            provider: client.name,
            redirect: client.redirect,
            challenge: p.code_challenge,
            resource: base + "/mcp",
            drafts: input.drafts,
            codeHash: hash(code),
            codeUntil: new Date(now + 120000),
            expiresAt: new Date(Math.min(current.expiresAt.getTime(), now + 30 * 86400000)),
            proposals: [],
            accessHash: null,
            refreshHash: null,
          },
        });
      },
      { timeout: 15000 },
    );
    redirect.searchParams.set("code", code);
    return json({ redirect: redirect.href });
  } catch (e) {
    if (e instanceof SyntaxError) return json({ error: "Nieprawidłowe dane." }, { status: 400 });
    return handleApiError(e);
  }
}
