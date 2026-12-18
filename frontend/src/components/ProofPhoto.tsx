"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** A private photo: fetched with the auth header, then shown from a local blob URL. */
export function ProofPhoto({ fileId, label }: { fileId: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    api
      .fileBlob(fileId)
      .then((b) => {
        if (cancelled) return;
        url = URL.createObjectURL(b);
        setSrc(url);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [fileId]);

  return (
    <figure className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local blob URL: next/image cannot optimise it
        <img src={src} alt={label} className="h-32 w-full object-cover" />
      ) : (
        <div className="flex h-32 items-center justify-center text-xs text-zinc-500">{failed ? "Photo unavailable" : "Loading photo..."}</div>
      )}
      <figcaption className="px-2 py-1 text-center text-xs text-zinc-600">{label}</figcaption>
    </figure>
  );
}
