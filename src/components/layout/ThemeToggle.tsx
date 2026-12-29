"use client";

import { setTheme, THEME_CHOICES, ThemeChoice, useThemeChoice } from "@/lib/theme";

const ICONS: Record<ThemeChoice, JSX.Element> = {
  auto: <><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 010 18z" fill="currentColor" /></>,
  light: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>,
  dark: <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />,
};

/** Auto, light or dark, in one control. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useThemeChoice();
  return (
    <div role="group" aria-label="Theme" className={`theme-switch inline-flex shrink-0 gap-0.5 rounded-xl p-[3px] ${className}`}>
      {THEME_CHOICES.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          title={label}
          aria-label={`${label} theme`}
          aria-pressed={theme === value}
          onClick={() => setTheme(value)}
          className="grid h-[30px] w-8 place-items-center rounded-[9px] text-mute transition-colors hover:text-ink"
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[value]}</svg>
        </button>
      ))}
    </div>
  );
}
