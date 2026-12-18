"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Alert, Button } from "@/components/ui";

/** Two-tap emergency button: tap, then confirm. Sends the phone's location if it can get it quickly. */
export function PanicButton({ jobId }: { jobId?: string }) {
  const [step, setStep] = useState<"idle" | "confirm" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const { t } = useT();

  async function send() {
    setStep("sending");
    setError(null);
    const location = await new Promise<{ lat: number; lng: number } | undefined>((resolve) => {
      if (!("geolocation" in navigator)) return resolve(undefined);
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => resolve(undefined),
        { timeout: 4000, maximumAge: 60_000 },
      );
    });
    try {
      await api.panic({ jobId, location });
      setStep("sent");
    } catch (e) {
      setError((e as Error).message);
      setStep("confirm");
    }
  }

  if (step === "sent") {
    return <Alert kind="success"><strong>Alert sent.</strong> Our team has been told and will contact you. If you are in danger call 999 or 112 now.</Alert>;
  }
  if (step === "idle") {
    return (
      <Button variant="danger" full onClick={() => setStep("confirm")}>
        🚨 {t("panic")}
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-2xl border-2 border-red-500 bg-red-50 p-3">
      <p className="text-sm font-semibold text-red-900">Send an emergency alert to the Dazu team with your location?</p>
      {error && <Alert kind="error">{error}</Alert>}
      <Button variant="danger" full busy={step === "sending"} onClick={send}>
        Yes, send alert now
      </Button>
      <Button variant="secondary" full onClick={() => setStep("idle")} disabled={step === "sending"}>
        Cancel
      </Button>
    </div>
  );
}
