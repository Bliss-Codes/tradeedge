"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Trade,
  TradeType,
  SESSIONS,
  EMOTIONS,
  VIOLATIONS,
  GRADES,
  EXIT_REASONS,
  QUALITY_LABELS,
  COMMON_PAIRS,
  CustomFieldDef,
  Session,
  sessionFromDate,
  Emotion,
  Grade,
  ExitReason,
  Violation,
} from "@/lib/types";
import { useApp, useAllTags, uid } from "@/stores/useApp";
import { Button, Field, Input, Modal, NumberInput, Select, TagChip, Textarea, OptionCards } from "@/components/ui/primitives";
import { ImageUploader } from "@/components/trades/Images";
import { plannedRR, fmtMoney, signColor } from "@/lib/metrics";

const num = (v: string) => (v.trim() === "" ? undefined : parseFloat(v));
const str = (v?: number) => (v === undefined || v === null || Number.isNaN(v) ? "" : String(v));

function StrategyFieldInput({
  def,
  value,
  onChange,
}: {
  def: CustomFieldDef;
  value: string | number | boolean | undefined;
  onChange: (v: string | number | boolean | undefined) => void;
}) {
  const label = `${def.name}${def.required ? " *" : ""}`;
  if (def.type === "boolean") {
    return (
      <div>
        <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">{label}</div>
        <div className="flex gap-1.5">
          {[{ v: true, l: "Yes" }, { v: false, l: "No" }].map((o) => (
            <button
              key={o.l}
              type="button"
              onClick={() => onChange(value === o.v ? undefined : o.v)}
              className={`flex-1 rounded-xl border py-2 text-sm transition-colors ${
                value === o.v
                  ? o.v ? "border-pos/40 bg-pos/15 text-pos" : "border-neg/40 bg-neg/15 text-neg"
                  : "border-edge bg-surface text-mute hover:text-sub"
              }`}
            >
              {o.l}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (def.type === "number") {
    return (
      <Field label={label}>
        <NumberInput value={value === undefined ? undefined : Number(value)} onChange={(v) => onChange(v)} />
      </Field>
    );
  }
  if (def.type === "text") {
    return (
      <Field label={label}>
        <Input value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value || undefined)} />
      </Field>
    );
  }
  return (
    <OptionCards
      label={label}
      value={value === undefined ? undefined : String(value)}
      options={def.options ?? []}
      clearable={!def.required}
      onChange={(v) => onChange(v)}
    />
  );
}


/** Inline "+ add" for user-defined chips (violations, emotions). */
function AddChip({ onAdd, label = "Add" }: { onAdd: (v: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState("");
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full border border-dashed border-edge px-3 py-1 text-xs text-mute transition hover:border-mute hover:text-sub"
      >
        + {label}
      </button>
    );
  }
  const commit = () => {
    const clean = val.trim();
    if (clean) onAdd(clean);
    setVal("");
    setOpen(false);
  };
  return (
    <input
      autoFocus
      value={val}
      onChange={(e) => setVal(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); commit(); }
        if (e.key === "Escape") { setVal(""); setOpen(false); }
      }}
      placeholder="Type and press Enter"
      className="w-44 rounded-full border border-accent/60 bg-surface px-3 py-1 text-xs text-ink outline-none"
    />
  );
}

export function TradeModal({
  open,
  onClose,
  existing,
  seed,
  defaultType = "live",
}: {
  open: boolean;
  onClose: () => void;
  existing?: Trade | null;
  seed?: Trade | null;
  defaultType?: TradeType;
}) {
  const accounts = useApp((s) => s.accounts);
  const strategies = useApp((s) => s.strategies);
  const allTrades = useApp((s) => s.trades);
  const selectedAccount = useApp((s) => s.selectedAccountId);
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const addTrade = useApp((s) => s.addTrade);
  const addCustomViolation = useApp((s) => s.addCustomViolation);
  const addCustomEmotion = useApp((s) => s.addCustomEmotion);
  const customViolations = useApp((s) => s.customViolations);
  const customEmotions = useApp((s) => s.customEmotions);
  const allViolations = useMemo(() => [...VIOLATIONS, ...(customViolations ?? [])], [customViolations]);
  const allEmotions = useMemo(() => [...EMOTIONS, ...(customEmotions ?? [])], [customEmotions]);
  const updateTrade = useApp((s) => s.updateTrade);
  const syncIdeaFields = useApp((s) => s.syncIdeaFields);
  const addCustomTag = useApp((s) => s.addCustomTag);
  const allTags = useAllTags();

  const blank = useMemo<Trade>(() => {
    // Inherit your usual setup from the most recent trade so logging is mostly pre-filled.
    const lastActive = [...allTrades]
      .filter((trade) => activeAccounts.some((account) => account.id === trade.accountId))
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    return {
      id: uid(),
      // When "All accounts (active)" is selected, never inherit an archived
      // account from the most recent historical trade.
      accountId: selectedAccount !== "all" && selectedAccount !== "everything"
        ? selectedAccount
        : lastActive?.accountId ?? activeAccounts[0]?.id ?? "",
      type: defaultType,
      pair: "",
      direction: "long",
      date: new Date().toISOString().slice(0, 16) + ":00.000Z",
      rr: 0,
      pnl: 0,
      session: sessionFromDate(new Date()),
      strategyId: lastActive?.strategyId,
      riskPercent: lastActive?.riskPercent,
      tags: [],
      violations: [],
      beforeImageIds: [],
      afterImageIds: [],
      createdAt: new Date().toISOString(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeAccounts]);

  const [t, setT] = useState<Trade>(existing ?? seed ?? blank);
  /** Extra accounts this same setup was executed on (multi-account logging). */
  const [alsoOn, setAlsoOn] = useState<Set<string>>(new Set());
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  /** Off-plan trades still get logged — they just get labelled as such. */
  const [offPlan, setOffPlan] = useState(false);
  const [newTag, setNewTag] = useState("");

  useEffect(() => {
    if (open) {
      setT(existing ? { ...existing } : seed ? { ...seed } : blank);
      setAlsoOn(new Set());
      setOffPlan(existing?.followedPlan === false);
    }
  }, [open, existing, seed, blank]);

  const set = <K extends keyof Trade>(key: K, value: Trade[K]) => setT((prev) => ({ ...prev, [key]: value }));

  // Auto-calc chain: risk% × balance → risk amount; entry/SL/exit → RR; RR × risk → PnL.
  const derive = (n: Trade): Trade => {
    const out = { ...n };
    const acct = accounts.find((a) => a.id === out.accountId);
    // Risk amount from account balance × risk % (so you only set a percentage).
    if (out.riskPercent != null && acct && acct.balance > 0) {
      out.riskAmount = +((acct.balance * out.riskPercent) / 100).toFixed(2);
    }
    if (out.entry != null && out.stopLoss != null && out.exit != null) {
      const risk = Math.abs(out.entry - out.stopLoss);
      if (risk > 0) {
        const reward = out.direction === "long" ? out.exit - out.entry : out.entry - out.exit;
        out.rr = +(reward / risk).toFixed(2);
        delete out.rrUnknown;
      }
    }
    // Never overwrite a synced P&L with 0 × risk while R is still unknown.
    if (!out.rrUnknown && out.riskAmount != null && out.rr != null && !Number.isNaN(out.rr)) {
      out.pnl = +(out.rr * out.riskAmount).toFixed(2);
    }
    return out;
  };
  const setPrice = <K extends keyof Trade>(key: K, value: Trade[K]) => setT((prev) => derive({ ...prev, [key]: value }));
  const setRiskPercent = (v: number | undefined) => setT((prev) => derive({ ...prev, riskPercent: v }));
  const setRiskAmount = (v: number | undefined) => setT((prev) => derive({ ...prev, riskAmount: v, riskPercent: undefined }));
  const setRR = (v: number | undefined) =>
    setT((prev) => {
      const rr = v ?? 0;
      const pnl = prev.riskAmount != null ? +(rr * prev.riskAmount).toFixed(2) : prev.pnl;
      const next = { ...prev, rr, pnl };
      delete next.rrUnknown;
      return next;
    });

  const selectedStrategy = strategies.find((s) => s.id === t.strategyId);
  const planned = plannedRR(t);
  const strategyFields = selectedStrategy?.fields ?? [];

  // Pair picker: your most-used pairs first (one-tap), then common ones; type anything too.
  const { quickPairs, pairOptions } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tr of allTrades) counts.set(tr.pair, (counts.get(tr.pair) ?? 0) + 1);
    const used = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([p]) => p);
    const quick: string[] = [];
    for (const p of [...used, ...COMMON_PAIRS]) {
      if (!quick.includes(p) && quick.length < 6) quick.push(p);
    }
    const options = Array.from(new Set([...used, ...COMMON_PAIRS]));
    return { quickPairs: quick, pairOptions: options };
  }, [allTrades]);

  // One-tap outcome: fills RR, exit reason, and PnL (from risk amount) in a single click.
  const applyOutcome = (kind: "tp" | "sl" | "be") =>
    setT((prev) => {
      const rr = kind === "tp" ? plannedRR(prev) ?? (prev.rr > 0 ? prev.rr : 2) : kind === "sl" ? -1 : 0;
      const exitReason = kind === "tp" ? "Take Profit" : kind === "sl" ? "Stop Loss" : "Breakeven";
      return derive({ ...prev, rr, exitReason });
    });

  const setFieldValue = (fid: string, v: string | number | boolean | undefined) =>
    setT((prev) => {
      const fv = { ...(prev.fieldValues ?? {}) };
      if (v === undefined || v === "") delete fv[fid];
      else fv[fid] = v;
      return { ...prev, fieldValues: fv };
    });

  const toggleChecklistItem = (item: string) =>
    set("checklistDone", (t.checklistDone ?? []).includes(item) ? (t.checklistDone ?? []).filter((x) => x !== item) : [...(t.checklistDone ?? []), item]);

  const toggleTag = (tag: string) =>
    set("tags", t.tags.includes(tag) ? t.tags.filter((x) => x !== tag) : [...t.tags, tag]);

  const toggleViolation = (v: Violation) =>
    set("violations", t.violations.includes(v) ? t.violations.filter((x) => x !== v) : [...t.violations, v]);

  // Universal requireds + whatever the chosen strategy marks required.
  const missing = useMemo(() => {
    const m: string[] = [];
    if (!t.accountId) m.push("Account");
    if (!t.pair.trim()) m.push("Pair");
    if (t.rr === undefined || Number.isNaN(t.rr)) m.push("RR");
    // No thesis, no entry. Your own data: documented setups +1.00R, blank -0.56R.
    // Backtests are exempt — they're practice, not live decisions.
    if (t.type === "live" && !(t.thesis ?? "").trim()) m.push("Thesis");
    // Backtesting is a volume activity — dozens of entries per session. Enforcing
    // the full live checklist there turns research into data entry, so strategy
    // fields and setup grade stay available but optional.
    if (t.type !== "backtest") {
      for (const f of strategyFields) {
        if (f.required) {
          const v = t.fieldValues?.[f.id];
          if (v === undefined || v === "" || v === null) m.push(f.name);
        }
      }
    }
    return m;
  }, [t, strategyFields]);

  /** Sections that only mean something for trades you actually took. */
  const isBacktest = t.type === "backtest";

  const save = async () => {
    setSaveError("");
    if (missing.length > 0) {
      setSaveError(`Complete the required fields: ${missing.join(", ")}`);
      return;
    }

    setSaving(true);
    try {
      const final: Trade = { ...t, pair: t.pair.trim().toUpperCase(), needsReview: undefined };

      if (existing) {
        updateTrade(final);
        syncIdeaFields(final);
        onClose();
        return;
      }

      const extras = [...alsoOn].filter((id) => id && id !== final.accountId);
      if (extras.length === 0) {
        await addTrade(final);
        onClose();
        return;
      }

      const setupId = crypto.randomUUID();
      await addTrade({ ...final, setupId });
      for (const accountId of extras) {
        const acct = accounts.find((a) => a.id === accountId);
        const scaled = derive({
          ...final,
          id: crypto.randomUUID(),
          accountId,
          setupId,
          riskAmount: undefined,
          pnl: 0,
          createdAt: new Date().toISOString(),
          beforeImageIds: [],
          afterImageIds: [],
        });
        if (!acct) continue;
        await addTrade(scaled);
      }
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setSaveError(`Trade could not be saved: ${message}`);
    } finally {
      setSaving(false);
    }
  };

  const review: { key: keyof Trade; label: string }[] = [
    { key: "respectedRisk", label: "Respected Risk" },
    { key: "followedPlan", label: "Followed Plan" },
  ];

  const localDate = t.date ? new Date(t.date) : new Date();
  const dateValue = new Date(localDate.getTime() - localDate.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  return (
    <Modal open={open} onClose={onClose} title={existing ? "Edit trade" : "Log trade"} wide persistent>
      <div className="space-y-6">
        {isBacktest && (
          <div className="rounded-xl border border-edge bg-surface/40 px-4 py-2.5 text-[11px] text-mute">
            <span className="font-medium text-sub">Backtest mode — lean form.</span> Only pair, direction and outcome are
            required. Setup fields stay available for edge research but are optional, and the psychology sections are
            hidden since they only apply to trades you actually placed.
          </div>
        )}
        {/* Decision gate. A reason is always required, but an off-plan trade is
            still a real trade — blocking it would delete the most instructive
            data in the journal. So the gate asks for honesty, not compliance. */}
        {!existing && t.type === "live" && (
          <div className={`rounded-xl border p-4 ${offPlan ? "border-warn/40 bg-warn/[0.06]" : "border-accent/30 bg-accent/5"}`}>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <span className={`text-xs font-semibold uppercase tracking-wider ${offPlan ? "text-warn" : "text-accent"}`}>
                {offPlan ? "Off-plan — what happened?" : "Thesis — why this trade?"}
              </span>
              {!(t.thesis ?? "").trim() && <span className="text-[11px] text-mute">required</span>}
            </div>
            <Textarea
              rows={2}
              value={t.thesis ?? ""}
              onChange={(e) => set("thesis", e.target.value || undefined)}
              placeholder={
                offPlan
                  ? "Be honest: chased the move, revenge after the last loss, boredom, saw it late…"
                  : "Liquidity taken, structure, POI, invalidation — before you enter."
              }
              autoFocus
            />
            <p className="mt-1.5 text-[11px] text-mute">
              {offPlan
                ? "Logging it honestly is what makes the data worth having. These trades are kept separate from your A-setups."
                : "If you can't name the setup, it isn't one. This field is the trade filter, not paperwork."}
            </p>
            <button
              type="button"
              onClick={() => {
                const next = !offPlan;
                setOffPlan(next);
                set("followedPlan", next ? false : undefined);
              }}
              className={`mt-2.5 text-[11px] underline-offset-2 hover:underline ${offPlan ? "text-warn" : "text-mute hover:text-sub"}`}
            >
              {offPlan ? "← Actually this followed my plan" : "This one didn't follow my plan — log it anyway"}
            </button>
            <div className="mt-3 border-t border-accent/20 pt-3">
              <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">How do you feel entering?</div>
              <div className="flex flex-wrap gap-1.5">
                {allEmotions.map((e) => {
                  const on = t.emotionBefore === e;
                  const risky = e === "FOMO" || e === "Revenge" || e === "Frustrated";
                  return (
                    <button
                      key={e}
                      type="button"
                      onClick={() => set("emotionBefore", on ? undefined : e)}
                      className={`rounded-full border px-3 py-1 text-xs transition ${
                        on
                          ? risky
                            ? "border-neg bg-neg/15 text-neg"
                            : "border-pos bg-pos/15 text-pos"
                          : "border-edge text-mute hover:text-sub"
                      }`}
                    >
                      {e}
                    </button>
                  );
                })}
                <AddChip label="emotion" onAdd={(v) => { addCustomEmotion(v); set("emotionBefore", v); }} />
              </div>
              {(t.emotionBefore === "FOMO" || t.emotionBefore === "Revenge" || t.emotionBefore === "Frustrated") && (
                <p className="mt-2 text-[11px] text-neg">
                  You named it — that&apos;s the hard part. Trades entered on this feeling are the ones that cost you. Still a valid setup?
                </p>
              )}
            </div>
          </div>
        )}
        {/* Core */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label="Account">
            <Select value={t.accountId} onChange={(e) => set("accountId", e.target.value)}>
              {activeAccounts.length === 0 && <option value="">No active accounts</option>}
              {(existing ? accounts : activeAccounts).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Pair">
            <Input
              list="pair-options"
              value={t.pair}
              onChange={(e) => set("pair", e.target.value.toUpperCase())}
              placeholder="Type or pick"
            />
            <datalist id="pair-options">
              {pairOptions.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </Field>
          <div>
            <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">Direction</div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setPrice("direction", "long")}
                className={`flex-1 rounded-xl border py-2 text-sm font-medium transition-colors ${
                  t.direction === "long" ? "border-pos/50 bg-pos/20 text-pos" : "border-edge bg-surface text-mute hover:text-sub"
                }`}
              >
                Long
              </button>
              <button
                type="button"
                onClick={() => setPrice("direction", "short")}
                className={`flex-1 rounded-xl border py-2 text-sm font-medium transition-colors ${
                  t.direction === "short" ? "border-neg/50 bg-neg/20 text-neg" : "border-edge bg-surface text-mute hover:text-sub"
                }`}
              >
                Short
              </button>
            </div>
          </div>
          <Field label="Entry date & time">
            <Input type="datetime-local" value={dateValue} onChange={(e) => { const iso = new Date(e.target.value).toISOString(); setT((prev) => ({ ...prev, date: iso, session: sessionFromDate(new Date(iso)) })); }} />
          </Field>
        </div>

        {/* Same setup on several accounts? Link them so edge stats stay honest. */}
        {!existing && accounts.length > 1 && (
          <div className="rounded-xl border border-edge bg-surface/40 px-4 py-3">
            <div className="text-xs font-medium uppercase tracking-wider text-mute">Also taken on</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {activeAccounts.filter((a) => a.id !== t.accountId).map((a) => {
                const on = alsoOn.has(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() =>
                      setAlsoOn((prev) => {
                        const next = new Set(prev);
                        if (next.has(a.id)) next.delete(a.id); else next.add(a.id);
                        return next;
                      })
                    }
                    className={`rounded-full border px-3 py-1 text-xs transition ${on ? "border-accent bg-accent/15 text-accent" : "border-edge text-mute hover:text-sub"}`}
                  >
                    {on ? "✓ " : "+ "}{a.name}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-mute">
              {alsoOn.size > 0
                ? `Logs ${alsoOn.size + 1} linked trades — each sized to its own account balance. Analytics counts this as ONE setup, so your sample size stays honest.`
                : "Took this same idea on other accounts? Tick them — each gets its own P&L, but edge stats count the setup once."}
            </p>
          </div>
        )}

        {/* Quick pairs — one tap */}
        {quickPairs.length > 0 && (
          <div className="-mt-1 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wider text-mute">Quick:</span>
            {quickPairs.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => set("pair", p)}
                className={`rounded-full border px-2.5 py-0.5 font-mono text-xs transition-colors ${
                  t.pair === p ? "border-accent/50 bg-accent/15 text-accent" : "border-edge bg-surface text-sub hover:border-accent/40"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        )}

        <div className="space-y-4">
          <OptionCards label="Session" value={t.session} options={SESSIONS} onChange={(v) => v && set("session", v as Session)} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Strategy">
              <Select value={t.strategyId ?? ""} onChange={(e) => set("strategyId", e.target.value || undefined)}>
                <option value="">None</option>
                {strategies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <OptionCards
              label="Type"
              value={t.type}
              options={[
                { value: "live", label: "Live" },
                { value: "forward", label: "Forward test" },
                { value: "backtest", label: "Backtest" },
              ]}
              onChange={(v) => v && set("type", v as TradeType)}
            />
          </div>
        </div>

        {/* Strategy fields — defined by the selected strategy (any methodology) */}
        {strategyFields.length > 0 && (
          <div className="rounded-xl border border-edge bg-surface/40 p-4">
            <div className="mb-3 text-xs font-medium uppercase tracking-wider text-accent">{selectedStrategy?.name} fields</div>
            <div className="space-y-4">
              {strategyFields.map((f) => (
                <StrategyFieldInput key={f.id} def={f} value={t.fieldValues?.[f.id]} onChange={(v) => setFieldValue(f.id, v)} />
              ))}
            </div>
          </div>
        )}
        {!t.strategyId && (
          <p className="-mt-2 text-xs text-mute">
            Tip: pick a strategy above to capture its custom fields (and feed the Breakdowns analytics). Create strategies under Strategies → templates included for SMC, Breakout, and Supply &amp; Demand.
          </p>
        )}

        {/* Prices & risk */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Field label="Entry"><NumberInput value={t.entry} onChange={(v) => setPrice("entry", v)} /></Field>
          <Field label="Stop loss"><NumberInput value={t.stopLoss} onChange={(v) => setPrice("stopLoss", v)} /></Field>
          <Field label="Take profit"><NumberInput value={t.takeProfit} onChange={(v) => setPrice("takeProfit", v)} /></Field>
          <Field label="Exit"><NumberInput value={t.exit} onChange={(v) => setPrice("exit", v)} /></Field>
          <Field label="Peak R reached">
            <NumberInput
              value={t.maxFavorableR}
              onChange={(v) => set("maxFavorableR", v)}
              placeholder="how far it ran in profit"
            />
          </Field>
          <Field label="Risk %"><NumberInput value={t.riskPercent} onChange={setRiskPercent} /></Field>
          <Field label="Risk amount ($)"><NumberInput value={t.riskAmount} onChange={setRiskAmount} /></Field>
          <Field label="Lot size"><NumberInput value={t.lotSize} onChange={(v) => set("lotSize", v)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="RR"><NumberInput value={t.rr} onChange={setRR} /></Field>
            <Field label="PnL"><NumberInput value={t.pnl} onChange={(v) => set("pnl", v ?? 0)} /></Field>
          </div>
          {t.rrUnknown && (
            <p className="-mt-1 text-xs text-warn">R unknown (no stop loss on sync). Excluded from R stats until you enter RR or a stop loss.</p>
          )}
        </div>
        {(plannedRR(t) !== undefined || (t.entry != null && t.stopLoss != null && t.exit != null)) && (
          <div className="-mt-1 flex flex-wrap gap-4 rounded-xl border border-edge bg-surface/40 px-4 py-2 text-xs">
            {plannedRR(t) !== undefined && (
              <span className="text-mute">Planned RR (entry→TP): <span className="font-mono font-semibold text-ink">{plannedRR(t)!.toFixed(2)}R</span></span>
            )}
            {t.entry != null && t.stopLoss != null && t.exit != null && (
              <span className="text-mute">Realized RR (entry→exit): <span className={`font-mono font-semibold ${signColor(t.rr)}`}>{t.rr.toFixed(2)}R</span></span>
            )}
            {t.riskAmount != null && (
              <span className="text-mute">PnL: <span className={`font-mono font-semibold ${signColor(t.pnl)}`}>{fmtMoney(t.pnl)}</span> <span className="text-mute">(RR × risk)</span></span>
            )}
            {t.entry != null && t.stopLoss != null && t.entry !== t.stopLoss &&
              (t.stopLoss > t.entry ? "short" : "long") !== t.direction && (
                <button
                  type="button"
                  onClick={() => setPrice("direction", t.stopLoss! > t.entry! ? "short" : "long")}
                  className="rounded-lg border border-warn/40 bg-warn/10 px-2 py-0.5 text-warn transition-colors hover:bg-warn/20"
                >
                  Stop is {t.stopLoss > t.entry ? "above" : "below"} entry — looks like a {t.stopLoss > t.entry ? "Short" : "Long"}. Switch?
                </button>
              )}
          </div>
        )}

        {/* One-tap outcome — fills RR + exit reason + PnL */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] uppercase tracking-wider text-mute">Quick outcome:</span>
          <button type="button" onClick={() => applyOutcome("tp")} className="rounded-xl border border-pos/30 bg-pos/10 px-3 py-1.5 text-sm text-pos transition-colors hover:bg-pos/20">
            ✓ Win {planned !== undefined ? `(+${planned.toFixed(1)}R)` : "(TP)"}
          </button>
          <button type="button" onClick={() => applyOutcome("sl")} className="rounded-xl border border-neg/30 bg-neg/10 px-3 py-1.5 text-sm text-neg transition-colors hover:bg-neg/20">
            ✗ Loss (−1R)
          </button>
          <button type="button" onClick={() => applyOutcome("be")} className="rounded-xl border border-edge bg-surface px-3 py-1.5 text-sm text-mute transition-colors hover:text-sub">
            Breakeven
          </button>
          {t.riskAmount ? <span className="text-xs text-mute">PnL auto-fills from risk amount</span> : <span className="text-xs text-mute">Set a risk amount to auto-fill PnL</span>}
        </div>

        {/* Grade · quality · exit */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">Setup grade *</div>
            <div className="flex gap-1.5">
              {GRADES.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => set("grade", t.grade === g ? undefined : (g as Grade))}
                  className={`flex-1 rounded-xl border py-2 font-mono text-sm font-semibold transition-colors ${
                    t.grade === g ? "border-accent/50 bg-accent/15 text-accent" : "border-edge bg-surface text-mute hover:text-sub"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-mute">
              <span>Quality score</span>
              <span className="text-mute normal-case">{t.qualityScore ? QUALITY_LABELS[t.qualityScore] : ""}</span>
            </div>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  title={QUALITY_LABELS[n]}
                  onClick={() => set("qualityScore", t.qualityScore === n ? undefined : n)}
                  className={`flex-1 rounded-xl border py-2 font-mono text-sm transition-colors ${
                    t.qualityScore === n ? "border-accent/50 bg-accent/15 text-accent" : "border-edge bg-surface text-mute hover:text-sub"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
        <OptionCards
          label="Exit reason"
          value={t.exitReason}
          options={EXIT_REASONS}
          clearable
          onChange={(v) => set("exitReason", v as ExitReason | undefined)}
        />

        {/* Planned RR read-out */}
        <div className="flex items-center gap-2 rounded-xl border border-edge bg-surface/50 px-3 py-2 text-sm">
          <span className="text-xs font-medium uppercase tracking-wider text-mute">Planned RR</span>
          {planned !== undefined ? (
            <span className="font-mono text-sub">{planned.toFixed(2)}R <span className="text-mute">from entry / SL / TP</span></span>
          ) : (
            <span className="text-mute">Add entry, stop & target to compute</span>
          )}
        </div>

        {/* Trade review checklist — live only. Discipline questions have no
            meaning on a trade you never actually placed. */}
        {!isBacktest && (
        <div className="rounded-xl border border-edge bg-surface/40 p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-wider text-mute">Trade review</div>
            <span className="font-mono text-xs text-mute">{review.filter((r) => t[r.key] === true).length}/{review.length}</span>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {review.map((r) => {
              const done = t[r.key] === true;
              return (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => set(r.key, (done ? false : true) as never)}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors ${done ? "text-sub" : "text-mute hover:text-sub"}`}
                >
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${done ? "border-accent bg-accent/20 text-accent" : "border-edge"}`}>
                    {done ? "✓" : ""}
                  </span>
                  {r.label}
                </button>
              );
            })}
          </div>
        </div>
        )}

        {/* Strategy checklist (live, only when a strategy with a checklist is selected) */}
        {!isBacktest && selectedStrategy && selectedStrategy.checklist.length > 0 && (
          <div className="rounded-xl border border-edge bg-surface/50 p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-xs font-medium uppercase tracking-wider text-mute">{selectedStrategy.name} checklist</div>
              <span className="font-mono text-xs text-mute">
                {(t.checklistDone ?? []).filter((c) => selectedStrategy.checklist.includes(c)).length}/{selectedStrategy.checklist.length}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {selectedStrategy.checklist.map((item) => {
                const done = (t.checklistDone ?? []).includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleChecklistItem(item)}
                    className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors ${done ? "text-sub" : "text-mute hover:text-sub"}`}
                  >
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${done ? "border-accent bg-accent/20 text-accent" : "border-edge"}`}>
                      {done ? "✓" : ""}
                    </span>
                    {item}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Tags */}
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">Tags</div>
          <div className="flex flex-wrap gap-2">
            {allTags.map((tag) => (
              <TagChip key={tag} tag={tag} active={t.tags.includes(tag)} onClick={() => toggleTag(tag)} />
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <Input
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              placeholder="New tag…"
              className="max-w-44"
              onKeyDown={(e) => {
                if (e.key === "Enter" && newTag.trim()) {
                  e.preventDefault();
                  addCustomTag(newTag);
                  toggleTag(newTag.trim());
                  setNewTag("");
                }
              }}
            />
            <Button
              variant="ghost"
              onClick={() => {
                if (!newTag.trim()) return;
                addCustomTag(newTag);
                toggleTag(newTag.trim());
                setNewTag("");
              }}
            >
              Add tag
            </Button>
          </div>
        </div>

        {/* Psychology */}
        {!isBacktest && (
        <div className="space-y-4">
          {existing && (
            <OptionCards label="Emotion before" value={t.emotionBefore} options={allEmotions} clearable onChange={(v) => set("emotionBefore", v as Emotion | undefined)} />
          )}
          <div>
            <OptionCards label="Emotion after" value={t.emotionAfter} options={allEmotions} clearable onChange={(v) => set("emotionAfter", v as Emotion | undefined)} />
            <div className="mt-2">
              <AddChip label="emotion" onAdd={(v) => { addCustomEmotion(v); set("emotionAfter", v); }} />
            </div>
          </div>
        </div>
        )}

        {/* Rule violations — live only. */}
        {!isBacktest && (
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">Rule violations</div>
          <div className="flex flex-wrap gap-2">
            {allViolations.map((v) => (
              <TagChip key={v} tag={v} active={t.violations.includes(v)} onClick={() => toggleViolation(v)} />
            ))}
            <AddChip label="violation" onAdd={(v) => { addCustomViolation(v); toggleViolation(v); }} />
          </div>
        </div>
        )}

        {/* Narrative */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {(existing || t.type === "backtest") && (
            <Field label="Trade thesis"><Textarea rows={3} value={t.thesis ?? ""} onChange={(e) => set("thesis", e.target.value || undefined)} placeholder="Why this trade, before entry." /></Field>
          )}
          <Field label="Notes"><Textarea rows={3} value={t.notes ?? ""} onChange={(e) => set("notes", e.target.value || undefined)} placeholder="Execution notes." /></Field>
          <Field label="Lessons learned"><Textarea rows={3} value={t.lessons ?? ""} onChange={(e) => set("lessons", e.target.value || undefined)} placeholder="After review." /></Field>
        </div>

        {/* Screenshots */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ImageUploader label="Before screenshots" ids={t.beforeImageIds} onChange={(ids) => set("beforeImageIds", ids)} />
          <ImageUploader label="After screenshots" ids={t.afterImageIds} onChange={(ids) => set("afterImageIds", ids)} />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-edge pt-4">
          <div className="text-xs text-mute">
            {saveError ? (
              <span className="text-neg">{saveError}</span>
            ) : missing.length > 0 ? (
              <span className="text-warn">Required: {missing.join(", ")}</span>
            ) : (
              <span className="text-pos">All required fields complete</span>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving…" : existing ? "Save changes" : "Save trade"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
