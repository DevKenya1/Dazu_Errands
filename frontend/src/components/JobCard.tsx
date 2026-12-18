import Link from "next/link";
import type { JobDto } from "@dazu/shared";
import { Card, StatusBadge } from "@/components/ui";
import { ERRAND_LABELS, formatDateTime, formatKes } from "@/lib/format";

/** One job in a list. */
export function JobCard({ job, href }: { job: JobDto; href: string }) {
  return (
    <Link href={href} className="block">
      <Card className="space-y-1 active:bg-zinc-50">
        <div className="flex items-start justify-between gap-2">
          <p className="font-semibold">{ERRAND_LABELS[job.errandType]}</p>
          <p className="font-semibold">{formatKes(job.priceKes)}</p>
        </div>
        <p className="line-clamp-2 text-sm text-zinc-600">{job.description}</p>
        <p className="text-xs text-zinc-500">
          {job.pickup.landmark} → {job.dropoff.landmark}
        </p>
        <div className="flex items-center justify-between pt-1">
          <StatusBadge status={job.status} />
          <span className="text-xs text-zinc-400">{formatDateTime(job.createdAt)}</span>
        </div>
      </Card>
    </Link>
  );
}
