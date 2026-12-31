"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/stores/useApp";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Avatar, AvatarChoices, useDisplayName } from "@/components/ui/Avatars";

const item = "flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-medium text-sub transition-colors hover:bg-hover hover:text-ink";

function ItemIcon({ d }: { d: string }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

/** Top right: your picture, and a menu with your name, email, settings and sign out. */
export function ProfileMenu() {
  const user = useApp((s) => s.user);
  const signOut = useApp((s) => s.signOut);
  const [open, setOpen] = useState(false);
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
        <div className="auth-note absolute right-0 top-full z-50 mt-2 max-h-[calc(100dvh-80px)] w-[288px] overflow-y-auto rounded-[20px] border border-edge bg-card p-2 shadow-pop">
          <div className="flex items-center gap-3 px-3 pb-3 pt-2">
            <Avatar className="h-11 w-11 text-[14px]" />
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold text-ink">{name}</div>
              <div className="truncate text-[12px] text-mute">{user?.email ?? "Saved in this browser"}</div>
            </div>
          </div>
          <div className="border-t border-edge px-3 pb-2 pt-3">
            <div className="mb-2.5 text-[12px] font-medium text-mute">Choose your picture</div>
            <AvatarChoices compact />
          </div>
          <div className="flex items-center justify-between border-t border-edge px-3 py-2 text-[13px] font-medium text-sub sm:hidden">
            Theme <ThemeToggle />
          </div>
          <div className="border-t border-edge pt-2">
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
    </div>
  );
}
