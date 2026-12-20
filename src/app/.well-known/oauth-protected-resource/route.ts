import { issuer, scope, failure } from "@/lib/mcp/access";
import { json } from "@/lib/api";
export function GET(req: Request) {
  try {
    const base = issuer(req.headers);
    return json({
      resource: base + "/mcp",
      resource_name: "FakturaProsto",
      authorization_servers: [base],
      scopes_supported: [scope],
      bearer_methods_supported: ["header"],
    });
  } catch (e) {
    return failure(e);
  }
}
