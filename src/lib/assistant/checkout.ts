import type { Invoice } from "@prisma/client";
import { isAccountingInvoice } from "../accountant-summary";
import { moneyCents } from "../banking/allocation";
// The merchant owns the checkout, the invoicing app never collects or redirects money to its subscription account.
export async function checkoutLink(
  invoice: Invoice,
  config = process.env.FP_MERCHANT_SESSIONS,
  transport = fetch,
) {
  try {
    if (
      !invoice.sellerCompanyId ||
      !config ||
      invoice.type !== "sale" ||
      !isAccountingInvoice(invoice) ||
      !invoice.issuedAt ||
      invoice.isCorrection ||
      invoice.isProforma ||
      invoice.currency !== "PLN" ||
      invoice.status === "paid" ||
      invoice.paymentStatus === "paid" ||
      invoice.documentStatus === "ready"
    )
      return;
    const company = JSON.parse(config)[invoice.sellerCompanyId];
    const session = company?.sessions?.[invoice.id];
    if (!company?.readKey || !/^cs_(test|live)_[a-zA-Z0-9]+$/.test(session) || company.ownerId !== invoice.userId)
      return;
    const due = moneyCents(invoice.totalGross ?? 0) - moneyCents(invoice.paidAmount ?? 0);
    if (due <= 0) return;
    const res = await transport("https://api.stripe.com/v1/checkout/sessions/" + session, {
      headers: { Authorization: "Bearer " + company.readKey },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return;
    const d = await res.json();
    if (
      d.id !== session ||
      d.livemode !== session.startsWith("cs_live_") ||
      d.mode !== "payment" ||
      d.currency !== "pln" ||
      d.amount_total !== due ||
      d.metadata?.invoiceId !== invoice.id ||
      d.metadata?.companyId !== invoice.sellerCompanyId ||
      d.metadata?.version !== String(invoice.version) ||
      d.payment_status !== "unpaid" ||
      d.status !== "open" ||
      !(d.expires_at > Date.now() / 1000) ||
      typeof d.url !== "string"
    )
      return;
    const url = new URL(d.url);
    if (
      url.origin !== "https://checkout.stripe.com" ||
      url.username ||
      url.password ||
      url.pathname !== "/c/pay/" + session
    )
      return;
    return { url: url.href, amount: due / 100, test: !d.livemode };
  } catch {
    return;
  }
}
