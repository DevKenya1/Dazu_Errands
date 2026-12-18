"use client";

import { AccountPage } from "@/components/AppShell";
import { CirclesCard, FavouritesCard } from "@/components/customer/Extras";
import { useSession } from "@/lib/session";

export default function Account() {
  const { user } = useSession();
  return (
    <div className="space-y-4">
      <AccountPage />
      <FavouritesCard />
      {user && <CirclesCard myId={user.id} />}
    </div>
  );
}