"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Pill that opens a themed checklist so several values can be picked at once.
 * The popover is portalled with fixed positioning so scroll containers never clip it.
 */
export function MultiFilterPill({
  label,
  values,
  options,
  onChange,
}: {
  label: string;
  values: string[];
  options: [string, string][]; // [value, display label]
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const active = values.length > 0;

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!popRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    // Close only when the page itself scrolls (the popover is fixed-position).
    // Scrolls inside other elements, such as the tab strip, must not close it.
    const onScroll = (e: Event) => { if (e.target === document || e.target === document.documentElement) setOpen(false); };
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const toggleOpen = () => {
    if (open) { setOpen(false); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 248;
    const height = Math.min(320, options.length * 36 + 52);
    const top = r.bottom + 6 + height > window.innerHeight ? Math.max(8, r.top - height - 6) : r.bottom + 6;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    setPos({ top, left });
    setOpen(true);
  };

  const toggle = (v: string) => onChange(values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);

  const text = !active
    ? label
    : values.length === 1
      ? options.find(([v]) => v === values[0])?.[1] ?? label
      : `${label} · ${values.length}`;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggleOpen}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`relative max-w-[16rem] truncate rounded-[10px] border py-1.5 pl-3.5 pr-8 text-left text-xs outline-none transition ${
          active ? "border-accent/60 bg-accent/10 text-accent" : "border-edge bg-card text-sub hover:border-mute/50"
        }`}
      >
        {text}
        <svg className="pointer-events-none absolute right-3 top-1/2 h-3 w-3 -translate-y-1/2 opacity-60" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            role="listbox"
            aria-multiselectable="true"
            style={{ position: "fixed", top: pos.top, left: pos.left, width: 248 }}
            className="z-[70] overflow-hidden rounded-xl border border-edge bg-card text-ink shadow-xl"
          >
            <div className="max-h-[272px] overflow-y-auto py-1">
              {options.map(([v, l]) => {
                const on = values.includes(v);
                return (
                  <button
                    key={v}
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => toggle(v)}
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-surface"
                  >
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? "border-accent bg-accent text-black" : "border-edge bg-transparent"}`}>
                      {on && (
                        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3.5"><path d="M5 12l5 5 9-10" /></svg>
                      )}
                    </span>
                    <span className="truncate">{l}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-t border-edge px-3 py-2 text-xs">
              <span className="text-mute">{values.length ? `${values.length} selected` : "None selected = all"}</span>
              <button type="button" disabled={!active} onClick={() => onChange([])} className="text-accent disabled:text-mute">Clear</button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
