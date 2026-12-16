import type { Invoice } from "@prisma/client";
import { createHash } from "node:crypto";
import { ApiError } from "../api";
import { isAccountingInvoice } from "../accountant-summary";
import { moneyCents } from "../banking/allocation";
import { invoiceTotals } from "../format";
import type { InvoiceLine } from "../types";
export function merchant(companyId: string, raw = process.env.FP_BLIK) {
  try {
    const c = JSON.parse(raw || "{}")[companyId];
    if (
      !c ||
      !/^acct_[a-zA-Z0-9]{6,}$/.test(c.account) ||
      !/^[a-f0-9]{24}$/.test(c.ownerId) ||
      !/^(sk|rk)_(live|test)_[A-Za-z0-9]{12,}$/.test(c.key) ||
      !/^whsec_[A-Za-z0-9]{12,}$/.test(c.webhook)
    )
      return;
    const live = c.key.split("_")[1] === "live";
    if (
      live !== c.live ||
      (live && process.env.CONTEXT && process.env.CONTEXT !== "production") ||
      c.key === process.env.STRIPE_SECRET_KEY ||
      c.webhook === process.env.STRIPE_WEBHOOK_SECRET
    )
      return;
    const origin = new URL(c.origin);
    if (origin.protocol !== "https:" || origin.origin !== c.origin) return;
    return {
      live,
      account: String(c.account),
      key: String(c.key),
      webhook: String(c.webhook),
      ownerId: String(c.ownerId),
      origin: origin.origin,
    };
  } catch {
    return;
  }
}
export function offerBlik(i: Invoice) {
  try {
    if (
      !i.sellerCompanyId ||
      !i.shareToken ||
      !i.issuedAt ||
      i.isCorrection ||
      !isAccountingInvoice(i) ||
      i.type !== "sale" ||
      i.paymentMethod !== "blik" ||
      i.currency !== "PLN" ||
      i.paymentStatus === "paid" ||
      ["draft", "paid", "cancelled"].includes(i.status) ||
      i.documentStatus === "ready" ||
      !i.version
    )
      return;
    const c = merchant(i.sellerCompanyId);
    if (
      !c ||
      c.ownerId !== i.userId ||
      JSON.parse(process.env.FP_MERCHANT_SESSIONS || "{}")[i.sellerCompanyId]?.sessions?.[i.id]
    )
      return;
    const total = moneyCents(invoiceTotals({ lines: i.lines as unknown as InvoiceLine[] }).gross),
      paid = moneyCents(i.paidAmount ?? 0),
      due = total - paid;
    if (total !== moneyCents(i.totalGross ?? 0) || paid < 0 || due < 200 || due > 99999999) return;
    return { due, test: !c.live, version: i.version };
  } catch {
    return;
  }
}
export const digest = (key: string) => createHash("sha256").update(key).digest("hex");
export const lockId = (companyId: string, id: string) => digest("blik-v1/" + companyId + "/" + id).slice(0, 24);
export type Attempt = {
  companyId: string;
  invoiceId: string;
  version: number;
  due: number;
  live: boolean;
  account: string;
  nonce: string;
  session?: string;
  settled?: boolean;
};
export function matches(s: Record<string, unknown>, a: Attempt) {
  const meta = s.metadata as Record<string, unknown> | null;
  return (
    typeof s.id === "string" &&
    s.id.startsWith(a.live ? "cs_live_" : "cs_test_") &&
    (!a.session || s.id === a.session) &&
    s.livemode === a.live &&
    s.mode === "payment" &&
    s.amount_total === a.due &&
    s.currency === "pln" &&
    meta?.fpAttempt === a.nonce &&
    meta?.invoiceId === a.invoiceId &&
    meta?.companyId === a.companyId &&
    meta?.version === String(a.version) &&
    Array.isArray(s.payment_method_types) &&
    s.payment_method_types.length === 1 &&
    s.payment_method_types[0] === "blik"
  );
}
export function openUrl(s: Record<string, unknown>, a: Attempt) {
  if (
    !matches(s, a) ||
    s.status !== "open" ||
    s.payment_status !== "unpaid" ||
    typeof s.expires_at !== "number" ||
    s.expires_at <= Date.now() / 1000 ||
    typeof s.url !== "string"
  )
    return;
  const u = new URL(s.url);
  if (u.origin === "https://checkout.stripe.com" && !u.username && !u.password && u.pathname === "/c/pay/" + s.id)
    return u.href;
}
export function confirmed(s: Record<string, unknown>, a: Attempt) {
  const pi = s.payment_intent as Record<string, unknown>,
    charge = pi?.latest_charge as Record<string, unknown>;
  if (
    !matches(s, a) ||
    !a.session ||
    s.payment_status !== "paid" ||
    s.status !== "complete" ||
    pi?.status !== "succeeded" ||
    pi.amount_received !== a.due ||
    pi.currency !== "pln" ||
    charge?.paid !== true ||
    charge.refunded !== false ||
    charge.amount_refunded !== 0 ||
    charge.disputed !== false ||
    charge.amount !== a.due ||
    charge.currency !== "pln" ||
    !Number.isSafeInteger(charge.created) ||
    typeof charge.id !== "string" ||
    !/^ch_[a-zA-Z0-9]+$/.test(charge.id)
  )
    return;
  return { paidAt: new Date(Number(charge.created) * 1000), id: charge.id };
}
export function sessionBody(c: NonNullable<ReturnType<typeof merchant>>, a: Attempt, expires: number) {
  return new URLSearchParams({
    mode: "payment",
    "payment_method_types[0]": "blik",
    "line_items[0][price_data][currency]": "pln",
    "line_items[0][price_data][unit_amount]": String(a.due),
    "line_items[0][price_data][product_data][name]": "Opłacenie faktury",
    "line_items[0][quantity]": "1",
    success_url: c.origin + "/platnosc.html",
    expires_at: String(expires),
    "metadata[fpAttempt]": a.nonce,
    "metadata[companyId]": a.companyId,
    "metadata[invoiceId]": a.invoiceId,
    "metadata[version]": String(a.version),
  });
}
export async function stripeRequest(key: string, path: string, body?: URLSearchParams, nonce?: string) {
  const response = await fetch("https://api.stripe.com/v1/" + path, {
    method: body ? "POST" : "GET",
    body,
    headers: { Authorization: "Bearer " + key, ...(nonce ? { "Idempotency-Key": nonce } : {}) },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8500),
  });
  if (!response.ok)
    throw new ApiError(502, "Operator nie potwierdził operacji. Sprawdź płatność przed ponowieniem.");
  return (await response.json()) as Record<string, unknown>;
}
