"use client";

import { useMemo, useState } from "react";
import { Account, BREACH_RULES, VIOLATIONS } from "@/lib/types";
import { useApp } from "@/stores/useApp";
import { suggestBreach } from "@/lib/breach";
import { fmtMoney, signColor } from "@/lib/metrics";
import { Button, Field, Input, Modal, Textarea } from "@/components/ui/primitives";

const todayKey = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

function Chip({ label, on, onClick, tone }: { label: string; on: boolean; onClick: () => void; tone: "neg" | "warn" }) {
  const onCls = tone === "neg" ? "border-neg/50 bg-neg/15 text-neg" : "border-warn/50 bg-warn/15 text-warn";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs transition-colors ${on ? onCls : "border-edge bg-surface text-sub hover:border-mute hover:text-ink"}`}
    >
      {on ? "✓ " : ""}{label}
    </button>
  );
}

/**
 * Mark a prop account as breached and record why. The form pre-fills from the
 * account's own numbers and trades, says why it suggested each item, and
 * leaves the final call to you.
 */
export function BreachModal({ account, onClose }: { account: Account; onClose: () => void }) {
  const trades = useApp((s) => s.trades);
  const updateAccount = useApp((s) => s.updateAccount);
  const customViolations = useApp((s) => s.customViolations);
  const addCustomViolation = useApp((s) => s.addCustomViolation);
  const existing = account.breach;

  // Default to the last day you traded this account (breaches happen on trading days), else today.
  const defaultDate = useMemo(() => {
    const own = trades.filter((t) => t.accountId === account.id && t.type === "live").map((t) => t.date.slice(0, 10)).sort();
    return own[own.length - 1] ?? todayKey();
  }, [trades, account.id]);

  const [date, setDate] = useState(existing?.date ?? defaultDate);
  const suggestion = useMemo(() => suggestBreach(account, trades, date), [account, trades, date]);
  const [touched, setTouched] = useState(Boolean(existing));
  const [firm, setFirm] = useState<string[]>(existing?.firmRules ?? suggestion.firmRules);
  const [rules, setRules] = useState<string[]>(existing?.rulesBroken ?? suggestion.rulesBroken.map((r) => r.rule));
  const [note, setNote] = useState(existing?.note ?? "");
  const [archive, setArchive] = useState(!account.archived && !existing);
  const [newRule, setNewRule] = useState("");

  const ruleOptions = useMemo(() => {
    const all = [...VIOLATIONS, ...(customViolations ?? [])] as string[];
    for (const r of [...rules, ...suggestion.rulesBroken.map((s) => s.rule)]) if (!all.includes(r)) all.push(r);
    return all;
  }, [customViolations, rules, suggestion]);

  const changeDate = (d: string) => {
    setDate(d);
    // Until you've edited the picks yourself, follow the suggestions for the new day.
    if (!touched && d) {
      const s = suggestBreach(account, trades, d);
      setFirm(s.firmRules);
      setRules(s.rulesBroken.map((r) => r.rule));
    }
  };
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => {
    setTouched(true);
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  };

  const save = () => {
    updateAccount({
      ...account,
      archived: archive ? true : account.archived,
      breach: {
        date,
        firmRules: firm,
        rulesBroken: rules,
        note: note.trim() || undefined,
        markedAt: existing?.markedAt ?? new Date().toISOString(),
      },
    });
    onClose();
  };

  const day = suggestion.day;
  const ccy = account.currency;
  const suggestedFirm = new Set(suggestion.firmRules);
  const whyByRule = new Map(suggestion.rulesBroken.map((r) => [r.rule, r.why]));

  return (
    <Modal open onClose={onClose} title={existing ? `Breach — ${account.name}` : `Mark ${account.name} as breached`} persistent>
      <div className="space-y-5">
        <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[180px_1fr]">
          <Field label="Breached on">
            <Input type="date" value={date} max={todayKey()} onChange={(e) => changeDate(e.target.value)} />
          </Field>
          {day ? (
            <div className="rounded-xl border border-edge bg-surface/40 px-3 py-2 text-xs text-mute">
              {day.date !== date ? <>No trades on that day — last trading day was <span className="text-sub">{day.date}</span>: </> : <>That day: </>}
              <span className="text-sub">{day.trades.length} trade{day.trades.length === 1 ? "" : "s"}</span>,{" "}
              <span className={`font-mono ${signColor(day.pnl)}`}>{fmtMoney(day.pnl, ccy)}</span>
              {day.normalTradesPerDay !== undefined && <> · usually {+day.normalTradesPerDay.toFixed(1)} a day</>}
            </div>
          ) : (
            <div className="text-xs text-mute">No trades logged on this account yet, so nothing to pre-fill.</div>
          )}
        </div>

        <div>
          <div className="mb-1.5 text-[12px] font-medium text-sub">Which firm rule ended it?</div>
          <div className="flex flex-wrap gap-1.5">
            {BREACH_RULES.map((r) => (
              <Chip key={r} label={r} on={firm.includes(r)} tone="neg" onClick={() => toggle(firm, setFirm, r)} />
            ))}
          </div>
          {suggestion.firmRules.length > 0 && (
            <p className="mt-1.5 text-[11px] text-mute">
              Pre-selected from your numbers: {Array.from(suggestedFirm).join(", ")} reached the limit you set on this account.
            </p>
          )}
        </div>

        <div>
          <div className="mb-1.5 text-[12px] font-medium text-sub">Which of your own rules did you break on the way?</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {ruleOptions.map((r) => (
              <Chip key={r} label={r} on={rules.includes(r)} tone="warn" onClick={() => toggle(rules, setRules, r)} />
            ))}
            <input
              value={newRule}
              onChange={(e) => setNewRule(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newRule.trim()) {
                  e.preventDefault();
                  const v = newRule.trim();
                  addCustomViolation(v);
                  setTouched(true);
                  setRules((prev) => (prev.includes(v) ? prev : [...prev, v]));
                  setNewRule("");
                }
              }}
              placeholder="+ add your own, Enter"
              className="w-40 rounded-full border border-dashed border-edge bg-transparent px-3 py-1 text-xs text-ink outline-none placeholder:text-mute focus:border-accent/60"
            />
          </div>
          {whyByRule.size > 0 && (
            <ul className="mt-2 space-y-0.5 text-[11px] text-mute">
              {Array.from(whyByRule.entries()).map(([r, why]) => (
                <li key={r}>
                  <span className="text-sub">{r}</span> — {why}
                </li>
              ))}
            </ul>
          )}
        </div>

        <Field label="What happened?">
          <Textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="The honest version: what you did after the first loss, what you told yourself, what you'd do next time."
          />
        </Field>

        {!account.archived && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-sub">
            <input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} className="accent-[rgb(var(--accent))]" />
            Archive the account too (its trades stay in your history)
          </label>
        )}

        <div className="flex justify-end gap-2 border-t border-edge pt-4">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant={existing ? "primary" : "danger"} onClick={save} disabled={!date}>
            {existing ? "Save" : "Mark as breached"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
