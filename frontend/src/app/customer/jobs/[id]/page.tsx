"use client";

import Link from "next/link";
import { use, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useJob } from "@/lib/useJob";
import { useT } from "@/lib/i18n";
import { ERRAND_LABELS, STATUS_LABELS, formatKes, telHref } from "@/lib/format";
import { Alert, Button, Card, PageTitle, Spinner, StatusBadge, TierBadge } from "@/components/ui";
import { MapView, type MapMarker } from "@/components/MapView";
import { Timeline } from "@/components/Timeline";
import { PanicButton } from "@/components/PanicButton";
import { ProofPhoto } from "@/components/ProofPhoto";
import { ProblemCard, RateCard, ShareCard } from "@/components/customer/TrackingExtras";
import { FavouriteToggle } from "@/components/customer/Extras";

const CANCELLABLE = ["REQUESTED", "OFFERED", "ACCEPTED", "AT_PICKUP", "FAILED_REASSIGN"];
const UNDER_WAY = ["ACCEPTED", "AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "AT_DROPOFF", "DELIVERED"];
const SHOW_PIN = ["REQUESTED", "OFFERED", "ACCEPTED", "AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "AT_DROPOFF", "DISPUTED"];

export default function TrackJob({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useT();
  const { job, events, error, live, runnerPos, reload } = useJob(id);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const runnerAt = runnerPos ?? job?.runner?.location ?? null;
  const markers = useMemo<MapMarker[]>(() => {
    if (!job) return [];
    const m: MapMarker[] = [
      { ...job.pickup, id: "a", kind: "pickup", label: `Pickup: ${job.pickup.landmark}` },
      { ...job.dropoff, id: "b", kind: "dropoff", label: `Drop-off: ${job.dropoff.landmark}` },
    ];
    if (runnerAt && UNDER_WAY.includes(job.status)) m.push({ id: "r", lat: runnerAt.lat, lng: runnerAt.lng, kind: "runner", label: job.runner?.name ?? "Runner" });
    return m;
  }, [job, runnerAt]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
      setConfirmCancel(false);
    }
  }

  if (error && !job) return <Alert kind="error">{error}</Alert>;
  if (!job) return <Spinner label="Loading your errand..." />;

  const photos = job.photos;
  return (
    <div className="space-y-4">
      <Link href="/customer" className="text-sm font-semibold text-brand">← Home</Link>
      <PageTitle
        title={ERRAND_LABELS[job.errandType]}
        sub={job.description}
        right={<span className={`rounded-full px-2 py-1 text-xs font-semibold ${live ? "bg-green-100 text-green-800" : "bg-zinc-200 text-zinc-600"}`}>{live ? "● Live" : "Updating"}</span>}
      />

      <Card className="space-y-1">
        <StatusBadge status={job.status} />
        <p className="text-lg font-semibold">{STATUS_LABELS[job.status]}</p>
        {job.status === "OFFERED" && <p className="text-sm text-zinc-500">If a runner doesn&apos;t answer within 3 minutes we try the next nearest one.</p>}
        {job.status === "FAILED_REASSIGN" && <p className="text-sm text-zinc-500">No runner is available right now. You can cancel for a full refund, or wait for our team to try again.</p>}
        {job.status === "DISPUTED" && <p className="text-sm text-zinc-500">Your payment is on hold until our team decides.</p>}
        {job.status === "CANCELLED" && <p className="text-sm text-zinc-500">Your payment of {formatKes(job.priceKes)} was refunded.</p>}
      </Card>

      {actionError && <Alert kind="error">{actionError}</Alert>}

      {job.receiverPin && SHOW_PIN.includes(job.status) && (
        <Card className="border-2 border-brand bg-teal-50 text-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{t("deliveryPin")}</p>
          <p className="font-mono text-5xl font-black tracking-[0.3em] text-teal-900" aria-label={`Delivery PIN ${job.receiverPin.split("").join(" ")}`}>{job.receiverPin}</p>
          <p className="mt-1 text-xs text-teal-800">Give this to the <strong>receiver</strong>. They read it to the runner only when they have the item. Never share it with anyone else.</p>
        </Card>
      )}

      {job.runner && (
        <Card className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-100 text-xl font-bold text-teal-800">{job.runner.name[0]}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{job.runner.name}</p>
            <TierBadge tier={job.runner.tier} />
          </div>
        </Card>
      )}

      <MapView markers={markers} height={260} />

      <Card>
        <h2 className="mb-3 font-semibold">Progress</h2>
        <Timeline entries={events.filter((e) => e.fromStatus !== e.toStatus).map((e) => ({ status: e.toStatus, at: e.createdAt }))} />
      </Card>

      {photos.length > 0 && (
        <Card className="space-y-2">
          <h2 className="font-semibold">Photo proof</h2>
          <div className="grid grid-cols-2 gap-2">
            {photos.map((p) => <ProofPhoto key={p.fileId} fileId={p.fileId} label={p.kind === "PICKUP" ? "At pickup" : "At drop-off"} />)}
          </div>
        </Card>
      )}

      <Card className="space-y-1 text-sm">
        <div className="flex justify-between"><span className="text-zinc-500">Price (paid)</span><strong>{formatKes(job.priceKes)}</strong></div>
        {job.contents && <div className="flex justify-between gap-4"><span className="text-zinc-500">Contents</span><span className="text-right">{job.contents}</span></div>}
        <div className="flex justify-between gap-4"><span className="text-zinc-500">Receiver</span><span className="text-right">{job.dropoff.receiverName ?? "-"} {job.dropoff.receiverPhone && <a className="font-semibold text-brand" href={telHref(job.dropoff.receiverPhone)}>{job.dropoff.receiverPhone}</a>}</span></div>
      </Card>

      {job.status === "DELIVERED" && (
        <Card className="space-y-3 border-2 border-emerald-500 bg-emerald-50">
          <p className="font-semibold text-emerald-900">The runner says it was delivered with the correct PIN.</p>
          <p className="text-sm text-emerald-900">Confirm to release the payment to your runner, or report a problem.</p>
          <Button full busy={busy} onClick={() => act(() => api.completeJob(job.id))}>{t("confirmDeliveryPay")}</Button>
        </Card>
      )}

      {job.status === "COMPLETED" && <RateCard job={job} onDone={reload} />}
      {job.status === "COMPLETED" && job.runner && <FavouriteToggle runnerId={job.runner.id} runnerName={job.runner.name} />}

      {!["COMPLETED", "CANCELLED", "FAILED_REASSIGN"].includes(job.status) && <ShareCard jobId={job.id} />}

      {CANCELLABLE.includes(job.status) &&
        (confirmCancel ? (
          <Card className="space-y-2 border-red-300 bg-red-50">
            <p className="text-sm font-semibold text-red-900">Cancel this errand? You get a full refund.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setConfirmCancel(false)}>{t("keepIt")}</Button>
              <Button variant="danger" busy={busy} onClick={() => act(() => api.cancelJob(job.id, { reason: "Cancelled by customer" }))}>{t("yesCancel")}</Button>
            </div>
          </Card>
        ) : (
          <Button variant="secondary" full onClick={() => setConfirmCancel(true)}>{t("cancelErrand")}</Button>
        ))}

      {job.runner && job.status !== "CANCELLED" && <ProblemCard job={job} onDone={reload} />}
      {UNDER_WAY.includes(job.status) && <PanicButton jobId={job.id} />}
    </div>
  );
}
