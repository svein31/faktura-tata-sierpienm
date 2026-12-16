import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./db";
import { recordAuditLog } from "./audit";
export function platform(value: string) {
  const os = /android/i.test(value)
    ? "Android"
    : /iphone|ipad/i.test(value)
      ? "iOS"
      : /windows/i.test(value)
        ? "Windows"
        : /mac os/i.test(value)
          ? "macOS"
          : /linux/i.test(value)
            ? "Linux"
            : "Inny system";
  const browser = /edg\//i.test(value)
    ? "Edge"
    : /opr\//i.test(value)
      ? "Opera"
      : /firefox|fxios/i.test(value)
        ? "Firefox"
        : /chrome|crios/i.test(value)
          ? "Chrome"
          : /safari/i.test(value)
            ? "Safari"
            : "Przeglądarka";
  return browser + " · " + os;
}
export async function accessEvent(req: Request, userId: string, success: boolean) {
  try {
    const raw = req.headers.get("cookie")?.match(/(?:^|;\s*)fp_device=([0-9a-f]{48})(?:;|$)/)?.[1];
    const marker = raw || randomBytes(24).toString("hex");
    const device = createHash("sha256")
      .update(userId + ":" + marker)
      .digest("hex");
    const known =
      success &&
      raw &&
      (await prisma.auditLog.findFirst({
        where: { userId, entityType: "access", entityId: device, action: { in: ["access.new", "access.ok"] } },
        select: { id: true },
      }));
    await recordAuditLog({
      userId,
      entityId: success ? device : "unknown",
      entityType: "access",
      action: success ? (known ? "access.ok" : "access.new") : "access.failed",
      description: platform(req.headers.get("user-agent") || ""),
    });
    return success ? marker : undefined;
  } catch {
    console.warn("Nie udało się zapisać zdarzenia dostępu.");
  }
}
