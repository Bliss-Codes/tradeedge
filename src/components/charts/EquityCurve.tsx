"use client";

import { useId, useMemo, useState } from "react";
import { EquityPoint, fmtR, fmtMoney } from "@/lib/metrics";

function niceNum(x: number) {
  if (x <= 0) return 1;
  const exp = Math.floor(Math.log10(x));
  const f = x / Math.pow(10, exp);
  const nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
  return nf * Math.pow(10, exp);
}
export function niceTicks(min: number, max: number, count = 4) {
  const range = max - min || 1;
  const step = niceNum(range / count);
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 0.001; v += step) ticks.push(+v.toFixed(4));
  return { ticks, niceMin, niceMax };
}


export function EquityCurve({ points, height = 280, mode = "R", currency = "USD" }: { points: EquityPoint[]; height?: number; mode?: "R" | "money"; currency?: string }) {
  const fmt = mode === "money" ? (v: number) => fmtMoney(v, currency) : fmtR;
  const gid = useId();
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const H = height;
  const PAD_T = 12;
  const PAD_B = 12;

  const model = useMemo(() => {
    if (points.length === 0) return null;
    const values = [0, ...points.map((p) => p.value)];
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const { ticks, niceMin, niceMax } = niceTicks(rawMin, rawMax, 4);
    const span = niceMax - niceMin || 1;
    const n = values.length;
    const x = (i: number) => (i / Math.max(n - 1, 1)) * W;
    const y = (v: number) => PAD_T + (1 - (v - niceMin) / span) * (H - PAD_T - PAD_B);
    const coords = values.map((v, i) => [x(i), y(v)] as [number, number]);
    const path = coords.map(([cx, cy], i) => `${i === 0 ? "M" : "L"}${cx.toFixed(1)},${cy.toFixed(1)}`).join(" ");
    const area = `${path} L${W},${H - PAD_B} L0,${H - PAD_B} Z`;
    const zeroY = niceMin <= 0 && niceMax >= 0 ? y(0) : null;
    // x labels: sample ~6 dates (skip the synthetic start point at index 0)
    const labelCount = Math.min(6, points.length);
    const xLabels = Array.from({ length: labelCount }, (_, k) => {
      const idx = Math.round((k / Math.max(labelCount - 1, 1)) * (points.length - 1));
      return { frac: (idx + 1) / Math.max(n - 1, 1), date: points[idx].date };
    });
    return { coords, path, area, ticks, y, zeroY, xLabels, last: points[points.length - 1].value };
  }, [points, H]);

  if (!model) {
    return (
      <div className="flex items-center justify-center text-sm text-mute" style={{ height }}>
        Log a trade to start the curve.
      </div>
    );
  }

  const { coords, path, area, ticks, y, zeroY, xLabels, last } = model;
  const positive = last >= 0;
  const stroke = positive ? "rgb(var(--pos))" : "rgb(var(--neg))";
  const hoverPoint = hover !== null && hover > 0 ? points[hover - 1] : null;

  return (
    <div>
      <div className="relative" style={{ paddingLeft: 46 }}>
        {/* Y axis labels */}
        {ticks.map((v) => (
          <span
            key={v}
            className="absolute left-0 -translate-y-1/2 font-mono text-[10px] text-mute"
            style={{ top: `${(y(v) / H) * 100}%`, width: 40, textAlign: "right" }}
          >
            {fmt(v)}
          </span>
        ))}
        <div className="relative" style={{ height }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full"
            style={{ height }}
            preserveAspectRatio="none"
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => {
              const rect = (e.target as SVGElement).closest("svg")!.getBoundingClientRect();
              const px = ((e.clientX - rect.left) / rect.width) * W;
              let best = 0;
              let bestD = Infinity;
              coords.forEach(([cx], i) => {
                const d = Math.abs(cx - px);
                if (d < bestD) {
                  bestD = d;
                  best = i;
                }
              });
              setHover(best);
            }}
          >
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: stroke }} stopOpacity="0.22" />
                <stop offset="100%" style={{ stopColor: stroke }} stopOpacity="0" />
              </linearGradient>
            </defs>
            {/* gridlines */}
            {ticks.map((v) => (
              <line key={v} x1="0" x2={W} y1={y(v)} y2={y(v)} className="stroke-edge" strokeOpacity="0.5" strokeDasharray="3 4" />
            ))}
            {zeroY !== null && <line x1="0" x2={W} y1={zeroY} y2={zeroY} className="stroke-mute" strokeOpacity="0.4" />}
            <path d={area} fill={`url(#${gid})`} />
            <path d={path} fill="none" style={{ stroke }} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {hover !== null && (
              <line x1={coords[hover][0]} x2={coords[hover][0]} y1={PAD_T} y2={H - PAD_B} className="stroke-mute" strokeOpacity="0.5" />
            )}
          </svg>
          {/* Per-trade dot markers (HTML so they stay round under non-uniform SVG scaling) */}
          {coords.map(([cx, cy], i) => {
            const isHover = i === hover;
            return (
              <span
                key={i}
                className="pointer-events-none absolute rounded-full"
                style={{
                  left: `${(cx / W) * 100}%`,
                  top: `${(cy / H) * 100}%`,
                  width: isHover ? 9 : 5,
                  height: isHover ? 9 : 5,
                  transform: "translate(-50%, -50%)",
                  background: isHover ? stroke : "rgb(var(--bg))",
                  border: `1.5px solid ${stroke}`,
                  transition: "width 0.1s, height 0.1s",
                }}
              />
            );
          })}
          {/* X axis labels */}
          {xLabels.map((l, i) => (
            <span
              key={i}
              className={`absolute whitespace-nowrap text-[10px] text-mute ${i % 2 === 1 && i !== xLabels.length - 1 ? "hidden sm:block" : ""}`}
              style={{
                left: `${l.frac * 100}%`,
                bottom: -14,
                transform: i === 0 ? "translateX(0)" : i === xLabels.length - 1 ? "translateX(-100%)" : "translateX(-50%)",
              }}
            >
              {new Date(l.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-9 flex justify-between pl-[46px] text-xs text-mute">
        <span>{hoverPoint ? new Date(hoverPoint.date).toLocaleDateString() : mode === "money" ? "Cumulative P&L" : "Cumulative R"}</span>
        <span className={`font-mono ${(hoverPoint ? hoverPoint.value : last) >= 0 ? "text-pos" : "text-neg"}`}>
          {hoverPoint ? fmt(hoverPoint.value) : hover === 0 ? fmt(0) : fmt(last)}
        </span>
      </div>
    </div>
  );
}

/** One bar per trading day. The best day stands out in lime; pointing at any bar moves the label to it. */
export function DailyPnlBars({ days, height = 220, currency = "USD" }: { days: { date: string; pnl: number }[]; height?: number; currency?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (days.length === 0) {
    return <div className="flex items-center justify-center text-sm text-mute" style={{ height }}>No daily P&L yet.</div>;
  }
  const recent = days.slice(-22); // keep it readable
  const values = recent.map((d) => d.pnl);
  // The zero line sits where the days need it, so small losses don't leave half the chart empty.
  const { ticks, niceMin, niceMax } = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 4);
  const span = niceMax - niceMin || 1;
  const top = (v: number) => ((niceMax - v) / span) * 100;
  const best = values.indexOf(Math.max(...values));
  const on = hover !== null && hover < recent.length ? hover : best;
  const day = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const center = ((on + 0.5) / recent.length) * 100;
  const plot = height - 32 - 38; // room above for the label, below for the dates
  return (
    <div className="flex pt-8" role="img" aria-label={`Last ${recent.length} trading days. Best: ${fmtMoney(values[best], currency)} on ${day(recent[best].date)}.`}>
      <div className="relative w-12 shrink-0" style={{ height: plot }}>
        {ticks.map((t) => (
          <span key={t} className="absolute right-2 -translate-y-1/2 font-mono text-[10px] text-mute" style={{ top: `${top(t)}%` }}>{t < 0 ? "-" : ""}{Math.abs(t) >= 1000 ? `${+(Math.abs(t) / 1000).toFixed(1)}k` : Math.abs(t)}</span>
        ))}
      </div>
      <div className="min-w-0 flex-1" onPointerLeave={() => setHover(null)}>
      <div className="relative" style={{ height: plot }}>
        {ticks.map((t) => (
          <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? "border-faint/60" : "border-dashed border-edge"}`} style={{ top: `${top(t)}%` }} />
        ))}
        <div className="bar-in absolute inset-0 flex gap-1 sm:gap-1.5">
          {recent.map((d, i) => {
            const up = d.pnl >= 0;
            const size = `max(3px, ${(Math.abs(d.pnl) / span) * 100}%)`;
            return (
              <div key={d.date} className="relative flex-1" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
                <div
                  className={`absolute inset-x-0 mx-auto max-w-[26px] transition-colors ${up ? "rounded-t-md" : "rounded-b-md"} ${i === on && up ? "bg-lime" : up ? "bg-pos/80" : i === on ? "bg-neg" : "bg-neg/75"}`}
                  style={up ? { bottom: `${100 - top(0)}%`, height: size } : { top: `${top(0)}%`, height: size }}
                />
              </div>
            );
          })}
        </div>
        <div className="tip pointer-events-none absolute z-10 whitespace-nowrap rounded-lg px-2.5 py-1 text-[12px]" style={{ left: `clamp(56px, ${center}%, calc(100% - 56px))`, top: `${top(Math.max(0, values[on]))}%`, transform: "translate(-50%, calc(-100% - 6px))" }}>
          <span className="font-semibold">{fmtMoney(values[on], currency)}</span> <span className="opacity-70">{day(recent[on].date)}</span>
        </div>
      </div>
      {/* The date under each bar; the month where it starts */}
      <div className="flex h-[38px] gap-1 pt-2 sm:gap-1.5" aria-hidden="true">
        {recent.map((d, i) => {
          const date = new Date(`${d.date}T12:00:00`);
          const newMonth = i === 0 || new Date(`${recent[i - 1].date}T12:00:00`).getMonth() !== date.getMonth();
          const cramped = recent.length > 12 && (recent.length - 1 - i) % 2 === 1;
          return (
            <div key={d.date} onPointerEnter={() => setHover(i)} className="relative flex min-w-0 flex-1 justify-center">
              <span className={`text-[10px] leading-none sm:text-[11px] ${cramped ? "invisible sm:visible" : ""} ${i === on ? "font-bold text-ink" : "text-mute"}`}>{date.getDate()}</span>
              {newMonth && <span className={`absolute top-[15px] whitespace-nowrap text-[11px] font-semibold leading-none text-sub ${i === recent.length - 1 ? "right-0" : "left-0"}`}>{date.toLocaleDateString("en-GB", { month: "short" })}</span>}
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}

export function BarRow({ label, value, max, display, color = "rgb(var(--accent))" }: { label: string; value: number; max: number; display: string; color?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-3 py-1.5">
      <div className="w-[36%] max-w-44 shrink-0 text-sm leading-tight text-sub" title={label} style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
        {label}
      </div>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <div className="w-20 shrink-0 whitespace-nowrap text-right font-mono text-xs text-ink xl:w-24 xl:text-sm" title={display}>{display}</div>
    </div>
  );
}
