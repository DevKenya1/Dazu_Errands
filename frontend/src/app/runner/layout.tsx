import type { ReactNode } from "react";
import { AppShell, type NavItem } from "@/components/AppShell";
import { RunnerProvider } from "@/components/runner/RunnerProvider";

const NAV: NavItem[] = [
  { href: "/runner", labelKey: "jobs", icon: "🛵" },
  { href: "/runner/earnings", labelKey: "earnings", icon: "💰" },
  { href: "/runner/verification", labelKey: "verification", icon: "🪪" },
  { href: "/runner/account", labelKey: "account", icon: "👤" },
];

export default function RunnerLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell role="RUNNER" nav={NAV}>
      <RunnerProvider>{children}</RunnerProvider>
    </AppShell>
  );
}
