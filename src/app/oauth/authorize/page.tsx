import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authRequest, issuer, single, ticket } from "@/lib/mcp/access";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Logo } from "@/components/logo";
import { Consent } from "@/components/mcp/consent";

export const metadata = {
  title: "Połącz asystenta AI · FakturaProsto",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function Authorize({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  let client, query;
  try {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (typeof v !== "string") throw Error();
      q.set(k, v);
    }
    query = q.toString();
    if (query.length > 6000) throw Error();
    client = authRequest(single(q), issuer(await headers()));
  } catch {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="text-xl font-semibold">Nie można potwierdzić aplikacji</h1>
        <p>Otwórz ustawienia asystenta i ponów łączenie przez OAuth z rejestracją automatyczną (DCR).</p>
      </main>
    );
  }
  const session = await getSession(undefined, false);
  if (!session) redirect("/login?next=" + encodeURIComponent("/oauth/authorize?" + query));
  const { user, sessionId } = session;
  const companies = await prisma.companyProfile.findMany({
    where: { userId: user.id },
    select: { id: true, companyName: true, nip: true },
    orderBy: { companyName: "asc" },
  });
  const record = await prisma.session.findUnique({ where: { id: sessionId }, select: { authenticatedAt: true } });
  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-8">
      <Logo />
      <Consent
        provider={client.name}
        companies={companies}
        email={user.email}
        ticket={ticket(sessionId, query)}
        verify={!record?.authenticatedAt || Date.now() - record.authenticatedAt.getTime() > 600000}
      />
    </main>
  );
}
