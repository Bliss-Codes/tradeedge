"use client";

import { useEffect, useState } from "react";
import { Trade } from "@/lib/types";
import { useApp } from "@/stores/useApp";
import { fmtDate, fmtMoney, fmtR, signColor, fmtTradeR, executionFindings, planCheck } from "@/lib/metrics";
import { Button, Modal, OutcomePill, TagChip } from "@/components/ui/primitives";
import { ImageThumb, Lightbox } from "@/components/trades/Images";
import { TradeChartPanel, useTradeChart } from "@/components/trades/TradeChart";
import { chartRuns } from "@/lib/tradeChart";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-edge/60 py-2 text-sm last:border-0">
      <span className="text-mute">{label}</span>
      <span className="text-right text-sub">{value}</span>
    </div>
  );
}

export function TradeDetail({
  trade,
  onClose,
  onEdit,
  replay = false,
  onPrev,
  onNext,
  position,
  siblings,
}: {
  trade: Trade | null;
  /** Every account's copy of this idea (including this trade), when it was taken on several accounts. */
  siblings?: Trade[];
  onClose: () => void;
  onEdit?: (t: Trade) => void;
  replay?: boolean;
  /** Step through the filtered list without closing the card. */
  onPrev?: () => void;
  onNext?: () => void;
  position?: { index: number; total: number };
}) {
  const strategies = useApp((s) => s.strategies);
  const accounts = useApp((s) => s.accounts);
  const [revealed, setRevealed] = useState(!replay);
  const [lightbox, setLightbox] = useState<{ ids: string[]; index: number } | null>(null);

  const chart = useTradeChart(trade);

  useEffect(() => {
    setRevealed(!replay);
  }, [trade?.id, replay]);

  // Arrow keys step through trades; disabled while the lightbox owns them.
  useEffect(() => {
    if (lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && onPrev) { e.preventDefault(); onPrev(); }
      if (e.key === "ArrowRight" && onNext) { e.preventDefault(); onNext(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPrev, onNext, lightbox]);

  if (!trade) return null;
  const strategy = strategies.find((s) => s.id === trade.strategyId);
  const account = accounts.find((a) => a.id === trade.accountId);
  // The chart shows these two already; keep the rows only for numbers you typed that differ from it.
  const runs = chart ? chartRuns(trade, chart.measures) : null;
  const near = (a?: number, b?: number) => a !== undefined && b !== undefined && Math.abs(a - b) < 0.02;
  const showBest = revealed && trade.maxFavorableR !== undefined && !near(trade.maxFavorableR, runs?.best === undefined ? undefined : Math.max(0, runs.best));
  const showAfter = revealed && trade.maxAfterExitR !== undefined && !near(trade.maxAfterExitR, runs?.afterBest);

  return (
    <Modal open onClose={onClose} title={`${trade.pair} · ${trade.direction === "long" ? "Long" : "Short"}`} wide>
      <div className="space-y-6">
        <TradeChartPanel trade={trade} chart={chart} revealed={revealed} />

        {/* The setup — always visible */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div>
            <div className="mb-2 text-xs font-medium uppercase tracking-wider text-mute">Before</div>
            {trade.beforeImageIds.length > 0 ? (
              <div className="space-y-3">
                {trade.beforeImageIds.map((id, i) => (
                  <ImageThumb key={id} id={id} size="lg" onOpen={() => setLightbox({ ids: trade.beforeImageIds, index: i })} />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-edge p-6 text-center text-xs text-mute">No before screenshot</div>
            )}
            {trade.thesis && (
              <div className="mt-4">
                <div className="mb-1 text-xs font-medium uppercase tracking-wider text-mute">Thesis</div>
                <p className="text-sm leading-relaxed text-sub">{trade.thesis}</p>
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {trade.tags.map((t) => (
                <TagChip key={t} tag={t} />
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-edge bg-surface/50 p-4">
            <Row label="Date" value={fmtDate(trade.date)} />
            <Row label="Account" value={account?.name ?? "—"} />
            <Row label="Session" value={trade.session} />
            <Row label="Strategy" value={strategy?.name ?? "—"} />
            {trade.grade && <Row label="Grade" value={<span className="rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-xs text-accent">{trade.grade}</span>} />}
            {(strategy?.fields ?? []).map((f) => {
              const v = trade.fieldValues?.[f.id];
              if (v === undefined || v === "") return null;
              return <Row key={f.id} label={f.name} value={typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)} />;
            })}
            {!trade.fieldValues && trade.htfBias && <Row label="HTF bias" value={<span className={trade.htfBias === "Bullish" ? "text-pos" : "text-neg"}>{trade.htfBias}</span>} />}
            {!trade.fieldValues && trade.entryModel && <Row label="Entry model" value={trade.entryModel} />}
            {!trade.fieldValues && trade.poiType && <Row label="POI" value={trade.poiType} />}
            {!trade.fieldValues && trade.liquidityTaken && <Row label="Liquidity taken" value={trade.liquidityTaken} />}
            {revealed && trade.exitReason && <Row label="Exit reason" value={trade.exitReason} />}
            {showBest && trade.maxFavorableR !== undefined && (
              <Row label={trade.pnl < 0 ? "Ran for you before the stop" : "Best before close"} value={<span className="font-mono">{fmtR(trade.maxFavorableR)}</span>} />
            )}
            {showAfter && trade.maxAfterExitR !== undefined && (
              <Row
                label={trade.pnl < 0 ? "After the stop it reached" : "After your exit it reached"}
                value={
                  <span className="font-mono">
                    {fmtR(trade.maxAfterExitR)}
                    {!trade.rrUnknown && trade.maxAfterExitR - trade.rr >= 0.5 && trade.pnl > 0 && (
                      <span className="text-mute"> ({fmtR(trade.maxAfterExitR - trade.rr)} past exit)</span>
                    )}
                  </span>
                }
              />
            )}
            {trade.entry !== undefined && <Row label="Entry" value={<span className="font-mono">{trade.entry}</span>} />}
            {trade.stopLoss !== undefined && <Row label="Stop loss" value={<span className="font-mono">{trade.stopLoss}</span>} />}
            {trade.takeProfit !== undefined && <Row label="Take profit" value={<span className="font-mono">{trade.takeProfit}</span>} />}
            {trade.riskPercent !== undefined && <Row label="Risk" value={<span className="font-mono">{trade.riskPercent}%</span>} />}
            <Row label="Emotion before" value={trade.emotionBefore ?? "—"} />
            {trade.violations.length > 0 && <Row label="Violations" value={trade.violations.join(", ")} />}
          </div>
        </div>

        {/* The result — hidden in replay mode until revealed */}
        {!revealed ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-edge py-10">
            <p className="text-sm text-mute">Re-read the setup. What would you do here?</p>
            <Button onClick={() => setRevealed(true)}>Reveal result</Button>
          </div>
        ) : (
          <div className="space-y-4 rounded-xl border border-edge bg-surface/40 p-5">
            <div className="flex flex-wrap items-center gap-4">
              <OutcomePill rr={trade.rr} pnl={trade.pnl} />
              <span className={`font-mono text-xl font-semibold ${signColor(trade.rrUnknown ? 0 : trade.rr)}`}>{fmtTradeR(trade)}</span>
              {trade.pnl !== 0 && <span className={`font-mono text-sm ${signColor(trade.pnl)}`}>{fmtMoney(trade.pnl, account?.currency)}</span>}
              {trade.exit !== undefined && <span className="font-mono text-sm text-mute">Exit {trade.exit}</span>}
            </div>

            {siblings && siblings.length > 1 && (
              <div className="rounded-lg border border-edge bg-card p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px] font-medium text-sub">
                  <span>One idea, taken on {siblings.length} accounts</span>
                  <span>Combined <span className={`font-mono ${signColor(siblings.reduce((a, t) => a + t.pnl, 0))}`}>{fmtMoney(siblings.reduce((a, t) => a + t.pnl, 0))}</span></span>
                </div>
                <table className="w-full text-[12px]">
                  <thead className="text-mute"><tr><th className="py-1 text-left font-medium">Account</th><th className="py-1 text-right font-medium">Lots</th><th className="py-1 text-right font-medium">R</th><th className="py-1 text-right font-medium">P&amp;L</th></tr></thead>
                  <tbody>
                    {siblings.map((x) => (
                      <tr key={x.id} className="border-t border-edge/60">
                        <td className="py-1.5 text-ink">{accounts.find((a) => a.id === x.accountId)?.name ?? x.accountId}</td>
                        <td className="py-1.5 text-right font-mono text-sub">{x.lotSize ?? "—"}</td>
                        <td className={`py-1.5 text-right font-mono ${x.rrUnknown ? "text-mute" : signColor(x.rr)}`}>{fmtTradeR(x)}</td>
                        <td className={`py-1.5 text-right font-mono ${signColor(x.pnl)}`}>{x.pnl !== 0 ? fmtMoney(x.pnl, accounts.find((a) => a.id === x.accountId)?.currency) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {(() => {
              // Same classification the Execution analytics use, so a trade reads the same everywhere.
              const f = executionFindings([trade])[0];
              if (!f) return null;
              const planned = f.planned;
              let note: { text: string; cls: string } | null = null;
              if (f.kind === "let_run") note = { text: `Lost ${trade.rr.toFixed(2)}R against a 1R stop — the exit was past the stop or the position was oversized.`, cls: "text-neg" };
              else if (f.kind === "cut_early") note = { text: `Closed by hand at ${trade.rr.toFixed(2)}R of a ${planned.toFixed(2)}R plan. Did price go on to hit target?`, cls: "text-warn" };
              else if (f.kind === "exceeded") note = { text: `Captured the full ${planned.toFixed(2)}R target. Textbook execution.`, cls: "text-pos" };
              return (
                <div className="flex items-center justify-between rounded-lg border border-edge bg-card px-3 py-2 text-sm">
                  <span className="text-mute">Planned <span className="font-mono text-sub">{planned.toFixed(2)}R</span> · Realized <span className={`font-mono ${signColor(trade.rrUnknown ? 0 : trade.rr)}`}>{fmtTradeR(trade)}</span></span>
                  {note && <span className={note.cls}>{note.text}</span>}
                </div>
              );
            })()}
            {trade.afterImageIds.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {trade.afterImageIds.map((id, i) => (
                  <ImageThumb key={id} id={id} size="lg" onOpen={() => setLightbox({ ids: trade.afterImageIds, index: i })} />
                ))}
              </div>
            )}
            {(trade.notes || trade.lessons) && (
              <div>
                <div className="mb-1 text-xs font-medium uppercase tracking-wider text-mute">Review &amp; lessons</div>
                {[trade.notes, trade.lessons].filter(Boolean).map((txt, i) => (
                  <p key={i} className="whitespace-pre-line text-sm leading-relaxed text-sub">{txt}</p>
                ))}
              </div>
            )}
            {trade.type !== "backtest" && (() => {
              const c = planCheck(trade);
              if (c.status === "unknown") return null;
              return (
                <div>
                  <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">Plan</div>
                  <div className="flex flex-wrap gap-2">
                    {c.status === "followed" ? (
                      <span className="rounded-full border border-pos/40 bg-pos/10 px-2.5 py-0.5 text-xs text-pos">✓ Followed the plan</span>
                    ) : (
                      c.reasons.map((r) => (
                        <span key={r} className="rounded-full border border-neg/40 bg-neg/10 px-2.5 py-0.5 text-xs text-neg">✗ {r}</span>
                      ))
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {(onEdit || onPrev || onNext) && (
          <div className="flex items-center justify-between gap-2 border-t border-edge pt-4">
            <div className="flex items-center gap-2">
              {(onPrev || onNext) && (
                <>
                  <Button variant="ghost" onClick={onPrev} disabled={!onPrev}>
                    ← Previous
                  </Button>
                  <Button variant="ghost" onClick={onNext} disabled={!onNext}>
                    Next →
                  </Button>
                  {position && (
                    <span className="ml-1 font-mono text-xs text-mute">
                      {position.index + 1} of {position.total}
                    </span>
                  )}
                </>
              )}
            </div>
            {onEdit && <Button variant="ghost" onClick={() => onEdit(trade)}>Edit trade</Button>}
          </div>
        )}
      </div>
      {lightbox && <Lightbox ids={lightbox.ids} index={lightbox.index} onClose={() => setLightbox(null)} />}
    </Modal>
  );
}
