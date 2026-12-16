import { createHash, createHmac, timingSafeEqual } from "node:crypto";
export const smsChannel = "smsapi-v1";
export function smsConfig(company: string) {
  try {
    const c = JSON.parse(process.env.FP_SMS || "{}")[company];
    if (
      typeof c?.token === "string" &&
      c.token.length >= 20 &&
      typeof c.from === "string" &&
      /^[a-zA-Z0-9 ]{1,11}$/.test(c.from)
    )
      return {
        token: String(c.token),
        from: String(c.from),
        ...(typeof c.reportKey === "string" && c.reportKey.length >= 32 ? { reportKey: String(c.reportKey) } : {}),
      };
  } catch {
    return;
  }
}
export function localPhone(value?: string | null) {
  const n = (value || "").replace(/[ ()-]/g, "").replace(/^(?:\+48|0048)/, "");
  return /^[4-8]\d{8}$/.test(n) ? "48" + n : "";
}
export const recipientKey = (id: string, phone: string) =>
  "target:" +
  createHash("sha256")
    .update(id + "/" + phone)
    .digest("hex");
export async function smsSubmit(
  c: NonNullable<ReturnType<typeof smsConfig>>,
  phone: string,
  number: string,
  date: string,
  event: string,
  delivery?: string,
) {
  const reports = delivery && c.reportKey ? reportOptions(delivery, c.reportKey, event) : null;
  const message =
    "Przypomnienie o fakturze " +
    number.replace(/[\r\n]/g, " ").slice(0, 40) +
    ". Termin " +
    date +
    ". Jesli zaplacono, prosimy pominac.";
  const res = await fetch("https://api.smsapi.pl/sms.do", {
    method: "POST",
    headers: { Authorization: "Bearer " + c.token },
    body: new URLSearchParams({
      to: phone,
      from: c.from,
      message,
      format: "json",
      encoding: "utf-8",
      idx: createHash("sha256").update(event).digest("hex").slice(0, 32),
      check_idx: "1",
      ...(reports || {}),
    }),
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  const result = await res.json();
  if (!res.ok || result.error || !result.list?.[0]?.id || result.list[0].error)
    throw Error("Brak potwierdzenia SMSAPI.");
  return { success: true, messageId: String(result.list[0].id) };
}

export function reportId(id: string, key: string, event: string) {
  return (
    id +
    createHmac("sha256", key)
      .update("delivery:" + id + ":" + event)
      .digest("hex")
  );
}
function reportOptions(id: string, key: string, event: string) {
  const url = new URL("/api/due-reminders/report", process.env.APP_URL || process.env.URL || "");
  if (url.protocol !== "https:" || url.username || url.password || !/^[a-f0-9]{24}$/.test(id))
    throw Error("Sprawdź konfigurację raportów SMS.");
  return { notify_url: url.href, idx: reportId(id, key, event) };
}
export function authenticReport(id: string, key: string, event: string, idx: string) {
  return /^[a-f0-9]{88}$/.test(idx) && timingSafeEqual(Buffer.from(idx), Buffer.from(reportId(id, key, event)));
}
export function reportState(code: string) {
  if (code === "404") return "sms_delivered";
  if (code === "402") return "sms_expired";
  if (["405", "406", "407", "412"].includes(code)) return "sms_failed";
  if (["401", "408"].includes(code)) return "sms_unknown";
}
