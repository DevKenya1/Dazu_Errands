"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Role, UserDto } from "@dazu/shared";
import { api } from "@/lib/api";

export const ROLE_HOME: Record<Role, string> = { CUSTOMER: "/customer", RUNNER: "/runner", ADMIN: "/admin" };
const TOKEN_KEY = "dazu_token";

interface SessionValue {
  user: UserDto | null;
  /** True until we know whether the saved token is still good. */
  loading: boolean;
  /** Server is in DEMO_MODE (codes on screen, demo tools). null while unknown. */
  demoMode: boolean | null;
  signIn: (token: string, user: UserDto) => void;
  signOut: () => void;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoMode, setDemoMode] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.health().then((h) => !cancelled && setDemoMode(h.demoMode)).catch(() => undefined);
    const token = window.localStorage.getItem(TOKEN_KEY);
    if (!token) {
      // Nothing saved: not signed in. (Deferred so the state update isn't synchronous in the effect.)
      Promise.resolve().then(() => !cancelled && setLoading(false));
    } else {
      api
        .me()
        .then((u) => !cancelled && setUser(u))
        .catch((e: { status?: number }) => {
          // Only forget the token if the server said it is bad; offline should keep you signed in.
          if (e.status === 401) window.localStorage.removeItem(TOKEN_KEY);
        })
        .finally(() => !cancelled && setLoading(false));
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback((token: string, u: UserDto) => {
    window.localStorage.setItem(TOKEN_KEY, token);
    setUser(u);
  }, []);

  const signOut = useCallback(() => {
    window.localStorage.removeItem(TOKEN_KEY);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, demoMode, signIn, signOut }), [user, loading, demoMode, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession must be used inside <SessionProvider>");
  return v;
}

/** Page guard: sends signed-out visitors to /login and people with the wrong role to their own home. */
export function useRequireRole(role: Role): { user: UserDto | null; ready: boolean } {
  const { user, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (user.role !== role) router.replace(ROLE_HOME[user.role]);
  }, [user, loading, role, router]);
  return { user: user?.role === role ? user : null, ready: !loading && user?.role === role };
}
