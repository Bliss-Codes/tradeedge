"use client";

import { dedupeBySetup, ideaKeys } from "@/lib/metrics";
import type { ImportPlan } from "@/lib/mt5report";
import { create } from "zustand";
import { Account, MissedTrade, Snapshot, Strategy, Trade, DayReview, EMPTY_SNAPSHOT, DEFAULT_TAGS, Profile, VIOLATIONS, EMOTIONS } from "@/lib/types";
import { backend } from "@/lib/data/backend";
import { buildSampleData } from "@/lib/data/sample";
import { supabase, isSupabaseEnabled, authLink } from "@/lib/supabase/client";
import { explainAuthError, type AuthProblem } from "@/lib/auth";

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Convert legacy comma/semicolon/pipe-delimited tag strings into real tag arrays. */
export function normalizeTags(tags: unknown): string[] {
  const values = Array.isArray(tags) ? tags : tags == null ? [] : [tags];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    for (const part of String(value).split(/[,;|]/)) {
      const clean = part.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) { seen.add(key); out.push(clean); }
    }
  }
  return out;
}

function normalizeSnapshotTags(snap: Snapshot): Snapshot {
  return {
    ...snap,
    trades: (snap.trades ?? []).map((t) => ({ ...t, tags: normalizeTags(t.tags) })),
    missed: (snap.missed ?? []).map((m) => ({ ...m, tags: normalizeTags(m.tags) })),
    strategies: (snap.strategies ?? []).map((s) => ({ ...s, tags: normalizeTags(s.tags) })),
    customTags: normalizeTags(snap.customTags ?? []),
  };
}

export interface AuthUser {
  id: string;
  email: string | null;
}

interface AppState extends Snapshot {
  hydrated: boolean;
  syncError: string | null;
  clearSyncError: () => void;
  selectedAccountId: string; // "all" (active accounts), "everything" (active + archived) or an account id
  searchOpen: boolean;

  // auth (only meaningful when Supabase is enabled)
  cloud: boolean;
  authReady: boolean;
  user: AuthUser | null;
  /** Arrived from a "reset password" email: ask for a new password before opening the journal. */
  recovering: boolean;
  /** An emailed link was used twice or ran out. */
  linkFailed: boolean;

  initAuth: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<AuthProblem | null>;
  /** needsConfirm: the account exists but its email link has to be opened first. */
  signUp: (name: string, email: string, password: string) => Promise<{ problem: AuthProblem | null; needsConfirm?: boolean }>;
  resendConfirmation: (email: string) => Promise<AuthProblem | null>;
  requestPasswordReset: (email: string) => Promise<AuthProblem | null>;
  /** Finishes a reset. */
  setNewPassword: (password: string) => Promise<AuthProblem | null>;
  /** Changes the password of someone already signed in, who proves it with the current one. */
  changePassword: (current: string, next: string) => Promise<AuthProblem | null>;
  signOut: () => Promise<void>;

  hydrate: () => Promise<void>;
  setSelectedAccount: (id: string) => void;
  setSearchOpen: (open: boolean) => void;

  addTrade: (t: Trade) => Promise<void>;
  updateTrade: (t: Trade) => void;
  deleteTrades: (ids: string[]) => void;
  /** After editing one account's copy of an idea, copy the shared (non-money) details to its other copies. */
  syncIdeaFields: (source: Trade) => void;
  importTrades: (ts: Trade[]) => void;
  /** Apply an MT5 history import: new trades in, matched trades refreshed (your notes kept), account remembers its login. */
  applyMt5Import: (accountId: string, plan: ImportPlan, meta: { login?: string; reportNet?: number }) => void;

  addAccount: (a: Account) => void;
  updateAccount: (a: Account) => void;
  deleteAccount: (id: string) => void;

  addStrategy: (s: Strategy) => void;
  updateStrategy: (s: Strategy) => void;
  deleteStrategy: (id: string) => void;

  addMissed: (m: MissedTrade) => void;
  updateMissed: (m: MissedTrade) => void;
  deleteMissed: (id: string) => void;

  upsertReview: (r: DayReview) => void;
  deleteReview: (id: string) => void;

