"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { useApp } from "@/stores/useApp";
import { Logo } from "@/components/layout/Logo";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { ProductPreview } from "@/components/auth/ProductPreview";
import { AuthField, AuthProblem, MIN_PASSWORD, looksLikeEmail, passwordStrength, suggestEmail } from "@/lib/auth";

type View = "in" | "up" | "forgot" | "new" | "sent-confirm" | "sent-reset";

const COPY: Record<View, { title: string; body: string }> = {
  in: { title: "Welcome back", body: "Sign in to open your journal." },
  up: { title: "Create your account", body: "All it takes is a name, an email and a password." },
  forgot: { title: "Reset your password", body: "Enter your email and we'll send you a link to choose a new one." },
  new: { title: "Choose a new password", body: "You'll use it the next time you sign in." },
  "sent-confirm": { title: "Check your email", body: "Open the link we sent to finish creating your account." },
  "sent-reset": { title: "Check your email", body: "If there's an account for this address, a reset link is on its way." },
};

const FIELD_ICON = {
  name: "M12 12a4 4 0 100-8 4 4 0 000 8z M4 21a8 8 0 0116 0",
  email: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1z M3.5 6.5l8.5 7 8.5-7",
  password: "M6 11h12a1 1 0 011 1v8a1 1 0 01-1 1H6a1 1 0 01-1-1v-8a1 1 0 011-1z M8 11V7a4 4 0 018 0v4",
};

/** One labelled input with its own message, tall enough for thumbs. */
function TextField({
  id, label, icon, error, hint, trailing, action, inputRef, ...input
}: {
  id: string; label: string; icon: string; error?: string; hint?: ReactNode; trailing?: ReactNode; action?: ReactNode;
  inputRef?: React.Ref<HTMLInputElement>;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium text-ink">{label}</label>
        {action}
      </div>
      <div className="auth-field relative">
        <svg className="auth-icon pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-mute" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icon} /></svg>
        <input
          {...input}
          id={id}
          name={id}
          ref={inputRef}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          className={`auth-input h-12 w-full rounded-xl border bg-card pl-11 pr-3.5 text-[16px] text-ink placeholder:text-faint sm:text-[15px] ${trailing ? "!pr-12" : ""} ${error ? "border-neg" : "border-edge"}`}
        />
        {trailing}
      </div>
      <div id={`${id}-note`} className="text-[13px]">
        {error ? <p className="auth-note mt-1.5 text-neg" role="alert">{error}</p> : hint}
      </div>
    </div>
  );
}

function PasswordField(props: Omit<React.ComponentProps<typeof TextField>, "trailing" | "type">) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);
  return (
    <TextField
      {...props}
      type={show ? "text" : "password"}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      onKeyDown={onKey}
      onKeyUp={onKey}
      hint={<>{caps && <p className="auth-note mt-1.5 text-warn">Caps Lock is on.</p>}{props.hint}</>}
      trailing={
        <button
          type="button"
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          onClick={() => setShow(!show)}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-xl text-mute transition-colors hover:text-ink"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" />
            <circle cx="12" cy="12" r="3" />
            <path className="auth-slash" data-on={show || undefined} pathLength="1" d="M4 3.5l16 17" />
          </svg>
        </button>
      }
    />
  );
}

function Strength({ password, email }: { password: string; email: string }) {
  const { score, label } = passwordStrength(password, email);
  const tone = ["bg-mute", "bg-neg", "bg-warn", "bg-pos"][score];
  return (
    <div className="mt-2 flex items-center gap-3">
      <div className="flex flex-1 gap-1" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} className="h-1 flex-1 overflow-hidden rounded-full bg-edge">
            <span className={`block h-full origin-left rounded-full transition-transform duration-300 ${tone} ${score >= n ? "scale-x-100" : "scale-x-0"}`} />
          </span>
        ))}
      </div>
      <span className="text-[13px] text-sub" aria-live="polite">{label}</span>
    </div>
  );
}

function SubmitButton({ busy, children, busyLabel }: { busy: boolean; children: ReactNode; busyLabel: string }) {
  return (
    <button
      type="submit"
      disabled={busy}
      aria-busy={busy || undefined}
      className="auth-submit flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-lime text-[15px] font-semibold text-onlime disabled:opacity-80"
    >
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {busy ? busyLabel : children}
    </button>
  );
}

const linkCls = "font-medium text-accent underline-offset-4 hover:underline";

