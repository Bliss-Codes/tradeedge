import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHash, timingSafeEqual } from "crypto";
import type { Trade } from "@/lib/types";
import { dealToTrade, fillFromDeal, isPartial, positionKey, syncedTradeId, type IncomingDeal } from "@/lib/mt5sync";
import { buildChart, fillRuns, type ChartMeasures, type IncomingChart } from "@/lib/tradeChart";

/**
 * MT5 → TradeEdge sync endpoint.
 *
 * The TradeEdgeSync EA posts here: closed deals, the candles around each one,
 * and a check asking which recent trades still need candles. Auth is a
 * per-account link token, or the older shared secret (MT5_SYNC_SECRET), in the
 * x-sync-key header. Inserts use the
 * Supabase service-role key (server-only env var) with deterministic ids
 * (mt5-{login}-{ticket}) so re-sends and backfills never duplicate.
 *
 * Required Vercel env vars:
 *   MT5_SYNC_SECRET            — any long random string; same value goes in the EA input
 *   SUPABASE_SERVICE_ROLE_KEY  — Supabase dashboard → Settings → API → service_role
 */

interface SyncBody {
  login?: number | string;
  userId?: string;
  accountId?: string;
  deals?: IncomingDeal[];
  /** Candles for one closed deal. */
  chart?: IncomingChart;
  /** Recent closing deals: which of these still need candles? Never creates a trade. */
  check?: CheckItem[];
  heartbeat?: boolean;
  server?: string;
  balance?: number;
}

/** Constant-time secret check (hashes first so lengths always match). */
function safeEqual(a: string | null, b: string): boolean {
  if (a === null) return false;
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

interface CheckItem {
  ticket: number | string;
  positionId?: number | string;
}

interface Owner {
  sb: SupabaseClient;
  userId: string;
  accountId: string;
  login?: number | string;
}

const inChunks = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** This account's trades by id, and by the position key an MT5 report import gives them. */
async function findTrades({ sb, userId, accountId }: Owner, ids: string[], keys: string[]) {
  const byId = new Map<string, Trade>();
  const byKey = new Map<string, Trade>();
  const read = async (column: string, values: string[]) => {
    for (const part of inChunks(Array.from(new Set(values)), 100)) {
      const { data, error } = await sb.from("trades").select("data").eq("user_id", userId).in(column, part);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        const t = row.data as Trade;
        if (t.accountId !== accountId) continue;
        byId.set(t.id, t);
        if (t.externalId) byKey.set(t.externalId, t);
      }
    }
  };
  await read("id", ids);
  if (keys.length) await read("data->>externalId", keys);
  return { byId, byKey };
}

async function saveTrades({ sb, userId }: Owner, trades: Trade[]) {
  // Only where the row still exists, so a trade deleted meanwhile is not brought back.
  for (const part of inChunks(trades, 10)) {
    const results = await Promise.all(
      part.map((t) => sb.from("trades").update({ data: t, updated_at: new Date().toISOString() }).eq("user_id", userId).eq("id", t.id))
    );
    const failed = results.find((x) => x.error);
    if (failed?.error) throw new Error(failed.error.message);
  }
}

/**
 * Which of these trades have no candles (needCharts) or only the part up to the exit (openCharts).
 * Also puts finished measurements back on a trade that lost them to a save from an old browser tab.
 */
async function chartState(o: Owner, wanted: { ticket: number | string; trade: Trade }[]) {
  const needCharts: number[] = [];
  const openCharts: number[] = [];
  const have = new Map<string, { complete: boolean; measures: ChartMeasures }>();
  for (const part of inChunks(wanted.map((w) => w.trade.id), 100)) {
    const { data, error } = await o.sb.from("trade_charts").select("trade_id, complete, measures").eq("user_id", o.userId).in("trade_id", part);
    // Table not created yet: trades still sync, only the charts wait.
    if (error) return { needCharts, openCharts, charts: "Run supabase/20261227_trade_charts.sql in Supabase to turn on charts." };
    for (const r of data ?? []) have.set(r.trade_id as string, { complete: Boolean(r.complete), measures: (r.measures ?? {}) as ChartMeasures });
  }
  const healed: Trade[] = [];
  for (const { ticket, trade } of wanted) {
    const c = have.get(trade.id);
    if (!c) needCharts.push(Number(ticket));
    else if (!c.complete) openCharts.push(Number(ticket));
    const filled = c && fillRuns(trade, c.measures);
    if (filled) healed.push(filled);
  }
  if (healed.length) await saveTrades(o, healed);
  return { needCharts, openCharts };
}

