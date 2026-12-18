"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { PaymentIntentDto } from "@dazu/shared";
import { api } from "@/lib/api";
import { formatKes } from "@/lib/format";
import { Alert, Button, Card, PageTitle } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";

/** Waits for the M-Pesa prompt to be approved. In DEMO_MODE a panel lets the tester approve or decline. */
export default function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { user } = useSession();
  const { t } = useT();
  const [intent, setIntent] = useState<PaymentIntentDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        const i = await api.paymentStatus(id);
        if (cancelled) return;
        setIntent(i);
        if (i.status === "SUCCEEDED" && i.jobId) router.replace(`/customer/jobs/${i.jobId}`);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    }
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 2500);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [id, router]);

  async function resolve(outcome: "approve" | "decline") {
    setBusy(true);
    try {
      const i = await api.demoResolvePayment(id, { outcome });
      setIntent(i);
      if (i.status === "SUCCEEDED" && i.jobId) router.replace(`/customer/jobs/${i.jobId}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const failed = intent?.status === "FAILED";
  return (
    <>
      <PageTitle title="Pay with M-Pesa" />
      {error && <Alert kind="error">{error}</Alert>}

      {!failed && (
        <Card className="space-y-3 text-center">
          <div className="mx-auto flex h-16 w-16 animate-pulse items-center justify-center rounded-full bg-green-100 text-3xl">📱</div>
          <p className="text-lg font-semibold">Check your phone</p>
          <p className="text-sm text-zinc-600">
            An M-Pesa prompt for <strong>{intent ? formatKes(intent.amountKes) : "..."}</strong> was sent to {user?.phone}. Enter your M-Pesa PIN to pay.
          </p>
          <p className="text-xs text-zinc-500">Your money is held safely and only released to the runner after you confirm delivery.</p>
        </Card>
      )}

      {failed && (
        <div className="space-y-3">
          <Alert kind="error"><strong>Payment not completed.</strong> {intent?.failureReason}</Alert>
          <Link href="/customer/new" className="flex min-h-12 items-center justify-center rounded-xl bg-brand font-semibold text-white">Try again</Link>
        </div>
      )}

      {intent?.demo && intent.status === "PENDING" && (
        <Card className="mt-4 space-y-3 border-2 border-dashed border-amber-400 bg-amber-50">
          <p className="text-sm font-bold text-amber-900">Demo panel (no real money)</p>
          <p className="text-xs text-amber-800">Pretend to be the customer&apos;s phone: approve or decline the M-Pesa prompt.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => resolve("approve")} busy={busy}>{t("approvePayment")}</Button>
            <Button variant="danger" onClick={() => resolve("decline")} busy={busy}>{t("decline")}</Button>
          </div>
        </Card>
      )}
    </>
  );
}
