import { Trade, Account, outcomeOf, hasR } from "@/lib/types";

export interface Stats {
  total: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRate: number; // 0–100, breakevens excluded
  netRR: number;
  avgRR: number; // expectancy in R
  profitFactor: number;
  netPnl: number;
  largestWin: number; // R
  largestLoss: number; // R
  maxDrawdownR: number; // peak-to-trough in cumulative R
  currentStreak: number; // + wins, − losses
}

export function computeStats(trades: Trade[]): Stats {
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  let wins = 0,
    losses = 0,
    be = 0,
    netRR = 0,
    netPnl = 0,
    grossWin = 0,
    grossLoss = 0,
    largestWin = 0,
    largestLoss = 0,
    rKnown = 0;

  let equity = 0,
    peak = 0,
    maxDD = 0;

  for (const t of sorted) {
    const o = outcomeOf(t);
    if (o === "win") wins++;
    else if (o === "loss") losses++;
    else be++;
    netPnl += t.pnl;
    if (!hasR(t)) continue; // unknown R: counts for outcome and P&L, never for R stats
    rKnown++;
    netRR += t.rr;
    // Profit factor is computed in R, not money, deliberately: risk % differs
    // between challenge (higher) and funded (lower) accounts, so money-based
    // gross profit/loss would be distorted by position size rather than edge.
    if (t.rr > 0) grossWin += t.rr;
    if (t.rr < 0) grossLoss += -t.rr;
    if (t.rr > largestWin) largestWin = t.rr;
    if (t.rr < largestLoss) largestLoss = t.rr;
    equity += t.rr;
    if (equity > peak) peak = equity;
    if (peak - equity > maxDD) maxDD = peak - equity;
  }

  let streak = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const o = outcomeOf(sorted[i]);
    if (o === "be") continue;
    const dir = o === "win" ? 1 : -1;
    if (streak === 0) streak = dir;
    else if (Math.sign(streak) === dir) streak += dir;
    else break;
  }

  const decided = wins + losses;
  return {
    total: trades.length,
    wins,
    losses,
    breakevens: be,
    winRate: decided ? (wins / decided) * 100 : 0,
    netRR,
    avgRR: rKnown ? netRR / rKnown : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
    netPnl,
    largestWin,
    largestLoss,
    maxDrawdownR: maxDD,
    currentStreak: streak,
  };
}

export interface EquityPoint {
  date: string;
  value: number;
}

export function equityCurve(trades: Trade[], by: "rr" | "pnl" = "rr"): EquityPoint[] {
  const sorted = [...trades].filter((t) => by !== "rr" || hasR(t)).sort((a, b) => a.date.localeCompare(b.date));
  let acc = 0;
  return sorted.map((t) => {
    acc += by === "rr" ? t.rr : t.pnl;
    return { date: t.date, value: acc };
  });
}

export function groupBy<K extends string>(trades: Trade[], key: (t: Trade) => K | undefined): Map<K, Trade[]> {
  const map = new Map<K, Trade[]>();
  for (const t of trades) {
    const k = key(t);
    if (k === undefined) continue;
    const arr = map.get(k) ?? [];
    arr.push(t);
    map.set(k, arr);
  }
  return map;
}

export interface GroupRow {
  key: string;
  stats: Stats;
}

export function statsByGroup(trades: Trade[], key: (t: Trade) => string | undefined): GroupRow[] {
  return Array.from(groupBy(trades, key).entries())
    .map(([k, ts]) => ({ key: k, stats: computeStats(ts) }))
    .sort((a, b) => b.stats.netRR - a.stats.netRR);
}

/** Tag combinations (sizes 1–3) with at least `min` trades, best first. */
export function tagCombos(trades: Trade[], min = 1): GroupRow[] {
  const map = new Map<string, Trade[]>();
  for (const t of trades) {
    const tags = [...new Set(t.tags.flatMap((tag) => String(tag).split(/[,;|]/).map((x) => x.trim()).filter(Boolean)))].sort();
    const combos: string[][] = [];
    for (let i = 0; i < tags.length; i++) {
      combos.push([tags[i]]);
      for (let j = i + 1; j < tags.length; j++) {
        combos.push([tags[i], tags[j]]);
        for (let k = j + 1; k < tags.length; k++) {
          combos.push([tags[i], tags[j], tags[k]]);
        }
      }
    }
    for (const c of combos) {
      const id = c.join(" + ");
      const arr = map.get(id) ?? [];
      arr.push(t);
      map.set(id, arr);
    }
  }
  return Array.from(map.entries())
    .filter(([, ts]) => ts.length >= min)
    .map(([key, ts]) => ({ key, stats: computeStats(ts) }))
    .sort((a, b) => b.stats.netRR - a.stats.netRR);
}

// ── execution quality ─────────────────────────────────────────────────

