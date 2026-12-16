import Stripe from "stripe";
import { prisma } from "@/lib/db";
import { json } from "@/lib/api";
import { objectId } from "@/lib/company-scope";
import { companyWriteAccess } from "@/lib/company-write";
import { boundedText } from "@/lib/assistant/provider-http";
import { merchant, confirmed, offerBlik, lockId, digest, stripeRequest, type Attempt } from "@/lib/assistant/blik";
import { recordAuditLog } from "@/lib/audit";
import { moneyCents } from "@/lib/banking/allocation";
import { assertAccountingPeriodsOpen } from "@/lib/accounting-period";
import { warsawDate } from "@/lib/scheduling";
export async function POST(req: Request) {
  const fail = (status: number) => json({ ok: false }, { status });
  const companyId = new URL(req.url).searchParams.get("companyId");
  if (!objectId(companyId)) return fail(400);
  const c = merchant(companyId),
    signature = req.headers.get("stripe-signature");
  if (!c || !signature) return fail(400);
  let event: Stripe.Event;
  try {
    event = new Stripe(c.key).webhooks.constructEvent(await boundedText(req, 524288), signature, c.webhook, 300);
  } catch {
    return fail(400);
  }
  if (event.livemode !== c.live || (event.account && event.account !== c.account)) return fail(400);
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type))
    return json({ ignored: true });
  const source = event.data.object as Stripe.Checkout.Session,
    invoiceId = source.metadata?.invoiceId;
  if (!objectId(invoiceId) || source.metadata?.companyId !== companyId || !source.metadata.fpAttempt)
    return json({ ignored: true });
  if (!/^cs_(live|test)_[a-zA-Z0-9]+$/.test(source.id)) return fail(400);
  const where = { id: lockId(companyId, invoiceId), companyId, userId: c.ownerId, action: "blik.v1" };
  try {
    const record = await prisma.workspaceCommand.findFirst({ where });
    const a = record?.result as Attempt | undefined;
    if (
      !a ||
      a.session !== source.id ||
      a.nonce !== source.metadata.fpAttempt ||
      a.account !== c.account ||
      a.live !== c.live
    )
      return fail(409);
    if (a.settled) return json({ received: true });
    const s = await stripeRequest(
      c.key,
      "checkout/sessions/" + source.id + "?expand[]=payment_intent.latest_charge",
    );
    const proof = confirmed(s, a);
    if (!proof || proof.paidAt.getTime() > Date.now() + 300000 || !Number.isFinite(proof.paidAt.getTime()))
      return fail(409);
    if (!c.live) return json({ test: true, received: true });
    await prisma.$transaction(async (tx) => {
      const access = await companyWriteAccess(tx, c.ownerId, companyId, "canRecordPayments");
      if (access.company.userId !== c.ownerId || access.role !== "owner") throw Error();
      const prior = await tx.workspaceCommand.findFirst({ where });
      if (prior?.payloadHash === "paid:" + source.id) return;
      if (prior?.payloadHash !== source.id) throw Error();
      const i = await tx.invoice.findFirst({
        where: { id: invoiceId, sellerCompanyId: companyId, userId: c.ownerId },
        include: { payments: { select: { amount: true } } },
      });
      const proposal = i && offerBlik(i);
      if (
        !i ||
        !proposal ||
        proposal.due !== a.due ||
        proposal.version !== a.version ||
        i.payments.reduce((n, p) => n + moneyCents(p.amount), 0) > moneyCents(i.paidAmount ?? 0)
      )
        throw Error();
      await assertAccountingPeriodsOpen(tx, [
        { companyId, issueDate: i.issueDate },
        { companyId, issueDate: warsawDate(proof.paidAt) },
      ]);
      const paymentId = digest("stripe/" + c.account + "/" + proof.id).slice(0, 24);
      await tx.paymentRecord.create({
        data: {
          id: paymentId,
          userId: c.ownerId,
          invoiceId,
          paidAt: proof.paidAt,
          method: "blik",
          amount: a.due / 100,
          note: "Stripe BLIK · " + proof.id,
        },
      });
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { paymentStatus: "paid", status: "paid", paidAmount: i.totalGross, version: a.version + 1 },
      });
      await tx.workspaceCommand.update({
        where: { id: where.id },
        data: { result: { ...a, settled: true }, payloadHash: "paid:" + source.id },
      });
      await recordAuditLog({
        client: tx,
        companyId,
        userId: c.ownerId,
        entityType: "invoice",
        entityId: invoiceId,
        documentId: invoiceId,
        action: "payment_registered",
        description: "Potwierdzona wpłata BLIK",
        details: { paymentId, method: "blik", currency: "PLN", amount: a.due / 100 },
      });
    });
    return json({ received: true });
  } catch {
    return fail(503);
  }
}
