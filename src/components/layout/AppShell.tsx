"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useApp, ALL_INCLUDING_ARCHIVED } from "@/stores/useApp";
import { Modal } from "@/components/ui/primitives";
import { fmtTradeR } from "@/lib/metrics";
import { AuthScreen } from "@/components/layout/AuthScreen";
import { ThemeToggle } from "@/components/layout/ThemeToggle";

type NavItem = { href: string; label: string; icon: string };
const NAV_GROUPS: { heading: string; items: NavItem[] }[] = [
  {
    heading: "Overview",
    items: [
      { href: "/", label: "Dashboard", icon: "M3 13h8V3H3v10zm10 8h8V11h-8v10zM3 21h8v-6H3v6zm10-18v6h8V3h-8z" },
      { href: "/journal", label: "Journal", icon: "M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5" },
      { href: "/analytics", label: "Analytics", icon: "M4 20V10 M10 20V4 M16 20v-7 M22 20H2" },
    ],
  },
  {
    heading: "Trading",
    items: [
      { href: "/challenge", label: "Challenge", icon: "M12 22a10 10 0 100-20 10 10 0 000 20z M12 18a6 6 0 100-12 6 6 0 000 12z M12 14a2 2 0 100-4 2 2 0 000 4z" },
      { href: "/accounts", label: "Accounts", icon: "M21 12V7H5a2 2 0 010-4h14v4 M3 5v14a2 2 0 002 2h16v-5 M18 12a2 2 0 000 4h4v-4h-4z" },
      { href: "/strategies", label: "Strategies", icon: "M9 11l3 3L22 4 M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" },
      { href: "/backtesting", label: "Backtesting", icon: "M12 8v4l3 3 M21 12a9 9 0 11-9-9c2.5 0 4.8 1 6.4 2.6L21 8" },
    ],
  },
  {
    heading: "Review",
    items: [
      { href: "/reviews", label: "Reviews", icon: "M12 20h9 M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" },
      { href: "/missed", label: "Missed Trades", icon: "M12 22a10 10 0 100-20 10 10 0 000 20z M4.9 4.9l14.2 14.2" },
    ],
  },
  {
    heading: "System",
    items: [{ href: "/settings", label: "Settings", icon: "M12 15a3 3 0 100-6 3 3 0 000 6z M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" }],
  },
];
/** Pages that draw their own PageHeader; every other page gets a consistent title from the shell. */
const SELF_TITLED = new Set(["/", "/journal", "/analytics", "/accounts", "/missed", "/settings"]);
const AUTH_PAGES = new Set(["/login", "/signup", "/forgot-password"]);
const NAV = NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.heading })));
const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

function Icon({ d, size = 17 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d.split(" M").map((seg, i) => (
        <path key={i} d={(i === 0 ? "" : "M") + seg} />
      ))}
    </svg>
  );
}