/** Sent-email screen: the envelope draws itself; resending waits out a countdown. */
function EmailSent({ email, onResend, onBack }: { email: string; onResend: () => Promise<AuthProblem | null>; onBack: () => void }) {
  const [wait, setWait] = useState(45);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  const resend = async () => {
    setNote(null);
    const p = await onResend();
    setNote(p ? p.message : "Sent again.");
    setWait(45);
  };
  return (
    <div>
      <svg className="auth-mail mb-6 text-accent" width="72" height="56" viewBox="0 0 72 56" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect pathLength="1" x="3" y="5" width="66" height="46" rx="8" />
        <path pathLength="1" d="M6 11l26 20a7 7 0 008 0l26-20" />
      </svg>
      <p className="break-words rounded-xl border border-edge bg-surface px-3.5 py-3 text-[15px] font-medium text-ink">{email}</p>
      <p className="mt-4 text-[14px] text-sub">Nothing after a few minutes? Look in your spam folder, and check the address above is right.</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px]">
        <button type="button" onClick={() => void resend()} disabled={wait > 0} className={wait > 0 ? "text-mute" : linkCls}>
          {wait > 0 ? `Send again in ${wait}s` : "Send again"}
        </button>
        <button type="button" onClick={onBack} className={linkCls}>Use a different email</button>
      </div>
      <p className="mt-3 min-h-5 text-[13px] text-sub" role="status">{note}</p>
    </div>
  );
}

