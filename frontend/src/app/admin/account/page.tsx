"use client";

import { useState } from "react";
import { AccountPage } from "@/components/AppShell";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Alert, Button, Card } from "@/components/ui";

export default function Account() {
  const { demoMode } = useSession();
  const [step, setStep] = useState<"idle" | "confirm" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function reset() {
    setStep("busy");
    setError(null);
    try {
      await api.resetDemo();
      setStep("done");
    } catch (e) {
      setError((e as Error).message);
      setStep("confirm");
    }
  }

  return (
    <div className="space-y-6">
      <AccountPage />
      {demoMode && (
        <Card className="space-y-3 border-2 border-dashed border-amber-400 bg-amber-50">
          <h2 className="font-bold text-amber-900">Demo tools</h2>
          <p className="text-sm text-amber-900">Reset deletes <strong>all</strong> jobs, payments, uploads records and test accounts, and recreates the seeded demo accounts. Testers will have to sign up again.</p>
          {error && <Alert kind="error">{error}</Alert>}
          {step === "done" && <Alert kind="success">Demo data was reset.</Alert>}
          {step === "idle" || step === "done" ? (
            <Button variant="danger" full onClick={() => setStep("confirm")}>Reset demo data</Button>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setStep("idle")} disabled={step === "busy"}>Cancel</Button>
              <Button variant="danger" busy={step === "busy"} onClick={reset}>Yes, delete everything</Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}