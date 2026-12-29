"use client";

import { Suspense, useMemo, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useApp, useVisibleTrades, useAllTags, uid } from "@/stores/useApp";
import { Trade, SESSIONS, outcomeOf } from "@/lib/types";
import { fmtDate, fmtMoney, fmtPct, fmtR, signColor, fmtTradeR, ideaGroupSizes, ideaKeys, mergeIdea, computeStats, planCheck } from "@/lib/metrics";
import Link from "next/link";
import { Badge, Button, Card, EmptyState, Input, Modal, OutcomePill, PageHeader, Select, Tabs } from "@/components/ui/primitives";
import { TradeModal } from "@/components/trades/TradeModal";
import { MissedPanel } from "@/components/trades/MissedPanel";
import { TradeDetail } from "@/components/trades/TradeDetail";
import { RiskBanner } from "@/components/layout/RiskBanner";
import { FitTable } from "@/components/ui/FitTable";
import { TradeThumb } from "@/components/trades/TradeThumb";

/** Clone a trade's setup into a fresh trade, clearing the result for re-entry. */
function duplicateSeed(t: Trade): Trade {
  return {
    ...t,
    id: uid(),
    date: new Date().toISOString(),
    rr: 0,
    pnl: 0,
    entry: undefined,
    exit: undefined,
    stopLoss: undefined,
    takeProfit: undefined,
    exitReason: undefined,
    grade: undefined,
    qualityScore: undefined,
    followedPlan: undefined,
    respectedRisk: undefined,
    followedHtfBias: undefined,
    waitedForLiquidity: undefined,
    waitedForConfirmation: undefined,
    checklistDone: [],
    violations: [],
    emotionBefore: undefined,
    emotionAfter: undefined,
    notes: undefined,
    lessons: undefined,
    beforeImageIds: [],
    afterImageIds: [],
    createdAt: new Date().toISOString(),
  };
}

type SortKey = "date" | "rr" | "pnl" | "pair";

function CopiesBadge({ n }: { n?: number }) {
  if (!n || n < 2) return null;
  return (
    <span title={`Same idea taken on ${n} accounts. Counted once in your stats.`} className="rounded-full bg-accent/15 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-accent">
      ×{n} accounts
    </span>
  );
}

/** The R result as a coloured chip, so a good or bad trade reads at a glance. */
function RChip({ trade }: { trade: Trade }) {
  if (trade.rrUnknown) return <span title="No stop loss logged, so R can't be worked out" className="rounded-md bg-hover px-2 py-0.5 text-[12px] font-medium text-mute">No R</span>;
  const tone = trade.rr > 0 ? "bg-pos/15 text-pos" : trade.rr < 0 ? "bg-neg/15 text-neg" : "bg-edge text-sub";
  return <span className={`rounded-md px-2 py-0.5 font-mono text-[13px] font-bold ${tone}`}>{fmtTradeR(trade)}</span>;
}

