"use client";

import { ReactNode, useId, useMemo, useState } from "react";
import { niceTicks } from "@/components/charts/EquityCurve";
import { dailyPnl, fmtMoney, fmtR } from "@/lib/metrics";
import type { Trade } from "@/lib/types";

const dayName = (key: string, year = false) =>
  new Date(`${key}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });

/**
 * The lead card. Everything on it comes from one list, the result of each trading day added up,
 * so the line always ends on the headline number. Pointing at a day turns the card to that day.
 */
export function ResultCard({ label, trades, currency, delta, chartHeight = 100 }: { label: string; trades: Trade[]; currency: string; delta?: ReactNode; chartHeight?: number }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);

  const m = useMemo(() => {
    const known = (t: Trade) => (t.rrUnknown ? 0 : t.rr);
    // Journals that log R but no money still get a curve, in R.
    const inR = trades.length > 0 && trades.every((t) => t.pnl === 0) && trades.some((t) => known(t) !== 0);
    const days = dailyPnl(inR ? trades.map((t) => ({ ...t, pnl: known(t) })) : trades);
    const totals = [0]; // the line starts at zero, before the first day
    for (const d of days) totals.push(totals[totals.length - 1] + d.pnl);
    let top = 0, dip = 0;
    for (const v of totals) { top = Math.max(top, v); dip = Math.min(dip, v - top); }
    const total = totals[totals.length - 1];
    const best = days.reduce((a, d) => (!a || d.pnl > a.pnl ? d : a), days[0]);
    const { ticks, niceMin, niceMax } = niceTicks(Math.min(...totals), Math.max(...totals), 3);
    return { inR, days, totals, total, top, topAt: totals.indexOf(top), dip, best, ticks, niceMin, niceMax, r: trades.reduce((a, t) => a + known(t), 0) };
  }, [trades]);

  const { inR, days, totals, total, top, topAt, dip, best, ticks, niceMin, niceMax } = m;
  const money = (v: number) => (inR ? fmtR(v) : fmtMoney(Math.abs(v) < 0.005 ? 0 : v, currency));
  const axis = (v: number) => {
    if (inR) return `${v}R`;
    return new Intl.NumberFormat("en-US", { style: "currency", currency, notation: Math.abs(v) >= 1000 ? "compact" : "standard", minimumFractionDigits: 0, maximumFractionDigits: 1 }).format(v);
  };

  const n = days.length;
  const at = hover !== null && hover <= n ? hover : null;
  const day = at ? days[at - 1] : null;
  const x = (i: number) => (i / Math.max(n, 1)) * 100;
  const y = (v: number) => ((niceMax - v) / (niceMax - niceMin || 1)) * 100;
  const line = totals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join("");
  const zero = y(0);
  const color = (v: number) => (v < 0 ? "rgb(var(--neg))" : "rgb(var(--lime))");
  const labels = [...new Set(n > 2 ? [1, Math.round((n + 1) / 2), n] : days.map((_, i) => i + 1))];
  const point = at ?? n;

  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(1, Math.min(n, Math.round(((e.clientX - box.left) / box.width) * n))));
  };
  const chip = "rounded-full bg-raised px-2.5 py-0.5";

  return (
    <section className="feature-card relative flex flex-col overflow-hidden rounded-[18px] p-4 sm:px-5" aria-label={label}>
      <div className="flex items-start justify-between gap-3">
        <div className="text-[13px] font-medium text-sub">{day ? `Total on ${dayName(day.date, true)}` : label}</div>
        {n > 0 && top > 0 && (
          total >= top
            ? <span className="shrink-0 rounded-full bg-lime px-2.5 py-0.5 text-[12px] font-semibold text-onlime">At its highest</span>
            : <span className="shrink-0 rounded-full bg-raised px-2.5 py-0.5 text-[12px] font-medium text-ink">{money(top - total).replace(/^\+/, "")} below its high</span>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="truncate font-mono text-[32px] font-semibold leading-none tracking-[-0.035em] text-ink sm:text-[36px]">{money(day ? totals[point] : total)}</div>
      <div className="flex min-h-[22px] flex-wrap items-center gap-1.5 text-[12px] font-medium text-ink">
        {day ? (
          <>
            <span className={`${chip} ${day.pnl < 0 ? "text-neg" : day.pnl > 0 ? "text-pos" : ""}`}>{day.pnl > 0 && !inR ? "+" : ""}{money(day.pnl)} that day</span>
            <span className={chip}>{day.trades} trade{day.trades === 1 ? "" : "s"}</span>
          </>
        ) : (
          <>
            {delta}
            {!inR && trades.length > 0 && <span className={chip}>{fmtR(m.r)}</span>}
            {trades.length > 0 && <span className={chip}>{money(total / trades.length)} per trade</span>}
          </>
        )}
      </div>
      </div>

      {n === 0 ? (
        <div className="flex min-h-[120px] flex-1 items-center justify-center text-[13px] text-mute">No trades in this range.</div>
      ) : (
        <>
          <div className="mt-4 flex flex-1" style={{ minHeight: chartHeight }} role="img" aria-label={`Running total over ${n} trading days, ending at ${money(total)}. High point ${money(top)}, biggest drop ${money(dip)}.`}>
            <div className="relative w-11 shrink-0">
              {ticks.map((t) => <span key={t} className="absolute left-0 -translate-y-1/2 font-mono text-[11px] text-mute" style={{ top: `${y(t)}%` }}>{axis(t)}</span>)}
            </div>
            <div className="relative mr-1.5 flex-1 cursor-crosshair touch-pan-y" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)}>
              {ticks.map((t) => <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? "border-ink/35" : "border-dashed border-ink/10"}`} style={{ top: `${y(t)}%` }} />)}
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="draw-in absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
                <defs>
                  <linearGradient id={`${id}f`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={zero || 1}><stop offset="0" stopColor="rgb(var(--lime))" stopOpacity=".38" /><stop offset="1" stopColor="rgb(var(--lime))" stopOpacity=".04" /></linearGradient>
                  <clipPath id={`${id}a`}><rect x="-5" y="-10" width="110" height={zero + 10} /></clipPath>
                  <clipPath id={`${id}b`}><rect x="-5" y={zero} width="110" height={110 - zero} /></clipPath>
                </defs>
                {/* Lime above zero, red below it */}
                <g clipPath={`url(#${id}a)`}>
                  <path d={`${line}L100 ${zero}L0 ${zero}Z`} fill={`url(#${id}f)`} />
                  <path d={line} fill="none" stroke="rgb(var(--lime))" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </g>
                <g clipPath={`url(#${id}b)`}>
                  <path d={`${line}L100 ${zero}L0 ${zero}Z`} fill="rgb(var(--neg))" fillOpacity=".16" />
                  <path d={line} fill="none" stroke="rgb(var(--neg))" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </g>
              </svg>
              {day && <div className="absolute inset-y-0 w-px bg-ink/40" style={{ left: `${x(point)}%` }} />}
              {topAt > 0 && topAt !== point && <span className="dot-in absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-lime bg-card" style={{ left: `${x(topAt)}%`, top: `${y(top)}%` }} />}
              <span className="dot-in absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-4 ring-ink/15" style={{ left: `${x(point)}%`, top: `${y(totals[point])}%`, background: color(totals[point]) }} />
            </div>
          </div>
          <div className="relative ml-11 mr-1.5 mt-2 h-4 text-[11px] text-mute" aria-hidden="true">
            {labels.map((i, k) => (
              <span key={i} className="absolute whitespace-nowrap" style={{ left: `${x(i)}%`, transform: `translateX(${i === n ? "-100%" : k === 0 ? "0" : "-50%"})` }}>{dayName(days[i - 1].date)}</span>
            ))}
          </div>
          <dl className="mt-2 grid grid-cols-3 gap-3 border-t border-ink/12 pt-2.5">
            {([
              ["High point", top > 0 ? money(top) : "None yet", topAt > 0 ? dayName(days[topAt - 1].date) : "still under zero"],
              ["Biggest drop", dip < 0 ? money(dip) : "None", dip < 0 ? "high to low" : "no pullback yet"],
              ["Best day", best.pnl > 0 ? money(best.pnl) : "None yet", best.pnl > 0 ? dayName(best.date) : "no winning day"],
            ] as const).map(([k, v, note]) => (
              <div key={k} className="min-w-0">
                <dt className="truncate text-[11px] text-sub">{k}</dt>
                <dd className="flex flex-wrap items-baseline gap-x-1.5">
                  <span className="font-mono text-[14px] font-semibold text-ink">{v}</span>
                  <span className="truncate text-[11px] text-mute">{note}</span>
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}
