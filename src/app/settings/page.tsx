"use client";

import { useRef, useState } from "react";
import { useApp } from "@/stores/useApp";
import { setTheme, THEME_CHOICES, useThemeChoice } from "@/lib/theme";
import { download, snapshotToJSON, tradesToCSV } from "@/lib/csv";
import { clearImages } from "@/lib/data/images";
import { Button, Card, Field, Input, Modal, PageHeader, SectionTitle, Tabs } from "@/components/ui/primitives";
import { Snapshot } from "@/lib/types";
import { MentorShare } from "@/components/settings/MentorShare";
import { LoginSettings } from "@/components/settings/LoginSettings";
import { AiAccess } from "@/components/settings/AiAccess";
import { Avatar, AvatarChoices } from "@/components/ui/Avatars";

function ThemeSetting() {
  const theme = useThemeChoice();
  const label = THEME_CHOICES.find((t) => t.value === theme)?.label ?? "Dark";
  return <Tabs tabs={THEME_CHOICES.map((t) => t.label)} active={label} onChange={(l) => setTheme(THEME_CHOICES.find((t) => t.label === l)?.value ?? "dark")} />;
}

export default function SettingsPage() {
  const state = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [tab, setTab] = useState("General");

  const snapshot: Snapshot = {
    accounts: state.accounts,
    trades: state.trades,
    strategies: state.strategies,
    missed: state.missed,
    reviews: state.reviews,
    customViolations: state.customViolations,
    customEmotions: state.customEmotions,
    customTags: state.customTags,
  };

  const restore = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const data = parsed?.data ?? parsed;
      if (!data || !Array.isArray(data.trades)) {
        setMsg("That file doesn't look like a TradeEdge backup.");
        return;
      }
      state.restoreBackup(data as Snapshot);
      setMsg(`Backup restored — ${data.trades.length} trades, ${data.accounts?.length ?? 0} accounts.`);
    } catch {
      setMsg("Couldn't read that file. Make sure it's a TradeEdge JSON backup.");
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Settings" description="Appearance, integrations and your data." />
      <Tabs tabs={["General", "Integrations", "Data"]} active={tab} onChange={setTab} />
      <div className="max-w-3xl space-y-5">
        {tab === "General" && (
          <>
            <Card>
              <SectionTitle>Profile</SectionTitle>
              <Field label="Display name">
                <Input value={state.profile?.displayName ?? ""} onChange={(e) => state.setProfile({ displayName: e.target.value || undefined })} placeholder="Trader" />
              </Field>
              <p className="mt-2 text-[12px] text-mute">Shown in your profile menu and on the dashboard.</p>
              <div className="mt-5 border-t border-edge pt-5">
                <div className="text-[12px] font-medium text-sub">Picture</div>
                <div className="mt-3 flex flex-col gap-6 sm:flex-row">
                  <Avatar className="h-20 w-20 text-[24px]" />
                  <div className="w-full max-w-[380px]"><AvatarChoices /></div>
                </div>
              </div>
            </Card>
            <LoginSettings />
            <Card>
              <SectionTitle>Appearance</SectionTitle>
              <ThemeSetting />
              <p className="mt-2 text-[12px] text-mute">Both themes are designed, not inverted. The sidebar can be collapsed with the chevron next to the logo; your choice is remembered on this device.</p>
            </Card>
          </>
        )}
        {tab === "Integrations" && (
          <>
      <Card>
        <SectionTitle>MT5 auto-sync</SectionTitle>
        <p className="mb-3 text-sm text-mute">
          The TradeEdgeSync EA logs every closed MT5 trade here automatically. The easy way: Accounts → Add account → Connect MetaTrader 5 gives you a ready-made EA with nothing to type. The IDs below are only for the older manual method: paste them into the EA inputs — full steps in <span className="font-mono text-sub">docs/MT5-SYNC.md</span>.
        </p>
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge bg-surface/40 px-3 py-2">
            <span className="text-mute">Your user ID</span>
            <span className="font-mono text-xs text-ink">{state.user?.id ?? "— sign in to see it —"}</span>
          </div>
          {state.accounts.filter((a) => !a.archived).map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge bg-surface/40 px-3 py-2">
              <span className="text-mute">Account ID — {a.name}</span>
              <span className="font-mono text-xs text-ink">{a.id}</span>
            </div>
          ))}
        </div>
      </Card>
            <MentorShare />
            <AiAccess />
          </>
        )}
        {tab === "Data" && (
          <>
      <Card>
        <SectionTitle>Export</SectionTitle>
        <p className="mb-4 text-sm text-mute">Your data is yours. Take it anywhere, any time.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => download("tradeedge-trades.csv", tradesToCSV(state.trades), "text/csv")}>
            Export trades (CSV)
          </Button>
          <Button variant="ghost" onClick={() => download("tradeedge-trades.json", JSON.stringify(state.trades, null, 2), "application/json")}>
            Export trades (JSON)
          </Button>
          <Button onClick={() => download("tradeedge-backup.json", snapshotToJSON(snapshot), "application/json")}>
            Full backup (JSON)
          </Button>
        </div>
        <p className="mt-3 text-xs text-mute">The JSON file includes accounts, trades, strategies, missed trades, and tags. Screenshots aren&apos;t embedded in this file — when signed in they live in your private Supabase storage bucket (or in this browser in local mode), referenced by id.</p>
      </Card>
      <Card>
        <SectionTitle>Restore</SectionTitle>
        <p className="mb-4 text-sm text-mute">Restore from a full backup. This replaces everything currently in the journal.</p>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void restore(f);
            e.target.value = "";
          }}
        />
        <Button variant="ghost" onClick={() => fileRef.current?.click()}>Choose backup file</Button>
      </Card>
      <Card>
        <SectionTitle>Data</SectionTitle>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => { state.loadSampleData(); const n = useApp.getState().trades.filter((t) => t.type === "live").length; setMsg(`Sample data loaded — ${n} live trades across 3 accounts. Open the Dashboard to see it.`); }}>
            Load sample data
          </Button>
          <Button variant="danger" onClick={() => setConfirmClear(true)}>Clear everything</Button>
        </div>
        <p className="mt-3 text-xs text-mute">
          {state.cloud
            ? `Signed in${state.user?.email ? ` as ${state.user.email}` : ""}. Your journal syncs to your Supabase account and is available on any device you sign in to. Screenshots are stored in your private Supabase bucket.`
            : "TradeEdge is running in local mode — everything is stored in this browser. Add Supabase keys (see README) to sync to the cloud and sign in across devices. No code changes needed; the data layer is already abstracted behind a backend interface."}
        </p>
      </Card>
          </>
        )}
      </div>

      {msg && <p className="text-sm text-sub">{msg}</p>}

      {confirmClear && (
        <Modal open onClose={() => setConfirmClear(false)} title="Clear everything">
          <p className="text-sm text-sub">
            This deletes all accounts, trades, strategies, missed trades, tags, and screenshots from this device. Export a backup first if you want a way back.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>Keep my data</Button>
            <Button
              variant="danger"
              onClick={async () => {
                await state.clearAll();
                await clearImages();
                setConfirmClear(false);
                setMsg("All data cleared.");
              }}
            >
              Delete everything
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
