import type { ReactNode } from "react";
import { AppShell, type NavItem } from "@/components/AppShell";

const NAV: NavItem[] = [
  { href: "/admin", labelKey: "verify", icon: "✅" },
  { href: "/admin/jobs", labelKey: "liveJobs", icon: "🗺️" },
  { href: "/admin/safety", labelKey: "safety", icon: "🚨" },
  { href: "/admin/runners", labelKey: "runners", icon: "🛵" },
  { href: "/admin/account", labelKey: "more", icon: "⚙️" },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AppShell role="ADMIN" nav={NAV}>{children}</AppShell>;
}