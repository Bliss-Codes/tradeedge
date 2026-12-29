"use client";

import { useEffect, useMemo, useState } from "react";

/**
 * Three example trades that draw themselves candle by candle, resolve, and drop
 * into a small journal. Plays once, then rests. Everything is in R: 0 is entry,
 * -1 the stop, +3 the target.
 */
type Example = { pair: string; side: "Long" | "Short"; note: string; result: number; path: number[] };

const ENTRY_AT = 11;
const EXAMPLES: Example[] = [
  { pair: "XAUUSD", side: "Long", note: "Followed plan", result: 3, path: [1.7, 1.3, 1.5, 0.9, 1.1, 0.5, 0.2, -0.3, -0.7, 0.2, 0.8, 0.0, 0.4, 0.2, 0.9, 1.3, 1.0, 1.6, 2.0, 1.7, 2.3, 2.7, 3.0] },
  { pair: "EURUSD", side: "Short", note: "Followed plan", result: -1, path: [1.4, 1.6, 1.0, 1.2, 0.6, 0.9, 0.3, -0.2, -0.5, 0.3, 0.7, 0.0, 0.5, 0.9, 0.6, 0.2, 0.4, -0.1, -0.4, -0.1, -0.6, -0.8, -1.0] },
  { pair: "XAUUSD", side: "Long", note: "Entered early", result: 2, path: [2.0, 1.5, 1.7, 1.1, 0.8, 1.0, 0.3, 0.5, -0.4, 0.4, 0.9, 0.0, 0.3, 0.8, 0.5, 1.0, 1.4, 1.1, 1.5, 1.8, 1.5, 1.9, 2.0] },
];

const W = 640;
const H = 340;
const STEP = 24;
const LEFT = 26;
const MS_PER_CANDLE = 130;
const RUN_MS = EXAMPLES[0].path.length * MS_PER_CANDLE + 2300;

const xOf = (i: number) => LEFT + i * STEP;

function Chart({ t, still }: { t: Example; still: boolean }) {
  const flip = t.side === "Short" ? -1 : 1;
  const target = t.result > 0 ? t.result : 3;
  const hi = flip === 1 ? 3.5 : 1.5;
  const y = (r: number) => 22 + ((hi - r * flip) / 5) * (H - 44);
  const candles = useMemo(
    () => t.path.map((close, i) => {
      const open = i === 0 ? close + 0.3 : t.path[i - 1];
      const up = (close - open) * flip >= 0;
      const top = Math.max(open, close) + 0.1 + 0.12 * Math.abs(Math.sin(i * 2.3));
      const low = Math.min(open, close) - 0.1 - 0.12 * Math.abs(Math.cos(i * 1.7));
      return { open, close, up, top, low };
    }),
    [t, flip],
  );
  const zone = xOf(ENTRY_AT);
  const width = xOf(t.path.length - 1) + 14 - zone;
  const entryDelay = ENTRY_AT * MS_PER_CANDLE;
  const endDelay = t.path.length * MS_PER_CANDLE + 120;
  const at = (ms: number) => (still ? undefined : { animationDelay: `${ms}ms` });
  const box = (a: number, b: number) => ({ y: Math.min(y(a), y(b)), height: Math.abs(y(a) - y(b)) });
  const win = t.result > 0;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`reel ${still ? "reel-still" : ""} block h-full w-full`} aria-hidden="true">
      <rect className="reel-grow" style={at(entryDelay)} x={zone} width={width} {...box(0, target)} fill="#d6ff30" opacity="0.1" />
      <rect className="reel-grow" style={at(entryDelay)} x={zone} width={width} {...box(0, -1)} fill="#ff6b5e" opacity="0.13" />
      {candles.map((c, i) => (
        <g key={i} className="reel-candle" style={at(i * MS_PER_CANDLE)}>
          <line x1={xOf(i)} x2={xOf(i)} y1={y(c.top)} y2={y(c.low)} stroke={c.up ? "#d6ff30" : "#7d9a8b"} strokeWidth="1.6" />
          <rect x={xOf(i) - 6.5} width="13" y={Math.min(y(c.open), y(c.close))} height={Math.max(2.5, Math.abs(y(c.open) - y(c.close)))} rx="2" fill={c.up ? "#d6ff30" : "#7d9a8b"} />
        </g>
      ))}
      {([["Target", target, "#d6ff30"], ["Entry", 0, "#f2f7f0"], ["Stop", -1, "#ff8a7f"]] as const).map(([name, r, c]) => (
        <g key={name}>
          <line className="reel-line" style={at(entryDelay)} pathLength="1" x1={zone} x2={zone + width} y1={y(r)} y2={y(r)} stroke={c} strokeWidth="1.6" />
          <text className="reel-fade" style={at(entryDelay + 350)} x={zone + width + 8} y={y(r) + 5} fill={c} fontSize="14" fontWeight="500">{name}</text>
        </g>
      ))}
      <circle className="reel-ring" style={at(endDelay)} cx={xOf(t.path.length - 1)} cy={y(t.path[t.path.length - 1])} r="11" fill="none" stroke={win ? "#d6ff30" : "#ff8a7f"} strokeWidth="2" />
    </svg>
  );
}

