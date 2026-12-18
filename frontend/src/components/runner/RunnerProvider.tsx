"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { RunnerProfileDto, VerificationDto } from "@dazu/shared";
import { api } from "@/lib/api";

interface RunnerState {
  profile: RunnerProfileDto | null;
  verifications: VerificationDto[];
  loaded: boolean;
  online: boolean;
  toggling: boolean;
  /** Problem with going online or sharing the location (shown on the dashboard). */
  trackingError: string | null;
  lastFixAt: Date | null;
  setOnline: (on: boolean) => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<RunnerState | null>(null);
const SEND_EVERY_MS = 20_000;

/**
 * Holds the runner's online state for the whole runner area. While online it watches the phone's GPS and
 * sends the position every 20 seconds, so the tracking keeps running as the runner moves between screens.
 * It only works while the app stays open: the browser pauses pages that are in the background or locked.
 */
export function RunnerProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<RunnerProfileDto | null>(null);
  const [verifications, setVerifications] = useState<VerificationDto[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [lastFixAt, setLastFixAt] = useState<Date | null>(null);
  const watchId = useRef<number | null>(null);
  const lastSent = useRef(0);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  const refresh = useCallback(async () => {
    try {
      const [p, v] = await Promise.all([api.runnerProfile(), api.myVerifications()]);
      setProfile(p);
      setVerifications(v.verifications);
    } catch {
      /* offline: keep what we have */
    } finally {
      setLoaded(true);
    }
  }, []);

  const stopTracking = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    wakeLock.current?.release().catch(() => undefined);
    wakeLock.current = null;
  }, []);

  const startTracking = useCallback(() => {
    if (watchId.current !== null || !("geolocation" in navigator)) return;
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        setTrackingError(null);
        setLastFixAt(new Date());
        const now = Date.now();
        if (now - lastSent.current < SEND_EVERY_MS) return;
        lastSent.current = now;
        api.setRunnerLocation(pos.coords.latitude, pos.coords.longitude).catch(() => undefined);
      },
      () => setTrackingError("We can't see your location. Turn on GPS and allow location for this site, or you won't be offered jobs."),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    // Ask the phone not to dim and lock the screen while online (supported on Chrome for Android).
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => (wakeLock.current = l)).catch(() => undefined);
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    return () => clearTimeout(first);
  }, [refresh]);

  // Resume tracking after a page reload if the server still has us online.
  useEffect(() => {
    if (profile?.isOnline) startTracking();
    return () => undefined;
  }, [profile?.isOnline, startTracking]);

  useEffect(() => stopTracking, [stopTracking]);

  // A brand new runner has nothing submitted yet: send them straight to the verification screen once.
  useEffect(() => {
    if (loaded && profile && profile.tier === 0 && verifications.length === 0 && pathname === "/runner") router.replace("/runner/verification");
  }, [loaded, profile, verifications.length, pathname, router]);

  const setOnline = useCallback(
    async (on: boolean) => {
      setToggling(true);
      setTrackingError(null);
      try {
        if (on) {
          // Need a position first: dispatch only offers jobs to runners with a fresh location.
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            if (!("geolocation" in navigator)) return reject(new Error("This phone cannot share its location."));
            navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error("Allow location access to go online. We need it to offer you nearby jobs.")), { enableHighAccuracy: true, timeout: 15_000 });
          });
          await api.setRunnerLocation(pos.coords.latitude, pos.coords.longitude);
          lastSent.current = Date.now();
          setLastFixAt(new Date());
          setProfile(await api.setRunnerOnline(true));
          startTracking();
        } else {
          stopTracking();
          setProfile(await api.setRunnerOnline(false));
        }
      } catch (e) {
        setTrackingError((e as Error).message);
      } finally {
        setToggling(false);
      }
    },
    [startTracking, stopTracking],
  );

  const value = useMemo<RunnerState>(
    () => ({ profile, verifications, loaded, online: !!profile?.isOnline, toggling, trackingError, lastFixAt, setOnline, refresh }),
    [profile, verifications, loaded, toggling, trackingError, lastFixAt, setOnline, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRunner(): RunnerState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useRunner must be used inside <RunnerProvider>");
  return v;
}
