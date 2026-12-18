import { describe, expect, it } from "vitest";
import { haversineKm } from "./geo";

const westlands = { lat: -1.2676, lng: 36.8108 };
const cbd = { lat: -1.2864, lng: 36.8172 };
const mombasa = { lat: -4.0435, lng: 39.6682 };
const nairobi = { lat: -1.2921, lng: 36.8219 };

describe("haversineKm", () => {
  it("is zero for the same point", () => {
    expect(haversineKm(cbd, cbd)).toBe(0);
  });

  it("is symmetric", () => {
    expect(haversineKm(westlands, cbd)).toBeCloseTo(haversineKm(cbd, westlands), 10);
  });

  it("Westlands to CBD is about 2.2 km", () => {
    expect(haversineKm(westlands, cbd)).toBeGreaterThan(2.0);
    expect(haversineKm(westlands, cbd)).toBeLessThan(2.4);
  });

  it("Nairobi to Mombasa is about 440 km", () => {
    const d = haversineKm(nairobi, mombasa);
    expect(d).toBeGreaterThan(430);
    expect(d).toBeLessThan(450);
  });

  it("one degree of latitude is about 111.2 km", () => {
    expect(haversineKm({ lat: 0, lng: 36 }, { lat: 1, lng: 36 })).toBeCloseTo(111.19, 1);
  });

  it("handles antipodal points without NaN", () => {
    const d = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
    expect(d).toBeCloseTo(20015.09, 0);
  });

  it("handles the date line", () => {
    expect(haversineKm({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 })).toBeCloseTo(111.19, 1);
  });
});
