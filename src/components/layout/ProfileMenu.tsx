"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "@/stores/useApp";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Avatar, AvatarChoices, useDisplayName } from "@/components/ui/Avatars";

function AvatarPicker({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Drawn on the page itself: the top bar's blur would otherwise trap it inside the bar.
  return createPortal(
    <div className="modal-enter fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Choose your picture" className="w-full max-h-full max-w-[460px] overflow-y-auto rounded-3xl border border-edge bg-card shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-edge px-6 py-4">
          <h3 className="text-[15px] font-semibold text-ink">Choose your picture</h3>
          <button type="button" onClick={onClose} className="-mr-2 rounded-lg p-2 text-mute transition-colors hover:bg-hover hover:text-ink" aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <AvatarChoices onDone={onClose} className="p-6" />
      </div>
    </div>,
    document.body,
  );
}

const item = "flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-medium text-sub transition-colors hover:bg-hover hover:text-ink";

function ItemIcon({ d }: { d: string }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

/** Top right: your picture, and a menu with your name, email, settings and sign out. */
export function ProfileMenu() {
  const user = useApp((s) => s.user);
  const signOut = useApp((s) => s.signOut);
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const name = useDisplayName();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Your profile, ${name}`}
        className="flex h-10 items-center gap-2 rounded-xl px-1 text-mute transition-colors hover:text-ink"
      >
        <Avatar className="h-[34px] w-[34px] text-[12px]" />
        <span className="hidden max-w-[130px] truncate text-[13px] font-medium text-ink xl:block">{name}</span>
        <svg className={`transition-transform ${open ? "rotate-180" : ""}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>

      {open && (
        <div className="auth-note absolute right-0 top-full z-50 mt-2 w-[272px] rounded-[20px] border border-edge bg-card p-2 shadow-pop">
          <div className="flex items-center gap-3 px-3 pb-3 pt-2">
            <Avatar className="h-11 w-11 text-[14px]" />
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold text-ink">{name}</div>
              <div className="truncate text-[12px] text-mute">{user?.email ?? "Saved in this browser"}</div>
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-edge px-3 py-2 text-[13px] font-medium text-sub sm:hidden">
            Theme <ThemeToggle />
          </div>
          <div className="border-t border-edge pt-2">
            <button type="button" className={item} onClick={() => { setOpen(false); setPicking(true); }}>
              <ItemIcon d="M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0" />Change picture
            </button>
            <Link href="/settings" className={item} onClick={() => setOpen(false)}>
              <ItemIcon d="M20 7h-9M14 17H5M17 20a3 3 0 100-6 3 3 0 000 6zM7 10a3 3 0 100-6 3 3 0 000 6z" />Name and settings
            </Link>
            {user && (
              <button type="button" className={item} onClick={() => void signOut()}>
                <ItemIcon d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />Sign out
              </button>
            )}
          </div>
        </div>
      )}
      {picking && <AvatarPicker onClose={() => setPicking(false)} />}
    </div>
  );
}
