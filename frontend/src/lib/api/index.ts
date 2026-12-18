import { createApiClient } from "./client";

export * from "./client";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/** App-wide client. The token lives in localStorage once sign-in screens exist (Stage 2). */
export const api = createApiClient({
  baseUrl: API_URL,
  getToken: () => (typeof window === "undefined" ? null : window.localStorage.getItem("dazu_token")),
});
