import { Account, Strategy, Trade, hasR } from "@/lib/types";
import { executionFindings, planCheck, plannedRR } from "@/lib/metrics";
import { directionProblem, fieldIndex, heldOverWeekend, invalidSetupFields } from "@/lib/quality";

/**
 * Trade-by-trade audit: every problem a reviewer (you, a mentor or an AI)
 * should look at, with a plain reason. Shared by the MCP server and the
 * downloadable AI audit pack so both say the same thing.
 *
 * Severity:
 *  - high:   costs money or breaks a rule (invalid setup, off-plan, no stop, oversized, revenge re-entry,
 *            ran past the stop, prop trade held over the weekend)
 *  - medium: behaviour worth questioning (overtrading day, cut a winner early, stopped then hit target,
 *            unreviewed import, long/short that contradicts the prices)
 *  - low:    missing data that weakens the analysis (no exit reason, grade, strategy, peak R)
 */

export type AuditSeverity = "high" | "medium" | "low";

export interface AuditFlag {
  severity: AuditSeverity;
  code: string;
  text: string;
}

export interface AuditedTrade {
  trade: Trade;
  flags: AuditFlag[];
}

export interface AuditResult {
  trades: number;
  flagged: AuditedTrade[];
  /** How many trades carry each flag code. */
  counts: { code: string; severity: AuditSeverity; count: number; label: string }[];
  /** Share of trades with each piece of review data filled in, 0–100. */
  completeness: { field: string; pct: number }[];
  cleanTrades: number;
}

const OVERSIZE_X = 1.5;
const REVENGE_WINDOW_MIN = 60;
const OVERTRADE_MIN = 3;
const OVERTRADE_X = 2;

const LABELS: Record<string, string> = {
  invalid_setup: "No valid setup (a field said so)",
  held_weekend: "Prop trade held over the weekend",
  wrong_direction: "Long/short contradicts the prices",
  off_plan: "Broke the plan",
  no_stop: "No stop loss (R unknown)",
  oversized: "Risk well above usual",
  revenge: "Re-entered soon after a loss",
  ran_past_stop: "Loss went past the stop",
  overtrading: "Overtrading day",
  cut_early: "Closed a winner early by hand",
  stop_then_target: "Stopped out, then hit target",
  needs_review: "Imported, not reviewed",
  no_exit_reason: "No exit reason",
  no_grade: "No setup grade",
  no_strategy: "No strategy",
  no_peak: "Loser without 'ran before stop'",
};

const SEV_ORDER: Record<AuditSeverity, number> = { high: 0, medium: 1, low: 2 };

const median = (xs: number[]): number | undefined => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function riskOf(t: Trade, accounts: Account[]): number | undefined {
  if (t.riskAmount != null && t.riskAmount > 0) return t.riskAmount;
  const a = accounts.find((x) => x.id === t.accountId);
  if (t.riskPercent != null && t.riskPercent > 0 && a && a.balance > 0) return (a.balance * t.riskPercent) / 100;
  return undefined;
}

