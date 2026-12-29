import type { Direction, ExitReason, Trade } from "@/lib/types";
import { sessionFromDate } from "@/lib/types";
import { normalizeSymbol } from "@/lib/mt5report";
import { usableStop } from "@/lib/tradeChart";

/** One closing deal, as sent by the TradeEdgeSync EA. Version 1 sends only the first block. */
export interface IncomingDeal {
  ticket: number | string;
  symbol: string;
  direction: Direction;
  openTimeUtc: string;
  entry?: number;
  exit?: number;
  /** v2: the stop the trade started with. v1: the stop as it was at the close. */
  stopLoss?: number;
  takeProfit?: number;
  volume?: number;
  /** Net: includes commission and swap. */
  profit: number;

  positionId?: number | string;
  closeTimeUtc?: string;
  stopAtClose?: number;
  positionVolume?: number;
  grossProfit?: number;
  commission?: number;
  swap?: number;
  reason?: "sl" | "tp" | "so" | "manual" | "expert" | "other";
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const same = (a?: number, b?: number) => num(a) && num(b) && Math.abs(a - b) <= Math.abs(b) * 1e-6;
const validIso = (s?: string) => {
  const ms = s ? Date.parse(s) : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
};

export const syncedTradeId = (login: string | number | undefined, ticket: string | number) => `mt5-${login ?? "x"}-${ticket}`;

/** The key an MT5 history report gives the whole position. */
export function positionKey(d: Pick<IncomingDeal, "positionId">, login: string | number | undefined): string | undefined {
  return d.positionId == null || login == null ? undefined : `${login}-${d.positionId}`;
}

export const isPartial = (d: IncomingDeal) => num(d.volume) && num(d.positionVolume) && d.positionVolume - d.volume > 1e-6;

/** A report has one row per position, so only a full close can carry the position's key. */
export function externalIdOf(d: IncomingDeal, login: string | number | undefined): string | undefined {
  return isPartial(d) ? undefined : positionKey(d, login);
}

function rFrom(direction: Direction, entry?: number, stop?: number, exit?: number): number | undefined {
  if (!usableStop(direction, entry, stop) || !num(exit)) return undefined;
  const e = entry as number;
  return +((direction === "long" ? exit - e : e - exit) / Math.abs(e - stop)).toFixed(2) + 0;
}

/** Money at risk, from the price distance to the stop and what each price unit was worth. */
function riskFrom(d: IncomingDeal, stop?: number): number | undefined {
  const gross = num(d.grossProfit) ? d.grossProfit : undefined;
  if (gross === undefined || gross === 0 || !num(d.entry) || !num(d.exit) || !usableStop(d.direction, d.entry, stop)) return undefined;
  const move = Math.abs(d.exit - d.entry);
  if (move === 0) return undefined;
  return +(Math.abs(d.entry - stop) * Math.abs(gross / move)).toFixed(2);
}

/** Within this many R of entry, a stop-out is a breakeven exit rather than a loss. */
const BREAKEVEN_R = 0.1;

export function exitReasonOf(d: IncomingDeal, rr?: number): ExitReason | undefined {
  if (d.reason === "tp") return "Take Profit";
  if (d.reason === "sl") return rr !== undefined && Math.abs(rr) <= BREAKEVEN_R ? "Breakeven" : "Stop Loss";
  if (d.reason === "manual") return isPartial(d) ? "Partial Close" : "Manual Close";
  return undefined;
}

export function dealToTrade(d: IncomingDeal, accountId: string, login: string | number | undefined, now = new Date()): Trade {
  const date = validIso(d.openTimeUtc) ?? now.toISOString();
  const rr = rFrom(d.direction, d.entry, d.stopLoss, d.exit);
  const trade: Trade = {
    id: syncedTradeId(login, d.ticket),
    accountId,
    type: "live",
    pair: normalizeSymbol(d.symbol),
    direction: d.direction,
    date,
    closeDate: validIso(d.closeTimeUtc),
    entry: d.entry,
    exit: d.exit,
    stopLoss: d.stopLoss,
    takeProfit: d.takeProfit,
    lotSize: d.volume,
    rr: rr ?? 0,
    rrUnknown: rr === undefined ? true : undefined, // no stop: R is undefined, kept out of R stats until the user sets it
    riskAmount: riskFrom(d, d.stopLoss),
    pnl: +(+d.profit).toFixed(2),
    commission: d.commission,
    swap: d.swap,
    exitReason: exitReasonOf(d, rr),
    externalId: externalIdOf(d, login),
    session: sessionFromDate(new Date(date)),
    tags: ["mt5-sync"],
    violations: [],
    beforeImageIds: [],
    afterImageIds: [],
    notes: "",
    needsReview: true,
    createdAt: now.toISOString(),
  };
  return trade;
}

/**
 * Brings a trade that is already in the journal up to date with what the EA knows.
 * Fills blanks, and repairs R when it was worked out from a stop that had been moved.
 * Never touches anything the trader wrote. Returns null when there is nothing to change.
 */
export function fillFromDeal(t: Trade, d: IncomingDeal, login: string | number | undefined): Trade | null {
  if (d.positionId == null) return null; // v1 has nothing to add
  const next: Trade = { ...t };
  let changed = false;
  const fill = <K extends keyof Trade>(k: K, v: Trade[K] | undefined) => {
    if (t[k] === undefined && v !== undefined) { next[k] = v; changed = true; }
  };
  fill("closeDate", validIso(d.closeTimeUtc));
  fill("commission", d.commission);
  fill("swap", d.swap);
  fill("externalId", externalIdOf(d, login));

  const rr = rFrom(d.direction, d.entry, d.stopLoss, d.exit);
  const stopIsMt5s = t.stopLoss === undefined || same(t.stopLoss, d.stopAtClose);
  if (rr !== undefined && stopIsMt5s && !same(t.stopLoss, d.stopLoss) && t.direction === d.direction) {
    // Was the stored R worked out from that same stop? If not, the trader set it: leave it.
    const dist = t.stopLoss !== undefined && num(t.entry) ? Math.abs(t.entry - t.stopLoss) : 0;
    const old = dist > 0 && num(t.exit) && num(t.entry) ? (t.direction === "long" ? t.exit - t.entry : t.entry - t.exit) / dist : undefined;
    const machineR = t.rrUnknown || (old !== undefined && Math.abs(old - t.rr) <= 0.011);
    if (machineR) {
      const oldRisk = riskFrom(d, t.stopLoss);
      next.stopLoss = d.stopLoss;
      next.rr = rr;
      next.rrUnknown = undefined;
      if (t.riskAmount === undefined || (oldRisk !== undefined && Math.abs(oldRisk - t.riskAmount) < 0.02)) next.riskAmount = riskFrom(d, d.stopLoss) ?? t.riskAmount;
      changed = true;
    }
  }
  fill("exitReason", exitReasonOf(d, next.rrUnknown ? undefined : next.rr));
  return changed ? next : null;
}
