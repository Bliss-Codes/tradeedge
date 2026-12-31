"use client";

import { useRef, useState } from "react";
import { useApp } from "@/stores/useApp";
import { Button } from "@/components/ui/primitives";

// 11 to 15 are the same characters as 6 to 10. The files stay, for anyone who already picked one.
const PRESETS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16, 17, 18, 19, 20].map((n) => `/avatars/avatar-${n}.jpg`);

/** The ready-made pictures are ovals on black: crop inside the oval, which sits at the top in the later ones. */
const cropOf = (src: string) =>
  !src.startsWith("/avatars/") ? "" : /-(1[1-9]|20)\.jpg$/.test(src) ? "origin-top scale-[1.04] object-top" : "scale-[1.06]";

/** What to call the person when they haven't set a name. */
export function useDisplayName() {
  const profile = useApp((s) => s.profile);
  const user = useApp((s) => s.user);
  return profile?.displayName?.trim() || user?.email?.split("@")[0] || "Trader";
}

/** The round picture, or the first two letters of the name when there is none. */
export function Avatar({ className }: { className: string }) {
  const src = useApp((s) => s.profile?.avatarDataUrl);
  const name = useDisplayName();
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full border border-edge bg-hover font-semibold text-accent ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" className={`h-full w-full object-cover ${cropOf(src)}`} /> : name.slice(0, 2).toUpperCase()}
    </span>
  );
}

/** Pick a ready-made picture, upload one, or go back to initials. Saved the moment it is chosen. */
export function AvatarChoices({ compact = false }: { compact?: boolean }) {
  const current = useApp((s) => s.profile?.avatarDataUrl);
  const setProfile = useApp((s) => s.setProfile);
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState(false);

  const choose = (avatarDataUrl: string | undefined) => {
    setProblem(false);
    setProfile({ avatarDataUrl });
  };

  // The avatar travels inside the login, which is sent with every request, so it has to stay tiny.
  const upload = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      const img = await createImageBitmap(picked);
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      canvas.getContext("2d")?.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 64, 64);
      choose(canvas.toDataURL("image/jpeg", 0.75));
    } catch {
      setProblem(true);
    }
  };

  return (
    <div>
      <div className={`grid grid-cols-5 ${compact ? "gap-2.5" : "gap-3"}`}>
        {PRESETS.map((src, i) => (
          <button
            key={src}
            type="button"
            onClick={() => choose(src)}
            aria-pressed={current === src}
            className={`relative aspect-square overflow-hidden rounded-full transition-transform hover:scale-105 ${current === src ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""}`}
            aria-label={`Picture ${i + 1}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" loading="lazy" className={`h-full w-full bg-bg object-cover ${cropOf(src)}`} />
          </button>
        ))}
      </div>
      <div className={`flex flex-wrap items-center ${compact ? "-ml-3 mt-1.5" : "mt-5 gap-2"}`}>
        <Button variant={compact ? "subtle" : "ghost"} onClick={() => file.current?.click()}>Upload photo</Button>
        {current && <Button variant="subtle" onClick={() => choose(undefined)}>Use my initials</Button>}
        {problem && <span role="alert" className="text-[12px] text-neg">That file isn&apos;t a picture this browser can read. Try a JPG or PNG.</span>}
      </div>
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}
