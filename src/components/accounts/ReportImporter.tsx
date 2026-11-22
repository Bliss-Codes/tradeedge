"use client";

import { useMemo, useState } from "react";
import { useApp, uid } from "@/stores/useApp";
import { Account, ACCOUNT_TYPES, AccountType } from "@/lib/types";
import { tradesFromCSV } from "@/lib/csv";
import { decodeReportBytes, parseMt5Html, parseMt5Rows, planMt5Import, type ParsedReport } from "@/lib/mt5report";
import { Button, Field, Input, NumberInput, Select } from "@/components/ui/primitives";

const NEW = "__new__";
const OFFSETS = Array.from({ length: 27 }, (_, i) => i - 12); // -12 … +14

const money = (v: number, cur = "USD") => `${v < 0 ? "-" : ""}${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;

export function ReportImporter({ initialAccountId, onClose }: { initialAccountId?: string | null; onClose: () => void }) {
  const accounts = useApp((s) => s.accounts).filter((a) => !a.archived);
  const allTrades = useApp((s) => s.trades);
  const addAccount = useApp((s) => s.addAccount);
  const importTrades = useApp((s) => s.importTrades);
  const applyMt5Import = useApp((s) => s.applyMt5Import);
  const deleteTrades = useApp((s) => s.deleteTrades);

  const [fileName, setFileName] = useState("");
  const [report, setReport] = useState<ParsedReport | null>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ text: string; lines?: string[] } | null>(null);
  const [pick, setPick] = useState<string>(initialAccountId ?? NEW);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("Funded");
  const [startBalance, setStartBalance] = useState<number | undefined>(undefined);
  const [offset, setOffset] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    const v = Number(window.localStorage.getItem("tradeedge.mt5offset"));
    return Number.isFinite(v) ? v : 0;
  });
  const [oneR, setOneR] = useState<number | undefined>(undefined);
  const [startDate, setStartDate] = useState("");
  const [done, setDone] = useState<null | { text: string; orphans: string[]; orphanSum: number; check: string; checkOk: boolean | null }>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => { setReport(null); setCsv(null); setProblem(null); setDone(null); };

  const onFile = async (f: File | undefined) => {
    reset();
    if (!f) return;
    setFileName(f.name);
    try {
      let parsed: ParsedReport | null = null;
      if (/\.xlsx$/i.test(f.name)) {
        const mod = await import("read-excel-file/browser");
        const res: unknown = await (mod.default as (f: File) => Promise<unknown>)(f);
        const first = Array.isArray(res) && res.length && !Array.isArray(res[0]) && (res[0] as { data?: unknown[][] }).data ? (res[0] as { data: unknown[][] }).data : (res as unknown[][]);
        parsed = parseMt5Rows(first);
      } else {
        const text = decodeReportBytes(await f.arrayBuffer());
        if (/<tr[\s>]/i.test(text)) parsed = parseMt5Html(text);
        else { setCsv(text); return; }
      }
      if (!parsed.positions.length) {
        setProblem({ text: "I couldn't find the Positions table in this file. Export it from MT5: History tab → set the period → right-click → Report → HTML (or Open XML).", lines: parsed.diagnostics });
        return;
      }
      setReport(parsed);
      if (parsed.login) {
        const match = accounts.find((a) => a.mt5Login === parsed!.login);
        if (match) setPick(match.id);
        else if (pick === NEW) setName(`MT5 ${parsed.login}`);
      }
    } catch (e) {
      setProblem({ text: `Couldn't read that file: ${e instanceof Error ? e.message : "unknown error"}` });
    }
  };

  const ensureAccount = (cur?: string): string | null => {
    if (pick !== NEW) return pick;
    if (!name.trim()) { setProblem({ text: "Name the account first." }); return null; }
    const a: Account = { id: uid(), name: name.trim(), type, balance: startBalance ?? 0, currency: cur ?? "USD", createdAt: new Date().toISOString() };
    addAccount(a);
    setPick(a.id);
    return a.id;
  };

  const preview = useMemo(() => {
    if (!report) return null;
    const times = report.positions.map((p) => p.openTime).sort();
    const net = report.positions.reduce((s, p) => s + p.profit + p.commission + p.swap, 0);
    return { count: report.positions.length, from: times[0]?.slice(0, 10), to: times[times.length - 1]?.slice(0, 10), net };
  }, [report]);

  const doMt5Import = () => {
    if (!report) return;
    setProblem(null);
    const accountId = ensureAccount(report.currency);
    if (!accountId) return;
    setBusy(true);
    try {
      window.localStorage.setItem("tradeedge.mt5offset", String(offset));
      const plan = planMt5Import(useApp.getState().trades, report, { accountId, utcOffsetHours: offset, oneRDollars: oneR });
      applyMt5Import(accountId, plan, { login: report.login, reportNet: report.summary.netProfit });

      const gross = report.positions.reduce((s, p) => s + p.profit, 0);
      const net = report.positions.reduce((s, p) => s + p.profit + p.commission + p.swap, 0);
      const printed = report.summary.netProfit;
      let check = "The report didn't print a total to compare against.";
      let checkOk: boolean | null = null;
      if (printed !== undefined) {
        const okNet = Math.abs(printed - net) <= 0.5, okGross = Math.abs(printed - gross) <= 0.5;
        checkOk = okNet || okGross;
        check = checkOk
          ? `Matches MT5's own total (${money(printed)}).`
          : `MT5 prints ${money(printed)} but the positions add up to ${money(net)}. The report may include balance operations or rows I couldn't read.`;
      }
      const cur = report.currency ?? "USD";
      setDone({
        text: `${plan.created} new trade${plan.created === 1 ? "" : "s"} added, ${plan.adopted} matched to entries you'd logged by hand (your notes kept), ${plan.refreshed} refreshed. Net P&L ${money(plan.netPnl, cur)}.`,
        orphans: plan.orphans.map((o) => o.id),
        orphanSum: plan.orphans.reduce((s, o) => s + o.pnl, 0),
        check, checkOk,
      });
    } finally {
      setBusy(false);
    }
  };

  const doCsvImport = () => {
    if (csv == null) return;
    setProblem(null);
    const accountId = ensureAccount();
    if (!accountId) return;
    const { trades, errors } = tradesFromCSV(csv, accountId, "live");
    const kept = startDate ? trades.filter((t) => t.date.slice(0, 10) >= startDate) : trades;
    if (kept.length) importTrades(kept);
    setDone({ text: `Imported ${kept.length} trade${kept.length === 1 ? "" : "s"}.${errors.length ? ` ${errors.length} row(s) skipped: ${errors.slice(0, 2).join("; ")}` : ""}`, orphans: [], orphanSum: 0, check: "", checkOk: null });
  };

  const removeOrphans = () => {
    if (!done) return;
    if (!window.confirm(`Delete ${done.orphans.length} journal entries that MT5 does not have? This can't be undone.`)) return;
    deleteTrades(done.orphans);
    setDone({ ...done, orphans: [], orphanSum: 0 });
  };

  const picker = (
    <div className="space-y-3">
      <Field label="Account">
        <Select value={pick} onChange={(e) => setPick(e.target.value)}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.mt5Login ? ` · MT5 ${a.mt5Login}` : ""}</option>)}
          <option value={NEW}>+ New account</option>
        </Select>
      </Field>
      {pick === NEW && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" className="col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Exness 134768925" /></Field>
          <Field label="Type"><Select value={type} onChange={(e) => setType(e.target.value as AccountType)}>{ACCOUNT_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Starting balance"><NumberInput value={startBalance} onChange={setStartBalance} placeholder="optional" /></Field>
        </div>
      )}
    </div>
  );

  if (done) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-pos/40 bg-pos/10 p-3 text-sm text-pos">{done.text}</div>
        {done.check && (
          <div className={`rounded-xl border p-3 text-sm ${done.checkOk === false ? "border-warn/40 bg-warn/10 text-warn" : "border-edge bg-surface/40 text-sub"}`}>{done.check}</div>
        )}
        {done.orphans.length > 0 && (
          <div className="rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm text-warn">
            <p>{done.orphans.length} journal entr{done.orphans.length === 1 ? "y" : "ies"} in this period have no matching MT5 trade (worth {money(done.orphanSum)} in the journal). They are probably duplicates, typos, or trades on another account, and they are the reason your totals drifted.</p>
            <div className="mt-2"><Button variant="danger" onClick={removeOrphans}>Delete these {done.orphans.length}</Button></div>
          </div>
        )}
        <p className="text-xs text-mute">New trades are marked &quot;Needs review&quot;. Open the Journal and tag the emotion, plan and reason for each one. That is the part MT5 can&apos;t know.</p>
        <div className="flex gap-2"><Button onClick={() => { reset(); setFileName(""); }}>Import another</Button><Button variant="ghost" onClick={onClose}>Done</Button></div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-edge bg-surface/40 p-3 text-xs text-mute">
        In MT5 open the <span className="text-ink">History</span> tab, set the period (use &quot;All history&quot; the first time), right-click, choose <span className="text-ink">Report → HTML</span> or <span className="text-ink">Open XML</span>, and upload the file here. Importing the same period again is safe: nothing is duplicated and your notes are kept.
      </div>

      <Field label="Report file (.html, .htm, .xlsx) or a TradeEdge CSV">
        <input type="file" accept=".html,.htm,.xlsx,.csv,text/html,text/csv" onChange={(e) => void onFile(e.target.files?.[0])}
          className="block w-full text-sm text-mute file:mr-3 file:rounded-lg file:border-0 file:bg-surface file:px-3 file:py-2 file:text-sm file:text-ink" />
      </Field>

      {problem && (
        <div className="rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs text-warn">
          <p>{problem.text}</p>
          {problem.lines && problem.lines.length > 0 && (
            <details className="mt-2"><summary className="cursor-pointer">What I found in the file</summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-[11px]">{problem.lines.join("\n")}</pre>
              <p className="mt-1">Send me this text and I&apos;ll adapt the importer to your broker&apos;s layout.</p>
            </details>
          )}
        </div>
      )}

      {report && preview && (
        <>
          <div className="rounded-xl border border-edge bg-surface/40 p-3 text-sm">
            <div className="font-medium text-ink">{fileName}</div>
            <div className="mt-1 text-xs text-mute">
              {report.login ? `MT5 ${report.login}` : "MT5"}{report.server ? ` · ${report.server}` : ""}{report.currency ? ` · ${report.currency}` : ""}
              <br />{preview.count} closed positions · {preview.from} → {preview.to} · net {money(preview.net, report.currency)}
            </div>
          </div>
          {picker}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Broker time is UTC +">
              <Select value={String(offset)} onChange={(e) => setOffset(Number(e.target.value))}>
                {OFFSETS.map((o) => <option key={o} value={o}>{o >= 0 ? `+${o}` : o}</option>)}
              </Select>
            </Field>
            <Field label="1R in dollars (optional)"><NumberInput value={oneR} onChange={setOneR} placeholder="e.g. 100" /></Field>
          </div>
          <p className="text-[11px] text-mute">Exness servers run on UTC+0; many prop firms use +2 (winter) or +3 (summer). The time zone decides your sessions and lets the same trade on two accounts be recognised as one idea. 1R is only used for trades with no usable stop loss.</p>
          <Button disabled={busy} onClick={doMt5Import}>{busy ? "Importing…" : `Import ${preview.count} trades`}</Button>
        </>
      )}

      {csv != null && (
        <>
          <p className="text-xs text-mute">This looks like a TradeEdge CSV, not an MT5 report.</p>
          {picker}
          <Field label="Start date (optional)"><Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
          <Button onClick={doCsvImport}>Import CSV</Button>
        </>
      )}
      {allTrades.length === 0 && !report && csv == null && !problem && <p className="text-xs text-mute">Your journal is empty, so everything in the report will be added as new trades.</p>}
    </div>
  );
}
