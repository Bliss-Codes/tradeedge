"use client";

import { useState } from "react";
import { useApp, uid } from "@/stores/useApp";
import { Account, Payout } from "@/lib/types";
import { fmtMoney } from "@/lib/metrics";
import { payoutTotal } from "@/lib/propBusiness";
import { Button, Field, Input, Modal, NumberInput } from "@/components/ui/primitives";

/** Record the money a funded account actually paid you, and what the challenge cost. */
export function PayoutModal({ account, onClose }: { account: Account; onClose: () => void }) {
  const updateAccount = useApp((s) => s.updateAccount);
  const [fee, setFee] = useState<number | undefined>(account.challengeFee);
  const [payouts, setPayouts] = useState<Payout[]>(account.payouts ?? []);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState<number | undefined>(undefined);
  const [note, setNote] = useState("");

  const add = () => {
    if (!amount || amount <= 0 || !date) return;
    setPayouts((p) => [...p, { id: uid(), date, amount, note: note.trim() || undefined }].sort((a, b) => a.date.localeCompare(b.date)));
    setAmount(undefined);
    setNote("");
  };

  const save = () => {
    updateAccount({ ...account, challengeFee: fee, payouts: payouts.length ? payouts : undefined });
    onClose();
  };

  const paid = payoutTotal({ ...account, payouts });
  const net = paid - (fee ?? 0);

  return (
    <Modal open onClose={onClose} title={`Fees & payouts · ${account.name}`} persistent>
      <div className="space-y-5">
        <p className="text-sm text-sub">
          Profit inside a challenge isn&apos;t money you keep. Record what this account cost and what it paid you, and Accounts shows your real result from prop firms.
        </p>
        <Field label={`Challenge fee (${account.currency})`}>
          <NumberInput value={fee} onChange={setFee} placeholder="What you paid for this account" />
        </Field>

        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-mute">Payouts received</div>
          {payouts.length === 0 ? (
            <p className="text-sm text-mute">None yet.</p>
          ) : (
            <ul className="divide-y divide-edge rounded-xl border border-edge">
              {payouts.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="text-mute">{new Date(p.date + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                  <span className="font-mono text-pos">{fmtMoney(p.amount, account.currency)}</span>
                  {p.note && <span className="truncate text-mute">{p.note}</span>}
                  <button type="button" onClick={() => setPayouts((xs) => xs.filter((x) => x.id !== p.id))} className="ml-auto text-xs text-neg hover:underline">
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[140px_140px_1fr_auto] sm:items-end">
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Amount"><NumberInput value={amount} onChange={setAmount} placeholder="e.g. 300" /></Field>
            <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
            <Button variant="subtle" onClick={add} disabled={!amount || amount <= 0}>Add payout</Button>
          </div>
        </div>

        <div className="rounded-xl border border-edge bg-surface/40 px-4 py-3 text-sm">
          Paid out <span className="font-mono text-ink">{fmtMoney(paid, account.currency)}</span>
          {fee != null && <> − fee <span className="font-mono text-ink">{fmtMoney(fee, account.currency)}</span></>} ={" "}
          <span className={`font-mono font-semibold ${net > 0 ? "text-pos" : net < 0 ? "text-neg" : "text-ink"}`}>{fmtMoney(net, account.currency)}</span> from this account
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2 border-t border-edge pt-4">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={save}>Save</Button>
      </div>
    </Modal>
  );
}