/**
 * Planned reward-to-risk from entry, stop, and target.
 * Returns undefined unless all three are present and risk is positive.
 */
export function plannedRR(t: Trade): number | undefined {
  const { entry, stopLoss: sl, takeProfit: tp, direction } = t;
  if (entry === undefined || sl === undefined || tp === undefined) return undefined;
  const risk = Math.abs(entry - sl);
  const reward = direction === "long" ? tp - entry : entry - tp;
  if (risk <= 0) return undefined;
  return reward / risk;
}

export interface ExecutionFinding {
  trade: Trade;
  planned: number;
  realized: number;
  capture: number; // realized / planned
  kind: "cut_early" | "let_run" | "on_plan" | "exceeded";
}

/**
 * Where the exit price sat relative to the stop, in R (−1 = exactly at the stop).
 * Uses prices only, so commission, swap and lot sizing can't distort it.
 */
export function exitPriceR(t: Trade): number | undefined {
  const { entry, stopLoss: sl, exit, direction } = t;
  if (entry === undefined || sl === undefined || exit === undefined) return undefined;
  const risk = Math.abs(entry - sl);
  if (risk <= 0) return undefined;
  return (direction === "long" ? exit - entry : entry - exit) / risk;
}

/** Exit past the stop price by more than this (in R) means the stop wasn't where you planned. */
const STOP_SLIP_R = 0.1;
/** Losing this far beyond −1R can't be explained by costs or slippage — size or stop changed. */
const OVERSIZE_R = 0.25;
/** Without an exit price, allow this much beyond −1R for commission, swap and slippage. */
const COST_TOLERANCE_R = 0.15;

/** Exits that aren't a discretionary early close, even when they land short of target. */
const NOT_A_HAND_CLOSE = new Set(["Take Profit", "Stop Loss", "Breakeven", "Partial Close"]);

export function executionFindings(trades: Trade[]): ExecutionFinding[] {
  const out: ExecutionFinding[] = [];
  for (const t of trades) {
    if (!hasR(t)) continue;
    const planned = plannedRR(t);
    if (planned === undefined || planned <= 0) continue;
    const realized = t.rr;
    const capture = realized / planned;

    // Let a loser run: the exit price went past the stop, or the loss is too big
    // for costs to explain. A normal stop-out with commission is not a leak.
    const px = exitPriceR(t);
    const pastStop = px !== undefined ? px < -1 - STOP_SLIP_R : realized < -1 - COST_TOLERANCE_R;
    const letRun = pastStop || realized < -1 - OVERSIZE_R;

    // Cut a winner early: only a hand close (Manual Close, or no reason logged).
    // A trailed stop, a hit target, a planned partial or a BE exit is the plan working.
    const handClose = !t.exitReason || !NOT_A_HAND_CLOSE.has(t.exitReason);
    const cutEarly = handClose && realized > 0 && capture < 0.7 && planned >= 1.5;

    let kind: ExecutionFinding["kind"];
    if (letRun) kind = "let_run";
    else if (cutEarly) kind = "cut_early";
    else if (capture >= 0.95) kind = "exceeded";
    else kind = "on_plan";
    out.push({ trade: t, planned, realized, capture, kind });
  }
  return out;
}

export interface ExecutionSummary {
  sampled: number;
  avgPlanned: number;
  avgRealized: number;
  avgCapture: number; // % of planned R actually captured on winners
  cutEarly: number;
  cutEarlyCostR: number; // R left on the table
  letRun: number;
  letRunCostR: number; // extra R lost beyond -1
  onPlan: number;
}

export function executionSummary(trades: Trade[]): ExecutionSummary {
  const f = executionFindings(trades);
  const winners = f.filter((x) => x.realized > 0);
  const cut = f.filter((x) => x.kind === "cut_early");
  const ran = f.filter((x) => x.kind === "let_run");
  return {
    sampled: f.length,
    avgPlanned: f.length ? f.reduce((a, x) => a + x.planned, 0) / f.length : 0,
    avgRealized: f.length ? f.reduce((a, x) => a + x.realized, 0) / f.length : 0,
    avgCapture: winners.length ? winners.reduce((a, x) => a + Math.min(x.capture, 1), 0) / winners.length : 0,
    cutEarly: cut.length,
    cutEarlyCostR: cut.reduce((a, x) => a + (x.planned - x.realized), 0),
    letRun: ran.length,
    letRunCostR: ran.reduce((a, x) => a + (-1 - x.realized), 0),
    onPlan: f.filter((x) => x.kind === "on_plan" || x.kind === "exceeded").length,
  };
}

// ── plan adherence: the ONE definition ────────────────────────────────

