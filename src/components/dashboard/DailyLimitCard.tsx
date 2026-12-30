"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Card, NumberInput, SectionTitle, Select } from "@/components/ui/primitives";
import { DailyRoom, dailyLimitOf, dailyRoom, isTradable } from "@/lib/dailyLimit";
import { fmtMoney } from "@/lib/metrics";
import type { Account } from "@/lib/types";
import { useApp } from "@/stores/useApp";

/** The current day, kept fresh so a page left open overnight starts the new day at zero. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow((was) => { const n = new Date(); return n.toDateString() === was.toDateString() ? was : n; }), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function LimitBar({ room }: { room: DailyRoom }) {
  const { usedPct, ownStop, limit, level, account, left } = room;
  return (
    <div className="relative h-4" role="img" aria-label={`${account.name}: ${fmtMoney(left, account.currency)} left of ${fmtMoney(limit, account.currency)}`}>
      <div className="flex h-full gap-1">
        {usedPct > 0 && <div className={`rounded-md transition-[width] duration-500 ${level === "over" ? "bg-neg" : "bg-[#efad45]"}`} style={{ width: `${Math.max(usedPct, 2)}%` }} />}
        {usedPct < 100 && <div className="flex-1 rounded-md bg-edge" />}
      </div>
      {ownStop !== undefined && <span className="absolute -inset-y-1 w-0.5 rounded-full bg-ink" style={{ left: `${(ownStop / limit) * 100}%` }} aria-hidden="true" />}
    </div>
  );
}

/** One plain sentence about what the next trade can do to the day. */
function advice({ level, lost, ownStop, usualRisk, lossesLeft, account }: DailyRoom): { text: string; cls: string } | null {
  if (level === "over") return { text: "Daily limit reached. No more trades today.", cls: "text-neg" };
  if (ownStop !== undefined && lost >= ownStop) return { text: `Your own daily stop of ${fmtMoney(ownStop, account.currency)} is hit. Done for today.`, cls: "text-warn" };
  if (usualRisk === undefined || lossesLeft === undefined) return null;
  const risk = fmtMoney(usualRisk, account.currency);
  if (lossesLeft === 0) return { text: `One loss at your usual ${risk} would break the limit.`, cls: "text-warn" };
  return { text: `Room for ${lossesLeft} more ${lossesLeft === 1 ? "loss" : "losses"} at your usual ${risk} risk.`, cls: "text-sub" };
}

/** Sets a limit without leaving the dashboard, for the accounts that have none. */
function SetLimit({ accounts }: { accounts: Account[] }) {
  const updateAccount = useApp((s) => s.updateAccount);
  const [id, setId] = useState(accounts[0].id);
  const [value, setValue] = useState<number>();
  const account = accounts.find((a) => a.id === id) ?? accounts[0];
  const ok = value !== undefined && value > 0;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) updateAccount({ ...account, dailyLossLimit: value }); }}>
      <p className="max-w-[52ch] text-[13px] text-sub">Set the most you allow yourself to lose in one day. This card then shows what is left before every trade.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {accounts.length > 1
          ? <div className="w-full sm:w-44"><Select aria-label="Account" value={account.id} onChange={(e) => setId(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></div>
          : <span className="text-[13px] font-medium text-ink">{account.name}</span>}
        <label className="w-36"><span className="sr-only">Daily loss limit in {account.currency}</span><NumberInput value={value} onChange={setValue} placeholder={`Limit in ${account.currency}`} /></label>
        <Button type="submit" disabled={!ok}>Set limit</Button>
      </div>
    </form>
  );
}

const link = "font-medium text-accent hover:underline";

/** What you can still lose today before the daily limit, for the accounts in view. The tightest one leads. */
export function DailyLimitCard() {
  const accounts = useApp((s) => s.accounts);
  const trades = useApp((s) => s.trades);
  const selected = useApp((s) => s.selectedAccountId);
  const now = useNow();

  const one = accounts.find((a) => a.id === selected);
  const inView = (one ? [one] : accounts).filter(isTradable);
  const rooms = inView
    .map((a) => dailyRoom(a, trades, now))
    .filter((r): r is DailyRoom => r !== null)
    .sort((a, b) => b.usedPct - a.usedPct || (a.lossesLeft ?? Infinity) - (b.lossesLeft ?? Infinity) || a.limit - b.limit);
  const without = inView.filter((a) => !dailyLimitOf(a));
  const lead = rooms[0];

  if (!lead) {
    return (
      <Card className="p-4">
        <SectionTitle tight>Loss left today</SectionTitle>
        {without.length ? <SetLimit key={selected} accounts={without} /> : (
          <p className="text-[13px] text-sub">
            {one ? "This account isn't being traded, so there is no day to protect." : "No active account to protect yet."} <Link href="/accounts" className={link}>Go to accounts</Link>
          </p>
        )}
      </Card>
    );
  }

  const ccy = lead.account.currency;
  const note = advice(lead);
  const others = rooms.slice(1);
  const today = lead.trades === 0 ? "No trades closed today"
    : `${lead.result < 0 ? `${fmtMoney(lead.lost, ccy)} lost today` : lead.result > 0 ? `${fmtMoney(lead.result, ccy)} up today` : "Even today"}, ${lead.trades} closed trade${lead.trades === 1 ? "" : "s"}`;
  return (
    <Card className="p-4">
      <SectionTitle tight action={inView.length > 1 && <span className="truncate text-[12px] text-mute">{lead.account.name}</span>}>Loss left today</SectionTitle>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-2">
          <span className={`font-mono text-[28px] font-semibold leading-none tracking-[-0.03em] ${lead.level === "over" ? "text-neg" : "text-ink"}`}>{fmtMoney(lead.left, ccy)}</span>
          <span className="text-[12px] text-mute">of {fmtMoney(lead.limit, ccy)}</span>
        </div>
        {note && <p className={`text-[12px] font-medium ${note.cls}`}>{note.text}</p>}
      </div>
      <div className="mt-3"><LimitBar room={lead} /></div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[12px] text-mute">
        <span title="Open trades are not counted until they close.">{today}</span>
        {lead.ownStop !== undefined && <span>Line marks your own stop, {fmtMoney(lead.ownStop, ccy)}</span>}
      </div>
      {(others.length > 0 || without.length > 0) && (
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 border-t border-edge pt-2.5 text-[12px] text-mute">
          {others.slice(0, 3).map((r) => (
            <span key={r.account.id}>{r.account.name} <b className={`font-mono font-semibold ${r.level === "over" ? "text-neg" : r.level === "warn" ? "text-warn" : "text-ink"}`}>{fmtMoney(r.left, r.account.currency)}</b> left</span>
          ))}
          {others.length > 3 && <span>{others.length - 3} more with at least as much room</span>}
          {without.length > 0 && <span>{without.length === 1 ? `${without[0].name} has` : `${without.length} accounts have`} no limit. <Link href="/accounts" className={link}>Set it</Link></span>}
        </div>
      )}
    </Card>
  );
}
