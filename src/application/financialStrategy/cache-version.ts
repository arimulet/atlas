import type { ClubId } from "../types.js";

let globalVersion = 0;
const clubVersions = new Map<string, number>();

export function financialCacheVersion(clubId: ClubId): string {
  return `${globalVersion}:${clubVersions.get(String(clubId)) ?? 0}`;
}

export function invalidateFinancialAssessmentCache(clubId?: ClubId): void {
  if (clubId === undefined) {
    globalVersion += 1;
    clubVersions.clear();
  } else {
    const key = String(clubId);
    clubVersions.set(key, (clubVersions.get(key) ?? 0) + 1);
  }
}
