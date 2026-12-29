"use client";

import { useMemo } from "react";
import { Trade } from "@/lib/types";
import { statsByGroup, computeStats, fmtMoney, fmtPct, signColor } from "@/lib/metrics";
import { Card, SectionTitle, Stat } from "@/components/ui/primitives";
import { GroupTable } from "@/components/ui/GroupTable";
import { BarRow } from "@/components/charts/EquityCurve";
import { DivergingBars, Donut } from "@/components/charts/Primitives";

const CALM = ["Focused", "Neutral"];
const REACTIVE = ["Fear", "FOMO", "Revenge", "Frustrated"];

/**
 * How your state of mind at entry relates to results. Lives under
 * Analytics → Behavior (it used to be its own Psychology page).
 */
export function PsychologyPanel({ trades, currency }: { trades: Trade[]; currency: string }) {
  const rows = useMemo(() => statsByGroup(trades, (t) => t.emotionBefore), [trades]);
  const tagged = trades.filter((t) => t.emotionBefore);
  const calm = useMemo(() => computeStats(trades.filter((t) => t.emotionBefore && CALM.includes(t.emotionBefore))), [trades]);
  const reactive = useMemo(() => computeStats(trades.filter((t) => t.emotionBefore && REACTIVE.includes(t.emotionBefore))), [trades]);

  if (tagged.length === 0) {
    return (
      <Card>
        <SectionTitle>Emotion at entry</SectionTitle>
        <div className="py-8 text-center text-sm text-mute">
          No emotions logged yet. Pick how you feel in the trade form&apos;s thesis box, and this shows which states make you money.
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Stat label="Trades with emotion logged" value={String(tagged.length)} hint={`of ${trades.length} total`} />
        <Card>
          <div className="text-xs font-medium uppercase tracking-wider text-mute">Calm (Neutral / Focused)</div>
          <div className={`mt-2 font-mono text-xl font-semibold ${signColor(calm.netPnl)}`}>{fmtMoney(calm.netPnl, currency)}</div>
          <div className="mt-1 text-xs text-mute">{calm.total} trades · {fmtPct(calm.winRate)} WR · {calm.avgRR.toFixed(2)}R avg</div>
        </Card>
        <Card>
          <div className="text-xs font-medium uppercase tracking-wider text-mute">Reactive (Fear / FOMO / Revenge / Frustrated)</div>
          <div className={`mt-2 font-mono text-xl font-semibold ${signColor(reactive.netPnl)}`}>{fmtMoney(reactive.netPnl, currency)}</div>
          <div className="mt-1 text-xs text-mute">{reactive.total} trades · {fmtPct(reactive.winRate)} WR · {reactive.avgRR.toFixed(2)}R avg</div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle>Calm vs reactive</SectionTitle>
          <DivergingBars
            rows={[
              { label: "Calm states", value: calm.netPnl, sub: `${calm.total} trades` },
              { label: "Reactive states", value: reactive.netPnl, sub: `${reactive.total} trades` },
            ]}
            format={(v) => fmtMoney(v, currency)}
          />
          <p className="mt-3 text-[11px] text-mute">
            {reactive.netPnl < 0 && calm.netPnl > 0
              ? "Your calm trades pay for your reactive ones. Removing the reactive column is a pay rise."
              : "Keep logging how you feel on entry to see which states actually make you money."}
          </p>
        </Card>
        <Card>
          <SectionTitle>State mix</SectionTitle>
          <Donut
            slices={[
              { label: "Calm (Neutral / Focused)", value: calm.total, color: "rgb(var(--pos))" },
              { label: "Reactive (Fear / FOMO / Revenge)", value: reactive.total, color: "rgb(var(--neg))" },
              { label: "Not logged", value: Math.max(0, trades.length - tagged.length), color: "rgb(var(--surface))" },
            ]}
            center={{ value: `${Math.round((calm.total / Math.max(1, calm.total + reactive.total)) * 100)}%`, label: "calm" }}
          />
        </Card>
      </div>

      <Card>
        <SectionTitle>Performance by emotion at entry</SectionTitle>
        <GroupTable rows={rows} keyLabel="Emotion" currency={currency} />
        <div className="mt-4">
          {rows.map((r) => (
            <BarRow
              key={r.key}
              label={r.key}
              value={Math.abs(r.stats.netPnl)}
              max={Math.max(...rows.map((x) => Math.abs(x.stats.netPnl)), 1)}
              display={fmtMoney(r.stats.netPnl, currency)}
              color={r.stats.netPnl >= 0 ? "rgb(var(--pos))" : "rgb(var(--neg))"}
            />
          ))}
        </div>
      </Card>
    </div>
  );
}
