"use client";

import { useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Red strip while the phone has no connection. Screens keep what they already loaded and refresh when it comes back. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="bg-red-600 px-3 py-1.5 text-center text-sm font-semibold text-white">
      No internet connection. Waiting to reconnect...
    </div>
  );
}