/**
 * Did this trade follow the plan? Every screen (Edge Score, adherence gauge,
 * Trade Types, Decisions, insights, AI access) must answer this the same way,
 * so it lives here and nowhere else.
 *
 * Adherence is measured over EVERY trade, not just the reviewed ones.
 * Two wrong versions came before this. The first counted unreviewed trades as
 * rule breaks. The second measured only reviewed trades — but reviewing is
 * voluntary and nobody ticks "followed plan" on a trade they are ashamed of,
 * so the sample self-selected toward good trades and reported 90%+ adherence
 * for a trader who documented under half their entries.
 *
 * So: a live trade with no thesis IS a plan break — "no thesis, no entry" is
 * the rule. The only trades left unjudged are imports still in the review
 * inbox (saving one clears the flag, after which a missing thesis counts).
 * Backtests have no live plan to break, so they pass unless something was logged against them.
 */
export type PlanStatus = "followed" | "broken" | "unknown";
export interface PlanCheck {
  status: PlanStatus;
  /** Every reason the trade counts as off-plan, in plain words. Empty unless broken. */
  reasons: string[];
}

export const PLAN_BREAKS = {
  noThesis: "Entered with no thesis",
  deviated: "Deviated from the plan",
  risk: "Broke risk rules",
  confirmation: "Entered before confirmation",
  htf: "Traded against HTF bias",
  liquidity: "Didn't wait for liquidity",
} as const;

const REACTIVE_EMOTIONS = new Set(["FOMO", "Revenge", "Frustrated"]);

