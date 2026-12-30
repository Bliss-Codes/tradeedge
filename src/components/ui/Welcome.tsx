"use client";

import Link from "next/link";
import { Button, Card } from "@/components/ui/primitives";
import { Avatar } from "@/components/ui/Avatars";

const STEPS = [
  { href: "/accounts", title: "Bring in your trades", body: "Import your MT5 history, or connect MT5 so new trades arrive by themselves.", cta: "Add an account", icon: "M12 3v12 M7 10l5 5 5-5 M4 21h16" },
  { href: "/strategies", title: "Describe your strategy", body: "Write your rules once. Every trade is then measured against them.", cta: "Create a strategy", icon: "M9 11l3 3L22 4 M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" },
  { href: "/journal?new=1", title: "Log a trade by hand", body: "Add the entry, stop, result and why you took it.", cta: "Log a trade", icon: "M12 20h9 M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" },
];

/** First screen of an empty journal: the three ways to start, in a sensible order. */
export function Welcome({ name, onSample }: { name?: string; onSample: () => void }) {
  return (
    <div className="mx-auto max-w-3xl py-4 sm:py-10">
      <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.025em] text-ink">Welcome{name ? `, ${name}` : ""}</h1>
      <p className="mt-2 max-w-[56ch] text-[15px] text-sub">Your journal is ready. Start with whichever of these suits you; the numbers appear as soon as there are trades to measure.</p>
      <Card className="mt-7 p-0">
        {STEPS.map((s, i) => (
          <Link key={s.href} href={s.href} className="stagger group flex items-center gap-4 border-t border-edge px-5 py-5 transition-colors first:rounded-t-[14px] first:border-t-0 last:rounded-b-[14px] hover:bg-hover/60" style={{ animationDelay: `${i * 70}ms` }}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={s.icon} /></svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">{s.title}</span>
              <span className="mt-0.5 block text-[13px] text-sub">{s.body}</span>
            </span>
            <span className="hidden shrink-0 text-[13px] font-medium text-accent sm:block">{s.cta}<span className="ml-1.5 inline-block transition-transform group-hover:translate-x-1" aria-hidden="true">→</span></span>
          </Link>
        ))}
      </Card>
      <Link href="/settings" className="group mt-4 flex items-center gap-4 rounded-[20px] border border-edge bg-card px-5 py-4 transition-colors hover:bg-hover/60">
        <Avatar className="h-10 w-10 text-[13px]" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-ink">Choose your name and picture</span>
          <span className="mt-0.5 block text-[13px] text-sub">Pick a ready-made avatar or upload your own photo.</span>
        </span>
        <span className="hidden shrink-0 text-[13px] font-medium text-accent sm:block">Choose<span className="ml-1.5 inline-block transition-transform group-hover:translate-x-1" aria-hidden="true">→</span></span>
      </Link>
      <div className="mt-5 flex flex-wrap items-center gap-3 text-[13px] text-sub">
        Just looking around? <Button size="sm" variant="ghost" onClick={onSample}>Load sample data</Button>
      </div>
    </div>
  );
}
