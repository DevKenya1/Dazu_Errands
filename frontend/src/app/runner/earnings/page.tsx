"use client";

import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { formatDateTime, formatKes } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Alert, Card, PageTitle, Spinner } from "@/components/ui";

export default function Earnings() {
  const { t } = useT();
  const { data, error, loading } = useLoad(() => api.earnings(), 30_000);
  return (
    <>
      <PageTitle title="Earnings" />
      {error && <Alert kind="error">{error}</Alert>}
      {loading && <Spinner />}
      {data && (
        <>
          <Card className="mb-4 text-center">
            <p className="text-xs uppercase tracking-wide text-zinc-500">{t("totalEarned")}</p>
            <p className="text-4xl font-black text-brand">{formatKes(data.totalKes)}</p>
            <p className="text-sm text-zinc-500">{data.completedJobs} completed {data.completedJobs === 1 ? "job" : "jobs"}</p>
          </Card>
          <p className="mb-2 text-xs text-zinc-500">Paid out after the customer confirms delivery, after Dazu&apos;s service fee. (Demo: no real money moves.)</p>
          {data.items.length === 0 && <Card className="text-center text-sm text-zinc-600">Complete a job to see your earnings here.</Card>}
          <div className="space-y-2">
            {data.items.map((i) => (
              <Card key={i.jobId + i.at} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{i.description}</p>
                  <p className="text-xs text-zinc-500">{formatDateTime(i.at)}</p>
                </div>
                <p className="font-bold text-emerald-700">+{formatKes(i.amountKes)}</p>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}
