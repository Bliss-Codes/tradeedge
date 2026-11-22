import { createClient } from "@supabase/supabase-js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createJournalServer } from "@/lib/mcp/journalServer";
import { loadJournal, type JournalData } from "@/lib/mcp/data";

const notFound = () => new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** Serves one stateless MCP request for an already-authorised journal. */
export async function serveJournalMcp(req: Request, load: () => Promise<JournalData>): Promise<Response> {
  const server = createJournalServer(load);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(req);
  const headers = new Headers(res.headers);
  headers.set("cache-control", "no-store");
  headers.set("x-robots-tag", "noindex");
  return new Response(res.body, { status: res.status, headers });
}

/** Token → owner lookup, then serve. Every failure is the same 404 so tokens can't be probed. */
export async function handleMcpRequest(req: Request, token: string | null): Promise<Response> {
  // Stateless server with no server-initiated messages: no SSE stream, no sessions.
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey || !token || !/^[a-f0-9]{48}$/.test(token)) return notFound();

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: row } = await supabase.from("mcp_tokens").select("user_id, hide_money, revoked, last_used").eq("token", token).maybeSingle();
  if (!row || row.revoked) return notFound();

  // Record use at most once a minute.
  const last = row.last_used ? new Date(row.last_used as string).getTime() : 0;
  if (Date.now() - last > 60_000) void supabase.from("mcp_tokens").update({ last_used: new Date().toISOString() }).eq("token", token);

  return serveJournalMcp(req, () => loadJournal(supabase, row.user_id as string, row.hide_money === true));
}
