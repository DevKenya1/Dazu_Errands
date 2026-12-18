"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ROLE_HOME, useSession } from "@/lib/session";
import { Alert, Button, Card, Field, Input } from "@/components/ui";

type Mode = "signin" | "signup";
type NewRole = "CUSTOMER" | "RUNNER";

export default function LoginPage() {
  const router = useRouter();
  const { signIn } = useSession();
  const { t } = useT();
  const [mode, setMode] = useState<Mode>("signin");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<NewRole>("CUSTOMER");
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    if (mode === "signup" && name.trim().length < 2) return setError("Please enter your name.");
    setBusy(true);
    try {
      const res = await api.requestOtp({ phone });
      setDemoCode(res.demoCode ?? null);
      setStep("code");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.verifyOtp({ phone, code, role, name: mode === "signup" || name ? name.trim() : undefined });
      signIn(res.token, res.user);
      router.replace(ROLE_HOME[res.user.role]); // customers, runners and admins each land in their own area
    } catch (err) {
      if (err instanceof ApiError && err.code === "NAME_REQUIRED") {
        setMode("signup"); // new number: ask for a name and role, and keep the code
        setError("This number is new. Tell us your name and who you are, then tap Continue.");
      } else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-md p-5">
      <h1 className="mb-1 mt-4 text-3xl font-bold">{mode === "signin" ? "Sign in" : "Create account"}</h1>
      <p className="mb-5 text-sm text-zinc-500">We will text you a 6-digit code. No password needed.</p>

      {step === "phone" && (
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-zinc-200 p-1 text-sm font-semibold">
          {(["signin", "signup"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`min-h-11 rounded-lg ${mode === m ? "bg-white shadow" : "text-zinc-600"}`}>
              {m === "signin" ? "I have an account" : "I'm new"}
            </button>
          ))}
        </div>
      )}

      <Card className="space-y-4">
        {error && <Alert kind="error">{error}</Alert>}

        {step === "phone" ? (
          <form onSubmit={sendCode} className="space-y-4">
            {mode === "signup" && (
              <>
                <Field label="Your name">
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Wanjiku Kamau" autoComplete="name" />
                </Field>
                <RolePicker role={role} onChange={setRole} />
              </>
            )}
            <Field label="Mobile number" hint="Safaricom, Airtel or Telkom">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712 345 678" inputMode="tel" autoComplete="tel" required />
            </Field>
            <Button type="submit" full busy={busy}>
              {t("sendCode")}
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-4">
            {demoCode && (
              <Alert kind="warn">
                <strong>Demo mode:</strong> your code is <span className="font-mono text-lg font-bold tracking-widest">{demoCode}</span>
                <button type="button" onClick={() => setCode(demoCode)} className="ml-3 rounded-lg bg-amber-200 px-3 py-1 font-semibold">
                  {t("fillItIn")}
                </button>
              </Alert>
            )}
            {!demoCode && <Alert>We sent a code to {phone}.</Alert>}
            {mode === "signup" && (
              <>
                <Field label="Your name">
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Wanjiku Kamau" autoComplete="name" />
                </Field>
                <RolePicker role={role} onChange={setRole} />
              </>
            )}
            <Field label="6-digit code">
              <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className="text-center text-2xl tracking-[0.4em]" required />
            </Field>
            <Button type="submit" full busy={busy} disabled={code.length !== 6}>
              {t("continue")}
            </Button>
            <Button type="button" variant="ghost" full onClick={() => { setStep("phone"); setCode(""); setError(null); }}>
              Use a different number
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}

function RolePicker({ role, onChange }: { role: NewRole; onChange: (r: NewRole) => void }) {
  const options: { value: NewRole; title: string; sub: string }[] = [
    { value: "CUSTOMER", title: "I need errands done", sub: "Customer" },
    { value: "RUNNER", title: "I want to earn as a runner", sub: "Runner (needs verification)" },
  ];
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">I am a...</legend>
      <div className="grid gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={role === o.value}
            className={`min-h-14 rounded-xl border-2 px-4 text-left ${role === o.value ? "border-brand bg-teal-50" : "border-zinc-200 bg-white"}`}
          >
            <span className="block font-semibold">{o.title}</span>
            <span className="block text-xs text-zinc-500">{o.sub}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
