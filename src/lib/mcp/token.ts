import { prisma } from "@/lib/db";
import { json } from "@/lib/api";
import {
  sameOrigin,
  scope,
  bounded,
  throttle,
  clientInfo,
  single,
  mac,
  hash,
  equal,
  credentialId,
  credential,
  oauthError,
  failure,
  live,
} from "./access";

export async function tokenRequest(req: Request, revoke: boolean) {
  try {
    const base = sameOrigin(req);
    await throttle(req, "token", 240);
    const p = single(new URLSearchParams(await bounded(req, "application/x-www-form-urlencoded")));
    const auth = req.headers.get("authorization");
    const basic = auth?.startsWith("Basic ") ? Buffer.from(auth.slice(6), "base64").toString().split(":") : [];
    const client = basic[0] || p.client_id;
    if (!client || (p.client_id && client !== p.client_id) || (auth && (basic.length !== 2 || p.client_secret)))
      return oauthError("invalid_client", 401);
    const info = clientInfo(client, base);
    const method = auth ? "client_secret_basic" : p.client_secret ? "client_secret_post" : "none";
    if (
      info.method !== method ||
      (method !== "none" && !equal(basic[1] || p.client_secret, mac("secret", client)))
    )
      return oauthError("invalid_client", 401);
    if (p.resource !== undefined && p.resource !== base + "/mcp") return oauthError("invalid_target");
    if (revoke) {
      const refresh = credentialId("refresh", p.token);
      const id = refresh || credentialId("access", p.token);
      if (id)
        await prisma.mcpConnection.deleteMany({
          where: { id, client, ...(refresh ? { refreshHash: hash(p.token) } : { accessHash: hash(p.token) }) },
        });
      return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    const initial = p.grant_type === "authorization_code";
    if (!initial && p.grant_type !== "refresh_token") return oauthError("unsupported_grant_type");
    const raw = initial ? p.code : p.refresh_token;
    const id = credentialId(initial ? "code" : "refresh", raw);
    if (!id) return oauthError("invalid_grant");
    const g = await prisma.mcpConnection.findUnique({ where: { id } });
    if (
      !g ||
      g.client !== client ||
      g.resource !== base + "/mcp" ||
      !equal(initial ? g.codeHash : g.refreshHash, hash(raw)) ||
      !(await live(g))
    )
      return oauthError("invalid_grant");
    if (
      initial &&
      (g.codeUntil.getTime() <= Date.now() ||
        p.redirect_uri !== g.redirect ||
        !/^[a-zA-Z0-9._~-]{43,128}$/.test(p.code_verifier || "") ||
        !equal(g.challenge, hash(p.code_verifier)))
    )
      return oauthError("invalid_grant");
    const access = credential("access", id),
      refresh = credential("refresh", id);
    const ttl = Math.min(1800, Math.floor((g.expiresAt.getTime() - Date.now()) / 1000));
    if (ttl < 1) return oauthError("invalid_grant");
    // Only the first redemption of this code or refresh token wins.
    const changed = await prisma.mcpConnection.updateMany({
      where: {
        id,
        client,
        expiresAt: { gt: new Date() },
        ...(initial ? { codeHash: hash(raw), codeUntil: { gt: new Date() } } : { refreshHash: hash(raw) }),
      },
      data: {
        codeHash: null,
        accessHash: hash(access),
        accessUntil: new Date(Date.now() + ttl * 1000),
        refreshHash: hash(refresh),
        lastUsed: new Date(),
      },
    });
    if (changed.count !== 1) return oauthError("invalid_grant");
    return json(
      { access_token: access, token_type: "Bearer", refresh_token: refresh, scope, expires_in: ttl },
      { headers: { Pragma: "no-cache" } },
    );
  } catch (e) {
    return failure(e);
  }
}
