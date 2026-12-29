"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/stores/useApp";
import { Account } from "@/lib/types";
import { fmtMoney, fmtPct, signColor } from "@/lib/metrics";
import {
  CHALLENGE_PRESETS,
  CHALLENGE_PHASES,
  ChallengeConfig,
  ChallengeLevel,
  ChallengeState,
  computeChallengeState,
  defaultChallengeConfig,
} from "@/lib/challenge";
import { Button, Card, EmptyState, Field, Modal, NumberInput, SectionTitle, Select, Stat } from "@/components/ui/primitives";
import { Gauge } from "@/components/charts/Primitives";

// ── shared bits ───────────────────────────────────────────────────────

const LEVEL_TONE: Record<ChallengeLevel, { label: string; chip: string; bar: string }> = {
  passed: { label: "PASSED", chip: "bg-pos/15 text-pos", bar: "rgb(var(--pos))" },
  ok: { label: "ON TRACK", chip: "bg-pos/15 text-pos", bar: "rgb(var(--pos))" },
  warn: { label: "CAUTION", chip: "bg-warn/15 text-warn", bar: "rgb(var(--warn))" },
  "daily-stop": { label: "DONE FOR TODAY", chip: "bg-warn/15 text-warn", bar: "rgb(var(--warn))" },
  breached: { label: "BREACHED", chip: "bg-neg/15 text-neg", bar: "rgb(var(--neg))" },
};

