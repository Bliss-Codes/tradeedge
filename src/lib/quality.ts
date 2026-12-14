import { Account, CustomFieldDef, Direction, Strategy, Trade, hasR } from "@/lib/types";
import { computeStats, type Stats } from "@/lib/metrics";
import { isPropAccount } from "@/lib/breach";

/**
 * Trade quality checks that come straight from your own journal:
 *  - invalid setups: a strategy field answered with an option that means
 *    "there is no setup" (e.g. "No Clear POI"). Known before entry, so the
 *    "what if I had skipped them" comparison involves no hindsight.
 *  - direction slips: long/short that contradicts the trade's own prices.
 *  - weekend holds on prop accounts, the rule that ends many funded accounts.
 */

/** Option text that means "no setup" when a field hasn't been configured by hand. */
const DEFAULT_INVALID = /^\s*(no\s+clear|no\s+valid|no\s+setup|none\b|invalid|unclear)/i;

/** The options of a select field that mean there is no valid setup. */
export function invalidOptionsOf(def: CustomFieldDef): string[] {
  if (def.type !== "select") return [];
  const options = def.options ?? [];
  if (def.invalidOptions) return def.invalidOptions.filter((o) => options.includes(o));
  return options.filter((o) => DEFAULT_INVALID.test(o));
}

export function isInvalidOption(def: CustomFieldDef, value: unknown): boolean {
  return value !== undefined && value !== null && invalidOptionsOf(def).includes(String(value));
}

/** Every strategy field by id, so a trade's values resolve even if its strategy changed. */
export function fieldIndex(strategies: Strategy[]): Map<string, CustomFieldDef> {
  const m = new Map<string, CustomFieldDef>();
  for (const s of strategies) for (const f of s.fields ?? []) m.set(f.id, f);
  return m;
}

export interface InvalidField {
  field: string;
  value: string;
}

const LEGACY: [string, (t: Trade) => unknown][] = [
  ["Entry Model", (t) => t.entryModel],
  ["POI Type", (t) => t.poiType],
  ["Liquidity Taken", (t) => t.liquidityTaken],
];

/** The fields on this trade that say there was no valid setup. Empty for a valid one. */
export function invalidSetupFields(t: Trade, index: Map<string, CustomFieldDef>): InvalidField[] {
  const out: InvalidField[] = [];
  for (const [id, v] of Object.entries(t.fieldValues ?? {})) {
    const def = index.get(id);
    if (def && isInvalidOption(def, v)) out.push({ field: def.name, value: String(v) });
  }
  for (const [name, get] of LEGACY) {
    const v = get(t);
    if (typeof v === "string" && DEFAULT_INVALID.test(v) && !out.some((x) => x.field === name)) out.push({ field: name, value: v });
  }
  return out;
}

/** True when the trade has at least one structured setup field filled in. */
function hasSetupFields(t: Trade, index: Map<string, CustomFieldDef>): boolean {
  if (Object.keys(t.fieldValues ?? {}).some((id) => index.get(id)?.type === "select")) return true;
  return LEGACY.some(([, get]) => Boolean(get(t)));
}

export interface OptionRow {
  field: string;
  value: string;
  stats: Stats;
}

export interface SetupQuality {
  valid: Stats;
  invalid: Stats;
  /** Trades with no setup fields filled in: neither valid nor invalid. */
  unjudged: number;
  /** Results for each "no setup" answer, worst first. */
  byOption: OptionRow[];
  /** Running R in date order: as traded, and with the invalid setups left out. */
  curve: { date: string; actual: number; validOnly: number; invalid: boolean }[];
  invalidTrades: Trade[];
}

/** Valid vs invalid setups. Pass ideas (one row per setup), not every account's copy. */
export function setupQuality(trades: Trade[], strategies: Strategy[]): SetupQuality {
  const index = fieldIndex(strategies);
  const valid: Trade[] = [];
  const invalid: Trade[] = [];
  const byKey = new Map<string, { field: string; value: string; trades: Trade[] }>();
  let unjudged = 0;
  for (const t of trades) {
    const bad = invalidSetupFields(t, index);
    if (bad.length) {
      invalid.push(t);
      for (const b of bad) {
        const k = `${b.field}\u0000${b.value}`;
        const row = byKey.get(k) ?? { field: b.field, value: b.value, trades: [] };
        row.trades.push(t);
        byKey.set(k, row);
      }
    } else if (hasSetupFields(t, index)) valid.push(t);
    else unjudged++;
  }
  const curve: SetupQuality["curve"] = [];
  const invalidIds = new Set(invalid.map((t) => t.id));
  let a = 0;
  let v = 0;
  for (const t of [...trades].filter(hasR).sort((x, y) => x.date.localeCompare(y.date))) {
    const isBad = invalidIds.has(t.id);
    a += t.rr;
    if (!isBad) v += t.rr;
    curve.push({ date: t.date, actual: +a.toFixed(2), validOnly: +v.toFixed(2), invalid: isBad });
  }
  return {
    valid: computeStats(valid),
    invalid: computeStats(invalid),
    unjudged,
    byOption: Array.from(byKey.values())
      .map((r) => ({ field: r.field, value: r.value, stats: computeStats(r.trades) }))
      .sort((x, y) => x.stats.netRR - y.stats.netRR),
    curve,
    invalidTrades: invalid,
  };
}

/** The direction the trade's own prices imply: the stop first, then the target. */
export function impliedDirection(t: Pick<Trade, "entry" | "stopLoss" | "takeProfit">): Direction | undefined {
  if (t.entry == null) return undefined;
  if (t.stopLoss != null && t.stopLoss !== t.entry) return t.stopLoss > t.entry ? "short" : "long";
  if (t.takeProfit != null && t.takeProfit !== t.entry) return t.takeProfit > t.entry ? "long" : "short";
  return undefined;
}

/** Why the logged long/short looks wrong, or undefined when it agrees with the prices. */
export function directionProblem(t: Trade): string | undefined {
  const implied = impliedDirection(t);
  if (implied && implied !== t.direction) {
    const by = t.stopLoss != null && t.stopLoss !== t.entry ? "stop" : "target";
    const side = by === "stop" ? (t.stopLoss! > t.entry! ? "above" : "below") : t.takeProfit! > t.entry! ? "above" : "below";
    return `Logged ${t.direction} but the ${by} is ${side} entry, which is a ${implied}`;
  }
  if (t.entry != null && t.exit != null && t.exit !== t.entry && hasR(t) && t.rr !== 0) {
    const moved = t.direction === "long" ? t.exit - t.entry : t.entry - t.exit;
    if (Math.sign(moved) !== Math.sign(t.rr)) {
      return `Logged ${t.direction} but the exit is ${t.exit > t.entry ? "above" : "below"} entry on a ${t.rr > 0 ? "win" : "loss"}`;
    }
  }
  return undefined;
}

/** A prop-account trade that stayed open over a Saturday (needs a known close time). */
export function heldOverWeekend(t: Trade, account: Account | undefined): boolean {
  if (!account || !isPropAccount(account) || !t.closeDate) return false;
  const start = Date.parse(t.date.slice(0, 10) + "T00:00:00Z");
  const end = Date.parse(t.closeDate.slice(0, 10) + "T00:00:00Z");
  if (!(end > start)) return false;
  for (let d = start + 86400000; d <= end; d += 86400000) if (new Date(d).getUTCDay() === 6) return true;
  return false;
}
