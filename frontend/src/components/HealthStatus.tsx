"use client";

import { useEffect, useState } from "react";
import type { HealthResponse } from "@dazu/shared";
import { API_URL, api } from "@/lib/api";
import { formatTime } from "@/lib/format";

type State = { kind: "loading" } | { kind: "ok"; health: HealthResponse } | { kind: "error"; message: string };

/** Calls GET /api/v1/health on the backend and shows the answer. */
export function HealthStatus() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    api
      .health()
      .then((health) => !cancelled && setState({ kind: "ok", health }))
      .catch((e: Error) => !cancelled && setState({ kind: "error", message: e.message }));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section aria-live="polite" className="w-full max-w-sm rounded-xl border border-zinc-200 p-4 text-left text-sm dark:border-zinc-800">
      <h2 className="mb-2 font-semibold">Backend status</h2>
      {state.kind === "loading" && <p className="text-zinc-500">Checking {API_URL} ...</p>}
      {state.kind === "error" && (
        <p className="text-red-600" role="alert">
          Not connected: {state.message}
          <span className="mt-1 block text-zinc-500">Start the API with npm run dev from the repo root.</span>
        </p>
      )}
      {state.kind === "ok" && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-zinc-500">API</dt>
          <dd className="font-medium text-brand">{state.health.status}</dd>
          <dt className="text-zinc-500">Service</dt>
          <dd>
            {state.health.service} v{state.health.version}
          </dd>
          <dt className="text-zinc-500">Database</dt>
          <dd>{state.health.database}</dd>
          <dt className="text-zinc-500">Server time</dt>
          <dd>{formatTime(state.health.time)}</dd>
        </dl>
      )}
    </section>
  );
}