export function planCheck(t: Trade): PlanCheck {
  const reasons: string[] = [];
  const hasThesis = Boolean((t.thesis ?? "").trim());
  if (t.type === "live" && !hasThesis && !t.needsReview) reasons.push(PLAN_BREAKS.noThesis);
  if (t.followedPlan === false) reasons.push(PLAN_BREAKS.deviated);
  if (t.respectedRisk === false) reasons.push(PLAN_BREAKS.risk);
  if (t.waitedForConfirmation === false) reasons.push(PLAN_BREAKS.confirmation);
  if (t.followedHtfBias === false) reasons.push(PLAN_BREAKS.htf);
  if (t.waitedForLiquidity === false) reasons.push(PLAN_BREAKS.liquidity);
  if (t.emotionBefore && REACTIVE_EMOTIONS.has(t.emotionBefore)) reasons.push(`Entered feeling ${t.emotionBefore}`);
  for (const v of t.violations) reasons.push(v);
  // The same break can arrive twice (an old review tick and a violation chip) — count it once.
  const seen = new Set<string>();
  const unique = reasons.filter((r) => {
    const k = r.trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (unique.length) return { status: "broken", reasons: unique };
  if (t.type === "live" && !hasThesis) return { status: "unknown", reasons }; // still in the import inbox
  return { status: "followed", reasons };
}

/** True only when the plan was demonstrably followed. Unjudged trades return false. */
export function followedRules(t: Trade): boolean {
  return planCheck(t).status === "followed";
}

/** % of judged trades that followed the plan. Imports awaiting review are left out until reviewed. */
export function ruleAdherence(trades: Trade[]): number {
  let followed = 0,
    judged = 0;
  for (const t of trades) {
    const s = planCheck(t).status;
    if (s === "unknown") continue;
    judged++;
    if (s === "followed") followed++;
  }
  return judged ? (followed / judged) * 100 : 0;
}

export function adherenceDetail(trades: Trade[]): {
  pct: number;
  followed: number;
  total: number;
  /** Trades that could be judged — the denominator of pct. */
  judged: number;
  /** Imports still waiting for review, so not judged yet. */
  pending: number;
  /** How many were explicitly reviewed — context, not the denominator. */
  reviewed: number;
  coverage: number;
  noThesis: number;
} {
  let followed = 0,
    pending = 0,
    noThesis = 0;
  for (const t of trades) {
    const c = planCheck(t);
    if (c.status === "followed") followed++;
    else if (c.status === "unknown") pending++;
    if (c.reasons.includes(PLAN_BREAKS.noThesis)) noThesis++;
  }
  const judged = trades.length - pending;
  const reviewed = trades.filter((t) => t.followedPlan !== undefined).length;
  return {
    pct: judged ? (followed / judged) * 100 : 0,
    followed,
    total: trades.length,
    judged,
    pending,
    reviewed,
    coverage: trades.length ? (reviewed / trades.length) * 100 : 0,
    noThesis,
  };
}

// ── prop-firm / SMC analytics ─────────────────────────────────────────

export interface TrendPoint {
  label: string;
  value: number; // adherence %
  total: number; // trades in the bucket
}

function weekKey(d: Date): string {
  // ISO-ish week label: year-Www based on Monday start
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((date.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Rule-adherence trend, bucketed by week or month, oldest→newest, last `limit`. */
export function adherenceTrend(trades: Trade[], by: "week" | "month", limit = 12): TrendPoint[] {
  const buckets = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = by === "week" ? weekKey(new Date(t.date)) : monthKey(new Date(t.date));
    const arr = buckets.get(k) ?? [];
    arr.push(t);
    buckets.set(k, arr);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-limit)
    .map(([label, ts]) => ({ label, value: ruleAdherence(ts), total: ts.length }));
}

export interface HourRow {
  hour: number; // 0–23
  stats: Stats;
}

/** Win rate / Net RR by entry hour (local time of the trade's timestamp). */
export function statsByHour(trades: Trade[]): HourRow[] {
  const map = new Map<number, Trade[]>();
  for (const t of trades) {
    const h = new Date(t.date).getHours();
    const arr = map.get(h) ?? [];
    arr.push(t);
    map.set(h, arr);
  }
  return Array.from(map.entries())
    .map(([hour, ts]) => ({ hour, stats: computeStats(ts) }))
    .sort((a, b) => a.hour - b.hour);
}

export interface DistRow {
  key: string;
  count: number;
  pct: number;
}

/** Distribution of a string field (e.g. exit reason) as counts + percentages. */
export function distribution(trades: Trade[], key: (t: Trade) => string | undefined): DistRow[] {
  const map = new Map<string, number>();
  let total = 0;
  for (const t of trades) {
    const k = key(t);
    if (!k) continue;
    map.set(k, (map.get(k) ?? 0) + 1);
    total++;
  }
  return Array.from(map.entries())
    .map(([k, count]) => ({ key: k, count, pct: total ? (count / total) * 100 : 0 }))
    .sort((a, b) => b.count - a.count);
}

/** Best / worst group by net RR, with a minimum sample to avoid noise. */
export function bestWorst(rows: GroupRow[], min = 1): { best?: GroupRow; worst?: GroupRow } {
  const eligible = rows.filter((r) => r.stats.total >= min);
  if (eligible.length === 0) return {};
  const sorted = [...eligible].sort((a, b) => b.stats.netRR - a.stats.netRR);
  return { best: sorted[0], worst: sorted[sorted.length - 1] };
}

/** Most frequent rule violation across the given trades. */
/** Most frequent plan break — violations and checklist breaks alike, via the shared planCheck rule. */
export function mostCommonMistake(trades: Trade[]): { violation: string; count: number } | null {
  const map = new Map<string, number>();
  for (const t of trades) for (const v of planCheck(t).reasons) map.set(v, (map.get(v) ?? 0) + 1);
  const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  return sorted.length ? { violation: sorted[0][0], count: sorted[0][1] } : null;
}

export interface WinLossSummary {
  winners: number;
  losers: number;
  bestWinR: number;
  worstLossR: number;
  avgWinR: number;
  avgLossR: number;
  avgWinPnl: number;
  avgLossPnl: number; // negative
  grossWinPnl: number;
  grossLossPnl: number; // negative
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  avgConsecutiveWins: number;
  avgConsecutiveLosses: number;
}

/** Winner/loser breakdown including consecutive-streak stats (chronological). */
export function winLossSummary(trades: Trade[]): WinLossSummary {
  const chron = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  // Classify with outcomeOf so every card agrees on what a "win" is.
  // Using t.rr here gave a different winner count than the header stats
  // whenever pnl and rr disagreed (e.g. pnl logged, rr left at 0).
  const wins = chron.filter((t) => outcomeOf(t) === "win");
  const losses = chron.filter((t) => outcomeOf(t) === "loss");
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const avg = (a: number[]) => (a.length ? sum(a) / a.length : 0);
  const winsR = wins.filter(hasR);
  const lossesR = losses.filter(hasR);

  // consecutive runs
  const winRuns: number[] = [];
  const lossRuns: number[] = [];
  let run = 0;
  let runSign = 0;
  for (const t of chron) {
    const o = outcomeOf(t);
    const s = o === "win" ? 1 : o === "loss" ? -1 : 0;
    if (s === 0) continue;
    if (s === runSign) run++;
    else {
      if (runSign === 1) winRuns.push(run);
      if (runSign === -1) lossRuns.push(run);
      runSign = s;
      run = 1;
    }
  }
  if (runSign === 1) winRuns.push(run);
  if (runSign === -1) lossRuns.push(run);

  return {
    winners: wins.length,
    losers: losses.length,
    bestWinR: winsR.length ? Math.max(...winsR.map((t) => t.rr)) : 0,
    worstLossR: lossesR.length ? Math.min(...lossesR.map((t) => t.rr)) : 0,
    avgWinR: avg(winsR.map((t) => t.rr)),
    avgLossR: avg(lossesR.map((t) => t.rr)),
    avgWinPnl: avg(wins.map((t) => t.pnl)),
    avgLossPnl: avg(losses.map((t) => t.pnl)),
    grossWinPnl: sum(wins.map((t) => t.pnl)),
    grossLossPnl: sum(losses.map((t) => t.pnl)),
    maxConsecutiveWins: winRuns.length ? Math.max(...winRuns) : 0,
    maxConsecutiveLosses: lossRuns.length ? Math.max(...lossRuns) : 0,
    avgConsecutiveWins: avg(winRuns),
    avgConsecutiveLosses: avg(lossRuns),
  };
}

export interface DayPnl {
  date: string; // yyyy-mm-dd
  pnl: number;
  trades: number;
}

/** Net P&L grouped by calendar day (chronological). */
export function dailyPnl(trades: Trade[]): DayPnl[] {
  const map = new Map<string, { pnl: number; trades: number }>();
  for (const t of trades) {
    const d = new Date(t.date);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const cur = map.get(key) ?? { pnl: 0, trades: 0 };
    cur.pnl += t.pnl;
    cur.trades += 1;
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, v]) => ({ date, ...v }));
}

export interface MonthlyYearRow {
  year: number;
  months: (number | null)[]; // 12 entries, net P&L per month (null = no trades)
  pctMonths: (number | null)[]; // % return per month vs starting balance
  total: number; // net P&L for the year
  totalPct: number; // % return for the year
}

/**
 * Net P&L per month, grouped by year (Jan→Dec), plus % return against a starting balance.
 * Pass the account's starting balance for the % column; defaults to making % null.
 */
export function monthlyPerformance(trades: Trade[], startingBalance?: number): MonthlyYearRow[] {
  const byYear = new Map<number, number[]>();
  for (const t of trades) {
    const d = new Date(t.date);
    const y = d.getFullYear();
    if (!byYear.has(y)) byYear.set(y, Array(12).fill(0));
    byYear.get(y)![d.getMonth()] += t.pnl;
  }
  // track which months actually had trades (so 0 shows as a real 0, not blank)
  const hadTrade = new Map<number, boolean[]>();
  for (const t of trades) {
    const d = new Date(t.date);
    const y = d.getFullYear();
    if (!hadTrade.has(y)) hadTrade.set(y, Array(12).fill(false));
    hadTrade.get(y)![d.getMonth()] = true;
  }
  return Array.from(byYear.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, months]) => {
      const had = hadTrade.get(year)!;
      const cells = months.map((v, i) => (had[i] ? v : null));

      // Returns compound. Each month is measured against the balance at the
      // START of that month, not the original deposit — otherwise a year of
      // growth reports each month against a stale denominator and the annual
      // figure becomes the SUM of monthly percentages, which is not a return.
      let running = startingBalance ?? 0;
      const pct = cells.map((v) => {
        if (v === null || !startingBalance || running <= 0) return v === null ? null : 0;
        const p = (v / running) * 100;
        running += v;
        return p;
      });

      const total = cells.reduce((s2: number, v) => s2 + (v ?? 0), 0);
      // Annual return is end-over-start, i.e. properly compounded.
      const totalPct = startingBalance ? ((startingBalance + total) / startingBalance - 1) * 100 : 0;
      return { year, months: cells, pctMonths: pct, total, totalPct };
    });
}

