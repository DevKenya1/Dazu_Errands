"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import type { Role } from "@dazu/shared";
import { useRequireRole, useSession } from "@/lib/session";
import { Button, Card, PageTitle, Spinner } from "@/components/ui";
import { InstallButton } from "@/components/InstallButton";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** Also highlight for these path prefixes. */
  match?: string[];
}

/** Signed-in frame for one role: guards the route and draws the bottom navigation. */
export function AppShell({ role, nav, children }: { role: Role; nav: NavItem[]; children: ReactNode }) {
  const { ready } = useRequireRole(role);
  const pathname = usePathname();

  if (!ready) return <Spinner label="Opening your account..." />;

  return (
    <div className="mx-auto min-h-screen w-full max-w-md pb-24 md:max-w-3xl">
      <main className="p-4">{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-[1000] border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto flex max-w-md justify-around md:max-w-3xl">
          {nav.map((item) => {
            const active = pathname === item.href || (item.href !== `/${role.toLowerCase()}` && pathname.startsWith(item.href)) || item.match?.some((m) => pathname.startsWith(m));
            return (
              <li key={item.href} className="flex-1">
                <Link href={item.href} aria-current={active ? "page" : undefined} className={`flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${active ? "text-brand" : "text-zinc-500"}`}>
                  <span className="text-xl leading-none" aria-hidden>{item.icon}</span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

/** "Account" tab shared by all roles: who you are, install, sign out. */
export function AccountPage() {
  const { user, signOut } = useSession();
  const router = useRouter();
  return (
    <>
      <PageTitle title="Account" />
      <Card className="space-y-1">
        <p className="text-lg font-semibold">{user?.name}</p>
        <p className="text-sm text-zinc-500">{user?.phone}</p>
        <p className="text-xs uppercase tracking-wide text-zinc-400">{user?.role.toLowerCase()}</p>
      </Card>
      <div className="mt-4 space-y-3">
        <InstallButton className="w-full" />
        <Button
          variant="secondary"
          full
          onClick={() => {
            signOut();
            router.replace("/");
          }}
        >
          Sign out
        </Button>
      </div>
    </>
  );
}
