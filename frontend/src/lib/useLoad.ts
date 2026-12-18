"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Phones with "Data Saver" on (or a 2G connection) poll half as often. */
function effectivePoll(ms: number | undefined): number | undefined {
  if (!ms || typeof navigator === "undefined") return ms;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return c?.saveData || c?.effectiveType === "2g" || c?.effectiveType === "slow-2g" ? ms * 2 : ms;
}

/**
 * Load data with a function and optionally re-load on a timer (low-data friendly: default no polling).
 * `reload()` forces a refresh. Errors are returned as text, never thrown into the page.
 */
export function useLoad<T>(fn: () => Promise<T>, pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  const alive = useRef(true);

  useEffect(() => {
    fnRef.current = fn;
  });

  const reload = useCallback(async () => {
    try {
      const d = await fnRef.current();
      if (!alive.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    const first = setTimeout(reload, 0);
    const every = effectivePoll(pollMs);
    const timer = every ? setInterval(reload, every) : undefined;
    return () => {
      alive.current = false;
      clearTimeout(first);
      if (timer) clearInterval(timer);
    };
  }, [reload, pollMs]);

  return { data, error, loading, reload };
}