function GalleryCard({ trade, copies, setup, onOpen }: { trade: Trade; copies?: number; setup?: string; onOpen: () => void }) {
  const long = trade.direction === "long";
  return (
    <button onClick={onOpen} className="premium-card group flex flex-col overflow-hidden rounded-[20px] border border-edge bg-card text-left transition-colors hover:border-accent/50">
      <div className="w-full"><TradeThumb trade={trade} /></div>
      <div className="flex w-full flex-1 flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 text-[15px] font-semibold text-ink">
            {trade.pair}
            <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${long ? "bg-long/12 text-long" : "bg-short/12 text-short"}`}>{long ? "Long" : "Short"}</span>
          </span>
          <span className={`font-mono text-[15px] font-semibold ${signColor(trade.pnl)}`}>{trade.pnl !== 0 ? fmtMoney(trade.pnl) : "—"}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-[12px] text-mute">
          <span className="truncate">{fmtDate(trade.date)}</span>
          <span className="flex shrink-0 items-center gap-1.5"><RChip trade={trade} /><OutcomePill rr={trade.rr} pnl={trade.pnl} /></span>
        </div>
        {setup && <div className="truncate text-[12px] text-sub">{setup}</div>}
        {(trade.needsReview || (copies ?? 0) > 1 || trade.tags.length > 0) && (
          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
            {trade.needsReview && <Badge tone="warn">Review</Badge>}
            <CopiesBadge n={copies} />
            {trade.tags.slice(0, 3).map((t) => (
              <span key={t} className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-sub">{t}</span>
            ))}
            {trade.tags.length > 3 && <span className="text-[11px] text-mute">+{trade.tags.length - 3}</span>}
          </div>
        )}
      </div>
    </button>
  );
}

const JOURNAL_TABS = ["Live", "Backtest", "Missed"] as const;

function JournalInner() {
  const params0 = useSearchParams();
  const [tab, setTab] = useState<string>(() => {
    const t = params0.get("tab");
    return t && (JOURNAL_TABS as readonly string[]).includes(t) ? t : "Live";
  });
  const trades = useVisibleTrades(tab === "Backtest" ? "backtest" : "live");
  const strategies = useApp((s) => s.strategies);
  const deleteTrades = useApp((s) => s.deleteTrades);
  const allTags = useAllTags();
  const params = useSearchParams();

  const [view, setViewState] = useState("Gallery");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("te-journal-layout");
      if (saved === "List" || saved === "Gallery") setViewState(saved);
    } catch {}
  }, []);
  const setView = (v: string) => {
    setViewState(v);
    try { localStorage.setItem("te-journal-layout", v); } catch {}
  };
  const [q, setQ] = useState("");
  const [pair, setPair] = useState("");
  const [reviewOnly, setReviewOnly] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("review") === "1") setReviewOnly(true);
  }, []);
  const [session, setSession] = useState("");
  const [strategy, setStrategy] = useState("");
  const [outcome, setOutcome] = useState("");
  const [tag, setTag] = useState("");
  const [range, setRange] = useState("all");
  /** Filter dropdowns stay folded away until asked for; active ones keep them open. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = [pair, session, strategy, outcome, tag].filter(Boolean).length + (range !== "all" ? 1 : 0);
  const clearFilters = () => { setPair(""); setSession(""); setStrategy(""); setOutcome(""); setTag(""); setRange("all"); };
  const [sort, setSort] = useState<SortKey>("date");
  const [dir, setDir] = useState<1 | -1>(-1);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [logOpen, setLogOpen] = useState(params.get("new") !== null);
  const [editing, setEditing] = useState<Trade | null>(null);
  const [seed, setSeed] = useState<Trade | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string[] | null>(null);
  const [detailId, setDetailId] = useState<string | null>(params.get("trade"));
  const [replay, setReplay] = useState(false);

  const groupSizes = useMemo(() => ideaGroupSizes(trades), [trades]);
  const pairOptions = useMemo(() => Array.from(new Set(trades.map((t) => t.pair))).sort(), [trades]);
  const lastTrade = useMemo(() => [...trades].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null, [trades]);

  const fills = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const now = Date.now();
    const days = range === "all" ? Infinity : parseInt(range, 10);
    const cutoff = days === Infinity ? -Infinity : now - days * 86400000;
    let list = trades.filter((t) => {
      if (needle) {
        const hay = `${t.pair} ${t.notes ?? ""} ${t.thesis ?? ""} ${t.lessons ?? ""} ${t.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      if (reviewOnly && !t.needsReview) return false;
      if (pair && t.pair !== pair) return false;
      if (session && t.session !== session) return false;
      if (strategy && t.strategyId !== strategy) return false;
      if (outcome && outcomeOf(t) !== outcome) return false;
      if (tag && !t.tags.includes(tag)) return false;
      if (new Date(t.date).getTime() < cutoff) return false;
      return true;
    });
    list = [...list].sort((a, b) => {
      const v =
        sort === "date" ? a.date.localeCompare(b.date) :
        sort === "pair" ? a.pair.localeCompare(b.pair) :
        sort === "rr" ? a.rr - b.rr : a.pnl - b.pnl;
      return v * dir;
    });
    return list;
  }, [trades, q, reviewOnly, pair, session, strategy, outcome, tag, range, sort, dir]);
  const reviewCount = useMemo(() => trades.filter((t) => t.needsReview).length, [trades]);

  /** One row per idea: the same setup on several accounts is a single trade whose P&L is the sum of its fills. */
  const { filtered, membersOf } = useMemo(() => {
    const keys = ideaKeys(trades);
    const buckets = new Map<string, Trade[]>();
    for (const t of fills) {
      const k = keys.get(t.id) ?? t.id;
      buckets.set(k, [...(buckets.get(k) ?? []), t]);
    }
    const rows: Trade[] = [];
    const members = new Map<string, Trade[]>();
    const seen = new Set<string>();
    for (const t of fills) {
      const k = keys.get(t.id) ?? t.id;
      if (seen.has(k)) continue;
      seen.add(k);
      const group = buckets.get(k) ?? [t];
      const row = mergeIdea(group);
      rows.push(row);
      members.set(row.id, group);
    }
    return { filtered: rows, membersOf: members };
  }, [fills, trades]);
  const accountsList = useApp((s) => s.accounts);
  const acctLabel = (t: Trade) => {
    const g = membersOf.get(t.id) ?? [t];
    const names = Array.from(new Set(g.map((x) => accountsList.find((a) => a.id === x.accountId)?.name ?? "—")));
    return names.length > 1 ? `${names.length} accounts` : names[0];
  };
  const acctTitle = (t: Trade) => (membersOf.get(t.id) ?? [t]).map((x) => `${accountsList.find((a) => a.id === x.accountId)?.name ?? "—"}: ${fmtMoney(x.pnl)}`).join("\n");
  const [deleteRows, setDeleteRows] = useState(0);
  const askDelete = (ids: string[]) => {
    const all = Array.from(new Set(ids.flatMap((id) => [id, ...(membersOf.get(id) ?? []).map((m) => m.id)])));
    setDeleteRows(ids.length);
    setDeleteTarget(all);
  };

  const detail = trades.find((t) => t.id === detailId) ?? null;
  /** Step through the same filtered, sorted list the user is looking at. */
  const detailIndex = detail ? filtered.findIndex((t) => t.id === detail.id) : -1;

  const toggleSort = (key: SortKey) => {
    if (sort === key) setDir((d) => (d === 1 ? -1 : 1));
    else {
      setSort(key);
      setDir(-1);
    }
  };

  const toggleCheck = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const Th = ({ label, k, cls = "", num = false }: { label: string; k?: SortKey; cls?: string; num?: boolean }) => (
    <th
      className={`${num ? "num-col" : ""} ${cls} ${k ? "cursor-pointer select-none hover:text-sub" : ""}`}
      onClick={k ? () => toggleSort(k) : undefined}
      aria-sort={k && sort === k ? (dir === -1 ? "descending" : "ascending") : undefined}
    >
      {label} {k && sort === k ? (dir === -1 ? "↓" : "↑") : ""}
    </th>
  );
  const summary = useMemo(() => computeStats(filtered), [filtered]);
  const sharedIdeas = filtered.filter((r) => (membersOf.get(r.id)?.length ?? 1) > 1).length;
  const timeOf = (iso: string) => (iso.length > 10 ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Journal"
        description={tab === "Missed" ? "Setups you saw but didn't take, and why. Only real, valid setups count." : `${trades.length} trades logged, every fill with its real numbers`}
        actions={
          <>
            <Link href="/accounts"><Button variant="ghost">Import history</Button></Link>
            <Button onClick={() => setLogOpen(true)}>Log trade</Button>
          </>
        }
      />
      <Tabs tabs={[...JOURNAL_TABS]} active={tab} onChange={setTab} />
      {tab === "Missed" ? (
        <MissedPanel />
      ) : (<>
      {tab === "Live" && <RiskBanner />}
      {tab === "Backtest" && (
        <p className="text-xs text-mute">Backtest journal — these trades stay out of live stats, risk limits, and Challenge Mode.</p>
      )}
      {/* Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs tabs={["Gallery", "List"]} active={view} onChange={setView} />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pair, notes, tags…" aria-label="Search trades" className="min-w-[180px] flex-1 sm:max-w-72" />
          <Button variant={filtersOpen || activeFilters ? "subtle" : "ghost"} onClick={() => setFiltersOpen((v) => !v)}>
            Filters{activeFilters ? ` (${activeFilters})` : ""}
          </Button>
          {activeFilters > 0 && (
            <button type="button" onClick={clearFilters} className="text-xs text-mute underline-offset-2 hover:text-ink hover:underline">
              Clear
            </button>
          )}
          <div className="ml-auto flex gap-2">
            {checked.size > 0 && (
              <Button variant="danger" onClick={() => askDelete(Array.from(checked))}>
                Delete {checked.size}
              </Button>
            )}
            {(reviewCount > 0 || reviewOnly) && (
              <Button variant={reviewOnly ? undefined : "subtle"} onClick={() => setReviewOnly((v) => !v)}>
                Needs review ({reviewCount})
              </Button>
            )}
            {lastTrade && (
              <Button variant="subtle" onClick={() => setSeed(duplicateSeed(lastTrade))}>
                Duplicate last
              </Button>
            )}
          </div>
        </div>
        {(filtersOpen || activeFilters > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[120px] flex-1">
            <Select value={pair} onChange={(e) => setPair(e.target.value)}>
              <option value="">All pairs</option>
              {pairOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          </div>
          <div className="min-w-[120px] flex-1">
            <Select value={session} onChange={(e) => setSession(e.target.value)}>
              <option value="">All sessions</option>
              {SESSIONS.map((s) => <option key={s}>{s}</option>)}
            </Select>
          </div>
          <div className="min-w-[120px] flex-1">
            <Select value={strategy} onChange={(e) => setStrategy(e.target.value)}>
              <option value="">All strategies</option>
              {strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
          <div className="min-w-[120px] flex-1">
            <Select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              <option value="">All outcomes</option>
              <option value="win">Wins</option>
              <option value="loss">Losses</option>
              <option value="be">Breakeven</option>
            </Select>
          </div>
          <div className="min-w-[120px] flex-1">
            <Select value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">All tags</option>
              {allTags.map((t) => <option key={t}>{t}</option>)}
            </Select>
          </div>
          <div className="min-w-[120px] flex-1">
            <Select value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="all">All time</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </Select>
          </div>
        </div>
        )}
      </div>

      {filtered.length > 0 && (
        <p className="text-[13px] text-mute">
          {filtered.length !== summary.total || filtered.length !== trades.length ? `${filtered.length} shown` : `${summary.total} trades`}
          {", "}<span className={`font-medium ${signColor(summary.netPnl)}`}>{fmtMoney(summary.netPnl)}</span>
          {", "}{fmtPct(summary.winRate)} won, {fmtR(summary.avgRR)} average
          {sharedIdeas > 0 && `. ${sharedIdeas} taken on several accounts, shown once`}
        </p>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title="No trades match"
          body={trades.length === 0 ? "Log your first trade to start building your edge." : "Adjust the filters or search to find what you're looking for."}
          action={trades.length === 0 ? <Button onClick={() => setLogOpen(true)}>Log trade</Button> : undefined}
        />
      ) : view === "List" ? (
        <>
        <Card className="p-0 md:hidden">
          <ul>
            {filtered.map((t) => (
              <li key={t.id} className="border-t border-edge/60 first:border-t-0">
                <button type="button" onClick={() => { setReplay(false); setDetailId(t.id); }} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-hover">
                  <span className={`h-9 w-1 shrink-0 rounded-full ${t.pnl > 0 || (t.pnl === 0 && t.rr > 0) ? "bg-pos" : t.pnl < 0 || t.rr < 0 ? "bg-neg" : "bg-faint"}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[15px] font-semibold text-ink">{t.pair}<span className="text-[13px] font-normal text-sub">{t.direction === "long" ? "Long" : "Short"}</span>{t.needsReview && <Badge tone="warn">Review</Badge>}</span>
                    <span className="mt-0.5 block truncate text-[12px] text-mute">{fmtDate(t.date)} · {strategies.find((s) => s.id === t.strategyId)?.name ?? acctLabel(t)}</span>
                  </span>
                  <span className="shrink-0 text-right font-mono">
                    <span className={`block text-[15px] font-semibold ${t.rrUnknown ? "text-mute" : signColor(t.rr)}`}>{fmtTradeR(t)}</span>
                    <span className={`block text-[12px] ${signColor(t.pnl)}`}>{t.pnl !== 0 ? fmtMoney(t.pnl) : "—"}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="hidden p-0 md:block">
          <FitTable watch={filtered}>
            <table className="te-table">
              <thead>
                <tr>
                  <th className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={checked.size === filtered.length && filtered.length > 0}
                      onChange={(e) => setChecked(e.target.checked ? new Set(filtered.map((t) => t.id)) : new Set())}
                    />
                  </th>
                  <Th label="Date / time" k="date" />
                  <Th label="Symbol" k="pair" />
                  <Th label="Side" />
                  <Th label="Account" cls="c-account" />
                  <Th label="Setup" cls="c-setup" />
                  <Th label="Entry" num cls="c-prices" />
                  <Th label="Exit" num cls="c-prices" />
                  <Th label="SL" num cls="c-levels" />
                  <Th label="TP" num cls="c-levels" />
                  <Th label="P&L" k="pnl" num />
                  <Th label="R" k="rr" num />
                  <Th label="Grade" cls="c-grade" />
                  <Th label="Tags" cls="c-tags" />
                  <Th label="Plan" cls="c-plan" />
                  <Th label="Result" cls="c-result" />
                  <th className="num-col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => (
                  <tr key={t.id} className="cursor-pointer" onClick={() => { setReplay(false); setDetailId(t.id); }}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label="Select trade" checked={checked.has(t.id)} onChange={() => toggleCheck(t.id)} />
                    </td>
                    <td className="text-sub">{fmtDate(t.date)} <span className="text-mute">{timeOf(t.date)}</span></td>
                    <td className="font-semibold text-ink"><span className="mr-2">{t.pair}</span><CopiesBadge n={groupSizes.get(t.id)} />{t.needsReview && <Badge tone="warn" className="ml-2">Review</Badge>}</td>
                    <td>
                      <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${t.direction === "long" ? "bg-long/12 text-long" : "bg-short/12 text-short"}`}>
                        {t.direction === "long" ? "Long" : "Short"}
                      </span>
                    </td>
                    <td className="c-account max-w-[150px] truncate text-sub" title={acctTitle(t)}>{acctLabel(t)}</td>
                    <td className="c-setup max-w-[160px] truncate text-sub">{strategies.find((s) => s.id === t.strategyId)?.name ?? "—"}</td>
                    <td className="c-prices num-col font-mono text-sub">{t.entry ?? "—"}</td>
                    <td className="c-prices num-col font-mono text-sub">{t.exit ?? "—"}</td>
                    <td className="c-levels num-col font-mono text-mute">{t.stopLoss ?? "—"}</td>
                    <td className="c-levels num-col font-mono text-mute">{t.takeProfit ?? "—"}</td>
                    <td className={`num-col font-mono ${signColor(t.pnl)}`} title={acctTitle(t)}>{t.pnl !== 0 ? fmtMoney(t.pnl) : "—"}</td>
                    <td className={`num-col font-mono font-medium ${t.rrUnknown ? "text-mute" : signColor(t.rr)}`}>{fmtTradeR(t)}</td>
                    <td className="c-grade font-mono text-xs text-sub">{t.grade ?? "—"}</td>
                    <td className="c-tags">
                      <div className="flex max-w-48 gap-1 overflow-hidden">
                        {t.tags.slice(0, 2).map((tag) => (
                          <span key={tag} className="truncate rounded-md border border-edge px-1.5 py-0.5 text-[10px] text-mute">{tag}</span>
                        ))}
                        {t.tags.length > 2 && <span className="text-[10px] text-mute">+{t.tags.length - 2}</span>}
                      </div>
                    </td>
                    <td className="c-plan">
                      {(() => {
                        // Same rule as every other screen; hover shows why.
                        const c = planCheck(t);
                        if (c.status === "followed") return <Badge tone="pos">Followed</Badge>;
                        if (c.status === "broken") return <span title={c.reasons.join(" · ")}><Badge tone="neg">Broke plan</Badge></span>;
                        return <span className="text-mute">—</span>;
                      })()}
                    </td>
                    <td className="c-result"><OutcomePill rr={t.rr} pnl={t.pnl} /></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="row-actions flex items-center justify-end gap-1">
                        <button
                          onClick={() => setEditing(trades.find((x) => x.id === t.id) ?? t)}
                          title="Edit"
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-edge text-mute transition-colors hover:text-accent"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" />
                          </svg>
                        </button>
                        <button
                          onClick={() => askDelete([t.id])}
                          title="Delete"
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-edge text-mute transition-colors hover:text-neg hover:border-neg/40"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </FitTable>
        </Card>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((t) => (
            <GalleryCard key={t.id} trade={t} copies={groupSizes.get(t.id)} setup={strategies.find((s) => s.id === t.strategyId)?.name} onOpen={() => { setReplay(true); setDetailId(t.id); }} />
          ))}
        </div>
      )}

      {view === "Gallery" && filtered.length > 0 && (
        <p className="text-xs text-mute">Opening a trade here starts replay: the result stays hidden until you reveal it. Use the list to open it with the result showing.</p>
      )}

      <TradeModal open={logOpen} onClose={() => setLogOpen(false)} defaultType={tab === "Backtest" ? "backtest" : "live"} />
      {seed && <TradeModal open onClose={() => setSeed(null)} seed={seed} />}
      {editing && <TradeModal open onClose={() => setEditing(null)} existing={editing} />}
      {detail && !editing && (
        <TradeDetail
          siblings={detail ? membersOf.get(detail.id) : undefined}
          trade={detail}
          replay={replay}
          onClose={() => setDetailId(null)}
          position={detailIndex >= 0 ? { index: detailIndex, total: filtered.length } : undefined}
          onPrev={detailIndex > 0 ? () => setDetailId(filtered[detailIndex - 1].id) : undefined}
          onNext={
            detailIndex >= 0 && detailIndex < filtered.length - 1
              ? () => setDetailId(filtered[detailIndex + 1].id)
              : undefined
          }
          onEdit={(t) => {
            setDetailId(null);
            setEditing(t);
          }}
        />
      )}

      {deleteTarget && (
        <Modal open onClose={() => setDeleteTarget(null)} title={`Delete ${deleteRows} trade${deleteRows > 1 ? "s" : ""}?`}>
          <div className="space-y-4">
            <p className="text-sm text-sub">This permanently removes {deleteRows > 1 ? "these trades" : "this trade"}{deleteTarget.length > deleteRows ? ` from all ${deleteTarget.length} account entries it was taken on` : ""} and any attached screenshots. This can&apos;t be undone.</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button
                variant="danger"
                onClick={() => {
                  deleteTrades(deleteTarget);
                  setChecked(new Set());
                  if (deleteTarget.includes(detailId ?? "")) setDetailId(null);
                  setDeleteTarget(null);
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </Modal>
      )}
      </>)}
    </div>
  );
}

export default function JournalPage() {
  return (
    <Suspense>
      <JournalInner />
    </Suspense>
  );
}
