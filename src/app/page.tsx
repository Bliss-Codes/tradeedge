"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useApp, useIdeaTrades, useDisplayCurrency } from "@/stores/useApp";
import { computeStats, equityCurve, dailyPnl, statsByGroup, fmtPF, fmtPct, fmtR, fmtMoney, fmtDate, signColor, fmtTradeR, isoWeekKey, adherenceDetail, type Stats } from "@/lib/metrics";
import { buildInsights } from "@/lib/insights";
import { computeEdgeScore } from "@/lib/score";
import { Badge, Button, Card, EmptyState, OutcomePill, PageHeader, SectionTitle, Tabs } from "@/components/ui/primitives";
import { SemiGauge, ShareRing, SplitBar, EdgeRadar } from "@/components/charts/Gauges";
import { InsightsPanel } from "@/components/ui/InsightsPanel";
import { EdgeScoreCard } from "@/components/ui/EdgeScoreCard";
import { EquityCurve, DailyPnlBars } from "@/components/charts/EquityCurve";
import { CalendarPanel } from "@/components/calendar/CalendarPanel";
import { YearHeatmap } from "@/components/charts/YearHeatmap";
import { TradeModal } from "@/components/trades/TradeModal";
import { TradeDetail } from "@/components/trades/TradeDetail";
import { DayReviewModal } from "@/components/trades/DayReviewModal";
import { Trade, outcomeOf } from "@/lib/types";
import { stageOf } from "@/stores/useApp";

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function startOfWeek(d: Date) {
  const x = startOfDay(d);
  const day = (x.getDay() + 6) % 7; // Monday start
  x.setDate(x.getDate() - day);
  return x;
}
function startOfMonth(d: Date) {
  const x = startOfDay(d);
  x.setDate(1);
  return x;
}

function PeriodCard({ label, trades, currency }: { label: string; trades: Trade[]; currency: string }) {
  const s = computeStats(trades);
  return (
    <Card>
      <div className="text-xs font-medium uppercase tracking-wider text-mute">{label}</div>
      <div className={`mt-2 font-mono text-xl font-semibold ${signColor(s.netPnl)}`}>{fmtMoney(s.netPnl, currency)}</div>
      <div className="mt-1 text-xs text-mute">
        {s.total ? `${s.total} trade${s.total === 1 ? "" : "s"} · ${fmtPct(s.winRate)} win · ${fmtR(s.netRR)}` : "no trades yet"}
      </div>
    </Card>
  );
}


/** Surfaces last week's "focus for next week" all through the current week. */
function WeeklyFocusBanner() {
  const reviews = useApp((s) => s.reviews);
  const focus = useMemo(() => {
    const lastWeek = new Date();
    lastWeek.setDate(lastWeek.getDate() - 7);
    const key = isoWeekKey(lastWeek);
    return reviews.find((r) => r.date === key && r.scope === "week")?.focusNext;
  }, [reviews]);
  if (!focus) return null;
  return (
    <div className="flex items-start justify-between gap-3 rounded-[14px] border border-accent/25 bg-accent/5 px-5 py-3.5">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-accent">This week&apos;s focus</div>
        <div className="mt-1 whitespace-pre-line text-sm leading-relaxed text-sub">{focus}</div>
      </div>
      <Link href="/reviews" className="shrink-0 text-xs text-mute hover:text-sub">from last week&apos;s reflection →</Link>
    </div>
  );
}


/** Splits notional challenge P&L from real funded earnings. Blending them is
 *  what makes a journal look flat while the funded account is actually paying. */
