import { Account, AccountBreach, BreachRule, Trade, Violation } from "@/lib/types";

/**
 * Breached prop accounts: what the firm stopped you for, which of your own
 * rules you broke getting there, and how the breach day differed from a
 * normal day on that account.
 *
 * Days use the trade's date prefix (YYYY-MM-DD), the same convention as the
 * Challenge Mode engine, so a breach date lines up with its daily-loss maths.
 */

const dayOf = (iso: string) => iso.slice(0, 10);

const median = (xs: number[]): number | undefined => {
  if (xs.length === 0) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const mean = (xs: number[]): number | undefined => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);

/** Accounts where a firm can fail you: challenges, funded accounts, anything with a prop firm or Challenge Mode. */
export function isPropAccount(a: Account): boolean {
  return a.type === "Challenge" || a.type === "Funded" || Boolean(a.propFirm) || Boolean(a.challenge?.enabled);
}

function liveTradesOf(a: Account, trades: Trade[]): Trade[] {
  return trades.filter((t) => t.accountId === a.id && t.type === "live").sort((x, y) => x.date.localeCompare(y.date));
}

function riskOf(t: Trade, a: Account): number | undefined {
  if (t.riskAmount != null && t.riskAmount > 0) return t.riskAmount;
  if (t.riskPercent != null && t.riskPercent > 0 && a.balance > 0) return (a.balance * t.riskPercent) / 100;
  return undefined;
}

export interface BreachDay {
  /** The trading day examined: the breach date, or the last day you traded before it. */
  date: string;
  trades: Trade[];
  pnl: number;
  /** Median trades per day on this account's other trading days. */
  normalTradesPerDay?: number;
  /** Average risk per trade on the breach day / median on other days (account currency). */
  avgRisk?: number;
  normalRisk?: number;
}

export function breachDay(a: Account, trades: Trade[], date: string): BreachDay | null {
  const own = liveTradesOf(a, trades).filter((t) => dayOf(t.date) <= date);
  if (own.length === 0) return null;
  const target = own.some((t) => dayOf(t.date) === date) ? date : dayOf(own[own.length - 1].date);
  const dayTrades = own.filter((t) => dayOf(t.date) === target);
  const others = own.filter((t) => dayOf(t.date) !== target);

  const perDay = new Map<string, number>();
  for (const t of others) perDay.set(dayOf(t.date), (perDay.get(dayOf(t.date)) ?? 0) + 1);

  const dayRisks = dayTrades.map((t) => riskOf(t, a)).filter((v): v is number => v !== undefined);
  const otherRisks = others.map((t) => riskOf(t, a)).filter((v): v is number => v !== undefined);

  return {
    date: target,
    trades: dayTrades,
    pnl: dayTrades.reduce((s, t) => s + t.pnl, 0),
    normalTradesPerDay: median(Array.from(perDay.values())),
    avgRisk: mean(dayRisks),
    normalRisk: median(otherRisks),
  };
}

export interface BreachSuggestion {
  firmRules: BreachRule[];
  rulesBroken: { rule: Violation; why: string }[];
  day: BreachDay | null;
}

const OVERTRADE_MIN = 3;
const OVERTRADE_X = 2;
const OVERSIZE_X = 1.4;

/**
 * Pre-fills the breach form from your own data. Every suggestion says why,
 * and you can untick it: the form asks, it doesn't decide.
 */
export function suggestBreach(a: Account, trades: Trade[], date: string): BreachSuggestion {
  const day = breachDay(a, trades, date);
  const firmRules: BreachRule[] = [];
  const broken = new Map<string, string>();
  const add = (rule: string, why: string) => { if (!broken.has(rule)) broken.set(rule, why); };

  const cfg = a.challenge?.enabled ? a.challenge : undefined;
  const start = a.balance;
  const dailyLimit = a.dailyLossLimit ?? (cfg && start > 0 ? (cfg.dailyLossPct / 100) * start : undefined);
  const ddLimit = a.maxDrawdownLimit ?? (cfg && start > 0 ? (cfg.maxDrawdownPct / 100) * start : undefined);

  if (day) {
    // Firm rules: did the numbers actually reach the limits? 5% slack for fees/swap the journal can't see.
    if (dailyLimit && day.pnl <= -dailyLimit * 0.95) firmRules.push("Daily loss limit");
    if (ddLimit) {
      let equity = start;
      let peak = start;
      let worst = 0;
      for (const t of liveTradesOf(a, trades).filter((x) => dayOf(x.date) <= day.date)) {
        equity += t.pnl;
        if (cfg?.drawdownMode === "trailing") peak = Math.max(peak, equity);
        worst = Math.max(worst, peak - equity);
      }
      if (worst >= ddLimit * 0.95) firmRules.push("Max drawdown");
    }

    // Your rules: what the trades of that day say.
    const n = day.trades.length;
    const counts = new Map<string, number>();
    for (const t of day.trades) for (const v of t.violations) counts.set(v, (counts.get(v) ?? 0) + 1);
    for (const [v, c] of Array.from(counts.entries()).sort((x, y) => y[1] - x[1])) add(v, `tagged on ${c} of ${n} trades that day`);

    for (const t of day.trades) {
      if (t.emotionBefore === "Revenge") add("Revenge Trade", "you logged an entry feeling Revenge");
      if (t.emotionBefore === "FOMO") add("FOMO", "you logged an entry feeling FOMO");
    }
    if (n >= OVERTRADE_MIN && day.normalTradesPerDay !== undefined && n >= day.normalTradesPerDay * OVERTRADE_X) {
      add("Overtrading", `${n} trades that day vs your usual ${+day.normalTradesPerDay.toFixed(1)}`);
    }
    if (day.avgRisk !== undefined && day.normalRisk !== undefined && day.avgRisk > day.normalRisk * OVERSIZE_X) {
      add("Broke Risk Rules", `average risk ${day.avgRisk.toFixed(0)} vs your usual ${day.normalRisk.toFixed(0)} ${a.currency}`);
    }
    if (cfg && start > 0 && day.avgRisk !== undefined) {
      const planned = ((a.type === "Funded" ? cfg.fundedRiskPct ?? cfg.baseRiskPct : cfg.baseRiskPct) / 100) * start;
      if (planned > 0 && day.avgRisk > planned * 1.25) {
        add("Broke Risk Rules", `average risk ${day.avgRisk.toFixed(0)} vs your Challenge Mode plan of ${planned.toFixed(0)} ${a.currency}`);
      }
    }
  }

  return { firmRules, rulesBroken: Array.from(broken.entries()).map(([rule, why]) => ({ rule, why })), day };
}

