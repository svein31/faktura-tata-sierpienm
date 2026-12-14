import "server-only";
import { getApiSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ObjectId } from "mongodb";
import { operatorNotifyTo, productDb } from "./product-observability";
/** New support-only access; existing company roles and business permissions are unchanged. */
export async function isSupportOperator() {
  const session = await getApiSessionUser();
  if (!session) return false;
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { email: true, emailVerifiedAt: true } });
  const expected = (process.env.SUPPORT_OPERATOR_EMAIL || operatorNotifyTo()).trim().toLowerCase();
  if (!user?.emailVerifiedAt) return false;
  const email = user.email.trim().toLowerCase();
  if (expected && email === expected) return true;
  // Additional operators are provisioned by a private, one-time maintenance script.
  // Removing the grant or changing the email invalidates access on the next request.
  const grant = await (await productDb()).collection("_supportOperators").findOne(
    { _id: new ObjectId(session.id), email }, { projection: { _id: 1 } });
  return Boolean(grant);
}
