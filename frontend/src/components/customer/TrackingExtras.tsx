"use client";

import { useState } from "react";
import { COMPLAINT_CATEGORIES, type JobDto, type ShareLinkDto } from "@dazu/shared";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Alert, Button, Card, Field, Input } from "@/components/ui";

const CATEGORY_LABELS: Record<string, string> = {
  LATE: "Runner is late",
  DAMAGED_ITEM: "Item damaged",
  NOT_DELIVERED: "Item not delivered",
  RUDE_OR_UNSAFE: "Rude or unsafe behaviour",
  WRONG_CHARGE: "Wrong charge",
  OTHER: "Something else",
};

/** One trusted contact gets a read-only link (no login) to follow the delivery. */
export function ShareCard({ jobId }: { jobId: string }) {
  const { t } = useT();
  const [link, setLink] = useState<ShareLinkDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = link ? `${window.location.origin}${link.path}` : "";

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setLink(await api.shareJob(jobId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    try {
      await api.stopSharing(jobId);
      setLink(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Share with someone you trust</h2>
      {error && <Alert kind="error">{error}</Alert>}
      {!link ? (
        <>
          <p className="text-sm text-zinc-600">They can follow this delivery on a map. No login needed. They cannot see your phone number, PIN or price.</p>
          <Button variant="secondary" full onClick={create} busy={busy}>{t("createLink")}</Button>
        </>
      ) : (
        <>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="min-h-12 w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3 text-sm" aria-label="Tracking link" />
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard?.writeText(url).catch(() => undefined);
                setCopied(true);
              }}
            >
              {copied ? "Copied ✓" : "Copy link"}
            </Button>
            <a
              className="flex min-h-12 items-center justify-center rounded-xl bg-green-600 px-3 text-base font-semibold text-white active:bg-green-800"
              href={`https://wa.me/?text=${encodeURIComponent(`Follow my Dazu delivery live: ${url}`)}`}
              target="_blank"
              rel="noreferrer"
            >
              WhatsApp
            </a>
          </div>
          <Button variant="ghost" full onClick={stop} busy={busy}>{t("stopSharing")}</Button>
        </>
      )}
    </Card>
  );
}

/** 1 to 5 stars after a completed job. */
export function RateCard({ job, onDone }: { job: JobDto; onDone: () => void }) {
  const { t } = useT();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (job.rating) {
    return (
      <Card>
        <p className="text-sm font-semibold">Your rating</p>
        <p className="text-xl text-amber-500" aria-label={`${job.rating.stars} stars`}>{"★".repeat(job.rating.stars)}{"☆".repeat(5 - job.rating.stars)}</p>
        {job.rating.comment && <p className="text-sm text-zinc-600">{job.rating.comment}</p>}
      </Card>
    );
  }
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">How was {job.runner?.name.split(" ")[0] ?? "your runner"}?</h2>
      {error && <Alert kind="error">{error}</Alert>}
      <div className="flex justify-center gap-1" role="radiogroup" aria-label="Stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setStars(n)} className={`min-h-12 min-w-12 text-4xl ${n <= stars ? "text-amber-500" : "text-zinc-300"}`}>
            ★
          </button>
        ))}
      </div>
      <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment (optional)" maxLength={500} />
      <Button
        full
        disabled={stars === 0}
        busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api.rateJob(job.id, { stars, comment: comment || undefined });
            onDone();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t("submitRating")}
      </Button>
    </Card>
  );
}

/** Report a problem; optionally freeze the payment so an admin decides. */
export function ProblemCard({ job, onDone, viewer = "customer" }: { job: JobDto; onDone: () => void; viewer?: "customer" | "runner" }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<(typeof COMPLAINT_CATEGORIES)[number]>("OTHER");
  const [description, setDescription] = useState("");
  const [hold, setHold] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const { t } = useT();
  const canHold = ["ACCEPTED", "AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "AT_DROPOFF", "DELIVERED"].includes(job.status);

  if (sent) return <Alert kind="success">Thank you. We received your report and will look into it.</Alert>;
  if (!open) return <Button variant="secondary" full onClick={() => setOpen(true)}>{t("reportProblem")}</Button>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.reportProblem(job.id, { category, description, holdPayment: hold });
      setSent(true);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-3">
        <h2 className="font-semibold">Report a problem</h2>
        {error && <Alert kind="error">{error}</Alert>}
        <Field label="What went wrong?">
          <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className="min-h-12 w-full rounded-xl border border-zinc-300 bg-white px-3">
            {COMPLAINT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
        </Field>
        <Field label="Tell us more">
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} required minLength={3} rows={3} className="w-full rounded-xl border border-zinc-300 p-3" />
        </Field>
        {canHold && (
          <label className="flex min-h-12 items-start gap-3 text-sm">
            <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} className="mt-1 h-6 w-6 accent-teal-700" />
            <span><strong>Hold the payment</strong> until our team has looked at it.{viewer === "customer" ? " The runner will not be paid meanwhile." : ""}</span>
          </label>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Close</Button>
          <Button type="submit" busy={busy}>Send report</Button>
        </div>
      </form>
    </Card>
  );
}
