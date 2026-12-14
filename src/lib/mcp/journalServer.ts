import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Trade } from "@/lib/types";
import { outcomeOf } from "@/lib/types";
import {
  computeStats, dailyPnl, dedupeBySetup, executionSummary, ideaGroupSizes, ideaKeys, adherenceDetail,
  quadrantOf, setupCounts, statsByGroup, statsByHour, winLossSummary, planCheck, type Stats,
} from "@/lib/metrics";
import { auditTrades } from "@/lib/audit";
import { fieldIndex, invalidSetupFields, setupQuality } from "@/lib/quality";
import { propBusiness, payoutTotal } from "@/lib/propBusiness";
import { breachSummary } from "@/lib/breach";
import { runAfterStop, runAfterTarget, runBeforeStop } from "@/lib/runs";
import { buildInsights } from "@/lib/insights";
import { computeEdgeScore } from "@/lib/score";
import type { JournalData } from "@/lib/mcp/data";

const r2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : v === Infinity ? "infinity" : null);
const text = (obj: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(obj) }] });
const fail = (msg: string) => ({ isError: true, content: [{ type: "text" as const, text: msg }] });

const INSTRUCTIONS = `Read-only access to a trader's journal (TradeEdge).
- Counting: by default every statistic counts IDEAS, not executions. The same setup taken on several accounts is ONE trade (one loss copied to 3 accounts is one loss). Pass count_by="execution" to count every fill. Money (pnl) is always the real total across accounts.
- R is the realized R multiple (negative = loss). Trades with rrUnknown=true have no stop loss and are excluded from R statistics.
- Start with get_journal_summary, then use get_performance, breakdown, list_trades and get_trade to dig in.
- To audit or review trades: audit_trades flags every problem trade by trade (invalid setup, off-plan, no stop, oversized risk, revenge re-entries, overtrading, cut winners, long/short that contradicts the prices, prop trades held over the weekend, missing data).
- invalidSetup on a trade lists the trader's own setup fields answered with a "no setup" option (e.g. "No Clear POI"): known before entry. get_setup_quality compares valid and invalid setups and what skipping the invalid ones would have done.
- list_accounts includes challenge fees and payouts; propBusiness there is real money in (payouts) against money out (fees). get_trade_runs shows how far losers ran before the stop and winners after the target. get_breaches explains failed prop accounts.
- Each trade carries plan.status (followed / broken / unknown = imported, not reviewed yet) and plan.reasons; that is the journal's single definition of following the plan.
- ranBeforeStopR / ranAfterExitR are measured in R from entry and only exist where the trader logged them.
- Descriptive history only: findings describe past results, they are not predictions or financial advice. Small samples (under ~20 trades) deserve caution.`;

const filterShape = {
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Start date, YYYY-MM-DD (inclusive)"),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("End date, YYYY-MM-DD (inclusive)"),
  account: z.string().optional().describe("Account name (partial match) or id"),
  pair: z.string().optional().describe("Instrument, e.g. XAUUSD"),
  strategy: z.string().optional().describe("Strategy name (partial match) or id"),
  session: z.enum(["London", "New York", "Asia", "Overlap"]).optional(),
  direction: z.enum(["long", "short"]).optional(),
  outcome: z.enum(["win", "loss", "be"]).optional(),
  type: z.enum(["live", "backtest", "forward"]).optional().describe("Default: live"),
  count_by: z.enum(["idea", "execution"]).optional().describe("Default idea: copies across accounts count once"),
};
type Filters = { [K in keyof typeof filterShape]?: z.infer<(typeof filterShape)[K]> };

