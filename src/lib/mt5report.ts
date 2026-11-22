import type { Direction, Trade } from "@/lib/types";
import { sessionFromDate } from "@/lib/types";

/* ──────────────────────────────────────────────────────────────────────────
 * MT5 history report → TradeEdge trades.
 * MT5 (File ▸ History ▸ right-click ▸ Report) saves an HTML (UTF-16) or XLSX
 * file whose "Positions" table has one row per closed position with the REAL
 * open/close time, lots, prices, stops, commission, swap and profit.
 * ────────────────────────────────────────────────────────────────────────── */

export interface ReportPosition {
  openTime: string; // as printed, broker server time: "2026.11.08 19:20:09"
  position: string;
  symbol: string;
  type: string; // buy | sell
  volume: number;
  openPrice: number;
  sl: number;
  tp: number;
  closeTime: string;
  closePrice: number;
  commission: number;
  swap: number;
  profit: number;
}

export interface ParsedReport {
  login?: string;
  name?: string;
  currency?: string;
  server?: string;
  positions: ReportPosition[];
  /** Totals printed in the report summary, when found. Used to cross-check the import. */
  summary: { netProfit?: number; totalTrades?: number; balance?: number };
  /** First rows found, so a failed parse can be diagnosed. */
  diagnostics: string[];
}

/* ── decoding ── */

