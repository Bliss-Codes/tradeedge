import type { Direction, Trade } from "@/lib/types";

/**
 * The candles around one trade, as sent by the MT5 EA, and what they say about it.
 * Pure functions only: the sync endpoint and the chart both use them.
 */

/** [open time in unix seconds UTC, open, high, low, close] */
export type Bar = [number, number, number, number, number];

/** Prices, not R: if you correct the stop later, every R below follows. */
export interface ChartMeasures {
  /** Best and worst price while the trade was open. */
  best?: number;
  worst?: number;
  /** Best price in the trade's direction after the exit. Only set once the window has passed. */
  afterBest?: number;
  /** How long after the exit was watched, in hours of trading. */
  afterHours?: number;
}

export interface TradeChart {
  /** Candle size in minutes. */
  tf: number;
  digits: number;
  complete: boolean;
  bars: Bar[];
  measures: ChartMeasures;
}

export interface IncomingChart {
  ticket: number | string;
  positionId?: number | string;
  tf: number;
  digits?: number;
  best?: number;
  worst?: number;
  complete?: boolean;
  bars: unknown;
}

const TIMEFRAMES = new Set([1, 5, 15, 30, 60, 240, 1440]);
const MAX_BARS = 1500;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const price = (v: unknown): number | undefined => (num(v) && v > 0 ? v : undefined);

/** A stop only measures risk when it sits on the losing side of entry by more than noise. */
export function usableStop(direction: Direction, entry?: number, stop?: number): stop is number {
  if (!num(entry) || !num(stop) || stop <= 0) return false;
  const dist = direction === "long" ? entry - stop : stop - entry;
  return dist > Math.abs(entry) * 0.00005;
}

/** A price as R from entry, or undefined without a usable stop. */
export function priceToR(t: Pick<Trade, "direction" | "entry" | "stopLoss">, p?: number): number | undefined {
  if (!num(p) || !usableStop(t.direction, t.entry, t.stopLoss)) return undefined;
  const entry = t.entry as number;
  const r = (t.direction === "long" ? p - entry : entry - p) / Math.abs(entry - (t.stopLoss as number));
  return +r.toFixed(2) + 0; // + 0 turns -0 into 0
}

/** Keeps only sane, ascending candles. Null when nothing usable was sent. */
export function parseBars(raw: unknown): Bar[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BARS) return null;
  const out: Bar[] = [];
  for (const b of raw) {
    if (!Array.isArray(b) || b.length !== 5 || !b.every(num)) return null;
    const [t, o, h, l, c] = b as Bar;
    if (l <= 0 || h < Math.max(o, c) || l > Math.min(o, c)) return null;
    if (out.length && t <= out[out.length - 1][0]) continue;
    out.push([t, o, h, l, c]);
  }
  return out;
}

/**
 * Best price after the exit.
 * A winner is followed only until price comes back to the original stop, because past that
 * point you could not still have been holding it. A stopped-out loser is followed for the
 * whole window: that is the "was my stop too tight?" question.
 */
export function bestAfterExit(
  t: Pick<Trade, "direction" | "entry" | "exit" | "stopLoss" | "closeDate">,
  bars: Bar[]
): number | undefined {
  if (!t.closeDate || !num(t.exit) || !num(t.entry)) return undefined;
  const close = Date.parse(t.closeDate) / 1000;
  if (!Number.isFinite(close)) return undefined;
  const long = t.direction === "long";
  const won = long ? t.exit > t.entry : t.exit < t.entry;
  const stop = won && usableStop(t.direction, t.entry, t.stopLoss) ? (t.stopLoss as number) : undefined;
  let best: number | undefined;
  for (const [time, , high, low] of bars) {
    if (time <= close) continue; // the exit candle holds prices from before you were out
    // Stop and new high in the same candle: assume the stop came first.
    if (stop !== undefined && (long ? low <= stop : high >= stop)) break;
    const p = long ? high : low;
    if (best === undefined || (long ? p > best : p < best)) best = p;
  }
  return best;
}

export function buildChart(raw: IncomingChart, t: Trade): TradeChart | null {
  if (!raw || !TIMEFRAMES.has(raw.tf)) return null;
  const bars = parseBars(raw.bars);
  if (!bars) return null;
  const complete = raw.complete === true;
  const measures: ChartMeasures = { best: price(raw.best), worst: price(raw.worst) };
  if (complete && t.closeDate) {
    const close = Date.parse(t.closeDate) / 1000;
    measures.afterBest = bestAfterExit(t, bars);
    // Hours of trading, so a weekend in the middle doesn't count.
    measures.afterHours = Math.round((bars.filter((b) => b[0] > close).length * raw.tf) / 60);
  }
  const digits = num(raw.digits) ? Math.min(8, Math.max(0, Math.round(raw.digits))) : 5;
  return { tf: raw.tf, digits, complete, bars, measures };
}

/** The measurements in R, using the trade's own entry and stop. */
export function chartRuns(t: Pick<Trade, "direction" | "entry" | "stopLoss">, m: ChartMeasures) {
  return {
    best: priceToR(t, m.best),
    worst: priceToR(t, m.worst),
    afterBest: priceToR(t, m.afterBest),
  };
}

/** Fills "how far it ran" from the candles. A number you typed yourself always wins. */
export function fillRuns(t: Trade, m: ChartMeasures): Trade | null {
  if (t.rrUnknown) return null;
  const r = chartRuns(t, m);
  const next = { ...t };
  let changed = false;
  if (t.maxFavorableR === undefined && r.best !== undefined) { next.maxFavorableR = Math.max(0, r.best); changed = true; }
  if (t.maxAfterExitR === undefined && r.afterBest !== undefined) { next.maxAfterExitR = r.afterBest; changed = true; }
  return changed ? next : null;
}
