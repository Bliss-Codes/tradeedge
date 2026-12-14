import { Trade, Strategy, hasR } from "@/lib/types";
import { executionSummary, fmtR, fmtPct, computeStats, planCheck } from "@/lib/metrics";
import { setupQuality } from "@/lib/quality";

export type InsightTone = "good" | "bad" | "watch";
/**
 * "confirmed": enough trades, and the result stays on the same side of zero
 * even at the cautious end of its likely range.
 * "early": a pattern worth watching that could still be chance.
 */
export type InsightConfidence = "confirmed" | "early";

export interface Insight {
  tone: InsightTone;
  title: string;
  detail: string;
  impactR: number; // absolute R weight, used for ranking
  confidence: InsightConfidence;
  sample: number; // trades behind the finding
}

const MIN_SAMPLE = 5; // never show a finding from fewer trades than this
const CONFIRM_SAMPLE = 20; // below this a finding is always an early signal
/**
 * One-sided ~90% bound. A group's average R must stay clear of zero at
 * mean − Z·SE (or mean + Z·SE for a leak) to count as confirmed, and groups
 * are ranked by that cautious bound, so 5 lucky trades can't outrank 60 solid ones.
 */
const Z = 1.28;

interface RSample {
  n: number;
  mean: number;
  se: number; // standard error of the mean; Infinity when n < 2
  net: number;
}

function rSample(trades: Trade[]): RSample {
  const v = trades.filter(hasR).map((t) => t.rr);
  const n = v.length;
  const net = v.reduce((a, b) => a + b, 0);
  const mean = n ? net / n : 0;
  if (n < 2) return { n, mean, se: Infinity, net };
  const variance = v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1);
  return { n, mean, se: Math.sqrt(variance / n), net };
}

const lower = (s: RSample) => s.mean - Z * s.se;
const upper = (s: RSample) => s.mean + Z * s.se;

/** Is the gap between two groups' average R more than noise? */
function gapConfirmed(a: RSample, b: RSample): boolean {
  if (a.n < CONFIRM_SAMPLE || b.n < CONFIRM_SAMPLE) return false;
  const se = Math.sqrt(a.se ** 2 + b.se ** 2);
  return Math.abs(a.mean - b.mean) - Z * se > 0;
}

const weight = (c: InsightConfidence) => (c === "confirmed" ? 1 : 0.5);
const caveat = (c: InsightConfidence) => (c === "early" ? " Could still be chance — keep logging before you act on it." : "");

function groupTrades(trades: Trade[], key: (t: Trade) => string | undefined): { label: string; trades: Trade[] }[] {
  const map = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = key(t);
    if (!k) continue;
    const arr = map.get(k);
    if (arr) arr.push(t);
    else map.set(k, [t]);
  }
  return [...map.entries()].map(([label, ts]) => ({ label, trades: ts }));
}

/**
 * Turns a trader's history into a short, ranked list of plain-language findings.
 * Everything is descriptive of the trader's own past results — not advice or a
 * prediction. Findings below MIN_SAMPLE are suppressed, and every finding says
 * whether it is confirmed or still an early signal.
 */