/** MT5 writes HTML reports as UTF-16 LE with a BOM; handle that and plain UTF-8. */
export function decodeReportBytes(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
  // UTF-16 without BOM: lots of zero bytes at odd offsets
  let zeros = 0;
  for (let i = 1; i < Math.min(b.length, 400); i += 2) if (b[i] === 0) zeros++;
  if (zeros > 100) return new TextDecoder("utf-16le").decode(b);
  return new TextDecoder("utf-8").decode(b);
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** Every <tr> as an array of cell texts (works without a DOM, so it is testable in Node). */
export function htmlToRows(html: string): string[][] {
  const rows: string[][] = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let m: RegExpExecArray | null;
  while ((m = trRe.exec(html))) {
    const cells: string[] = [];
    const tdRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let c: RegExpExecArray | null;
    while ((c = tdRe.exec(m[1]))) {
      cells.push(decodeEntities(c[1].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim());
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

/* ── numbers ── */

export function parseNum(raw: string | number | null | undefined): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (raw == null) return 0;
  let s = String(raw).replace(/[\s\u00a0\u202f]/g, "");
  if (!s) return 0;
  if (s.includes(",") && s.includes(".")) s = s.replace(/,/g, "");
  else if (s.includes(",")) s = /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

const DATE_RE = /^\d{4}[.\-/]\d{2}[.\-/]\d{2}[ T]\d{2}:\d{2}(:\d{2})?/;

/* ── parsing the rows of any report layout ── */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export function parseMt5Rows(rows: unknown[][]): ParsedReport {
  const cell = (c: unknown): string => {
    if (c == null) return "";
    if (c instanceof Date) {
      const p = (n: number) => String(n).padStart(2, "0");
      return `${c.getUTCFullYear()}.${p(c.getUTCMonth() + 1)}.${p(c.getUTCDate())} ${p(c.getUTCHours())}:${p(c.getUTCMinutes())}:${p(c.getUTCSeconds())}`;
    }
    return String(c).trim();
  };
  const grid = rows.map((r) => r.map(cell));
  const report: ParsedReport = { positions: [], summary: {}, diagnostics: [] };

  // header block: "Account: 134768925 (USD, Exness-MT5Real9, real, Hedge)"
  for (const r of grid) {
    for (let i = 0; i < r.length; i++) {
      const label = norm(r[i]);
      const val = r.slice(i + 1).find((x) => x) ?? "";
      if (label === "account" && val && !report.login) {
        const login = /(\d{4,})/.exec(val);
        if (login) report.login = login[1];
        const meta = /\(([^)]*)\)/.exec(val);
        if (meta) {
          const parts = meta[1].split(",").map((x) => x.trim());
          if (/^[A-Z]{3}$/.test(parts[0] ?? "")) report.currency = parts[0];
          report.server = parts.find((p) => /-/.test(p) && !/^[A-Z]{3}$/.test(p));
        }
      } else if (label === "name" && val && !report.name) report.name = val;
      else if (label === "company" && val && !report.server) report.server = val;
      else if (/^(totalnetprofit)$/.test(label) && val) report.summary.netProfit = parseNum(val);
      else if (label === "totaltrades" && val) report.summary.totalTrades = Math.round(parseNum(val));
      else if (label === "balance" && val && /^[-\d\s.,]+$/.test(val)) report.summary.balance = parseNum(val);
    }
  }

  // locate the Positions header: has Position, Symbol, Type, Volume, Profit
  let hi = -1;
  for (let i = 0; i < grid.length; i++) {
    const keys = new Set(grid[i].map(norm));
    if (keys.has("position") && keys.has("symbol") && keys.has("type") && keys.has("volume") && keys.has("profit")) { hi = i; break; }
    // MT4 layout: Ticket, Open Time, Type, Size, Item, ... Profit
    if (keys.has("ticket") && keys.has("opentime") && keys.has("closetime") && keys.has("profit")) { hi = i; break; }
  }
  if (hi < 0) {
    report.diagnostics = grid.slice(0, 40).filter((r) => r.some(Boolean)).slice(0, 12).map((r) => r.filter(Boolean).join(" | ").slice(0, 160));
    return report;
  }

  const rawHeader = grid[hi];
  const compact = (r: string[]) => r.filter((c) => c !== "");
  const headerKeys = compact(rawHeader).map(norm);
  const isMt4 = headerKeys.includes("ticket");
  const rawKeys = rawHeader.map(norm);

  // column index lookup by name, taking the Nth occurrence (open/close Time and Price repeat)
  const idx = (keys: string[], name: string, nth = 0): number => {
    let seen = -1;
    for (let i = 0; i < keys.length; i++) if (keys[i] === name && ++seen === nth) return i;
    return -1;
  };

  const layouts = [
    { keys: rawKeys, take: (r: string[]) => r },
    { keys: headerKeys, take: (r: string[]) => compact(r) },
  ];

  for (let i = hi + 1; i < grid.length; i++) {
    const row = grid[i];
    if (!row.length) continue;
    const first = compact(row)[0] ?? "";
    if (!DATE_RE.test(first) && !(isMt4 && /^\d+$/.test(first))) {
      // a new section ("Orders", "Deals", "Results") ends the positions table once we have rows
      if (report.positions.length && /^(orders|deals|results|summary|working|open positions)/i.test(first)) break;
      continue;
    }
    // choose the layout whose width matches this row
    const L = layouts.find((l) => l.take(row).length === l.keys.length) ?? layouts.find((l) => l.take(row).length >= l.keys.length - 2);
    if (!L) continue;
    const c = L.take(row);
    const k = L.keys;
    const g = (name: string, nth = 0) => { const j = idx(k, name, nth); return j >= 0 ? c[j] ?? "" : ""; };
    const p: ReportPosition = isMt4
      ? {
          openTime: g("opentime"), position: g("ticket"), symbol: g("item"), type: g("type").toLowerCase(), volume: parseNum(g("size")),
          openPrice: parseNum(g("price", 0)), sl: parseNum(g("sl")), tp: parseNum(g("tp")),
          closeTime: g("closetime"), closePrice: parseNum(g("price", 1)),
          commission: parseNum(g("commission")), swap: parseNum(g("swap")), profit: parseNum(g("profit")),
        }
      : {
          openTime: g("time", 0), position: g("position"), symbol: g("symbol"), type: g("type").toLowerCase(), volume: parseNum(g("volume")),
          openPrice: parseNum(g("price", 0)), sl: parseNum(g("sl")), tp: parseNum(g("tp")),
          closeTime: g("time", 1), closePrice: parseNum(g("price", 1)),
          commission: parseNum(g("commission")), swap: parseNum(g("swap")), profit: parseNum(g("profit")),
        };
    if ((p.type === "buy" || p.type === "sell") && DATE_RE.test(p.openTime) && p.symbol) report.positions.push(p);
  }
  return report;
}

export function parseMt5Html(html: string): ParsedReport {
  return parseMt5Rows(htmlToRows(html));
}

/* ── report → trades ── */

/** "XAUUSDm" → "XAUUSD", "GER40.cash" → "GER40", "NAS100m" → "NAS100". */
export function normalizeSymbol(sym: string): string {
  let s = sym.trim().replace(/[.#_-].*$/, "");
  if (/^[A-Z]{6}[a-z]+$/.test(s)) s = s.slice(0, 6);
  else s = s.replace(/[a-z]+$/, "");
  return (s || sym).toUpperCase();
}

/** "2026.11.08 19:20:09" printed in broker time → ISO UTC, given the broker's UTC offset in hours. */
export function reportTimeToIso(t: string, utcOffsetHours: number): string {
  const m = /^(\d{4})[.\-/](\d{2})[.\-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(t);
  if (!m) return new Date(NaN).toISOString();
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) - utcOffsetHours * 3600_000;
  return new Date(ms).toISOString();
}

export interface ImportOptions {
  accountId: string;
  /** Broker server time offset from UTC in hours (Exness 0, many prop firms +2/+3). */
  utcOffsetHours: number;
  /** 1R in account currency. Used only when the stop loss can't give R (none set, or moved to breakeven). */
  oneRDollars?: number;
}

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

/** Facts MT5 knows. Everything else on a trade (emotion, tags, notes, plan) is the trader's and is never overwritten. */
export function positionToFacts(p: ReportPosition, report: ParsedReport, o: ImportOptions) {
  const direction: Direction = p.type === "buy" ? "long" : "short";
  const sign = direction === "long" ? 1 : -1;
  const net = p.profit + p.commission + p.swap;
  const stopDist = p.sl > 0 ? Math.abs(p.openPrice - p.sl) : 0;
  const move = (p.closePrice - p.openPrice) * sign;
  const slOnLossSide = p.sl > 0 && (direction === "long" ? p.sl < p.openPrice : p.sl > p.openPrice);
  // A stop within 2% of the entry distance of price is noise; a stop moved to break-even gives R = ∞.
  const stopUsable = stopDist > 0 && slOnLossSide && stopDist > Math.abs(p.openPrice) * 0.00005;
  let rr = 0;
  let rrUnknown = true;
  if (stopUsable) {
    rr = +(move / stopDist).toFixed(2);
    rrUnknown = false;
  } else if (o.oneRDollars && o.oneRDollars > 0) {
    rr = +(net / o.oneRDollars).toFixed(2);
    rrUnknown = false;
  }
  // Dollar risk, derived without contract specs: price distance to stop × dollars per price unit.
  let riskAmount: number | undefined;
  if (stopUsable && Math.abs(p.closePrice - p.openPrice) > 0 && p.profit !== 0) {
    riskAmount = +(stopDist * Math.abs(p.profit / (p.closePrice - p.openPrice))).toFixed(2);
  }
  const date = reportTimeToIso(p.openTime, o.utcOffsetHours);
  return {
    externalId: `${report.login ?? "mt5"}-${p.position}`,
    source: "mt5-report" as const,
    date,
    closeDate: reportTimeToIso(p.closeTime, o.utcOffsetHours),
    pair: normalizeSymbol(p.symbol),
    direction,
    entry: p.openPrice,
    exit: p.closePrice,
    stopLoss: p.sl > 0 ? p.sl : undefined,
    takeProfit: p.tp > 0 ? p.tp : undefined,
    lotSize: p.volume,
    pnl: +net.toFixed(2),
    commission: p.commission,
    swap: p.swap,
    rr,
    rrUnknown: rrUnknown ? true : undefined,
    riskAmount,
    session: sessionFromDate(new Date(date)),
  };
}

export interface ImportPlan {
  creates: Trade[];
  updates: Trade[];
  created: number;
  adopted: number; // matched an entry you logged by hand: kept your notes, took MT5's numbers
  refreshed: number; // already imported before
  /** Entries you logged by hand in the report's period that MT5 does not have. */
  orphans: Trade[];
  from: string;
  to: string;
  netPnl: number;
}

const ADOPT_WINDOW_MS = 45 * 60 * 1000;
const ADOPT_PRICE_TOL = 0.002;

export function planMt5Import(existing: Trade[], report: ParsedReport, o: ImportOptions): ImportPlan {
  const mine = existing.filter((t) => t.accountId === o.accountId && t.type === "live");
  const byExt = new Map(mine.filter((t) => t.externalId).map((t) => [t.externalId as string, t]));
  const manual = mine.filter((t) => !t.externalId);
  const claimed = new Set<string>();
  const plan: ImportPlan = { creates: [], updates: [], created: 0, adopted: 0, refreshed: 0, orphans: [], from: "", to: "", netPnl: 0 };

  const apply = (base: Trade, facts: ReturnType<typeof positionToFacts>): Trade => {
    const merged: Trade = { ...base, ...facts };
    // R from the stop is only trusted when it exists; otherwise keep what the trader entered.
    if (facts.rrUnknown && base.rr !== 0 && !base.rrUnknown) { merged.rr = base.rr; merged.rrUnknown = undefined; }
    if (facts.riskAmount === undefined && base.riskAmount !== undefined) merged.riskAmount = base.riskAmount;
    return merged;
  };

  let minOpen = Infinity, maxClose = -Infinity;
  for (const p of report.positions) {
    const facts = positionToFacts(p, report, o);
    plan.netPnl += facts.pnl;
    const open = new Date(facts.date).getTime();
    const close = new Date(facts.closeDate).getTime();
    if (Number.isFinite(open)) minOpen = Math.min(minOpen, open);
    if (Number.isFinite(close)) maxClose = Math.max(maxClose, close);

    const prior = byExt.get(facts.externalId);
    if (prior) {
      plan.updates.push(apply(prior, facts));
      plan.refreshed++;
      continue;
    }
    // adopt the closest hand-logged entry for the same instrument and direction
    let best: Trade | undefined, bestGap = Infinity;
    for (const m of manual) {
      if (claimed.has(m.id) || m.pair.toUpperCase() !== facts.pair || m.direction !== facts.direction) continue;
      const gap = Math.abs(new Date(m.date).getTime() - open);
      if (!(gap <= ADOPT_WINDOW_MS)) continue;
      if (m.entry != null && Math.abs(m.entry - facts.entry) > Math.abs(facts.entry) * ADOPT_PRICE_TOL) continue;
      if (gap < bestGap) { best = m; bestGap = gap; }
    }
    if (best) {
      claimed.add(best.id);
      plan.updates.push(apply(best, facts));
      plan.adopted++;
      continue;
    }
    const fresh: Trade = {
      id: newId(), accountId: o.accountId, type: "live", tags: [], violations: [], beforeImageIds: [], afterImageIds: [],
      notes: "", createdAt: new Date().toISOString(), needsReview: true, ...facts,
    } as Trade;
    plan.creates.push(fresh);
    plan.created++;
  }

  if (Number.isFinite(minOpen)) {
    plan.from = new Date(minOpen).toISOString();
    plan.to = new Date(Number.isFinite(maxClose) ? maxClose : minOpen).toISOString();
    plan.orphans = manual.filter((m) => {
      if (claimed.has(m.id)) return false;
      const t = new Date(m.date).getTime();
      return t >= minOpen - ADOPT_WINDOW_MS && t <= maxClose + ADOPT_WINDOW_MS;
    });
  }
  plan.netPnl = +plan.netPnl.toFixed(2);
  return plan;
}
