"use client";

import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { ERRAND_LABELS, formatKes, formatTime } from "@/lib/format";
import { Alert, Button, Card, PageTitle, Spinner, StatusBadge, TierBadge } from "@/components/ui";
import { MapView, type MapMarker } from "@/components/MapView";

/** Live jobs on a map, with the runner's position, plus a list with a "dispatch now" nudge. */
export default function LiveJobs() {
  const { data, error, loading, reload } = useLoad(() => api.adminJobs("active"), 8_000);
  const jobs = useMemo(() => data?.jobs ?? [], [data]);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const markers = useMemo<MapMarker[]>(
    () =>
      jobs.flatMap((j) => {
        const m: MapMarker[] = [{ id: `j${j.id}`, lat: j.pickup.lat, lng: j.pickup.lng, kind: "job", label: `${ERRAND_LABELS[j.errandType]}: ${j.pickup.landmark}` }];
        if (j.runner?.location) m.push({ id: `r${j.id}`, lat: j.runner.location.lat, lng: j.runner.location.lng, kind: "runner", label: `${j.runner.name} (${j.description})` });
        return m;
      }),
    [jobs],
  );

  async function dispatch(id: string) {
    setBusy(id);
    setActionError(null);
    try {
      await api.dispatchJob(id);
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageTitle title="Live jobs" sub={`${jobs.length} in progress. Updates every 8 seconds.`} />
      {error && <Alert kind="error">{error}</Alert>}
      {actionError && <Alert kind="error">{actionError}</Alert>}
      {loading && <Spinner />}
      <MapView markers={markers} height={280} className="mb-4" />
      {data && jobs.length === 0 && <Card className="text-center text-sm text-zinc-600">No jobs in progress.</Card>}
      <div className="space-y-2">
        {jobs.map((j) => (
          <Card key={j.id} className="space-y-1">
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold">{ERRAND_LABELS[j.errandType]} · {formatKes(j.priceKes)}</p>
              <StatusBadge status={j.status} />
            </div>
            <p className="text-sm text-zinc-600">{j.description}</p>
            <p className="text-xs text-zinc-500">{j.pickup.landmark} → {j.dropoff.landmark}</p>
            <p className="text-xs text-zinc-500">
              Customer: {j.customerName} · requested {formatTime(j.createdAt)}
              {j.declaredValueKes >= 10_000 && <strong className="text-amber-700"> · HIGH VALUE</strong>}
            </p>
            {j.runner && (
              <div className="flex items-center gap-2 pt-1 text-sm">
                <span>🛵 {j.runner.name}</span>
                <TierBadge tier={j.runner.tier} />
              </div>
            )}
            {["REQUESTED", "FAILED_REASSIGN", "OFFERED"].includes(j.status) && (
              <Button variant="secondary" className="mt-1 min-h-11 w-full text-sm" busy={busy === j.id} onClick={() => dispatch(j.id)}>
                Dispatch now
              </Button>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}