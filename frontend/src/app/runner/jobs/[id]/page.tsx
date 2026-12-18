"use client";

import Link from "next/link";
import { use, useMemo, useState } from "react";
import type { JobDto, RunnerProgressAction } from "@dazu/shared";
import { api } from "@/lib/api";
import { useJob } from "@/lib/useJob";
import { useT, type TKey } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { ERRAND_LABELS, STATUS_LABELS, formatKes, telHref } from "@/lib/format";
import { Alert, Button, Card, Field, PageTitle, Spinner, StatusBadge, inputClass } from "@/components/ui";
import { MapView, type MapMarker } from "@/components/MapView";
import { PanicButton } from "@/components/PanicButton";
import { PhotoCapture } from "@/components/runner/PhotoCapture";
import { OfferCard } from "@/components/runner/OfferCard";
import { ProblemCard } from "@/components/customer/TrackingExtras";
import { useRunner } from "@/components/runner/RunnerProvider";

const NEXT_STEP: Partial<Record<JobDto["status"], { action: RunnerProgressAction; label: TKey }>> = {
  ACCEPTED: { action: "ARRIVE_PICKUP", label: "arrivedPickup" },
  AT_PICKUP: { action: "CONFIRM_PICKUP", label: "pickedUp" },
  PICKED_UP: { action: "START_TRANSIT", label: "startDelivery" },
  IN_TRANSIT: { action: "ARRIVE_DROPOFF", label: "arrivedDropoff" },
};

export default function RunnerJob({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { user } = useSession();
  const { t } = useT();
  const { lastFixAt } = useRunner();
  const { job, error, reload } = useJob(id, 6_000);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pin, setPin] = useState("");

  const markers = useMemo<MapMarker[]>(() => {
    if (!job) return [];
    return [
      { ...job.pickup, id: "a", kind: "pickup", label: `Pickup: ${job.pickup.landmark}` },
      { ...job.dropoff, id: "b", kind: "dropoff", label: `Drop-off: ${job.dropoff.landmark}` },
    ];
  }, [job]);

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
    }
  }

  if (error && !job) return <Alert kind="error">{error}</Alert>;
  if (!job) return <Spinner label="Loading job..." />;

  const mine = job.runnerId === user?.id;
  const offeredToMe = job.status === "OFFERED" && job.offeredRunnerId === user?.id;
  const step = NEXT_STEP[job.status];
  const hasPickupPhoto = job.photos.some((p) => p.kind === "PICKUP");
  const hasDropoffPhoto = job.photos.some((p) => p.kind === "DROPOFF");
  const stepBlocked = job.status === "AT_PICKUP" && !hasPickupPhoto;
  const underWay = ["ACCEPTED", "AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "AT_DROPOFF"].includes(job.status);

  return (
    <div className="space-y-4">
      <Link href="/runner" className="text-sm font-semibold text-brand">← Jobs</Link>
      <PageTitle title={ERRAND_LABELS[job.errandType]} sub={job.description} right={<StatusBadge status={job.status} />} />

      {offeredToMe && <OfferCard job={job} onChange={() => reload()} />}
      {!mine && !offeredToMe && <Alert kind="warn">This job is not assigned to you any more.</Alert>}
      {actionError && <Alert kind="error">{actionError}</Alert>}

      {mine && underWay && !lastFixAt && <Alert kind="warn">Go online on the Jobs tab so the customer can see you on the map.</Alert>}

      <MapView markers={markers} height={220} />

      <Card className="space-y-2 text-sm">
        <div className="flex justify-between"><span className="text-zinc-500">You deliver for</span><strong>{job.customerName}</strong></div>
        <div><p className="text-zinc-500">Pickup</p><p className="font-semibold">{job.pickup.landmark}</p>{job.pickup.receiverPhone && <a className="font-semibold text-brand" href={telHref(job.pickup.receiverPhone)}>📞 {job.pickup.receiverPhone}</a>}</div>
        <div><p className="text-zinc-500">Drop-off</p><p className="font-semibold">{job.dropoff.landmark}</p>{job.dropoff.receiverName && <p>{job.dropoff.receiverName}</p>}{job.dropoff.receiverPhone && <a className="font-semibold text-brand" href={telHref(job.dropoff.receiverPhone)}>📞 {job.dropoff.receiverPhone}</a>}</div>
        {job.contents && <div className="flex justify-between gap-4"><span className="text-zinc-500">Contents</span><span className="text-right">{job.contents}</span></div>}
        <div className="flex justify-between"><span className="text-zinc-500">Job value</span><strong>{formatKes(job.priceKes)}</strong></div>
        {job.declaredValueKes >= 10_000 && <p className="font-semibold text-amber-700">High-value items ({formatKes(job.declaredValueKes)}): handle with care.</p>}
      </Card>

      {mine && step && (
        <Card className="space-y-3">
          <p className="font-semibold">{STATUS_LABELS[job.status]}</p>
          {job.status === "AT_PICKUP" && <PhotoCapture job={job} kind="PICKUP" onDone={reload} />}
          <Button full busy={busy} disabled={stepBlocked} className="min-h-14 text-lg" onClick={() => act(() => api.advanceJob(job.id, { action: step.action }))}>
            {t(step.label)}
          </Button>
        </Card>
      )}

      {mine && job.status === "AT_DROPOFF" && (
        <Card className="space-y-3 border-2 border-brand">
          <p className="font-semibold">At the drop-off</p>
          <PhotoCapture job={job} kind="DROPOFF" onDone={reload} />
          <Field label="Receiver's 4-digit PIN" hint="Ask the receiver for the PIN the customer gave them. Don't hand over the item without it.">
            <input
              className={`${inputClass} text-center font-mono text-3xl tracking-[0.5em]`}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              inputMode="numeric"
              autoComplete="off"
              placeholder="----"
              aria-label="Delivery PIN"
            />
          </Field>
          <Button full busy={busy} disabled={pin.length !== 4 || !hasDropoffPhoto} className="min-h-14 text-lg" onClick={() => act(async () => { await api.deliverJob(job.id, { pin }); setPin(""); })}>
            {t("confirmDelivery")}
          </Button>
          {!hasDropoffPhoto && <p className="text-center text-xs text-zinc-500">Take the drop-off photo first.</p>}
        </Card>
      )}

      {mine && job.status === "DELIVERED" && <Alert kind="success"><strong>Delivered.</strong> Your payment is released as soon as the customer confirms.</Alert>}
      {mine && job.status === "COMPLETED" && <Alert kind="success"><strong>Completed.</strong> Your earnings were added. See the Earnings tab.</Alert>}
      {job.status === "DISPUTED" && <Alert kind="warn">A problem was reported. Our team is reviewing and will contact you.</Alert>}
      {job.status === "CANCELLED" && <Alert>This job was cancelled.</Alert>}

      {mine && job.photos.length > 0 && !["AT_PICKUP", "AT_DROPOFF"].includes(job.status) && (
        <p className="text-center text-xs text-zinc-500">{job.photos.length} proof photo{job.photos.length > 1 ? "s" : ""} saved.</p>
      )}

      {mine && !["CANCELLED", "COMPLETED"].includes(job.status) && <ProblemCard job={job} onDone={reload} viewer="runner" />}
      {mine && underWay && <PanicButton jobId={job.id} />}
    </div>
  );
}
