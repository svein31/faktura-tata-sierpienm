import { randomBytes } from "node:crypto";
import { ApiError, json, readJson, handleApiError } from "@/lib/api";
import { prisma } from "@/lib/db";
import { rateLimitShared, rateLimitSubject } from "@/lib/rate-limit";
import {
  merchant,
  offerBlik,
  lockId,
  sessionBody,
  openUrl,
  matches,
  stripeRequest,
  type Attempt,
} from "@/lib/assistant/blik";
import { companyAccess } from "@/lib/company-write";
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) throw new ApiError(404, "Brak dokumentu.");
    if (!(await rateLimitShared(req, { max: 30, windowMs: 60000 }, "blik-ip")).allowed)
      throw new ApiError(429, "Spróbuj później.");
    const body = await readJson(req);
    const invoice = await prisma.invoice.findFirst({ where: { shareToken: token, type: "sale" } });
    const offer = invoice && offerBlik(invoice);
    if (
      !invoice?.sellerCompanyId ||
      !offer ||
      offer.due !== body.due ||
      offer.version !== body.version ||
      body.test !== offer.test
    )
      throw new ApiError(409, "Płatność jest niedostępna lub saldo uległo zmianie. Odśwież fakturę.");
    const companyId = invoice.sellerCompanyId,
      c = merchant(companyId)!;
    if (!(await rateLimitSubject(invoice.id, { max: 10, windowMs: 600000 }, "blik-invoice")).allowed)
      throw new ApiError(429, "Poczekaj przed kolejną próbą.");
    const access = await companyAccess(prisma, c.ownerId, companyId, "canRecordPayments");
    if (
      access.company.userId !== c.ownerId ||
      access.role !== "owner" ||
      (req.headers.get("origin") || new URL(req.url).origin) !== c.origin
    )
      throw new ApiError(403, "Nieprawidłowa konfiguracja sprzedawcy.");
    const id = lockId(companyId, invoice.id);
    const where = { id, companyId, userId: c.ownerId, action: "blik.v1" };
    const existing = await prisma.workspaceCommand.findFirst({ where });
    const old = existing?.result as Attempt | undefined;
    if ((await stripeRequest(c.key, "account")).id !== c.account)
      throw new ApiError(409, "Sprawdź konto sprzedawcy.");
    const conflict = () =>
      new ApiError(409, "Sprawdź poprzednią próbę u sprzedawcy. Nie ponawiaj opłaconej transakcji.");
    let attempt: Attempt = {
      invoiceId: invoice.id,
      companyId,
      account: c.account,
      version: offer.version,
      due: offer.due,
      live: c.live,
      nonce: randomBytes(20).toString("hex"),
    };
    let createdAt = new Date();
    if (old && existing) {
      if (old.account !== c.account || old.live !== c.live || old.settled) throw conflict();
      if (old.session) {
        const session = await stripeRequest(c.key, "checkout/sessions/" + old.session);
        if (!matches(session, old)) throw conflict();
        if (session.status !== "expired" || session.payment_status !== "unpaid") {
          const url = openUrl(session, old);
          if (!url || old.version !== offer.version || old.due !== offer.due) throw conflict();
          return json({ url });
        }
      } else {
        if (
          old.version !== offer.version ||
          old.due !== offer.due ||
          Date.now() - existing.createdAt.getTime() > 20 * 60000
        )
          throw conflict();
        attempt = old;
        createdAt = existing.createdAt;
      }
    }
    if (attempt !== old) {
      await prisma.$transaction(async (tx) => {
        if (existing) {
          const result = await tx.workspaceCommand.deleteMany({
            where: { ...where, payloadHash: existing.payloadHash },
          });
          if (result.count !== 1) throw conflict();
        }
        await tx.workspaceCommand.create({
          data: { ...where, result: attempt, payloadHash: attempt.nonce, createdAt },
        });
      });
    }
    const session = await stripeRequest(
      c.key,
      "checkout/sessions",
      sessionBody(c, attempt, Math.floor(createdAt.getTime() / 1000) + 3600),
      attempt.nonce,
    );
    const url = openUrl(session, attempt);
    if (!url) throw conflict();
    const saved = await prisma.workspaceCommand.updateMany({
      where: { ...where, payloadHash: attempt.nonce },
      data: { result: { ...attempt, session: String(session.id) }, payloadHash: String(session.id) },
    });
    if (!saved.count) throw conflict();
    const fresh = await prisma.invoice.findFirst({
      where: { id: invoice.id, shareToken: token, sellerCompanyId: companyId },
    });
    const now = fresh && offerBlik(fresh);
    if (!now || now.version !== offer.version || now.due !== offer.due) {
      await stripeRequest(c.key, "checkout/sessions/" + session.id + "/expire", new URLSearchParams());
      throw conflict();
    }
    return json({ url });
  } catch (e) {
    if (e instanceof ApiError) return handleApiError(e);
    return json({ error: "Płatność oczekuje na sprawdzenie. Odśwież fakturę." }, { status: 503 });
  }
}
