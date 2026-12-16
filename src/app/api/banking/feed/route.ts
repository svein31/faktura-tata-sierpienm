import { requireRecentAuth } from "@/lib/security-policy";
import { prisma } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { ApiError, handleApiError, json } from "@/lib/api";
import { companyAccess } from "@/lib/company-write";
import { activeFeed, changeConsent } from "@/lib/banking/consent";
import { readJson } from "@/lib/api";
import { readBankFeed } from "@/lib/banking/feed";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const q = new URL(req.url).searchParams;
    const { company } = await companyAccess(prisma, user.id, q.get("companyId"), "canRecordPayments");
    const feed = await activeFeed(company.id, process.env.BANK_STATEMENT_FEEDS);
    if (q.get("read") !== "1" || !feed) return json({ available: !!feed });
    const [accounts, profile] = await Promise.all([
      prisma.companyBankAccount.findMany({ where: { companyId: company.id }, select: { accountNumber: true } }),
      prisma.companyProfile.findUnique({ where: { id: company.id }, select: { bankAccount: true } }),
    ]);
    try {
      const content = await readBankFeed(feed, [
        ...accounts.map((a) => a.accountNumber),
        profile?.bankAccount || "",
      ]);
      await companyAccess(prisma, user.id, company.id, "canRecordPayments");
      return json({ available: true, content });
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(502, "Nie udało się odczytać wyciągu. Sprawdź źródło lub wczytaj plik ręcznie.");
    }
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    await requireRecentAuth(user.id);
    const body = await readJson(req);
    if (typeof body.companyId !== "string" || typeof body.action !== "string")
      throw new ApiError(400, "Wybierz firmę i operację.");
    return json(
      await changeConsent(
        body.companyId,
        user.id,
        body.action,
        req.headers.get("origin") || new URL(req.url).origin,
      ),
    );
  } catch (e) {
    if (e instanceof ApiError) return handleApiError(e);
    return json({ error: "Nie udało się potwierdzić połączenia z bankiem." }, { status: 502 });
  }
}