function CapitalSplit({ currency }: { currency: string }) {
  const trades = useApp((s) => s.trades);
  const accounts = useApp((s) => s.accounts);
  const selectedScope = useApp((s) => s.selectedAccountId);

  const split = useMemo(() => {
    let funded = 0, challenge = 0, fundedN = 0, challengeN = 0;
    for (const t of trades) {
      if (t.type !== "live") continue;
      const acct = accounts.find((a) => a.id === t.accountId && (selectedScope !== "all" || !a.archived));
      if (!acct) continue;
      const st = stageOf(acct.type);
      if (st === "funded") { funded += t.pnl; fundedN++; }
      else if (st === "challenge") { challenge += t.pnl; challengeN++; }
    }
    return { funded, challenge, fundedN, challengeN };
  }, [trades, accounts, selectedScope]);

  if (split.fundedN === 0 && split.challengeN === 0) return null;

  return (
    <Card>
      <SectionTitle>Real vs notional</SectionTitle>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-pos/30 bg-pos/[0.04] px-4 py-3">
          <div className="text-[11px] uppercase tracking-wider text-mute">Funded — real money</div>
          <div className={`mt-1 font-mono text-2xl font-semibold ${signColor(split.funded)}`}>
            {fmtMoney(split.funded, currency)}
          </div>
          <div className="mt-0.5 text-[11px] text-mute">{split.fundedN} trades · converts to payouts</div>
        </div>
        <div className="rounded-xl border border-edge bg-surface/40 px-4 py-3">
          <div className="text-[11px] uppercase tracking-wider text-mute">Challenge — notional</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-sub">{fmtMoney(split.challenge, currency)}</div>
          <div className="mt-0.5 text-[11px] text-mute">{split.challengeN} trades · pass progress, not income</div>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-mute">
        Challenge profit is never paid out and is usually traded at a higher risk %. Keeping it separate is why your
        funded curve looks like progress instead of noise.
      </p>
    </Card>
  );
}



const RANGES = ["7D", "30D", "90D", "YTD", "All"] as const;
type Range = (typeof RANGES)[number];

/** [from, to) windows for the selected range and the equally long period before it. */
function rangeWindows(range: Range, now: Date) {
  const day = 86400000;
  if (range === "All") return { from: -Infinity, prevFrom: null as number | null, prevTo: null as number | null, label: "All time", prevLabel: "" };
  const to = now.getTime() + day;
  const from = range === "YTD" ? new Date(now.getFullYear(), 0, 1).getTime() : to - parseInt(range, 10) * day;
  const span = to - from;
  return { from, prevFrom: from - span, prevTo: from, label: range === "YTD" ? "Year to date" : `Last ${parseInt(range, 10)} days`, prevLabel: range === "YTD" ? "last year" : `prev ${parseInt(range, 10)}d` };
}

const inWindow = (t: Trade, from: number, to = Infinity) => {
  const ms = new Date(t.date).getTime();
  return ms >= from && ms < to;
};

function pctDelta(cur: number, prev: number, label: string) {
  if (!Number.isFinite(cur) || !Number.isFinite(prev) || prev === 0) return null;
  const p = ((cur - prev) / Math.abs(prev)) * 100;
  return { text: `${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(1)}% vs ${label}`, good: p >= 0 };
}
function diffDelta(text: string, diff: number, good = diff >= 0) {
  return { text, good };
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** Win/loss distribution as one segmented bar plus the numbers that matter. */
function Distribution({ stats, trades }: { stats: Stats; trades: Trade[] }) {
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const avgWin = avg(trades.filter((t) => outcomeOf(t) === "win").map((t) => t.pnl));
  const avgLoss = avg(trades.filter((t) => outcomeOf(t) === "loss").map((t) => t.pnl));
  const total = Math.max(1, stats.wins + stats.losses + stats.breakevens);
  const seg = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="mt-4 border-t border-edge pt-4">
      <div className="mb-2 flex items-center justify-between text-[12px] text-mute">
        <span>Win / loss distribution</span>
        <span className="font-mono text-ink">{stats.wins}W · {stats.losses}L{stats.breakevens ? ` · ${stats.breakevens}BE` : ""}</span>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-surface" role="img" aria-label={`${stats.wins} wins, ${stats.losses} losses, ${stats.breakevens} breakeven`}>
        <div className="bg-pos" style={{ width: seg(stats.wins) }} />
        <div className="bg-faint" style={{ width: seg(stats.breakevens) }} />
        <div className="bg-neg" style={{ width: seg(stats.losses) }} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-[12px]">
        <div><div className="text-mute">Avg win</div><div className="font-mono text-[14px] font-medium text-pos">{fmtMoney(avgWin)}</div></div>
        <div><div className="text-mute">Avg loss</div><div className="font-mono text-[14px] font-medium text-neg">{fmtMoney(avgLoss)}</div></div>
      </div>
    </div>
  );
}

