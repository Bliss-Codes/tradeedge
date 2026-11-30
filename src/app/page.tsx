"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useApp, useIdeaTrades, useDisplayCurrency } from "@/stores/useApp";
import { computeStats, equityCurve, dailyPnl, statsByGroup, fmtPF, fmtPct, fmtR, fmtMoney, fmtDate, signColor, fmtTradeR, isoWeekKey, adherenceDetail, type Stats } from "@/lib/metrics";
import { buildInsights } from "@/lib/insights";
import { computeEdgeScore } from "@/lib/score";
import { Badge, Button, Card, EmptyState, Kpi, OutcomePill, PageHeader, SectionTitle, Tabs } from "@/components/ui/primitives";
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
  const recent = useMemo(() => [...trades].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8), [trades]);
  const insights = useMemo(() => buildInsights(trades, strategies), [trades, strategies]);
  const reviewedToday = reviews.some((r) => r.date === todayKey());
  const expectancy = trades.length ? stats.netPnl / trades.length : 0;
  const prevExpectancy = prevTrades.length ? prev.netPnl / prevTrades.length : 0;
  const hasPrev = win.prevFrom !== null && prevTrades.length > 0;
  const name = profile?.displayName?.trim();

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
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <Kpi label="Net P&L" value={fmtMoney(stats.netPnl, currency)} tone={stats.netPnl} delta={hasPrev ? pctDelta(stats.netPnl, prev.netPnl, win.prevLabel) : null} hint={hasPrev ? undefined : fmtR(stats.netRR)} />
        <Kpi label="Win rate" value={fmtPct(stats.winRate)} delta={hasPrev ? diffDelta(`${stats.winRate - prev.winRate >= 0 ? "+" : "−"}${Math.abs(stats.winRate - prev.winRate).toFixed(1)} pp`, stats.winRate - prev.winRate) : null} hint={`${stats.wins}W · ${stats.losses}L${stats.breakevens ? ` · ${stats.breakevens}BE` : ""}`} />
        <Kpi label="Profit factor" value={fmtPF(stats.profitFactor)} delta={hasPrev && Number.isFinite(stats.profitFactor) && Number.isFinite(prev.profitFactor) ? diffDelta(`${stats.profitFactor - prev.profitFactor >= 0 ? "+" : "−"}${Math.abs(stats.profitFactor - prev.profitFactor).toFixed(2)}`, stats.profitFactor - prev.profitFactor) : null} hint="gross win ÷ gross loss" />
        <Kpi label="Expectancy" value={fmtMoney(expectancy, currency)} tone={expectancy} delta={hasPrev ? diffDelta(`${expectancy - prevExpectancy >= 0 ? "+" : "−"}${fmtMoney(Math.abs(expectancy - prevExpectancy), currency)}`, expectancy - prevExpectancy) : null} hint={`${fmtR(stats.avgRR)} per trade`} />
        <Kpi label="Total trades" value={String(stats.total)} hint={hasPrev ? `${prev.total} in ${win.prevLabel}` : `Max drawdown ${stats.maxDrawdownR.toFixed(1)}R`} />
      </div>

      {/* Row 3: main chart + supporting panel */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <SectionTitle action={<Tabs tabs={["P&L", "R"]} active={chartMode} onChange={(t) => setChartMode(t as "P&L" | "R")} />}>{chartMode === "P&L" ? "Cumulative P&L" : "Cumulative R"}</SectionTitle>
          {curve.length === 0 ? (
            <div className="flex h-[300px] items-center justify-center text-[13px] text-mute">No trades in this range.</div>
          ) : (
            <EquityCurve points={curve} height={300} mode={chartMode === "P&L" ? "money" : "R"} currency={currency} />
          )}
        </Card>
        <Card>
          <SectionTitle>Daily performance</SectionTitle>
          <DailyPnlBars days={daily} currency={currency} height={230} />
          <Distribution stats={stats} trades={trades} />
        </Card>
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

      {/* Row 6: recent trades */}
      <Card className="p-0">
        <div className="flex items-center justify-between px-5 pt-5">
          <SectionTitle>Recent trades</SectionTitle>
          <Link href="/journal" className="text-[12px] text-mute hover:text-ink">View journal →</Link>
        </div>
        {recent.length === 0 ? (
          <p className="px-5 pb-6 text-[13px] text-mute">No trades in this range.</p>
        ) : (
          <div className="overflow-x-auto px-2 pb-2">
            <table className="te-table min-w-[820px]">
              <thead><tr><th>Instrument</th><th>Direction</th><th>Entry time</th><th>Setup</th><th>Result</th><th className="num-col">P&amp;L</th><th className="num-col">R</th><th>Status</th></tr></thead>
              <tbody>
                {recent.map((t) => (
                  <tr key={t.id} onClick={() => setSelected(t)} className="cursor-pointer">
                    <td className="font-medium text-ink">{t.pair}</td>
                    <td className={t.direction === "long" ? "text-pos" : "text-neg"}>{t.direction === "long" ? "Long" : "Short"}</td>
                    <td className="text-sub">{fmtDate(t.date)}{t.date.length > 10 ? ` ${new Date(t.date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}</td>
                    <td className="max-w-[180px] truncate text-sub">{strategies.find((s) => s.id === t.strategyId)?.name ?? "—"}</td>
                    <td><OutcomePill rr={t.rr} pnl={t.pnl} /></td>
                    <td className={`num-col font-mono ${signColor(t.pnl)}`}>{fmtMoney(t.pnl, currency)}</td>
                    <td className={`num-col font-mono ${t.rrUnknown ? "text-mute" : signColor(t.rr)}`}>{fmtTradeR(t)}</td>
                    <td>{statusBadge(t)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Calendar, rhythm and period summaries */}
      <div className="max-w-full overflow-x-auto"><CalendarPanel /></div>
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
