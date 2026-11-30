"use client";

import type { EdgeScore } from "@/lib/score";

const polar = (cx: number, cy: number, r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
};
const arc = (cx: number, cy: number, r: number, from: number, to: number) => {
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, to);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
};

/** Half-circle split into wins / breakeven / losses, with the three counts underneath. */
export function SemiGauge({ won, even, lost, label }: { won: number; even: number; lost: number; label: string }) {
  const total = won + even + lost;
  const GAP = 5;
  const segs = [
    { n: won, cls: "stroke-pos", pill: "bg-pos/15 text-pos" },
    { n: even, cls: "stroke-info", pill: "bg-info/15 text-info" },
    { n: lost, cls: "stroke-neg", pill: "bg-neg/15 text-neg" },
  ];
  let at = 180;
  const span = 180 - GAP * (segs.filter((s) => s.n > 0).length - 1);
  return (
    <div className="flex shrink-0 flex-col items-center" role="img" aria-label={label}>
      <svg width="84" height="48" viewBox="0 0 100 56" aria-hidden="true">
        <path d={arc(50, 52, 40, 180, 360)} className="stroke-hover" strokeWidth="8" fill="none" strokeLinecap="round" />
        {total > 0 &&
          segs.map((s, i) => {
            if (!s.n) return null;
            const sweep = (s.n / total) * span;
            const d = arc(50, 52, 40, at, at + Math.max(sweep, 2));
            at += sweep + GAP;
            return <path key={i} d={d} className={s.cls} strokeWidth="8" fill="none" strokeLinecap="round" />;
          })}
      </svg>
      <div className="-mt-1 flex gap-1 text-[10px] font-medium">
        {segs.map((s, i) => <span key={i} className={`min-w-[22px] rounded-full px-1.5 py-px text-center ${s.pill}`}>{s.n}</span>)}
      </div>
    </div>
  );
}

/** Ring showing the share of gross profit versus gross loss (profit factor at a glance). */
export function ShareRing({ good, bad, label }: { good: number; bad: number; label: string }) {
  const total = good + bad;
  const R = 22;
  const C = 2 * Math.PI * R;
  const share = total > 0 ? good / total : 0;
  return (
    <svg width="58" height="58" viewBox="0 0 58 58" role="img" aria-label={label} className="shrink-0">
      <circle cx="29" cy="29" r={R} fill="none" className="stroke-neg" strokeWidth="6" opacity={total > 0 ? 1 : 0.25} />
      {total > 0 && (
        <circle cx="29" cy="29" r={R} fill="none" className="stroke-pos" strokeWidth="6" strokeLinecap="round"
          strokeDasharray={`${Math.max(share * C - 3, 0)} ${C}`} transform="rotate(-90 29 29)" />
      )}
    </svg>
  );
}

/** Wins vs losses as one split bar with the average amounts under each end. */
export function SplitBar({ win, loss }: { win: number; loss: number }) {
  const total = win + Math.abs(loss);
  const pct = total > 0 ? (win / total) * 100 : 50;
  return (
    <div className="w-full" aria-hidden="true">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-hover">
        <div className="bg-pos" style={{ width: `${pct}%` }} />
        <div className="bg-neg" style={{ width: `${100 - pct}%` }} />
      </div>
    </div>
  );
}

const SHORT: Record<string, string> = {
  "Rule adherence": "Rule adherence",
  "Profit factor": "Profit factor",
  Expectancy: "Expectancy",
  "Drawdown control": "Drawdown",
  "Risk consistency": "Risk size",
};

export function scoreLabel(v: number) {
  return v >= 80 ? { text: "Great", cls: "bg-pos/15 text-pos" } : v >= 60 ? { text: "Good", cls: "bg-info/15 text-info" } : v >= 40 ? { text: "Fair", cls: "bg-warn/15 text-warn" } : { text: "Needs work", cls: "bg-neg/15 text-neg" };
}

/** Radar of the Edge score components with the overall score on a red→green scale. */
export function EdgeRadar({ score }: { score: EdgeScore }) {
  const comps = score.components;
  const n = comps.length;
  const cx = 150, cy = 114, R = 80;
  const pt = (i: number, v: number) => polar(cx, cy, (v / 100) * R, -90 + (360 / n) * i);
  const ring = (v: number) => comps.map((_, i) => pt(i, v).map((x) => x.toFixed(1)).join(",")).join(" ");
  const shape = comps.map((c, i) => pt(i, Math.max(c.score, 4)).map((x) => x.toFixed(1)).join(",")).join(" ");
  const label = scoreLabel(score.total);
  return (
    <div>
      <svg viewBox="0 0 300 232" className="mx-auto w-full max-w-[340px]" role="img" aria-label={`Edge score ${score.total} out of 100`}>
        {[20, 40, 60, 80, 100].map((v) => <polygon key={v} points={ring(v)} fill="none" className="stroke-edge" strokeWidth="1" />)}
        {comps.map((_, i) => { const [x, y] = pt(i, 100); return <line key={i} x1={cx} y1={cy} x2={x} y2={y} className="stroke-edge" strokeWidth="1" />; })}
        <polygon points={shape} className="fill-accent/20 stroke-accent" strokeWidth="1.75" strokeLinejoin="round" />
        {comps.map((c, i) => { const [x, y] = pt(i, Math.max(c.score, 4)); return <circle key={c.key} cx={x} cy={y} r="3" className="fill-accent"><title>{`${c.label}: ${Math.round(c.score)}. ${c.detail}`}</title></circle>; })}
        {comps.map((c, i) => {
          const [x, y] = polar(cx, cy, R + 16, -90 + (360 / n) * i);
          const anchor = Math.abs(x - cx) < 6 ? "middle" : x > cx ? "start" : "end";
          return <text key={c.key} x={x} y={y + 3} textAnchor={anchor} className="fill-mute" fontSize="10">{SHORT[c.label] ?? c.label}</text>;
        })}
      </svg>
      <div className="mt-1 flex items-center gap-3 border-t border-edge pt-3">
        <div>
          <div className="text-[11px] text-mute">Edge score</div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[26px] font-semibold leading-none text-ink">{score.total}</span>
            <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${label.cls}`}>{label.text}</span>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-1.5 rounded-full" style={{ background: "linear-gradient(90deg, rgb(var(--neg)), rgb(var(--warn)) 50%, rgb(var(--pos)))" }}>
            <span className="absolute top-1/2 h-3.5 w-1 -translate-y-1/2 rounded-full bg-ink ring-2 ring-card" style={{ left: `calc(${Math.min(100, Math.max(0, score.total))}% - 2px)` }} />
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-mute"><span>0</span><span>50</span><span>100</span></div>
        </div>
      </div>
    </div>
  );
}
