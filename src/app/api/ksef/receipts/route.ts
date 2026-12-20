import {inspectHistory} from "@/lib/ksef/receipts";
import type {Search} from "@/lib/ksef/history";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, handleApiError, json, readJson } from "@/lib/api";
import { companyAccess, companyWriteAccess } from "@/lib/company-write";
import { requireRecentAuth } from "@/lib/security-policy";
import { KsefClient, KsefApiError } from "@/lib/ksef/client";
import { challengeXml, signedRequest } from "@/lib/ksef/receipt-policy";
import { isValidNipFormat } from "@/lib/validation";

export const runtime = "nodejs";
export const maxDuration = 60;
async function context(companyId: unknown) {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "Zaloguj się.");
  const { company, role } = await companyAccess(prisma, user.id, companyId, "canManageIntegrations");
  if (company.userId !== user.id || role !== "owner")
    throw new ApiError(403, "Ustawienia odbioru są dostępne dla właściciela.");
  const p = await prisma.companyProfile.findUniqueOrThrow({ where: { id: company.id } });
  return {
    id: p.id,
    ownerId: user.id,
    nip: p.nip.replace(/\D/g, ""),
    environment: p.ksefEnvironment || "demo",
    hasToken: !!p.ksefToken?.trim(),
  };
}
export async function GET(req: Request) {
  try {
    const c = await context(new URL(req.url).searchParams.get("companyId"));
    const plan = await prisma.ksefReceiptPlan.findFirst({ where: { id: c.id, ownerId: c.ownerId } });
    const same = plan?.nip === c.nip && plan.environment === c.environment;
    const session = await prisma.ksefSession.findFirst({
      where: {
        userId: c.ownerId,
        nip: c.nip,
        environment: c.environment,
        status: "READ:" + c.id,
        validUntil: { gt: new Date() },
      },
      select: { validUntil: true },
      orderBy: { createdAt: "desc" },
    });
    return json({
      ...c,
      validUntil: session?.validUntil,
      ready: !!process.env.CRON_SECRET && process.env.KSEF_PAUSE_RECEIPTS !== "true",
      interval: plan?.interval || 0,
      lastOk: same ? plan.lastOk : null,
      nextRun: plan?.nextRun,
      outcome: same ? plan.outcome : plan?.interval ? "config" : "",
    });
  } catch (e) {
    return handleApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const { hasToken, ...c } = await context(body.companyId);
    const { id, nip, ownerId, environment } = c;
    const stop = body.action === "schedule" && body.interval === 0;
    if (!stop) {
      await requireRecentAuth(ownerId);
      if (
        body.confirm !== true ||
        body.environment !== environment ||
        body.nip !== nip ||
        !isValidNipFormat(nip) ||
        (environment !== "test" && environment !== "production")
      )
        throw new ApiError(400, "Sprawdź firmę, NIP i zapisane środowisko KSeF.");
    }
    if(body.action==="history")return json(await inspectHistory(id,body as unknown as Search));
    async function save(patch: {
      interval?: number;
      nextRun?: Date;
      lease?: string;
      outcome?: string;
      challenge?: string | null;
      expires?: Date | null;
    }) {
      await prisma.$transaction(async (tx) => {
        const a = await companyWriteAccess(tx, ownerId, id, "canManageIntegrations");
        const profile = await tx.companyProfile.findUniqueOrThrow({ where: { id } });
        if (
          a.role !== "owner" ||
          a.company.userId !== ownerId ||
          profile.nip.replace(/\D/g, "") !== nip ||
          (profile.ksefEnvironment || "demo") !== environment
        )
          throw new ApiError(409, "Zmieniono firmę.");
        const old = await tx.ksefReceiptPlan.findUnique({ where: { id } });
        const reset = old?.ownerId !== ownerId || old.nip !== nip || old.environment !== environment;
        const data = {
          ownerId,
          nip,
          environment,
          ...(reset
            ? { cursor: null, interval: 0, lastOk: null, lease: "", outcome: "", challenge: null, expires: null }
            : {}),
          ...patch,
        };
        await tx.ksefReceiptPlan.upsert({
          where: { id },
          create: { id, nextRun: new Date(), ...data },
          update: data,
        });
      });
    }
    if (body.action === "schedule") {
      const interval = body.interval;
      if (typeof interval !== "number" || ![0, 1, 2, 10, 24].includes(interval))
        throw new ApiError(400, "Nieprawidłowy interwał.");
      if (!stop && (!hasToken || !process.env.CRON_SECRET || process.env.KSEF_PAUSE_RECEIPTS === "true"))
        throw new ApiError(409, "Wymagany token firmy i konfiguracja harmonogramu.");
      await save({ interval, nextRun: new Date(), lease: "", outcome: "" });
      return json({ ok: true });
    }
    const client = new KsefClient({ environment: environment === "production" ? "production" : "test" });
    if (body.action === "challenge") {
      const { challenge } = await client.getAuthorisationChallenge(nip);
      const xml = challengeXml(nip, challenge);
      await save({ challenge, expires: new Date(Date.now() + 9 * 60000) });
      return json({ xml });
    }
    const plan = await prisma.ksefReceiptPlan.findFirst({ where: { ...c, expires: { gt: new Date() } } });
    if (
      body.action !== "login" ||
      !plan?.challenge ||
      typeof body.xml !== "string" ||
      !signedRequest(body.xml, nip, plan.challenge)
    )
      throw new ApiError(400, "Wczytaj podpisane wyzwanie tej firmy przed upływem 9 minut.");
    const claimed = await prisma.ksefReceiptPlan.updateMany({
      where: { ...c, challenge: plan.challenge, expires: { gt: new Date() } },
      data: { challenge: null, expires: null },
    });
    if (!claimed.count) throw new ApiError(409, "Pobierz nowe wyzwanie.");
    const auth = await client.loginWithSignedChallenge(body.xml);
    await prisma.$transaction(async (tx) => {
      const a = await companyWriteAccess(tx, ownerId, id, "canManageIntegrations");
      const profile = await tx.companyProfile.findUniqueOrThrow({ where: { id } });
      if (
        a.role !== "owner" ||
        a.company.userId !== ownerId ||
        profile.nip.replace(/\D/g, "") !== nip ||
        profile.ksefEnvironment !== environment
      )
        throw new ApiError(409, "Zmieniono połączenie.");
      await tx.ksefSession.create({
        data: {
          userId: ownerId,
          nip,
          environment,
          status: "READ:" + id,
          referenceNumber: auth.referenceNumber,
          accessToken: auth.accessToken,
          validUntil: new Date(auth.validUntil),
        },
      });
    });
    return json({ ok: true });
  } catch (e) {
    return handleApiError(
      e instanceof KsefApiError
        ? new ApiError(
            502,
            "KSeF nie potwierdził połączenia. Pobierz nowe wyzwanie i sprawdź podpis oraz uprawnienia.",
          )
        : e,
    );
  }
}
