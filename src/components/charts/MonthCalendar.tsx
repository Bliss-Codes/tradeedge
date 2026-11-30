"use client";

import { useMemo, useState } from "react";
import { Trade, DayReview } from "@/lib/types";
import { computeStats, fmtPct, fmtMoney, signColor } from "@/lib/metrics";
import { Button, Card, Modal, OutcomePill, SectionTitle } from "@/components/ui/primitives";

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function MonthCalendar({
  trades,
  reviews,
  onSelectTrade,
  currency = "USD",
}: {
  trades: Trade[];
  reviews: DayReview[];
  onSelectTrade: (t: Trade) => void;
  currency?: string;
}) {
  const [cursor, setCursor] = useState(() => new Date());
  const [openDay, setOpenDay] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, Trade[]>();
    for (const t of trades) {
      const k = dayKey(new Date(t.date));
      const arr = map.get(k) ?? [];
      arr.push(t);
      map.set(k, arr);
    }
    return map;
  }, [trades]);

  const reviewedDays = useMemo(() => new Set(reviews.map((r) => r.date)), [reviews]);

  const monthTrades = useMemo(
    () => trades.filter((t) => { const d = new Date(t.date); return d.getMonth() === cursor.getMonth() && d.getFullYear() === cursor.getFullYear(); }),
    [trades, cursor]
  );
  const monthStats = computeStats(monthTrades);

  const cells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = new Date(first);
    start.setDate(start.getDate() - ((first.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  const move = (delta: number) => {
    const d = new Date(cursor);
    d.setMonth(d.getMonth() + delta);
    setCursor(d);
  };

  const openDayTrades = openDay ? byDay.get(openDay) ?? [] : [];

  // Monday-first weeks with a summary card at the end of each row.
  const weeks = Array.from({ length: 6 }, (_, w) => cells.slice(w * 7, w * 7 + 7)).filter((wk) => wk.some((d) => d.getMonth() === cursor.getMonth()));
  const todayKey = dayKey(new Date());
  const monthDays = new Set(monthTrades.map((t) => dayKey(new Date(t.date)))).size;

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button onClick={() => move(-1)} aria-label="Previous month" className="rounded-lg p-1.5 text-mute hover:bg-hover hover:text-ink">‹</button>
          <h2 className="min-w-[132px] text-center text-[14px] font-semibold text-ink">{cursor.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2>
          <button onClick={() => move(1)} aria-label="Next month" className="rounded-lg p-1.5 text-mute hover:bg-hover hover:text-ink">›</button>
          <Button variant="ghost" size="sm" onClick={() => setCursor(new Date())}>This month</Button>
        </div>
        <div className="flex items-center gap-2 text-[12px] text-mute">
          Monthly stats
          <span className={`rounded-md px-2 py-0.5 font-mono font-medium ${monthStats.netPnl >= 0 ? "bg-pos/12 text-pos" : "bg-neg/12 text-neg"}`}>{fmtMoney(monthStats.netPnl, currency)}</span>
          <span className="rounded-md bg-info/12 px-2 py-0.5 font-medium text-info">{monthDays} day{monthDays === 1 ? "" : "s"}</span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[620px]">
          <div className="mb-1.5 grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(92px,1.1fr)] gap-1.5 text-center text-[11px] font-medium text-mute">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="rounded-md border border-edge bg-surface py-1">{d}</div>)}
            <div />
          </div>
          <div className="space-y-1.5">
            {weeks.map((wk, wi) => {
              const wkTrades = wk.flatMap((d) => (d.getMonth() === cursor.getMonth() ? byDay.get(dayKey(d)) ?? [] : []));
              const wkNet = wkTrades.reduce((a, t) => a + t.pnl, 0);
              const wkDays = new Set(wkTrades.map((t) => dayKey(new Date(t.date)))).size;
              return (
                <div key={wi} className="grid grid-cols-[repeat(7,minmax(0,1fr))_minmax(92px,1.1fr)] gap-1.5">
                  {wk.map((d) => {
                    const k = dayKey(d);
                    const dayTrades = byDay.get(k) ?? [];
                    const net = dayTrades.reduce((a, t) => a + t.pnl, 0);
                    const inMonth = d.getMonth() === cursor.getMonth();
                    const isToday = k === todayKey;
                    const reviewed = reviewedDays.has(k);
                    const wins = dayTrades.filter((t) => t.pnl > 0).length;
                    const tone = dayTrades.length === 0 ? "border-edge bg-surface/40" : net > 0 ? "border-pos/40 bg-pos/10" : net < 0 ? "border-neg/40 bg-neg/10" : "border-edge bg-card";
                    return (
                      <button
                        key={k}
                        onClick={() => dayTrades.length && setOpenDay(k)}
                        aria-label={`${d.toDateString()}${dayTrades.length ? `, ${dayTrades.length} trades, ${fmtMoney(net, currency)}` : ", no trades"}`}
                        className={`relative flex min-h-[84px] flex-col rounded-[10px] border p-2 text-left transition-colors ${tone} ${dayTrades.length ? "cursor-pointer hover:border-accent/60" : "cursor-default"} ${isToday ? "ring-1 ring-accent/60" : ""} ${inMonth ? "" : "opacity-30"}`}
                      >
                        <div className="flex items-center justify-between">
                          {reviewed ? <span className="h-1.5 w-1.5 rounded-full bg-accent" title="Reviewed" /> : <span />}
                          <span className={`text-[11px] font-medium ${isToday ? "text-accent" : "text-mute"}`}>{d.getDate()}</span>
                        </div>
                        {dayTrades.length > 0 && (
                          <div className="mt-auto text-center">
                            <div className={`font-mono text-[13px] font-semibold leading-tight ${signColor(net)}`}>{fmtMoney(net, currency)}</div>
                            <div className="text-[10px] text-mute">{dayTrades.length} trade{dayTrades.length > 1 ? "s" : ""}</div>
                            <div className="text-[10px] text-mute">{Math.round((wins / dayTrades.length) * 100)}%</div>
                          </div>
                        )}
                      </button>
                    );
                  })}
                  <div className="flex min-h-[84px] flex-col justify-center rounded-[10px] border border-edge bg-card px-3 py-2">
                    <div className="text-[11px] text-mute">Week {wi + 1}</div>
                    <div className={`font-mono text-[15px] font-semibold ${wkTrades.length ? signColor(wkNet) : "text-ink"}`}>{wkTrades.length ? fmtMoney(wkNet, currency) : fmtMoney(0, currency)}</div>
                    <div className="mt-1 w-fit rounded-md bg-hover px-1.5 py-0.5 text-[10px] text-sub">{wkDays} day{wkDays === 1 ? "" : "s"}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {openDay && (
        <Modal open onClose={() => setOpenDay(null)} title={new Date(openDay + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
          <div className="divide-y divide-edge/50">
            {openDayTrades.map((t) => (
              <button
                key={t.id}
                onClick={() => { setOpenDay(null); onSelectTrade(t); }}
                className="flex w-full items-center justify-between py-3 text-left hover:bg-surface/40"
              >
                <div>
                  <span className="text-sm font-medium text-ink">{t.pair}</span>
                  <span className="ml-2 text-xs text-mute">{t.session} · {t.direction}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`font-mono text-sm ${signColor(t.pnl)}`}>{fmtMoney(t.pnl, currency)}</span>
                  <OutcomePill rr={t.rr} pnl={t.pnl} />
                </div>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </Card>
  );
}
