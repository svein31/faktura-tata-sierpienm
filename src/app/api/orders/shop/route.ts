import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ApiError, json, handleApiError } from "@/lib/api";
import { companyAccess } from "@/lib/company-write";
import { sources, shopPage } from "@/lib/assistant/shops";
export async function GET(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const params = new URL(req.url).searchParams;
    const { company } = await companyAccess(prisma, user.id, params.get("companyId"), "canManageIntegrations");
    await companyAccess(prisma, user.id, company.id, "canIssueInvoices");
    const list = sources(company.id),
      name = params.get("shop");
    if (!name) return json({ list });
    const shop = list.find((k) => k === name);
    if (!shop) throw new ApiError(404, "Brak połączenia.");
    const page = await shopPage(shop, company.id, params.get("cursor") || "");
    const saved = await prisma.order.findMany({
      where: { companyId: company.id, number: { in: page.orders.map((o) => o.number) } },
      select: { number: true, currency: true, totalGross: true },
    });
    await companyAccess(prisma, user.id, company.id, "canManageIntegrations");
    await companyAccess(prisma, user.id, company.id, "canIssueInvoices");
    return json({
      ...page,
      orders: page.orders.map((o) => {
        const match = saved.find((r) => r.number === o.number);
        return {
          ...o,
          imported: !!match,
          changed: !!match && (match.currency !== o.currency || match.totalGross !== o.amount),
        };
      }),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
