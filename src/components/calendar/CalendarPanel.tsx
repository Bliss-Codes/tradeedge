"use client";

import { useMemo, useState } from "react";
import { useApp, useIdeaTrades, useDisplayCurrency } from "@/stores/useApp";
import { Trade } from "@/lib/types";
import { computeStats, fmtPct, fmtMoney, fmtR, signColor, fmtTradeR } from "@/lib/metrics";
import { Button, Card, Modal, OutcomePill, Tabs } from "@/components/ui/primitives";
import { TradeDetail } from "@/components/trades/TradeDetail";
import { DayReviewModal } from "@/components/trades/DayReviewModal";

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Short money for small boxes: $225, $37.50, $1.15K, -$4.07K. */
function shortMoney(v: number, currency: string, brief = false): string {
  const big = Math.abs(v) >= 1000;
  const cents = !big && !brief && Math.abs(v % 1) >= 0.005 ? 2 : 0;
  return new Intl.NumberFormat("en-US", big
    ? { style: "currency", currency, notation: "compact", minimumFractionDigits: 0, maximumSignificantDigits: brief ? 2 : 3 }
    : { style: "currency", currency, minimumFractionDigits: cents, maximumFractionDigits: cents }).format(v || 0);
}

/** What a group of trades came to: money when it was logged, otherwise R. `brief` fits a phone's day box. */
function resultOf(ts: Trade[], currency: string): { value: number; text: string; brief: string } {
  const pnl = ts.reduce((a, t) => a + t.pnl, 0);
  const r = ts.reduce((a, t) => a + (t.rrUnknown ? 0 : t.rr), 0);
  const inR = r !== 0 && ts.every((t) => t.pnl === 0);
  const value = inR ? r : Math.abs(pnl) < 0.005 ? 0 : pnl;
  return { value, text: inR ? fmtR(r) : shortMoney(value, currency), brief: inR ? `${r > 0 ? "+" : ""}${r.toFixed(1)}R` : shortMoney(value, currency, true) };
}

