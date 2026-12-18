"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ERRAND_TYPES, type ErrandType, type QuoteDto } from "@dazu/shared";
import { api } from "@/lib/api";
import { ERRAND_LABELS, formatKes } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { Alert, Button, Card, Field, Input, PageTitle, inputClass } from "@/components/ui";
import { PinPicker, type Point } from "@/components/PinPicker";

const TYPE_HINTS: Record<ErrandType, string> = {
  PARCEL: "Take something from A to B",
  BUY_AND_DELIVER: "Runner buys it and brings it",
  QUEUE_PAPERWORK: "Runner waits in line or handles paperwork",
  PICKUP_POINT: "Collect from or drop at a pickup point",
};

const HIGH_VALUE_MIN = 10_000;

export default function NewErrand() {
  const router = useRouter();
  const { t } = useT();
  const [errandType, setErrandType] = useState<ErrandType>("PARCEL");
  const [description, setDescription] = useState("");
  const [contents, setContents] = useState("");
  const [highValue, setHighValue] = useState(false);
  const [declaredValue, setDeclaredValue] = useState("10000");
  const [pickup, setPickup] = useState<Point | null>(null);
  const [pickupLandmark, setPickupLandmark] = useState("");
  const [dropoff, setDropoff] = useState<Point | null>(null);
  const [dropoffLandmark, setDropoffLandmark] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [quote, setQuote] = useState<QuoteDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Price updates as soon as both pins are placed (and again if the errand type changes).
  useEffect(() => {
    if (!pickup || !dropoff) return;
    let cancelled = false;
    api.quote({ errandType, pickup, dropoff }).then((q) => !cancelled && setQuote(q)).catch(() => !cancelled && setQuote(null));
    return () => {
      cancelled = true;
    };
  }, [errandType, pickup, dropoff]);

  const value = highValue ? Math.max(HIGH_VALUE_MIN, Number(declaredValue) || HIGH_VALUE_MIN) : 0;

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!pickup || !dropoff) return setError("Tap the map to set both the pickup and the drop-off.");
    if (pickupLandmark.trim().length < 3 || dropoffLandmark.trim().length < 3) return setError("Describe the pickup and drop-off with a landmark, e.g. \"Opposite Sarit Centre, green gate\".");
    if (!receiverPhone.trim()) return setError("Enter the receiver's phone number. They will give the runner the delivery PIN.");
    setBusy(true);
    try {
      const intent = await api.checkout({
        errandType,
        description,
        contents: contents || undefined,
        declaredValueKes: value,
        pickup: { ...pickup, landmark: pickupLandmark },
        dropoff: { ...dropoff, landmark: dropoffLandmark, receiverName: receiverName || undefined, receiverPhone },
      });
      router.push(`/customer/pay/${intent.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={pay} className="space-y-4 pb-4">
      <PageTitle title="New errand" sub="Tell us what you need and where" />
      {error && <Alert kind="error">{error}</Alert>}

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Type of errand</legend>
        <div className="grid grid-cols-2 gap-2">
          {ERRAND_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setErrandType(t)}
              aria-pressed={errandType === t}
              className={`min-h-20 rounded-xl border-2 p-3 text-left ${errandType === t ? "border-brand bg-teal-50" : "border-zinc-200 bg-white"}`}
            >
              <span className="block text-sm font-semibold">{ERRAND_LABELS[t]}</span>
              <span className="block text-xs text-zinc-500">{TYPE_HINTS[t]}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <Card className="space-y-3">
        <Field label="What should the runner do?">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Deliver my documents to the office" required minLength={3} />
        </Field>
        <Field label="Contents" hint="What is being carried or bought. Shown to the runner.">
          <Input value={contents} onChange={(e) => setContents(e.target.value)} placeholder="e.g. Laptop in a black bag" />
        </Field>
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" checked={highValue} onChange={(e) => setHighValue(e.target.checked)} className="h-6 w-6 accent-teal-700" />
          <span className="text-sm">
            <strong>High-value items</strong> (KES 10,000 or more)
            <span className="block text-xs text-zinc-500">Only our most verified runners (tier 3) will be offered the job.</span>
          </span>
        </label>
        {highValue && (
          <Field label="Value of the items (KES)">
            <Input value={declaredValue} onChange={(e) => setDeclaredValue(e.target.value.replace(/\D/g, ""))} inputMode="numeric" />
          </Field>
        )}
      </Card>

      <Card className="space-y-3">
        <h2 className="font-semibold">Pickup</h2>
        <PinPicker value={pickup} onChange={setPickup} kind="pickup" />
        <Field label="Landmark" hint="Help the runner find you: building, gate colour, nearby shop">
          <Input value={pickupLandmark} onChange={(e) => setPickupLandmark(e.target.value)} placeholder="e.g. Opposite Sarit Centre, green gate" required />
        </Field>
      </Card>

      <Card className="space-y-3">
        <h2 className="font-semibold">Drop-off</h2>
        <PinPicker value={dropoff} onChange={setDropoff} kind="dropoff" />
        <Field label="Landmark">
          <Input value={dropoffLandmark} onChange={(e) => setDropoffLandmark(e.target.value)} placeholder="e.g. Kencom House, 3rd floor reception" required />
        </Field>
        <Field label="Receiver's name (optional)">
          <Input value={receiverName} onChange={(e) => setReceiverName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Receiver's phone" hint="The runner may call them. They need the delivery PIN you will get after paying.">
          <input className={inputClass} value={receiverPhone} onChange={(e) => setReceiverPhone(e.target.value)} inputMode="tel" placeholder="0712 345 678" required />
        </Field>
      </Card>

      <Card className="flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-zinc-500">Price</p>
          <p className="text-2xl font-bold">{quote ? formatKes(quote.priceKes) : "--"}</p>
        </div>
        <p className="text-right text-xs text-zinc-500">
          {quote ? `About ${quote.distanceKm} km` : "Set both pins to see the price"}
          <br />Held safely until you confirm delivery
        </p>
      </Card>

      <Button type="submit" full busy={busy} className="min-h-14 text-lg">
        {t("payMpesa")}
      </Button>
    </form>
  );
}
