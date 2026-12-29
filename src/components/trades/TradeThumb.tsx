"use client";

import { useEffect, useRef, useState } from "react";
import { useImageUrl } from "@/components/trades/Images";
import { useTradeChart } from "@/components/trades/TradeChart";
import { fmtTradeR } from "@/lib/metrics";
import { priceToR, type Bar } from "@/lib/tradeChart";
import type { Trade } from "@/lib/types";

const W = 320;
const H = 160;

/** Merge neighbouring candles so a small picture never has more than `max` of them. */
function condense(bars: Bar[], max: number): Bar[] {
  const n = Math.ceil(bars.length / max);
  if (n <= 1) return bars;
  const out: Bar[] = [];
  for (let i = 0; i < bars.length; i += n) {
    const g = bars.slice(i, i + n);
    out.push([g[0][0], g[0][1], Math.max(...g.map((b) => b[2])), Math.min(...g.map((b) => b[3])), g[g.length - 1][4]]);
  }
  return out;
}

function Candles({ bars, entry }: { bars: Bar[]; entry?: number }) {
  const shown = condense(bars, 56);
  const hi = Math.max(...shown.map((b) => b[2]), entry ?? -Infinity);
  const lo = Math.min(...shown.map((b) => b[3]), entry ?? Infinity);
  const y = (p: number) => 12 + ((hi - p) / (hi - lo || 1)) * (H - 24);
  const step = W / shown.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
      {shown.map((b, i) => {
        const cls = b[4] >= b[1] ? "fill-pos stroke-pos" : "fill-neg stroke-neg";
        const x = (i + 0.5) * step;
        return (
          <g key={b[0]} className={cls}>
            <line x1={x} x2={x} y1={y(b[2])} y2={y(b[3])} strokeWidth="1" />
            <rect x={x - step * 0.32} width={step * 0.64} y={y(Math.max(b[1], b[4]))} height={Math.max(1, Math.abs(y(b[1]) - y(b[4])))} stroke="none" />
          </g>
        );
      })}
      {entry !== undefined && <line x1="0" x2={W} y1={y(entry)} y2={y(entry)} className="stroke-info" strokeWidth="1.2" strokeDasharray="5 4" />}
    </svg>
  );
}

/** With no picture to show: the position box, one R of risk against the target, and where the trade ended. */
function PositionBox({ trade }: { trade: Trade }) {
  const up = trade.direction === "long" ? 1 : -1;
  const r = trade.rrUnknown ? 0 : trade.rr;
  const target = Math.max(1, priceToR(trade, trade.takeProfit) ?? 0, r);
  const risk = Math.max(1, -r);
  const px = (H - 36) / (target + risk);
  const entry = up === 1 ? 18 + target * px : 18 + risk * px;
  const at = (v: number) => entry - up * v * px;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
      <rect x="96" width="200" y={Math.min(entry, at(target))} rx="5" height={target * px} className="fill-pos/12" />
      <rect x="96" width="200" y={Math.min(entry, at(-risk))} rx="5" height={risk * px} className="fill-neg/12" />
      <line x1="24" x2="296" y1={entry} y2={entry} className="stroke-faint" strokeWidth="1" strokeDasharray="4 4" />
      {!trade.rrUnknown && <line x1="96" x2="296" y1={at(r)} y2={at(r)} className={r > 0 ? "stroke-pos" : r < 0 ? "stroke-neg" : "stroke-info"} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

/** The picture on a gallery card: your screenshot, else the saved candles, else the position box. */
export function TradeThumb({ trade }: { trade: Trade }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const shot = trade.beforeImageIds[0] ?? trade.afterImageIds[0] ?? null;
  const url = useImageUrl(near ? shot : null);
  const chart = useTradeChart(near && !shot ? trade : null);

  // Only fetch pictures for cards that are on or close to the screen.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); seen.disconnect(); } }, { rootMargin: "400px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  return (
    <div ref={box} className="relative h-44 overflow-hidden bg-surface">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={`${trade.pair} setup`} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" />
      ) : shot ? null : chart && chart.bars.length > 1 ? (
        <Candles bars={chart.bars} entry={trade.entry} />
      ) : (
        <>
          <PositionBox trade={trade} />
          <span className="absolute bottom-3 left-3 w-14 text-[11px] leading-tight text-mute">No screenshot</span>
        </>
      )}
      <span className="tip absolute left-3 top-3 rounded-lg px-2 py-0.5 font-mono text-[12px] font-semibold">{fmtTradeR(trade)}</span>
    </div>
  );
}
