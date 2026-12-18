"use client";

import { useRef, useState } from "react";
import type { VerificationDto, VerificationType } from "@dazu/shared";
import { api } from "@/lib/api";
import { compressImage } from "@/lib/image";
import { useRunner } from "@/components/runner/RunnerProvider";
import { Alert, Button, Card, Field, Input, PageTitle, TierBadge } from "@/components/ui";

const DOCS: { type: Exclude<VerificationType, "GUARANTOR">; title: string; help: string; capture?: "user" | "environment" }[] = [
  { type: "ID_CHECK", title: "National ID or passport", help: "A clear photo of the front of your ID.", capture: "environment" },
  { type: "SELFIE", title: "Selfie", help: "A photo of your face, in good light.", capture: "user" },
  { type: "POLICE_CLEARANCE", title: "Police clearance (Certificate of Good Conduct)", help: "Photo or PDF. Needed for Tier 3 (high-value jobs)." },
];

const STATUS_STYLE = { PENDING: "bg-amber-100 text-amber-900", APPROVED: "bg-emerald-100 text-emerald-800", REJECTED: "bg-red-100 text-red-800" } as const;
const STATUS_TEXT = { PENDING: "Pending review", APPROVED: "Approved", REJECTED: "Rejected" } as const;

function StatusPill({ v }: { v?: VerificationDto }) {
  if (!v) return <span className="rounded-full bg-zinc-200 px-2.5 py-0.5 text-xs font-semibold text-zinc-700">Not submitted</span>;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[v.status]}`}>{STATUS_TEXT[v.status]}</span>;
}

function DocCard({ doc, current, onDone }: { doc: (typeof DOCS)[number]; current?: VerificationDto; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const locked = current && current.status !== "REJECTED";

  async function submit() {
    const file = input.current?.files?.[0];
    if (!file) return setError("Choose or take a photo first.");
    setBusy(true);
    setError(null);
    try {
      const blob = await compressImage(file);
      const up = await api.upload(doc.type, blob, file.type === "application/pdf" ? "document.pdf" : "document.jpg");
      await api.submitVerification({ type: doc.type, fileId: up.id });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-semibold">{doc.title}</h2>
        <StatusPill v={current} />
      </div>
      <p className="text-sm text-zinc-600">{doc.help}</p>
      {current?.status === "REJECTED" && <Alert kind="error">Rejected{current.notes ? `: ${current.notes}` : ""}. Please upload a clearer one.</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {!locked && (
        <>
          <input ref={input} type="file" accept={doc.type === "POLICE_CLEARANCE" ? "image/*,application/pdf" : "image/*"} capture={doc.capture} onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)} className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-teal-50 file:px-4 file:font-semibold file:text-teal-800" />
          {fileName && <p className="truncate text-xs text-zinc-500">{fileName}</p>}
          <Button full busy={busy} onClick={submit}>Upload and submit</Button>
        </>
      )}
    </Card>
  );
}

function GuarantorCard({ current, onDone }: { current?: VerificationDto; onDone: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [relationship, setRelationship] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = current && current.status !== "REJECTED";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.submitVerification({ type: "GUARANTOR", details: { name, phone, relationship } });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-semibold">Guarantor</h2>
        <StatusPill v={current} />
      </div>
      <p className="text-sm text-zinc-600">Someone who knows you and can vouch for you (not a relative living with you). Needed for Tier 2.</p>
      {current?.status === "REJECTED" && <Alert kind="error">Rejected{current.notes ? `: ${current.notes}` : ""}.</Alert>}
      {locked && current?.details && <p className="text-sm">{current.details.name} ({current.details.relationship}), {current.details.phone}</p>}
      {error && <Alert kind="error">{error}</Alert>}
      {!locked && (
        <form onSubmit={submit} className="space-y-3">
          <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></Field>
          <Field label="Phone number"><Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="0712 345 678" required /></Field>
          <Field label="How do they know you?"><Input value={relationship} onChange={(e) => setRelationship(e.target.value)} placeholder="e.g. Former employer, neighbour" required minLength={2} /></Field>
          <Button type="submit" full busy={busy}>Submit guarantor</Button>
        </form>
      )}
    </Card>
  );
}

export default function Verification() {
  const { profile, verifications, refresh } = useRunner();
  const byType = (t: VerificationType) => verifications.find((v) => v.type === t);
  const allSubmitted = verifications.length >= 4 || (verifications.some((v) => v.type === "ID_CHECK") && verifications.some((v) => v.type === "SELFIE"));
  const tier = profile?.tier ?? 0;

  return (
    <div className="space-y-4">
      <PageTitle title="Verification" sub="Customers trust verified runners" right={<TierBadge tier={tier} />} />

      {tier === 0 && allSubmitted && (
        <Alert kind="warn"><strong>Pending verification.</strong> We are checking what you sent. You will be able to go online as soon as your ID and selfie are approved.</Alert>
      )}
      {tier >= 1 && <Alert kind="success">You are verified at tier {tier}. Add more documents to unlock more jobs.</Alert>}

      <Card className="text-sm text-zinc-600">
        <p><strong>Tier 1</strong>: ID + selfie. Everyday jobs.</p>
        <p><strong>Tier 2</strong>: + guarantor.</p>
        <p><strong>Tier 3</strong>: + police clearance. Also high-value jobs (KES 10,000 or more).</p>
      </Card>

      {DOCS.map((d) => <DocCard key={d.type} doc={d} current={byType(d.type)} onDone={refresh} />)}
      <GuarantorCard current={byType("GUARANTOR")} onDone={refresh} />
    </div>
  );
}
