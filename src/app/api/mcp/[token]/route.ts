import { handleMcpRequest } from "@/lib/mcp/http";

// Private, revocable MCP endpoint: the token in the URL is the credential.
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Ctx = { params: { token: string } };
const handler = (req: Request, ctx: Ctx) => handleMcpRequest(req, ctx.params.token);
export { handler as GET, handler as POST, handler as DELETE };