/** KPI card with an optional visual on the right (gauge, ring, split bar). */
function KpiWide({ label, value, tone, chip, hint, delta, visual, below }: { label: string; value: string; tone?: number; chip?: string; hint?: string; delta?: { text: string; good: boolean } | null; visual?: React.ReactNode; below?: React.ReactNode }) {
  return (
    <div className="premium-card flex min-w-0 items-center justify-between gap-3 rounded-[14px] border border-edge bg-card p-4">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-mute">
          {label}
          {chip && <span className="rounded-md bg-info/12 px-1.5 py-px text-[10px] font-medium text-info">{chip}</span>}
        </div>
        <div className={`mt-1.5 truncate font-mono text-[26px] font-semibold leading-none tracking-tight ${tone !== undefined ? signColor(tone) : "text-ink"}`}>{value}</div>
        <div className="mt-2 flex min-h-[18px] flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-mute">
          {delta && <span className={`rounded-md px-1.5 py-0.5 font-medium ${delta.good ? "bg-pos/10 text-pos" : "bg-neg/10 text-neg"}`}>{delta.text}</span>}
          {hint && <span className="truncate">{hint}</span>}
        </div>
        {below && <div className="mt-2">{below}</div>}
      </div>
      {visual && <div className="hidden shrink-0 sm:block">{visual}</div>}
    </div>
  );
}

