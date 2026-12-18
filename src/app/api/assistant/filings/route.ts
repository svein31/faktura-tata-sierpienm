import { allOwnersEnabled } from "@/lib/assistant/filing-access";
import { jpkConfirmation } from "@/lib/assistant/jpk-confirm";
import { mfLiveFingerprint } from "@/lib/assistant/jpk-mf";
import { jpkOptions, prepareJpk, verifyPackage, uploadJpk } from "@/lib/assistant/jpk-upload";
import { getSessionUser } from "@/lib/auth";
import { requireRecentAuth } from "@/lib/security-policy";
import { companyAccess, companyWriteAccess } from "@/lib/company-write";
import { ApiError, json, handleApiError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { boundedText } from "@/lib/assistant/provider-http";
import { filingConfig, inspectPit, mfRequest, jpkStatus } from "@/lib/assistant/filing";
import { rateLimitSubject } from "@/lib/rate-limit";
import { createHash } from "node:crypto";
import { normalizeNip } from "@/lib/validation";
export async function GET(req: Request) {
  return run(req, false);
}
export async function POST(req: Request) {
  return run(req, true);
}
async function run(req: Request, write: boolean) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const { company, role } = await companyAccess(
      prisma,
      user.id,
      new URL(req.url).searchParams.get("companyId"),
      "canManageIntegrations",
    );
    if (role !== "owner" || company.userId !== user.id || user.email.toLowerCase() === "demo@fakturo.app")
      throw new ApiError(403, "Operacja jest dostępna dla właściciela firmy.");
    const config = filingConfig(company.id, user.id);
    const where = { companyId: company.id, userId: user.id, action: "filing.v1" };
    if (!write) {
      if (!config) {
        // Construct a disabled-for-submission template. Never return the server configuration or JPK keys.
        const setup = { [company.id]: { ownerId: user.id, mode: "live", submit: false, jpkSubmit: false } };
        return json({ enabled: false, setup: JSON.stringify(setup) });
      }
      const records = await prisma.workspaceCommand.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { result: true, createdAt: true },
      });
      const jpkSubmit = !!jpkOptions(company.id, user.id, config.live, "");
      // A template for this owner only. Never copy secrets from the environment into a response.
      const jpkSetup =
        config.live && !jpkSubmit
          ? JSON.stringify({
              [company.id]: {
                ownerId: user.id,
                mode: "live",
                submit: config.submit,
                jpkSubmit: true,
                jpkCertificate: "MF-2025",
                jpkFingerprint: mfLiveFingerprint,
              },
            })
          : undefined;
      return json({
        enabled: true,
        allOwners: config.live && allOwnersEnabled(),
        ...config,
        jpkSubmit,
        jpkSetup,
        history: records
          .map((r) => ({ ...(r.result as object), date: r.createdAt }))
          .filter((r) => "live" in r && r.live === config.live),
      });
    }
    if (!config) throw new ApiError(403, "Bramka firmy jest wyłączona.");
    await requireRecentAuth(user.id);
    if (!(await rateLimitSubject(company.id, { max: 30, windowMs: 3600000 }, "mf-filing")).allowed)
      throw new ApiError(429, "Limit zapytań do MF.");
    const b = JSON.parse(await boundedText(req, 2300000));
    if (b?.live !== config.live) throw new ApiError(409, "Sprawdź środowisko i odśwież formularz.");
    const profile = await prisma.companyProfile.findUniqueOrThrow({
      where: { id: company.id },
      select: { nip: true },
    });
    const nip = normalizeNip(profile.nip);
    if (b.action === "status") {
      if (typeof b.ref !== "string") throw new ApiError(400, "Podaj numer referencyjny.");
      const result =
        b.channel === "jpk"
          ? await jpkStatus(config.live, nip, b.ref)
          : await mfRequest(config.live, nip, { reference: b.ref });
      const check = await companyAccess(prisma, user.id, company.id, "canManageIntegrations");
      if (check.role !== "owner" || check.company.userId !== user.id) throw new ApiError(403, "Zmiana uprawnień.");
      return json(result);
    }
    const jpk = b.action === "prepareJpk" || b.action === "sendJpk";
    const options = jpk ? jpkOptions(company.id, user.id, config.live, nip) : undefined;
    if (
      (jpk ? !options : !config.submit || !["check", "send"].includes(b.action)) ||
      typeof b.document !== "string" ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(b.document)
    )
      throw new ApiError(400, "Sprawdź ustawienia i plik.");
    const bytes = Buffer.from(b.document, "base64");
    if (options && b.action === "prepareJpk") return json(prepareJpk(bytes, options));
    const pack = options ? verifyPackage(b.pack, bytes, options) : undefined;
    const summary = pack?.summary ?? inspectPit(bytes, nip);
    if (b.action === "check") return json(summary);
    if (
      b.hash !== summary.hash ||
      b.confirm !== (pack ? jpkConfirmation(b.pack, config.live) : config.live ? "WYŚLIJ DO MF" : "TEST")
    )
      throw new ApiError(400, "Potwierdź dokładnie sprawdzony plik.");
    const id = createHash("sha256")
      .update(["mf", company.id, config.live, nip, jpk ? "VAT" : summary.form, summary.year].join(":"))
      .digest("hex")
      .slice(0, 24);
    const result = { ...summary, live: config.live, code: "do sprawdzenia", ref: null };
    await prisma.$transaction(async (tx) => {
      const access = await companyWriteAccess(tx, user.id, company.id, "canManageIntegrations");
      const current = await tx.companyProfile.findUniqueOrThrow({
        where: { id: company.id },
        select: { nip: true },
      });
      if (access.role !== "owner" || access.company.userId !== user.id || normalizeNip(current.nip) !== nip)
        throw new ApiError(409, "Zmiana firmy lub uprawnień.");
      if (await tx.workspaceCommand.findUnique({ where: { id } }))
        throw new ApiError(409, "Zgłoszono już ten formularz za ten okres. Sprawdź historię i status w MF.");
      await tx.workspaceCommand.create({ data: { ...where, id, payloadHash: summary.hash, result } });
    });
    try {
      const reply = pack
        ? await uploadJpk(pack, config.live, async (ref) => {
            await prisma.workspaceCommand.update({ where: { id }, data: { result: { ...result, ref } } });
          })
        : await mfRequest(config.live, nip, { document: bytes });
      await prisma.workspaceCommand.update({
        where: { id },
        data: { result: { ...result, code: reply.code, ref: reply.ref } },
      });
      return json(reply);
    } catch {
      throw new ApiError(
        502,
        "Niepewny wynik wysyłki. Nie ponawiaj. Sprawdź dokument w MF i jego numer referencyjny.",
      );
    }
  } catch (e) {
    if (e instanceof ApiError) return handleApiError(e);
    return json({ error: "Nie udało się potwierdzić operacji. Sprawdź dokument w MF." }, { status: 502 });
  }
}