// ── prop-firm risk guardrails ─────────────────────────────────────────

export interface RiskStatus {
  hasLimits: boolean;
  dailyLossLimit?: number;
  dailyLoss: number; // positive number = currency lost today
  dailyRemaining?: number;
  maxDrawdownLimit?: number;
  drawdown: number; // current peak-to-trough drawdown in currency
  ddRemaining?: number;
  level: "ok" | "warn" | "breach";
  oneTradeAway: boolean; // a typical losing trade would breach the daily limit
}

function isSameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Evaluate an account's daily-loss and drawdown limits against its trades. */
export function riskStatus(account: Account, trades: Trade[]): RiskStatus {
  const acctTrades = trades.filter((t) => t.accountId === account.id);
  const today = new Date();
  const todayPnl = acctTrades.filter((t) => isSameDay(new Date(t.date), today)).reduce((s, t) => s + t.pnl, 0);
  const dailyLoss = todayPnl < 0 ? -todayPnl : 0;

  // Drawdown from peak equity over the account's history.
  const sorted = [...acctTrades].sort((a, b) => a.date.localeCompare(b.date));
  let equity = account.balance;
  let peak = account.balance;
  let maxDD = 0;
  for (const t of sorted) {
    equity += t.pnl;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDD) maxDD = dd;
  }
  const drawdown = peak - equity;

  const dll = account.dailyLossLimit;
  const mdd = account.maxDrawdownLimit;
  const hasLimits = !!dll || !!mdd;

  const dailyRemaining = dll !== undefined ? Math.max(0, dll - dailyLoss) : undefined;
  const ddRemaining = mdd !== undefined ? Math.max(0, mdd - drawdown) : undefined;

  // Typical risk per trade (from recent trades) to flag "one trade away".
  const risks = acctTrades.map((t) => t.riskAmount ?? 0).filter((r) => r > 0);
  const typicalRisk = risks.length ? risks.reduce((a, b) => a + b, 0) / risks.length : 0;

  let level: RiskStatus["level"] = "ok";
  if ((dll !== undefined && dailyLoss >= dll) || (mdd !== undefined && drawdown >= mdd)) level = "breach";
  else if (
    (dailyRemaining !== undefined && dll! > 0 && dailyRemaining <= dll! * 0.3) ||
    (ddRemaining !== undefined && mdd! > 0 && ddRemaining <= mdd! * 0.3)
  )
    level = "warn";

  const oneTradeAway =
    level !== "breach" && dailyRemaining !== undefined && typicalRisk > 0 && dailyRemaining <= typicalRisk;

  return { hasLimits, dailyLossLimit: dll, dailyLoss, dailyRemaining, maxDrawdownLimit: mdd, drawdown, ddRemaining, level, oneTradeAway };
}