async function receiveDeals(o: Owner, incoming: IncomingDeal[]) {
  const deals = incoming.filter((d) => d && d.ticket != null && d.symbol && d.openTimeUtc && (d.direction === "long" || d.direction === "short") && Number.isFinite(+d.profit));
  if (!deals.length) return { received: 0, inserted: 0 };

  const keyOf = (d: IncomingDeal) => positionKey(d, o.login);
  const { byId, byKey } = await findTrades(o, deals.map((d) => syncedTradeId(o.login, d.ticket)), deals.flatMap((d) => keyOf(d) ?? []));

  const fresh = new Map<string, Trade>();
  const updates = new Map<string, Trade>();
  const wanted: { ticket: number | string; trade: Trade }[] = [];
  for (const d of deals) {
    const id = syncedTradeId(o.login, d.ticket);
    const own = byId.get(id);
    const imported = own ? undefined : byKey.get(keyOf(d) ?? "");
    // A report import already logged this whole position: its partial closes are inside that row.
    if (imported && isPartial(d)) continue;
    const known = own ?? imported;
    if (known) {
      const filled = fillFromDeal(updates.get(known.id) ?? known, d, o.login);
      if (filled) updates.set(known.id, filled);
      if (d.positionId != null) wanted.push({ ticket: d.ticket, trade: filled ?? updates.get(known.id) ?? known });
    } else {
      const t = dealToTrade(d, o.accountId, o.login);
      fresh.set(id, t);
      if (d.positionId != null) wanted.push({ ticket: d.ticket, trade: t });
    }
  }

  let inserted = 0;
  if (fresh.size) {
    // Deterministic ids + ignoreDuplicates: two sends at once can't log a trade twice.
    const rows = Array.from(fresh.values()).map((t) => ({ id: t.id, user_id: o.userId, data: t }));
    const { data, error } = await o.sb.from("trades").upsert(rows, { onConflict: "id", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(error.message);
    inserted = data?.length ?? 0;
  }
  if (updates.size) await saveTrades(o, Array.from(updates.values()));
  return { received: deals.length, inserted, updated: updates.size, ...(await chartState(o, wanted)) };
}

async function receiveChart(o: Owner, raw: IncomingChart): Promise<{ status: number; body: Record<string, unknown> }> {
  const key = positionKey(raw, o.login);
  const id = syncedTradeId(o.login, raw.ticket);
  const { byId, byKey } = await findTrades(o, [id], key ? [key] : []);
  const trade = byId.get(id) ?? byKey.get(key ?? "");
  // Deleted from the journal since: nothing to attach it to, and nothing to retry.
  if (!trade) return { status: 200, body: { saved: false, reason: "No such trade" } };
  const chart = buildChart(raw, trade);
  if (!chart) return { status: 400, body: { error: "Unreadable candles" } };
  const { measures, complete, ...data } = chart;
  const { error } = await o.sb
    .from("trade_charts")
    .upsert({ user_id: o.userId, trade_id: trade.id, complete, measures, data, updated_at: new Date().toISOString() }, { onConflict: "user_id,trade_id" });
  if (error) return { status: 500, body: { error: error.message } };
  const filled = fillRuns(trade, measures);
  if (filled) await saveTrades(o, [filled]);
  return { status: 200, body: { saved: true, complete } };
}

async function checkCharts(o: Owner, items: CheckItem[]) {
  const list = items.slice(0, 500).filter((x) => x && /^\d+$/.test(String(x.ticket)));
  const closes = new Map<string, number>();
  for (const x of list) closes.set(String(x.positionId), (closes.get(String(x.positionId)) ?? 0) + 1);
  // An imported row covers the whole position, so it only takes candles when there was one close.
  const keyOf = (x: CheckItem) => (closes.get(String(x.positionId)) === 1 ? positionKey(x, o.login) : undefined);
  const { byId, byKey } = await findTrades(o, list.map((x) => syncedTradeId(o.login, x.ticket)), list.flatMap((x) => keyOf(x) ?? []));
  const wanted = list.flatMap((x) => {
    const trade = byId.get(syncedTradeId(o.login, x.ticket)) ?? byKey.get(keyOf(x) ?? "");
    return trade ? [{ ticket: x.ticket, trade }] : [];
  });
  return chartState(o, wanted);
}

/**
 * Health check: open https://your-app.vercel.app/api/mt5 in a browser.
 * Shows which pieces are configured without leaking any secrets.
 */
export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: "POST deals here from the TradeEdgeSync EA",
    configured: {
      MT5_SYNC_SECRET: Boolean(process.env.MT5_SYNC_SECRET), // optional (legacy mode)
      SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      NEXT_PUBLIC_SUPABASE_URL: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    },
  });
}

