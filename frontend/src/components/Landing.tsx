"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { InstallButton } from "@/components/InstallButton";
import { HealthStatus } from "@/components/HealthStatus";
import { useT } from "@/lib/i18n";
import { ROLE_HOME, useSession } from "@/lib/session";

export function Landing() {
  const { user, loading } = useSession();
  const router = useRouter();
  const { t } = useT();

  useEffect(() => {
    if (!loading && user) router.replace(ROLE_HOME[user.role]);
  }, [loading, user, router]);

  return (
    <main className="mx-auto flex min-h-[85vh] w-full max-w-md flex-col items-center justify-center gap-5 p-6 text-center">
      <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-brand text-4xl font-black text-white">D</div>
      <h1 className="text-4xl font-bold tracking-tight">Dazu Errands</h1>
      <p className="text-lg text-zinc-600">Trusted errands and deliveries in Nairobi. Verified runners, a PIN on every delivery, and a panic button.</p>

      <div className="flex w-full flex-col gap-3">
        <Link href="/login" className="flex min-h-14 items-center justify-center rounded-xl bg-brand text-lg font-semibold text-white active:bg-teal-900">
          {t("signInOrCreate")}
        </Link>
        <InstallButton className="w-full" />
      </div>

      <ul className="w-full space-y-1 text-left text-sm text-zinc-600">
        <li>✓ Runners are ID-checked and rated</li>
        <li>✓ Your money is held until you confirm delivery</li>
        <li>✓ Share live tracking with someone you trust</li>
      </ul>
      <HealthStatus />
    </main>
  );
}