export function createJournalServer(load: () => Promise<JournalData>): McpServer {
  const server = new McpServer({ name: "tradeedge-journal", version: "1.2.0" }, { instructions: INSTRUCTIONS });

  // Load once per request; sanitise money if the owner chose R-only access.
  let cache: Promise<JournalData> | null = null;
  const data = () => (cache ??= load().then((d) => {
    if (!d.hideMoney) return d;
    return {
      ...d,
      accounts: d.accounts.map((a) => ({ ...a, balance: 0, dailyLossLimit: undefined, maxDrawdownLimit: undefined })),
      trades: d.trades.map((t) => ({ ...t, pnl: Math.sign(t.pnl), riskAmount: undefined, lotSize: undefined })),
    };
  }));

  const accountName = (d: JournalData, id: string) => d.accounts.find((a) => a.id === id)?.name ?? id;
  const strategyName = (d: JournalData, id?: string) => (id ? d.strategies.find((s) => s.id === id)?.name ?? id : undefined);

  function filtered(d: JournalData, f: Filters): Trade[] {
    const acc = f.account?.toLowerCase();
    const strat = f.strategy?.toLowerCase();
    const matchedAccounts = acc ? new Set(d.accounts.filter((a) => a.id === f.account || a.name.toLowerCase().includes(acc)).map((a) => a.id)) : null;
    const matchedStrats = strat ? new Set(d.strategies.filter((s) => s.id === f.strategy || s.name.toLowerCase().includes(strat)).map((s) => s.id)) : null;
    const type = f.type ?? "live";
    let list = d.trades.filter((t) => {
      const day = t.date.slice(0, 10);
      return t.type === type
        && (!f.from || day >= f.from) && (!f.to || day <= f.to)
        && (!matchedAccounts || matchedAccounts.has(t.accountId))
        && (!f.pair || t.pair.toLowerCase() === f.pair.toLowerCase())
        && (!matchedStrats || (t.strategyId && matchedStrats.has(t.strategyId)))
        && (!f.session || t.session === f.session)
        && (!f.direction || t.direction === f.direction)
        && (!f.outcome || outcomeOf(t) === f.outcome);
    });
    if ((f.count_by ?? "idea") === "idea") list = dedupeBySetup(list);
    return list;
  }

  const statRow = (s: Stats, hide: boolean) => ({
    trades: s.total, wins: s.wins, losses: s.losses, breakeven: s.breakevens,
    winRatePct: r2(s.winRate), netR: r2(s.netRR), expectancyR: r2(s.avgRR), profitFactor: r2(s.profitFactor),
    maxDrawdownR: r2(s.maxDrawdownR), bestTradeR: r2(s.largestWin), worstTradeR: r2(s.largestLoss),
    currentStreak: s.currentStreak, ...(hide ? {} : { netPnl: r2(s.netPnl) }),
  });

  const tradeRow = (d: JournalData, t: Trade, sizes: Map<string, number>, full = false) => {
    const idx = fieldIndex(d.strategies);
    const bad = invalidSetupFields(t, idx);
    const setupFields = Object.fromEntries(Object.entries(t.fieldValues ?? {}).map(([id, v]) => [idx.get(id)?.name ?? id, v]));
    return {
    id: t.id, date: t.date, account: accountName(d, t.accountId), pair: t.pair, direction: t.direction, session: t.session,
    outcome: outcomeOf(t), rMultiple: t.rrUnknown ? null : r2(t.rr), ...(d.hideMoney ? {} : { pnl: r2(t.pnl) }),
    plan: planCheck(t), exitReason: t.exitReason, needsReview: t.needsReview || undefined,
    ranBeforeStopR: t.maxFavorableR, ranAfterExitR: t.maxAfterExitR,
    strategy: strategyName(d, t.strategyId), grade: t.grade, tradeType: quadrantOf(t),
    setupFields: Object.keys(setupFields).length ? setupFields : undefined, invalidSetup: bad.length ? bad : undefined,
    followedPlan: t.followedPlan, emotionBefore: t.emotionBefore, emotionAfter: t.emotionAfter,
    violations: t.violations, tags: t.tags, accountsSharingThisIdea: sizes.get(t.id) ?? 1,
    notes: full ? t.notes : t.notes?.slice(0, 300),
    ...(full ? {
      thesis: t.thesis, lessons: t.lessons, entry: t.entry, exit: t.exit, stopLoss: t.stopLoss, takeProfit: t.takeProfit,
      fieldValues: t.fieldValues, checklistDone: t.checklistDone,
      ...(d.hideMoney ? {} : { riskAmount: t.riskAmount, lotSize: t.lotSize }),
    } : {}),
    };
  };

  const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

  server.registerTool("get_journal_summary", {
    title: "Journal summary",
    description: "Best first call. Overview of the journal: accounts, date range, how many ideas vs executions, headline stats, edge score and the top auto-generated findings.",
    inputSchema: {}, annotations: ro,
  }, async () => {
    const d = await data();
    const live = d.trades.filter((t) => t.type === "live");
    const ideas = dedupeBySetup(live);
    const dates = live.map((t) => t.date).sort();
    const score = computeEdgeScore(ideas);
    return text({
      moneyHidden: d.hideMoney,
      counting: "Statistics count ideas: the same setup on several accounts is one trade.",
      liveTrades: setupCounts(live),
      range: dates.length ? { first: dates[0].slice(0, 10), last: dates[dates.length - 1].slice(0, 10) } : null,
      headline: statRow(computeStats(ideas), d.hideMoney),
      edgeScore: score ? { total: score.total, parts: score.components.map((c) => ({ part: c.label, score: Math.round(c.score), detail: c.detail })) } : "needs 10+ trades",
      accounts: d.accounts.map((a) => ({ name: a.name, type: a.type, archived: !!a.archived, executions: live.filter((t) => t.accountId === a.id).length })),
      strategies: d.strategies.map((s) => s.name),
      topFindings: buildInsights(ideas, d.strategies).slice(0, 5).map((i) => ({ tone: i.tone, title: i.title, detail: i.detail, confidence: i.confidence, sample: i.sample })),
    });
  });

  server.registerTool("get_performance", {
    title: "Performance statistics",
    description: "Win rate, expectancy, profit factor, drawdown, streaks, rule adherence and execution quality for any filtered slice of trades.",
    inputSchema: filterShape, annotations: ro,
  }, async (f) => {
    const d = await data();
    const list = filtered(d, f);
    if (!list.length) return text({ trades: 0, note: "No trades match these filters." });
    const wl = winLossSummary(list);
    const adh = adherenceDetail(list);
    return text({
      filters: f, ...statRow(computeStats(list), d.hideMoney),
      avgWinR: r2(wl.avgWinR), avgLossR: r2(wl.avgLossR), maxConsecutiveWins: wl.maxConsecutiveWins, maxConsecutiveLosses: wl.maxConsecutiveLosses,
      ruleAdherence: { pct: r2(adh.pct), followed: adh.followed, of: adh.total },
      execution: executionSummary(list),
    });
  });

  const DIMENSIONS = ["pair", "session", "strategy", "direction", "weekday", "hour_utc", "month", "grade", "emotion_before", "emotion_after", "violation", "tag", "account", "trade_type"] as const;
  server.registerTool("breakdown", {
    title: "Breakdown by dimension",
    description: "Group trades by a dimension and compare stats per group (find what works and what leaks): pair, session, strategy, direction, weekday, hour_utc, month, grade, emotion_before, emotion_after, violation, tag, account, or trade_type (plan/off-plan x won/lost).",
    inputSchema: { by: z.enum(DIMENSIONS), min_trades: z.number().int().min(1).max(50).optional(), ...filterShape }, annotations: ro,
  }, async ({ by, min_trades, ...f }) => {
    const d = await data();
    const list = filtered(d, f);
    const min = min_trades ?? 1;
    const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const row = (key: string, ts: Trade[]) => ({ group: key, ...statRow(computeStats(ts), d.hideMoney) });
    let rows: ReturnType<typeof row>[];
    if (by === "hour_utc") {
      rows = statsByHour(list).filter((h) => h.stats.total >= min).map((h) => row(String(h.hour).padStart(2, "0") + ":00", list.filter((t) => new Date(t.date).getUTCHours() === h.hour)));
    } else if (by === "violation" || by === "tag") {
      const m = new Map<string, Trade[]>();
      for (const t of list) for (const k of (by === "violation" ? t.violations : t.tags) ?? []) m.set(k, [...(m.get(k) ?? []), t]);
      rows = [...m.entries()].map(([k, ts]) => row(k, ts));
    } else {
      const key = (t: Trade): string | undefined => {
        switch (by) {
          case "pair": return t.pair;
          case "session": return t.session;
          case "strategy": return strategyName(d, t.strategyId) ?? "(none)";
          case "direction": return t.direction;
          case "weekday": return WD[new Date(t.date).getUTCDay()];
          case "month": return t.date.slice(0, 7);
          case "grade": return t.grade ?? "(ungraded)";
          case "emotion_before": return t.emotionBefore ?? "(unlogged)";
          case "emotion_after": return t.emotionAfter ?? "(unlogged)";
          case "account": return accountName(d, t.accountId);
          case "trade_type": return quadrantOf(t);
          default: return undefined;
        }
      };
      rows = statsByGroup(list, key).map((g) => ({ group: g.key, ...statRow(g.stats, d.hideMoney) }));
    }
    rows = rows.filter((r) => r.trades >= min).sort((a, b) => (Number(b.netR) || 0) - (Number(a.netR) || 0));
    return text({ by, counting: f.count_by ?? "idea", minTrades: min, rows });
  });

  server.registerTool("list_trades", {
    title: "List trades",
    description: "Filtered list of trades (newest first by default) with outcome, R, strategy, emotions, violations and short notes. Paginated; max 100 per call. Use get_trade for the full record.",
    inputSchema: { ...filterShape, sort: z.enum(["newest", "oldest", "best_r", "worst_r"]).optional(), limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).optional() }, annotations: ro,
  }, async ({ sort, limit, offset, ...f }) => {
    const d = await data();
    const f2 = { ...f, count_by: f.count_by ?? "execution" } as Filters; // listing shows each fill unless asked otherwise
    const list = filtered(d, f2);
    const sizes = ideaGroupSizes(d.trades.filter((t) => t.type === (f.type ?? "live")));
    const s = sort ?? "newest";
    list.sort((a, b) => s === "oldest" ? a.date.localeCompare(b.date) : s === "best_r" ? b.rr - a.rr : s === "worst_r" ? a.rr - b.rr : b.date.localeCompare(a.date));
    const lim = limit ?? 25, off = offset ?? 0;
    return text({ total: list.length, offset: off, returned: Math.min(lim, Math.max(0, list.length - off)), trades: list.slice(off, off + lim).map((t) => tradeRow(d, t, sizes)) });
  });

  server.registerTool("get_trade", {
    title: "Get one trade",
    description: "Full record for one trade id, including thesis, notes, lessons, prices, custom field values, and the other accounts' executions of the same idea. Screenshots are not available.",
    inputSchema: { id: z.string() }, annotations: ro,
  }, async ({ id }) => {
    const d = await data();
    const t = d.trades.find((x) => x.id === id);
    if (!t) return fail(`No trade with id ${id}`);
    const same = d.trades.filter((x) => x.type === t.type);
    const keys = ideaKeys(same);
    const k = keys.get(t.id);
    const siblings = same.filter((x) => x.id !== t.id && keys.get(x.id) === k);
    const sizes = ideaGroupSizes(same);
    return text({ trade: tradeRow(d, t, sizes, true), otherExecutionsOfThisIdea: siblings.map((x) => tradeRow(d, x, sizes)) });
  });

  server.registerTool("get_insights", {
    title: "Auto-generated findings",
    description: "Ranked plain-language findings from the journal's own history: rule-breaking cost, strongest edge, cutting winners early, costliest mistake, setup grading honesty.",
    inputSchema: filterShape, annotations: ro,
  }, async (f) => {
    const d = await data();
    const list = filtered(d, { ...f, count_by: "idea" });
    return text({ basedOnTrades: list.length, findings: buildInsights(list, d.strategies).map((i) => ({ tone: i.tone, title: i.title, detail: i.detail, confidence: i.confidence, sample: i.sample, impactR: r2(i.impactR) })) });
  });

  server.registerTool("get_edge_score", {
    title: "Edge score",
    description: "0-100 consistency score: rule adherence, profit factor, expectancy, drawdown control, risk consistency.",
    inputSchema: filterShape, annotations: ro,
  }, async (f) => {
    const d = await data();
    const score = computeEdgeScore(filtered(d, { ...f, count_by: "idea" }));
    return text(score ? { total: score.total, sample: score.sample, parts: score.components.map((c) => ({ part: c.label, score: Math.round(c.score), weight: c.weight, detail: c.detail })) } : { note: "Needs at least 10 trades." });
  });

  server.registerTool("get_daily_pnl", {
    title: "Daily results",
    description: "Per-day trade count and P&L (R-only mode: win/loss balance). Useful for streaks, tilt days and consistency checks.",
    inputSchema: filterShape, annotations: ro,
  }, async (f) => {
    const d = await data();
    const days = dailyPnl(filtered(d, f));
    return text({ days: days.map((x) => ({ date: x.date, trades: x.trades, ...(d.hideMoney ? { net: Math.sign(x.pnl) } : { pnl: r2(x.pnl) }) })) });
  });

  server.registerTool("list_accounts", {
    title: "Accounts",
    description: "All trading accounts (including archived) with type, firm, and per-account performance. Execution counts here are per account, not merged.",
    inputSchema: {}, annotations: ro,
  }, async () => {
    const d = await data();
    const live = d.trades.filter((t) => t.type === "live");
    return text({
      accounts: d.accounts.map((a) => {
        const own = live.filter((t) => t.accountId === a.id);
        return { name: a.name, type: a.type, broker: a.broker, propFirm: a.propFirm, currency: a.currency, archived: !!a.archived, breach: a.breach, ...(d.hideMoney ? {} : { startingBalance: a.balance, dailyLossLimit: a.dailyLossLimit, maxDrawdownLimit: a.maxDrawdownLimit, challengeFee: a.challengeFee, payoutsReceived: (a.payouts ?? []).length ? r2(payoutTotal(a)) : undefined, payouts: a.payouts }), ...statRow(computeStats(own), d.hideMoney) };
      }),
      ...(d.hideMoney ? {} : (() => { const b = propBusiness(d.accounts); return { propBusiness: { propAccounts: b.accounts, accountsWithFeeRecorded: b.withFee, feesPaid: r2(b.fees), payoutsReceived: r2(b.payouts), payoutCount: b.payoutCount, net: r2(b.net), currency: b.mixedCurrency ? "mixed" : b.currency } }; })()),
    });
  });

  server.registerTool("list_strategies", {
    title: "Strategies / playbooks",
    description: "Each strategy's rules, checklist and performance.",
    inputSchema: {}, annotations: ro,
  }, async () => {
    const d = await data();
    const ideas = dedupeBySetup(d.trades.filter((t) => t.type === "live"));
    return text({ strategies: d.strategies.map((s) => ({ name: s.name, description: s.description, rules: s.rules, checklist: s.checklist, ...statRow(computeStats(ideas.filter((t) => t.strategyId === s.id)), d.hideMoney) })) });
  });

  server.registerTool("list_reviews", {
    title: "Daily / weekly / monthly reviews",
    description: "The trader's written reviews: what went well, what to improve, focus, discipline rating and mood.",
    inputSchema: { from: filterShape.from, to: filterShape.to, scope: z.enum(["day", "week", "month"]).optional(), limit: z.number().int().min(1).max(60).optional() }, annotations: ro,
  }, async ({ from, to, scope, limit }) => {
    const d = await data();
    const rows = d.reviews
      .filter((r) => (!scope || (r.scope ?? "day") === scope) && (!from || r.date >= from) && (!to || r.date <= to))
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit ?? 20);
    return text({ reviews: rows.map((r) => ({ date: r.date, scope: r.scope ?? "day", marketNotes: r.marketNotes, wentWell: r.wentWell, toImprove: r.toImprove, focusNext: r.focusNext, disciplineRating: r.disciplineRating, followedPlan: r.followedPlan, mood: r.mood })) });
  });

  server.registerTool("audit_trades", {
    title: "Audit trades",
    description: "Trade-by-trade audit. Flags each execution with severity and a plain reason: high = taken with no valid setup (by the trader's own fields), broke the plan, no stop loss, risk well above usual, re-entered within an hour of a loss, loss ran past the stop, prop trade held over the weekend; medium = overtrading day, closed a winner early by hand, stopped out then hit target, unreviewed import, long/short that contradicts the prices; low = missing exit reason, grade, strategy or run data. Also returns flag counts and how complete the journal data is. Counts executions (each account separately).",
    inputSchema: { ...filterShape, min_severity: z.enum(["high", "medium", "low"]).optional().describe("Default medium: hide data-only flags"), limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).optional() },
    annotations: ro,
  }, async ({ min_severity, limit, offset, ...f }) => {
    const d = await data();
    const list = filtered(d, { ...f, count_by: f.count_by ?? "execution" } as Filters);
    const audit = auditTrades(list, d.accounts, d.strategies);
    const rank = { high: 0, medium: 1, low: 2 } as const;
    const min = rank[min_severity ?? "medium"];
    const rows = audit.flagged
      .map((a) => ({ ...a, flags: a.flags.filter((x) => rank[x.severity] <= min) }))
      .filter((a) => a.flags.length > 0);
    const sizes = ideaGroupSizes(d.trades.filter((t) => t.type === (f.type ?? "live")));
    const lim = limit ?? 30, off = offset ?? 0;
    return text({
      tradesAudited: audit.trades,
      cleanTrades: audit.cleanTrades,
      flagCounts: audit.counts,
      dataCompletenessPct: audit.completeness,
      totalFlagged: rows.length, offset: off,
      trades: rows.slice(off, off + lim).map((a) => ({ ...tradeRow(d, a.trade, sizes), flags: a.flags })),
    });
  });

  server.registerTool("get_setup_quality", {
    title: "Valid vs invalid setups",
    description: "Splits trades by the trader's own setup fields: invalid = at least one field answered with a 'no setup' option (e.g. 'No Clear Entry Model'), valid = fields filled with none of those, unjudged = no setup fields. Returns stats for each, results per invalid answer, and the running R as traded vs with the invalid setups skipped. The split is known before entry, so the what-if has no hindsight.",
    inputSchema: filterShape, annotations: ro,
  }, async (f) => {
    const d = await data();
    const q = setupQuality(filtered(d, f), d.strategies);
    const last = q.curve[q.curve.length - 1];
    return text({
      valid: statRow(q.valid, d.hideMoney), invalid: statRow(q.invalid, d.hideMoney), unjudgedTrades: q.unjudged,
      byInvalidAnswer: q.byOption.map((o) => ({ field: o.field, value: o.value, ...statRow(o.stats, d.hideMoney) })),
      netRAsTraded: last ? last.actual : 0, netRSkippingInvalid: last ? last.validOnly : 0,
    });
  });

  server.registerTool("get_trade_runs", {
    title: "How far trades ran",
    description: "Losers that were in profit before the stop (breakeven-stop candidates), winners that kept going after the exit (targets too close?), and stop-outs that later hit the target (stops too tight?). Only trades where the trader logged run values count; coverage is included.",
    inputSchema: filterShape, annotations: ro,
  }, async (f) => {
    const d = await data();
    const list = filtered(d, f);
    return text({ beforeStop: runBeforeStop(list), afterTarget: runAfterTarget(list), afterStop: runAfterStop(list) });
  });

  server.registerTool("get_breaches", {
    title: "Breached prop accounts",
    description: "Every prop account the trader marked as breached: date, firm rule that ended it, the trader's own rules broken on the way, their note, lifespan, and how the breach day compared with a normal day (trades taken, risk per trade). Plus which rules come up most across breaches.",
    inputSchema: {}, annotations: ro,
  }, async () => {
    const d = await data();
    const s = breachSummary(d.accounts, d.trades);
    return text({
      propAccounts: s.propAccounts, breached: s.breached,
      rulesBrokenMost: s.rulesBroken, firmRulesMost: s.firmRules,
      avgDaysLasted: s.avgDaysLasted !== undefined ? r2(s.avgDaysLasted) : null,
      avgTradesBeforeBreach: s.avgTradesTaken !== undefined ? r2(s.avgTradesTaken) : null,
      breachDayTradesVsNormal: { breachDay: s.breachDayTrades !== undefined ? r2(s.breachDayTrades) : null, normalDay: s.normalDayTrades !== undefined ? r2(s.normalDayTrades) : null },
      breachDayRiskMultiple: s.riskMultiple !== undefined ? r2(s.riskMultiple) : null,
      breaches: s.rows.map((r) => ({
        account: r.account.name, propFirm: r.account.propFirm, type: r.account.type, ...r.breach,
        daysLasted: r.daysLasted, tradesTaken: r.tradesTaken, ...(d.hideMoney ? {} : { netPnl: r2(r.netPnl) }),
        breachDay: r.day ? { date: r.day.date, trades: r.day.trades.length, ...(d.hideMoney ? {} : { pnl: r2(r.day.pnl) }), normalTradesPerDay: r.day.normalTradesPerDay } : null,
      })),
    });
  });

  // Ready-made starting points other AI apps can offer as one-click prompts.
  const prompt = (name: string, title: string, description: string, body: string) =>
    server.registerPrompt(name, { title, description }, () => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text: body } }] }));
  prompt("weekly_review", "Weekly review", "Review the last 7 days of trading.",
    "Using the TradeEdge journal tools, review my last 7 days: results vs my plan, rule violations, emotions, what I did well, and one specific focus for next week. Count ideas, not copies across accounts. Be honest and concrete, and mention sample-size limits.");
  prompt("find_my_leaks", "Find my leaks", "Find what is costing the most R.",
    "Use get_insights and breakdown (by session, pair, weekday, emotion_before and violation) on my live trades. Rank my 3 biggest leaks by R lost and my 3 strongest edges. Flag anything with fewer than 10 trades as tentative.");
  prompt("pre_session_check", "Pre-session check", "A short checklist before trading.",
    "Look at my recent journal: current streak, last 5 trades, my most common mistake, and my strongest session. Give me a 5-line pre-session briefing and the single rule I should protect today.");
  prompt("audit_my_trades", "Audit my trades", "A strict trade-by-trade audit.",
    "Act as a strict trading coach auditing my journal. Use audit_trades (min_severity medium) for my last 30 days, then get_trade on the worst 5 flagged trades to read my thesis and notes. Also check get_setup_quality, get_trade_runs and get_breaches. Tell me: the rules I break most and what each costs in R, patterns across the flagged trades (time of day, after losses, pair, emotion), which journal data I keep skipping, and three specific rules to fix next week. Quote my own notes where they show the problem. Flag small samples.");
  return server;
}
