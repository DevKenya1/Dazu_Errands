"use client";

import { useEffect, useState } from "react";
import type { JobDto } from "@dazu/shared";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ERRAND_LABELS, formatKes } from "@/lib/format";
import { Alert, Button, Card } from "@/components/ui";

/** Seconds left until `iso`, ticking every second. */
export function useCountdown(iso: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000)) : 0;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** An incoming job offer with a countdown. Accept or decline. */
export function OfferCard({ job, onChange }: { job: JobDto; onChange: (acceptedId?: string) => void }) {
  const { t } = useT();
  const left = useCountdown(job.offerExpiresAt);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const expired = left === 0;

  async function act(kind: "accept" | "decline") {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "accept") await api.acceptJob(job.id);
      else await api.declineJob(job.id);
      onChange(kind === "accept" ? job.id : undefined);
    } catch (e) {
      setError((e as Error).message);
      onChange();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="space-y-3 border-2 border-brand">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand">{t("newOffer")}</p>
          <p className="text-lg font-bold">{ERRAND_LABELS[job.errandType]}</p>
        </div>
        <div className="text-right">
          <p className="text-xl font-bold">{formatKes(job.priceKes)}</p>
          <p className={`text-sm font-semibold ${left <= 30 ? "text-red-600" : "text-zinc-600"}`} aria-live="off">{expired ? "Expired" : `${mmss(left)} left`}</p>
        </div>
      </div>
      <div className="space-y-1 text-sm">
        <p><span className="font-semibold">From:</span> {job.pickup.landmark}</p>
        <p><span className="font-semibold">To:</span> {job.dropoff.landmark}</p>
        <p className="text-zinc-500">About {job.distanceKm} km · {job.description}{job.contents ? ` · ${job.contents}` : ""}</p>
        {job.declaredValueKes >= 10_000 && <p className="font-semibold text-amber-700">High-value items ({formatKes(job.declaredValueKes)}): handle with care</p>}
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={expired} busy={busy === "decline"} onClick={() => act("decline")}>{t("decline")}</Button>
        <Button disabled={expired} busy={busy === "accept"} onClick={() => act("accept")}>{t("accept")}</Button>
      </div>
    </Card>
  );
}
