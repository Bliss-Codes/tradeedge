"use client";

import { ReactNode, useEffect, useState, useRef } from "react";
import { signColor } from "@/lib/metrics";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`premium-card relative rounded-[20px] border border-edge bg-card ${/(^|\s)p-/.test(className) ? "" : "p-5"} ${className}`}>
      {children}
    </div>
  );
}

export function SectionTitle({ children, action, tight = false }: { children: ReactNode; action?: ReactNode; tight?: boolean }) {
  return (
    <div className={`${tight ? "mb-2.5" : "mb-4"} flex min-h-[24px] items-center justify-between gap-3`}>
      <h2 className="section-title text-[15px] font-semibold tracking-tight text-ink">{children}</h2>
      {action}
    </div>
  );
}

/** Page title block shared by every screen. */
export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.02em] text-ink">{title}</h1>
        {description && <p className="mt-1 text-[14px] text-sub">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type ChipTone = "pos" | "neg" | "warn" | "info" | "lime" | "plain";
const CHIP: Record<ChipTone, string> = {
  pos: "bg-pos/12 text-pos", neg: "bg-neg/12 text-neg", warn: "bg-warn/15 text-warn", info: "bg-info/12 text-info",
  lime: "bg-lime text-onlime", plain: "bg-hover text-sub",
};
/** A small icon on a tinted tile. `d` is one or more 24px stroke paths, split by " M". */
export function IconChip({ d, tone = "plain", size = 36 }: { d: string; tone?: ChipTone; size?: number }) {
  return (
    <span className={`chip rounded-xl ${CHIP[tone]}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </span>
  );
}

export function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: number; hint?: string }) {
  return (
    <Card className="min-w-0 p-4">
      <div className="text-[12px] font-medium text-mute">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`truncate font-mono text-xl font-semibold sm:text-2xl ${tone !== undefined ? signColor(tone) : "text-ink"}`}>{value}</span>
        {tone !== undefined && tone !== 0 && <span className={`text-sm ${signColor(tone)}`}>{tone > 0 ? "↑" : "↓"}</span>}
      </div>
      {hint && <div className="mt-1 text-xs text-mute">{hint}</div>}
    </Card>
  );
}

export function Badge({ tone = "neutral", children, className = "" }: { tone?: "neutral" | "pos" | "neg" | "warn" | "info" | "accent"; children: ReactNode; className?: string }) {
  const cls = {
    neutral: "bg-hover text-sub",
    pos: "bg-pos/12 text-pos",
    neg: "bg-neg/12 text-neg",
    warn: "bg-warn/12 text-warn",
    info: "bg-info/12 text-info",
    accent: "bg-accent/12 text-accent",
  }[tone];
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${cls} ${className}`}>{children}</span>;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function Button({
  children,
  onClick,
  variant = "primary",
  className = "",
  disabled,
  loading,
  size = "md",
  title,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "pop" | "ghost" | "danger" | "subtle";
  className?: string;
  disabled?: boolean;
  loading?: boolean;
  size?: "sm" | "md";
  title?: string;
  type?: "button" | "submit";
}) {
  const styles = {
    primary: "bg-fill text-onaccent font-semibold hover:bg-fill/90 active:bg-fill/80",
    pop: "bg-lime text-onlime font-semibold hover:bg-lime/85 active:bg-lime/75",
    ghost: "border border-edge bg-card text-ink hover:bg-hover active:bg-raised",
    danger: "border border-neg/30 text-neg hover:bg-neg/10 active:bg-neg/15",
    subtle: "text-sub hover:bg-hover hover:text-ink",
  }[variant];
  const sizes = size === "sm" ? "h-8 px-3 text-[12px]" : "h-9 px-4 text-[13px]";
  return (
    <button
      type={type}
      disabled={disabled || loading}
      title={title}
      onClick={onClick}
      aria-busy={loading || undefined}
      className={`inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium press disabled:opacity-40 ${sizes} ${styles} ${className}`}
    >
      {loading && <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function TagChip({
  tag,
  active,
  onClick,
  onRemove,
}: {
  tag: string;
  active?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
}) {
  return (
    <span
      onClick={onClick}
      className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
        active
          ? "border-accent/50 bg-accent/15 text-accent"
          : "border-edge bg-surface text-sub hover:border-accent/40 hover:text-ink"
      }`}
    >
      {tag}
      {onRemove && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="text-mute hover:text-neg"
          aria-label={`Remove ${tag}`}
        >
          ×
        </button>
      )}
    </span>
  );
}

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[12px] font-medium text-sub">{label}</span>
      {children}
    </label>
  );
}

export const inputCls =
  "w-full min-h-9 rounded-xl border border-edge bg-surface px-3 py-2 text-[13px] text-ink placeholder:text-faint focus:border-accent/60 focus:outline-none focus:ring-1 focus:ring-accent/40 transition-colors";

/**
 * Number input that keeps the user's raw keystrokes (so "0.02", "1.", "-" mid-typing
 * survive) and only emits a parsed number. Re-syncs when the external value changes
 * to something different from what's typed (e.g. auto-calculated fields).
 */
export function NumberInput({
  value,
  onChange,
  placeholder,
  className = "",
}: {
  value: number | undefined;
  onChange: (n: number | undefined) => void;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState(value === undefined || Number.isNaN(value) ? "" : String(value));
  const focused = useRef(false);

  useEffect(() => {
    if (focused.current) return; // don't fight the user mid-type
    const parsed = text === "" ? undefined : parseFloat(text);
    if (parsed !== value) setText(value === undefined || Number.isNaN(value) ? "" : String(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <input
      type="text"
      inputMode="decimal"
      className={`${inputCls} ${className}`}
      placeholder={placeholder}
      value={text}
      onFocus={() => (focused.current = true)}
      onBlur={() => (focused.current = false)}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw !== "" && !/^-?\d*\.?\d*$/.test(raw)) return; // allow only number-ish input
        setText(raw);
        const n = raw === "" || raw === "-" || raw === "." ? undefined : parseFloat(raw);
        onChange(Number.isNaN(n as number) ? undefined : n);
      }}
    />
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}

type CardOption = string | { value: string; label?: string; hint?: string };

/**
 * Tap-to-select cards/pills — a professional replacement for small dropdowns.
 * Selected option fills with the accent; clicking an active option clears it
 * when `clearable`. Use for short enumerations (sessions, exit reasons, etc.).
 */
export function OptionCards({
  label,
  value,
  options,
  onChange,
  clearable,
  tone = "accent",
}: {
  label?: string;
  value?: string;
  options: readonly CardOption[];
  onChange: (v: string | undefined) => void;
  clearable?: boolean;
  tone?: "accent" | "pos" | "neg";
}) {
  const norm = options.map((o) => (typeof o === "string" ? { value: o, label: o } : { ...o, label: o.label ?? o.value }));
  const toneCls =
    tone === "pos"
      ? "border-pos/50 bg-pos/15 text-pos"
      : tone === "neg"
      ? "border-neg/50 bg-neg/15 text-neg"
      : "border-accent/50 bg-accent/15 text-accent";
  return (
    <div>
      {label && <div className="mb-1.5 text-[12px] font-medium text-sub">{label}</div>}
      <div className="flex flex-wrap gap-1.5">
        {norm.map((o) => {
          const active = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              title={o.hint}
              onClick={() => onChange(clearable && active ? undefined : o.value)}
              className={`rounded-[10px] border px-3 py-1.5 text-[13px] transition-colors ${
                active ? toneCls : "border-edge bg-surface text-mute hover:border-accent/40 hover:text-sub"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Tabs({
  tabs,
  active,
  onChange,
  className = "",
}: {
  tabs: string[];
  active: string;
  onChange: (t: string) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={`tabs inline-flex flex-wrap gap-0.5 rounded-[14px] p-1 ${className ?? ""}`}>
      {tabs.map((t) => (
        <button
          key={t}
          role="tab"
          aria-selected={active === t}
          onClick={() => onChange(t)}
          className={`rounded-[10px] px-3 py-1.5 text-[13px] font-medium transition-colors ${
            active === t ? "tab-on" : "text-mute hover:text-ink"
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
  persistent,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
  persistent?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !persistent && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose, persistent]);

  if (!open) return null;
  return (
    <div className="modal-enter fixed inset-0 !m-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm sm:p-8" role="dialog" aria-modal="true" aria-label={title} onClick={persistent ? undefined : onClose}>
      <div
        className={`mt-4 w-full ${wide ? "max-w-4xl" : "max-w-2xl"} rounded-3xl border border-edge bg-card shadow-pop`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-edge px-6 py-4">
          <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
          <button onClick={onClose} className="-mr-2 rounded-lg p-2 text-mute transition-colors hover:bg-hover hover:text-ink" aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center gap-3 py-14 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-edge bg-surface text-mute" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20V10 M10 20V4 M16 20v-7 M22 20H2" /></svg>
      </div>
      <div className="text-[15px] font-medium text-ink">{title}</div>
      <p className="max-w-sm text-[13px] text-mute">{body}</p>
      {action}
    </Card>
  );
}

export function OutcomePill({ rr, pnl }: { rr: number; pnl: number }) {
  const v = pnl !== 0 ? pnl : rr;
  const label = v > 0 ? "Win" : v < 0 ? "Loss" : "BE";
  const cls = v > 0 ? "bg-pos/15 text-pos" : v < 0 ? "bg-neg/15 text-neg" : "bg-edge text-mute";
  return <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>;
}
