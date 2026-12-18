import { HIGH_VALUE_THRESHOLD_KES, type VerificationType } from "./constants";

export type Tier = 0 | 1 | 2 | 3;

/**
 * Runner verification tiers, from the set of APPROVED verification types:
 *   0  nothing approved yet. Cannot take jobs.
 *   1  ID check + selfie. Normal jobs.
 *   2  tier 1 + guarantor. Normal jobs.
 *   3  tier 2 + police clearance. Also high-value jobs.
 */
export function computeTier(approved: Iterable<VerificationType>): Tier {
  const has = new Set(approved);
  if (!has.has("ID_CHECK") || !has.has("SELFIE")) return 0;
  if (!has.has("GUARANTOR")) return 1;
  if (!has.has("POLICE_CLEARANCE")) return 2;
  return 3;
}

export function isHighValue(declaredValueKes: number): boolean {
  return declaredValueKes >= HIGH_VALUE_THRESHOLD_KES;
}

export function canRunnerTakeJob(tier: number, declaredValueKes: number): boolean {
  if (tier < 1) return false;
  return isHighValue(declaredValueKes) ? tier >= 3 : true;
}

/** A runner can submit a document again after a rejection, so only the newest record per type counts. */
export function latestPerType<T extends { type: VerificationType; createdAt: Date }>(records: T[]): T[] {
  const latest = new Map<VerificationType, T>();
  for (const r of records) {
    const cur = latest.get(r.type);
    if (!cur || r.createdAt.getTime() >= cur.createdAt.getTime()) latest.set(r.type, r);
  }
  return [...latest.values()];
}