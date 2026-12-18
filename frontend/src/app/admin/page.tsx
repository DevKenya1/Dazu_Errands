"use client";

import { useState } from "react";
import type { AdminVerificationDto } from "@dazu/shared";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { formatDateTime } from "@/lib/format";
import { Alert, Button, Card, Input, PageTitle, Spinner, TierBadge } from "@/components/ui";
import { DocPreview } from "@/components/DocPreview";

const TYPE_LABEL: Record<string, string> = {
  ID_CHECK: "National ID",
  SELFIE: "Selfie",
  POLICE_CLEARANCE: "Police clearance",
  GUARANTOR: "Guarantor",
};

function Item({ v, onDone }: { v: AdminVerificationDto; onDone: (msg: string) => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function review(decision: "APPROVED" | "REJECTED") {
    setBusy(true);
    setError(null);
    try {
      const res = await api.reviewVerification(v.id, { decision, notes: notes || undefined });
      const r = res.verification;
      onDone(
        r.status === "APPROVED"
          ? `${v.runner.name}: ${TYPE_LABEL[v.type]} approved. Tier is now ${res.tier}.`
          : `${v.runner.name}: ${TYPE_LABEL[v.type]} rejected${r.notes ? ` (${r.notes})` : ""}.`,
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{v.runner.name}</p>
          <p className="text-xs text-zinc-500">{v.runner.phone} · sent {formatDateTime(v.createdAt)}</p>
        </div>
        <TierBadge tier={v.runner.tier} />
      </div>
      <p className="text-sm font-semibold">{TYPE_LABEL[v.type]}</p>
      {v.fileId && <DocPreview fileId={v.fileId} label={TYPE_LABEL[v.type]} />}
      {!v.fileId && v.type !== "GUARANTOR" && <p className="text-xs text-zinc-500">No file attached (seeded example).</p>}
      {v.details && (
        <div className="rounded-xl bg-zinc-50 p-3 text-sm">
          <p><strong>{v.details.name}</strong> ({v.details.relationship})</p>
          <a className="font-semibold text-brand" href={`tel:${v.details.phone}`}>📞 {v.details.phone}</a>
        </div>
      )}
      {error && <Alert kind="error">{error}</Alert>}
      {rejecting ? (
        <div className="space-y-2">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reason (the runner will see this)" />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setRejecting(false)} disabled={busy}>Back</Button>
            <Button variant="danger" busy={busy} onClick={() => review("REJECTED")}>Reject</Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => setRejecting(true)} disabled={busy}>Reject</Button>
          <Button busy={busy} onClick={() => review("APPROVED")}>Approve</Button>
        </div>
      )}
    </Card>
  );
}

export default function VerificationQueue() {
  const { data, error, loading, reload } = useLoad(() => api.adminVerifications(), 20_000);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <>
      <PageTitle title="Verification queue" sub="Approve documents to give runners their tier" />
      {message && <div className="mb-3"><Alert kind="success">{message}</Alert></div>}
      {error && <Alert kind="error">{error}</Alert>}
      {loading && <Spinner />}
      {data?.verifications.length === 0 && <Card className="text-center text-sm text-zinc-600">Nothing waiting. 🎉</Card>}
      <div className="space-y-3">
        {data?.verifications.map((v) => (
          <Item key={v.id} v={v} onDone={(m) => { setMessage(m); void reload(); }} />
        ))}
      </div>
      <p className="mt-4 text-xs text-zinc-500">Approving runs the identity check (a mock in this prototype). Tier 1 = ID + selfie, tier 2 adds a guarantor, tier 3 adds police clearance.</p>
    </>
  );
}
