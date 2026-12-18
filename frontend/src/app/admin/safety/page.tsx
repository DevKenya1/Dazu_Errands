"use client";

import { useMemo, useState } from "react";
import type { JobDto, PanicAlertDto } from "@dazu/shared";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { ERRAND_LABELS, formatDateTime, formatKes, timeAgo } from "@/lib/format";
import { Alert, Button, Card, Input, PageTitle, StatusBadge } from "@/components/ui";
import { MapView, type MapMarker } from "@/components/MapView";

function PanicCard({ a, onChange }: { a: PanicAlertDto; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const markers = useMemo<MapMarker[]>(() => (a.location ? [{ id: a.id, ...a.location, kind: "alert", label: a.user.name }] : []), [a]);

  async function set(status: "ACKNOWLEDGED" | "RESOLVED" | "FALSE_ALARM") {
    setBusy(true);
    setError(null);
    try {
      await api.updatePanic(a.id, { status });
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className={`space-y-2 border-2 ${a.status === "ACTIVE" ? "border-red-500 bg-red-50" : "border-amber-400 bg-amber-50"}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-lg font-bold text-red-800">🚨 {a.user.name} <span className="text-sm font-normal">({a.user.role.toLowerCase()})</span></p>
          <a href={`tel:${a.user.phone}`} className="font-semibold text-brand">📞 {a.user.phone}</a>
        </div>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold">{a.status}</span>
      </div>
      <p className="text-xs text-zinc-600">Raised {timeAgo(a.createdAt)} ({formatDateTime(a.createdAt)}){a.jobId ? " · during a job" : ""}</p>
      {a.location ? <MapView markers={markers} height={160} /> : <p className="text-xs text-zinc-500">No location was sent.</p>}
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid grid-cols-3 gap-2">
        <Button variant="secondary" className="min-h-11 px-2 text-sm" disabled={busy || a.status !== "ACTIVE"} onClick={() => set("ACKNOWLEDGED")}>Acknowledge</Button>
        <Button className="min-h-11 px-2 text-sm" disabled={busy} onClick={() => set("RESOLVED")}>Resolve</Button>
        <Button variant="ghost" className="min-h-11 px-2 text-sm" disabled={busy} onClick={() => set("FALSE_ALARM")}>False alarm</Button>
      </div>
    </Card>
  );
}

function DisputeCard({ j, onChange }: { j: JobDto; onChange: () => void }) {
  const [busy, setBusy] = useState<"REFUND" | "RELEASE" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function resolve(outcome: "REFUND" | "RELEASE") {
    setBusy(outcome);
    setError(null);
    try {
      await api.resolveDispute(j.id, { outcome });
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{ERRAND_LABELS[j.errandType]} · {formatKes(j.priceKes)}</p>
        <StatusBadge status={j.status} />
      </div>
      <p className="text-sm text-zinc-600">{j.description}</p>
      <p className="text-xs text-zinc-500">Customer: {j.customerName} · Runner: {j.runner?.name ?? "-"}</p>
      {j.photos.length > 0 && <p className="text-xs text-zinc-500">{j.photos.length} proof photo(s) on file</p>}
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="danger" className="min-h-11 text-sm" busy={busy === "REFUND"} disabled={!!busy} onClick={() => resolve("REFUND")}>Refund customer</Button>
        <Button className="min-h-11 text-sm" busy={busy === "RELEASE"} disabled={!!busy} onClick={() => resolve("RELEASE")}>Pay runner</Button>
      </div>
    </Card>
  );
}

export default function Safety() {
  const panic = useLoad(() => api.adminPanic(false), 5_000);
  const disputes = useLoad(() => api.adminJobs("disputed"), 10_000);
  const complaints = useLoad(() => api.adminComplaints(), 15_000);
  const [resolution, setResolution] = useState<Record<string, string>>({});
  const alerts = panic.data?.alerts ?? [];

  return (
    <div className="space-y-6">
      <PageTitle title="Safety" sub="Panic alerts, disputes and complaints" />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Panic alerts ({alerts.length} open)</h2>
        {panic.error && <Alert kind="error">{panic.error}</Alert>}
        {panic.data && alerts.length === 0 && <Card className="text-center text-sm text-zinc-600">No open alerts.</Card>}
        {alerts.map((a) => <PanicCard key={a.id} a={a} onChange={panic.reload} />)}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Disputes ({disputes.data?.jobs.length ?? 0})</h2>
        {disputes.data?.jobs.length === 0 && <Card className="text-center text-sm text-zinc-600">No disputes.</Card>}
        {disputes.data?.jobs.map((j) => <DisputeCard key={j.id} j={j} onChange={disputes.reload} />)}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Open complaints ({complaints.data?.complaints.length ?? 0})</h2>
        {complaints.data?.complaints.length === 0 && <Card className="text-center text-sm text-zinc-600">No open complaints.</Card>}
        {complaints.data?.complaints.map((c) => (
          <Card key={c.id} className="space-y-2">
            <p className="text-sm"><strong>{c.category.replaceAll("_", " ")}</strong> · from {c.filedByName} · {formatDateTime(c.createdAt)}</p>
            <p className="text-sm text-zinc-700">{c.description}</p>
            <Input placeholder="What did you do about it?" value={resolution[c.id] ?? ""} onChange={(e) => setResolution({ ...resolution, [c.id]: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" className="min-h-11 text-sm" onClick={async () => { await api.resolveComplaint(c.id, { status: "REJECTED", resolution: resolution[c.id] }); await complaints.reload(); }}>Dismiss</Button>
              <Button className="min-h-11 text-sm" onClick={async () => { await api.resolveComplaint(c.id, { status: "RESOLVED", resolution: resolution[c.id] }); await complaints.reload(); }}>Mark resolved</Button>
            </div>
          </Card>
        ))}
      </section>
    </div>
  );
}