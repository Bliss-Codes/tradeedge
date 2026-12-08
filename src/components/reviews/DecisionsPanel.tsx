"use client";

import { useMemo, useState } from "react";
import { useApp, useVisibleTrades } from "@/stores/useApp";
import { Trade } from "@/lib/types";
import { isoWeekKey, planCheck, PLAN_BREAKS } from "@/lib/metrics";
import { Card, EmptyState, SectionTitle, Tabs } from "@/components/ui/primitives";
import { Gauge, Donut } from "@/components/charts/Primitives";

/**
 * The anti-ledger view. Everything else in the app shows outcomes (P&L, R).
 * This screen deliberately HIDES money and shows only the decision: did each
 * trade have a thesis, did you follow your plan, and — the point — what mistake
 * keeps repeating. Reviewing decisions is what changes a trader; reviewing
 * P&L just rides the rollercoaster.
 */

type Adherence = "clean" | "loose" | "broken" | "pending";

/**
 * Severity view on top of the shared planCheck rule — never a second rule.
 * "Slipped" is still off-plan (it counts against adherence); it just marks a
 * single, smaller break as opposed to no thesis, abandoning the plan, or several breaks.
 */
function adherenceOf(t: Trade): Adherence {
  const c = planCheck(t);
  if (c.status === "unknown") return "pending";
  if (c.status === "followed") return "clean";
  const major = c.reasons.includes(PLAN_BREAKS.noThesis) || c.reasons.includes(PLAN_BREAKS.deviated);
  return major || c.reasons.length > 1 ? "broken" : "loose";
}

const ADH_TONE: Record<Adherence, { label: string; dot: string; text: string }> = {
  clean: { label: "Followed plan", dot: "bg-pos", text: "text-pos" },
  loose: { label: "Slipped", dot: "bg-warn", text: "text-warn" },
  broken: { label: "Broke plan", dot: "bg-neg", text: "text-neg" },
  pending: { label: "Awaiting review", dot: "bg-mute", text: "text-mute" },
};

/** Tally the mistakes so the repeating one is unmissable. */
function repeatingMistakes(trades: Trade[]): { label: string; count: number }[] {
  const tally = new Map<string, number>();
  for (const t of trades) for (const r of planCheck(t).reasons) tally.set(r, (tally.get(r) ?? 0) + 1);
  return [...tally.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
}

export function DecisionsPanel() {
  const allLive = useVisibleTrades();
  const [scope, setScope] = useState("This week");

  const weeks = useMemo(() => {
    const now = new Date();
    const thisWeek = isoWeekKey(now);
    const lastWeek = isoWeekKey(new Date(now.getTime() - 7 * 86400000));
    return { thisWeek, lastWeek };
  }, []);

  const trades = useMemo(() => {
    const sorted = [...allLive].sort((a, b) => b.date.localeCompare(a.date));
    if (scope === "This week") return sorted.filter((t) => isoWeekKey(new Date(t.date)) === weeks.thisWeek);
    if (scope === "Last week") return sorted.filter((t) => isoWeekKey(new Date(t.date)) === weeks.lastWeek);
    return sorted.slice(0, 20); // "Last 20"
  }, [allLive, scope, weeks]);

  const mistakes = useMemo(() => repeatingMistakes(trades), [trades]);
  const counts = useMemo(() => {
    const c = { clean: 0, loose: 0, broken: 0, pending: 0 };
    for (const t of trades) c[adherenceOf(t)]++;
    return c;
  }, [trades]);
  const judged = trades.length - counts.pending;
  const adherenceRate = judged ? Math.round((counts.clean / judged) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs tabs={["This week", "Last week", "Last 20"]} active={scope} onChange={setScope} />
        <div className="text-xs text-mute">Money is hidden here on purpose — this is about the decision, not the result.</div>
      </div>

      {trades.length === 0 ? (
        <EmptyState title="No trades in this window" body="Log some trades, then come here to review the decisions behind them — not the P&L." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card>
              <div className="text-xs font-medium uppercase tracking-wider text-mute">Adherence</div>
              <div className="mt-1 flex justify-center">
                <Gauge value={adherenceRate} target={90} label="target 90%" />
              </div>
              <Donut
                size={92}
                thickness={12}
                slices={[
                  { label: "Followed plan", value: counts.clean, color: "rgb(var(--pos))" },
                  { label: "Slipped", value: counts.loose, color: "rgb(var(--warn))" },
                  { label: "Broke plan", value: counts.broken, color: "rgb(var(--neg))" },
                  ...(counts.pending ? [{ label: "Awaiting review", value: counts.pending, color: "rgb(var(--mute))" }] : []),
                ]}
              />
              <p className="mt-3 text-[11px] text-mute">
                A disciplined loss still counts as followed.
                {counts.pending > 0 && ` ${counts.pending} imported trade${counts.pending === 1 ? "" : "s"} awaiting review ${counts.pending === 1 ? "isn't" : "aren't"} counted yet.`}
              </p>
            </Card>

            <Card className="sm:col-span-2">
              <SectionTitle>Your repeating mistake</SectionTitle>
              {mistakes.length === 0 ? (
                <p className="text-sm text-pos">Nothing broken this window. Every trade had a thesis and held its rules — this is the version of you that wins.</p>
              ) : (
                <div className="space-y-2">
                  {mistakes.slice(0, 4).map((m, i) => (
                    <div key={m.label} className="flex items-center gap-3">
                      <div className="w-6 text-center font-mono text-xs text-mute">{m.count}×</div>
                      <div className={`flex-1 text-sm ${i === 0 ? "font-semibold text-neg" : "text-sub"}`}>{m.label}</div>
                      {i === 0 && <span className="rounded-full bg-neg/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-neg">fix this</span>}
                    </div>
                  ))}
                  <p className="mt-2 border-t border-edge pt-2 text-[11px] text-mute">
                    The top row is the one thing to eliminate next week. One fix beats ten resolutions.
                  </p>
                </div>
              )}
            </Card>
          </div>

          <Card>
            <SectionTitle action={<span className="text-xs text-mute">{trades.length} decision{trades.length === 1 ? "" : "s"}</span>}>
              The decisions
            </SectionTitle>
            <div className="space-y-2">
              {trades.map((t) => {
                const a = adherenceOf(t);
                const tone = ADH_TONE[a];
                const thesis = (t.thesis ?? "").trim();
                return (
                  <div key={t.id} className="flex items-start gap-3 rounded-xl border border-edge bg-surface/40 px-4 py-3">
                    <div className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${tone.dot}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-mute">
                        <span className="font-mono">{new Date(t.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                        <span className="font-medium text-sub">{t.pair}</span>
                        <span>{t.direction}</span>
                        <span>·</span>
                        <span>{t.session}</span>
                        <span className={`ml-auto font-medium ${tone.text}`}>{tone.label}</span>
                      </div>
                      <div className={`mt-1 text-sm ${thesis ? "text-ink" : "text-neg italic"}`}>
                        {thesis || "No thesis logged — this is a gamble, not a setup."}
                      </div>
                      {t.violations.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {t.violations.map((v) => (
                            <span key={v} className="rounded-full bg-neg/10 px-2 py-0.5 text-[10px] text-neg">{v}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
