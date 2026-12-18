"use client";

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { STATUS_LABELS } from "@/lib/format";

// Small UI kit. One colour scheme: teal (brand) for actions, amber for caution, red for danger.
// Every tap target is at least 48px tall (min-h-12) so it works with thumbs on a moving phone.

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "danger" | "ghost";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand text-white active:bg-teal-900 disabled:bg-zinc-300 disabled:text-zinc-500",
  secondary: "border border-zinc-300 bg-white text-zinc-900 active:bg-zinc-100 disabled:text-zinc-400",
  danger: "bg-red-600 text-white active:bg-red-800 disabled:bg-zinc-300",
  ghost: "text-brand active:bg-teal-50 disabled:text-zinc-400",
};

export function Button({
  variant = "primary",
  full,
  busy,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; full?: boolean; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={cx(
        "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold transition-colors",
        VARIANTS[variant],
        full && "w-full",
        className,
      )}
    >
      {busy ? "Please wait..." : children}
    </button>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm", className)}>{children}</div>;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-zinc-800">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "block min-h-12 w-full rounded-xl border border-zinc-300 bg-white px-4 text-base text-zinc-900 placeholder:text-zinc-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-teal-200";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputClass, props.className)} />;
}

export function Alert({ kind = "info", children }: { kind?: "info" | "error" | "warn" | "success"; children: ReactNode }) {
  const styles = {
    info: "border-sky-200 bg-sky-50 text-sky-900",
    error: "border-red-200 bg-red-50 text-red-900",
    warn: "border-amber-300 bg-amber-50 text-amber-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  }[kind];
  return (
    <div role={kind === "error" ? "alert" : "status"} className={cx("rounded-xl border px-4 py-3 text-sm", styles)}>
      {children}
    </div>
  );
}

export function Spinner({ label = "Loading..." }: { label?: string }) {
  return <p className="p-6 text-center text-sm text-zinc-500">{label}</p>;
}

/** Runner verification tier: 0 unverified .. 3 fully verified. */
export function TierBadge({ tier }: { tier: number }) {
  const names = ["Unverified", "Tier 1 · ID checked", "Tier 2 · Guarantor", "Tier 3 · Fully verified"];
  const colour = ["bg-zinc-200 text-zinc-700", "bg-sky-100 text-sky-800", "bg-teal-100 text-teal-800", "bg-emerald-600 text-white"][tier] ?? "";
  return <span className={cx("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", colour)}>{names[tier] ?? `Tier ${tier}`}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  const done = status === "COMPLETED";
  const bad = ["CANCELLED", "FAILED_REASSIGN"].includes(status);
  const warn = status === "DISPUTED";
  return (
    <span
      className={cx(
        "inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold",
        done && "bg-emerald-100 text-emerald-800",
        bad && "bg-zinc-200 text-zinc-700",
        warn && "bg-amber-100 text-amber-900",
        !done && !bad && !warn && "bg-teal-100 text-teal-800",
      )}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function PageTitle({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {sub && <p className="text-sm text-zinc-500">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
