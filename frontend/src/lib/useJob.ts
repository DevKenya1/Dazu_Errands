"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JobDto, JobEventDto } from "@dazu/shared";
import { api } from "@/lib/api";

/**
 * Loads a job and its audit log and keeps them fresh: pushed over Server-Sent Events when possible,
 * with a slow poll as a safety net (SSE can be cut by phone networks and proxies).
 */
export function useJob(id: string, pollMs = 15_000) {
  const [job, setJob] = useState<JobDto | null>(null);
  const [events, setEvents] = useState<JobEventDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [runnerPos, setRunnerPos] = useState<{ lat: number; lng: number } | null>(null);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const [j, e] = await Promise.all([api.getJob(id), api.jobEvents(id)]);
      if (!alive.current) return;
      setJob(j);
      setEvents(e.events);
      setError(null);
    } catch (err) {
      if (alive.current) setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => {
    alive.current = true;
    // Deferred so no state is set synchronously inside the effect body.
    const first = setTimeout(reload, 0);
    const timer = setInterval(reload, pollMs);
    let close: (() => void) | undefined;
    try {
      close = api.streamJob(
        id,
        (e) => {
          setLive(true);
          if (e.type === "runner.location") setRunnerPos({ lat: e.lat, lng: e.lng });
          else void reload();
        },
        () => setLive(false),
      );
    } catch {
      /* EventSource unavailable: polling still works */
    }
    return () => {
      alive.current = false;
      clearTimeout(first);
      clearInterval(timer);
      close?.();
    };
  }, [id, pollMs, reload]);

  return { job, events, error, live, runnerPos, reload };
}
