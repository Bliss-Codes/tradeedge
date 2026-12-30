"use client";

import { KpiWide } from "@/components/charts/KpiWide";
import { ShareRing, SemiGauge } from "@/components/charts/Gauges";
import { ResultCard } from "@/components/charts/ResultCard";
import { computeStats, dailyPnl, fmtMoney, fmtPF, fmtPct } from "@/lib/metrics";
import type { Trade } from "@/lib/types";

/** Example results: [day in June, profit or loss]. $100 is risked each time, so $180 is 1.8R. */
const RESULTS: [number, number][] = [
  [1, 180], [2, -100], [3, 240], [5, -100], [8, 150], [9, 0], [10, -100], [10, 210], [11, 300], [12, -100],
  [15, -100], [16, 270], [17, -100], [18, 190], [19, -60], [22, 320], [23, 160], [24, -100], [25, 240], [26, 140],
];
const trades = RESULTS.map(([d, pnl], i) => ({ id: `example-${i}`, date: new Date(2026, 5, d, 9 + (i % 5)).toISOString(), pnl, rr: pnl / 100 }) as Trade);
const stats = computeStats(trades);
const days = dailyPnl(trades);
const won = trades.reduce((a, t) => a + Math.max(t.pnl, 0), 0);
const lost = trades.reduce((a, t) => a + Math.max(-t.pnl, 0), 0);
const byDay = new Map(days.map((d) => [Number(d.date.slice(-2)), d]));
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CELLS = [...Array.from({ length: 30 }, (_, i) => i + 1), ...Array(5).fill(null)] as (number | null)[];

/**
 * The real dashboard cards with example trades, so people see the product itself
 * before signing in. Drawn 760px wide and scaled to the panel with --s.
 */
export function ProductPreview({ className = "" }: { className?: string }) {
  return (
    <div className={`pointer-events-none relative select-none overflow-hidden ${className}`} role="img" aria-label="The TradeEdge dashboard with example trades: a running result, win rate, profit factor and a calendar of results.">
      <div className="auth-window absolute left-0 top-0 w-[760px] origin-top-left rounded-[24px] border border-edge bg-bg p-4 text-ink" style={{ transform: "scale(var(--s, .8))" }} aria-hidden="true">
        <div className="flex items-center justify-between px-1 pb-3.5">
          <span className="text-[16px] font-semibold tracking-tight">Dashboard</span>
          <span className="rounded-full bg-hover px-3 py-1 text-[12px] font-medium text-sub">Example journal</span>
        </div>
        <div className="grid grid-cols-[1.32fr_1fr] gap-3.5">
          <ResultCard label="Net result, June" trades={trades} currency="USD" chartHeight={130} />
          <div className="grid gap-3.5">
            <KpiWide label="Trade win rate" icon="M12 22a10 10 0 100-20 10 10 0 000 20z M12 16a4 4 0 100-8 4 4 0 000 8z" tone="pos" value={fmtPct(stats.winRate)} hint={`${stats.wins} won, ${stats.losses} lost`} visual={<SemiGauge won={stats.wins} even={stats.breakevens} lost={stats.losses} label="" />} />
            <KpiWide label="Profit factor" icon="M4 20V10 M10 20V4 M16 20v-7 M22 20H2" tone="lime" value={fmtPF(stats.profitFactor)} hint="won for every 1 lost" visual={<ShareRing good={won} bad={lost} label="" />} />
          </div>
        </div>
        <div className="premium-card mt-3.5 rounded-[20px] border border-edge bg-card">
          <div className="flex items-center justify-between border-b border-edge px-5 py-3.5">
            <span className="text-[15px] font-semibold">June</span>
            <span className="flex items-center gap-2 text-[12px] font-medium">
              Monthly stats
              <span className="rounded-full bg-pos/12 px-2.5 py-0.5 text-pos">{fmtMoney(stats.netPnl).replace(/\.00$/, "")}</span>
              <span className="rounded-full bg-info/12 px-2.5 py-0.5 text-info">{days.length} days</span>
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 p-4">
            {WEEKDAYS.map((d) => <div key={d} className="rounded-lg border border-edge py-1.5 text-center text-[12px] font-semibold">{d}</div>)}
            {CELLS.map((d, i) => {
              const r = d ? byDay.get(d) : undefined;
              const tone = !d ? "border-edge" : !r ? "border-transparent bg-hover" : r.pnl > 0 ? "day-pos" : r.pnl < 0 ? "day-neg" : "day-even";
              return (
                <div key={i} className={`h-[68px] rounded-lg border px-2 py-1.5 text-right ${tone}`}>
                  <div className={`text-[11px] ${r ? "font-semibold" : "text-mute"}`}>{d}</div>
                  {r && <div className="mt-1 font-mono text-[14px] font-bold leading-tight">{fmtMoney(r.pnl).replace(/\.00$/, "")}</div>}
                  {r && <div className="text-[10px] text-sub">{r.trades} trade{r.trades === 1 ? "" : "s"}</div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
