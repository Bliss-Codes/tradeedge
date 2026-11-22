import type { Account, Trade } from "@/lib/types";
import { outcomeOf, hasR } from "@/lib/types";
import { computeStats } from "@/lib/metrics";

/** Behaviours that turn one bad trade into a bad day. Detected from real timestamps, lots, stops and P&L. */
export type RiskKind = "reentry" | "sizeUp" | "oversize" | "tilt" | "noStop" | "overtrading" | "limit";

export const RISK_INFO: Record<RiskKind, { label: string; desc: string }> = {
  reentry: { label: "Re-entry right after a loss", desc: "Opened within 15 minutes of closing a losing trade on the same account." },
  sizeUp: { label: "Bigger size after a loss", desc: "Risk or lot size at least 1.5× your recent normal, straight after a loss." },
  oversize: { label: "Oversized trade", desc: "Risk or lot size at least 2× your recent normal." },
  tilt: { label: "Trading on after 2+ losses", desc: "Took another trade after two or more losses in a row the same day." },
  noStop: { label: "No stop loss", desc: "Imported trade with no stop loss set." },
  overtrading: { label: "Overtrading day", desc: "Far more trades than your usual day (at least 6 and 2× your median)." },
  limit: { label: "Traded past the daily loss limit", desc: "Opened a trade after the account's daily loss limit was already hit." },
};

export interface RiskFlag { tradeId: string; kind: RiskKind; detail: string }

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const WINDOW_MS = 15 * 60 * 1000;

export function detectRiskFlags(trades: Trade[], accounts: Account[]): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const seen = new Set<string>();
  const add = (t: Trade, kind: RiskKind, detail: string) => {
    const k = `${t.id}:${kind}`;
    if (seen.has(k)) return;
    seen.add(k);
    flags.push({ tradeId: t.id, kind, detail });
  };

  const byAccount = new Map<string, Trade[]>();
  for (const t of trades) if (t.type === "live") byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t]);

  for (const [accountId, list0] of byAccount) {
    const list = [...list0].sort((a, b) => a.date.localeCompare(b.date));
    const acct = accounts.find((a) => a.id === accountId);

    // trades per UTC day → baseline for overtrading
    const perDay = new Map<string, number>();
    for (const t of list) perDay.set(t.date.slice(0, 10), (perDay.get(t.date.slice(0, 10)) ?? 0) + 1);
    const usual = median([...perDay.values()]);
    const overLimit = Math.max(6, usual * 2);
    const dayIndex = new Map<string, number>();
    const dayPnl = new Map<string, number>();

    list.forEach((t, i) => {
      const day = t.date.slice(0, 10);
      const prev = i > 0 ? list[i - 1] : undefined;
      const prevLoss = prev ? outcomeOf(prev) === "loss" : false;

      // re-entry after a loss
      if (prev && prevLoss) {
        const prevEnd = new Date(prev.closeDate ?? prev.date).getTime();
        const gap = new Date(t.date).getTime() - prevEnd;
        if (gap >= 0 && gap <= WINDOW_MS) add(t, "reentry", `Opened ${Math.max(1, Math.round(gap / 60000))} min after a loss`);
      }

      // size vs recent normal (prefer dollar risk, fall back to lots on the same pair)
      const before = list.slice(Math.max(0, i - 20), i);
      const riskBase = before.map((x) => x.riskAmount).filter((v): v is number => typeof v === "number" && v > 0);
      let ratio = 0, unit = "";
      if (t.riskAmount && riskBase.length >= 5) { ratio = t.riskAmount / median(riskBase); unit = `risk ${Math.round(t.riskAmount)} vs usual ${Math.round(median(riskBase))}`; }
      else {
        const lots = before.filter((x) => x.pair === t.pair).map((x) => x.lotSize).filter((v): v is number => typeof v === "number" && v > 0);
        if (t.lotSize && lots.length >= 5) { ratio = t.lotSize / median(lots); unit = `${t.lotSize} lots vs usual ${+median(lots).toFixed(2)}`; }
      }
      if (ratio >= 1.5 && prevLoss) add(t, "sizeUp", `${unit} after a loss`);
      if (ratio >= 2) add(t, "oversize", unit);

      // trading on after 2+ consecutive losses today
      let streak = 0;
      for (let j = i - 1; j >= 0 && list[j].date.slice(0, 10) === day && outcomeOf(list[j]) === "loss"; j--) streak++;
      if (streak >= 2) add(t, "tilt", `Took trade #${(dayIndex.get(day) ?? 0) + 1} of the day after ${streak} losses in a row`);

      // no stop loss on imported trades
      if (!t.stopLoss && (t.source === "mt5-report" || t.tags.includes("mt5-sync"))) add(t, "noStop", "No stop loss on this position");

      // overtrading
      const n = (dayIndex.get(day) ?? 0) + 1;
      dayIndex.set(day, n);
      if (n > overLimit && perDay.size >= 5) add(t, "overtrading", `Trade #${n} today (your usual day is ${usual})`);

      // past the daily loss limit
      const limit = acct?.dailyLossLimit;
      const soFar = dayPnl.get(day) ?? 0;
      if (limit && limit > 0 && soFar <= -limit) add(t, "limit", `Day was already down ${Math.abs(Math.round(soFar))} (limit ${limit})`);
      dayPnl.set(day, soFar + t.pnl);
    });
  }
  return flags;
}

export interface RiskRow {
  kind: RiskKind; label: string; desc: string;
  trades: number; knownR: number; winRatePct: number; netR: number; avgR: number; netPnl: number;
}

export function summarizeRisk(trades: Trade[], flags: RiskFlag[]) {
  const byId = new Map(trades.map((t) => [t.id, t]));
  const kinds = new Map<RiskKind, Trade[]>();
  const flaggedIds = new Set<string>();
  for (const f of flags) {
    const t = byId.get(f.tradeId);
    if (!t) continue;
    flaggedIds.add(t.id);
    kinds.set(f.kind, [...(kinds.get(f.kind) ?? []), t]);
  }
  const rows: RiskRow[] = [...kinds.entries()].map(([kind, ts]) => {
    const s = computeStats(ts);
    return { kind, ...RISK_INFO[kind], trades: ts.length, knownR: ts.filter(hasR).length, winRatePct: s.winRate, netR: s.netRR, avgR: s.avgRR, netPnl: s.netPnl };
  }).sort((a, b) => a.netR - b.netR);
  const live = trades.filter((t) => t.type === "live");
  const clean = computeStats(live.filter((t) => !flaggedIds.has(t.id)));
  const flagged = computeStats(live.filter((t) => flaggedIds.has(t.id)));
  const flaggedTrades = live.filter((t) => flaggedIds.has(t.id));
  const cleanTrades = live.filter((t) => !flaggedIds.has(t.id));
  return {
    rows, clean, flagged, flaggedCount: flaggedIds.size, total: live.length,
    flaggedKnownR: flaggedTrades.filter(hasR).length, cleanKnownR: cleanTrades.filter(hasR).length,
  };
}
