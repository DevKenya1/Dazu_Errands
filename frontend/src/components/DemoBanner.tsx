"use client";

import { useSession } from "@/lib/session";

/** Thin amber strip shown on every screen while the server is in DEMO_MODE. */
export function DemoBanner() {
  const { demoMode } = useSession();
  if (!demoMode) return null;
  return (
    <div className="bg-amber-400 px-3 py-1 text-center text-xs font-semibold text-amber-950">
      DEMO MODE: test data only, no real money moves
    </div>
  );
}
