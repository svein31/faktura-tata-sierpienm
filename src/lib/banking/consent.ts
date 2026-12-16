import { createHash, randomBytes } from "node:crypto";
import { ApiError } from "../api";
import { prisma } from "../db";
import { companyAccess, companyWriteAccess } from "../company-write";
import { boundedText } from "../assistant/provider-http";
import { rateLimitSubject } from "../rate-limit";
import { bankFeed } from "./feed";
const uuid = (x: unknown): x is string =>
  typeof x === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
function options(id: string, raw = process.env.BANK_STATEMENT_FEEDS) {
  try {
    const c = JSON.parse(raw || "{}")[id];
    if (
      c?.provider !== "gocardless" ||
      c.accountId ||
      typeof c.refresh !== "string" ||
      c.refresh.length < 20 ||
      typeof c.institutionId !== "string" ||
      !/^[-A-Za-z0-9_]{3,128}$/.test(c.institutionId) ||
      !/^[a-f0-9]{24}$/.test(c.ownerId) ||
      !Number.isInteger(c.days ?? 7) ||
      (c.days ?? 7) < 1 ||
      (c.days ?? 7) > 31
    )
      return;
    const origin = new URL(c.origin);
    if (origin.protocol !== "https:" || origin.origin !== c.origin) return;
    return {
      ownerId: String(c.ownerId),
      institutionId: c.institutionId as string,
      refresh: String(c.refresh),
      origin: origin.origin,
      days: Number(c.days ?? 7),
    };
  } catch {}
}
type State = { ref: string; request: string; account?: string };
const where = (companyId: string, userId: string) => ({
  id: createHash("sha256")
    .update("consent:" + companyId + ":" + userId)
    .digest("hex")
    .slice(0, 24),
  companyId,
  userId,
  action: "ais.v1",
});
async function consent(companyId: string, c: NonNullable<ReturnType<typeof options>>) {
  const row = await prisma.workspaceCommand.findFirst({ where: where(companyId, c.ownerId) });
  const state = row?.result as State | undefined;
  if (state && uuid(state.request) && row?.payloadHash === c.institutionId) return state;
}
export async function consentView(companyId: string, userId: string) {
  const c = options(companyId);
  if (!c || c.ownerId !== userId) return;
  const s = await consent(companyId, c);
  return { institution: c.institutionId, status: s?.account ? "linked" : s ? "pending" : "off" };
}
export async function activeFeed(companyId: string, raw = process.env.BANK_STATEMENT_FEEDS) {
  const direct = bankFeed(companyId, raw);
  if (direct) return direct;
  const c = options(companyId, raw);
  if (!c) return;
  const s = await consent(companyId, c);
  if (!uuid(s?.account)) return;
  const firm = await prisma.companyProfile.findFirst({
    where: { id: companyId, userId: c.ownerId },
    select: { id: true },
  });
  if (!firm) return;
  return { provider: "gocardless" as const, refresh: c.refresh, days: c.days, accountId: s.account };
}
export function bankUrl(link: string) {
  const url = new URL(link);
  if (
    url.origin !== "https://ob.gocardless.com" ||
    url.username ||
    url.password ||
    !url.pathname.startsWith("/psd2/start/")
  )
    throw new ApiError(502, "Nieoczekiwany adres operatora.");
  return url.href;
}
export async function changeConsent(companyId: string, userId: string, action: unknown, origin: string) {
  const c = options(companyId);
  const check = await companyAccess(prisma, userId, companyId, "canManageIntegrations");
  if (
    !c ||
    c.origin !== origin ||
    check.company.userId !== userId ||
    userId !== c.ownerId ||
    check.role !== "owner"
  )
    throw new ApiError(403, "Tylko właściciel skonfigurowanej firmy może połączyć rachunek.");
  if (!(await rateLimitSubject(companyId, { max: 12, windowMs: 3600000 }, "ais-consent")).allowed)
    throw new ApiError(429, "Limit zmian połączenia. Spróbuj później.");
  const old = await consent(companyId, c),
    query = where(companyId, userId);
  if (
    !["start", "finish", "disconnect"].includes(String(action)) ||
    (action === "start" && old) ||
    (action !== "start" && !old)
  )
    throw new ApiError(409, "Odśwież stan połączenia.");
  const signal = AbortSignal.timeout(14000);
  let token = "";
  async function call(path: string, method = "GET", body?: unknown) {
    const r = await fetch("https://bankaccountdata.gocardless.com/api/v2/" + path, {
      method,
      signal,
      redirect: "error",
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (method === "DELETE" && (r.ok || r.status === 404)) return {};
    if (!r.ok) throw new ApiError(502, "Bank nie potwierdził operacji. Sprawdź dostęp lub limit zapytań.");
    return JSON.parse(await boundedText(r, 250000));
  }
  token = (await call("token/refresh/", "POST", { refresh: c.refresh })).access;
  if (typeof token !== "string" || !token.trim()) throw new ApiError(502, "Brak autoryzacji.");
  let state: State | undefined, link: string | undefined;
  if (action === "start") {
    const ref = randomBytes(16).toString("hex");
    const data = await call("requisitions/", "POST", {
      institution_id: c.institutionId,
      reference: ref,
      redirect: c.origin + "/settings/integrations",
      user_language: "PL",
    });
    if (!uuid(data.id) || data.reference !== ref || data.institution_id !== c.institutionId)
      throw new ApiError(502, "Nie można zweryfikować nowej zgody.");
    link = bankUrl(data.link);
    state = { ref, request: data.id };
  } else if (old && action === "finish") {
    const data = await call("requisitions/" + old.request + "/");
    if (
      data.id !== old.request ||
      data.reference !== old.ref ||
      data.institution_id !== c.institutionId ||
      data.status !== "LN" ||
      !Array.isArray(data.accounts) ||
      data.accounts.length !== 1 ||
      !uuid(data.accounts[0])
    )
      throw new ApiError(409, "Dokończ zgodę w banku. Zaznacz dokładnie jeden rachunek firmowy.");
    const account = data.accounts[0];
    const details = await call("accounts/" + account + "/");
    const normalize = (text: string) => text.replace(/\s/g, "").toUpperCase().replace(/^PL/, "");
    const bank = await prisma.companyProfile.findUniqueOrThrow({
      where: { id: companyId },
      select: { bankAccount: true, bankAccounts: { select: { accountNumber: true } } },
    });
    if (
      details.id !== account ||
      details.status !== "READY" ||
      !details.iban ||
      ![bank.bankAccount, ...bank.bankAccounts.map((a) => a.accountNumber)].some(
        (n) => n && normalize(n) === normalize(details.iban),
      )
    )
      throw new ApiError(409, "Rachunek nie jest gotowy lub nie należy do listy firmy.");
    state = { ...old, account };
  } else if (old && action === "disconnect") {
    await call("requisitions/" + old.request + "/", "DELETE");
  } else throw new ApiError(400, "Nieznana operacja.");
  await prisma.$transaction(async (tx) => {
    const access = await companyWriteAccess(tx, userId, companyId, "canManageIntegrations");
    if (access.company.userId !== userId) throw new ApiError(403, "Brak dostępu.");
    const entry = await tx.workspaceCommand.findFirst({ where: query });
    if ((entry?.result as State | undefined)?.ref !== old?.ref)
      throw new ApiError(409, "Zmiana zgody w innej karcie. Odśwież widok.");
    if (entry) await tx.workspaceCommand.delete({ where: { id: query.id } });
    if (state)
      await tx.workspaceCommand.create({ data: { ...query, payloadHash: c.institutionId, result: state } });
  });
  return { link, bank: await consentView(companyId, userId) };
}
