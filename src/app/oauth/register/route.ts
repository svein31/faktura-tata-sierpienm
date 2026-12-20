import { sameOrigin, bounded, throttle, mac, registerClient, oauthError, failure } from "@/lib/mcp/access";
import { ApiError, json } from "@/lib/api";
export async function POST(req: Request) {
  try {
    const base = sameOrigin(req);
    await throttle(req, "register");
    const body = JSON.parse(await bounded(req));
    const list = body?.redirect_uris,
      method = body?.token_endpoint_auth_method ?? "none";
    if (!Array.isArray(list) || list.length !== 1 || typeof list[0] !== "string")
      return oauthError("invalid_redirect_uri");
    const id = registerClient(list[0], method, base);
    return json(
      {
        client_id: id,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        ...(method === "none" ? {} : { client_secret: mac("secret", id), client_secret_expires_at: 0 }),
        redirect_uris: list,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: method,
        scope: "invoices",
      },
      { status: 201 },
    );
  } catch (e) {
    return e instanceof SyntaxError || (e instanceof ApiError && e.status === 400)
      ? oauthError("invalid_client_metadata")
      : failure(e);
  }
}
