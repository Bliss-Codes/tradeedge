"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Strategy, Trade } from "@/lib/types";
import { setupQuality, invalidOptionsOf } from "@/lib/quality";
import { fmtPct, fmtPF, fmtR, signColor } from "@/lib/metrics";
import { Card, SectionTitle, Stat } from "@/components/ui/primitives";

/** Two running totals on one chart: as traded, and with the invalid setups left out. */
function WhatIfChart({ curve }: { curve: { date: string; actual: number; validOnly: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const H = 240;
  const PAD = 14;
  const values = [0, ...curve.flatMap((p) => [p.actual, p.validOnly])];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const n = curve.length;
  const x = (i: number) => (i / Math.max(n, 1)) * W;
  const y = (v: number) => PAD + (1 - (v - lo) / span) * (H - 2 * PAD);
  const path = (key: "actual" | "validOnly") =>
    ["M0," + y(0).toFixed(1), ...curve.map((p, i) => `L${x(i + 1).toFixed(1)},${y(p[key]).toFixed(1)}`)].join(" ");
  const h = hover !== null ? curve[hover] : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-60 w-full"
        role="img"
        aria-label="Running total in R as traded, and with invalid setups skipped"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.round(((e.clientX - r.left) / r.width) * n) - 1;
          setHover(i >= 0 && i < n ? i : null);
        }}
        onMouseLeave={() => setHover(null)}
      >
        {lo < 0 && hi > 0 && <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="rgb(var(--edge))" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        <path d={path("actual")} fill="none" stroke="rgb(var(--mute))" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        <path d={path("validOnly")} fill="none" stroke="rgb(var(--accent))" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
        {hover !== null && <line x1={x(hover + 1)} x2={x(hover + 1)} y1={0} y2={H} stroke="rgb(var(--edge))" vectorEffect="non-scaling-stroke" />}
      </svg>
      {h && hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 w-48 rounded-xl border border-edge bg-card px-3 py-2 text-xs shadow-xl"
          style={{ left: `min(calc(${((hover + 1) / n) * 100}% + 10px), calc(100% - 12rem))` }}
        >
          <div className="font-medium text-ink">Trade {hover + 1} · {h.date.slice(0, 10)}</div>
          <div className="text-mute">As traded <span className={`font-mono ${signColor(h.actual)}`}>{fmtR(h.actual)}</span></div>
          <div className="text-mute">Skipping invalid <span className={`font-mono ${signColor(h.validOnly)}`}>{fmtR(h.validOnly)}</span></div>
        </div>
      )}
    </div>
  );
}

/**
 * Valid vs invalid setups, by your own strategy fields. A trade is invalid when
 * one of its fields was answered with an option that means "no setup", which
 * you knew before entering, so "what if I had skipped them" has no hindsight.
 */
export function SetupQualityPanel({ trades, strategies }: { trades: Trade[]; strategies: Strategy[] }) {
  const q = useMemo(() => setupQuality(trades, strategies), [trades, strategies]);
  const configured = strategies.some((s) => (s.fields ?? []).some((f) => invalidOptionsOf(f).length > 0));
  const last = q.curve[q.curve.length - 1];

  if (q.invalid.total === 0) {
    return (
      <Card>
        <SectionTitle>Setup quality</SectionTitle>
        <p className="py-6 text-center text-sm text-mute">
          {configured
            ? "No trades in this view were taken with an invalid setup. Keep it that way."
            : "Give your strategy dropdown fields an answer that means there's no setup (like “No Clear POI”) and mark it in Strategies. Trades logged with it are split out here."}
          <br />
          <Link href="/strategies" className="text-accent hover:underline">Open Strategies →</Link>
        </p>
      </Card>
    );
  }

  const gain = last ? last.validOnly - last.actual : 0;
  const decidedInvalid = q.invalid.wins + q.invalid.losses;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Valid setups" value={fmtR(q.valid.netRR)} tone={q.valid.netRR} hint={`${q.valid.total} trades · ${fmtPct(q.valid.winRate)} win rate`} />
        <Stat label="Invalid setups" value={fmtR(q.invalid.netRR)} tone={q.invalid.netRR} hint={`${q.invalid.total} trades · ${q.invalid.wins} won of ${decidedInvalid}`} />
        <Stat label="Skipping the invalid ones" value={last ? fmtR(last.validOnly) : "—"} tone={last?.validOnly} hint={last ? `vs ${fmtR(last.actual)} as traded` : undefined} />
        <Stat label="Per valid trade" value={fmtR(q.valid.avgRR)} tone={q.valid.avgRR} hint={`invalid ${fmtR(q.invalid.avgRR)} · PF ${fmtPF(q.valid.profitFactor)} vs ${fmtPF(q.invalid.profitFactor)}`} />
      </div>

      <Card>
        <SectionTitle>What skipping the invalid setups would have done</SectionTitle>
        <div className="mb-2 flex flex-wrap gap-4 text-xs text-mute">
          <span><i className="mr-1.5 inline-block h-[3px] w-4 rounded-full align-middle" style={{ background: "rgb(var(--mute))" }} />As traded</span>
          <span><i className="mr-1.5 inline-block h-[3px] w-4 rounded-full align-middle" style={{ background: "rgb(var(--accent))" }} />Skipping invalid setups</span>
        </div>
        <WhatIfChart curve={q.curve} />
        <p className="mt-3 text-sm text-sub">
          {gain > 0 ? (
            <>Leaving them out would have added <span className="font-mono font-semibold text-pos">{fmtR(gain)}</span> over {q.invalid.total} fewer trades.</>
          ) : (
            <>Your invalid setups haven&apos;t cost you here yet ({fmtR(-gain)} between the two lines). Keep watching it as the sample grows.</>
          )}{" "}
          You knew each one was invalid before entering, so this isn&apos;t hindsight.
          {q.valid.total + q.invalid.total < 20 && " Fewer than 20 judged trades: treat it as early."}
        </p>
      </Card>

      <Card>
        <SectionTitle>Results for each “no setup” answer</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-mute">
              <tr><th className="py-2 pr-3">Field</th><th className="pr-3">Answer</th><th className="pr-3">Trades</th><th className="pr-3">Won</th><th className="pr-3">Net R</th></tr>
            </thead>
            <tbody>
              {q.byOption.map((o) => (
                <tr key={o.field + o.value} className="border-t border-edge">
                  <td className="py-2 pr-3 text-sub">{o.field}</td>
                  <td className="pr-3 text-ink">{o.value}</td>
                  <td className="pr-3 font-mono">{o.stats.total}</td>
                  <td className="pr-3 font-mono">{o.stats.wins}</td>
                  <td className={`pr-3 font-mono ${signColor(o.stats.netRR)}`}>{fmtR(o.stats.netRR)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {q.unjudged > 0 && <p className="mt-3 text-[11px] text-mute">{q.unjudged} trades in this view have no setup fields filled in, so they count as neither.</p>}
      </Card>
    </div>
  );
}
