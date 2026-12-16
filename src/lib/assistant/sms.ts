import { createHash } from "node:crypto";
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
      return { token: String(c.token), from: String(c.from) };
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
) {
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
    }),
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  const result = await res.json();
  if (!res.ok || result.error || !result.list?.[0]?.id || result.list[0].error)
    throw Error("Brak potwierdzenia SMSAPI.");
  return { success: true, messageId: String(result.list[0].id) };
}
