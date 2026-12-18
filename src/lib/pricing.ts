import { haversineKm } from "./geo";
import type { ErrandType, LatLng } from "./domain/types";

/** Rates in KES. Tune freely: these are prototype numbers. */
export const RATES: Record<ErrandType, { base: number; perKm: number }> = {
  PARCEL: { base: 150, perKm: 30 },
  BUY_AND_DELIVER: { base: 250, perKm: 35 }, // runner shops for you
  QUEUE_PAPERWORK: { base: 400, perKm: 30 }, // runner waits in a queue
  PICKUP_POINT: { base: 200, perKm: 30 }, // collect from / drop at a pickup point
};

/** Straight-line distance underestimates Nairobi road distance; scale it up. */
export const ROAD_FACTOR = 1.3;
export const PLATFORM_FEE_RATE = 0.15;
const ROUND_TO_KES = 10;

export interface PriceQuote {
  errandType: ErrandType;
  distanceKm: number; // estimated road km, 2 decimals
  priceKes: number; // what the customer pays
  platformFeeKes: number; // our share
  runnerEarningsKes: number; // runner's share
}

export function calculatePrice(distanceKm: number, errandType: ErrandType): { priceKes: number } {
  const { base, perKm } = RATES[errandType];
  const raw = base + perKm * distanceKm;
  return { priceKes: Math.ceil(raw / ROUND_TO_KES) * ROUND_TO_KES };
}

export function quoteErrand(errandType: ErrandType, pickup: LatLng, dropoff: LatLng): PriceQuote {
  const distanceKm = Math.round(haversineKm(pickup, dropoff) * ROAD_FACTOR * 100) / 100;
  const { priceKes } = calculatePrice(distanceKm, errandType);
  const platformFeeKes = Math.round(priceKes * PLATFORM_FEE_RATE);
  return {
    errandType,
    distanceKm,
    priceKes,
    platformFeeKes,
    runnerEarningsKes: priceKes - platformFeeKes,
  };
}
