import { authenticReport, reportState, smsChannel, smsConfig } from "@/lib/assistant/sms";
import { prisma } from "@/lib/db";
const reply = (status: number) =>
  new Response(status === 200 ? "OK" : "ERROR", {
    status,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const [ids, keys, codes] = ["MsgId", "idx", "status"].map((k) => (query.get(k) || "").split(","));
  if (
    ids.length > 100 ||
    ids.length !== keys.length ||
    keys.length !== codes.length ||
    ids.some(
      (v, i) => !/^[-A-Za-z0-9_]{1,100}$/.test(v) || !/^[a-f0-9]{88}$/.test(keys[i]) || !/^4\d\d$/.test(codes[i]),
    )
  )
    return reply(400);
  try {
    const rows = await prisma.dueReminderDelivery.findMany({
      where: { id: { in: keys.map((k) => k.slice(0, 24)) }, channel: smsChannel },
      select: { id: true, companyId: true, eventKey: true, messageId: true, status: true },
    });
    let retry = false;
    for (const [i, idx] of keys.entries()) {
      const item = rows.find((d) => d.id === idx.slice(0, 24));
      if (!item) continue;
      const secret = smsConfig(item.companyId)?.reportKey;
      if (!secret || !authenticReport(item.id, secret, item.eventKey, idx)) continue;
      if (item.status === "sending") {
        retry = true;
        continue;
      }
      if (item.messageId !== ids[i]) continue;
      const status = reportState(codes[i]);
      if (status)
        await prisma.dueReminderDelivery.updateMany({
          where: {
            id: item.id,
            channel: smsChannel,
            companyId: item.companyId,
            messageId: ids[i],
            status: { in: ["sent", "sms_unknown"] },
          },
          data: { status },
        });
    }
    return reply(retry ? 503 : 200);
  } catch {
    return reply(503);
  }
}
