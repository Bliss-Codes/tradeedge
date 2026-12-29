"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Trade,
  TradeType,
  SESSIONS,
  EMOTIONS,
  VIOLATIONS,
  GRADES,
  EXIT_REASONS,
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
import { plannedRR, fmtMoney, fmtR, dedupeBySetup, signColor } from "@/lib/metrics";
import { fieldIndex, impliedDirection, invalidSetupFields, setupQuality } from "@/lib/quality";
import { computePosition } from "@/lib/position";
import { computeChallengeState } from "@/lib/challenge";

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
  /** Session is derived from the entry time; the picker only opens to override it. */
  const [sessionOpen, setSessionOpen] = useState(false);
  /** Optional parts of the form stay folded on a new trade so logging stays short. */
  const [moreExit, setMoreExit] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  /** Risk is one input: a % of the balance, or a cash amount when there's no balance to work from. */
  const [riskInPct, setRiskInPct] = useState(true);

  useEffect(() => {
    if (open) {
      // Notes and lessons are one field now; fold older trades' lessons in so nothing is lost on save.
      const fold = (tr: Trade): Trade => {
        if (!(tr.lessons ?? "").trim()) return tr;
        const notes = [tr.notes, tr.lessons].map((s) => (s ?? "").trim()).filter(Boolean).join("\n\n");
        return { ...tr, notes, lessons: undefined };
      };
      // A new trade inherits your usual risk %; work out the cash amount now so sizing shows straight away.
      setT(existing ? fold({ ...existing }) : seed ? fold({ ...seed }) : derive(blank));
      setAlsoOn(new Set());
      setOffPlan(existing?.followedPlan === false);
      setSessionOpen(false);
      setMoreExit(false);
      setReviewOpen(!!existing);
      const acct = accounts.find((a) => a.id === (existing ?? seed ?? blank).accountId);
      const src = existing ?? seed;
      setRiskInPct(!!acct && acct.balance > 0 && !(src && src.riskAmount != null && src.riskPercent == null));
    }
    // Accounts only seed the risk mode on open; a balance change mustn't reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // Position size for the risk you've set (what the old Calculator page did), plus
  // the Challenge Mode cap when this account is in a challenge.
  const account = accounts.find((a) => a.id === t.accountId);
  const challenge = useMemo(() => (account ? computeChallengeState(account, allTrades) : null), [account, allTrades]);
  const sizing =
    t.pair.trim() && t.riskAmount && t.entry !== undefined && t.stopLoss !== undefined
      ? computePosition({ pair: t.pair, riskAmount: t.riskAmount, entry: t.entry, stopLoss: t.stopLoss, takeProfit: t.takeProfit })
      : null;
  const challengeStandDown = t.type === "live" && challenge !== null && challenge.suggestedRiskAmount <= 0;
  const overChallengeCap =
    challenge && t.riskAmount !== undefined && challenge.suggestedRiskAmount > 0 && t.riskAmount > challenge.suggestedRiskAmount + 0.01;
  const strategyFields = selectedStrategy?.fields ?? [];

  // A setup field answered "No clear …" means there is no setup. Say so at entry,
  // with what such trades have done for you so far.
  const invalidNow = useMemo(() => invalidSetupFields(t, fieldIndex(strategies)), [t, strategies]);
  const hasInvalid = invalidNow.length > 0;
  const invalidHistory = useMemo(
    () => (hasInvalid ? setupQuality(dedupeBySetup(allTrades.filter((x) => x.type === "live" && x.id !== t.id)), strategies) : null),
    [hasInvalid, allTrades, strategies, t.id]
  );
  const implied = impliedDirection(t);
  const directionOff = implied !== undefined && implied !== t.direction;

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
      // Taking a trade your own fields call "no setup" is off-plan by definition.
      if (!existing && final.type === "live" && invalidNow.length > 0) final.followedPlan = false;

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

  const localDate = t.date ? new Date(t.date) : new Date();
  const dateValue = new Date(localDate.getTime() - localDate.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const typeOptions = [
    { value: "live", label: "Live" },
    { value: "forward", label: "Forward test" },
    { value: "backtest", label: "Backtest" },
  ];
  const reactiveEmotion = t.emotionBefore === "FOMO" || t.emotionBefore === "Revenge" || t.emotionBefore === "Frustrated";

  // How-far-it-ran: label the two inputs for the outcome, and say what the numbers mean right away.
  const isLoss = !t.rrUnknown && (t.rr < 0 || (t.exitReason === "Stop Loss" && t.rr === 0)) /* a trailed stop can close in profit */;
  const isWin = !t.rrUnknown && t.rr > 0 && !isLoss;
  const runNotes: { text: string; tone: "warn" | "info" }[] = [];
  if (isWin && t.maxFavorableR != null && t.maxFavorableR < t.rr - 0.01) {
    runNotes.push({ tone: "warn", text: `The best it reached can't be below where you closed (${fmtR(t.rr)}). Check that number.` });
  }
  if (isLoss && t.maxFavorableR != null && t.maxFavorableR >= 1) {
    runNotes.push({ tone: "info", text: `It was up ${fmtR(t.maxFavorableR)} before stopping you out. A breakeven stop at +1R would have saved this one.` });
  }
  if (isLoss && t.maxAfterExitR != null && planned !== undefined && t.maxAfterExitR >= planned - 0.02) {
    runNotes.push({ tone: "warn", text: `After stopping you out it reached your target (${fmtR(planned)}). The stop may be too tight for this setup.` });
  }
  if (isWin && t.maxAfterExitR != null && t.maxAfterExitR - t.rr >= 1) {
    runNotes.push({ tone: "info", text: `It ran ${fmtR(t.maxAfterExitR - t.rr)} past your exit.` });
  }

  return (
    <Modal open={open} onClose={onClose} title={existing ? "Edit trade" : "Log trade"} wide persistent>
      <div className="space-y-7">
        {/* What kind of trade — first, because it changes the rest of the form. */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-xl border border-edge bg-surface/40 p-1">
            {typeOptions.map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => set("type", o.value as TradeType)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  t.type === o.value ? "bg-accent/15 text-accent" : "text-mute hover:text-sub"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          {isBacktest && (
            <span className="text-[11px] text-mute">Backtest: only pair, direction and outcome are required.</span>
          )}
        </div>

        {/* 1 — The trade */}
        <FormSection n={1} title="The trade">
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

          {/* Quick pairs sit right under the pair row — one tap. */}
          {quickPairs.length > 0 && (
            <div className="-mt-1 flex flex-wrap items-center gap-1.5">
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

          <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-2">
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
            {sessionOpen ? (
              <OptionCards label="Session" value={t.session} options={SESSIONS} onChange={(v) => { if (v) { set("session", v as Session); setSessionOpen(false); } }} />
            ) : (
              <div className="flex h-10 items-center gap-2 text-sm">
                <span className="text-xs font-medium uppercase tracking-wider text-mute">Session</span>
                <span className="font-medium text-ink">{t.session}</span>
                <span className="text-xs text-mute">from entry time ·</span>
                <button type="button" onClick={() => setSessionOpen(true)} className="text-xs text-mute underline-offset-2 hover:text-sub hover:underline">
                  change
                </button>
              </div>
            )}
          </div>

          {/* Same setup on several accounts? Link them so edge stats stay honest. */}
          {!existing && activeAccounts.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-mute">Also taken on:</span>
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
                    className={`rounded-full border px-3 py-0.5 text-xs transition ${on ? "border-accent bg-accent/15 text-accent" : "border-edge text-mute hover:text-sub"}`}
                  >
                    {on ? "✓ " : "+ "}{a.name}
                  </button>
                );
              })}
              {alsoOn.size > 0 && (
                <span className="w-full text-[11px] text-mute">
                  Logs {alsoOn.size + 1} linked trades, each sized to its own account. Analytics counts the setup once.
                </span>
              )}
            </div>
          )}
        </FormSection>

        {/* 2 — The plan, as it stood before entry */}
        <FormSection n={2} title="Your plan" hint="before entry">
          {/* Decision gate. A reason is always required, but an off-plan trade is
              still a real trade — blocking it would delete the most instructive
              data in the journal. So the gate asks for honesty, not compliance. */}
          {!existing && t.type === "live" ? (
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
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-mute">
                  {offPlan
                    ? "Logging it honestly is what makes the data worth having."
                    : "If you can't name the setup, it isn't one."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const next = !offPlan;
                    setOffPlan(next);
                    set("followedPlan", next ? false : undefined);
                  }}
                  className={`text-[11px] underline-offset-2 hover:underline ${offPlan ? "text-warn" : "text-mute hover:text-sub"}`}
                >
                  {offPlan ? "← Actually this followed my plan" : "This one didn't follow my plan"}
                </button>
              </div>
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
                          on ? (risky ? "border-neg bg-neg/15 text-neg" : "border-pos bg-pos/15 text-pos") : "border-edge text-mute hover:text-sub"
                        }`}
                      >
                        {e}
                      </button>
                    );
                  })}
                  <AddChip label="emotion" onAdd={(v) => { addCustomEmotion(v); set("emotionBefore", v); }} />
                </div>
                {reactiveEmotion && (
                  <p className="mt-2 text-[11px] text-neg">
                    You named it — that&apos;s the hard part. Trades entered on this feeling are the ones that cost you. Still a valid setup?
                  </p>
                )}
              </div>
            </div>
          ) : (
            <Field label="Trade thesis">
              <Textarea rows={2} value={t.thesis ?? ""} onChange={(e) => set("thesis", e.target.value || undefined)} placeholder="Why this trade, before entry." />
            </Field>
          )}

          {/* Strategy fields — defined by the selected strategy (any methodology) */}
          {strategyFields.length > 0 && (
            <div className="rounded-xl border border-edge bg-surface/40 p-4">
              <div className="mb-3 text-xs font-medium uppercase tracking-wider text-accent">{selectedStrategy?.name} fields</div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {strategyFields.map((f) => (
                  <StrategyFieldInput key={f.id} def={f} value={t.fieldValues?.[f.id]} onChange={(v) => setFieldValue(f.id, v)} />
                ))}
              </div>
            </div>
          )}

          {hasInvalid && !isBacktest && (
            <div className="rounded-xl border border-neg/40 bg-neg/[0.06] p-4 text-sm">
              <div className="text-xs font-semibold uppercase tracking-wider text-neg">No valid setup</div>
              <p className="mt-1.5 text-sub">
                {invalidNow.map((b) => `${b.field}: “${b.value}”`).join(" · ")}. If a field can&apos;t get a real answer, this isn&apos;t your setup.
              </p>
              {invalidHistory && invalidHistory.invalid.total >= 3 && (
                <p className="mt-1.5 text-sub">
                  Your trades like this so far: {invalidHistory.invalid.total} trades, {invalidHistory.invalid.wins} won,{" "}
                  <span className={`font-mono font-semibold ${signColor(invalidHistory.invalid.netRR)}`}>{fmtR(invalidHistory.invalid.netRR)}</span>. Valid setups:{" "}
                  {invalidHistory.valid.total} trades,{" "}
                  <span className={`font-mono font-semibold ${signColor(invalidHistory.valid.netRR)}`}>{fmtR(invalidHistory.valid.netRR)}</span>.
                </p>
              )}
              {!existing && t.type === "live" && <p className="mt-1.5 text-[11px] text-mute">Taken anyway, it&apos;s saved as off-plan.</p>}
            </div>
          )}

          {/* Strategy checklist — ticked at the moment of entry (live only). */}
          {!isBacktest && selectedStrategy && selectedStrategy.checklist.length > 0 && (
            <div className="rounded-xl border border-edge bg-surface/40 p-4">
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

          <div className="max-w-sm">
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
          {strategies.length === 0 && (
            <p className="text-xs text-mute">
              Tip: pick a strategy in step 1 to get its fields and checklist here. Templates for SMC, Breakout and Supply &amp; Demand are under Strategies.
            </p>
          )}
        </FormSection>

        {/* 3 — Prices, risk and size */}
        <FormSection n={3} title="Prices & risk">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <Field label="Entry"><NumberInput value={t.entry} onChange={(v) => setPrice("entry", v)} /></Field>
            <Field label="Stop loss"><NumberInput value={t.stopLoss} onChange={(v) => setPrice("stopLoss", v)} /></Field>
            <Field label="Take profit"><NumberInput value={t.takeProfit} onChange={(v) => setPrice("takeProfit", v)} /></Field>
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-sub">
                <span>{riskInPct ? "Risk %" : `Risk (${account?.currency ?? "$"})`}</span>
                {!!account && account.balance > 0 && (
                  <button
                    type="button"
                    onClick={() => setRiskInPct((v) => !v)}
                    className="text-[11px] font-normal text-mute underline-offset-2 hover:text-sub hover:underline"
                    title={riskInPct ? "Enter the cash amount instead" : "Enter a % of the balance instead"}
                  >
                    {riskInPct ? `in ${account.currency}` : "in %"}
                  </button>
                )}
              </div>
              {riskInPct ? (
                <NumberInput value={t.riskPercent} onChange={setRiskPercent} />
              ) : (
                <NumberInput value={t.riskAmount} onChange={setRiskAmount} />
              )}
            </div>
            <Field label="Lot size"><NumberInput value={t.lotSize} onChange={(v) => set("lotSize", v)} /></Field>
          </div>

          {(planned !== undefined || sizing || t.riskAmount || overChallengeCap || challengeStandDown || directionOff) && (
            <div className="space-y-1.5 rounded-xl border border-edge bg-surface/40 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                {planned !== undefined && (
                  <span className="text-mute">Planned RR <span className="font-mono font-semibold text-ink">{planned.toFixed(2)}R</span></span>
                )}
                {!!t.riskAmount && (
                  <span className="text-mute">
                    Risking <span className="font-mono font-semibold text-ink">{fmtMoney(t.riskAmount, account?.currency ?? "USD")}</span>
                    {riskInPct && t.riskPercent != null ? "" : account && account.balance > 0 ? ` · ${((t.riskAmount / account.balance) * 100).toFixed(2)}% of balance` : ""}
                  </span>
                )}
                {sizing && (
                  <span className="text-mute">
                    Size <span className="font-mono font-semibold text-ink">{sizing.lots.toFixed(2)} lots</span>
                    <span> · {sizing.stopPips.toFixed(1)} pip stop</span>
                  </span>
                )}
                {sizing && sizing.lots > 0 && t.lotSize !== sizing.lots && (
                  <button
                    type="button"
                    onClick={() => set("lotSize", sizing.lots)}
                    className="rounded-lg border border-accent/40 bg-accent/10 px-2 py-0.5 text-accent transition-colors hover:bg-accent/20"
                  >
                    Use {sizing.lots.toFixed(2)} lots
                  </button>
                )}
                {directionOff && implied && (
                  <button
                    type="button"
                    onClick={() => setPrice("direction", implied)}
                    className="rounded-lg border border-warn/40 bg-warn/10 px-2 py-0.5 text-warn transition-colors hover:bg-warn/20"
                  >
                    {t.stopLoss != null && t.stopLoss !== t.entry
                      ? `Stop is ${t.stopLoss > t.entry! ? "above" : "below"} entry`
                      : `Target is ${t.takeProfit! > t.entry! ? "above" : "below"} entry`}{" "}
                    — looks like a {implied === "short" ? "Short" : "Long"}. Switch?
                  </button>
                )}
              </div>
              {sizing?.warnings.map((w) => (
                <div key={w} className="text-warn">{w}</div>
              ))}
              {challengeStandDown && <div className="text-neg">Challenge Mode: no risk available today — stand down.</div>}
              {overChallengeCap && challenge && (
                <div className="text-warn">
                  Above your challenge cap of {fmtMoney(challenge.suggestedRiskAmount, account?.currency ?? "USD")} ({challenge.suggestedRiskPct.toFixed(2)}%) for this trade.
                </div>
              )}
            </div>
          )}
        </FormSection>

        {/* 4 — How it ended */}
        <FormSection n={4} title="Result">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => applyOutcome("tp")} className="rounded-xl border border-pos/30 bg-pos/10 px-3 py-1.5 text-sm text-pos transition-colors hover:bg-pos/20">
              ✓ Hit target {planned !== undefined ? `(+${planned.toFixed(1)}R)` : ""}
            </button>
            <button type="button" onClick={() => applyOutcome("sl")} className="rounded-xl border border-neg/30 bg-neg/10 px-3 py-1.5 text-sm text-neg transition-colors hover:bg-neg/20">
              ✗ Stopped out (−1R)
            </button>
            <button type="button" onClick={() => applyOutcome("be")} className="rounded-xl border border-edge bg-surface px-3 py-1.5 text-sm text-mute transition-colors hover:text-sub">
              Breakeven
            </button>
            <span className="text-xs text-mute">or fill in the exit below</span>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <Field label="Exit price"><NumberInput value={t.exit} onChange={(v) => setPrice("exit", v)} /></Field>
            <Field label="R multiple"><NumberInput value={t.rr} onChange={setRR} /></Field>
            <Field label={`P&L (${account?.currency ?? "$"})`}><NumberInput value={t.pnl} onChange={(v) => set("pnl", v ?? 0)} /></Field>
          </div>
          {t.rrUnknown && (
            <p className="-mt-1 text-xs text-warn">R unknown (no stop loss on sync). Excluded from R stats until you enter R or a stop loss.</p>
          )}
          {/* How far it ran — either side of your exit. Feeds the breakeven, stop and target analysis. */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <RunInput
              label={isLoss ? "How far it ran for you before the stop" : isWin ? "Best it reached before you closed" : "Furthest it ran in your favour"}
              example={isLoss ? "Up +0.8R before stopping out? Enter 0.8" : "Peak before you closed, in R"}
              value={t.maxFavorableR}
              onChange={(v) => set("maxFavorableR", v)}
              trade={t}
            />
            <RunInput
              label={isLoss ? "Where it went after the stop" : t.exitReason === "Take Profit" ? "How far it ran after your TP" : "Furthest it went after you closed"}
              example={isLoss ? "Reversed to +3R after the stop? Enter 3" : "TP at 2R, carried on to 5R? Enter 5"}
              value={t.maxAfterExitR}
              onChange={(v) => set("maxAfterExitR", v)}
              trade={t}
            />
          </div>
          {runNotes.length > 0 && (
            <div className="-mt-1 space-y-0.5 text-xs">
              {runNotes.map((n) => (
                <p key={n.text} className={n.tone === "warn" ? "text-warn" : "text-mute"}>{n.text}</p>
              ))}
            </div>
          )}
          {moreExit ? (
            <OptionCards
              label="Exit reason"
              value={t.exitReason}
              options={EXIT_REASONS}
              clearable
              onChange={(v) => set("exitReason", v as ExitReason | undefined)}
            />
          ) : (
            <MoreButton onClick={() => setMoreExit(true)}>
              Exit reason{t.exitReason ? ` · ${t.exitReason}` : ""}
            </MoreButton>
          )}
        </FormSection>

        {/* 5 — Looking back */}
        <FormSection n={5} title="Review" hint={reviewOpen ? undefined : "optional — easier once it's closed"}>
          {!reviewOpen ? (
            <MoreButton onClick={() => setReviewOpen(true)}>
              Violations, review &amp; lessons, tags, screenshots
              {(t.violations.length > 0 || t.tags.length > 0) && (
                <span className="text-faint"> · {t.violations.length + t.tags.length} picked</span>
              )}
            </MoreButton>
          ) : (<>
          {!isBacktest && existing && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <OptionCards
                label="Did it follow your plan?"
                value={t.followedPlan === undefined ? undefined : t.followedPlan ? "yes" : "no"}
                options={[{ value: "yes", label: "Followed it" }, { value: "no", label: "Broke it" }]}
                clearable
                onChange={(v) => set("followedPlan", v === undefined ? undefined : v === "yes")}
              />
              <OptionCards label="Emotion before" value={t.emotionBefore} options={allEmotions} clearable onChange={(v) => set("emotionBefore", v as Emotion | undefined)} />
            </div>
          )}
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
          <Field label="Review & lessons">
            <Textarea rows={3} value={t.notes ?? ""} onChange={(e) => set("notes", e.target.value || undefined)} placeholder="How it played out, and what you'd do differently." />
          </Field>
          <div>
            <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">Tags</div>
            <div className="flex flex-wrap items-center gap-2">
              {allTags.map((tag) => (
                <TagChip key={tag} tag={tag} active={t.tags.includes(tag)} onClick={() => toggleTag(tag)} />
              ))}
              <AddChip label="tag" onAdd={(v) => { addCustomTag(v); toggleTag(v); }} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <ImageUploader label="Before screenshots" ids={t.beforeImageIds} onChange={(ids) => set("beforeImageIds", ids)} />
            <ImageUploader label="After screenshots" ids={t.afterImageIds} onChange={(ids) => set("afterImageIds", ids)} />
          </div>
          </>)}
        </FormSection>

        <div className="sticky bottom-0 -mx-1 flex items-center justify-between gap-3 border-t border-edge bg-card px-1 pb-1 pt-4">
          <div className="text-xs text-mute">
            {saveError ? (
              <span className="text-neg">{saveError}</span>
            ) : missing.length > 0 ? (
              <span className="text-warn" title={`Required: ${missing.join(", ")}`}>
                <span className="sm:hidden">{missing.length} required left</span>
                <span className="hidden sm:inline">Required: {missing.join(", ")}</span>
              </span>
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

/**
 * A "how far did it run" input. Stored in R; when entry and stop are set you
 * can type the price instead and it converts, since that's what you read off the chart.
 */
function RunInput({
  label,
  example,
  value,
  onChange,
  trade,
}: {
  label: string;
  example: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  trade: Trade;
}) {
  const [byPrice, setByPrice] = useState(false);
  const [price, setPrice] = useState<number | undefined>(undefined);
  const risk = trade.entry != null && trade.stopLoss != null ? Math.abs(trade.entry - trade.stopLoss) : 0;
  const canPrice = risk > 0;
  const toR = (p: number) => +(((trade.direction === "long" ? p - trade.entry! : trade.entry! - p) / risk).toFixed(2));

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px] font-medium text-sub">
        <span>{label}</span>
        {canPrice && (
          <button
            type="button"
            onClick={() => { setByPrice((v) => !v); setPrice(undefined); }}
            className="shrink-0 text-[11px] font-normal text-mute underline-offset-2 hover:text-sub hover:underline"
          >
            {byPrice ? "in R" : "by price"}
          </button>
        )}
      </div>
      {byPrice && canPrice ? (
        <>
          <NumberInput
            value={price}
            onChange={(p) => { setPrice(p); onChange(p === undefined ? undefined : toR(p)); }}
            placeholder="Price it reached"
          />
          <p className="mt-1 text-[11px] text-mute">{value !== undefined ? `= ${value > 0 ? "+" : ""}${value.toFixed(2)}R from entry` : "Converted to R from your entry and stop"}</p>
        </>
      ) : (
        <NumberInput value={value} onChange={onChange} placeholder={example} />
      )}
    </div>
  );
}

/** Opens a folded, optional part of the form. */
function MoreButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-xl border border-dashed border-edge px-3 py-2 text-left text-xs text-mute transition-colors hover:border-mute hover:text-sub"
    >
      + {children}
    </button>
  );
}

/** A numbered step in the trade form, so the long form reads in the order you fill it. */
function FormSection({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2.5 border-b border-edge pb-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent/15 font-mono text-[11px] font-semibold text-accent">{n}</span>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {hint && <span className="text-xs text-mute">{hint}</span>}
      </div>
      {children}
    </section>
  );
}
