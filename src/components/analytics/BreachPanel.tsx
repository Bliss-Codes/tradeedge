"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useApp } from "@/stores/useApp";
import { breachSummary } from "@/lib/breach";
import { fmtMoney, signColor } from "@/lib/metrics";
import { Card, SectionTitle, Stat } from "@/components/ui/primitives";
import { BarRow } from "@/components/charts/EquityCurve";

const fmtDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const n1 = (v: number) => (+v.toFixed(1)).toString();

/**
 * Why your prop accounts fail. Always looks at every account, archived ones
 * included: a breached account is usually archived, and the account picker
 * would otherwise hide exactly the data this tab exists for.
 */
export function BreachPanel() {
  const accounts = useApp((s) => s.accounts);
  const trades = useApp((s) => s.trades);
  const s = useMemo(() => breachSummary(accounts, trades), [accounts, trades]);

  if (s.breached === 0) {
    return (
      <Card>
        <SectionTitle>Breached accounts</SectionTitle>
        <div className="py-8 text-center text-sm text-mute">
          No breached accounts{s.propAccounts > 0 ? ` across your ${s.propAccounts} prop account${s.propAccounts === 1 ? "" : "s"}` : ""}.
          <br />
          When a challenge fails, open <Link href="/accounts" className="text-accent hover:underline">Accounts</Link>, use ⋮ → Mark as breached, and this tab
          shows which firm rules and which of your own rules end your accounts.
        </div>
      </Card>
    );
  }

  const topRule = s.rulesBroken[0];
  const topFirm = s.firmRules[0];
  const busier = s.breachDayTrades !== undefined && s.normalDayTrades !== undefined && s.normalDayTrades > 0 ? s.breachDayTrades / s.normalDayTrades : undefined;

  // One plain-language read of the pattern, built only from what's recorded.
  const lines: string[] = [];
  if (topRule) lines.push(`${topRule.key} comes up in ${topRule.count} of your ${s.breached} breach${s.breached === 1 ? "" : "es"}${topRule.count === s.breached && s.breached > 1 ? " — every one" : ""}.`);
  if (topFirm) lines.push(`The firm rule that ends accounts most is ${topFirm.key.toLowerCase()} (${topFirm.count} of ${s.breached}).`);
  if (busier !== undefined && busier >= 1.5) lines.push(`On breach days you took ${n1(s.breachDayTrades!)} trades on average, against ${n1(s.normalDayTrades!)} on a normal day.`);
  if (s.riskMultiple !== undefined && s.riskMultiple >= 1.3) lines.push(`Risk per trade on breach days ran ${n1(s.riskMultiple)}× your usual size.`);
  if (lines.length === 0) lines.push("No clear pattern yet. Record the firm rule and the rules you broke on each breach to find one.");

  const maxFirm = Math.max(1, ...s.firmRules.map((r) => r.count));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Breached" value={`${s.breached}`} hint={`of ${s.propAccounts} prop account${s.propAccounts === 1 ? "" : "s"}`} />
        <Stat
          label="Average lifespan"
          value={s.avgDaysLasted !== undefined ? `${Math.round(s.avgDaysLasted)} days` : "—"}
          hint={s.avgTradesTaken !== undefined ? `${Math.round(s.avgTradesTaken)} trades before breach` : undefined}
        />
        <Stat
          label="Trades on breach day"
          value={s.breachDayTrades !== undefined ? n1(s.breachDayTrades) : "—"}
          hint={s.normalDayTrades !== undefined ? `vs ${n1(s.normalDayTrades)} on a normal day` : "no normal days to compare"}
        />
        <Stat
          label="Risk on breach day"
          value={s.riskMultiple !== undefined ? `${n1(s.riskMultiple)}×` : "—"}
          hint={s.riskMultiple !== undefined ? "your usual risk per trade" : "log risk on trades to compare"}
        />
      </div>

      <Card>
        <SectionTitle>What your breaches have in common</SectionTitle>
        <ul className="space-y-1.5 text-sm text-sub">
          {lines.map((l) => (
            <li key={l} className="flex gap-2"><span className="text-neg">•</span><span>{l}</span></li>
          ))}
        </ul>
        {s.breached < 3 && (
          <p className="mt-3 text-[11px] text-mute">Only {s.breached} breach{s.breached === 1 ? "" : "es"} so far — treat this as a lead, not a verdict.</p>
        )}
        {s.incomplete > 0 && (
          <p className="mt-2 text-[11px] text-warn">
            {s.incomplete} breach{s.incomplete === 1 ? " has" : "es have"} no reason recorded. Add it from <Link href="/accounts" className="underline">Accounts</Link> → Breach details.
          </p>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle>Your rules broken before a breach</SectionTitle>
          {s.rulesBroken.length === 0 ? (
            <p className="py-4 text-sm text-mute">None recorded yet.</p>
          ) : (
            s.rulesBroken.map((r) => (
              <BarRow key={r.key} label={r.key} value={r.share} max={1} display={`${r.count} of ${s.breached}`} color="rgb(var(--warn))" />
            ))
          )}
          <p className="mt-3 text-[11px] text-mute">Share of breached accounts where you broke this rule on the way down.</p>
        </Card>
        <Card>
          <SectionTitle>Firm rules that ended accounts</SectionTitle>
          {s.firmRules.length === 0 ? (
            <p className="py-4 text-sm text-mute">None recorded yet.</p>
          ) : (
            s.firmRules.map((r) => (
              <BarRow key={r.key} label={r.key} value={r.count} max={maxFirm} display={`${r.count}`} color="rgb(var(--neg))" />
            ))
          )}
        </Card>
      </div>

      <Card className="p-0">
        <div className="px-5 pt-5"><SectionTitle>Every breach</SectionTitle></div>
        <div className="overflow-x-auto px-5 pb-4">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-mute">
              <tr>
                <th className="py-2 pr-3">Account</th>
                <th className="pr-3">Breached</th>
                <th className="pr-3">Lasted</th>
                <th className="pr-3">P&amp;L</th>
                <th className="pr-3">Breach day</th>
                <th className="pr-3">Firm rule</th>
                <th className="pr-3">You broke</th>
              </tr>
            </thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={r.account.id} className="border-t border-edge align-top">
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-ink">{r.account.name}</div>
                    {r.breach.note && <div className="mt-0.5 max-w-[260px] text-xs text-mute" title={r.breach.note}>{r.breach.note.length > 90 ? r.breach.note.slice(0, 90) + "…" : r.breach.note}</div>}
                  </td>
                  <td className="pr-3 pt-2.5 text-sub">{fmtDay(r.breach.date)}</td>
                  <td className="pr-3 pt-2.5 text-sub">{r.daysLasted !== undefined ? `${r.daysLasted}d` : "—"} · {r.tradesTaken} trades</td>
                  <td className={`pr-3 pt-2.5 font-mono ${signColor(r.netPnl)}`}>{fmtMoney(r.netPnl, r.account.currency)}</td>
                  <td className="pr-3 pt-2.5 text-sub">
                    {r.day ? (
                      <>
                        {r.day.trades.length} trades, <span className={`font-mono ${signColor(r.day.pnl)}`}>{fmtMoney(r.day.pnl, r.account.currency)}</span>
                      </>
                    ) : "—"}
                  </td>
                  <td className="pr-3 pt-2.5 text-neg">{r.breach.firmRules.join(", ") || <span className="text-mute">—</span>}</td>
                  <td className="pr-3 pt-2.5 text-warn">{r.breach.rulesBroken.join(", ") || <span className="text-mute">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
