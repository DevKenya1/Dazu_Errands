import type { ReactNode } from "react";
import { AppShell, type NavItem } from "@/components/AppShell";

const NAV: NavItem[] = [
  { href: "/customer", labelKey: "home", icon: "🏠" },
  { href: "/customer/new", labelKey: "newErrand", icon: "➕" },
  { href: "/customer/jobs", labelKey: "myErrands", icon: "📦" },
  { href: "/customer/account", labelKey: "account", icon: "👤" },
];

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return <AppShell role="CUSTOMER" nav={NAV}>{children}</AppShell>;
}