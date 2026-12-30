"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useApp, useIdeaTrades, useDisplayCurrency } from "@/stores/useApp";
import { adherenceDetail, computeStats, dailyPnl, fmtPF, fmtPct, fmtR, fmtMoney, fmtDate, signColor, fmtTradeR, isoWeekKey } from "@/lib/metrics";
import { buildInsights } from "@/lib/insights";
import { computeEdgeScore } from "@/lib/score";
import { Badge, Button, Card, IconChip, PageHeader, SectionTitle, Tabs } from "@/components/ui/primitives";
import { SemiGauge, ShareRing, SplitBar } from "@/components/charts/Gauges";
import { Welcome } from "@/components/ui/Welcome";
import { InsightsPanel } from "@/components/ui/InsightsPanel";
import { EdgeScoreCard } from "@/components/ui/EdgeScoreCard";
import { DailyPnlBars } from "@/components/charts/EquityCurve";
import { ResultCard } from "@/components/charts/ResultCard";
import { Delta, KpiWide } from "@/components/charts/KpiWide";
import { CalendarPanel } from "@/components/calendar/CalendarPanel";
import { DailyLimitCard } from "@/components/dashboard/DailyLimitCard";
import { PlanCard } from "@/components/dashboard/PlanCard";
import { WeeklySplit } from "@/components/dashboard/WeeklySplit";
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

