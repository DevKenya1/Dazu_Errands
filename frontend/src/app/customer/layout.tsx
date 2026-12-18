import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";

const NAV = [
  { href: "/customer", label: "Home", icon: "🏠" },
  { href: "/customer/new", label: "New errand", icon: "➕" },
  { href: "/customer/jobs", label: "My errands", icon: "📦" },
  { href: "/customer/account", label: "Account", icon: "👤" },
];

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return <AppShell role="CUSTOMER" nav={NAV}>{children}</AppShell>;
}