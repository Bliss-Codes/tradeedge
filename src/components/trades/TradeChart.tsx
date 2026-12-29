"use client";

import { useEffect, useRef, useState } from "react";
import type { IChartApi, IPrimitivePaneRenderer, ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, Time, UTCTimestamp } from "lightweight-charts";
import { backend } from "@/lib/data/backend";
import { fmtR } from "@/lib/metrics";
import { chartRuns, type Bar, type TradeChart } from "@/lib/tradeChart";
import type { Trade } from "@/lib/types";

/** The candles saved with this trade, or null while loading and when there are none. */
export function useTradeChart(trade: Trade | null): TradeChart | null {
  const [loaded, setLoaded] = useState<{ id: string; chart: TradeChart | null } | null>(null);
  const id = trade?.id;
  useEffect(() => {
    if (!id) return;
    let live = true;
    backend
      .fetchChart(id)
      .then((chart) => live && setLoaded({ id, chart }))
      .catch(() => live && setLoaded({ id, chart: null }));
    return () => { live = false; };
  }, [id]);
  return loaded && loaded.id === id ? loaded.chart : null;
}

const TF_LABEL: Record<number, string> = { 1: "1 min", 5: "5 min", 15: "15 min", 30: "30 min", 60: "1 hour", 240: "4 hour", 1440: "Daily" };

function cssColor(name: string, alpha = 1): string {
  const [r, g, b] = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim().split(/\s+/);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Shaded boxes from entry to target and from entry to stop, the way traders draw a position. */
interface Zone { from: Time; to: Time | null; top: number; bottom: number; color: string }
class Zones implements ISeriesPrimitive<Time> {
  private p: SeriesAttachedParameter<Time> | null = null;
  constructor(private zones: Zone[]) {}
  attached(p: SeriesAttachedParameter<Time>) { this.p = p; }
  detached() { this.p = null; }
  paneViews() {
    return [{
      zOrder: () => "bottom" as const,
      renderer: () => ({
        draw: (target: Parameters<IPrimitivePaneRenderer["draw"]>[0]) => {
          const p = this.p;
          if (!p) return;
          target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio: hx, verticalPixelRatio: vy }) => {
            for (const z of this.zones) {
              const x1 = p.chart.timeScale().timeToCoordinate(z.from);
              const x2 = z.to === null ? null : p.chart.timeScale().timeToCoordinate(z.to);
              const y1 = p.series.priceToCoordinate(z.top);
              const y2 = p.series.priceToCoordinate(z.bottom);
              if (x1 === null || y1 === null || y2 === null) continue;
              const left = x1 * hx;
              const right = x2 === null ? bitmapSize.width : x2 * hx;
              context.fillStyle = z.color;
              context.fillRect(left, y1 * vy, Math.max(2 * hx, right - left), (y2 - y1) * vy);
            }
          });
        },
      }),
    }];
  }
}

/** Index of the candle that contains this moment. */
function barAt(bars: Bar[], sec: number): number {
  let i = 0;
  while (i + 1 < bars.length && bars[i + 1][0] <= sec) i++;
  return i;
}

