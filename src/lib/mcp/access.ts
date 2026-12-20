import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { McpConnection, Prisma } from "@prisma/client";
import { companyAccess, companyWriteAccess } from "@/lib/company-write";
import { ApiError, json } from "@/lib/api";
import { prisma } from "@/lib/db";
import { rateLimitShared } from "@/lib/rate-limit";

export const scope = "invoices";
export const newId = () => randomBytes(16).toString("hex");
export const hash = (s: string) => createHash("sha256").update(s).digest("base64url");
export function mac(context: string, value: string) {
  const key = process.env.MCP_SIGNING_SECRET || process.env.NEXTAUTH_SECRET || process.env.DATABASE_URL;
  if (!key) throw Error("Missing configuration");
  return createHmac("sha256", key)
    .update("fakturaprosto:mcp:v1:" + context + "\0" + value)
    .digest("base64url");
}
export function equal(a: string | undefined | null, b: string) {
  if (!a || !b) return false;
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function issuer(headers: Pick<Headers, "get">) {
  const host = headers.get("host")?.toLowerCase();
  if (host && /^(localhost|127\.0\.0\.1):[0-9]{1,5}$/.test(host)) return "http://" + host;
  if (host !== "fakturaprosto.pl") throw new ApiError(400, "Użyj adresu https://fakturaprosto.pl");
  return "https://fakturaprosto.pl";
}
export function sameOrigin(req: Request, strict = false) {
  const base = issuer(req.headers);
  const origin = req.headers.get("origin");
  if ((origin !== null || strict) && origin !== base) throw new ApiError(403, "Niedozwolone źródło.");
  return base;
}
export async function bounded(req: Request, format = "application/json") {
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== format)
    throw new ApiError(415, "Nieprawidłowy format.");
  const reader = req.body?.getReader();
  if (!reader) throw new ApiError(400, "Brak danych.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 65536) {
      await reader.cancel();
      throw new ApiError(413, "Za duże żądanie.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
export function single(p: URLSearchParams) {
  for (const k of p.keys()) if (p.getAll(k).length !== 1) throw new ApiError(400, "Powtórzony parametr.");
  return Object.fromEntries(p);
}
export async function throttle(req: Request, context: string, max = 120) {
  const r = await rateLimitShared(req, { windowMs: 60000, max }, "mcp:" + context);
  if (!r.allowed) throw new ApiError(429, "Limit żądań.");
}
export function oauthError(code: string, status = 400) {
  return json(
    { error: code },
    { status, headers: { Pragma: "no-cache", ...(status === 429 ? { "Retry-After": "60" } : {}) } },
  );
}
export function failure(e: unknown) {
  return e instanceof ApiError
    ? oauthError(e.status === 429 ? "temporarily_unavailable" : "invalid_request", e.status)
    : oauthError("server_error", 500);
}
export function provider(uri: string) {
  if (uri === "https://claude.ai/api/mcp/auth_callback") return "Claude";
  if (
    uri === "https://chatgpt.com/connector_platform_oauth_redirect" ||
    /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,160}$/.test(uri)
  )
    return "ChatGPT";
  throw new ApiError(400, "Nieobsługiwany adres powrotu.");
}
// Stateless dynamic registration. The exact callback and method are signed,
// never inferred from an arbitrary client name or user-provided website.
export function registerClient(redirect: string, method: string, base: string) {
  provider(redirect);
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method))
    throw new ApiError(400, "Nieznana metoda.");
  const key = [newId(), method, Buffer.from(redirect).toString("base64url")].join(".");
  return key + "." + mac("client", base + "|" + key);
}
export function clientInfo(id: string, base: string) {
  if (typeof id !== "string" || id.length > 600) throw new ApiError(400, "Nieznany klient.");
  const [nonce, method, raw, sig, ...extra] = id.split(".");
  if (extra.length || !nonce || !raw || !equal(sig, mac("client", base + "|" + [nonce, method, raw].join("."))))
    throw new ApiError(400, "Nieznany klient.");
  const redirect = Buffer.from(raw, "base64url").toString();
  return { redirect, method, name: provider(redirect) };
}
export function authRequest(p: Record<string, string>, base: string) {
  const client = clientInfo(p.client_id, base);
  if (
    p.response_type !== "code" ||
    client.redirect !== p.redirect_uri ||
    p.code_challenge_method !== "S256" ||
    !/^[\w-]{43}$/.test(p.code_challenge || "") ||
    !p.state ||
    p.state.length > 2048 ||
    /[\x00-\x1f]/.test(p.state) ||
    (p.scope !== undefined &&
      p.scope
        .trim()
        .split(/\s+/)
        .some((s) => s && s !== scope && s !== "offline_access")) ||
    (p.resource !== undefined && p.resource !== base + "/mcp")
  )
    throw new ApiError(400, "Sprawdź konfigurację OAuth i PKCE.");
  return client;
}
export function ticket(session: string, query: string) {
  const body = JSON.stringify([Date.now(), newId(), query]);
  return Buffer.from(body).toString("base64url") + "." + mac("consent", session + "|" + body);
}
export function unpack(session: string, value: string, base: string) {
  const [raw, sig, ...others] = value.split(".");
  const body = Buffer.from(raw, "base64url").toString();
  if (others.length || !equal(sig, mac("consent", session + "|" + body)))
    throw new ApiError(400, "Rozpocznij łączenie od nowa.");
  const [issued, id, query] = JSON.parse(body) as [number, string, string];
  if (Date.now() - issued > 600000 || Date.now() < issued)
    throw new ApiError(400, "Zgoda wygasła. Zacznij ponownie.");
  const p = single(new URLSearchParams(query));
  return { id, p, client: authRequest(p, base) };
}
export function credential(kind: "code" | "access" | "refresh", id: string) {
  return "mcp_" + kind + "." + id + "." + randomBytes(32).toString("base64url");
}
export function credentialId(kind: string, token: string) {
  const match = /^mcp_(code|access|refresh)\.([a-f0-9]{32})\.[\w-]{43}$/.exec(token);
  return match && match[1] === kind ? match[2] : null;
}
export async function owner(tx: Prisma.TransactionClient, userId: string, companyId: string, write = false) {
  const access = await (write ? companyWriteAccess : companyAccess)(
    tx,
    userId,
    companyId,
    "canManageIntegrations",
  );
  if (access.company.userId !== userId || access.role !== "owner")
    throw new ApiError(403, "Wymagana własna firma.");
}
export async function live(g: McpConnection, tx: Prisma.TransactionClient = prisma) {
  if (g.expiresAt.getTime() <= Date.now()) return false;
  const session = await tx.session.findUnique({
    where: { id: g.sessionId },
    select: {
      userId: true,
      expiresAt: true,
      mfaVerifiedAt: true,
      user: {
        select: {
          mfa: { select: { enabledAt: true } },
          emailVerificationRequiredAt: true,
          emailVerifiedAt: true,
        },
      },
    },
  });
  if (
    !session ||
    session.userId !== g.userId ||
    session.expiresAt.getTime() <= Date.now() ||
    (session.user.emailVerificationRequiredAt && !session.user.emailVerifiedAt)
  )
    return false;
  const enabled = session.user.mfa?.enabledAt;
  return !enabled || enabled.getTime() === session.mfaVerifiedAt?.getTime();
}
export async function granted(req: Request, base: string) {
  const token = /^Bearer (.+)$/i.exec(req.headers.get("authorization") || "")?.[1] || "";
  const id = credentialId("access", token);
  if (!id) return null;
  const g = await prisma.mcpConnection.findUnique({ where: { id } });
  if (
    !g ||
    !equal(g.accessHash, hash(token)) ||
    g.resource !== base + "/mcp" ||
    !g.accessUntil ||
    g.accessUntil.getTime() <= Date.now() ||
    !(await live(g))
  )
    return null;
  return g;
}