function Bar({ used, limit, color }: { used: number; limit: number; color: string }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

function Limit({ label, used, limit, remaining, color, ccy }: { label: string; used: number; limit: number; remaining: number; color: string; ccy: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs text-mute">
        <span>{label}</span>
        <span className="font-mono">{fmtMoney(used, ccy)} / {fmtMoney(limit, ccy)}</span>
      </div>
      <Bar used={used} limit={limit} color={color} />
      <div className="mt-1 text-[11px] text-mute">{fmtMoney(remaining, ccy)} left</div>
    </div>
  );
}

// ── setup / edit modal ────────────────────────────────────────────────

function ConfigModal({ account, open, onClose }: { account: Account; open: boolean; onClose: () => void }) {
  const updateAccount = useApp((s) => s.updateAccount);
  const [c, setC] = useState<ChallengeConfig>(account.challenge ?? defaultChallengeConfig());

  const applyPreset = (name: string) => {
    const p = CHALLENGE_PRESETS.find((x) => x.name === name);
    if (p) setC({ ...c, ...p.config });
  };

  const save = () => {
    updateAccount({ ...account, challenge: { ...c, enabled: true } });
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={`Challenge rules · ${account.name}`} persistent>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Preset">
            <Select value="" onChange={(e) => e.target.value && applyPreset(e.target.value)}>
              <option value="">Apply a preset…</option>
              {CHALLENGE_PRESETS.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </Select>
          </Field>
          <p className="mt-1 text-[11px] text-mute">Presets are a starting point — verify every number against your firm dashboard before trading.</p>
        </div>
        <Field label="Phase">
          <Select value={c.phase} onChange={(e) => setC({ ...c, phase: e.target.value as ChallengeConfig["phase"] })}>
            {CHALLENGE_PHASES.map((p) => <option key={p}>{p}</option>)}
          </Select>
        </Field>
        <Field label="Drawdown mode">
          <Select value={c.drawdownMode} onChange={(e) => setC({ ...c, drawdownMode: e.target.value as ChallengeConfig["drawdownMode"] })}>
            <option value="static">Static (from starting balance)</option>
            <option value="trailing">Trailing (from peak equity)</option>
          </Select>
        </Field>
        <Field label="Profit target %">
          <NumberInput value={c.profitTargetPct || undefined} onChange={(v) => setC({ ...c, profitTargetPct: v ?? 0 })} placeholder="8" />
        </Field>
        <Field label="Max drawdown %">
          <NumberInput value={c.maxDrawdownPct || undefined} onChange={(v) => setC({ ...c, maxDrawdownPct: v ?? 0 })} placeholder="10" />
        </Field>
        <Field label="Firm daily loss %">
          <NumberInput value={c.dailyLossPct || undefined} onChange={(v) => setC({ ...c, dailyLossPct: v ?? 0 })} placeholder="5" />
        </Field>
        <Field label="Risk % — challenge phases">
          <NumberInput value={c.baseRiskPct || undefined} onChange={(v) => setC({ ...c, baseRiskPct: v ?? 0 })} placeholder="1.5" />
        </Field>
        <Field label="Risk % — once funded">
          <NumberInput value={c.fundedRiskPct} onChange={(v) => setC({ ...c, fundedRiskPct: v })} placeholder="0.75" />
        </Field>
        <Field label="Personal daily stop % (yours)">
          <NumberInput value={c.personalDailyStopPct} onChange={(v) => setC({ ...c, personalDailyStopPct: v })} placeholder={`default ${(c.dailyLossPct / 2).toFixed(1)}`} />
        </Field>
        {c.phase === "Funded" && (
          <>
            <Field label="Benchmark day target (Futures only)">
              <NumberInput value={c.benchmarkDayTarget} onChange={(v) => setC({ ...c, benchmarkDayTarget: v })} placeholder="blank for CFD — counts trading days" />
            </Field>
            <Field label="Consistency cap % (Futures only)">
              <NumberInput value={c.consistencyCapPct} onChange={(v) => setC({ ...c, consistencyCapPct: v })} placeholder="blank for CFD · 40 for Futures" />
            </Field>
          </>
        )}
      </div>
      <div className="mt-5 flex justify-between gap-2 border-t border-edge pt-4">
        {account.challenge?.enabled ? (
          <Button variant="danger" onClick={() => { updateAccount({ ...account, challenge: { ...c, enabled: false } }); onClose(); }}>
            Disable Challenge Mode
          </Button>
        ) : <span />}
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save rules</Button>
        </div>
      </div>
    </Modal>
  );
}

// ── per-account dashboard ─────────────────────────────────────────────

function ChallengeCard({ account, state, onEdit, collapsed, onToggle }: { account: Account; state: ChallengeState; onEdit: () => void; collapsed: boolean; onToggle: () => void }) {
  const tone = LEVEL_TONE[state.level];
  const ccy = account.currency;
  const c = state.config;
  const funded = c.phase === "Funded";

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button onClick={onToggle} className="group flex min-w-0 items-center gap-3 text-left" aria-expanded={!collapsed}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              className={`h-4 w-4 shrink-0 text-mute transition-transform group-hover:text-ink ${collapsed ? "" : "rotate-90"}`}>
              <path d="M9 6l6 6-6 6" />
            </svg>
            <div className="min-w-0">
              <div className="truncate text-base font-semibold text-ink">{account.name}</div>
              <div className="mt-1 truncate text-xs text-mute">
                {[account.propFirm, c.phase, c.drawdownMode === "trailing" ? "Trailing DD" : "Static DD"].filter(Boolean).join(" · ")}
              </div>
            </div>
          </button>
          <div className="flex items-center gap-2">
            {collapsed && (
              <div className="hidden items-center gap-4 font-mono text-xs sm:flex">
                <span className="text-sub">{fmtMoney(state.equity, ccy)}</span>
                <span className={signColor(state.netPnl)}>{state.netPnl >= 0 ? "+" : ""}{fmtMoney(state.netPnl, ccy)}</span>
                <span className="text-mute">{funded ? `${state.benchmark?.daysHit ?? 0} days` : `${fmtMoney(state.toTarget, ccy)} to go`}</span>
              </div>
            )}
            <span className={`rounded-full px-3 py-1 text-xs font-semibold tracking-wider ${tone.chip}`}>{tone.label}</span>
            {!collapsed && <Button variant="ghost" onClick={onEdit}>Edit rules</Button>}
          </div>
        </div>
        {!collapsed && state.messages.length > 0 && (
          <div className="mt-3 space-y-1">
            {state.messages.map((m) => <div key={m} className="text-xs text-sub">{m}</div>)}
          </div>
        )}
      </Card>

      {!collapsed && (<>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Equity" value={fmtMoney(state.equity, ccy)} tone={state.netPnl} hint={`${state.netPnl >= 0 ? "+" : ""}${fmtMoney(state.netPnl, ccy)} net`} />
        {!funded ? (
          <Stat label="To target" value={fmtMoney(state.toTarget, ccy)} hint={`${fmtPct(state.progressPct)} of ${fmtMoney(state.targetAmount, ccy)}`} />
        ) : (
          <Stat
            label={state.benchmark?.target ? "Benchmark days" : "Trading days"}
            value={state.benchmark?.fullPayoutAt ? `${state.benchmark.daysHit} / ${state.benchmark.fullPayoutAt}` : `${state.benchmark?.daysHit ?? 0}`}
            hint={state.benchmark?.target ? `min ${state.benchmark.minForPayout} to withdraw · 30 for full payouts` : `min ${state.benchmark?.minForPayout ?? 5} for first payout (CFD)`}
          />
        )}
        <Stat label="DD buffer left" value={fmtMoney(state.ddRemaining, ccy)} hint={`of ${fmtMoney(state.ddLimit, ccy)} max`} />
        <Stat label="Today" value={fmtMoney(state.todayPnl, ccy)} tone={state.todayPnl} hint={`${state.wins}W · ${state.losses}L · ${state.breakevens}BE overall`} />
      </div>

      <Card>
        <SectionTitle>Next trade</SectionTitle>
        <div className="mb-4 flex flex-wrap items-center justify-center gap-8 border-b border-edge pb-4">
          <div className="text-center">
            <Gauge
              value={state.ddLimit > 0 ? (state.ddRemaining / state.ddLimit) * 100 : 0}
              target={50}
              label="drawdown buffer left"
            />
          </div>
          <div className="text-center">
            <Gauge
              value={state.personalDailyStop > 0 ? (state.personalRemaining / state.personalDailyStop) * 100 : 0}
              target={50}
              label="today's budget left"
            />
          </div>
          {!funded && state.targetAmount > 0 && (
            <div className="text-center">
              <Gauge value={state.progressPct} max={100} target={100} label="progress to target" />
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <div>
            <div className="text-xs font-medium uppercase tracking-wider text-mute">Suggested risk</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-ink">
              {state.suggestedRiskAmount > 0 ? fmtMoney(state.suggestedRiskAmount, ccy) : "—"}
            </div>
            <div className="mt-1 text-xs text-mute">
              {state.suggestedRiskAmount > 0
                ? `${state.suggestedRiskPct.toFixed(2)}% — ${funded ? "funded" : "challenge"} risk of ${state.activeRiskPct}%, capped by your daily stop and DD buffer`
                : "No risk available — stand down."}
            </div>
          </div>
          <Limit label="Your daily stop" used={state.todayLossUsed} limit={state.personalDailyStop} remaining={state.personalRemaining} color={tone.bar} ccy={ccy} />
          <Limit label="Firm daily limit" used={state.todayLossUsed} limit={state.dailyLimit} remaining={state.dailyRemaining} color={tone.bar} ccy={ccy} />
        </div>
        {!funded && state.estTradesToTarget !== undefined && (
          <p className="mt-4 text-xs text-mute">
            At your current win rate and average winner, roughly <span className="font-mono text-sub">{state.estTradesToTarget}</span> more trades to target. Slow is allowed — there is no time limit.
          </p>
        )}
      </Card>

      {!funded && (
        <Card>
          <SectionTitle>Progress to target</SectionTitle>
          <Limit label="Profit target" used={Math.max(0, state.netPnl)} limit={state.targetAmount} remaining={state.toTarget} color="rgb(var(--pos))" ccy={ccy} />
          <div className="mt-4">
            <Limit label={`Drawdown (${c.drawdownMode})`} used={state.ddUsed} limit={state.ddLimit} remaining={state.ddRemaining} color={tone.bar} ccy={ccy} />
          </div>
        </Card>
      )}

      {funded && state.benchmark && (
        <Card>
          <SectionTitle>Payout eligibility</SectionTitle>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-mute">{state.benchmark.target ? "Benchmark days" : "Trading days"}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-ink">{state.benchmark.daysHit}</div>
              <div className="mt-1 text-xs text-mute">
                {state.benchmark.target
                  ? `Days with ≥ ${fmtMoney(state.benchmark.target, ccy)} closed profit · ${state.benchmark.minForPayout} unlocks withdrawals, ${state.benchmark.fullPayoutAt} unlocks 100%`
                  : `Any traded day counts (CFD) · ${state.benchmark.minForPayout} needed before your first payout — cycles are set by your firm dashboard`}
              </div>
            </div>
            {state.benchmark.bestDayPct !== undefined && (
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-mute">Best day share</div>
                <div className={`mt-2 font-mono text-2xl font-semibold ${state.benchmark.consistencyOk === false ? "text-warn" : "text-ink"}`}>
                  {fmtPct(state.benchmark.bestDayPct)}
                </div>
                <div className="mt-1 text-xs text-mute">
                  {state.benchmark.consistencyCapPct
                    ? `of total profit · cap ${state.benchmark.consistencyCapPct}%`
                    : "of total profit — no consistency rule on CFD"}
                </div>
              </div>
            )}
            <div>
              <div className="text-xs font-medium uppercase tracking-wider text-mute">Net profit</div>
              <div className={`mt-2 font-mono text-2xl font-semibold ${signColor(state.netPnl)}`}>{fmtMoney(state.netPnl, ccy)}</div>
              <div className="mt-1 text-xs text-mute">Withdrawing 100% resets the drawdown buffer — consider leaving a cushion.</div>
            </div>
          </div>
        </Card>
      )}
      </>)}
    </div>
  );
}

// ── page ──────────────────────────────────────────────────────────────

export default function ChallengePage() {
  const accounts = useApp((s) => s.accounts);
  const trades = useApp((s) => s.trades);
  const selectedAccountId = useApp((s) => s.selectedAccountId);
  const [editing, setEditing] = useState<Account | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try { const raw = localStorage.getItem("te-challenge-collapsed"); if (raw) setCollapsed(JSON.parse(raw)); } catch {}
  }, []);
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem("te-challenge-collapsed", JSON.stringify(next)); } catch {}
      return next;
    });

  const eligible = useMemo(
    () => accounts.filter((a) => !a.archived && (a.type === "Challenge" || a.type === "Funded")),
    [accounts]
  );
  const visible = selectedAccountId === "all" || selectedAccountId === "everything" ? eligible : eligible.filter((a) => a.id === selectedAccountId);

  const active = visible.filter((a) => a.challenge?.enabled);
  const inactive = visible.filter((a) => !a.challenge?.enabled);

  return (
    <div className="space-y-6">
      {active.map((a) => {
        const state = computeChallengeState(a, trades);
        return state ? (
          <ChallengeCard key={a.id} account={a} state={state} onEdit={() => setEditing(a)} collapsed={!!collapsed[a.id]} onToggle={() => toggle(a.id)} />
        ) : null;
      })}

      {inactive.length > 0 && (
        <Card>
          <SectionTitle>Not tracking yet</SectionTitle>
          <div className="space-y-2">
            {inactive.map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-xl border border-edge bg-surface/40 px-4 py-3">
                <div>
                  <div className="text-sm font-medium text-ink">{a.name}</div>
                  <div className="text-xs text-mute">{[a.type, a.propFirm].filter(Boolean).join(" · ")}</div>
                </div>
                <Button variant="ghost" onClick={() => setEditing(a)}>Set up rules</Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      {visible.length === 0 && (
        <EmptyState
          title="No challenge or funded accounts"
          body="Create an account with type Challenge or Funded on the Accounts page, then set its rules here to get live drawdown buffers and a capped risk suggestion for every trade."
        />
      )}

      {editing && <ConfigModal account={editing} open onClose={() => setEditing(null)} />}
    </div>
  );
}
