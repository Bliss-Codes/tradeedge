"use client";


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
      <svg viewBox="0 0 100 56" className="w-[84px] min-[1400px]:w-[112px]" aria-hidden="true">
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
      <div className="-mt-1 flex gap-1 text-[10px] font-medium min-[1400px]:text-[11px]">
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
    <svg viewBox="0 0 58 58" role="img" aria-label={label} className="w-[58px] shrink-0 min-[1400px]:w-[80px]">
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


export function scoreLabel(v: number) {
  return v >= 80 ? { text: "Great", cls: "bg-pos/15 text-pos" } : v >= 60 ? { text: "Good", cls: "bg-info/15 text-info" } : v >= 40 ? { text: "Fair", cls: "bg-warn/15 text-warn" } : { text: "Needs work", cls: "bg-neg/15 text-neg" };
}
