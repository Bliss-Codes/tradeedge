// ── TradeEdge domain types ────────────────────────────────────────────

export type Direction = "long" | "short";
export type Outcome = "win" | "loss" | "be";
export type TradeType = "live" | "backtest" | "forward";

export const SESSIONS = ["London", "New York", "Asia", "Overlap"] as const;
export type Session = (typeof SESSIONS)[number];

/**
 * Map a timestamp to a forex session by UTC hour (the global convention):
 *  - Asia        22:00–08:00 UTC
 *  - London      08:00–13:00 UTC
 *  - Overlap     13:00–16:00 UTC  (London/New York both open — the busiest window)
 *  - New York    16:00–22:00 UTC
 */
export function sessionFromDate(d: Date): Session {
  const h = d.getUTCHours();
  if (h >= 8 && h < 13) return "London";
  if (h >= 13 && h < 16) return "Overlap";
  if (h >= 16 && h < 22) return "New York";
  return "Asia";
}

// `market` is legacy — the pair identifies the market now. Kept optional so
// older records remain valid; no longer collected on new trades.
export const MARKETS = ["Forex", "Indices", "Crypto", "Commodities", "Stocks"] as const;
export type Market = (typeof MARKETS)[number];

/** Common instruments for the quick-pick pair picker (you can still type any). */
export const COMMON_PAIRS = [
  "EURUSD", "GBPUSD", "XAUUSD", "GBPJPY", "USDJPY", "AUDUSD",
  "USDCAD", "NZDUSD", "EURJPY", "EURGBP", "USDCHF", "AUDJPY",
  "US30", "NAS100", "SPX500", "GER40", "UK100", "BTCUSD", "ETHUSD", "XAGUSD",
];

export const EMOTIONS = ["Neutral", "Focused", "Fear", "FOMO", "Revenge", "Frustrated"] as const;
/** Built-ins are suggestions, not a closed set — users add their own. */
export type Emotion = (typeof EMOTIONS)[number] | (string & {});

// SMC / liquidity trade taxonomy
export const HTF_BIAS = ["Bullish", "Bearish"] as const;
export type HtfBias = (typeof HTF_BIAS)[number];

export const ENTRY_MODELS = [
  "Liquidity Sweep + FVG",
  "Liquidity Sweep + OB",
  "Liquidity Sweep + Breaker",
  "MSS + FVG",
  "MSS + OB",
  "MSS + Breaker",
] as const;
export type EntryModel = (typeof ENTRY_MODELS)[number];

export const POI_TYPES = ["FVG", "Order Block", "Supply Zone", "Demand Zone", "Breaker Block"] as const;
export type PoiType = (typeof POI_TYPES)[number];

export const LIQUIDITY_TYPES = [
  "PDH",
  "PDL",
  "Asian High",
  "Asian Low",
  "Equal Highs",
  "Equal Lows",
  "Session High",
  "Session Low",
  "Weekly High",
  "Weekly Low",
  "Trendline Liquidity",
] as const;
export type LiquidityType = (typeof LIQUIDITY_TYPES)[number];

export const EXIT_REASONS = ["Take Profit", "Stop Loss", "Breakeven", "Manual Close", "Partial Close"] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];

export const QUALITY_LABELS: Record<number, string> = {
  1: "Poor",
  2: "Below Average",
  3: "Average",
  4: "Good",
  5: "Textbook Setup",
};

export const MISSED_REASONS = [
  "Sleeping",
  "Working",
  "Hesitation",
  "Did Not See Setup",
  "News Event",
  "No Alert",
  "Other",
] as const;
export type MissedReason = (typeof MISSED_REASONS)[number];

export const VIOLATIONS = [
  "Entered Early",
  "Entered Late",
  "No Confirmation",
  "FOMO",
  "Revenge Trade",
  "Overtrading",
  "Ignored Setup Rules",
  "Broke Risk Rules",
] as const;
/** Built-ins are suggestions, not a closed set — users add their own. */
export type Violation = (typeof VIOLATIONS)[number] | (string & {});

