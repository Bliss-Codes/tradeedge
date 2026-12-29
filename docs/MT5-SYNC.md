# MT5 auto-sync: easy setup (recommended)

1. One time, in Vercel → Settings → Environment Variables: add `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Settings → API → service_role) and redeploy. If your database was created before December 2026, also run `supabase/20261104_mt5_links.sql` and `supabase/20261227_trade_charts.sql` in the Supabase SQL editor. New databases already have both.
2. In TradeEdge open **Accounts → Add account → Connect MetaTrader 5**, pick the account, and **download the EA**. It already contains your site address and a private link for that account, so there is nothing to type.
3. Put it in MT5 (File → Open Data Folder → MQL5/Experts), compile in MetaEditor (F7), allow your site under Tools → Options → Expert Advisors → Allow WebRequest, drag it on any chart, and turn on Algo Trading.
4. The drawer turns green ("Connected") within a minute. The Accounts table shows live status, MT5 login, balance and last update.

Repeat for each MT5 login (each account gets its own EA file). `MT5_SYNC_SECRET` is no longer required; the steps below are the older manual method and still work.

---

# MT5 → TradeEdge auto-sync (free)

Every trade you close in MT5 appears in TradeEdge automatically. One-time setup, ~10 minutes.

## 1. Two env vars in Vercel
Vercel → your project → Settings → Environment Variables → add:

| Name | Value |
|---|---|
| `MT5_SYNC_SECRET` | Any long random string (e.g. from https://randomkeygen.com). You'll paste the same value into the EA. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase dashboard → Project Settings → API → **service_role** key. ⚠️ Server-only secret — never put it in the EA or share it. |

Then **Redeploy** (Deployments → ⋯ → Redeploy) so the vars take effect.

## 2. Install the EA in MT5
1. In MT5: **File → Open Data Folder** → `MQL5/Experts/` → copy `public/TradeEdgeSync.mq5` there.
2. In MT5: **Tools → MetaQuotes Language Editor** (F4) → open the file → **Compile** (F7). Zero errors expected.
3. Back in MT5: **Tools → Options → Expert Advisors** → tick **Allow WebRequest for listed URL** and add your site, e.g. `https://your-app.vercel.app`.

## 3. Attach + configure
Drag **TradeEdgeSync** from the Navigator onto any chart (one chart is enough — it hears all trades on the account). In the Inputs tab:

| Input | Value |
|---|---|
| `WebhookURL` | `https://your-app.vercel.app/api/mt5` |
| `SecretKey` | the same value as `MT5_SYNC_SECRET` |
| `UserId` | TradeEdge → **Settings → MT5 auto-sync** |
| `AccountId` | same place — the TradeEdge account these trades belong to |
| `BackfillDays` | how much history to import on start (default 30; set 0 to disable) |

Make sure the **Algo Trading** button (toolbar) is ON. The EA prints its activity in the **Experts** tab.

## What syncs
- Fires when a position **closes** (including partial closes — each close logs its own portion, with its share of the entry commission).
- Sends: pair, direction, entry/exit prices, open and close time (UTC), lot size, SL/TP, how it closed, commission, swap, and the **actual $ profit** after costs.
- **R uses the stop you started with.** Moving a stop to breakeven no longer changes R.
- **A chart for every trade**: the candles before, during and after it, drawn with entry, stop, target and exit. From those candles TradeEdge measures the most it went against you, the best it reached before your exit, and how far it went afterwards.
- "After your exit" covers the next 24 hours of trading (longer for trades held over a day, at most 5 days; 5 hours on 1-minute charts), so that number arrives later. A winner is followed only until price returns to your original stop.
- Synced trades arrive marked **Needs review** and carry an `mt5-sync` tag.
- No duplicates: each MT5 deal has a fixed id, and positions you already brought in with a history report are recognised.
- A send that fails (no internet, server busy) is tried again on its own.

## Limits (honest ones)
- Syncs only while **your MT5 terminal is running**. Trades closed while it was off are picked up when MT5 starts again (set `BackfillDays` accordingly).
- MT5 does not keep a history of stop changes. If you add a stop after entry, the EA must be running to see it. If it only sees the trade after the stop went to breakeven, R is unknown and stays out of R stats until you edit it.
- One link, one MT5 login. If you log in to another account in the same terminal, its trades are refused instead of landing in the wrong place. New login for the same account? Accounts → EA sync details → Make a new link.
- Best and worst price come from 1-minute candles and leave out the first and last minute, so very short trades can read slightly low.
- Times use your broker's current offset from UTC. Trades backfilled from before a clock change can be an hour off.
- Strategy, grade, emotions, screenshots stay manual — that's your journaling.