function Period({ label, trades, currency }: { label: string; trades: Trade[]; currency: string }) {
  const s = computeStats(trades);
  return (
    <div className="py-4 first:pt-0 last:pb-0 md:px-6 md:py-0 md:first:pl-0 md:last:pr-0">
      <div className="text-[13px] font-medium text-mute">{label}</div>
      <div className={`mt-1 font-mono text-[20px] font-semibold leading-none tracking-tight ${s.total ? signColor(s.netPnl) : "text-ink"}`}>{fmtMoney(s.netPnl, currency)}</div>
      <div className="mt-1.5 text-[12px] text-mute">
        {s.total ? `${s.total} trade${s.total === 1 ? "" : "s"}, ${fmtPct(s.winRate)} won, ${fmtR(s.netRR)}` : "No trades yet"}
      </div>
    </div>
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
    <div className="flex items-start justify-between gap-3 rounded-[20px] border border-accent/25 bg-accent/5 px-5 py-3.5">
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
    <Card className="p-4">
      <SectionTitle tight>Real vs notional</SectionTitle>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-pos/30 bg-pos/[0.04] px-4 py-2.5">
          <div className="text-[11px] uppercase tracking-wider text-mute">Funded — real money</div>
          <div className={`mt-0.5 font-mono text-xl font-semibold ${signColor(split.funded)}`}>
            {fmtMoney(split.funded, currency)}
          </div>
          <div className="mt-0.5 text-[11px] text-mute">{split.fundedN} trades · converts to payouts</div>
        </div>
        <div className="rounded-xl border border-edge bg-surface/40 px-4 py-2.5">
          <div className="text-[11px] uppercase tracking-wider text-mute">Challenge — notional</div>
          <div className="mt-0.5 font-mono text-xl font-semibold text-sub">{fmtMoney(split.challenge, currency)}</div>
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


function RecentList({ trades, currency, onOpen }: { trades: Trade[]; currency: string; onOpen: (t: Trade) => void }) {
  return (
    <Card className="p-0">
      <div className="flex items-center justify-between px-4 pt-4">
        <SectionTitle tight>Recent trades</SectionTitle>
        <Link href="/journal" className="text-[12px] text-mute hover:text-ink">Journal →</Link>
      </div>
      {trades.length === 0 ? (
        <p className="px-5 pb-6 text-[13px] text-mute">No trades in this range.</p>
      ) : (
        <ul className="px-2 pb-2">
          {trades.map((t) => (
            <li key={t.id}>
              <button onClick={() => onOpen(t)} className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-hover">
                <span className={`chip h-8 w-8 rounded-full ${t.direction === "long" ? "bg-long/15 text-long" : "bg-short/15 text-short"}`} aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={t.direction === "long" ? "M7 17L17 7M9 7h8v8" : "M7 7l10 10M17 9v8H9"} /></svg>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                    {t.pair}
                    {t.needsReview && <Badge tone="warn">Review</Badge>}
                  </div>
                  <div className="text-[12px] text-mute">{t.direction === "long" ? "Long" : "Short"}, {fmtDate(t.date)}</div>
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
    <Card className="p-4">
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
  const planDelta = useMemo(() => {
    const cur = adherenceDetail(trades), was = adherenceDetail(prevTrades);
    if (!cur.judged || !was.judged) return null;
    const diff = Math.round(cur.pct) - Math.round(was.pct);
    return diffDelta(`${diff >= 0 ? "+" : "−"}${Math.abs(diff)} points vs ${win.prevLabel}`, diff);
  }, [trades, prevTrades, win]);
  const daily = useMemo(() => dailyPnl(trades), [trades]);
  const recent = useMemo(() => [...trades].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5), [trades]);
  const insights = useMemo(() => buildInsights(trades, strategies), [trades, strategies]);
  const reviewedToday = reviews.some((r) => r.date === todayKey());
  const hasPrev = win.prevFrom !== null && prevTrades.length > 0;
  const lead = hasPrev ? pctDelta(stats.netPnl, prev.netPnl, win.prevLabel) : null;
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
      <Welcome name={name} onSample={loadSample} />
    );
  }

  return (
    <div className="space-y-3.5">
      <PageHeader
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        description={`${win.label}, ${stats.total} trade${stats.total === 1 ? "" : "s"}`}
        actions={
          <>
            <Tabs tabs={[...RANGES]} active={range} onChange={(t) => setRange(t as Range)} />
            <Link href="/accounts"><Button variant="ghost">Import</Button></Link>
            <Button variant="pop" onClick={() => setLogOpen(true)}>New trade</Button>
          </>
        }
      />

      {pendingReview > 0 && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-[20px] border border-warn/30 bg-warn/5 px-5 py-3.5 sm:flex-row sm:items-center">
          <div>
            <div className="text-[13px] font-medium text-ink">{pendingReview} imported trade{pendingReview === 1 ? "" : "s"} need your review</div>
            <p className="text-[12px] text-mute">Add the emotion, whether you followed your plan, and why you took it. That is where the improving happens.</p>
          </div>
          <Link href="/journal?review=1"><Button size="sm">Review now</Button></Link>
        </div>
      )}
      <WeeklyFocusBanner />
      {!reviewedToday && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-[18px] border border-edge bg-card px-4 py-2.5 sm:flex-row sm:items-center">
          <IconChip d="M12 20h9 M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" tone="info" />
          <div className="flex-1">
            <div className="text-[13px] font-semibold text-ink">You haven&apos;t reviewed today</div>
            <p className="text-[12px] text-mute">Two minutes of reflection at the close does more for your edge than another chart.</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setReviewOpen(true)}>Write today&apos;s review</Button>
        </div>
      )}

      {/* Headline numbers */}
      <div className="grid gap-3.5 xl:grid-cols-12">
        <div className="grid xl:col-span-5">
          <ResultCard label={`Net result, ${win.label.toLowerCase()}`} trades={trades} currency={currency} delta={lead && <Delta delta={lead} />} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-3.5 xl:col-span-7">
          <KpiWide label="Trade win rate" icon="M12 22a10 10 0 100-20 10 10 0 000 20z M12 16a4 4 0 100-8 4 4 0 000 8z" tone="pos" value={fmtPct(stats.winRate)} delta={hasPrev ? diffDelta(`${stats.winRate - prev.winRate >= 0 ? "+" : "−"}${Math.abs(stats.winRate - prev.winRate).toFixed(1)} pp`, stats.winRate - prev.winRate) : null} hint={hasPrev ? undefined : `${stats.wins} won, ${stats.losses} lost`} visual={<SemiGauge won={stats.wins} even={stats.breakevens} lost={stats.losses} label={`${stats.wins} wins, ${stats.breakevens} breakeven, ${stats.losses} losses`} />} />
          <KpiWide label="Profit factor" icon="M4 20V10 M10 20V4 M16 20v-7 M22 20H2" tone="lime" value={fmtPF(stats.profitFactor)} delta={hasPrev && Number.isFinite(stats.profitFactor) && Number.isFinite(prev.profitFactor) ? diffDelta(`${stats.profitFactor - prev.profitFactor >= 0 ? "+" : "−"}${Math.abs(stats.profitFactor - prev.profitFactor).toFixed(2)}`, stats.profitFactor - prev.profitFactor) : null} hint={hasPrev ? undefined : "won for every 1 lost"} visual={<ShareRing good={grossWin} bad={grossLoss} label={`Gross profit ${fmtMoney(grossWin, currency)}, gross loss ${fmtMoney(grossLoss, currency)}`} />} />
          <KpiWide label="Day win rate" icon="M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4" tone="info" value={daily.length ? fmtPct(dayWinRate) : "—"} hint={`${daily.length} trading day${daily.length === 1 ? "" : "s"}`} visual={<SemiGauge won={dayWon} even={dayEven} lost={dayLost} label={`${dayWon} winning days, ${dayEven} flat, ${dayLost} losing`} />} />
          <KpiWide label="Average win to loss" icon="M12 3v18 M5 7h14 M5 7l-3 7a3.2 3.2 0 006 0z M19 7l-3 7a3.2 3.2 0 006 0z" tone="warn" value={wlRatio ? wlRatio.toFixed(2) : "—"} hint={`${fmtMoney(avgWinAmt, currency)} / ${fmtMoney(avgLossAmt, currency)}`} below={<SplitBar win={avgWinAmt} loss={avgLossAmt} />} />
        </div>
      </div>

      {/* Before the next trade: what today can still cost, and how well the plan is being kept */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <DailyLimitCard />
        <PlanCard trades={trades} delta={planDelta && <Delta delta={planDelta} />} />
      </div>

      <CalendarPanel />

      {/* Weekly won and lost, and the net of each day */}
      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
        <Card className="p-4">
          <SectionTitle tight action={<Tabs tabs={["P&L", "R"]} active={chartMode} onChange={(t) => setChartMode(t as "P&L" | "R")} />}>Won and lost each week</SectionTitle>
          <WeeklySplit trades={trades} mode={chartMode} currency={currency} height={244} />
        </Card>
        <Card className="p-4">
          <SectionTitle tight>Result by day</SectionTitle>
          <DailyPnlBars days={daily} currency={currency} height={244} />
        </Card>
      </div>

      {/* What your data says, and how consistent you are */}
      <div className="grid gap-3.5 lg:grid-cols-3">
        <div className="lg:col-span-2"><InsightsPanel insights={insights} /></div>
        <EdgeScoreCard score={edgeScore} />
      </div>

      <Card className="p-4">
        <div className="grid divide-y divide-edge md:grid-cols-3 md:divide-x md:divide-y-0">
          <Period label="Today" trades={todayTrades} currency={currency} />
          <Period label="This week" trades={weekTrades} currency={currency} />
          <Period label="This month" trades={monthTrades} currency={currency} />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <RecentList trades={recent} currency={currency} onOpen={setSelected} />
        <TopPlaybook trades={trades} currency={currency} />
      </div>

      <CapitalSplit currency={currency} />

      <TradeModal open={logOpen} onClose={() => setLogOpen(false)} />
      {selected && <TradeDetail trade={selected} onClose={() => setSelected(null)} />}
      {reviewOpen && <DayReviewModal date={todayKey()} onClose={() => setReviewOpen(false)} />}
    </div>
  );
}