export const ACCOUNT_TYPES = ["Personal", "Demo", "Challenge", "Funded", "Backtest"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

// Grade C retired from new entries; older C trades still display in analytics.
export const GRADES = ["A+", "A", "B"] as const;
export type Grade = (typeof GRADES)[number] | "C";

export const DEFAULT_TAGS = [
  "Structure",
  "Liquidity",
  "MSS",
  "POI",
  "FVG",
  "OB",
  "Breaker",
  "Sweep",
  "Trendline",
  "ChoCH",
];

/** The prop firm's rule that ended the account. */
export const BREACH_RULES = [
  "Daily loss limit",
  "Max drawdown",
  "Max risk / lot size",
  "Consistency rule",
  "News trading",
  "Weekend / overnight holding",
  "Inactivity",
  "Prohibited strategy",
  "Other",
] as const;
export type BreachRule = (typeof BREACH_RULES)[number] | (string & {});

/** Why a prop account failed: the firm's rule, and which of your own rules you broke on the way. */
export interface AccountBreach {
  /** Day the account was breached, YYYY-MM-DD. */
  date: string;
  /** Firm rule(s) that were hit. */
  firmRules: BreachRule[];
  /** Your own trading rules broken in the lead-up (same list as trade violations). */
  rulesBroken: Violation[];
  /** What happened, in your words. */
  note?: string;
  markedAt: string;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  broker?: string;
  balance: number;
  propFirm?: string;
  currency: string;
  archived?: boolean; // hidden from active views; trades preserved for review
  /** MT5 login number, learned from an imported report so the next one auto-matches. */
  mt5Login?: string;
  /** Last MT5 history import for this account. */
  lastImport?: { at: string; positions: number; netPnl: number; from: string; to: string; reportNet?: number };
  dailyLossLimit?: number; // max loss allowed in one day (account currency)
  maxDrawdownLimit?: number; // max peak-to-trough drawdown (account currency)
  /** Challenge Mode config (see lib/challenge.ts) — rides along in the jsonb snapshot. */
  challenge?: import("@/lib/challenge").ChallengeConfig;
  /** Set when the account was failed/breached. Rides in the jsonb snapshot, no migration. */
  breach?: AccountBreach;
  /** What the challenge cost to buy, in the account currency (prop accounts). */
  challengeFee?: number;
  /** Money actually paid out to you from this account. */
  payouts?: Payout[];
  createdAt: string;
}

/** A withdrawal you received from a funded account. */
export interface Payout {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  amount: number;
  note?: string;
}

export type FieldType = "select" | "text" | "number" | "boolean";

/** A user-defined field attached to a strategy. The strategy is the template. */
export interface CustomFieldDef {
  id: string;
  name: string;
  type: FieldType;
  options?: string[]; // for select
  required?: boolean; // must be filled to save a trade using this strategy
  /**
   * Select options that mean "there is no valid setup" (e.g. "No Clear POI").
   * Picking one warns at entry, and analytics splits valid from invalid setups.
   * Unset: options starting "No clear", "No valid", "No setup", "None" or "Invalid" count.
   */
  invalidOptions?: string[];
}

export interface Strategy {
  id: string;
  name: string;
  description?: string;
  rules: string[];
  checklist: string[];
  tags: string[];
  fields?: CustomFieldDef[]; // strategy-specific structured fields
  createdAt: string;
}

export interface Trade {
  id: string;
  accountId: string;
  type: TradeType;
  pair: string;
  direction: Direction;
  market?: Market; // legacy/optional
  date: string; // ISO datetime — the exact entry timestamp
  entry?: number;
  exit?: number;
  /**
   * Max favourable excursion, in R — how far the trade ran in your favour
   * before it closed. Needed to answer "could I have moved this to breakeven?"
   * Comes free from MT5 sync; entered manually otherwise.
   */
  maxFavorableR?: number;
  /**
   * How far price went after you were out, in R from entry (same scale as
   * maxFavorableR). A 2R TP that price carried to 5R is 5. A stop-out that
   * then reversed to +3R is 3. Answers "is my target too close?" and "was my
   * stop too tight?". Comes from MT5 sync; entered manually otherwise.
   */
  maxAfterExitR?: number;
  stopLoss?: number;
  takeProfit?: number;
  riskPercent?: number;
  riskAmount?: number;
  lotSize?: number;
  rr: number; // realized R multiple (negative for losses)
  /** True when R could not be computed (e.g. synced trade with no stop loss). Excluded from all R-based stats until the user sets rr. */
  rrUnknown?: boolean;
  pnl: number; // currency P&L
  session: Session;
  strategyId?: string;
  grade?: Grade; // setup quality at entry

  // SMC / liquidity taxonomy — legacy optional. New trades store strategy-defined
  // values in `fieldValues`; these remain for backward compatibility and analytics bridging.
  htfBias?: HtfBias;
  entryModel?: EntryModel;
  poiType?: PoiType;
  liquidityTaken?: string;
  exitReason?: ExitReason;
  qualityScore?: number; // 1–5

  /** Values for the selected strategy's custom fields, keyed by field id. */
  fieldValues?: Record<string, string | number | boolean>;

  // post-trade review checklist (followedPlan is the 5th item, kept below)
  followedHtfBias?: boolean;
  waitedForLiquidity?: boolean;
  waitedForConfirmation?: boolean;
  respectedRisk?: boolean;

  checklistDone?: string[]; // strategy checklist items ticked at entry
  followedPlan?: boolean; // did execution match the plan
  tags: string[];
  notes?: string;
  thesis?: string;
  lessons?: string;
  emotionBefore?: Emotion;
  emotionAfter?: Emotion;
  violations: Violation[];
  beforeImageIds: string[];
  afterImageIds: string[];
  /**
   * Groups executions of the SAME idea taken across multiple accounts.
   * Money and drawdown stay per-account (each fill is real), but edge stats
   * (expectancy, win rate, sample size) must count one setup once — otherwise
   * running 3 accounts inflates your sample 3x and overstates confidence.
   */
  setupId?: string;
  /** Position id from an MT5 history report (login-position). Re-imports match on it. */
  externalId?: string;
  /** Where the numbers came from. "mt5-report" rows carry MT5's real P&L, lots and times. */
  source?: "mt5-report";
  /** Close time (ISO, UTC) when known, from an MT5 report. */
  closeDate?: string;
  commission?: number;
  swap?: number;
  /** Imported and not yet looked at: tag the emotion, plan and reason in your review. */
  needsReview?: boolean;
  createdAt: string;
}

export interface MissedTrade {
  id: string;
  accountId?: string;
  pair: string;
  date: string;
  expectedRR: number;
  session: Session;
  reason: string;
  notes?: string;
  tags: string[];
  imageIds: string[];
  createdAt: string;
}

/** A structured end-of-day reflection, keyed to one calendar day. */
export interface DayReview {
  id: string;
  date: string; // YYYY-MM-DD for days; "YYYY-Www" weekly; "YYYY-Mmm" monthly
  scope?: "day" | "week" | "month";
  marketNotes?: string;
  wentWell?: string;
  toImprove?: string;
  focusNext?: string; // focus / goals for the coming week or month
  disciplineRating?: number; // 1–5
  followedPlan?: boolean;
  mood?: Emotion;
  createdAt: string;
  updatedAt: string;
}

/** Everything the app persists, in one snapshot. */
/** Lightweight user profile shown in the sidebar. Avatar is a data URL so it
 *  rides along with the existing snapshot sync — no storage bucket needed. */
export interface Profile {
  displayName?: string;
  avatarDataUrl?: string;
  tagline?: string;
  /** User-defined violation and emotion labels, kept in the profile jsonb. */
  customViolations?: string[];
  customEmotions?: string[];
  customMissedReasons?: string[];
}

export interface Snapshot {
  profile?: Profile;
  accounts: Account[];
  trades: Trade[];
  strategies: Strategy[];
  missed: MissedTrade[];
  reviews: DayReview[];
  customTags: string[];
  customViolations: string[];
  customEmotions: string[];
}

export const EMPTY_SNAPSHOT: Snapshot = {
  profile: {},
  accounts: [],
  trades: [],
  strategies: [],
  missed: [],
  reviews: [],
  customTags: [],
  customViolations: [],
  customEmotions: [],
};

/** Trades whose R multiple is real and should count in R-based statistics. */
export function hasR(t: Pick<Trade, "rrUnknown">): boolean {
  return !t.rrUnknown;
}

export function outcomeOf(t: Pick<Trade, "rr" | "pnl">): Outcome {
  const v = t.pnl !== 0 ? t.pnl : t.rr;
  if (v > 0) return "win";
  if (v < 0) return "loss";
  return "be";
}
