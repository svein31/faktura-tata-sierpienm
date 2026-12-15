import { timingSafeEqual, createHash } from "node:crypto";
import { ApiError } from "@/lib/api";
import { objectId } from "@/lib/company-scope";
// One independent secret for each trusted mail relay. Never use a sender address as proof of identity.
export function mailbox(id: unknown, config = process.env.FP_INBOXES) {
  if (!config || !objectId(id)) return;
  try {
    const s = JSON.parse(config)[id];
    if (
      !s ||
      typeof s.token !== "string" ||
      s.token.trim().length < 32 ||
      !objectId(s.ownerId) ||
      typeof s.address !== "string" ||
      !/^\S+@[^@\s]+\.[^@\s]+$/.test(s.address)
    )
      return;
    return {
      address: s.address as string,
      ownerId: s.ownerId as string,
      token: s.token as string,
      ocr: s.ocr === true,
    };
  } catch {
    return;
  }
}
export function mailboxAuth(req: Request) {
  const id = req.headers.get("x-fp-inbox");
  if (id === null) return;
  const box = mailbox(id);
  const digest = (s: string) => createHash("sha256").update(s).digest();
  if (
    !box ||
    !timingSafeEqual(digest(req.headers.get("authorization") || ""), digest("Bearer " + box.token)) ||
    req.headers.has("cookie") ||
    req.headers.has("x-capture-code")
  )
    throw new ApiError(403, "Nieprawidłowa integracja.");
  return { companyId: id, userId: box.ownerId, ocr: box.ocr };
}
