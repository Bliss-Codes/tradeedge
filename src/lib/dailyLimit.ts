import type { Account, Trade } from "@/lib/types";
import { resultToday } from "@/lib/metrics";

/** How much an account can still lose today before it hits its daily limit. */
export interface DailyRoom {
  account: Account;
  limit: number;
  /** Today's closed result, negative when down. */
  result: number;
  trades: number;
  lost: number;
  left: number;
  usedPct: number;
  /** Your own daily stop, when Challenge Mode is on. Always tighter than the firm's limit. */
  ownStop?: number;
  /** What you normally risk on this account, from its last 20 trades with a risk amount. */
  usualRisk?: number;
  /** Full losses at your usual risk that still fit. */
  lossesLeft?: number;
  level: "ok" | "warn" | "over";
}

/** The account's daily limit: the one typed on the account, else the one from Challenge Mode. */
export function dailyLimitOf(a: Account): number | undefined {
  if (a.dailyLossLimit && a.dailyLossLimit > 0) return a.dailyLossLimit;
  const c = a.challenge?.enabled ? a.challenge : undefined;
  return c && a.balance > 0 && c.dailyLossPct > 0 ? (c.dailyLossPct / 100) * a.balance : undefined;
}

/** Accounts you can trade today. A backtest, archived or failed account has no day to protect. */
export const isTradable = (a: Account) => !a.archived && !a.breach && a.type !== "Backtest";

export function dailyRoom(account: Account, allTrades: Trade[], now = new Date()): DailyRoom | null {
  const limit = dailyLimitOf(account);
  if (!limit) return null;
  const own = allTrades.filter((t) => t.accountId === account.id && t.type === "live");
  const { pnl: result, trades } = resultToday(own, now);
  const lost = Math.max(0, -result);
  const left = Math.max(0, limit - lost);

  const c = account.challenge?.enabled ? account.challenge : undefined;
  const stop = c && account.balance > 0 ? ((c.personalDailyStopPct ?? c.dailyLossPct / 2) / 100) * account.balance : undefined;
  const ownStop = stop && stop < limit ? stop : undefined;

  const risks = own
    .filter((t) => (t.riskAmount ?? 0) > 0)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 20)
    .map((t) => t.riskAmount as number)
    .sort((a, b) => a - b);
  const mid = Math.floor(risks.length / 2);
  const usualRisk = risks.length ? (risks.length % 2 ? risks[mid] : (risks[mid - 1] + risks[mid]) / 2) : undefined;
  const lossesLeft = usualRisk ? Math.floor(left / usualRisk + 1e-9) : undefined;

  const level = lost >= limit ? "over" : left <= limit * 0.3 || (ownStop !== undefined && lost >= ownStop) || lossesLeft === 0 ? "warn" : "ok";
  return { account, limit, result, trades, lost, left, usedPct: Math.min(100, (lost / limit) * 100), ownStop, usualRisk, lossesLeft, level };
}
