import { formatTime } from "@/lib/format";

export interface TimelineEntry {
  status: string;
  at: string;
}

const STEPS: { status: string; label: string }[] = [
  { status: "REQUESTED", label: "Request placed" },
  { status: "ACCEPTED", label: "Runner accepted" },
  { status: "AT_PICKUP", label: "Runner at pickup" },
  { status: "PICKED_UP", label: "Item picked up" },
  { status: "IN_TRANSIT", label: "On the way" },
  { status: "AT_DROPOFF", label: "Runner arrived" },
  { status: "DELIVERED", label: "Delivered (PIN confirmed)" },
  { status: "COMPLETED", label: "Completed, runner paid" },
];

const TERMINAL: Record<string, string> = {
  CANCELLED: "Cancelled",
  DISPUTED: "Under review by our team",
  FAILED_REASSIGN: "No runner found",
};

/** Vertical progress list: done steps show their time, the next step is highlighted. */
export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  const reached = new Map<string, string>();
  for (const e of entries) if (!reached.has(e.status)) reached.set(e.status, e.at);
  const lastReached = STEPS.reduce((acc, s, i) => (reached.has(s.status) ? i : acc), -1);
  const specials = entries.filter((e) => TERMINAL[e.status]).map((e) => ({ ...e, label: TERMINAL[e.status] }));
  const lastSpecial = specials.at(-1);
  const closed = lastSpecial && ["CANCELLED", "COMPLETED"].includes(lastSpecial.status);

  return (
    <ol className="space-y-0">
      {STEPS.map((s, i) => {
        const at = reached.get(s.status);
        const done = i <= lastReached;
        const current = i === lastReached + 1 && !closed && !lastSpecial;
        return (
          <li key={s.status} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span className={`mt-1 h-3.5 w-3.5 rounded-full border-2 ${done ? "border-brand bg-brand" : current ? "border-brand bg-white" : "border-zinc-300 bg-white"}`} />
              {i < STEPS.length - 1 && <span className={`w-0.5 flex-1 ${done && i < lastReached ? "bg-brand" : "bg-zinc-200"}`} />}
            </div>
            <div className="pb-4">
              <p className={`text-sm ${done ? "font-semibold text-zinc-900" : current ? "font-semibold text-brand" : "text-zinc-400"}`}>{s.label}</p>
              {at && <p className="text-xs text-zinc-500">{formatTime(at)}</p>}
            </div>
          </li>
        );
      })}
      {lastSpecial && (
        <li className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
          {lastSpecial.label} <span className="font-normal text-amber-700">at {formatTime(lastSpecial.at)}</span>
        </li>
      )}
    </ol>
  );
}
