import { IconChip } from "@/components/ui/primitives";

export function Delta({ delta }: { delta: { text: string; good: boolean } }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${delta.good ? "bg-pos/12 text-pos" : "bg-neg/12 text-neg"}`}>{delta.text}</span>;
}

/** KPI card: icon and label, the number, and a small picture of what is behind it. */
export function KpiWide({ label, value, icon, tone, hint, delta, visual, below }: { label: string; value: string; icon: string; tone: React.ComponentProps<typeof IconChip>["tone"]; hint?: string; delta?: { text: string; good: boolean } | null; visual?: React.ReactNode; below?: React.ReactNode }) {
  return (
    <div className="premium-card flex min-w-0 flex-col justify-between gap-4 rounded-[20px] border border-edge bg-card p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <IconChip d={icon} tone={tone} size={34} />
        <span className="text-[13px] font-medium leading-tight text-sub">{label}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-[26px] font-semibold leading-none tracking-[-0.03em] text-ink sm:text-[30px] min-[1400px]:text-[36px]">{value}</div>
          <div className="mt-2 flex min-h-[18px] flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-mute">
            {delta && <Delta delta={delta} />}
            {hint && <span>{hint}</span>}
          </div>
          {below && <div className="mt-2.5">{below}</div>}
        </div>
        {visual && <div className="hidden shrink-0 sm:block">{visual}</div>}
      </div>
    </div>
  );
}