  addCustomTag: (tag: string) => void;
  setProfile: (patch: Partial<Profile>) => void;
  addCustomViolation: (v: string) => void;
  addCustomEmotion: (v: string) => void;
  addCustomMissedReason: (v: string) => void;

  loadSampleData: () => void;
  restoreBackup: (s: Snapshot) => void;
  clearAll: () => Promise<void>;
}

/** Fire-and-forget cloud writes: log + surface failures instead of swallowing them. */
function reportSync(p: Promise<unknown>) {
  p.catch((e: unknown) => {
    const error = e as {
      message?: string;
      code?: string;
      details?: string;
      hint?: string;
    };
    const parts = [error?.message, error?.code && `code ${error.code}`, error?.details, error?.hint]
      .filter(Boolean)
      .join(" — ");
    const msg = parts || (e instanceof Error ? e.message : "Cloud save failed");
    console.error("TradeEdge cloud sync failed:", e);
    useApp.setState({ syncError: msg });
  });
}

let authStarted = false;

export const useApp = create<AppState>((set, get) => ({
  ...EMPTY_SNAPSHOT,
  hydrated: false,
  syncError: null,
  clearSyncError: () => set({ syncError: null }),
  selectedAccountId: "all",
  searchOpen: false,

  cloud: isSupabaseEnabled,
  authReady: !isSupabaseEnabled,
  user: null,
  recovering: false,
  linkFailed: false,

  initAuth: async () => {
    if (!isSupabaseEnabled || !supabase) {
      set({ authReady: true });
      return;
    }
    if (authStarted) return;
    authStarted = true;
    if (authLink.failed) {
      set({ linkFailed: true });
      window.history.replaceState(null, "", window.location.pathname);
    }
    // The first event carries the session saved in this browser (or none), so the
    // sign-in page never waits on the network. AppShell loads the journal.
    supabase.auth.onAuthStateChange((event, session) => {
      const u = session?.user ? { id: session.user.id, email: session.user.email ?? null } : null;
      const had = get().user?.id;
      if (!u) {
        set({ ...EMPTY_SNAPSHOT, selectedAccountId: "all", hydrated: false, user: null, recovering: false, authReady: true });
        return;
      }
      if (u.id !== had) set({ ...EMPTY_SNAPSHOT, selectedAccountId: "all", hydrated: false });
      set({ user: u, authReady: true });
      if (event === "PASSWORD_RECOVERY" || (event === "INITIAL_SESSION" && authLink.recovery)) set({ recovering: true });
    });
  },

  signIn: async (email, password) => {
    if (!supabase) return explainAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error ? explainAuthError(error) : null;
  },
  signUp: async (name, email, password) => {
    if (!supabase) return { problem: explainAuthError(null) };
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { tradeedge_profile: { displayName: name } }, emailRedirectTo: window.location.origin },
    });
    if (error) return { problem: explainAuthError(error) };
    return { problem: null, needsConfirm: !data.session };
  },
  resendConfirmation: async (email) => {
    if (!supabase) return explainAuthError(null);
    const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: window.location.origin } });
    return error ? explainAuthError(error) : null;
  },
  requestPasswordReset: async (email) => {
    if (!supabase) return explainAuthError(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    return error ? explainAuthError(error) : null;
  },
  setNewPassword: async (password) => {
    if (!supabase) return explainAuthError(null);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return explainAuthError(error);
    set({ recovering: false });
    return null;
  },
  changePassword: async (current, next) => {
    const email = get().user?.email;
    if (!supabase || !email) return explainAuthError(null);
    const check = await supabase.auth.signInWithPassword({ email, password: current });
    if (check.error) {
      const p = explainAuthError(check.error);
      return check.error.code === "invalid_credentials" ? { message: "That isn't your current password." } : p;
    }
    const { error } = await supabase.auth.updateUser({ password: next });
    return error ? explainAuthError(error) : null;
  },
  signOut: async () => {
    if (supabase) await supabase.auth.signOut();
  },

  hydrate: async () => {
    if (isSupabaseEnabled && !get().user) {
      set({ hydrated: true });
      return;
    }
    try {
      const snap = normalizeSnapshotTags(await backend.fetchAll());
      set({ ...EMPTY_SNAPSHOT, ...snap, hydrated: true });
      // Repair legacy records in place without deleting or replacing unrelated data.
      const raw = await backend.fetchAll();
      const changed = snap.trades.filter((t, i) => JSON.stringify(t.tags) !== JSON.stringify(raw.trades?.[i]?.tags));
      if (changed.length) reportSync(backend.upsertTrades(changed));
    } catch {
      set({ hydrated: true });
    }
  },

  setSelectedAccount: (id) => set({ selectedAccountId: id }),
  setSearchOpen: (open) => set({ searchOpen: open }),

  addTrade: async (t) => {
    const clean = { ...t, tags: normalizeTags(t.tags) };
    set((s) => ({ trades: [clean, ...s.trades] }));
    try {
      await backend.upsertTrade(clean);
    } catch (e) {
      reportSync(Promise.reject(e));
      throw e;
    }
  },
  updateTrade: (t) => {
    const clean = { ...t, tags: normalizeTags(t.tags) };
    set((s) => ({ trades: s.trades.map((x) => (x.id === t.id ? clean : x)) }));
    reportSync(backend.upsertTrade(clean));
  },
  deleteTrades: (ids) => {
    const drop = new Set(ids);
    set((s) => ({ trades: s.trades.filter((x) => !drop.has(x.id)) }));
    reportSync(backend.deleteTrades(ids));
  },
  importTrades: (ts) => {
    const clean = ts.map((t) => ({ ...t, tags: normalizeTags(t.tags) }));
    set((s) => ({ trades: [...clean, ...s.trades] }));
    reportSync(backend.upsertTrades(clean));
  },

  syncIdeaFields: (source) => {
    const same = get().trades.filter((t) => t.type === source.type);
    const keys = ideaKeys(same);
    const key = keys.get(source.id);
    if (!key) return;
    const sib = same.filter((t) => t.id !== source.id && keys.get(t.id) === key);
    if (!sib.length) return;
    const shared = {
      strategyId: source.strategyId, grade: source.grade, followedPlan: source.followedPlan, emotionBefore: source.emotionBefore,
      emotionAfter: source.emotionAfter, violations: source.violations, tags: source.tags, notes: source.notes, thesis: source.thesis,
      lessons: source.lessons, checklistDone: source.checklistDone, fieldValues: source.fieldValues,
      beforeImageIds: source.beforeImageIds, afterImageIds: source.afterImageIds, needsReview: source.needsReview,
      // Same chart, same price path: how far it ran is shared by every copy of the idea.
      maxFavorableR: source.maxFavorableR, maxAfterExitR: source.maxAfterExitR,
    };
    const updated = sib.map((t) => ({ ...t, ...shared }));
    const byId = new Map(updated.map((t) => [t.id, t]));
    set((st) => ({ trades: st.trades.map((t) => byId.get(t.id) ?? t) }));
    reportSync(backend.upsertTrades(updated));
  },

  applyMt5Import: (accountId, plan, meta) => {
    const byId = new Map(plan.updates.map((t) => [t.id, { ...t, tags: normalizeTags(t.tags) }]));
    const fresh = plan.creates.map((t) => ({ ...t, tags: normalizeTags(t.tags) }));
    set((s) => ({ trades: [...fresh, ...s.trades.map((t) => byId.get(t.id) ?? t)] }));
    reportSync(backend.upsertTrades([...fresh, ...byId.values()]));
    const acct = get().accounts.find((a) => a.id === accountId);
    if (acct) {
      const next: Account = {
        ...acct,
        mt5Login: meta.login ?? acct.mt5Login,
        lastImport: { at: new Date().toISOString(), positions: plan.created + plan.adopted + plan.refreshed, netPnl: plan.netPnl, from: plan.from, to: plan.to, reportNet: meta.reportNet },
      };
      set((s) => ({ accounts: s.accounts.map((x) => (x.id === accountId ? next : x)) }));
      reportSync(backend.upsertAccount(next));
    }
  },

  addAccount: (a) => {
    set((s) => ({ accounts: [...s.accounts, a] }));
    reportSync(backend.upsertAccount(a));
  },
  updateAccount: (a) => {
    set((s) => ({ accounts: s.accounts.map((x) => (x.id === a.id ? a : x)) }));
    reportSync(backend.upsertAccount(a));
  },
  deleteAccount: (id) => {
    const removedTradeIds = get().trades.filter((t) => t.accountId === id).map((t) => t.id);
    set((s) => ({
      accounts: s.accounts.filter((x) => x.id !== id),
      trades: s.trades.filter((t) => t.accountId !== id),
      selectedAccountId: s.selectedAccountId === id ? "all" : s.selectedAccountId,
    }));
    reportSync(backend.deleteTrades(removedTradeIds));
    reportSync(backend.deleteAccount(id));
  },

  addStrategy: (st) => {
    set((s) => ({ strategies: [...s.strategies, st] }));
    reportSync(backend.upsertStrategy(st));
  },
  updateStrategy: (st) => {
    set((s) => ({ strategies: s.strategies.map((x) => (x.id === st.id ? st : x)) }));
    reportSync(backend.upsertStrategy(st));
  },
  deleteStrategy: (id) => {
    const changed = get()
      .trades.filter((t) => t.strategyId === id)
      .map((t) => ({ ...t, strategyId: undefined }));
    set((s) => ({
      strategies: s.strategies.filter((x) => x.id !== id),
      trades: s.trades.map((t) => (t.strategyId === id ? { ...t, strategyId: undefined } : t)),
    }));
    reportSync(backend.deleteStrategy(id));
    if (changed.length) reportSync(backend.upsertTrades(changed));
  },

  addMissed: (m) => {
    set((s) => ({ missed: [m, ...s.missed] }));
    reportSync(backend.upsertMissed(m));
  },
  updateMissed: (m) => {
    set((s) => ({ missed: s.missed.map((x) => (x.id === m.id ? m : x)) }));
    reportSync(backend.upsertMissed(m));
  },
  deleteMissed: (id) => {
    set((s) => ({ missed: s.missed.filter((x) => x.id !== id) }));
    reportSync(backend.deleteMissed(id));
  },

  upsertReview: (r) => {
    const stamped = { ...r, updatedAt: new Date().toISOString() };
    set((s) => {
      const exists = s.reviews.some((x) => x.id === r.id || x.date === r.date);
      return {
        reviews: exists
          ? s.reviews.map((x) => (x.id === r.id || x.date === r.date ? stamped : x))
          : [stamped, ...s.reviews],
      };
    });
    reportSync(backend.upsertReview(stamped));
  },
  deleteReview: (id) => {
    set((s) => ({ reviews: s.reviews.filter((x) => x.id !== id) }));
    reportSync(backend.deleteReview(id));
  },

  setProfile: (patch) => {
    const next = { ...(get().profile ?? {}), ...patch };
    set({ profile: next });
    reportSync(backend.setProfile(next));
  },

  addCustomViolation: (v) => {
    const clean = v.trim();
    if (!clean) return;
    const existing = get().customViolations ?? [];
    if (existing.includes(clean) || (VIOLATIONS as readonly string[]).includes(clean)) return;
    const next = [...existing, clean];
    const profile = { ...(get().profile ?? {}), customViolations: next };
    set({ customViolations: next, profile });
    reportSync(backend.setProfile(profile));
  },

  addCustomEmotion: (v) => {
    const clean = v.trim();
    if (!clean) return;
    const existing = get().customEmotions ?? [];
    if (existing.includes(clean) || (EMOTIONS as readonly string[]).includes(clean)) return;
    const next = [...existing, clean];
    const profile = { ...(get().profile ?? {}), customEmotions: next };
    set({ customEmotions: next, profile });
    reportSync(backend.setProfile(profile));
  },

  addCustomMissedReason: (v) => {
    const clean = v.trim();
    if (!clean) return;
    const existing = get().profile?.customMissedReasons ?? [];
    const builtIns = ["Sleeping", "Working", "Hesitation", "Did Not See Setup", "News Event", "No Alert", "Other"];
    if (existing.some((x) => x.toLowerCase() === clean.toLowerCase()) || builtIns.some((x) => x.toLowerCase() === clean.toLowerCase())) return;
    const next = [...existing, clean];
    const profile = { ...(get().profile ?? {}), customMissedReasons: next };
    set({ profile });
    reportSync(backend.setProfile(profile));
  },

  addCustomTag: (tag) => {
    const clean = tag.trim();
    if (!clean) return;
    if (get().customTags.includes(clean) || DEFAULT_TAGS.includes(clean)) return;
    const next = [...get().customTags, clean];
    set({ customTags: next });
    reportSync(backend.setCustomTags(next));
  },

  loadSampleData: () => {
    const snap = buildSampleData();
    set({ ...snap, selectedAccountId: "all" });
    reportSync(backend.replaceAll(snap));
  },

  restoreBackup: (snap) => {
    const full = { ...EMPTY_SNAPSHOT, profile: get().profile, ...snap };
    set({ ...full, selectedAccountId: "all" });
    reportSync(backend.replaceAll(full));
  },

  clearAll: async () => {
    // Signed in, the name and avatar belong to the login, not to the journal being cleared.
    set({ ...EMPTY_SNAPSHOT, ...(get().cloud ? { profile: get().profile } : {}), selectedAccountId: "all" });
    await backend.clearAll();
  },
}));

