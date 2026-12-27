import { MAX_TRAINING_EFFICIENCY } from "../training/constants.js";
import type { TalentEstimate } from "../training/types.js";
import { calculateProjectedWeeklyTrainingPoints } from "./residual-training.js";

/**
 * The history estimator measures talent with raw intensity: a full advanced session earns 100
 * points. Projections earn 35.2 neutral points for that same session. Both use the same base cost,
 * so a historical value is only comparable with Normal = 1 after converting the session unit.
 */
export const NEUTRAL_HISTORICAL_TALENT =
  MAX_TRAINING_EFFICIENCY /
  calculateProjectedWeeklyTrainingPoints({ talent: 1, intensity: 100, trainingKind: "advanced" });

export function toTalentCostFactor(historicalTalent: number): number {
  return historicalTalent / NEUTRAL_HISTORICAL_TALENT;
}

/**
 * Talent for a single-line projection, on the estimator scale. Without a reliable estimate it is
 * the neutral value, so a single short cycle does not decide the projection.
 */
export function resolveProjectionTalent(talent: TalentEstimate | null): TalentEstimate {
  if (talent?.value != null && (talent.confidence === "medium" || talent.confidence === "high")) {
    return talent;
  }
  return {
    value: NEUTRAL_HISTORICAL_TALENT,
    confidence: "low",
    evidenceCount: talent?.evidenceCount ?? 0,
    evidences: talent?.evidences ?? []
  };
}

const MIN_TALENT_POTENTIAL_FACTOR = 0.75;
const MAX_TALENT_POTENTIAL_FACTOR = 1.25;

/**
 * How much talent moves the development potential. Normal is 1; a lower historical talent trains
 * faster and raises it. Without a reliable estimate the player counts as Normal.
 */
export function calculateTalentPotentialFactor(talent: TalentEstimate | null | undefined): number {
  const { value } = resolveProjectionTalent(talent ?? null);
  if (value === null || !Number.isFinite(value) || value <= 0) return 1;
  return Math.min(
    Math.max(1 / toTalentCostFactor(value), MIN_TALENT_POTENTIAL_FACTOR),
    MAX_TALENT_POTENTIAL_FACTOR
  );
}
