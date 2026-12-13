"use client";

import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/stores/useApp";
import { supabase } from "@/lib/supabase/client";
import { Button, Card, SectionTitle } from "@/components/ui/primitives";
import { buildAuditPack } from "@/lib/auditPack";
import { download } from "@/lib/csv";

interface TokenRow {
  token: string;
  label: string | null;
  hide_money: boolean;
  revoked: boolean;
  created_at: string;
  last_used: string | null;
}

const newToken = () => {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
};

export function AiAccess() {
  const user = useApp((s) => s.user);
  const [rows, setRows] = useState<TokenRow[]>([]);
  const [label, setLabel] = useState("");
  const [hideMoney, setHideMoney] = useState(false);
  const [msg, setMsg] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const [packHideMoney, setPackHideMoney] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !user) return;
    const { data, error } = await supabase.from("mcp_tokens").select("*").order("created_at", { ascending: false });
    if (error) setMsg(error.message.includes("mcp_tokens") ? "Run supabase/20261105_mcp_tokens.sql in the Supabase SQL editor first." : error.message);
    else setRows((data ?? []) as TokenRow[]);
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const url = (t: string) => `${window.location.origin}/api/mcp/${t}`;

  const create = async () => {
    if (!supabase || !user) return;
    setMsg("");
    const { error } = await supabase.from("mcp_tokens").insert({ token: newToken(), label: label.trim() || "AI assistant", hide_money: hideMoney });
    if (error) { setMsg(error.message); return; }
    setLabel("");
    await load();
  };
  const revoke = async (t: string) => { await supabase?.from("mcp_tokens").update({ revoked: true }).eq("token", t); await load(); };
  const remove = async (t: string) => { await supabase?.from("mcp_tokens").delete().eq("token", t); await load(); };
  const copy = async (text: string, note: string) => {
    try { await navigator.clipboard.writeText(text); setMsg(note); } catch { setMsg(text); }
  };

  return (
    <Card>
      <SectionTitle>AI access (MCP)</SectionTitle>
      {!supabase || !user ? (
        <p className="text-sm text-mute">
          A live connection (MCP) lets Claude and other AI apps query your journal directly. It needs cloud mode (Supabase) and a signed-in account, because the AI
          connects to your deployed site. Until then, use the audit pack below.
        </p>
      ) : (
        <>
          <p className="mb-3 text-sm text-mute">
            Give an AI app read-only access to your journal so it can analyse your trading. Create a link per app and paste it where the app asks for a remote MCP server URL.
            <span className="text-warn"> The link is the password: anyone who has it can read your journal. Revoke it if it leaks.</span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (e.g. Claude)" className="rounded-xl border border-edge bg-surface/40 px-3 py-2 text-sm" />
            <label className="flex items-center gap-2 rounded-xl border border-edge bg-surface/40 px-3 py-2 text-sm text-mute">
              <input type="checkbox" checked={hideMoney} onChange={(e) => setHideMoney(e.target.checked)} />
              Hide dollar amounts (R only)
            </label>
          </div>
          <div className="mt-3"><Button onClick={create}>Create AI link</Button></div>
          {msg && <p className="mt-2 text-xs text-warn">{msg}</p>}

          <div className="mt-4 space-y-2">
            {rows.map((r) => (
              <div key={r.token} className="rounded-xl border border-edge bg-surface/40 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-ink">{r.label} {r.revoked && <span className="text-xs text-neg">· revoked</span>}</div>
                    <div className="text-xs text-mute">{r.hide_money ? "R only" : "includes $"} · {r.last_used ? `last used ${new Date(r.last_used).toLocaleString()}` : "never used"}</div>
                  </div>
                  <div className="flex gap-2">
                    {!r.revoked && <Button variant="ghost" onClick={() => copy(url(r.token), "Link copied. Treat it like a password.")}>Copy link</Button>}
                    {!r.revoked && <Button variant="ghost" onClick={() => setShown(shown === r.token ? null : r.token)}>{shown === r.token ? "Hide setup" : "Setup"}</Button>}
                    {!r.revoked && <Button variant="ghost" onClick={() => revoke(r.token)}>Revoke</Button>}
                    <Button variant="ghost" onClick={() => remove(r.token)}>Delete</Button>
                  </div>
                </div>
                {shown === r.token && (
                  <div className="mt-3 space-y-2 border-t border-edge pt-3 text-xs text-mute">
                    <p><span className="text-ink">Claude (claude.ai / desktop / mobile):</span> Customize → Connectors → Add custom connector → paste the link, leave sign-in off.</p>
                    <p><span className="text-ink">Claude Code:</span></p>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-edge bg-card px-2 py-1.5">
                      <code className="truncate font-mono text-[11px] text-ink">claude mcp add --transport http tradeedge {url(r.token)}</code>
                      <Button variant="ghost" onClick={() => copy(`claude mcp add --transport http tradeedge ${url(r.token)}`, "Command copied.")}>Copy</Button>
                    </div>
                    <p><span className="text-ink">Other AI apps:</span> anything that accepts a remote MCP (Streamable HTTP) URL can use the same link.</p>
                    <p>Then ask things like &quot;review my last week&quot;, &quot;which session loses me the most R?&quot; or &quot;what are my biggest leaks?&quot;.</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Works in every mode, and with any AI chat: no connection, just a file to upload. */}
      <div className="mt-5 border-t border-edge pt-4">
        <div className="text-sm font-medium text-ink">Audit pack for any AI chat</div>
        <p className="mt-1 text-sm text-mute">
          One file with your stats, the trade-by-trade audit, how far trades ran, breaches, strategies, reviews and every trade. Upload it to Claude, ChatGPT or
          Gemini and ask for an audit. The instructions for the AI are inside. Nothing is sent anywhere until you upload it.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            variant="ghost"
            onClick={() => {
              const s = useApp.getState();
              const md = buildAuditPack({ trades: s.trades, accounts: s.accounts, strategies: s.strategies, reviews: s.reviews, hideMoney: packHideMoney });
              download(`tradeedge-audit-${new Date().toISOString().slice(0, 10)}.md`, md, "text/markdown");
            }}
          >
            Download audit pack
          </Button>
          <label className="flex items-center gap-2 text-sm text-mute">
            <input type="checkbox" checked={packHideMoney} onChange={(e) => setPackHideMoney(e.target.checked)} />
            Hide dollar amounts (R only)
          </label>
        </div>
      </div>
    </Card>
  );
}
