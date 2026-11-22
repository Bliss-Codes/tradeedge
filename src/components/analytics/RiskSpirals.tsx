"use client";

import { useMemo } from "react";
import type { Account, Trade } from "@/lib/types";
import { Card, SectionTitle } from "@/components/ui/primitives";
import { detectRiskFlags, summarizeRisk, RISK_INFO } from "@/lib/risk";
import { fmtMoney, fmtPct, fmtR, signColor } from "@/lib/metrics";

export function RiskSpirals({ trades, accounts, currency }: { trades: Trade[]; accounts: Account[]; currency: string }) {
  const { flags, sum, recent } = useMemo(() => {
    const flags = detectRiskFlags(trades, accounts);
    const sum = summarizeRisk(trades, flags);
    const byId = new Map(trades.map((t) => [t.id, t]));
    const recent = [...flags]
      .map((f) => ({ f, t: byId.get(f.tradeId) }))
      .filter((x): x is { f: typeof flags[number]; t: Trade } => Boolean(x.t))
      .sort((a, b) => b.t.date.localeCompare(a.t.date))
      .slice(0, 25);
    return { flags, sum, recent };
  }, [trades, accounts]);

  if (!sum.total) return <Card><p className="text-sm text-mute">No live trades in this view yet.</p></Card>;
  if (!flags.length) return (
    <Card>
      <SectionTitle>Risk spirals</SectionTitle>
      <p className="text-sm text-mute">Nothing flagged across {sum.total} trades. This tab looks at timing, size and stops, so it gets sharper once you import MT5 history (real lots, stops and times).</p>
    </Card>
  );

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>What your risky moments cost</SectionTitle>
        <p className="text-sm text-sub">
          {sum.flaggedCount} of {sum.total} trades happened inside one of these patterns. They won {fmtPct(sum.flagged.winRate)} of the time{sum.flaggedKnownR ? <>, averaging <span className={signColor(sum.flagged.avgRR)}>{fmtR(sum.flagged.avgRR)}</span> per trade</> : " (R is unknown for these: no stop loss)"},
          versus {fmtPct(sum.clean.winRate)}{sum.cleanKnownR ? <>, averaging <span className={signColor(sum.clean.avgRR)}>{fmtR(sum.clean.avgRR)}</span></> : ""} for the rest.
        </p>
        <p className="mt-1 text-xs text-mute">Uses every trade in your account selection, one row per account fill, because these habits happen per account. The pill filters above don&apos;t apply here.</p>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {sum.rows.map((r) => (
          <Card key={r.kind}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-ink">{r.label}</div>
                <p className="mt-0.5 text-xs text-mute">{r.desc}</p>
              </div>
              <div className="text-right">
                <div className="font-mono text-xl font-semibold text-ink">{r.trades}</div>
                <div className="text-[10px] uppercase tracking-wide text-mute">trades</div>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div><div className="text-mute">Win rate</div><div className="font-mono text-ink">{fmtPct(r.winRatePct)}</div></div>
              <div><div className="text-mute">Net R</div><div className={`font-mono ${r.knownR ? signColor(r.netR) : "text-mute"}`}>{r.knownR ? fmtR(r.netR) : "n/a"}</div></div>
              <div><div className="text-mute">Net P&amp;L</div><div className={`font-mono ${signColor(r.netPnl)}`}>{fmtMoney(r.netPnl, currency)}</div></div>
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <SectionTitle>Most recent flagged trades</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-mute"><tr><th className="py-2 pr-3">Date</th><th className="pr-3">Pair</th><th className="pr-3">Pattern</th><th className="pr-3">Detail</th><th className="pr-3">R</th></tr></thead>
            <tbody>
              {recent.map(({ f, t }) => (
                <tr key={`${f.tradeId}-${f.kind}`} className="border-t border-edge">
                  <td className="py-2 pr-3 font-mono text-xs">{t.date.slice(0, 16).replace("T", " ")}</td>
                  <td className="pr-3">{t.pair}</td>
                  <td className="pr-3 text-xs">{RISK_INFO[f.kind].label}</td>
                  <td className="pr-3 text-xs text-mute">{f.detail}</td>
                  <td className={`pr-3 font-mono ${t.rrUnknown ? "text-mute" : signColor(t.rr)}`}>{t.rrUnknown ? "n/a" : fmtR(t.rr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