// ── selectors ─────────────────────────────────────────────────────────

/** Currency to display aggregate money in: the selected account's, else the first active account's. */
export function useDisplayCurrency(): string {
  const accounts = useApp((s) => s.accounts);
  const selected = useApp((s) => s.selectedAccountId);
  if (selected !== "all") {
    const a = accounts.find((x) => x.id === selected);
    if (a) return a.currency;
  }
  return accounts.filter((a) => !a.archived)[0]?.currency ?? "USD";
}

/** Selector value meaning every account, archived ones included. */
export const ALL_INCLUDING_ARCHIVED = "everything";

/** Trades visible under the global account selector (live trades only). */
/**
 * Capital stage. Challenge P&L is NOTIONAL — you never receive it, and it is
 * usually traded at a different risk %, so mixing it with funded money makes
 * the equity curve and every money stat meaningless. Funded P&L is the only
 * thing that converts to payouts.
 */
export type CapitalStage = "all" | "funded" | "challenge";

export function stageOf(type: Account["type"]): CapitalStage | "other" {
  if (type === "Funded") return "funded";
  if (type === "Challenge") return "challenge";
  return "other";
}

export function useVisibleTrades(type: Trade["type"] = "live", stage: CapitalStage = "all"): Trade[] {
  const trades = useApp((s) => s.trades);
  const accounts = useApp((s) => s.accounts);
  const selected = useApp((s) => s.selectedAccountId);
  const effective = selected === "all" || selected === ALL_INCLUDING_ARCHIVED || accounts.some((a) => a.id === selected) ? selected : "all";
  const active = accounts.filter((a) => !a.archived);
  const activeIds = new Set(active.map((a) => a.id));
  // Anything other than "All (active)" may include archived accounts, so look them up too.
  const pool = effective === "all" ? active : accounts;
  const stageOk = (accountId: string) => {
    if (stage === "all") return true;
    const acct = pool.find((a) => a.id === accountId);
    return acct ? stageOf(acct.type) === stage : false;
  };
  return trades.filter(
    (t) =>
      t.type === type &&
      (effective === "all" ? activeIds.has(t.accountId) : effective === ALL_INCLUDING_ARCHIVED ? true : t.accountId === effective) &&
      stageOk(t.accountId)
  );
}

export function useAllTags(): string[] {
  const custom = useApp((s) => s.customTags);
  const trades = useApp((s) => s.trades);
  const used = new Set<string>([...DEFAULT_TAGS, ...custom]);
  trades.forEach((t) => normalizeTags(t.tags).forEach((tag) => used.add(tag)));
  return Array.from(used).sort();
}


/**
 * Visible trades with multi-account copies of the same idea collapsed into one.
 * Use for anything that counts or scores trades (win rate, streaks, expectancy);
 * use useVisibleTrades() for per-execution lists and per-account views.
 */
export function useIdeaTrades(type: Trade["type"] = "live", stage: CapitalStage = "all"): Trade[] {
  const visible = useVisibleTrades(type, stage);
  return dedupeBySetup(visible);
}
