"use client";

import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { Alert, Card, PageTitle, Spinner } from "@/components/ui";
import { JobCard } from "@/components/JobCard";

export default function MyErrands() {
  const { data, error, loading } = useLoad(() => api.listJobs(), 15_000);
  return (
    <>
      <PageTitle title="My errands" />
      {error && <Alert kind="error">{error}</Alert>}
      {loading && <Spinner />}
      {data?.jobs.length === 0 && <Card className="text-center text-sm text-zinc-600">Nothing here yet.</Card>}
      <div className="space-y-2">{data?.jobs.map((j) => <JobCard key={j.id} job={j} href={`/customer/jobs/${j.id}`} />)}</div>
    </>
  );
}
