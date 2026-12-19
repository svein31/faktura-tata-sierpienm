import { randomUUID, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { json } from "@/lib/api";
import { scheduledReceipts } from "@/lib/ksef/receipts";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const actual = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + process.env.CRON_SECRET);
  if (!process.env.CRON_SECRET || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return json({ error: "Brak dostępu." }, { status: 401 });
  if (process.env.KSEF_PAUSE_RECEIPTS === "true") return json({ paused: true });
  const started = Date.now();
  let processed = 0,
    failed = 0;
  while (processed + failed < 6 && Date.now() - started < 12000) {
    const plan = await prisma.ksefReceiptPlan.findFirst({
      where: { interval: { gt: 0 }, nextRun: { lte: new Date() } },
      orderBy: { nextRun: "asc" },
    });
    if (!plan) break;
    const lease = randomUUID();
    const claim = await prisma.ksefReceiptPlan.updateMany({
      where: {
        id: plan.id,
        ownerId: plan.ownerId,
        lease: plan.lease,
        nextRun: plan.nextRun,
        interval: plan.interval,
      },
      data: { lease, nextRun: new Date(Date.now() + 180000) },
    });
    if (!claim.count) continue;
    const where = { id: plan.id, lease };
    try {
      const result = await scheduledReceipts({ ...plan, lease });
      const cursor = new Date(result.syncedTo);
      const delay = Date.now() - cursor.getTime() > 300000 ? 60000 : plan.interval * 3600000;
      await prisma.ksefReceiptPlan.updateMany({
        where,
        data: { cursor, lastOk: new Date(), lease: "", outcome: "ok", nextRun: new Date(Date.now() + delay) },
      });
      processed++;
    } catch {
      await prisma.ksefReceiptPlan.updateMany({
        where,
        data: { outcome: "error", lease: "", nextRun: new Date(Date.now() + 900000) },
      });
      failed++;
    }
  }
  return json({ processed, failed });
}