function Row({ t, still }: { t: Example; still: boolean }) {
  const win = t.result > 0;
  return (
    <li className={`flex items-center gap-3 border-t border-white/10 py-2.5 text-[14px] ${still ? "" : "reel-row"}`}>
      <span className="w-[74px] font-medium text-[#f2f7f0]">{t.pair}</span>
      <span className="w-12 text-[#a9beb2]">{t.side}</span>
      <span className="min-w-0 flex-1 truncate text-[#a9beb2]">{t.note}</span>
      <span className={`font-semibold tabular-nums ${win ? "text-[#d6ff30]" : "text-[#ff8a7f]"}`}>{win ? "+" : "−"}{Math.abs(t.result).toFixed(1)}R</span>
    </li>
  );
}

export function TradeReel({ compact = false }: { compact?: boolean }) {
  const [step, setStep] = useState(0); // which trade is being drawn
  const [logged, setLogged] = useState(0); // how many are in the journal
  const [playing, setPlaying] = useState(false);
  const [run, setRun] = useState(0);

  // Starts only in the browser, and not at all for people who asked for less motion.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setLogged(EXAMPLES.length); return; }
    setPlaying(true);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const log = setTimeout(() => setLogged(step + 1), RUN_MS - 1700);
    const next = setTimeout(() => (step < EXAMPLES.length - 1 ? setStep(step + 1) : setPlaying(false)), RUN_MS);
    return () => { clearTimeout(log); clearTimeout(next); };
  }, [playing, step, run]);

  const toggle = () => {
    if (playing) { setPlaying(false); setStep(EXAMPLES.length - 1); setLogged(EXAMPLES.length); return; }
    setStep(0); setLogged(0); setRun(run + 1); setPlaying(true);
  };

  const chart = <Chart key={`${run}-${step}`} t={EXAMPLES[step]} still={!playing} />;
  if (compact) return chart;

  return (
    <div>
      <div className="aspect-[640/340] w-full">{chart}</div>
      <ol className="mt-3 h-[134px]" aria-label="Example trades">
        {EXAMPLES.slice(0, logged).map((t, i) => <Row key={`${run}-${i}`} t={t} still={!playing} />)}
      </ol>
      <div className="mt-2 flex items-center justify-between text-[13px] text-[#a9beb2]">
        <span>Example trades. R is profit measured against what you risked.</span>
        <button type="button" onClick={toggle} className="-mr-2 rounded-md px-2 py-1 text-[#f2f7f0] hover:bg-white/10">{playing ? "Skip" : "Replay"}</button>
      </div>
    </div>
  );
}
