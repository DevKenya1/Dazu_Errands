"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { useRunner } from "@/components/runner/RunnerProvider";
import { OfferCard } from "@/components/runner/OfferCard";
import { JobCard } from "@/components/JobCard";
import { PanicButton } from "@/components/PanicButton";
import { Alert, Card, PageTitle, TierBadge } from "@/components/ui";
import { timeAgo } from "@/lib/format";

const DONE = ["COMPLETED", "CANCELLED", "FAILED_REASSIGN"];

export default function RunnerHome() {
  const { user } = useSession();
  const { t } = useT();
  const router = useRouter();
  const { profile, verifications, loaded, online, toggling, trackingError, lastFixAt, setOnline } = useRunner();
  const { data, reload } = useLoad(() => api.listJobs(), online ? 4_000 : 15_000);
  const jobs = data?.jobs ?? [];
  const offers = jobs.filter((j) => j.status === "OFFERED" && j.offeredRunnerId === user?.id);
  const active = jobs.filter((j) => j.runnerId === user?.id && !DONE.includes(j.status) && j.status !== "DELIVERED");
  const waiting = jobs.filter((j) => j.runnerId === user?.id && j.status === "DELIVERED");
  const recent = jobs.filter((j) => j.runnerId === user?.id && DONE.includes(j.status)).slice(0, 3);
  const tier = profile?.tier ?? 0;
  const pending = verifications.filter((v) => v.status === "PENDING").length;
  const rejected = verifications.filter((v) => v.status === "REJECTED").length;

  return (
    <>
      <PageTitle title={`Hi, ${user?.name.split(" ")[0] ?? ""}`} right={<TierBadge tier={tier} />} />

      {loaded && tier < 1 && (
        <Card className="mb-4 space-y-2 border-amber-300 bg-amber-50">
          <p className="font-semibold text-amber-900">{pending > 0 ? "Pending verification" : "Verification needed"}</p>
          <p className="text-sm text-amber-900">
            {pending > 0
              ? "We are checking your documents. You can go online as soon as your ID and selfie are approved."
              : "Upload your ID and a selfie to start receiving jobs."}
            {rejected > 0 && " Some items were rejected: please resubmit them."}
          </p>
          <Link href="/runner/verification" className="inline-flex min-h-11 items-center font-semibold text-brand">Open verification →</Link>
        </Card>
      )}

      <Card className={`mb-4 space-y-3 ${online ? "border-2 border-emerald-500" : ""}`}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-lg font-bold">{online ? t("youAreOnline") : t("youAreOffline")}</p>
            <p className="text-xs text-zinc-500">{online ? (lastFixAt ? `Location shared ${timeAgo(lastFixAt)}` : "Getting your location...") : "Go online to receive job offers"}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={online}
            aria-label="Online"
            disabled={tier < 1 || toggling}
            onClick={() => setOnline(!online)}
            className={`relative h-10 w-20 shrink-0 rounded-full transition-colors disabled:opacity-40 ${online ? "bg-emerald-500" : "bg-zinc-300"}`}
          >
            <span className={`absolute top-1 h-8 w-8 rounded-full bg-white shadow transition-all ${online ? "left-11" : "left-1"}`} />
          </button>
        </div>
        {trackingError && <Alert kind="error">{trackingError}</Alert>}
        {online && (
          <Alert kind="warn">
            <strong>Keep this app open and your screen on.</strong> Phones pause websites that are in the background, and then you stop receiving jobs.
          </Alert>
        )}
      </Card>

      {offers.length > 0 && (
        <section className="mb-4 space-y-3">
          {offers.map((o) => (
            <OfferCard key={o.id} job={o} onChange={(accepted) => (accepted ? router.push(`/runner/jobs/${accepted}`) : reload())} />
          ))}
        </section>
      )}

      {active.length > 0 && (
        <section className="mb-4 space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Your current job</h2>
          {active.map((j) => <JobCard key={j.id} job={j} href={`/runner/jobs/${j.id}`} />)}
        </section>
      )}

      {waiting.length > 0 && (
        <section className="mb-4 space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Waiting for customer to confirm</h2>
          {waiting.map((j) => <JobCard key={j.id} job={j} href={`/runner/jobs/${j.id}`} />)}
        </section>
      )}

      {online && offers.length === 0 && active.length === 0 && (
        <Card className="mb-4 text-center text-sm text-zinc-600">
          <p className="font-semibold">Waiting for jobs near you...</p>
          <p>Offers appear here with a 3 minute timer.</p>
        </Card>
      )}

      {recent.length > 0 && (
        <section className="mb-4 space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Recent</h2>
          {recent.map((j) => <JobCard key={j.id} job={j} href={`/runner/jobs/${j.id}`} />)}
        </section>
      )}

      {online && <PanicButton />}
    </>
  );
}
