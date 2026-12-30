"use client";

import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { Card, SectionTitle } from "@/components/ui/primitives";
import { adherenceDetail, planCheck } from "@/lib/metrics";
import type { Trade } from "@/lib/types";

const link = "font-medium text-accent hover:underline";

/** How many trades followed the plan, and what broke it most often. Same rule as everywhere else: planCheck. */
export function PlanCard({ trades, delta }: { trades: Trade[]; delta?: ReactNode }) {
  const { d, top } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of trades) for (const r of planCheck(t).reasons) counts.set(r, (counts.get(r) ?? 0) + 1);
    return { d: adherenceDetail(trades), top: [...counts.entries()].sort((a, b) => b[1] - a[1])[0] };
  }, [trades]);
  const off = d.judged - d.followed;
  const waiting = `${d.pending} imported trade${d.pending === 1 ? "" : "s"} not reviewed yet`;

  return (
    <Card className="p-4">
      <SectionTitle tight>Plan followed</SectionTitle>
      {d.judged === 0 ? (
        <p className="text-[13px] text-sub">{d.pending ? <>{waiting}. <Link href="/journal?review=1" className={link}>Review them</Link> to see how often you follow your plan.</> : "No trades in this range."}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">{Math.round(d.pct)}%</span>
              <span className="text-[12px] text-mute">of {d.judged} trade{d.judged === 1 ? "" : "s"}</span>
              {delta}
            </div>
            <p className="text-[12px] font-medium text-sub">{top ? <>Broken most often: <span className="text-ink">{top[0]}</span>, {top[1]} trade{top[1] === 1 ? "" : "s"}</> : "Every trade followed your plan."}</p>
          </div>
          <div className="mt-3 flex h-4 gap-1" role="img" aria-label={`${d.followed} trades on plan, ${off} off plan`}>
            {d.followed > 0 && <div className="rounded-md bg-accent transition-[width] duration-500" style={{ width: `${d.pct}%` }} />}
            {off > 0 && <div className="flex-1 rounded-md bg-edge" />}
          </div>
          <div className="mt-2 flex justify-between gap-4 text-[12px] text-mute">
            <span>{d.followed} on plan</span>
            <span>{off} off plan</span>
          </div>
          {d.pending > 0 && <p className="mt-2.5 border-t border-edge pt-2.5 text-[12px] text-mute">{waiting}, so not counted. <Link href="/journal?review=1" className={link}>Review now</Link></p>}
        </>
      )}
    </Card>
  );
}
