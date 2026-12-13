"use client";

import { useMemo } from "react";
import { Trade } from "@/lib/types";
import { runAfterStop, runAfterTarget, runBeforeStop } from "@/lib/runs";
import { fmtR } from "@/lib/metrics";
import { Card, SectionTitle, Stat } from "@/components/ui/primitives";
import { BarRow } from "@/components/charts/EquityCurve";

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : "—");
const SMALL = 10;

function Coverage({ n, of, what }: { n: number; of: number; what: string }) {
  return (
    <p className="mt-3 text-[11px] text-mute">
      Based on {n} of your {of} {what} with this logged.
      {n < SMALL && " Too few to rely on yet — keep filling it in on the trade form (Result step)."}
    </p>
  );
}

/**
 * How far trades ran either side of the exit: losers that were in profit
 * before the stop, and winners that kept going after the target.
 */
export function RunsPanel({ trades }: { trades: Trade[] }) {
  const before = useMemo(() => runBeforeStop(trades), [trades]);
  const after = useMemo(() => runAfterTarget(trades), [trades]);
  const afterStop = useMemo(() => runAfterStop(trades), [trades]);

  if (before.withData === 0 && after.withData === 0 && afterStop.withData === 0) {
    return (
      <Card>
        <SectionTitle>How far trades ran</SectionTitle>
        <p className="py-6 text-center text-sm text-mute">
          Nothing logged yet. In the trade form&apos;s Result step, fill in how far a trade ran for you before the stop, and how far it went after your target.
          <br />
          This then shows whether your stops are too tight or your targets too close.
        </p>
      </Card>
    );
  }

  const maxB = Math.max(1, ...before.buckets.map((b) => b.count));
  const maxA = Math.max(1, ...after.buckets.map((b) => b.count));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Losers up +1R first"
          value={before.withData ? pct(before.reached1R, before.withData) : "—"}
          hint={before.withData ? `${before.reached1R} of ${before.withData} stop-outs` : "not logged yet"}
        />
        <Stat
          label="Typical run before stop"
          value={before.medianRun !== undefined ? fmtR(before.medianRun) : "—"}
          hint="median, in your favour"
        />
        <Stat
          label="Winners that ran 1R+ further"
          value={after.withData ? pct(after.extra1R, after.withData) : "—"}
          hint={after.withData ? `${after.extra1R} of ${after.withData} winners` : "not logged yet"}
        />
        <Stat
          label="Stopped, then hit target"
          value={afterStop.withData ? String(afterStop.hitTarget) : "—"}
          hint={afterStop.withData ? `of ${afterStop.withData} stop-outs logged` : "not logged yet"}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle>Before the stop: how far losers ran for you</SectionTitle>
          {before.withData === 0 ? (
            <p className="py-4 text-sm text-mute">No stop-outs logged yet.</p>
          ) : (
            <>
              {before.buckets.map((b) => (
                <BarRow key={b.label} label={b.label} value={b.count} max={maxB} display={`${b.count} · ${pct(b.count, before.withData)}`} color="rgb(var(--neg))" />
              ))}
              <p className="mt-3 text-sm text-sub">
                {before.reached1R > 0
                  ? `${before.reached1R} loser${before.reached1R === 1 ? " was" : "s were"} up +1R or more before stopping you out. A breakeven stop at +1R would have turned ${before.reached1R === 1 ? "it" : "them"} into scratches.`
                  : "None of your logged losers got to +1R first, so a breakeven stop wouldn't have saved them."}
                {before.nearTarget > 0 && ` ${before.nearTarget} came within 20% of the target before reversing.`}
              </p>
            </>
          )}
          <Coverage n={before.withData} of={before.losers} what="losing trades" />
        </Card>

        <Card>
          <SectionTitle>After the target: how far winners kept going</SectionTitle>
          {after.withData === 0 ? (
            <p className="py-4 text-sm text-mute">No winners logged yet.</p>
          ) : (
            <>
              {after.buckets.map((b) => (
                <BarRow key={b.label} label={b.label} value={b.count} max={maxA} display={`${b.count} · ${pct(b.count, after.withData)}`} color="rgb(var(--pos))" />
              ))}
              <p className="mt-3 text-sm text-sub">
                {after.medianExtra !== undefined && after.medianExtra >= 1
                  ? `Price typically ran another ${fmtR(after.medianExtra)} after you closed. ${pct(after.extra2R, after.withData)} of winners went 2R+ further — worth testing a runner or a trailing stop on part of the position.`
                  : after.extra1R / Math.max(1, after.withData) >= 0.4
                    ? `${pct(after.extra1R, after.withData)} of winners went at least 1R further than your exit. Leaving a small runner could pay.`
                    : "Most winners turned close to your exit, so your targets look about right."}
              </p>
            </>
          )}
          <Coverage n={after.withData} of={after.winners} what="winning trades" />
        </Card>
      </div>

      {afterStop.withData > 0 && (
        <Card>
          <SectionTitle>After the stop: did it go your way anyway?</SectionTitle>
          <p className="text-sm text-sub">
            {afterStop.hitTarget > 0
              ? `${afterStop.hitTarget} of ${afterStop.withData} stop-outs went on to hit your target after stopping you out${afterStop.reversed1R > afterStop.hitTarget ? `, and ${afterStop.reversed1R} reached at least +1R` : ""}. Your idea was right and the stop was too tight, so look at where you place it on those setups.`
              : afterStop.reversed1R > 0
                ? `${afterStop.reversed1R} of ${afterStop.withData} stop-outs later reached +1R in your direction, but none got to the target. Stops look about right.`
                : `None of your ${afterStop.withData} logged stop-outs turned back your way. When you're stopped, you were wrong, which is what a stop should do.`}
          </p>
          <Coverage n={afterStop.withData} of={afterStop.losers} what="losing trades" />
        </Card>
      )}
    </div>
  );
}
