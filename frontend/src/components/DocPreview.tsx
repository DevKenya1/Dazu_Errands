"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** Shows an uploaded document: an image inline, or a link for PDFs. Fetched with the admin's token. */
export function DocPreview({ fileId, label }: { fileId: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [isImage, setIsImage] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    api
      .fileBlob(fileId)
      .then((b) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(b);
        setIsImage(b.type.startsWith("image/"));
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fileId]);

  if (failed) return <p className="text-xs text-red-600">Could not load {label}</p>;
  if (!url) return <p className="text-xs text-zinc-500">Loading {label}...</p>;
  if (!isImage) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-brand">
        Open {label} (PDF) ↗
      </a>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" title="Open full size">
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob URL */}
      <img src={url} alt={label} className="max-h-56 w-full rounded-xl border border-zinc-200 bg-zinc-100 object-contain" />
    </a>
  );
}