export async function POST(req: NextRequest) {
  const legacySecret = process.env.MT5_SYNC_SECRET; // optional now: per-account tokens replace it
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!serviceKey || !url) {
    return NextResponse.json({ error: "Sync not configured. Set SUPABASE_SERVICE_ROLE_KEY in Vercel and redeploy." }, { status: 500 });
  }

  let body: SyncBody;
  try {
    body = (await req.json()) as SyncBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const key = req.headers.get("x-sync-key") ?? "";

  let userId: string;
  let accountId: string;
  let linkToken: string | null = null;

  if (/^[a-f0-9]{48}$/.test(key)) {
    // Per-account link token (the easy path).
    const { data: link } = await supabase.from("mt5_links").select("user_id, account_id, revoked, login").eq("token", key).maybeSingle();
    if (!link || link.revoked) return NextResponse.json({ error: "Invalid sync key" }, { status: 401 });
    userId = link.user_id as string;
    accountId = link.account_id as string;
    linkToken = key;
    // MT5 keeps the EA running when you switch logins. Without this, the next login's
    // trades would land in the wrong account.
    if (link.login && body.login != null && String(link.login) !== String(body.login)) {
      return NextResponse.json(
        { error: `This link belongs to MT5 login ${link.login}, but MT5 is logged in as ${body.login}. Download a separate EA for that login in TradeEdge → Accounts.` },
        { status: 409 }
      );
    }
  } else if (legacySecret && safeEqual(key, legacySecret)) {
    // Legacy shared secret + ids in the body.
    if (!body.userId || !body.accountId) return NextResponse.json({ error: "Missing userId or accountId" }, { status: 400 });
    userId = body.userId;
    accountId = body.accountId;
  } else {
    return NextResponse.json({ error: "Invalid sync key" }, { status: 401 });
  }

  const touchLink = async () => {
    if (!linkToken) return;
    const patch: Record<string, unknown> = { last_seen: new Date().toISOString() };
    if (body.login != null) patch.login = String(body.login);
    if (typeof body.server === "string") patch.server = body.server.slice(0, 80);
    if (typeof body.balance === "number" && Number.isFinite(body.balance)) patch.balance = body.balance;
    await supabase.from("mt5_links").update(patch).eq("token", linkToken);
  };

  if (body.heartbeat) {
    await touchLink();
    return NextResponse.json({ ok: true });
  }
  await touchLink();

  const owner: Owner = { sb: supabase, userId, accountId, login: body.login };
  try {
    if (Array.isArray(body.deals)) return NextResponse.json(await receiveDeals(owner, body.deals));
    if (body.chart) {
      const r = await receiveChart(owner, body.chart);
      return NextResponse.json(r.body, { status: r.status });
    }
    if (Array.isArray(body.check)) return NextResponse.json(await checkCharts(owner, body.check));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sync failed" }, { status: 500 });
  }
  return NextResponse.json({ error: "Missing deals" }, { status: 400 });
}