export function TradeChartPanel({ trade, chart, revealed }: { trade: Trade; chart: TradeChart | null; revealed: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<IChartApi | null>(null);
  const focus = useRef<{ from: number; to: number } | null>(null);
  const [theme, setTheme] = useState(0);
  const [hover, setHover] = useState<{ o: number; h: number; l: number; c: number } | null>(null);

  useEffect(() => {
    const seen = new MutationObserver(() => setTheme((n) => n + 1));
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => seen.disconnect();
  }, []);

  const { entry, exit, stopLoss, takeProfit, date, closeDate, direction } = trade;
  useEffect(() => {
    const el = box.current;
    if (!chart || !el) return;
    let gone = false;
    let made: IChartApi | null = null;
    let touched = false;
    const touch = () => { touched = true; };
    el.addEventListener("pointerdown", touch);
    setHover(null);
    // Loaded on demand: the charting library is only needed once a trade with candles is open.
    void import("lightweight-charts").then((lc) => {
      if (gone) return;
      const openSec = Date.parse(date) / 1000;
      const closeSec = closeDate ? Date.parse(closeDate) / 1000 : openSec;
      const step = chart.tf * 60;
      // In replay, stop at the last candle that had closed before you entered.
      const before = chart.bars.filter((b) => b[0] + step <= openSec);
      const bars = revealed || !before.length ? chart.bars : before;
      // The library prints UTC. Shift so the axis reads in the same local time as the rest of the journal.
      const shift = -new Date(date).getTimezoneOffset() * 60;
      const at = (b: Bar) => (b[0] + shift) as UTCTimestamp;

      const line = cssColor("edge");
      const c = lc.createChart(el, {
        autoSize: true,
        layout: { background: { color: "transparent" }, textColor: cssColor("sub"), fontFamily: getComputedStyle(document.body).fontFamily, fontSize: 11 },
        grid: { vertLines: { visible: false }, horzLines: { color: cssColor("edge", 0.6) } },
        rightPriceScale: { borderColor: line, scaleMargins: { top: 0.08, bottom: 0.08 } },
        timeScale: { borderColor: line, timeVisible: chart.tf < 1440, secondsVisible: false, rightOffset: revealed ? 2 : 14 },
        crosshair: { mode: lc.CrosshairMode.Normal },
        // The wheel scrolls the trade card; drag to pan, drag the axes or pinch to zoom.
        handleScroll: { mouseWheel: false, vertTouchDrag: false },
        handleScale: { mouseWheel: false },
      });
      made = c;
      api.current = c;
      const levels = [entry, stopLoss, takeProfit].filter((v): v is number => v !== undefined);
      const series: ISeriesApi<"Candlestick"> = c.addSeries(lc.CandlestickSeries, {
        upColor: cssColor("pos"), wickUpColor: cssColor("pos"), downColor: cssColor("neg"), wickDownColor: cssColor("neg"), borderVisible: false,
        priceFormat: { type: "price", precision: chart.digits, minMove: 1 / 10 ** chart.digits },
        priceLineVisible: false,
        lastValueVisible: false,
        // Keep entry, stop and target in view, not only the candles.
        autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
          const r = base();
          if (!r?.priceRange) return r;
          return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...levels), maxValue: Math.max(r.priceRange.maxValue, ...levels) } };
        },
      });
      series.setData(bars.map((b) => ({ time: at(b), open: b[1], high: b[2], low: b[3], close: b[4] })));

      const priceLine = (price: number | undefined, title: string, color: string) =>
        price !== undefined && series.createPriceLine({ price, title, color, lineWidth: 1, lineStyle: lc.LineStyle.Dashed, axisLabelVisible: true });
      priceLine(takeProfit, "Target", cssColor("pos"));
      priceLine(stopLoss, "Stop", cssColor("neg"));
      priceLine(entry, "Entry", cssColor("info"));

      const i1 = barAt(bars, openSec);
      const i2 = barAt(bars, closeSec);
      if (entry !== undefined) {
        const from = at(bars[i1]);
        const to = revealed ? at(bars[i2]) : null;
        const zones: Zone[] = [];
        if (takeProfit !== undefined) zones.push({ from, to, top: Math.max(entry, takeProfit), bottom: Math.min(entry, takeProfit), color: cssColor("pos", 0.12) });
        if (stopLoss !== undefined) zones.push({ from, to, top: Math.max(entry, stopLoss), bottom: Math.min(entry, stopLoss), color: cssColor("neg", 0.12) });
        series.attachPrimitive(new Zones(zones));
      }
      if (revealed) {
        const long = direction === "long";
        lc.createSeriesMarkers(series, [
          { time: at(bars[i1]), position: long ? "belowBar" : "aboveBar", shape: long ? "arrowUp" : "arrowDown", color: cssColor("info"), text: long ? "Buy" : "Sell" },
          ...(closeDate && exit !== undefined
            ? [{ time: at(bars[i2]), position: "atPriceMiddle" as const, price: exit, shape: "circle" as const, color: cssColor("ink"), text: "Exit" }]
            : []),
        ]);
      }

      const span = i2 - i1;
      focus.current = revealed
        ? { from: i1 - Math.max(30, span * 0.6), to: i2 + Math.max(20, span * 0.4) }
        : { from: bars.length - 60, to: bars.length + 14 };
      c.timeScale().setVisibleLogicalRange(focus.current);
      // The final width is only known after layout, and changes when a phone is turned.
      // Refit until you move the chart yourself.
      c.timeScale().subscribeSizeChange(() => {
        if (!touched && focus.current) c.timeScale().setVisibleLogicalRange(focus.current);
      });
      c.subscribeCrosshairMove((p) => {
        const v = p.seriesData.get(series) as { open: number; high: number; low: number; close: number } | undefined;
        setHover(v ? { o: v.open, h: v.high, l: v.low, c: v.close } : null);
      });
    });
    return () => {
      gone = true;
      el.removeEventListener("pointerdown", touch);
      api.current = null;
      made?.remove();
    };
  }, [chart, revealed, theme, entry, exit, stopLoss, takeProfit, date, closeDate, direction]);

  if (!chart) {
    if (!trade.tags.includes("mt5-sync")) return null;
    return <p className="text-xs text-mute">No chart for this trade yet. Charts arrive while MT5 is open with the latest TradeEdgeSync EA.</p>;
  }

  const runs = chartRuns(trade, chart.measures);
  const m = chart.measures;
  const show = (r: number | undefined, p: number | undefined) => (r !== undefined ? fmtR(r) : p !== undefined ? p.toFixed(chart.digits) : "—");
  const watched = m.afterHours ? `next ${m.afterHours} h of trading` : "after your exit";
  const tiles = [
    { label: "Most it went against you", value: show(runs.worst === undefined ? undefined : Math.min(0, runs.worst), m.worst) },
    { label: "Best before your exit", value: show(runs.best === undefined ? undefined : Math.max(0, runs.best), m.best) },
    !chart.complete
      ? { label: "Best after your exit", value: "Still measuring" }
      : m.afterBest === undefined
        ? { label: "Best after your exit", value: "Went to your stop" }
        : { label: `Best in the ${watched}`, value: show(runs.afterBest, m.afterBest) },
  ];

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-medium uppercase tracking-wider text-mute">Chart · {TF_LABEL[chart.tf] ?? `${chart.tf} min`}</div>
        <div className="flex gap-1 text-xs">
          <button type="button" onClick={() => focus.current && api.current?.timeScale().setVisibleLogicalRange(focus.current)} className="rounded-lg border border-edge px-2.5 py-1 text-sub hover:text-ink">
            {revealed ? "Trade" : "Entry"}
          </button>
          <button type="button" onClick={() => api.current?.timeScale().fitContent()} className="rounded-lg border border-edge px-2.5 py-1 text-sub hover:text-ink">
            All candles
          </button>
        </div>
      </div>
      <div className="relative overflow-hidden rounded-xl border border-edge bg-surface/40">
        <div ref={box} className="h-[300px] w-full sm:h-[360px]" role="img" aria-label={`Candles for this ${trade.pair} ${trade.direction}, with entry, stop and target marked`} />
        {hover && (
          <div className="pointer-events-none absolute left-3 top-2 z-10 flex gap-3 font-mono text-[11px] text-sub">
            {(["o", "h", "l", "c"] as const).map((k) => (
              <span key={k}><span className="text-mute">{k.toUpperCase()}</span> {hover[k].toFixed(chart.digits)}</span>
            ))}
          </div>
        )}
      </div>
      {revealed && (
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {tiles.map((x) => (
            <div key={x.label} className="rounded-lg border border-edge bg-surface/40 px-3 py-2">
              <div className="text-xs text-mute">{x.label}</div>
              <div className="font-mono text-sm text-ink">{x.value}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