// ── formatting helpers ────────────────────────────────────────────────

export const fmtR = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}R`;
export const fmtTradeR = (t: Pick<Trade, "rr" | "rrUnknown">) => (t.rrUnknown ? "n/a" : fmtR(t.rr));
export const fmtPct = (v: number) => `${v.toFixed(1)}%`;
export const fmtPF = (v: number) => (v === Infinity ? "∞" : v.toFixed(2));
export const fmtMoney = (v: number, ccy = "USD") =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: ccy,
    maximumFractionDigits: 2,
  }).format(v);
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
export const signColor = (v: number) => (v > 0 ? "text-pos" : v < 0 ? "text-neg" : "text-mute");

/** ISO week key like "2026-W27" — matches the Reviews page period keys. */
export function isoWeekKey(d: Date): string {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((date.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}


/** Executions of one idea on different accounts are at most this far apart in entry time. */
export const IDEA_WINDOW_MS = 15 * 60 * 1000;
/** ...and entered at (nearly) the same price: 0.15% of price. */
const IDEA_PRICE_TOL = 0.0015;

/**
 * Which "idea" each trade belongs to (tradeId → key).
 * - An explicit setupId always wins (trades logged together on several accounts).
 * - Otherwise executions are linked automatically when they are the same pair,
 *   direction and type, were entered within IDEA_WINDOW_MS at about the same price,
 *   and sit on DIFFERENT accounts. Two entries on the same account are never merged.
 * Nothing is written to storage; this is computed on read.
 */
export function ideaKeys(trades: Trade[]): Map<string, string> {
  const keys = new Map<string, string>();
  type Cluster = { key: string; pair: string; dir: string; type: string; t0: number; entry?: number; accounts: Set<string> };
  const clusters: Cluster[] = [];
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  for (const t of sorted) {
    if (t.setupId) { keys.set(t.id, t.setupId); continue; }
    const ts = new Date(t.date).getTime();
    let hit: Cluster | undefined;
    if (Number.isFinite(ts)) {
      // clusters are created in time order, so only the recent tail can still match
      for (let i = clusters.length - 1; i >= 0; i--) {
        const c = clusters[i];
        if (ts - c.t0 > IDEA_WINDOW_MS) break;
        if (c.pair !== t.pair || c.dir !== t.direction || c.type !== t.type || c.accounts.has(t.accountId)) continue;
        if (c.entry != null && t.entry != null && Math.abs(c.entry - t.entry) > Math.abs(c.entry) * IDEA_PRICE_TOL) continue;
        hit = c;
        break;
      }
    }
    if (hit) {
      hit.accounts.add(t.accountId);
      keys.set(t.id, hit.key);
    } else {
      const key = `auto:${t.id}`;
      keys.set(t.id, key);
      if (Number.isFinite(ts)) clusters.push({ key, pair: t.pair, dir: t.direction, type: t.type, t0: ts, entry: t.entry, accounts: new Set([t.accountId]) });
    }
  }
  return keys;
}

/**
 * Collapse multi-account executions of one idea into a single representative
 * trade, so edge metrics (win rate, expectancy, streaks, sample size) reflect
 * IDEAS, not fills. One loss copied to 3 accounts is one loss, not three.
 *
 * - R is averaged across the executions (they should be near-identical).
 * - P&L is summed on purpose: the money really moved on every account, so money
 *   totals stay identical either way. Only the counts and edge stats collapse.
 * - Trades that are alone in their idea are returned untouched.
 */
export function dedupeBySetup(trades: Trade[]): Trade[] {
  const keys = ideaKeys(trades);
  const groups = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = keys.get(t.id) ?? `auto:${t.id}`;
    const g = groups.get(k);
    if (g) g.push(t); else groups.set(k, [t]);
  }
  const out: Trade[] = [];
  for (const g of groups.values()) out.push(mergeIdea(g));
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** One representative trade for an idea taken on several accounts: earliest fill's details, summed P&L, averaged R. */
export function mergeIdea(members: Trade[]): Trade {
  if (members.length === 1) return members[0];
  const first = [...members].sort((a, b) => a.date.localeCompare(b.date))[0];
  const known = members.filter(hasR);
  const avgR = known.length ? known.reduce((s, t) => s + t.rr, 0) / known.length : 0;
  return { ...first, rr: avgR, rrUnknown: known.length === 0 ? true : undefined, pnl: members.reduce((s, t) => s + t.pnl, 0) };
}

/** How many raw executions map to how many distinct ideas. */
export function setupCounts(trades: Trade[]): { executions: number; setups: number } {
  const keys = ideaKeys(trades);
  return { executions: trades.length, setups: new Set(keys.values()).size };
}

/** tradeId → how many executions (accounts) share its idea. Only entries with size > 1 are present. */
export function ideaGroupSizes(trades: Trade[]): Map<string, number> {
  const keys = ideaKeys(trades);
  const counts = new Map<string, number>();
  for (const k of keys.values()) counts.set(k, (counts.get(k) ?? 0) + 1);
  const out = new Map<string, number>();
  for (const [id, k] of keys) { const n = counts.get(k) ?? 1; if (n > 1) out.set(id, n); }
  return out;
}


export interface BreakevenMiss {
  /** Losing trades that ran at least `threshold` R in profit first. */
  count: number;
  /** How many losers have MFE data at all (denominator for honesty). */
  withData: number;
  /** Average peak R reached by those trades before they turned. */
  avgPeakR: number;
  /** The best one that got away. */
  maxPeakR: number;
  /** R the BE rule would have saved on those losers — the best case. */
  rSaved: number;
  /** Winners that also reached `threshold` R, so a BE stop would have put them at risk. */
  winnersAtRisk: number;
  /** R those winners made — what the rule could cost if they had all pulled back to entry first. */
  winnersAtRiskR: number;
  /** Net effect if every at-risk winner had been stopped at BE — the worst case. */
  rWorstCase: number;
}

/**
 * "Could have been breakeven": losing trades that first ran `threshold` R in
 * profit. Each one is R that a breakeven stop would have saved.
 *
 * That is only half the ledger. The same rule also applies to winners: any
 * winner that reached `threshold` R and then dipped back to entry before
 * target would have been stopped out for nothing. The journal doesn't record
 * the path after the peak, so the honest answer is a range — best case (no
 * winner pulled back) to worst case (every at-risk winner did).
 */
export function breakevenMisses(trades: Trade[], threshold = 1): BreakevenMiss {
  const r = trades.filter(hasR);
  const losers = r.filter((t) => t.pnl < 0);
  const withData = losers.filter((t) => t.maxFavorableR !== undefined);
  const missed = withData.filter((t) => (t.maxFavorableR as number) >= threshold);
  const peaks = missed.map((t) => t.maxFavorableR as number);
  // A winner that closed at ≥ threshold R certainly passed it; otherwise use its peak if logged.
  const atRisk = r.filter((t) => t.pnl > 0 && (t.maxFavorableR ?? t.rr) >= threshold);
  const rSaved = missed.reduce((s, t) => s + Math.abs(t.rr), 0);
  const winnersAtRiskR = atRisk.reduce((s, t) => s + t.rr, 0);
  return {
    count: missed.length,
    withData: withData.length,
    avgPeakR: peaks.length ? peaks.reduce((a, b) => a + b, 0) / peaks.length : 0,
    maxPeakR: peaks.length ? Math.max(...peaks) : 0,
    rSaved,
    winnersAtRisk: atRisk.length,
    winnersAtRiskR,
    rWorstCase: rSaved - winnersAtRiskR,
  };
}

/** Average planned RR across trades that have entry, stop and target set. */
export function avgPlannedRR(trades: Trade[]): { avg: number; n: number } {
  const vals = trades.map(plannedRR).filter((v): v is number => v !== undefined && v > 0);
  return { avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0, n: vals.length };
}


/**
 * Challenge P&L is not money you can withdraw — it is score in an evaluation.
 * Funded P&L converts to payouts at your profit split. Mixing the two makes
 * every dollar figure meaningless: a 2%-risk challenge account swamps a
 * 0.75%-risk funded account and the totals show "progress" that never
 * reached a bank.
 *
 * R multiples ARE comparable across both — an R is an R regardless of stake —
 * which is why edge stats should run on everything while money stats run on
 * real accounts only.
 */
export type MoneyScope = "Real money" | "Challenge" | "All";

export function isRealMoneyAccount(a: Account | undefined): boolean {
  return a?.type === "Funded" || a?.type === "Personal";
}

export function filterByMoneyScope(trades: Trade[], accounts: Account[], scope: MoneyScope): Trade[] {
  if (scope === "All") return trades;
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const wantReal = scope === "Real money";
  return trades.filter((t) => isRealMoneyAccount(byId.get(t.accountId)) === wantReal);
}

export interface MoneySplit {
  realPnl: number;
  realTrades: number;
  challengePnl: number;
  challengeTrades: number;
  /** Real P&L after the profit split — what actually reaches you. */
  payoutEstimate: number;
}

export function moneySplit(trades: Trade[], accounts: Account[], profitSplitPct = 80): MoneySplit {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let realPnl = 0, realTrades = 0, challengePnl = 0, challengeTrades = 0;
  for (const t of trades) {
    if (isRealMoneyAccount(byId.get(t.accountId))) { realPnl += t.pnl; realTrades++; }
    else { challengePnl += t.pnl; challengeTrades++; }
  }
  return {
    realPnl,
    realTrades,
    challengePnl,
    challengeTrades,
    payoutEstimate: realPnl > 0 ? realPnl * (profitSplitPct / 100) : realPnl,
  };
}

/* ── Process vs outcome quadrants ──────────────────────────────────────
   Sorting trades by process AND result separates skill from luck. The
   dangerous cell is Type 3: breaking the plan and getting paid for it,
   because the market just rewarded the behaviour that will eventually
   blow the account. Type 2 is the opposite — a good trade that lost, which
   is simply the cost of doing business and must not be "fixed". */

export type TradeType = "type1" | "type2" | "type3" | "type4" | "unclassified";

export interface QuadrantMeta {
  key: TradeType;
  label: string;
  short: string;
  verdict: string;
  tone: "pos" | "neg" | "warn" | "mute";
}

export const TRADE_TYPES: QuadrantMeta[] = [
  {
    key: "type1",
    label: "Followed plan · won",
    short: "Type 1",
    verdict: "Repeat these. This is the system working exactly as designed.",
    tone: "pos",
  },
  {
    key: "type2",
    label: "Followed plan · stopped out",
    short: "Type 2",
    verdict: "Accept these. A good trade that lost is the cost of the edge, not a mistake to fix.",
    tone: "mute",
  },
  {
    key: "type3",
    label: "Broke plan · won",
    short: "Type 3",
    verdict: "The most dangerous cell. You got paid for bad process, which teaches you to repeat it.",
    tone: "warn",
  },
  {
    key: "type4",
    label: "Broke plan · lost",
    short: "Type 4",
    verdict: "Eliminate these. Pure cost — bad process and bad outcome with nothing learned but the lesson.",
    tone: "neg",
  },
];

/** Plan adherence for the Trade Types grid — the same rule as planCheck; undefined while unjudged. */
export function followedPlanOf(t: Trade): boolean | undefined {
  const s = planCheck(t).status;
  return s === "unknown" ? undefined : s === "followed";
}

export function quadrantOf(t: Trade): TradeType {
  const followed = followedPlanOf(t);
  if (followed === undefined) return "unclassified";
  const o = outcomeOf(t);
  if (o === "be") return followed ? "type2" : "type4"; // breakeven sits with the non-winners
  const won = o === "win";
  if (followed) return won ? "type1" : "type2";
  return won ? "type3" : "type4";
}

export interface QuadrantStats {
  key: TradeType;
  n: number;
  r: number;
  pnl: number;
  share: number; // % of classified trades
}

export function quadrantBreakdown(trades: Trade[]): {
  rows: QuadrantStats[];
  unclassified: number;
  classified: number;
  processQuality: number; // % of classified trades that followed the plan
  luckShare: number; // % of winners that came from broken process
} {
  const buckets: Record<TradeType, Trade[]> = {
    type1: [], type2: [], type3: [], type4: [], unclassified: [],
  };
  for (const t of trades) buckets[quadrantOf(t)].push(t);
  const classified = trades.length - buckets.unclassified.length;

  const rows = TRADE_TYPES.map(({ key }) => {
    const list = buckets[key];
    return {
      key,
      n: list.length,
      r: list.reduce((a, t) => a + t.rr, 0),
      pnl: list.reduce((a, t) => a + t.pnl, 0),
      share: classified ? (list.length / classified) * 100 : 0,
    };
  });

  const onPlan = buckets.type1.length + buckets.type2.length;
  const winners = buckets.type1.length + buckets.type3.length;
  return {
    rows,
    unclassified: buckets.unclassified.length,
    classified,
    processQuality: classified ? (onPlan / classified) * 100 : 0,
    luckShare: winners ? (buckets.type3.length / winners) * 100 : 0,
  };
}