export function auditTrades(trades: Trade[], accounts: Account[], strategies: Strategy[] = []): AuditResult {
  const fields = fieldIndex(strategies);
  const flags = new Map<string, AuditFlag[]>();
  const add = (t: Trade, severity: AuditSeverity, code: string, text: string) => {
    const list = flags.get(t.id) ?? [];
    if (!list.some((f) => f.code === code)) list.push({ severity, code, text });
    flags.set(t.id, list);
  };

  // Per-account baselines: usual risk and usual trades per day.
  const byAccount = new Map<string, Trade[]>();
  for (const t of trades) byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t]);
  const usualRisk = new Map<string, number | undefined>();
  const usualPerDay = new Map<string, number | undefined>();
  for (const [id, list] of Array.from(byAccount.entries())) {
    usualRisk.set(id, median(list.map((t) => riskOf(t, accounts)).filter((v): v is number => v !== undefined)));
    const perDay = new Map<string, number>();
    for (const t of list) perDay.set(t.date.slice(0, 10), (perDay.get(t.date.slice(0, 10)) ?? 0) + 1);
    usualPerDay.set(id, median(Array.from(perDay.values())));
  }

  const exec = new Map(executionFindings(trades).map((f) => [f.trade.id, f]));

  for (const [accountId, list] of Array.from(byAccount.entries())) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const dayCounts = new Map<string, number>();
    for (const t of sorted) dayCounts.set(t.date.slice(0, 10), (dayCounts.get(t.date.slice(0, 10)) ?? 0) + 1);

    sorted.forEach((t, i) => {
      const bad = invalidSetupFields(t, fields);
      if (bad.length) add(t, "high", "invalid_setup", `Taken with no valid setup: ${bad.map((b) => `${b.field} "${b.value}"`).join(", ")}`);
      if (heldOverWeekend(t, accounts.find((a) => a.id === accountId))) add(t, "high", "held_weekend", "Held over the weekend on a prop account");
      const dir = directionProblem(t);
      if (dir) add(t, "medium", "wrong_direction", dir);

      const plan = planCheck(t);
      if (plan.status === "broken") add(t, "high", "off_plan", `Broke the plan: ${plan.reasons.join(", ")}`);
      if (t.rrUnknown) add(t, "high", "no_stop", "No stop loss recorded, so R is unknown and it's left out of R stats");

      const risk = riskOf(t, accounts);
      const usual = usualRisk.get(accountId);
      if (risk !== undefined && usual !== undefined && usual > 0 && risk > usual * OVERSIZE_X) {
        add(t, "high", "oversized", `Risked ${(risk / usual).toFixed(1)}× your usual on this account`);
      }

      const prev = sorted[i - 1];
      if (prev && prev.pnl < 0 && prev.date.slice(0, 10) === t.date.slice(0, 10)) {
        const mins = (Date.parse(t.date) - Date.parse(prev.date)) / 60000;
        if (mins >= 0 && mins <= REVENGE_WINDOW_MIN) add(t, "high", "revenge", `Opened ${Math.round(mins)} min after a losing trade on the same account`);
      }

      const f = exec.get(t.id);
      if (f?.kind === "let_run") add(t, "high", "ran_past_stop", `Lost ${t.rr.toFixed(2)}R: the stop was moved, missing or slipped`);
      if (f?.kind === "cut_early") add(t, "medium", "cut_early", `Closed by hand at ${t.rr.toFixed(2)}R of a planned ${f.planned.toFixed(2)}R`);

      const n = dayCounts.get(t.date.slice(0, 10)) ?? 0;
      const normal = usualPerDay.get(accountId);
      if (n >= OVERTRADE_MIN && normal !== undefined && n >= normal * OVERTRADE_X) {
        add(t, "medium", "overtrading", `${n} trades that day on this account vs your usual ${+normal.toFixed(1)}`);
      }

      const planned = plannedRR(t);
      if (hasR(t) && t.pnl < 0 && t.maxAfterExitR !== undefined && planned !== undefined && t.maxAfterExitR >= planned - 0.02) {
        add(t, "medium", "stop_then_target", `Reached the ${planned.toFixed(2)}R target after stopping out: stop may be too tight`);
      }
      if (t.needsReview) add(t, "medium", "needs_review", "Imported and still waiting for your review");

      if (!t.exitReason) add(t, "low", "no_exit_reason", "No exit reason");
      if (!t.grade) add(t, "low", "no_grade", "No setup grade");
      if (!t.strategyId) add(t, "low", "no_strategy", "No strategy");
      if (hasR(t) && t.pnl < 0 && t.maxFavorableR === undefined) add(t, "low", "no_peak", "Loser with no 'ran before the stop' value");
    });
  }

  const flagged = trades
    .filter((t) => (flags.get(t.id) ?? []).length > 0)
    .map((t) => ({ trade: t, flags: (flags.get(t.id) ?? []).sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]) }))
    .sort((a, b) => {
      const sev = (x: AuditedTrade) => x.flags.filter((f) => f.severity === "high").length * 100 + x.flags.filter((f) => f.severity === "medium").length * 10;
      return sev(b) - sev(a) || b.trade.date.localeCompare(a.trade.date);
    });

  const countMap = new Map<string, { severity: AuditSeverity; count: number }>();
  for (const a of flagged) for (const f of a.flags) {
    const c = countMap.get(f.code) ?? { severity: f.severity, count: 0 };
    c.count++;
    countMap.set(f.code, c);
  }
  const pct = (n: number) => (trades.length ? Math.round((n / trades.length) * 100) : 0);
  const losers = trades.filter((t) => hasR(t) && t.pnl < 0);

  return {
    trades: trades.length,
    flagged,
    counts: Array.from(countMap.entries())
      .map(([code, c]) => ({ code, severity: c.severity, count: c.count, label: LABELS[code] ?? code }))
      .sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || b.count - a.count),
    completeness: [
      { field: "Thesis", pct: pct(trades.filter((t) => (t.thesis ?? "").trim()).length) },
      { field: "Stop loss", pct: pct(trades.filter((t) => !t.rrUnknown && t.stopLoss !== undefined).length) },
      { field: "Exit reason", pct: pct(trades.filter((t) => t.exitReason).length) },
      { field: "Setup grade", pct: pct(trades.filter((t) => t.grade).length) },
      { field: "Emotion at entry", pct: pct(trades.filter((t) => t.emotionBefore).length) },
      { field: "Review notes", pct: pct(trades.filter((t) => (t.notes ?? "").trim()).length) },
      { field: "Ran before stop (losers)", pct: losers.length ? Math.round((losers.filter((t) => t.maxFavorableR !== undefined).length / losers.length) * 100) : 0 },
    ],
    cleanTrades: trades.length - flagged.filter((a) => a.flags.some((f) => f.severity !== "low")).length,
  };
}
