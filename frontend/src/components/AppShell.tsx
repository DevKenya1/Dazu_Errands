"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import type { Role } from "@dazu/shared";
import { useRequireRole, useSession } from "@/lib/session";
import { Button, Card, PageTitle, Spinner } from "@/components/ui";
import { InstallButton } from "@/components/InstallButton";
import { useT, type TKey } from "@/lib/i18n";

export interface NavItem {
  href: string;
  labelKey: TKey;
  icon: string;
  /** Also highlight for these path prefixes. */
  match?: string[];
}

/** Signed-in frame for one role: guards the route and draws the bottom navigation. */
export function AppShell({ role, nav, children }: { role: Role; nav: NavItem[]; children: ReactNode }) {
  const { ready } = useRequireRole(role);
  const pathname = usePathname();
  const { t } = useT();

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
                  {t(item.labelKey)}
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
  const { t, lang, setLang } = useT();
  return (
    <>
      <PageTitle title={t("account")} />
      <Card className="space-y-1">
        <p className="text-lg font-semibold">{user?.name}</p>
        <p className="text-sm text-zinc-500">{user?.phone}</p>
        <p className="text-xs uppercase tracking-wide text-zinc-400">{user?.role.toLowerCase()}</p>
      </Card>
      <div className="mt-4 space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3">
          <span className="text-sm font-medium">{t("language")}</span>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 text-sm font-semibold" role="group" aria-label={t("language")}>
            {(["en", "sw"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={`min-h-10 rounded-md px-4 ${lang === l ? "bg-white shadow" : "text-zinc-500"}`}>
                {l === "en" ? "English" : "Kiswahili"}
              </button>
            ))}
          </div>
        </div>
        <InstallButton className="w-full" />
        <Button
          variant="secondary"
          full
          onClick={() => {
            signOut();
            router.replace("/");
          }}
        >
          {t("signOut")}
        </Button>
      </div>
    </>
  );
}
