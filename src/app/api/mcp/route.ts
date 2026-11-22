import { handleMcpRequest } from "@/lib/mcp/http";

// Same server for clients that can send "Authorization: Bearer <token>" instead of a secret URL.
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const handler = (req: Request) => {
  const m = /^Bearer\s+([a-f0-9]{48})$/i.exec(req.headers.get("authorization") ?? "");
  return handleMcpRequest(req, m ? m[1].toLowerCase() : null);
};
export { handler as GET, handler as POST, handler as DELETE };