function RecentList({ trades, currency, onOpen }: { trades: Trade[]; currency: string; onOpen: (t: Trade) => void }) {
  return (
    <Card className="p-0">
      <div className="flex items-center justify-between px-5 pt-5">
        <SectionTitle>Recent trades</SectionTitle>
        <Link href="/journal" className="text-[12px] text-mute hover:text-ink">Journal →</Link>
      </div>
      {trades.length === 0 ? (
        <p className="px-5 pb-6 text-[13px] text-mute">No trades in this range.</p>
      ) : (
        <ul className="px-2 pb-2">
          {trades.map((t) => (
            <li key={t.id}>
              <button onClick={() => onOpen(t)} className="flex w-full items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-left transition-colors hover:bg-hover">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
                    {t.pair}
                    <span className={`text-[10px] font-semibold uppercase ${t.direction === "long" ? "text-pos" : "text-neg"}`}>{t.direction === "long" ? "Long" : "Short"}</span>
                    {t.needsReview && <Badge tone="warn">Review</Badge>}
                  </div>
                  <div className="text-[11px] text-mute">{fmtDate(t.date)}</div>
                </div>
                <div className="text-right">
                  <div className={`font-mono text-[13px] font-medium ${signColor(t.pnl)}`}>{fmtMoney(t.pnl, currency)}</div>
                  <div className={`font-mono text-[11px] ${t.rrUnknown ? "text-mute" : signColor(t.rr)}`}>{fmtTradeR(t)}</div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The playbook earning you the most in the selected range, with the numbers that matter. */
function TopPlaybook({ trades, currency }: { trades: Trade[]; currency: string }) {
  const strategies = useApp((s) => s.strategies);
  const best = useMemo(() => {
    const groups = new Map<string, Trade[]>();
    for (const t of trades) if (t.strategyId) groups.set(t.strategyId, [...(groups.get(t.strategyId) ?? []), t]);
    const rows = [...groups.entries()].map(([id, ts]) => ({ id, ts, st: computeStats(ts) })).filter((r) => r.ts.length >= 3);
    rows.sort((a, b) => b.st.netPnl - a.st.netPnl);
    const top = rows[0];
    if (!top) return null;
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    return {
      name: strategies.find((s) => s.id === top.id)?.name ?? "Playbook",
      st: top.st,
      n: top.ts.length,
      expectancy: top.st.netPnl / top.ts.length,
      avgWin: avg(top.ts.filter((t) => outcomeOf(t) === "win").map((t) => t.pnl)),
      avgLoss: avg(top.ts.filter((t) => outcomeOf(t) === "loss").map((t) => t.pnl)),
    };
  }, [trades, strategies]);
  if (!best) return null;
  const cell = (label: string, value: string, tone?: number) => (
    <div><div className="text-[11px] text-mute">{label}</div><div className={`font-mono text-[15px] font-semibold ${tone !== undefined ? signColor(tone) : "text-ink"}`}>{value}</div></div>
  );
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-mute">Top playbook</div>
          <div className="mt-0.5 truncate text-[15px] font-semibold text-ink">{best.name}</div>
          <Link href="/strategies" className="text-[12px] text-info hover:underline">{best.n} trades</Link>
        </div>
        <div className="relative">
          <ShareRing good={best.st.wins} bad={best.st.losses} label={`Win rate ${best.st.winRate.toFixed(0)}%`} />
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
        {cell("Win rate", fmtPct(best.st.winRate))}
        {cell("Net P&L", fmtMoney(best.st.netPnl, currency), best.st.netPnl)}
        {cell("Profit factor", fmtPF(best.st.profitFactor))}
        {cell("Expectancy", fmtMoney(best.expectancy, currency), best.expectancy)}
        {cell("Average winner", fmtMoney(best.avgWin, currency), 1)}
        {cell("Average loser", fmtMoney(best.avgLoss, currency), -1)}
      </div>
    </Card>
  );
}

type Dim = "Instrument" | "Direction" | "Session" | "Setup";

function BreakdownCard({ trades, currency }: { trades: Trade[]; currency: string }) {
  const strategies = useApp((s) => s.strategies);
  const [dim, setDim] = useState<Dim>("Instrument");
  const rows = useMemo(() => {
    const key = (t: Trade) =>
      dim === "Instrument" ? t.pair : dim === "Direction" ? (t.direction === "long" ? "Long" : "Short") : dim === "Session" ? t.session : strategies.find((s) => s.id === t.strategyId)?.name ?? "No setup";
    return statsByGroup(trades, key).sort((a, b) => b.stats.netPnl - a.stats.netPnl).slice(0, 8);
  }, [trades, dim, strategies]);
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.stats.netPnl)));
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <SectionTitle>Performance breakdown</SectionTitle>
        <Tabs tabs={["Instrument", "Direction", "Session", "Setup"]} active={dim} onChange={(t) => setDim(t as Dim)} />
      </div>
      {rows.length === 0 ? (
        <p className="px-5 pb-6 text-[13px] text-mute">No trades in this range.</p>
      ) : (
        <div className="overflow-x-auto px-2 pb-2">
          <table className="te-table min-w-[560px]">
            <thead><tr><th>{dim}</th><th className="num-col">Trades</th><th className="num-col">Win rate</th><th className="num-col">Net R</th><th className="num-col">Net P&amp;L</th><th className="w-[22%]"><span className="sr-only">Share</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="font-medium text-ink">{r.key}</td>
                  <td className="num-col text-sub">{r.stats.total}</td>
                  <td className="num-col text-sub">{fmtPct(r.stats.winRate)}</td>
                  <td className={`num-col font-mono ${signColor(r.stats.netRR)}`}>{fmtR(r.stats.netRR)}</td>
                  <td className={`num-col font-mono ${signColor(r.stats.netPnl)}`}>{fmtMoney(r.stats.netPnl, currency)}</td>
                  <td>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface">
                      <div className={`h-full ${r.stats.netPnl >= 0 ? "bg-pos/70" : "bg-neg/70"}`} style={{ width: `${(Math.abs(r.stats.netPnl) / maxAbs) * 100}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function statusBadge(t: Trade) {
  if (t.needsReview) return <Badge tone="warn">Needs review</Badge>;
  if (t.followedPlan === false || (t.violations?.length ?? 0) > 0) return <Badge tone="neg">Rule break</Badge>;
  if (t.followedPlan === true) return <Badge tone="pos">On plan</Badge>;
  return <Badge>Logged</Badge>;
}

export default function DashboardPage() {
  const allIdeas = useIdeaTrades();
  const pendingReview = useApp((s) => s.trades.filter((t) => t.needsReview && t.type === "live").length);
  const currency = useDisplayCurrency();
  const hasAnyData = useApp((s) => s.trades.length > 0 || s.accounts.length > 0);
  const loadSample = useApp((s) => s.loadSampleData);
  const strategies = useApp((s) => s.strategies);
  const reviews = useApp((s) => s.reviews);
  const profile = useApp((s) => s.profile);
  const [logOpen, setLogOpen] = useState(false);
  const [selected, setSelected] = useState<Trade | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [range, setRange] = useState<Range>("All");
  const [chartMode, setChartMode] = useState<"P&L" | "R">("P&L");

  const now = useMemo(() => new Date(), []);
  const win = useMemo(() => rangeWindows(range, now), [range, now]);
  const trades = useMemo(() => allIdeas.filter((t) => inWindow(t, win.from)), [allIdeas, win]);
  const prevTrades = useMemo(() => (win.prevFrom === null ? [] : allIdeas.filter((t) => inWindow(t, win.prevFrom as number, win.prevTo as number))), [allIdeas, win]);

  const stats = useMemo(() => computeStats(trades), [trades]);
  const prev = useMemo(() => computeStats(prevTrades), [prevTrades]);
  const edgeScore = useMemo(() => computeEdgeScore(trades), [trades]);
  const adh = useMemo(() => adherenceDetail(trades), [trades]);
  const curve = useMemo(() => equityCurve(trades, chartMode === "P&L" ? "pnl" : "rr"), [trades, chartMode]);
  const daily = useMemo(() => dailyPnl(trades), [trades]);
  const recent = useMemo(() => [...trades].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7), [trades]);
  const insights = useMemo(() => buildInsights(trades, strategies), [trades, strategies]);
  const reviewedToday = reviews.some((r) => r.date === todayKey());
  const expectancy = trades.length ? stats.netPnl / trades.length : 0;
  const prevExpectancy = prevTrades.length ? prev.netPnl / prevTrades.length : 0;
  const hasPrev = win.prevFrom !== null && prevTrades.length > 0;
  const name = profile?.displayName?.trim();

  const dayWon = daily.filter((d) => d.pnl > 0).length;
  const dayLost = daily.filter((d) => d.pnl < 0).length;
  const dayEven = daily.length - dayWon - dayLost;
  const dayWinRate = daily.length ? (dayWon / daily.length) * 100 : 0;
  const grossWin = trades.reduce((a, t) => a + (t.pnl > 0 ? t.pnl : 0), 0);
  const grossLoss = trades.reduce((a, t) => a + (t.pnl < 0 ? -t.pnl : 0), 0);
  const avgWinAmt = stats.wins ? grossWin / stats.wins : 0;
  const avgLossAmt = stats.losses ? -grossLoss / stats.losses : 0;
  const wlRatio = avgLossAmt !== 0 ? avgWinAmt / Math.abs(avgLossAmt) : 0;

  const todayTrades = allIdeas.filter((t) => new Date(t.date) >= startOfDay(now));
  const weekTrades = allIdeas.filter((t) => new Date(t.date) >= startOfWeek(now));
  const monthTrades = allIdeas.filter((t) => new Date(t.date) >= startOfMonth(now));

  if (!hasAnyData) {
    return (
      <EmptyState
        title="Welcome to TradeEdge"
        body="Your journal is empty. Import your MT5 history or log your first trade, or load sample data to explore the workstation."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link href="/accounts"><Button>Import MT5 history</Button></Link>
            <Button variant="ghost" onClick={loadSample}>Load sample data</Button>
          </div>
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        description={`${greeting()}${name ? `, ${name}` : ""} · ${win.label} · ${stats.total} trade${stats.total === 1 ? "" : "s"}`}
        actions={
          <>
            <Tabs tabs={[...RANGES]} active={range} onChange={(t) => setRange(t as Range)} />
            <Link href="/accounts"><Button variant="ghost">Import</Button></Link>
            <Button onClick={() => setLogOpen(true)}>New trade</Button>
          </>
        }
      />

      {pendingReview > 0 && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-[14px] border border-warn/30 bg-warn/5 px-5 py-3.5 sm:flex-row sm:items-center">
          <div>
            <div className="text-[13px] font-medium text-ink">{pendingReview} imported trade{pendingReview === 1 ? "" : "s"} need your review</div>
            <p className="text-[12px] text-mute">Add the emotion, whether you followed your plan, and why you took it. That is where the improving happens.</p>
          </div>
          <Link href="/journal?review=1"><Button size="sm">Review now</Button></Link>
        </div>
      )}
      <WeeklyFocusBanner />

      {/* Row 2: primary metrics */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1">
        <KpiWide label="Net P&L" chip={String(stats.total)} value={fmtMoney(stats.netPnl, currency)} tone={stats.netPnl} delta={hasPrev ? pctDelta(stats.netPnl, prev.netPnl, win.prevLabel) : null} hint={`${fmtMoney(expectancy, currency)} per trade · ${fmtR(stats.netRR)}`} />
        <KpiWide label="Trade win %" value={fmtPct(stats.winRate)} delta={hasPrev ? diffDelta(`${stats.winRate - prev.winRate >= 0 ? "+" : "−"}${Math.abs(stats.winRate - prev.winRate).toFixed(1)} pp`, stats.winRate - prev.winRate) : null} hint={hasPrev ? undefined : `${stats.wins}W · ${stats.breakevens}BE · ${stats.losses}L`} visual={<SemiGauge won={stats.wins} even={stats.breakevens} lost={stats.losses} label={`${stats.wins} wins, ${stats.breakevens} breakeven, ${stats.losses} losses`} />} />
        <KpiWide label="Profit factor" value={fmtPF(stats.profitFactor)} delta={hasPrev && Number.isFinite(stats.profitFactor) && Number.isFinite(prev.profitFactor) ? diffDelta(`${stats.profitFactor - prev.profitFactor >= 0 ? "+" : "−"}${Math.abs(stats.profitFactor - prev.profitFactor).toFixed(2)}`, stats.profitFactor - prev.profitFactor) : null} hint={hasPrev ? undefined : "gross win ÷ gross loss"} visual={<ShareRing good={grossWin} bad={grossLoss} label={`Gross profit ${fmtMoney(grossWin, currency)}, gross loss ${fmtMoney(grossLoss, currency)}`} />} />
        <KpiWide label="Day win %" value={daily.length ? fmtPct(dayWinRate) : "—"} hint={`${daily.length} trading day${daily.length === 1 ? "" : "s"}`} visual={<SemiGauge won={dayWon} even={dayEven} lost={dayLost} label={`${dayWon} winning days, ${dayEven} flat, ${dayLost} losing`} />} />
        <KpiWide label="Avg win / loss" value={wlRatio ? wlRatio.toFixed(2) : "—"} hint={`${fmtMoney(avgWinAmt, currency)} / ${fmtMoney(avgLossAmt, currency)}`} below={<SplitBar win={avgWinAmt} loss={avgLossAmt} />} />
      </div>

      {/* Row 3: score radar, cumulative P&L, net daily P&L */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)]">
        <Card>
          <SectionTitle>Edge score</SectionTitle>
          {edgeScore ? <EdgeRadar score={edgeScore} /> : <p className="py-16 text-center text-[13px] text-mute">Log 10+ trades to get your Edge score.</p>}
        </Card>
        <Card>
          <SectionTitle action={<Tabs tabs={["P&L", "R"]} active={chartMode} onChange={(t) => setChartMode(t as "P&L" | "R")} />}>{chartMode === "P&L" ? "Daily net cumulative P&L" : "Cumulative R"}</SectionTitle>
          {curve.length === 0 ? (
            <div className="flex h-[260px] items-center justify-center text-[13px] text-mute">No trades in this range.</div>
          ) : (
            <EquityCurve points={curve} height={260} mode={chartMode === "P&L" ? "money" : "R"} currency={currency} />
          )}
        </Card>
        <Card>
          <SectionTitle>Net daily P&amp;L</SectionTitle>
          <DailyPnlBars days={daily} currency={currency} height={260} />
        </Card>
      </div>

      {/* Row 4: recent trades + top playbook beside the P&L calendar */}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4">
          <RecentList trades={recent} currency={currency} onOpen={setSelected} />
          <TopPlaybook trades={trades} currency={currency} />
        </div>
        <div className="min-w-0 xl:col-span-2"><CalendarPanel /></div>
      </div>

      {/* Row 4: breakdown */}
      <BreakdownCard trades={trades} currency={currency} />

      {/* Row 5: behavioural insights */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2"><InsightsPanel insights={insights} /></div>
        <EdgeScoreCard score={edgeScore} />
      </div>
      {!reviewedToday && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-[14px] border border-edge bg-card px-5 py-3.5 sm:flex-row sm:items-center">
          <div>
            <div className="text-[13px] font-medium text-ink">You haven&apos;t reviewed today</div>
            <p className="text-[12px] text-mute">Two minutes of reflection at the close does more for your edge than another chart.</p>
          </div>
          <Button size="sm" onClick={() => setReviewOpen(true)}>Write today&apos;s review</Button>
        </div>
      )}

      {/* Calendar, rhythm and period summaries */}
      <Card>
        <SectionTitle>Trading rhythm</SectionTitle>
        <YearHeatmap trades={allIdeas} currency={currency} />
      </Card>
      <CapitalSplit currency={currency} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <PeriodCard label="Today" trades={todayTrades} currency={currency} />
        <PeriodCard label="This week" trades={weekTrades} currency={currency} />
        <PeriodCard label="This month" trades={monthTrades} currency={currency} />
      </div>

      <TradeModal open={logOpen} onClose={() => setLogOpen(false)} />
      {selected && <TradeDetail trade={selected} onClose={() => setSelected(null)} />}
      {reviewOpen && <DayReviewModal date={todayKey()} onClose={() => setReviewOpen(false)} />}
    </div>
  );
}