function DayTradesModal({ date, trades, onClose, onSelect, onReview, currency }: { date: string; trades: Trade[]; onClose: () => void; onSelect: (t: Trade) => void; onReview: () => void; currency: string }) {
  const s = computeStats(trades);
  return (
    <Modal open onClose={onClose} title={new Date(date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
      <div className="mb-4 flex items-center justify-between">
        <div className="flex gap-4 text-sm text-mute">
          <span>{s.total} trades</span>
          <span>{fmtPct(s.winRate)} WR</span>
          <span className={`font-mono ${signColor(s.netPnl)}`}>{fmtMoney(s.netPnl, currency)}</span>
        </div>
        <Button variant="ghost" onClick={onReview}>Review this day</Button>
      </div>
      <div className="divide-y divide-edge/50">
        {trades.map((t) => (
          <button key={t.id} onClick={() => onSelect(t)} className="flex w-full items-center justify-between py-3 text-left hover:bg-surface/40">
            <div>
              <span className="text-sm font-medium text-ink">{t.pair}</span>
              <span className="ml-2 text-xs text-mute">{t.session}, {t.direction}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className={`font-mono text-sm ${signColor(t.pnl)}`}>{t.pnl !== 0 ? fmtMoney(t.pnl, currency) : fmtTradeR(t)}</span>
              <OutcomePill rr={t.rr} pnl={t.pnl} />
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function Step({ label, d, onClick }: { label: string; d: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="press grid h-9 w-9 place-items-center rounded-xl text-ink hover:bg-hover">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={d} /></svg>
    </button>
  );
}

export function CalendarPanel() {
  const trades = useIdeaTrades();
  const reviews = useApp((s) => s.reviews);
  const currency = useDisplayCurrency();
  const [view, setView] = useState("Monthly");
  const [cursor, setCursor] = useState(() => new Date());
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [selected, setSelected] = useState<Trade | null>(null);
  const [reviewDay, setReviewDay] = useState<string | null>(null);

  const reviewedDays = useMemo(() => new Set(reviews.map((r) => r.date)), [reviews]);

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

  const move = (delta: number) => {
    const d = new Date(cursor);
    if (view === "Monthly") {
      // From the 31st, "one month back" must not skip a shorter month.
      const day = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + delta);
      d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    } else if (view === "Weekly") d.setDate(d.getDate() + delta * 7);
    else d.setDate(d.getDate() + delta);
    setCursor(d);
  };

  const today = dayKey(new Date());

  const dayCell = (date: Date, weekly = false) => {
    const k = dayKey(date);
    if (!weekly && date.getMonth() !== cursor.getMonth()) {
      return <div key={k} className="rounded-lg border border-edge sm:rounded-xl" aria-hidden="true" />;
    }
    const ts = byDay.get(k) ?? [];
    const result = resultOf(ts, currency);
    const tone = ts.length === 0 ? "border-transparent bg-hover hover:border-faint" : result.value > 0 ? "day-pos" : result.value < 0 ? "day-neg" : "day-even";
    return (
      <button
        key={k}
        type="button"
        onClick={() => setOpenDay(k)}
        aria-label={`${date.toDateString()}, ${ts.length ? `${plural(ts.length, "trade")}, ${result.text}` : "no trades"}${reviewedDays.has(k) ? ", reviewed" : ""}`}
        className={`relative flex min-h-[64px] flex-col items-end rounded-lg border p-1 text-right transition-[border-color,filter] hover:brightness-105 sm:min-h-[112px] sm:rounded-xl sm:p-3 ${tone}`}
      >
        <span className="flex w-full items-center gap-1.5">
          {weekly && <span className="text-[12px] font-medium text-sub">{WEEKDAYS[(date.getDay() + 6) % 7]}</span>}
          {reviewedDays.has(k) && (
            <svg className="h-3 w-3 shrink-0 text-ink/80 sm:h-[18px] sm:w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 5h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2z M8 3v4 M16 3v4 M8 12h8 M8 16h5" />
            </svg>
          )}
          <span className={`ml-auto grid h-5 min-w-5 place-items-center rounded-full text-[11px] sm:h-6 sm:min-w-6 sm:text-[13px] ${k === today ? "bg-lime font-semibold text-onlime" : ts.length ? "font-medium text-ink" : "text-mute"}`}>{date.getDate()}</span>
        </span>
        {ts.length > 0 && (
          <>
            <span className="mt-1 whitespace-nowrap font-mono text-[10px] font-bold leading-tight tracking-tighter text-ink sm:text-[15px] xl:hidden">{result.brief}</span>
            <span className="mt-1 hidden max-w-full truncate font-mono text-[17px] font-bold leading-tight tracking-tight text-ink xl:block">{result.text}</span>
            <span className="hidden text-[12px] leading-snug text-ink/85 sm:block">{plural(ts.length, "trade")}</span>
            {result.value !== 0 && <span className="hidden text-[12px] leading-snug text-ink/70 sm:block">{fmtPct(computeStats(ts).winRate)}</span>}
          </>
        )}
      </button>
    );
  };

  /** The total of what is on screen, shown at the top right. */
  let shown: Trade[] = [];
  let body: React.ReactNode;
  let heading: string;

  if (view === "Monthly") {
    heading = cursor.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = new Date(first);
    start.setDate(start.getDate() - ((first.getDay() + 6) % 7));
    const cells: Date[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      cells.push(d);
    }
    const weekRows = Array.from({ length: 6 }, (_, w) => cells.slice(w * 7, w * 7 + 7)).filter((row) => row.some((d) => d.getMonth() === cursor.getMonth()));
    // Each week counts only the days that belong to this month.
    const weeks = weekRows.map((row) => {
      const days = row.filter((d) => d.getMonth() === cursor.getMonth()).map((d) => byDay.get(dayKey(d)) ?? []).filter((ts) => ts.length);
      return { trades: days.flat(), days: days.length };
    });
    shown = weeks.flatMap((w) => w.trades);
    const weekCard = (w: number, cls: string) => {
      const result = resultOf(weeks[w].trades, currency);
      return (
        <div key={w} className={`flex-col justify-center rounded-xl border border-edge bg-card px-3 py-3 xl:px-4 ${cls}`}>
          <div className="text-[13px] text-sub">Week {w + 1}</div>
          <div className={`mt-0.5 truncate font-mono text-[17px] font-semibold leading-tight tracking-tight xl:text-[20px] ${weeks[w].days ? signColor(result.value) : "text-mute"}`}>{result.text}</div>
          <div className="mt-2 w-fit rounded-full bg-info/12 px-2.5 py-0.5 text-[12px] font-medium text-info">{plural(weeks[w].days, "day")}</div>
        </div>
      );
    };
    const cols = "grid grid-cols-7 gap-1 sm:gap-1.5 md:grid-cols-[repeat(7,minmax(0,1fr))_minmax(120px,1.25fr)]";
    body = (
      <>
        <div className={`mb-1 sm:mb-1.5 ${cols}`}>
          {WEEKDAYS.map((d) => <div key={d} className="rounded-lg border border-edge py-1.5 text-center text-[11px] font-semibold text-ink sm:rounded-xl sm:py-2.5 sm:text-[13px]">{d}</div>)}
        </div>
        <div className="space-y-1 sm:space-y-1.5">
          {weekRows.map((row, w) => (
            <div key={w} className={cols}>
              {row.map((d) => dayCell(d))}
              {weekCard(w, "ml-1.5 hidden md:flex")}
            </div>
          ))}
        </div>
        {/* On a phone the weeks follow the month instead of squeezing it. */}
        <div className="mt-3 grid grid-cols-2 gap-2 md:hidden">{weeks.map((_, w) => weekCard(w, "flex"))}</div>
      </>
    );
  } else if (view === "Weekly") {
    const start = new Date(cursor);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    heading = `${start.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${end.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
    const cells = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
    shown = cells.flatMap((d) => byDay.get(dayKey(d)) ?? []);
    body = (
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
        {cells.map((d) => dayCell(d, true))}
      </div>
    );
  } else {
    heading = cursor.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    const k = dayKey(cursor);
    const dayTrades = byDay.get(k) ?? [];
    const s = computeStats(dayTrades);
    const dayReview = reviews.find((r) => r.date === k);
    body = (
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex gap-5 text-sm text-mute">
            <span>{s.total} trades</span>
            <span>{dayTrades.length ? fmtPct(s.winRate) + " WR" : "—"}</span>
            <span className={`font-mono ${signColor(s.netPnl)}`}>{fmtMoney(s.netPnl, currency)}</span>
          </div>
          <Button variant="ghost" onClick={() => setReviewDay(k)}>{dayReview ? "Edit review" : "Review this day"}</Button>
        </div>
        {dayReview && (
          <div className="rounded-xl border border-edge bg-surface/40 p-4 text-sm">
            <div className="mb-2 flex items-center gap-3 text-xs text-mute">
              {dayReview.disciplineRating && <span>Discipline {dayReview.disciplineRating}/5</span>}
              {dayReview.followedPlan !== undefined && <span className={dayReview.followedPlan ? "text-pos" : "text-neg"}>{dayReview.followedPlan ? "Followed plan" : "Off plan"}</span>}
              {dayReview.mood && <span>{dayReview.mood}</span>}
            </div>
            {dayReview.wentWell && <p className="text-sub"><span className="text-mute">Did well:</span> {dayReview.wentWell}</p>}
            {dayReview.toImprove && <p className="mt-1 text-sub"><span className="text-mute">Improve:</span> {dayReview.toImprove}</p>}
          </div>
        )}
        {dayTrades.length === 0 ? (
          <div className="py-8 text-center text-sm text-mute">No trades on this day.</div>
        ) : (
          <div className="divide-y divide-edge/50">
            {dayTrades.map((t) => (
              <button key={t.id} onClick={() => setSelected(t)} className="flex w-full items-center justify-between py-3 text-left hover:bg-surface/40">
                <div>
                  <span className="text-sm font-medium text-ink">{t.pair}</span>
                  <span className="ml-2 text-xs text-mute">{t.session}, {t.direction}</span>
                </div>
                <span className={`font-mono text-sm ${signColor(t.pnl)}`}>{t.pnl !== 0 ? fmtMoney(t.pnl, currency) : fmtTradeR(t)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const total = resultOf(shown, currency);

  return (
    <>
      <Card className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-edge px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex items-center">
              <Step label="Previous" d="M14.5 6l-6 6 6 6z" onClick={() => move(-1)} />
              <h2 className="min-w-[132px] px-1 text-center text-[16px] font-semibold text-ink">{heading}</h2>
              <Step label="Next" d="M9.5 6l6 6-6 6z" onClick={() => move(1)} />
            </div>
            <Button variant="ghost" onClick={() => setCursor(new Date())}>{view === "Monthly" ? "This month" : view === "Weekly" ? "This week" : "Today"}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            {view !== "Daily" && (
              <div className="flex items-center gap-2 text-[13px]">
                <span className="font-semibold text-ink">{view === "Monthly" ? "Monthly stats" : "Weekly stats"}</span>
                <span className={`rounded-full px-2.5 py-1 font-semibold ${total.value > 0 ? "bg-pos/15 text-pos" : total.value < 0 ? "bg-neg/15 text-neg" : "bg-hover text-sub"}`}>{total.text}</span>
                <span className="rounded-full bg-info/12 px-2.5 py-1 font-semibold text-info">{plural(new Set(shown.map((t) => dayKey(new Date(t.date)))).size, "day")}</span>
              </div>
            )}
            <Tabs tabs={["Daily", "Weekly", "Monthly"]} active={view} onChange={setView} />
          </div>
        </div>
        <div className="p-3 sm:p-5">{body}</div>
      </Card>

      {openDay && (
        <DayTradesModal
          date={openDay}
          trades={byDay.get(openDay) ?? []}
          currency={currency}
          onClose={() => setOpenDay(null)}
          onSelect={(t) => {
            setOpenDay(null);
            setSelected(t);
          }}
          onReview={() => {
            const d = openDay;
            setOpenDay(null);
            setReviewDay(d);
          }}
        />
      )}
      {selected && <TradeDetail trade={selected} onClose={() => setSelected(null)} />}
      {reviewDay && <DayReviewModal date={reviewDay} onClose={() => setReviewDay(null)} />}
    </>
  );
}
