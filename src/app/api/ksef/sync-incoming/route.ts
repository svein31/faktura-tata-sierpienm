import { ApiError, handleApiError, json } from "@/lib/api";
import { KsefApiError } from "@/lib/ksef/client";
import { performIncomingSync } from "@/lib/ksef/receipts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** POST /api/ksef/sync-incoming — synchronizacja faktur zakupowych z KSeF (rola nabywcy). */
export async function POST(req: Request) {
  try {
    const companyId = new URL(req.url).searchParams.get('companyId');
    const result = await performIncomingSync(companyId);
    return json(result);
  } catch (error) {
    if (error instanceof KsefApiError) {
      return handleApiError(new ApiError(502, error.message, "KSEF_UPSTREAM_ERROR"));
    }
    return handleApiError(error);
  }
}
