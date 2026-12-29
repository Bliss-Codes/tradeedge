"use client";

import { FormEvent, useState } from "react";
import { useApp } from "@/stores/useApp";
import { Button, Card, Field, Input, SectionTitle } from "@/components/ui/primitives";
import { MIN_PASSWORD } from "@/lib/auth";

/** Who is signed in, and a way to change the password. Only shown when the journal is in the cloud. */
export function LoginSettings() {
  const user = useApp((s) => s.user);
  const changePassword = useApp((s) => s.changePassword);
  const signOut = useApp((s) => s.signOut);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  if (!user) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) return setNote({ ok: false, text: "Enter your current password." });
    if (next.length < MIN_PASSWORD) return setNote({ ok: false, text: `Use at least ${MIN_PASSWORD} characters for the new password.` });
    setBusy(true);
    setNote(null);
    const p = await changePassword(current, next);
    setBusy(false);
    if (p) return setNote({ ok: false, text: p.message });
    setCurrent(""); setNext(""); setOpen(false);
    setNote({ ok: true, text: "Password changed." });
  };

  return (
    <Card>
      <SectionTitle>Sign-in</SectionTitle>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[12px] text-mute">Signed in as</div>
          <div className="truncate text-[14px] font-medium text-ink">{user.email}</div>
        </div>
        <div className="flex gap-2">
          {!open && <Button variant="ghost" onClick={() => { setOpen(true); setNote(null); }}>Change password</Button>}
          <Button variant="ghost" onClick={() => void signOut()}>Sign out</Button>
        </div>
      </div>
      {open && (
        <form onSubmit={(e) => void submit(e)} className="mt-5 grid gap-4 border-t border-edge pt-5 sm:grid-cols-2">
          <input type="email" autoComplete="username" value={user.email ?? ""} readOnly hidden />
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
          <Field label="New password"><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" loading={busy}>Save password</Button>
            <Button variant="subtle" onClick={() => { setOpen(false); setNote(null); }}>Cancel</Button>
          </div>
        </form>
      )}
      <p className={`text-[13px] ${note ? "mt-3" : ""} ${note?.ok ? "text-pos" : "text-neg"}`} role="status">{note?.text}</p>
    </Card>
  );
}