// ── Analytics ───────────────────────────────────────────────────────────────

export interface BreachRow {
  account: Account;
  breach: AccountBreach;
  /** Calendar days from first trade (or account creation) to the breach, inclusive. */
  daysLasted?: number;
  tradesTaken: number;
  netPnl: number;
  day: BreachDay | null;
}

export interface CountRow {
  key: string;
  /** Number of breaches that cite it. */
  count: number;
  /** Share of breaches, 0–1. */
  share: number;
}

export interface BreachSummary {
  rows: BreachRow[];
  propAccounts: number;
  breached: number;
  firmRules: CountRow[];
  rulesBroken: CountRow[];
  avgDaysLasted?: number;
  avgTradesTaken?: number;
  /** Breach days vs normal days, averaged across breaches that have both. */
  breachDayTrades?: number;
  normalDayTrades?: number;
  /** Breach-day risk per trade as a multiple of your usual risk on that account. */
  riskMultiple?: number;
  /** Breaches with no reason or rule recorded yet. */
  incomplete: number;
}

const DAY_MS = 86_400_000;

function tally(rows: BreachRow[], pick: (b: AccountBreach) => string[]): CountRow[] {
  const m = new Map<string, number>();
  for (const r of rows) for (const k of Array.from(new Set(pick(r.breach)))) m.set(k, (m.get(k) ?? 0) + 1);
  return Array.from(m.entries())
    .map(([key, count]) => ({ key, count, share: rows.length ? count / rows.length : 0 }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function breachSummary(accounts: Account[], trades: Trade[]): BreachSummary {
  const rows: BreachRow[] = accounts
    .filter((a): a is Account & { breach: AccountBreach } => Boolean(a.breach))
    .map((a) => {
      const own = liveTradesOf(a, trades).filter((t) => dayOf(t.date) <= a.breach.date);
      const startIso = own[0]?.date ?? a.createdAt;
      const days = Math.floor((Date.parse(a.breach.date) - Date.parse(dayOf(startIso))) / DAY_MS) + 1;
      return {
        account: a,
        breach: a.breach,
        daysLasted: Number.isFinite(days) && days > 0 ? days : undefined,
        tradesTaken: own.length,
        netPnl: own.reduce((s, t) => s + t.pnl, 0),
        day: breachDay(a, trades, a.breach.date),
      };
    })
    .sort((x, y) => y.breach.date.localeCompare(x.breach.date));

  const withDays = rows.map((r) => r.daysLasted).filter((v): v is number => v !== undefined);
  const dayPairs = rows.filter((r) => r.day && r.day.normalTradesPerDay !== undefined);
  const riskPairs = rows.filter((r) => r.day?.avgRisk !== undefined && r.day?.normalRisk !== undefined && r.day.normalRisk > 0);

  return {
    rows,
    propAccounts: accounts.filter(isPropAccount).length,
    breached: rows.length,
    firmRules: tally(rows, (b) => b.firmRules),
    rulesBroken: tally(rows, (b) => b.rulesBroken),
    avgDaysLasted: mean(withDays),
    avgTradesTaken: mean(rows.map((r) => r.tradesTaken)),
    breachDayTrades: mean(dayPairs.map((r) => r.day!.trades.length)),
    normalDayTrades: mean(dayPairs.map((r) => r.day!.normalTradesPerDay!)),
    // Compare risk as a ratio per account so different account sizes don't skew it.
    riskMultiple: mean(riskPairs.map((r) => r.day!.avgRisk! / r.day!.normalRisk!)),
    incomplete: rows.filter((r) => r.breach.firmRules.length === 0 && r.breach.rulesBroken.length === 0).length,
  };
}
