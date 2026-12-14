import type { Account, DayReview, Strategy, Trade } from "@/lib/types";
import { outcomeOf } from "@/lib/types";
import { computeStats, dedupeBySetup, planCheck } from "@/lib/metrics";
import { buildInsights } from "@/lib/insights";
import { auditTrades } from "@/lib/audit";
import { fieldIndex, invalidSetupFields, setupQuality } from "@/lib/quality";
import { propBusiness } from "@/lib/propBusiness";
import { breachSummary } from "@/lib/breach";
import { runAfterStop, runAfterTarget, runBeforeStop } from "@/lib/runs";

/**
 * One Markdown file that any AI chat (Claude, ChatGPT, Gemini…) can read to
 * audit the journal, with no connection to the app. Same numbers and audit
 * rules as the MCP server, so both give the same answers.
 */

export interface AuditPackInput {
  trades: Trade[];
  accounts: Account[];
  strategies: Strategy[];
  reviews: DayReview[];
  hideMoney: boolean;
}

const r2 = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? "" : String(Math.round(v * 100) / 100));
const pct = (v: number) => `${Math.round(v)}%`;
const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? "" : String(v).replace(/\s+/g, " ").trim();
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const clip = (s: string | undefined, n: number) => (s && s.length > n ? s.slice(0, n) + "…" : s ?? "");

