"use client";

import { PageHeader } from "@/components/ui/primitives";
import { MissedPanel } from "@/components/trades/MissedPanel";

export default function MissedTradesPage() {
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Review" title="Missed Trades" description="Setups you saw but didn't take, and why. Only real, valid setups count." />
      <MissedPanel />
    </div>
  );
}
