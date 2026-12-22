import type { ClubId } from "../types.js";
import type { TrainingPageData, WeeklyTrainingIntelligence } from "./types.js";

export const TRAINING_CACHE_TTL_MS = 60_000;

export const inFlightTrainingPageData = new Map<string, Promise<TrainingPageData>>();
export const trainingPageDataCache = new Map<string, { data: TrainingPageData; timestamp: number }>();
export const inFlightTrainingIntelligence = new Map<string, Promise<WeeklyTrainingIntelligence>>();
export const trainingIntelligenceCache = new Map<
  string,
  { data: WeeklyTrainingIntelligence; timestamp: number }
>();

export const squadPlayersCache = new Map<string, { data: unknown; timestamp: number }>();
export const inFlightSquadPlayers = new Map<string, Promise<unknown>>();
let squadPlayersGeneration = 0;

export function getSquadPlayersGeneration(): number {
  return squadPlayersGeneration;
}

export function invalidateTrainingCache(clubId?: ClubId): void {
  squadPlayersGeneration++;
  if (clubId !== undefined) {
    const key = String(clubId);
    squadPlayersCache.delete(key);
    inFlightSquadPlayers.delete(key);
    trainingPageDataCache.delete(key);
    trainingIntelligenceCache.delete(key);
  } else {
    squadPlayersCache.clear();
    inFlightSquadPlayers.clear();
    trainingPageDataCache.clear();
    trainingIntelligenceCache.clear();
  }
}
