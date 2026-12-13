import { Trade, hasR } from "@/lib/types";
import { plannedRR } from "@/lib/metrics";

/**
 * How far trades ran on either side of your exit:
 *  - before the stop: losers that were in profit first (maxFavorableR)
 *  - after the target: winners that kept going once you were out (maxAfterExitR)
 *  - after the stop: stop-outs that then went on to your target
 *
 * All measured in R from entry. Only trades where you logged the number count;
 * coverage is reported so a handful of entries isn't read as a rule.
 */

export interface Bucket {
  label: string;
  count: number;
}

const median = (xs: number[]): number | undefined => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function bucketize(values: number[], edges: { label: string; test: (v: number) => boolean }[]): Bucket[] {
  return edges.map((e) => ({ label: e.label, count: values.filter(e.test).length }));
}

export interface BeforeStop {
  /** Losing trades with R. */
  losers: number;
  /** Of those, how many have "ran before the stop" logged. */
  withData: number;
  medianRun?: number;
  /** Losers that were up at least +1R first. */
  reached1R: number;
  /** Losers that got within 80% of their planned target before reversing. */
  nearTarget: number;
  buckets: Bucket[];
}

export function runBeforeStop(trades: Trade[]): BeforeStop {
  const losers = trades.filter((t) => hasR(t) && t.pnl < 0);
  const logged = losers.filter((t) => t.maxFavorableR !== undefined);
  const runs = logged.map((t) => Math.max(0, t.maxFavorableR as number));
  return {
    losers: losers.length,
    withData: logged.length,
    medianRun: median(runs),
    reached1R: runs.filter((v) => v >= 1).length,
    nearTarget: logged.filter((t) => {
      const p = plannedRR(t);
      return p !== undefined && p > 0 && (t.maxFavorableR as number) >= p * 0.8;
    }).length,
    buckets: bucketize(runs, [
      { label: "Never really in profit (< 0.25R)", test: (v) => v < 0.25 },
      { label: "+0.25R to +0.5R", test: (v) => v >= 0.25 && v < 0.5 },
      { label: "+0.5R to +1R", test: (v) => v >= 0.5 && v < 1 },
      { label: "+1R to +2R", test: (v) => v >= 1 && v < 2 },
      { label: "+2R or more", test: (v) => v >= 2 },
    ]),
  };
}

export interface AfterTarget {
  /** Winning trades with R. */
  winners: number;
  withData: number;
  /** Median extra R price travelled past your exit (can be negative: reversed straight away). */
  medianExtra?: number;
  /** Winners where price went at least 1R / 2R further than where you closed. */
  extra1R: number;
  extra2R: number;
  buckets: Bucket[];
}

export function runAfterTarget(trades: Trade[]): AfterTarget {
  const winners = trades.filter((t) => hasR(t) && t.pnl > 0);
  const logged = winners.filter((t) => t.maxAfterExitR !== undefined);
  const extra = logged.map((t) => (t.maxAfterExitR as number) - t.rr);
  return {
    winners: winners.length,
    withData: logged.length,
    medianExtra: median(extra),
    extra1R: extra.filter((v) => v >= 1).length,
    extra2R: extra.filter((v) => v >= 2).length,
    buckets: bucketize(extra, [
      { label: "Turned at your exit (< +0.25R more)", test: (v) => v < 0.25 },
      { label: "+0.25R to +1R further", test: (v) => v >= 0.25 && v < 1 },
      { label: "+1R to +2R further", test: (v) => v >= 1 && v < 2 },
      { label: "+2R to +4R further", test: (v) => v >= 2 && v < 4 },
      { label: "+4R or more further", test: (v) => v >= 4 },
    ]),
  };
}

export interface AfterStop {
  losers: number;
  withData: number;
  /** Stop-outs that afterwards reached the trade's planned target. */
  hitTarget: number;
  /** Stop-outs that afterwards went at least +1R in your direction. */
  reversed1R: number;
}

export function runAfterStop(trades: Trade[]): AfterStop {
  const losers = trades.filter((t) => hasR(t) && t.pnl < 0);
  const logged = losers.filter((t) => t.maxAfterExitR !== undefined);
  return {
    losers: losers.length,
    withData: logged.length,
    hitTarget: logged.filter((t) => {
      const p = plannedRR(t);
      return p !== undefined && p > 0 && (t.maxAfterExitR as number) >= p - 0.02; // R is stored to 2 dp: a price typed at the TP rounds a hair under
    }).length,
    reversed1R: logged.filter((t) => (t.maxAfterExitR as number) >= 1).length,
  };
}
