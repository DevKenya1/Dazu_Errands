"use client";

import { useEffect, useRef } from "react";
import type { Map as LeafletMap, Marker, LayerGroup } from "leaflet";

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label?: string;
  kind: "pickup" | "dropoff" | "runner" | "pin" | "job" | "alert";
}

const NAIROBI = { lat: -1.2864, lng: 36.8172 };
const STYLE: Record<MapMarker["kind"], { bg: string; text: string }> = {
  pickup: { bg: "#0f766e", text: "A" },
  dropoff: { bg: "#b45309", text: "B" },
  runner: { bg: "#2563eb", text: "🛵" },
  pin: { bg: "#0f766e", text: "●" },
  job: { bg: "#0f766e", text: "📦" },
  alert: { bg: "#dc2626", text: "!" },
};

/**
 * OpenStreetMap map (Leaflet). Shows markers, optionally lets the user tap to drop a pin.
 * Leaflet touches `window`, so it is loaded inside an effect (never during server rendering).
 */
export function MapView({
  markers,
  height = 240,
  onPick,
  fit = true,
  className,
}: {
  markers: MapMarker[];
  height?: number;
  onPick?: (p: { lat: number; lng: number }) => void;
  fit?: boolean;
  className?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const runnerMarker = useRef<Marker | null>(null);
  const lib = useRef<typeof import("leaflet") | null>(null);
  const pickRef = useRef(onPick);
  const latest = useRef({ markers, fit });

  useEffect(() => {
    pickRef.current = onPick;
    latest.current = { markers, fit };
  });

  /** Redraw markers. Called after the map exists and whenever `markers` changes. */
  const draw = useRef(() => {
    const L = lib.current;
    const m = map.current;
    const group = layer.current;
    if (!L || !m || !group) return;
    const { markers: items, fit: shouldFit } = latest.current;
    group.clearLayers();
    runnerMarker.current = null;
    for (const item of items) {
      const s = STYLE[item.kind];
      const icon = L.divIcon({
        className: "",
        html: `<div style="background:${s.bg};color:#fff;width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)"><span style="transform:rotate(45deg);font-weight:700;font-size:14px">${s.text}</span></div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 34],
      });
      const marker = L.marker([item.lat, item.lng], { icon, title: item.label }).addTo(group);
      if (item.label) marker.bindTooltip(item.label);
      if (item.kind === "runner") runnerMarker.current = marker;
    }
    if (shouldFit && items.length > 0) {
      const bounds = L.latLngBounds(items.map((i) => [i.lat, i.lng] as [number, number]));
      if (items.length === 1) m.setView(bounds.getCenter(), Math.max(m.getZoom(), 15));
      else m.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
    }
  });

  useEffect(() => {
    let disposed = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (disposed || !el.current || map.current) return;
      lib.current = L;
      const first = latest.current.markers[0] ?? NAIROBI;
      const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([first.lat, first.lng], 14);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m);
      layer.current = L.layerGroup().addTo(m);
      m.on("click", (e) => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
      map.current = m;
      draw.current();
      // the container may have been hidden/resized while Leaflet loaded
      setTimeout(() => m.invalidateSize(), 200);
    })();
    return () => {
      disposed = true;
      map.current?.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  useEffect(() => {
    draw.current();
  }, [markers, fit]);

  return <div ref={el} style={{ height }} className={`w-full overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-100 ${className ?? ""}`} role="application" aria-label="Map" />;
}
