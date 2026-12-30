"use client";

import { useMemo, useState } from "react";
import { niceTicks } from "@/components/charts/EquityCurve";
import { fmtMoney, fmtR } from "@/lib/metrics";
import type { Trade } from "@/lib/types";

const WEEKS = 8;

interface Week { start: Date; won: number; lost: number; trades: number }

const mondayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const short = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Up to eight weeks ending with the last one traded. Weeks without trades stay in, so a break looks like a break. */
export function splitByWeek(trades: Trade[], mode: "P&L" | "R"): Week[] {
  if (trades.length === 0) return [];
  const byWeek = new Map<number, Week>();
  let first = Infinity, last = -Infinity;
  for (const t of trades) {
    const start = mondayOf(new Date(t.date));
    const key = start.getTime();
    first = Math.min(first, key);
    last = Math.max(last, key);
    const w = byWeek.get(key) ?? { start, won: 0, lost: 0, trades: 0 };
    const v = mode === "P&L" ? t.pnl : t.rrUnknown ? 0 : t.rr;
    if (v > 0) w.won += v; else w.lost -= v;
    w.trades += 1;
    byWeek.set(key, w);
  }
  const out: Week[] = [];
  for (let i = 0; i < WEEKS; i++) {
    const start = addDays(new Date(last), -7 * i);
    if (start.getTime() < first) break;
    out.unshift(byWeek.get(start.getTime()) ?? { start, won: 0, lost: 0, trades: 0 });
  }
  return out;
}

/** What each week won above the line and lost below it, with the net on top. */
export function WeeklySplit({ trades, mode, currency, height = 244 }: { trades: Trade[]; mode: "P&L" | "R"; currency: string; height?: number }) {
  const weeks = useMemo(() => splitByWeek(trades, mode), [trades, mode]);
  const [hover, setHover] = useState<number | null>(null);
  if (weeks.length === 0) return <div className="flex items-center justify-center text-[13px] text-mute" style={{ height }}>No trades in this range.</div>;

  const { ticks, niceMin, niceMax } = niceTicks(-Math.max(...weeks.map((w) => w.lost)), Math.max(...weeks.map((w) => w.won)), 4);
  const span = niceMax - niceMin || 1;
  const top = (v: number) => ((niceMax - v) / span) * 100;
  const on = hover !== null && hover < weeks.length ? hover : weeks.length - 1;
  const w = weeks[on];
  const full = (v: number) => (mode === "R" ? fmtR(v) : fmtMoney(v, currency));
  const amount = (v: number) => full(v).replace(/^\+/, ""); // "won" and "lost" already say which way
  /** Short enough to sit on a bar: +$420, -$1.2K, +3.1R. */
  const brief = (v: number) => {
    if (Math.abs(v) < 0.005) return mode === "R" ? "0R" : full(0).replace(/\.0+$/, "");
    if (mode === "R") return `${v > 0 ? "+" : "-"}${Math.abs(v).toFixed(1)}R`;
    return new Intl.NumberFormat("en-US", { style: "currency", currency, signDisplay: "always", notation: Math.abs(v) >= 1000 ? "compact" : "standard", minimumFractionDigits: 0, maximumFractionDigits: Math.abs(v) >= 1000 ? 1 : 0 }).format(v);
  };
  const axis = (v: number) => (mode === "R" ? `${v}R` : `${v < 0 ? "-" : ""}${Math.abs(v) >= 1000 ? `${+(Math.abs(v) / 1000).toFixed(1)}k` : Math.abs(v)}`);
  // A phone has room for the last five.
  const phone = (i: number) => (i < weeks.length - 5 ? "hidden sm:block" : "");
  const plot = height - 26 - 22 - 25; // the summary line, room for the net above the tallest bar, the dates

  return (
    <div>
      <div className="flex h-[26px] flex-wrap items-start gap-x-4 overflow-hidden text-[12px]" aria-live="polite">
        <span className="font-medium text-ink">{short(w.start)} to {short(addDays(w.start, 6))}</span>
        <span className="flex items-center gap-1.5 text-sub"><i className="h-2.5 w-2.5 rounded-[3px] bg-pos" aria-hidden="true" />Won <b className="font-mono font-semibold text-ink">{amount(w.won)}</b></span>
        <span className="flex items-center gap-1.5 text-sub"><i className="h-2.5 w-2.5 rounded-[3px] bg-neg" aria-hidden="true" />Lost <b className="font-mono font-semibold text-ink">{amount(w.lost)}</b></span>
      </div>
      <div className="flex pt-[22px]" onPointerLeave={() => setHover(null)}>
        <div className="relative w-10 shrink-0" style={{ height: plot }} aria-hidden="true">
          {ticks.map((t) => <span key={t} className="absolute right-2 -translate-y-1/2 font-mono text-[10px] text-mute" style={{ top: `${top(t)}%` }}>{axis(t)}</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative" style={{ height: plot }}>
            {ticks.map((t) => <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? "border-faint/60" : "border-dashed border-edge"}`} style={{ top: `${top(t)}%` }} />)}
            <div className="absolute inset-0 flex">
              {weeks.map((x, i) => {
                const net = x.won - x.lost;
                const bar = `bar-in absolute left-1/2 w-[62%] max-w-[44px] -translate-x-1/2 transition-opacity ${hover !== null && i !== on ? "opacity-50" : ""}`;
                return (
                  <button
                    key={x.start.getTime()}
                    type="button"
                    onPointerEnter={() => setHover(i)}
                    onClick={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    className={`relative h-full min-w-0 flex-1 cursor-default rounded-lg ${phone(i)}`}
                    aria-label={x.trades ? `Week of ${short(x.start)}: won ${amount(x.won)}, lost ${amount(x.lost)}, net ${full(net)}, ${x.trades} trades` : `Week of ${short(x.start)}: no trades`}
                  >
                    {x.won > 0 && <span className={`${bar} rounded-t-lg rounded-b-[3px] bg-pos`} style={{ bottom: `calc(${100 - top(0)}% + 1px)`, height: `max(3px, ${(x.won / span) * 100}%)` }} />}
                    {x.lost > 0 && <span className={`${bar} rounded-b-lg rounded-t-[3px] bg-neg`} style={{ top: `calc(${top(0)}% + 2px)`, height: `max(3px, ${(x.lost / span) * 100}%)` }} />}
                    <span className={`absolute inset-x-0 whitespace-nowrap text-center font-mono text-[11px] font-semibold ${x.trades === 0 ? "text-mute" : net < 0 ? "text-neg" : "text-ink"}`} style={{ bottom: `calc(${100 - top(x.won)}% + 6px)` }}>{x.trades ? brief(net) : "none"}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex pt-2.5 text-[11px] leading-none text-mute" aria-hidden="true">
            {weeks.map((x, i) => <span key={x.start.getTime()} className={`min-w-0 flex-1 whitespace-nowrap text-center ${phone(i)} ${i === on ? "font-semibold text-ink" : ""}`}>{short(x.start)}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}
