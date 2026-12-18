"use client";

import { useMemo } from "react";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { timeAgo } from "@/lib/format";
import { Alert, Card, PageTitle, Spinner, TierBadge } from "@/components/ui";
import { MapView, type MapMarker } from "@/components/MapView";

export default function Runners() {
  const { data, error, loading } = useLoad(() => api.adminRunners(), 10_000);
  const runners = useMemo(() => data?.runners ?? [], [data]);
  const markers = useMemo<MapMarker[]>(
    () => runners.filter((r) => r.isOnline && r.lastLocation).map((r) => ({ id: r.userId, ...r.lastLocation!, kind: "runner" as const, label: `${r.name} (tier ${r.tier})` })),
    [runners],
  );

  return (
    <>
      <PageTitle title="Runners" sub={`${runners.filter((r) => r.isOnline).length} online of ${runners.length}`} />
      {error && <Alert kind="error">{error}</Alert>}
      {loading && <Spinner />}
      <MapView markers={markers} height={240} className="mb-4" />
      <div className="space-y-2">
        {runners.map((r) => (
          <Card key={r.userId} className="flex items-center gap-3">
            <span className={`h-3 w-3 shrink-0 rounded-full ${r.isOnline ? "bg-emerald-500" : "bg-zinc-300"}`} title={r.isOnline ? "Online" : "Offline"} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{r.name}</p>
              <p className="text-xs text-zinc-500">
                <a href={`tel:${r.phone}`} className="text-brand">{r.phone}</a>
                {r.lastLocationAt && ` · seen ${timeAgo(r.lastLocationAt)}`}
              </p>
            </div>
            <TierBadge tier={r.tier} />
          </Card>
        ))}
      </div>
    </>
  );
}