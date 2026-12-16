import { ApiError } from "../api";
import { parseBankAmount } from "../banking/allocation";
export const shops = ["Allegro", "WooCommerce", "Shopify", "BaseLinker"] as const;
export type Shop = (typeof shops)[number];
type Config = { token: string; site?: string; key?: string };
export type Summary = { number: string; amount: number; currency: string };
type Row = Record<string, unknown>;
const row = (v: unknown): Row => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Row) : {});
export function sources(companyId: string, raw = process.env.FP_SHOPS) {
  try {
    const c = JSON.parse(raw || "{}")[companyId];
    return shops.filter((k) => typeof c?.[k]?.token === "string" && c[k].token.length > 0);
  } catch {
    return [];
  }
}
function number(v: unknown) {
  if (typeof v !== "string" && typeof v !== "number") return null;
  return parseBankAmount(String(v));
}
export function ordersFrom(platform: Shop, payload: unknown, limit = 30): Summary[] {
  const data = row(payload);
  const records =
    platform === "Allegro"
      ? data.checkoutForms
      : platform === "Shopify"
        ? row(row(data.data).orders).nodes
        : platform === "BaseLinker"
          ? data.orders
          : payload;
  if (!Array.isArray(records) || data.errors || data.status === "ERROR")
    throw new ApiError(502, "Sklep nie udostępnił zamówień.");
  const seen = new Set<string>();
  return records
    .flatMap((v) => {
      const o = row(v);
      const amount =
        platform === "Allegro"
          ? row(row(o.summary).totalToPay)
          : platform === "Shopify"
            ? row(row(o.currentTotalPriceSet).shopMoney)
            : {};
      const id =
        platform === "Allegro"
          ? o.id
          : platform === "Shopify"
            ? o.name
            : platform === "BaseLinker"
              ? o.order_id
              : o.number;
      let total = number(platform === "WooCommerce" ? o.total : amount.amount);
      if (
        platform === "Shopify" &&
        (o.test === true || ["REFUNDED", "VOIDED"].includes(String(o.displayFinancialStatus)))
      )
        return [];
      if (platform === "BaseLinker" && Array.isArray(o.products) && o.products.length) {
        let cents = 0;
        for (const p of o.products) {
          const price = number(row(p).price_brutto),
            qty = number(row(p).quantity);
          if (price == null || !qty || !Number.isInteger(qty)) return [];
          cents += Math.round(price * 100) * qty;
        }
        const delivery = number(o.delivery_price);
        if (delivery === null) return [];
        total = (cents + Math.round(delivery * 100)) / 100;
      }
      const currency = String(amount.currencyCode ?? amount.currency ?? o.currency ?? "");
      if (
        !total ||
        total > 1e9 ||
        !["PLN", "EUR", "USD"].includes(currency) ||
        !["number", "string"].includes(typeof id) ||
        !/^[-a-zA-Z0-9._/#]{1,60}$/.test(String(id)) ||
        seen.has(String(id)) ||
        o.cancelledAt ||
        ["cancelled", "CANCELLED", "refunded", "failed", "trash"].includes(String(o.status))
      )
        return [];
      seen.add(String(id));
      return [{ number: platform + "/" + String(id), amount: total, currency }];
    })
    .slice(0, limit);
}
export async function collectOrders(platform: Shop, companyId: string) {
  return (await shopPage(platform, companyId)).orders;
}
export async function shopPage(platform: Shop, companyId: string, cursor = "") {
  if (
    cursor &&
    (platform === "Shopify"
      ? !/^[a-zA-Z0-9+\/_=-]{1,1024}$/.test(cursor)
      : !/^\d{1,12}$/.test(cursor) || Number(cursor) < 1 || (platform !== "BaseLinker" && Number(cursor) > 1000))
  )
    throw new ApiError(400, "Nieprawidłowa strona.");
  const page = Number(cursor || 1);
  const c = JSON.parse(process.env.FP_SHOPS || "{}")[companyId][platform] as Config;
  const base: RequestInit = { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8500) };
  let url: string;
  switch (platform) {
    case "Allegro":
      url =
        "https://api.allegro.pl/order/checkout-forms?limit=30&status=READY_FOR_PROCESSING&offset=" +
        (page - 1) * 30;
      base.headers = { Authorization: "Bearer " + c.token, Accept: "application/vnd.allegro.public.v1+json" };
      break;
    case "WooCommerce": {
      const origin = new URL(c.site || "");
      if (origin.protocol !== "https:" || origin.username || origin.password || !c.key)
        throw new ApiError(503, "Sprawdź konfigurację sklepu.");
      url =
        origin.origin +
        "/wp-json/wc/v3/orders?per_page=30&status=processing&_fields=number,status,currency,total&page=" +
        page;
      base.headers = { Authorization: "Basic " + Buffer.from(c.key + ":" + c.token).toString("base64") };
      break;
    }
    case "Shopify":
      if (!/^[a-z0-9-]+\.myshopify\.com$/.test(c.site || "")) throw new ApiError(503, "Sprawdź domenę sklepu.");
      url = "https://" + c.site + "/admin/api/2026-10/graphql.json";
      base.method = "POST";
      base.headers = { "Content-Type": "application/json", "X-Shopify-Access-Token": c.token };
      base.body = JSON.stringify({
        query:
          'query Orders($after: String) { orders(first: 30, after: $after, sortKey: CREATED_AT, reverse: true, query: "status:open") { pageInfo { endCursor hasNextPage } nodes { name test displayFinancialStatus cancelledAt currentTotalPriceSet { shopMoney { amount currencyCode } } } } }',
        variables: { after: cursor || null },
      });
      break;
    case "BaseLinker":
      url = "https://api.baselinker.com/connector.php";
      base.method = "POST";
      base.headers = { "X-BLToken": c.token };
      base.body = new URLSearchParams({
        method: "getOrders",
        parameters: JSON.stringify({
          ...(cursor ? { id_from: page } : { date_confirmed_from: Math.floor(Date.now() / 1000) - 604800 }),
          get_unconfirmed_orders: false,
        }),
      });
      break;
  }
  const resp = await fetch(url, base);
  if (!resp.ok || !resp.body) throw new ApiError(502, "Sklep nie odpowiedział. Sprawdź dostęp.");
  const reader = resp.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4194304) {
      await reader.cancel();
      throw new ApiError(413, "Odpowiedź sklepu jest za duża.");
    }
    chunks.push(value);
  }
  const payload = JSON.parse(Buffer.concat(chunks).toString());
  const orders = ordersFrom(platform, payload, platform === "BaseLinker" ? 100 : 30);
  let next: string | null = null;
  if (platform === "Shopify") {
    const info = payload.data.orders.pageInfo;
    if (info?.hasNextPage && typeof info.endCursor === "string") next = info.endCursor;
  } else if (platform === "BaseLinker") {
    if (payload.orders.length === 100) {
      const last = Number(payload.orders[99].order_id);
      if (Number.isSafeInteger(last) && last >= page) next = String(last + 1);
    }
  } else if (
    page < 1000 &&
    (platform === "WooCommerce"
      ? resp.headers.has("x-wp-totalpages")
        ? Number(resp.headers.get("x-wp-totalpages")) > page
        : payload.length === 30
      : payload.checkoutForms.length === 30 && Number(payload.totalCount ?? Infinity) > page * 30)
  )
    next = String(page + 1);
  return { orders, next: next === cursor ? null : next };
}