export function AuthScreen() {
  const pathname = usePathname();
  const router = useRouter();
  const signIn = useApp((s) => s.signIn);
  const signUp = useApp((s) => s.signUp);
  const resendConfirmation = useApp((s) => s.resendConfirmation);
  const requestReset = useApp((s) => s.requestPasswordReset);
  const setNewPassword = useApp((s) => s.setNewPassword);
  const signOut = useApp((s) => s.signOut);
  const recovering = useApp((s) => s.recovering);
  const linkFailed = useApp((s) => s.linkFailed);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AuthProblem | null>(null);
  const [tries, setTries] = useState(0); // restarts the shake
  const [sent, setSent] = useState<"confirm" | "reset" | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const page: View = pathname === "/signup" ? "up" : pathname === "/forgot-password" ? "forgot" : "in";
  const view: View = recovering ? "new" : sent ? `sent-${sent}` : page;

  useEffect(() => { setProblem(null); setSent(null); setPassword(""); }, [page, recovering]);

  const title = COPY[view].title;
  useEffect(() => {
    document.title = `${title} · TradeEdge`;
    return () => { document.title = "TradeEdge — Trading Journal & Analytics"; };
  }, [title, pathname]);

  const fail = (p: AuthProblem) => {
    setProblem(p);
    setTries((n) => n + 1);
    if (p.field) form.current?.querySelector<HTMLInputElement>(`#${p.field}`)?.focus();
  };

  const check = (): AuthProblem | null => {
    if (view === "up" && !name.trim()) return { field: "name", message: "Enter the name you'd like to see in your journal." };
    if (view !== "new" && !email.trim()) return { field: "email", message: "Enter your email." };
    if (view !== "new" && !looksLikeEmail(email)) return { field: "email", message: "That doesn't look like a full email address." };
    if (view === "in" && !password) return { field: "password", message: "Enter your password." };
    if ((view === "up" || view === "new") && password.length < MIN_PASSWORD) return { field: "password", message: `Use at least ${MIN_PASSWORD} characters.` };
    return null;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const bad = check();
    if (bad) return fail(bad);
    setProblem(null);
    setBusy(true);
    const to = email.trim();
    try {
      if (view === "up") {
        const r = await signUp(name.trim(), to, password);
        if (r.problem) fail(r.problem);
        else if (r.needsConfirm) setSent("confirm");
      } else {
        const p = view === "in" ? await signIn(to, password) : view === "forgot" ? await requestReset(to) : await setNewPassword(password);
        if (p) fail(p);
        else if (view === "forgot") setSent("reset");
      }
    } finally {
      setBusy(false);
    }
  };

  /** Typing in a field takes its message away, so nobody argues with an error they've already fixed. */
  const typing = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { set(e.target.value); setProblem(null); };
  const errorFor = (f: AuthField) => (problem?.field === f ? problem.message : undefined);
  const typo = view === "up" ? suggestEmail(email) : null;
  const copy = COPY[view];

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink lg:grid lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
      <header className="feature-card flex h-[72px] shrink-0 items-center justify-between px-5 sm:px-8 lg:hidden">
        <Logo className="w-[156px] text-ink" />
        <ThemeToggle />
      </header>

      {/* The product itself, beside the form on a computer */}
      <aside className="auth-stage sticky top-3 m-3 hidden h-[calc(100vh-24px)] min-h-[560px] flex-col overflow-hidden rounded-[28px] px-10 pt-9 lg:flex xl:px-16">
        <Logo className="w-[172px] shrink-0 text-white" />
        <h1 className="mt-8 max-w-[13em] text-[36px] font-semibold leading-[1.08] tracking-[-0.035em] text-[#f2f7f0] xl:text-[44px]">Know exactly what works in your trading.</h1>
        <p className="mt-3.5 max-w-[46ch] text-[16px] leading-relaxed text-[#c0d6c9]">Every trade logged, measured and added up, so your next decision comes from your own numbers.</p>
        <ProductPreview className="mt-8 min-h-0 flex-1 [--s:.56] xl:[--s:.69] min-[1400px]:[--s:.79] min-[1700px]:[--s:.98]" />
      </aside>

      {/* The form */}
      <main className="flex flex-1 flex-col px-5 pb-8 pt-8 sm:px-8 lg:min-h-screen">
        <div className="hidden justify-end lg:flex"><ThemeToggle /></div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col pb-10 pt-4 sm:justify-center sm:pt-0">
          <div key={view} className="auth-view">
            <h2 className="text-[30px] font-semibold leading-tight tracking-[-0.025em] text-ink">{copy.title}</h2>
            <p className="mt-2 text-[15px] text-sub">{copy.body}</p>
          </div>

          {linkFailed && view === "in" && (
            <p className="mt-5 rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-3 text-[14px] text-ink" role="alert">
              That email link has already been used or has run out. Sign in, or <Link href="/forgot-password" className={linkCls}>ask for a new one</Link>.
            </p>
          )}

          {sent ? (
            <div className="auth-view mt-8">
              <EmailSent email={email.trim()} onBack={() => setSent(null)} onResend={() => (sent === "confirm" ? resendConfirmation(email.trim()) : requestReset(email.trim()))} />
            </div>
          ) : (
            <form ref={form} onSubmit={(e) => void submit(e)} noValidate className="mt-8">
              <div key={`${view}-${tries}`} className={tries ? "auth-shake space-y-5" : "auth-view space-y-5"}>
                {view === "up" && (
                  <TextField id="name" label="Name" icon={FIELD_ICON.name} value={name} onChange={typing(setName)} autoComplete="name" maxLength={60} error={errorFor("name")} />
                )}
                {view !== "new" && (
                  <TextField
                    id="email" label="Email" icon={FIELD_ICON.email} type="email" inputMode="email" autoCapitalize="none" spellCheck={false}
                    value={email} onChange={typing(setEmail)} autoComplete="email" error={errorFor("email")}
                    hint={typo && (
                      <p className="auth-note mt-1.5 text-sub">Did you mean <button type="button" onClick={() => setEmail(typo)} className={linkCls}>{typo}</button>?</p>
                    )}
                  />
                )}
                {view !== "forgot" && (
                  <PasswordField
                    id="password"
                    icon={FIELD_ICON.password}
                    label={view === "new" ? "New password" : "Password"}
                    value={password}
                    onChange={typing(setPassword)}
                    autoComplete={view === "in" ? "current-password" : "new-password"}
                    error={errorFor("password")}
                    action={view === "in" ? <Link href="/forgot-password" className="text-[13px] font-medium text-accent underline-offset-4 hover:underline">Forgot password?</Link> : undefined}
                    hint={view === "in" ? undefined : <Strength password={password} email={email} />}
                  />
                )}
              </div>

              {problem && (!problem.field || problem.next) && (
                <div className="auth-note mt-4 rounded-xl border border-neg/30 bg-neg/10 px-3.5 py-3 text-[14px] text-ink" role={problem.field ? undefined : "alert"}>
                  {!problem.field && problem.message}
                  {problem.next === "signin" && <>Is it yours? <Link href="/login" className={linkCls}>Sign in instead</Link>.</>}
                  {problem.next === "resend" && (
                    <> <button type="button" className={linkCls} onClick={async () => { const p = await resendConfirmation(email.trim()); if (p) fail(p); else setSent("confirm"); }}>Send the link again</button></>
                  )}
                </div>
              )}

              <div className="mt-6">
                {view === "in" && <SubmitButton busy={busy} busyLabel="Signing in">Sign in</SubmitButton>}
                {view === "up" && <SubmitButton busy={busy} busyLabel="Creating your account">Create account</SubmitButton>}
                {view === "forgot" && <SubmitButton busy={busy} busyLabel="Sending">Send reset link</SubmitButton>}
                {view === "new" && <SubmitButton busy={busy} busyLabel="Saving">Save and open my journal</SubmitButton>}
              </div>
            </form>
          )}

          <p className="mt-7 text-[14px] text-sub">
            {view === "in" && <>New to TradeEdge? <Link href="/signup" className={linkCls}>Create an account</Link></>}
            {view === "up" && <>Already have an account? <Link href="/login" className={linkCls}>Sign in</Link></>}
            {(view === "forgot" || sent) && <Link href="/login" className={linkCls}>Back to sign in</Link>}
            {view === "new" && <button type="button" className={linkCls} onClick={async () => { await signOut(); router.replace("/login"); }}>Cancel and sign out</button>}
          </p>
        </div>
        <p className="mx-auto flex max-w-[400px] items-center gap-2 text-[13px] text-mute">
          <svg className="shrink-0" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={FIELD_ICON.password} /></svg>
          Your trades stay private unless you share a link.
        </p>
      </main>
    </div>
  );
}