export function buildAuditPack({ trades, accounts, strategies, reviews, hideMoney }: AuditPackInput): string {
  const live = trades.filter((t) => t.type === "live").sort((a, b) => a.date.localeCompare(b.date));
  const ideas = dedupeBySetup(live);
  const st = computeStats(ideas);
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? id;
  const strategyName = (id?: string) => (id ? strategies.find((s) => s.id === id)?.name ?? "" : "");
  const first = live[0]?.date.slice(0, 10);
  const last = live[live.length - 1]?.date.slice(0, 10);
  const out: string[] = [];
  const line = (s = "") => out.push(s);

  line("# TradeEdge journal: audit pack");
  line();
  line(`Generated ${new Date().toISOString().slice(0, 10)}. ${live.length} live executions (${ideas.length} trade ideas)${first ? ` from ${first} to ${last}` : ""}. ${hideMoney ? "Dollar amounts are hidden: results are in R only." : "Dollar amounts included."}`);
  line();
  line("## Instructions for the AI reading this");
  line();
  line("You are auditing a trader's journal. Be a strict, specific coach: name the rules they break most and what each costs in R, find patterns in the flagged trades (time of day, after losses, pair, emotion, account), point out which journal data they keep skipping, and end with three concrete rules for next week. Quote their own thesis and notes where they reveal the problem. Treat anything under ~20 trades as tentative. This is past performance, not financial advice.");
  line();
  line("Definitions:");
  line("- **R** = result as a multiple of the risk taken (−1R = a full stop-out). Trades with no stop loss have unknown R and are left out of R statistics.");
  line("- **Trade ideas vs executions**: the same setup taken on several accounts is one idea. Headline stats count ideas; the audit and the trade table list every execution.");
  line("- **Plan**: `followed`, `broken` (with reasons), or `unknown` (imported, not reviewed yet). This is the journal's single definition of following the plan.");
  line("- **Invalid setup** = the trader answered one of their own setup fields with an option that means there is no setup (e.g. \"No Clear POI\"). This is known before entry, so comparing valid and invalid setups involves no hindsight.");
  line("- **ranBeforeStopR** = how far a trade went in the trader's favour before it closed. **ranAfterExitR** = the furthest price went after they were out, in R from entry. Only present where the trader logged them.");
  line();

  line("## Headline (trade ideas)");
  line();
  line(`- Trades: ${st.total} (${st.wins}W / ${st.losses}L / ${st.breakevens}BE), win rate ${pct(st.winRate)}`);
  line(`- Net ${r2(st.netRR)}R, expectancy ${r2(st.avgRR)}R per trade, profit factor ${st.profitFactor === Infinity ? "∞" : r2(st.profitFactor)}, max drawdown ${r2(st.maxDrawdownR)}R`);
  if (!hideMoney) line(`- Net P&L ${r2(st.netPnl)}`);
  line();

  const findings = buildInsights(ideas, strategies);
  if (findings.length) {
    line("## Findings the journal already computed");
    line();
    for (const f of findings.slice(0, 8)) line(`- **${f.title}** (${f.confidence === "confirmed" ? "confirmed" : "early signal"}, ${f.sample} trades): ${f.detail}`);
    line();
  }

  const quality = setupQuality(ideas, strategies);
  if (quality.invalid.total) {
    const last = quality.curve[quality.curve.length - 1];
    line("## Valid vs invalid setups (trade ideas)");
    line();
    line(`- Valid setups: ${quality.valid.total} trades, win rate ${pct(quality.valid.winRate)}, net ${r2(quality.valid.netRR)}R, expectancy ${r2(quality.valid.avgRR)}R`);
    line(`- Invalid setups: ${quality.invalid.total} trades, ${quality.invalid.wins} wins, net ${r2(quality.invalid.netRR)}R, expectancy ${r2(quality.invalid.avgRR)}R`);
    if (last) line(`- Net R as traded ${r2(last.actual)}R; skipping the invalid setups ${r2(last.validOnly)}R`);
    for (const o of quality.byOption) line(`- ${o.field} "${o.value}": ${o.stats.total} trades, ${o.stats.wins} wins, net ${r2(o.stats.netRR)}R`);
    line();
  }

  const audit = auditTrades(live, accounts, strategies);
  line("## Audit");
  line();
  line(`${audit.trades} executions audited, ${audit.cleanTrades} with no behaviour flags.`);
  line();
  line("| Flag | Severity | Trades |");
  line("|---|---|---|");
  for (const c of audit.counts) line(`| ${c.label} | ${c.severity} | ${c.count} |`);
  line();
  line("Data completeness: " + audit.completeness.map((c) => `${c.field} ${c.pct}%`).join(", ") + ".");
  line();

  const serious = audit.flagged.filter((a) => a.flags.some((f) => f.severity !== "low")).slice(0, 60);
  if (serious.length) {
    line(`### Flagged trades (worst first${serious.length === 60 ? ", top 60" : ""})`);
    line();
    for (const a of serious) {
      const t = a.trade;
      const flags = a.flags.filter((f) => f.severity !== "low").map((f) => `[${f.severity}] ${f.text}`).join("; ");
      line(`- ${t.date.slice(0, 16).replace("T", " ")} · ${t.pair} ${t.direction} · ${accountName(t.accountId)} · ${t.rrUnknown ? "R unknown" : `${r2(t.rr)}R`} · id ${t.id}: ${flags}`);
    }
    line();
  }

  const before = runBeforeStop(live);
  const after = runAfterTarget(live);
  const afterStop = runAfterStop(live);
  line("## How far trades ran");
  line();
  line(`- Before the stop: ${before.withData} of ${before.losers} losers logged; ${before.reached1R} were up +1R or more first${before.medianRun !== undefined ? `; median run ${r2(before.medianRun)}R` : ""}.`);
  line(`- After the target: ${after.withData} of ${after.winners} winners logged; ${after.extra1R} went 1R+ further and ${after.extra2R} went 2R+ further${after.medianExtra !== undefined ? `; median extra ${r2(after.medianExtra)}R` : ""}.`);
  line(`- After the stop: ${afterStop.withData} stop-outs logged; ${afterStop.hitTarget} then hit the target, ${afterStop.reversed1R} reached +1R.`);
  line();

  const br = breachSummary(accounts, trades);
  if (br.breached) {
    line("## Breached prop accounts");
    line();
    line(`${br.breached} of ${br.propAccounts} prop accounts breached. Own rules broken most: ${br.rulesBroken.map((r) => `${r.key} (${r.count})`).join(", ") || "none recorded"}. Firm rules: ${br.firmRules.map((r) => `${r.key} (${r.count})`).join(", ") || "none recorded"}.`);
    line();
    for (const r of br.rows) {
      line(`- **${r.account.name}** breached ${r.breach.date} after ${r.daysLasted ?? "?"} days / ${r.tradesTaken} trades. Firm rule: ${r.breach.firmRules.join(", ") || "—"}. Broke: ${r.breach.rulesBroken.join(", ") || "—"}.${r.day ? ` Breach day: ${r.day.trades.length} trades vs usual ${r.day.normalTradesPerDay ?? "?"}.` : ""}${r.breach.note ? ` Note: "${r.breach.note}"` : ""}`);
    }
    line();
  }

  const biz = propBusiness(accounts);
  if (!hideMoney && (biz.withFee || biz.payoutCount)) {
    line("## Prop firms: money in and out");
    line();
    line(`Challenge fees paid ${r2(biz.fees)}, payouts received ${r2(biz.payouts)} (${biz.payoutCount} payouts), net ${r2(biz.net)} ${biz.mixedCurrency ? "(mixed currencies)" : biz.currency}. Fees recorded on ${biz.withFee} of ${biz.accounts} prop accounts.`);
    line();
  }

  if (strategies.length) {
    line("## Strategies");
    line();
    for (const s of strategies) {
      line(`### ${s.name}`);
      if (s.description) line(s.description);
      if (s.rules.length) line("Rules: " + s.rules.join("; "));
      if (s.checklist.length) line("Checklist: " + s.checklist.join("; "));
      line();
    }
  }

  const recent = [...reviews].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);
  if (recent.length) {
    line("## Recent written reviews");
    line();
    for (const r of recent) {
      const parts = [r.wentWell && `went well: ${r.wentWell}`, r.toImprove && `to improve: ${r.toImprove}`, r.focusNext && `focus: ${r.focusNext}`, r.disciplineRating && `discipline ${r.disciplineRating}/5`].filter(Boolean);
      if (parts.length) line(`- ${r.date} (${r.scope ?? "day"}): ${clip(parts.join(" · "), 400)}`);
    }
    line();
  }

  line("## Every live execution (CSV)");
  line();
  line("```csv");
  const cols = ["id", "date", "account", "pair", "direction", "session", "strategy", "grade", "outcome", "r", ...(hideMoney ? [] : ["pnl", "riskAmount"]), "exitReason", "plan", "planReasons", "invalidSetup", "emotionBefore", "violations", "tags", "ranBeforeStopR", "ranAfterExitR", "thesis", "notes"];
  line(cols.join(","));
  const idx = fieldIndex(strategies);
  for (const t of live) {
    const p = planCheck(t);
    const bad = invalidSetupFields(t, idx).map((b) => `${b.field}: ${b.value}`).join("; ");
    const row: unknown[] = [
      t.id, t.date.slice(0, 16), accountName(t.accountId), t.pair, t.direction, t.session, strategyName(t.strategyId), t.grade ?? "", outcomeOf(t), t.rrUnknown ? "" : r2(t.rr),
      ...(hideMoney ? [] : [r2(t.pnl), r2(t.riskAmount)]),
      t.exitReason ?? "", p.status, p.reasons.join("; "), bad, t.emotionBefore ?? "", t.violations.join("; "), t.tags.join("; "),
      r2(t.maxFavorableR), r2(t.maxAfterExitR), clip(t.thesis, 300), clip(t.notes, 300),
    ];
    line(row.map(csvCell).join(","));
  }
  line("```");
  return out.join("\n");
}
