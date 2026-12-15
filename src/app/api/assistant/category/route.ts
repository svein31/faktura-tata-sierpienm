import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ApiError, handleApiError, json, readJson } from "@/lib/api";
import { companyAccess } from "@/lib/company-write";
import { classify } from "@/lib/assistant/classification";
export async function POST(req: Request) {
  try {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "Zaloguj się.");
    const b = await readJson(req);
    const { company } = await companyAccess(prisma, user.id, b.companyId, "canExport");
    const examples = await prisma.expense.findMany({
      where: { companyId: company.id, workflowStatus: { in: ["verified", "sent_to_accountant"] } },
      select: { contractorName: true, nip: true, totalGross: true, currency: true, category: true },
      orderBy: { issueDate: "desc" },
      take: 500,
    });
    return json({
      prediction: classify(
        {
          contractorName: String(b.contractorName || "").slice(0, 160),
          nip: String(b.nip || "").slice(0, 20),
          currency: String(b.currency || ""),
          totalGross: Number(String(b.totalGross || "").replace(",", ".")),
        },
        examples,
      ),
    });
  } catch (e) {
    return handleApiError(e);
  }
}
