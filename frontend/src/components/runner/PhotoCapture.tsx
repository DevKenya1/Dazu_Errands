"use client";

import { useRef, useState } from "react";
import type { JobDto, PhotoKind } from "@dazu/shared";
import { api } from "@/lib/api";
import { compressImage } from "@/lib/image";
import { Alert, Button } from "@/components/ui";
import { ProofPhoto } from "@/components/ProofPhoto";

/** Take (or choose) a photo as proof at pickup or drop-off. Opens the phone camera directly. */
export function PhotoCapture({ job, kind, onDone }: { job: JobDto; kind: PhotoKind; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = job.photos.filter((p) => p.kind === kind).at(-1);
  const label = kind === "PICKUP" ? "pickup" : "drop-off";

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await compressImage(file);
      const up = await api.upload(`${kind}_PHOTO`, blob, "proof.jpg");
      await api.attachPhoto(job.id, { kind, fileId: up.id });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      {error && <Alert kind="error">{error}</Alert>}
      {existing && <ProofPhoto fileId={existing.fileId} label={`Your ${label} photo`} />}
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <Button type="button" variant={existing ? "secondary" : "primary"} full busy={busy} onClick={() => input.current?.click()}>
        📷 {existing ? `Retake ${label} photo` : `Take ${label} photo`}
      </Button>
      {!existing && <p className="text-center text-xs text-zinc-500">A photo is required before you can continue.</p>}
    </div>
  );
}
