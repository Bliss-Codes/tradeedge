"use client";

import { Suspense, useMemo, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useApp, useVisibleTrades, useAllTags, uid } from "@/stores/useApp";
import { Trade, SESSIONS, outcomeOf } from "@/lib/types";
import { fmtDate, fmtMoney, fmtPct, fmtR, signColor, fmtTradeR, ideaGroupSizes, ideaKeys, mergeIdea, computeStats, planCheck } from "@/lib/metrics";
import Link from "next/link";
import { Badge, Button, Card, EmptyState, Input, Kpi, Modal, OutcomePill, PageHeader, Select, Tabs } from "@/components/ui/primitives";
import { TradeModal } from "@/components/trades/TradeModal";
import { MissedPanel } from "@/components/trades/MissedPanel";
import { TradeDetail } from "@/components/trades/TradeDetail";
import { RiskBanner } from "@/components/layout/RiskBanner";
import { useImageUrl } from "@/components/trades/Images";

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
    <span title={`Same idea taken on ${n} accounts. Counted once in your stats.`} className="ml-2 rounded-full bg-accent/15 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-accent">
      ×{n} accounts
    </span>
  );
}

function GalleryCard({ trade, copies, onOpen }: { trade: Trade; copies?: number; onOpen: () => void }) {
  const url = useImageUrl(trade.beforeImageIds[0] ?? null);
  return (
    <button onClick={onOpen} className="group overflow-hidden rounded-[20px] border border-edge bg-card text-left transition-colors hover:border-accent/40">
      <div className={`flex items-center justify-center bg-surface ${trade.beforeImageIds.length ? "h-40" : "h-9"}`}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={`${trade.pair} setup`} className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]" />
        ) : (
          <span className="text-xs text-mute">No screenshot</span>
        )}
      </div>
      <div className="space-y-2 p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-ink">{trade.pair}<CopiesBadge n={copies} /></span>
          <OutcomePill rr={trade.rr} pnl={trade.pnl} />
        </div>
        <div className="flex items-center justify-between text-xs text-mute">
          <span>{fmtDate(trade.date)}</span>
          <span className={`font-mono ${signColor(trade.rrUnknown ? 0 : trade.rr)}`}>{fmtTradeR(trade)}</span>
        </div>
        {trade.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {trade.tags.slice(0, 4).map((t) => (
              <span key={t} className="rounded-full border border-edge px-2 py-0.5 text-[10px] text-mute">{t}</span>
            ))}
            {trade.tags.length > 4 && <span className="text-[10px] text-mute">+{trade.tags.length - 4}</span>}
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

  const [view, setViewState] = useState("List");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("te-journal-view");
      if (saved === "List" || saved === "Gallery") setViewState(saved);
    } catch {}
  }, []);
  const setView = (v: string) => {
    setViewState(v);
    try { localStorage.setItem("te-journal-view", v); } catch {}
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
  const timeOf = (iso: string) => (iso.length > 10 ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Overview"
        title="Journal"
        description={`${trades.length} ${tab === "Missed" ? "missed setups" : "trades"} logged · every fill, with its real numbers`}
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
      {filtered.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Trades" value={String(summary.total)} hint={fills.length !== filtered.length ? `${fills.length} account entries` : undefined} />
          <Kpi label="Net P&L" value={fmtMoney(summary.netPnl)} tone={summary.netPnl} />
          <Kpi label="Win rate" value={fmtPct(summary.winRate)} hint={`${summary.wins}W · ${summary.losses}L`} />
          <Kpi label="Average R" value={fmtR(summary.avgRR)} tone={summary.avgRR} />
        </div>
      )}

      {/* Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs tabs={["List", "Gallery"]} active={view} onChange={setView} />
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

      {(filtered.length !== trades.length || pair || fills.length !== filtered.length) && <div className="flex items-center justify-between text-xs text-mute">
        <span>{pair ? `${pair} · ` : ""}{filtered.length} trade{filtered.length === 1 ? "" : "s"} shown{fills.length !== filtered.length ? ` · ${fills.length - filtered.length > 0 ? filtered.filter((r) => (membersOf.get(r.id)?.length ?? 1) > 1).length : 0} taken on several accounts, shown once` : ""}</span>
        {pair && <button type="button" onClick={() => setPair("")} className="text-mute hover:text-ink">Clear pair</button>}
      </div>}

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
          <div className="max-h-[calc(100vh-260px)] min-h-[320px] overflow-auto rounded-[20px]">
            <table className="te-table min-w-[900px]">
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
                  <Th label="Account" cls="hidden lg:table-cell" />
                  <Th label="Setup" cls="hidden md:table-cell" />
                  <Th label="Entry" num cls="hidden 2xl:table-cell" />
                  <Th label="Exit" num cls="hidden 2xl:table-cell" />
                  <Th label="SL" num cls="hidden min-[1800px]:table-cell" />
                  <Th label="TP" num cls="hidden min-[1800px]:table-cell" />
                  <Th label="P&L" k="pnl" num />
                  <Th label="R" k="rr" num />
                  <Th label="Grade" cls="hidden lg:table-cell" />
                  <Th label="Tags" cls="hidden 2xl:table-cell" />
                  <Th label="Plan" cls="hidden md:table-cell" />
                  <Th label="Result" />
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
                    <td className="font-semibold text-ink">{t.pair}<CopiesBadge n={groupSizes.get(t.id)} />{t.needsReview && <Badge tone="warn" className="ml-2">Review</Badge>}</td>
                    <td>
                      <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${t.direction === "long" ? "bg-pos/12 text-pos" : "bg-neg/12 text-neg"}`}>
                        {t.direction === "long" ? "Long" : "Short"}
                      </span>
                    </td>
                    <td className="hidden max-w-[150px] truncate text-sub lg:table-cell" title={acctTitle(t)}>{acctLabel(t)}</td>
                    <td className="hidden max-w-[160px] truncate text-sub md:table-cell">{strategies.find((s) => s.id === t.strategyId)?.name ?? "—"}</td>
                    <td className="num-col hidden font-mono text-sub 2xl:table-cell">{t.entry ?? "—"}</td>
                    <td className="num-col hidden font-mono text-sub 2xl:table-cell">{t.exit ?? "—"}</td>
                    <td className="num-col hidden font-mono text-mute min-[1800px]:table-cell">{t.stopLoss ?? "—"}</td>
                    <td className="num-col hidden font-mono text-mute min-[1800px]:table-cell">{t.takeProfit ?? "—"}</td>
                    <td className={`num-col font-mono ${signColor(t.pnl)}`} title={acctTitle(t)}>{t.pnl !== 0 ? fmtMoney(t.pnl) : "—"}</td>
                    <td className={`num-col font-mono font-medium ${t.rrUnknown ? "text-mute" : signColor(t.rr)}`}>{fmtTradeR(t)}</td>
                    <td className="hidden font-mono text-xs text-sub lg:table-cell">{t.grade ?? "—"}</td>
                    <td className="hidden 2xl:table-cell">
                      <div className="flex max-w-48 gap-1 overflow-hidden">
                        {t.tags.slice(0, 2).map((tag) => (
                          <span key={tag} className="truncate rounded-md border border-edge px-1.5 py-0.5 text-[10px] text-mute">{tag}</span>
                        ))}
                        {t.tags.length > 2 && <span className="text-[10px] text-mute">+{t.tags.length - 2}</span>}
                      </div>
                    </td>
                    <td className="hidden md:table-cell">
                      {(() => {
                        // Same rule as every other screen; hover shows why.
                        const c = planCheck(t);
                        if (c.status === "followed") return <Badge tone="pos">Followed</Badge>;
                        if (c.status === "broken") return <span title={c.reasons.join(" · ")}><Badge tone="neg">Broke plan</Badge></span>;
                        return <span className="text-mute">—</span>;
                      })()}
                    </td>
                    <td><OutcomePill rr={t.rr} pnl={t.pnl} /></td>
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
          </div>
        </Card>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((t) => (
            <GalleryCard key={t.id} trade={t} copies={groupSizes.get(t.id)} onOpen={() => { setReplay(true); setDetailId(t.id); }} />
          ))}
        </div>
      )}

      <p className="text-xs text-mute">
        Tip: open a trade from the gallery to enter replay mode — the result stays hidden until you reveal it.
      </p>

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
