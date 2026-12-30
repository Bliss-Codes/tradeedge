"use client";

import { Insight } from "@/lib/insights";
import { Card, IconChip, SectionTitle } from "@/components/ui/primitives";

const toneStyle: Record<Insight["tone"], { chip: "pos" | "neg" | "warn"; icon: string; label: string; labelCls: string }> = {
  good: { chip: "pos", icon: "M3 17l6-6 4 4 8-8 M15 7h6v6", label: "Strength", labelCls: "text-pos" },
  bad: { chip: "neg", icon: "M3 7l6 6 4-4 8 8 M15 17h6v-6", label: "Leak", labelCls: "text-neg" },
  watch: { chip: "warn", icon: "M12 8v5 M12 16.5v.01 M10.3 3.9L2.4 17.6A2 2 0 004.1 20.6h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z", label: "Watch", labelCls: "text-warn" },
};

export function InsightsPanel({ insights }: { insights: Insight[] }) {
  if (insights.length === 0) {
    return (
      <Card className="p-4">
        <SectionTitle tight>What your data says</SectionTitle>
        <p className="text-sm text-mute">
          Log around five trades — with grades, stops, and targets — and TradeEdge will start telling you what to trade more, what to cut, and where your biggest leak is.
        </p>
      </Card>
    );
  }
  return (
    <Card className="p-4">
      <SectionTitle tight>What your data says</SectionTitle>
      <div className="space-y-2">
        {insights.map((ins, i) => {
          const s = toneStyle[ins.tone];
          return (
            <div key={i} className="flex gap-3 rounded-xl bg-surface px-3 py-2.5">
              <IconChip d={s.icon} tone={s.chip} size={30} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${s.labelCls}`}>{s.label}</span>
                  <span className="text-[13px] font-medium text-ink">{ins.title}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${ins.confidence === "confirmed" ? "bg-pos/10 text-pos" : "bg-edge text-mute"}`}
                    title={ins.confidence === "confirmed" ? "Enough trades, and the result holds even at the cautious end of its range." : "Not enough trades yet to rule out chance."}
                  >
                    {ins.confidence === "confirmed" ? "Confirmed" : "Early signal"} · {ins.sample} trades
                  </span>
                </div>
                <p className="mt-0.5 text-[13px] leading-snug text-mute">{ins.detail}</p>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2.5 text-[11px] leading-snug text-mute">Findings are drawn from your own history and need at least five trades to appear. &ldquo;Confirmed&rdquo; needs 20+ trades and a result that holds even at the cautious end of its range; anything less is an early signal. They describe what has happened, not what will.</p>
    </Card>
  );
}
