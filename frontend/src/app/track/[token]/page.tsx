"use client";

import { use, useMemo } from "react";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { ERRAND_LABELS, STATUS_LABELS, formatTime } from "@/lib/format";
import { Card, Spinner, StatusBadge, TierBadge } from "@/components/ui";
import { MapView, type MapMarker } from "@/components/MapView";
import { Timeline } from "@/components/Timeline";

/** Public, read-only page for someone the customer shared a link with. No login, refreshes every 10 seconds. */
export default function PublicTrack({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { data, error, loading } = useLoad(() => api.publicTracking(token), 10_000);

  const markers = useMemo<MapMarker[]>(() => {
    if (!data) return [];
    const m: MapMarker[] = [
      { id: "a", ...data.pickup, kind: "pickup", label: data.pickupLandmark },
      { id: "b", ...data.dropoff, kind: "dropoff", label: data.dropoffLandmark },
    ];
    if (data.runnerLocation) m.push({ id: "r", lat: data.runnerLocation.lat, lng: data.runnerLocation.lng, kind: "runner", label: data.runner?.firstName ?? "Runner" });
    return m;
  }, [data]);

  return (
    <main className="mx-auto w-full max-w-md space-y-4 p-4">
      <header className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-xl font-black text-white">D</div>
        <div>
          <h1 className="text-lg font-bold leading-tight">Dazu Errands</h1>
          <p className="text-xs text-zinc-500">Live tracking (read-only)</p>
        </div>
      </header>

      {loading && <Spinner />}
      {error && !data && (
        <Card className="text-center">
          <p className="font-semibold">This link is not available</p>
          <p className="text-sm text-zinc-600">{error}. Ask {"the sender"} for a new link.</p>
        </Card>
      )}

      {data && (
        <>
          <Card className="space-y-1">
            <p className="text-sm text-zinc-600">{data.customerFirstName} shared this delivery with you</p>
            <StatusBadge status={data.status} />
            <p className="text-lg font-semibold">{STATUS_LABELS[data.status]}</p>
            <p className="text-xs text-zinc-500">{ERRAND_LABELS[data.errandType]} · updated {formatTime(data.updatedAt)}</p>
          </Card>

          {data.runner && (
            <Card className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-teal-100 text-lg font-bold text-teal-800">{data.runner.firstName[0]}</div>
              <div>
                <p className="font-semibold">{data.runner.firstName} is your runner</p>
                <TierBadge tier={data.runner.tier} />
              </div>
            </Card>
          )}

          <MapView markers={markers} height={280} />
          <p className="-mt-2 text-xs text-zinc-500">A: {data.pickupLandmark} · B: {data.dropoffLandmark}</p>

          <Card>
            <h2 className="mb-3 font-semibold">Progress</h2>
            <Timeline entries={data.timeline} />
          </Card>
        </>
      )}
    </main>
  );
}
