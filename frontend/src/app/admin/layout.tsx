import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";

const NAV = [
  { href: "/admin", label: "Verify", icon: "✅" },
  { href: "/admin/jobs", label: "Live jobs", icon: "🗺️" },
  { href: "/admin/safety", label: "Safety", icon: "🚨" },
  { href: "/admin/runners", label: "Runners", icon: "🛵" },
  { href: "/admin/account", label: "More", icon: "⚙️" },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AppShell role="ADMIN" nav={NAV}>{children}</AppShell>;
}