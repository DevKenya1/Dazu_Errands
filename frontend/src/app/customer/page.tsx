"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { Alert, Card, PageTitle, Spinner } from "@/components/ui";
import { JobCard } from "@/components/JobCard";

const DONE = ["COMPLETED", "CANCELLED", "FAILED_REASSIGN"];

export default function CustomerHome() {
  const { user } = useSession();
  const { t } = useT();
  const { data, error, loading } = useLoad(() => api.listJobs(), 10_000);
  const jobs = data?.jobs ?? [];
  const active = jobs.filter((j) => !DONE.includes(j.status));
  const recent = jobs.filter((j) => DONE.includes(j.status)).slice(0, 3);

  return (
    <>
      <PageTitle title={`Hello, ${user?.name.split(" ")[0] ?? ""}`} sub="What can we run for you today?" />
      <Link href="/customer/new" className="mb-5 flex min-h-16 items-center justify-center rounded-2xl bg-brand text-lg font-bold text-white shadow active:bg-teal-900">
        ➕ {t("requestErrand")}
      </Link>

      {error && <Alert kind="error">{error}</Alert>}
      {loading && <Spinner />}

      {active.length > 0 && (
        <section className="mb-5 space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">In progress</h2>
          {active.map((j) => <JobCard key={j.id} job={j} href={`/customer/jobs/${j.id}`} />)}
        </section>
      )}

      {!loading && jobs.length === 0 && (
        <Card className="text-center text-sm text-zinc-600">
          <p className="font-semibold">No errands yet</p>
          <p>Parcels, shopping, queueing and pickups, done by verified runners.</p>
        </Card>
      )}

      {recent.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Recent</h2>
            <Link href="/customer/jobs" className="text-sm font-semibold text-brand">See all</Link>
          </div>
          {recent.map((j) => <JobCard key={j.id} job={j} href={`/customer/jobs/${j.id}`} />)}
        </section>
      )}
    </>
  );
}
