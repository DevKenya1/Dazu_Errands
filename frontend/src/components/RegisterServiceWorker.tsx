"use client";

import { useEffect } from "react";

/**
 * Registers /sw.js so the app is installable and shows an offline page.
 * Production builds only: in development a caching service worker just gets in the way.
 * To test: `npm run build` then `npm run start` (or `npm run start:web` from the repo root).
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((err) => {
      console.warn("Service worker registration failed", err);
    });
  }, []);
  return null;
}
