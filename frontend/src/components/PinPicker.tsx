"use client";

import { useMemo, useState } from "react";
import { MapView } from "@/components/MapView";
import { Button } from "@/components/ui";

export interface Point {
  lat: number;
  lng: number;
}

/** Tap the map to drop a pin, or use the phone's GPS. */
export function PinPicker({ value, onChange, kind }: { value: Point | null; onChange: (p: Point) => void; kind: "pickup" | "dropoff" }) {
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const markers = useMemo(() => (value ? [{ id: "pin", ...value, kind }] : []), [value, kind]);

  function useMyLocation() {
    setGpsError(null);
    if (!("geolocation" in navigator)) return setGpsError("This phone cannot share its location.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChange({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setGpsError("Could not get your location. Allow location access, or tap the map instead.");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <div className="space-y-2">
      <MapView markers={markers} height={220} onPick={onChange} fit={false} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-zinc-500">{value ? `Pin set (${value.lat.toFixed(4)}, ${value.lng.toFixed(4)})` : "Tap the map to place a pin"}</p>
        <Button type="button" variant="secondary" className="min-h-11 px-3 text-sm" onClick={useMyLocation} busy={locating}>
          Use my location
        </Button>
      </div>
      {gpsError && <p className="text-xs text-red-600">{gpsError}</p>}
    </div>
  );
}
