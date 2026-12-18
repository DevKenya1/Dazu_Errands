import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { RunnerProvider } from "@/components/runner/RunnerProvider";

const NAV = [
  { href: "/runner", label: "Jobs", icon: "🛵" },
  { href: "/runner/earnings", label: "Earnings", icon: "💰" },
  { href: "/runner/verification", label: "Verification", icon: "🪪" },
  { href: "/runner/account", label: "Account", icon: "👤" },
];

export default function RunnerLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell role="RUNNER" nav={NAV}>
      <RunnerProvider>{children}</RunnerProvider>
    </AppShell>
  );
}
