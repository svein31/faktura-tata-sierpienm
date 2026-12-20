import { issuer, scope, failure } from "@/lib/mcp/access";
import { json } from "@/lib/api";
export function GET(req: Request) {
  try {
    const base = issuer(req.headers);
    return json({
      issuer: base,
      authorization_endpoint: base + "/oauth/authorize",
      token_endpoint: base + "/oauth/token",
      registration_endpoint: base + "/oauth/register",
      revocation_endpoint: base + "/oauth/revoke",
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      scopes_supported: [scope],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
    });
  } catch (e) {
    return failure(e);
  }
}
