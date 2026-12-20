import { tokenRequest } from "@/lib/mcp/token";
export const POST = (req: Request) => tokenRequest(req, false);
