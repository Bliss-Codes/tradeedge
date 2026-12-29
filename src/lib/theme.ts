import { useSyncExternalStore } from "react";

/** "auto" follows the computer's own light or dark setting. */
export type ThemeChoice = "auto" | "light" | "dark";
export const THEME_CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const KEY = "theme";
const listeners = new Set<() => void>();
let choice: ThemeChoice | null = null;

function read(): ThemeChoice {
  if (choice) return choice;
  try {
    const saved = localStorage.getItem(KEY);
    choice = saved === "light" || saved === "auto" ? saved : "dark";
  } catch {
    choice = "dark";
  }
  return choice;
}

function apply(next: ThemeChoice) {
  const theme = next === "auto" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : next;
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
}

function subscribe(onChange: () => void) {
  const system = matchMedia("(prefers-color-scheme: light)");
  const onSystem = () => { if (read() === "auto") apply("auto"); };
  listeners.add(onChange);
  system.addEventListener("change", onSystem);
  return () => {
    listeners.delete(onChange);
    system.removeEventListener("change", onSystem);
  };
}

export function setTheme(next: ThemeChoice) {
  choice = next;
  try { localStorage.setItem(KEY, next); } catch { /* storage blocked: the choice lasts until reload */ }
  apply(next);
  listeners.forEach((l) => l());
}

/** The saved choice, the same everywhere it is shown. */
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, read, () => "dark");
}