/** Sidebar footer: avatar, name, email. Click the avatar to change it, the name to rename. */
function SidebarProfile({ collapsed }: { collapsed: boolean }) {
  const profile = useApp((s) => s.profile);
  const setProfile = useApp((s) => s.setProfile);
  const user = useApp((s) => s.user);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const presetAvatars = Array.from({ length: 20 }, (_, i) => `/avatars/avatar-${i + 1}.jpg`);
  const name = profile?.displayName?.trim() || user?.email?.split("@")[0] || "Trader";

  // The avatar travels inside the login, which is sent with every request, so it has to stay tiny.
  const pickAvatar = async (file: File | undefined) => {
    if (!file) return;
    try {
      const img = await createImageBitmap(file);
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      canvas.getContext("2d")?.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 64, 64);
      setProfile({ avatarDataUrl: canvas.toDataURL("image/jpeg", 0.75) });
    } catch { /* not a picture the browser can read */ }
  };

  return (
    <div className={`flex items-center gap-2.5 ${collapsed ? "justify-center" : ""}`}>
      <button
        onClick={() => setPickerOpen(true)}
        className="group relative h-8 w-8 shrink-0 overflow-hidden rounded-full border border-edge bg-surface"
        title="Choose avatar or upload a photo"
        aria-label="Change avatar"
      >
        {profile?.avatarDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.avatarDataUrl} alt={name} className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-[11px] font-semibold text-mute">{name.slice(0, 2).toUpperCase()}</span>
        )}
      </button>
      {!collapsed && (
        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => { setProfile({ displayName: draft.trim() || undefined }); setEditing(false); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              className="w-full rounded-md border border-edge bg-surface px-1.5 py-0.5 text-[13px] text-ink outline-none"
              aria-label="Display name"
            />
          ) : (
            <button onClick={() => { setDraft(profile?.displayName ?? ""); setEditing(true); }} className="block max-w-full truncate text-left text-[13px] font-medium text-ink hover:text-accent" title="Rename">
              {name}
            </button>
          )}
          {user?.email && <div className="truncate text-[11px] text-mute">{user.email}</div>}
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { void pickAvatar(e.target.files?.[0]); setPickerOpen(false); }} />
      {pickerOpen && (
        <div className="theme-page fixed inset-0 !m-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={() => setPickerOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Choose your avatar" className="w-full max-w-[520px] overflow-hidden rounded-2xl border border-edge bg-card shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-edge px-5 py-4">
              <div>
                <div className="text-[15px] font-semibold text-ink">Choose your avatar</div>
                <div className="mt-0.5 text-[12px] text-mute">Pick an avatar or use your own photo.</div>
              </div>
              <button type="button" onClick={() => setPickerOpen(false)} className="rounded-lg px-2 py-1 text-lg leading-none text-mute hover:bg-hover hover:text-ink" aria-label="Close avatar picker">×</button>
            </div>
            <div className="grid grid-cols-5 gap-3 p-5">
              {presetAvatars.map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => { setProfile({ avatarDataUrl: src }); setPickerOpen(false); }}
                  className={`aspect-square overflow-hidden rounded-full border-2 bg-bg transition-transform hover:scale-105 ${profile?.avatarDataUrl === src ? "border-accent" : "border-edge"}`}
                  title="Select avatar"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-edge px-5 py-3">
              <span className="text-[12px] text-mute">20 preset avatars</span>
              <button type="button" onClick={() => fileRef.current?.click()} className="h-8 rounded-[10px] border border-edge bg-surface px-3 text-[12px] font-medium text-ink hover:border-accent hover:text-accent">Upload photo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Shared by the desktop sidebar and the mobile drawer. */
function SidebarBody({ collapsed, onToggle, onNavigate, showCollapse }: { collapsed: boolean; onToggle?: () => void; onNavigate?: () => void; showCollapse: boolean }) {
  const pathname = usePathname();
  const cloud = useApp((s) => s.cloud);
  const user = useApp((s) => s.user);
  const signOut = useApp((s) => s.signOut);
  return (
    <>
      <div className={`flex h-14 shrink-0 items-center border-b border-edge ${collapsed ? "justify-center" : "justify-between px-4"}`}>
        <Link href="/" onClick={onNavigate} className="flex items-center gap-2.5" aria-label="TradeEdge home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="h-8 w-8 rounded-lg object-cover" />
          {!collapsed && <span className="text-[15px] font-semibold tracking-tight text-ink">TradeEdge</span>}
        </Link>
        {!collapsed && showCollapse && (
          <button onClick={onToggle} className="rounded-md p-1.5 text-mute transition-colors hover:bg-hover hover:text-ink" aria-label="Collapse sidebar" title="Collapse sidebar">
            <Icon d="M15 18l-6-6 6-6" size={16} />
          </button>
        )}
      </div>

      <div className={`shrink-0 ${collapsed ? "px-3 pt-3" : "px-3 pt-3"}`}>
        <Link
          href="/journal?new=1"
          onClick={onNavigate}
          title="New trade"
          className={`flex h-9 items-center justify-center gap-2 rounded-[10px] bg-accent text-[13px] font-semibold text-onaccent transition-colors hover:bg-accent/90 ${collapsed ? "w-full" : "w-full"}`}
        >
          <Icon d="M12 5v14 M5 12h14" size={15} />
          {!collapsed && "New trade"}
        </Link>
      </div>

      <nav aria-label="Main" className={`sidebar-nav flex-1 space-y-4 px-3 pb-3 pt-4 ${collapsed ? "overflow-visible" : "overflow-y-auto"}`}>
        {NAV_GROUPS.map((group) => (
          <div key={group.heading}>
            {!collapsed ? (
              <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">{group.heading}</div>
            ) : (
              <div className="mx-2 mb-1.5 border-t border-edge/70" aria-hidden="true" />
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? item.label : undefined}
                    className={`nav-item group flex h-9 items-center gap-3 rounded-[10px] text-[13px] font-medium transition-colors ${collapsed ? "justify-center px-0" : "px-2.5"} ${
                      active ? "nav-item-active bg-accent/10 text-ink" : "text-sub hover:bg-hover hover:text-ink"
                    }`}
                  >
                    <span className={active ? "text-accent" : "text-mute group-hover:text-sub"}><Icon d={item.icon} /></span>
                    {!collapsed && item.label}
                    {collapsed && (
                      <span role="tooltip" className="pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-lg border border-edge bg-raised px-2.5 py-1.5 text-[12px] font-medium text-ink opacity-0 shadow-pop transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                        {item.label}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className={`shrink-0 space-y-3 border-t border-edge p-3`}>
        <SidebarProfile collapsed={collapsed} />
        <div className={`flex items-center ${collapsed ? "flex-col gap-2" : "justify-between"}`}>
          <ThemeToggle />
          {cloud && user && (
            <button
              onClick={() => void signOut()}
              className="flex h-9 items-center gap-2 rounded-[10px] px-2.5 text-[13px] text-sub transition-colors hover:bg-hover hover:text-ink"
              title="Sign out"
              aria-label="Sign out"
            >
              <Icon d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4 M16 17l5-5-5-5 M21 12H9" size={15} />
              {!collapsed && "Sign out"}
            </button>
          )}
          {showCollapse && collapsed && (
            <button onClick={onToggle} className="rounded-md p-1.5 text-mute transition-colors hover:bg-hover hover:text-ink" aria-label="Expand sidebar" title="Expand sidebar">
              <Icon d="M9 18l6-6-6-6" size={16} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}

function AccountSelector() {
  const accounts = useApp((s) => s.accounts);
  const selected = useApp((s) => s.selectedAccountId);
  const setSelected = useApp((s) => s.setSelectedAccount);

  // Keep the control honest: if the selected account vanished, snap back to All.
  useEffect(() => {
    if (selected !== "all" && selected !== ALL_INCLUDING_ARCHIVED && !accounts.some((a) => a.id === selected)) {
      setSelected("all");
    }
  }, [selected, accounts, setSelected]);

  const value = selected === ALL_INCLUDING_ARCHIVED || (selected !== "all" && accounts.some((a) => a.id === selected)) ? selected : "all";
  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  return (
    <select
      value={value}
      onChange={(e) => setSelected(e.target.value)}
      className="h-9 max-w-[9.5rem] truncate rounded-[10px] border border-edge bg-card px-3 text-[13px] text-ink focus:border-accent/60 focus:outline-none sm:max-w-[16rem]"
      aria-label="Account"
    >
      <option value="all">All accounts (active)</option>
      {(archived.length > 0 || selected === ALL_INCLUDING_ARCHIVED) && <option value={ALL_INCLUDING_ARCHIVED}>All accounts (incl. archived)</option>}
      {active.map((a) => (
        <option key={a.id} value={a.id}>{a.name}</option>
      ))}
      {archived.length > 0 && (
        <optgroup label="Archived">
          {archived.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

function GlobalSearch() {
  const open = useApp((s) => s.searchOpen);
  const setOpen = useApp((s) => s.setSearchOpen);
  const trades = useApp((s) => s.trades);
  const strategies = useApp((s) => s.strategies);
  const accounts = useApp((s) => s.accounts);
  const [q, setQ] = useState("");
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return null;
    const has = (s?: string) => (s ?? "").toLowerCase().includes(needle);
    return {
      trades: trades
        .filter((t) => has(t.pair) || has(t.notes) || has(t.thesis) || has(t.lessons) || t.tags.some((tag) => has(tag)))
        .slice(0, 8),
      strategies: strategies.filter((s) => has(s.name) || has(s.description) || s.tags.some((t) => has(t))).slice(0, 5),
      accounts: accounts.filter((a) => has(a.name) || has(a.broker) || has(a.propFirm)).slice(0, 5),
    };
  }, [q, trades, strategies, accounts]);

  const go = (path: string) => {
    setOpen(false);
    setQ("");
    router.push(path);
  };

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="Search">
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search trades, strategies, accounts, tags, notes…"
        className="w-full rounded-[10px] border border-edge bg-surface px-4 py-3 text-[13px] text-ink placeholder:text-mute focus:border-accent/60 focus:outline-none"
      />
      {results && (
        <div className="mt-4 max-h-80 space-y-4 overflow-y-auto">
          {results.trades.length > 0 && (
            <div>
              <div className="mb-1 text-xs uppercase tracking-wider text-mute">Trades</div>
              {results.trades.map((t) => (
                <button key={t.id} onClick={() => go(`/journal?trade=${t.id}`)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-sub hover:bg-surface">
                  <span>
                    <span className="font-medium text-ink">{t.pair}</span> · {t.direction} · {new Date(t.date).toLocaleDateString()}
                  </span>
                  <span className={`font-mono ${t.rr >= 0 ? "text-pos" : "text-neg"}`}>{fmtTradeR(t)}</span>
                </button>
              ))}
            </div>
          )}
          {results.strategies.length > 0 && (
            <div>
              <div className="mb-1 text-xs uppercase tracking-wider text-mute">Strategies</div>
              {results.strategies.map((s) => (
                <button key={s.id} onClick={() => go("/strategies")} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-sub hover:bg-surface">
                  {s.name}
                </button>
              ))}
            </div>
          )}
          {results.accounts.length > 0 && (
            <div>
              <div className="mb-1 text-xs uppercase tracking-wider text-mute">Accounts</div>
              {results.accounts.map((a) => (
                <button key={a.id} onClick={() => go("/accounts")} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-sub hover:bg-surface">
                  {a.name}
                </button>
              ))}
            </div>
          )}
          {results.trades.length + results.strategies.length + results.accounts.length === 0 && (
            <div className="py-6 text-center text-sm text-mute">No matches. Try a pair, tag, or note keyword.</div>
          )}
        </div>
      )}
    </Modal>
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  const initAuth = useApp((s) => s.initAuth);
  const hydrate = useApp((s) => s.hydrate);
  const hydrated = useApp((s) => s.hydrated);
  const syncError = useApp((s) => s.syncError);
  const clearSyncError = useApp((s) => s.clearSyncError);
  const setSearchOpen = useApp((s) => s.setSearchOpen);
  const cloud = useApp((s) => s.cloud);
  const authReady = useApp((s) => s.authReady);
  const user = useApp((s) => s.user);
  const recovering = useApp((s) => s.recovering);
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [shortcut, setShortcut] = useState("Ctrl K");
  useEffect(() => { if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘K"); }, []);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("te.sidebar") === "collapsed"); } catch { /* storage blocked */ }
  }, []);
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      const next = !c;
      try { localStorage.setItem("te.sidebar", next ? "collapsed" : "open"); } catch { /* storage blocked */ }
      return next;
    });
  };
  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  const signedIn = !cloud || !!user;
  useEffect(() => {
    if (authReady && signedIn && !hydrated) void hydrate();
  }, [authReady, signedIn, hydrated, hydrate]);

  const current = NAV.find((n) => isActive(pathname, n.href));

  // Public read-only share pages render without the app shell or sign-in.
  if (pathname.startsWith("/share/")) return <div className="min-h-screen bg-bg text-ink">{children}</div>;

  // Cloud mode, signed out (or part-way through a password reset) → the sign-in
  // screens instead of the app. Their own pages draw at once, without waiting for the check.
  if (cloud && (recovering || (authReady ? !user : AUTH_PAGES.has(pathname)))) return <AuthScreen />;
  if (cloud && !authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg" aria-busy="true" aria-label="Opening TradeEdge">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/web-app-manifest-192x192.png" alt="" className="loading-dot h-12 w-12 rounded-[14px]" />
      </div>
    );
  }

  return (
    <div className="app-shell app-enter min-h-screen bg-bg text-ink">
      <aside className={`app-sidebar fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-edge lg:flex ${collapsed ? "w-[72px]" : "w-[240px]"}`}>
        <SidebarBody collapsed={collapsed} onToggle={toggleCollapsed} showCollapse />
      </aside>

      {drawer && (
        <div className="fixed inset-0 !m-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} aria-label="Close navigation" />
          <aside className="app-sidebar mobile-drawer-enter relative flex h-full w-[264px] max-w-[85vw] flex-col border-r border-edge">
            <SidebarBody collapsed={false} onNavigate={() => setDrawer(false)} showCollapse={false} />
          </aside>
        </div>
      )}

      <div className={`app-content ${collapsed ? "lg:pl-[72px]" : "lg:pl-[240px]"}`}>
        <header className="app-topbar sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-edge px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setDrawer(true)} className="-ml-1 rounded-lg p-2 text-sub hover:bg-hover hover:text-ink lg:hidden" aria-label="Open navigation">
              <Icon d="M4 6h16 M4 12h16 M4 18h16" size={18} />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
              {current && <span className="hidden text-mute sm:inline">{current.group}</span>}
              {current && <span className="hidden text-faint sm:inline">/</span>}
              <span className="truncate font-semibold text-ink">{current?.label ?? "TradeEdge"}</span>
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSearchOpen(true)}
              className="hidden h-9 items-center gap-2 rounded-[10px] border border-edge bg-card px-3 text-[13px] text-mute transition-colors hover:border-faint hover:text-sub sm:flex"
              aria-label="Search"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></svg>
              Search
              <kbd className="rounded border border-edge bg-surface px-1.5 text-[10px] text-mute">{shortcut}</kbd>
            </button>
            <AccountSelector />
            <div className="lg:hidden"><ThemeToggle /></div>
          </div>
        </header>
        <main className="app-main mx-auto max-w-[1440px] px-4 py-6 lg:px-8 lg:py-8">
          {syncError && (
            <div className="sync-banner mb-5 flex items-center justify-between gap-3 rounded-[10px] border border-neg/30 bg-neg/10 px-4 py-3 text-xs text-neg" role="alert">
              <span>Cloud save failed: {syncError} — your change is only on this device. Check your connection or Supabase setup, then retry.</span>
              <button onClick={clearSyncError} className="shrink-0 rounded-lg border border-neg/40 px-2 py-1 hover:bg-neg/15">Dismiss</button>
            </div>
          )}
          {hydrated ? (
            <>
              {current && !SELF_TITLED.has(current.href) && (
                <h1 className="mb-5 text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink">{current.label}</h1>
              )}
              <div key={pathname} className="page-enter">{children}</div>
            </>
          ) : (
            <div className="space-y-4" aria-busy="true" aria-label="Loading">
              <div className="skeleton h-8 w-56" />
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton h-[104px] rounded-[14px]" />)}</div>
              <div className="skeleton h-[320px] rounded-[14px]" />
            </div>
          )}
        </main>
      </div>
      <GlobalSearch />
    </div>
  );
}