export function buildInsights(trades: Trade[], strategies: Strategy[]): Insight[] {
  const insights: Insight[] = [];
  if (trades.length < MIN_SAMPLE) return insights;

  const named = (id?: string) => (id ? strategies.find((s) => s.id === id)?.name ?? "Unknown" : "No strategy");

  // Candidate groups across the dimensions that matter most.
  const groups = [
    ...groupTrades(trades, (t) => `${t.pair} · ${t.session}`),
    ...groupTrades(trades, (t) => t.pair),
    ...groupTrades(trades, (t) => named(t.strategyId)),
  ]
    .map((g) => {
      const r = rSample(g.trades);
      const edgeConfirmed = r.n >= CONFIRM_SAMPLE && lower(r) > 0;
      const leakConfirmed = r.n >= CONFIRM_SAMPLE && upper(r) < 0;
      return { ...g, r, stats: computeStats(g.trades), edgeConfirmed, leakConfirmed };
    })
    // A group holding every trade (e.g. "No strategy" when none are set) singles nothing out.
    .filter((g) => g.r.n >= MIN_SAMPLE && g.trades.length < trades.length);

  // Best edge — a confirmed edge always beats an early signal; within each, rank
  // by the cautious end of the range rather than the raw average.
  const best = groups
    .filter((g) => g.r.net > 0)
    .sort((a, b) => Number(b.edgeConfirmed) - Number(a.edgeConfirmed) || lower(b.r) - lower(a.r))[0];
  if (best) {
    const confidence: InsightConfidence = best.edgeConfirmed ? "confirmed" : "early";
    insights.push({
      tone: "good",
      title: `Your strongest edge: ${best.label}`,
      detail:
        `${best.r.n} trades · ${fmtPct(best.stats.winRate)} win rate · ${best.r.mean.toFixed(2)}R per trade · ${fmtR(best.r.net)} net.` +
        (confidence === "confirmed" ? " This is where your money is made." : caveat(confidence)),
      impactR: Math.abs(best.r.net) * weight(confidence),
      confidence,
      sample: best.r.n,
    });
  }

  // Worst drag — confirmed leaks first, then ranked by the optimistic end, so only reliably bad groups lead.
  const worst = groups
    .filter((g) => g.r.net < 0 && g.label !== best?.label)
    .sort((a, b) => Number(b.leakConfirmed) - Number(a.leakConfirmed) || upper(a.r) - upper(b.r))[0];
  if (worst) {
    const confidence: InsightConfidence = worst.leakConfirmed ? "confirmed" : "early";
    insights.push({
      tone: "bad",
      title: `Biggest drag: ${worst.label}`,
      detail:
        `${worst.r.n} trades · ${fmtPct(worst.stats.winRate)} win rate · ${fmtR(worst.r.net)} net.` +
        (confidence === "confirmed" ? " Cutting setups like this would have lifted your bottom line." : caveat(confidence)),
      impactR: Math.abs(worst.r.net) * weight(confidence),
      confidence,
      sample: worst.r.n,
    });
  }

  // Discipline gap — the same followed/broken rule every other screen uses.
  const checks = trades.map((t) => ({ t, c: planCheck(t) }));
  const followed = rSample(checks.filter((x) => x.c.status === "followed").map((x) => x.t));
  const broken = rSample(checks.filter((x) => x.c.status === "broken").map((x) => x.t));
  if (broken.n >= MIN_SAMPLE && followed.n >= MIN_SAMPLE) {
    const gap = followed.mean - broken.mean;
    const confidence: InsightConfidence = gap > 0 && gapConfirmed(followed, broken) ? "confirmed" : "early";
    if (gap > 0) {
      insights.push({
        tone: broken.net < 0 ? "bad" : "watch",
        title: "Off-plan trades cost you",
        detail:
          `${broken.n} trades broke your plan and ran ${broken.mean.toFixed(2)}R each, vs ${followed.mean.toFixed(2)}R when you followed it — a ${gap.toFixed(2)}R gap per trade. Their total: ${fmtR(broken.net)}.` +
          caveat(confidence),
        impactR: (Math.abs(broken.net) + gap * broken.n) * weight(confidence),
        confidence,
        sample: broken.n + followed.n,
      });
    }
  }

  // Costliest single mistake, across logged violations and checklist breaks.
  const byReason = new Map<string, Trade[]>();
  for (const { t, c } of checks) for (const r of c.reasons) byReason.set(r, [...(byReason.get(r) ?? []), t]);
  const mistakes = [...byReason.entries()]
    .map(([label, ts]) => ({ label, r: rSample(ts) }))
    .filter((m) => m.r.n >= MIN_SAMPLE && m.r.net < 0)
    .sort((a, b) => a.r.net - b.r.net);
  const worstM = mistakes[0];
  if (worstM) {
    const confidence: InsightConfidence = worstM.r.n >= CONFIRM_SAMPLE && upper(worstM.r) < 0 ? "confirmed" : "early";
    insights.push({
      tone: "bad",
      title: `"${worstM.label}" is your costliest mistake`,
      detail:
        `It appears in ${worstM.r.n} trades for ${fmtR(worstM.r.net)}.` +
        (confidence === "confirmed" ? " Cutting this one habit is the fastest win available to you." : caveat(confidence)),
      impactR: (Math.abs(worstM.r.net) + 2) * weight(confidence),
      confidence,
      sample: worstM.r.n,
    });
  }

  // Execution leaks.
  const ex = executionSummary(trades);
  if (ex.sampled >= MIN_SAMPLE) {
    if (ex.cutEarly >= 2 && ex.cutEarlyCostR > 1) {
      const confidence: InsightConfidence = ex.cutEarly >= 10 ? "confirmed" : "early";
      insights.push({
        tone: "watch",
        title: "You close winners by hand before target",
        detail:
          `On ${ex.cutEarly} trades you closed manually well short of target. If every one had gone on to hit it, that's up to ${ex.cutEarlyCostR.toFixed(1)}R — check the after screenshots to see how many actually did.` +
          caveat(confidence),
        impactR: ex.cutEarlyCostR * 0.5 * weight(confidence), // an upper bound, so weighted down
        confidence,
        sample: ex.cutEarly,
      });
    }
    if (ex.letRun >= 2 && ex.letRunCostR > 1) {
      const confidence: InsightConfidence = ex.letRun >= 10 ? "confirmed" : "early";
      insights.push({
        tone: "bad",
        title: "You let losers run past stop",
        detail:
          `${ex.letRun} trades closed beyond the stop or lost well over 1R — about ${ex.letRunCostR.toFixed(1)}R of avoidable damage from moved stops or oversizing. Honor the stop.` +
          caveat(confidence),
        impactR: (ex.letRunCostR + 1) * weight(confidence),
        confidence,
        sample: ex.letRun,
      });
    }
  }

  // Grade integrity — do your A+ calls actually outperform?
  const aPlus = rSample(trades.filter((t) => t.grade === "A+"));
  const lowerGrades = rSample(trades.filter((t) => t.grade === "B" || t.grade === "C"));
  if (aPlus.n >= MIN_SAMPLE && lowerGrades.n >= MIN_SAMPLE) {
    const confidence: InsightConfidence = gapConfirmed(aPlus, lowerGrades) ? "confirmed" : "early";
    const sample = aPlus.n + lowerGrades.n;
    if (aPlus.mean <= lowerGrades.mean) {
      insights.push({
        tone: "watch",
        title: "Your grading needs recalibrating",
        detail:
          `A+ setups returned ${aPlus.mean.toFixed(2)}R vs ${lowerGrades.mean.toFixed(2)}R for B/C — your top grade isn't your best outcome. Re-examine what earns an A+.` +
          caveat(confidence),
        impactR: 3 * weight(confidence),
        confidence,
        sample,
      });
    } else {
      insights.push({
        tone: "good",
        title: "Your A+ grading is honest",
        detail:
          `A+ setups returned ${aPlus.mean.toFixed(2)}R vs ${lowerGrades.mean.toFixed(2)}R for B/C. Your judgment of a good setup holds up — trust it and be selective.` +
          caveat(confidence),
        impactR: 2 * weight(confidence),
        confidence,
        sample,
      });
    }
  }

  // Trades your own setup fields called "no setup" (e.g. "No Clear POI"): known before entry.
  const q = setupQuality(trades, strategies);
  if (q.invalid.total >= MIN_SAMPLE && q.invalid.netRR < 0) {
    insights.push({
      tone: "bad",
      title: "Invalid setups are costing you",
      detail: `${q.invalid.total} trades where a setup field said there was no setup made ${fmtR(q.invalid.netRR)} (${q.invalid.wins} won). Valid setups made ${fmtR(q.valid.netRR)} over ${q.valid.total} trades. If a field can't get a real answer, skip the trade.`,
      impactR: Math.abs(q.invalid.netRR),
      confidence: q.invalid.total >= CONFIRM_SAMPLE ? "confirmed" : "early",
      sample: q.invalid.total,
    });
  }

  return insights.sort((a, b) => b.impactR - a.impactR).slice(0, 6);
}
