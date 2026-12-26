import {
  calculateProjectedWeeklyTrainingPoints,
  estimateHistoricalSkillProgress
} from "../playerDevelopment/residual-training.js";
import { toTrainingDomainSkill } from "../playerDevelopment/weekly-training.js";
import type { DevelopmentSkill } from "../playerDevelopment/types.js";
import {
  calculateAgeTrainingCostFactor,
  calculateRequiredTrainingPoints
} from "../training/index.js";
import { BASE_TRAINING_AGE } from "../training/constants.js";
import type { TrainingWeek } from "../training/types.js";
import { CORE_SKILL_THRESHOLDS, CORE_SKILLS } from "./core-standards.js";
import type {
  CoreRole,
  CoreSkillLevels,
  SharedTrainingPlayerInput
} from "./shared-training.types.js";

/** Points of one session before talent, which only changes the cost of each level. */
export function neutralSessionPoints(
  intensity: number,
  trainingKind: "advanced" | "formation"
): number {
  return calculateProjectedWeeklyTrainingPoints({ talent: 1, intensity, trainingKind });
}

export function readStartingProgress(
  player: SharedTrainingPlayerInput,
  lastTrainedGameWeek: number
): Partial<Record<DevelopmentSkill, number>> {
  const progress = estimateHistoricalSkillProgress({
    history: player.history,
    currentGameWeek: lastTrainedGameWeek,
    allowKeeperResidual: false,
    weeklyDirectPoints: (week) =>
      neutralSessionPoints(week.intensity, week.kind === "advanced" ? "advanced" : "formation"),
    weeklyReferencePoints: (week) => neutralSessionPoints(week.intensity, "advanced")
  });
  return Object.fromEntries(
    Object.entries(progress).map(([skill, value]) => [skill, value.accumulatedPoints])
  );
}

/** Intensity of the last session with training, the same one the development plan assumes. */
export function readTrainingIntensity(
  player: SharedTrainingPlayerInput,
  lastTrainedGameWeek: number
): number {
  const lastSession = (player.history?.weeks ?? []).reduce<TrainingWeek | null>(
    (latest, week) =>
      week.week <= lastTrainedGameWeek &&
      week.kind !== "missing" &&
      week.intensity > 0 &&
      (latest === null || week.week > latest.week)
        ? week
        : latest,
    null
  );
  return lastSession?.intensity ?? 100;
}

/** Points still needed for each Core skill, expressed at the base training age. */
export function calculateCoreNeeds(
  input: {
    role: CoreRole;
    age: number;
    talentFactor: number;
    skills: Partial<Record<DevelopmentSkill, number | null>>;
    progress: Partial<Record<DevelopmentSkill, number>>;
  },
  levels: Readonly<CoreSkillLevels> = CORE_SKILL_THRESHOLDS[input.role]
): CoreSkillLevels {
  const needs: CoreSkillLevels = {};
  for (const skill of CORE_SKILLS) {
    const target = levels[skill] ?? 0;
    const current = input.skills[skill] ?? 0;
    if (current >= target) continue;

    let points = 0;
    for (let level = current + 1; level <= target; level += 1) {
      points += calculateRequiredTrainingPoints({
        talent: input.talentFactor,
        age: BASE_TRAINING_AGE,
        skill: toTrainingDomainSkill(skill),
        targetSkillLevel: level
      }).requiredTrainingPoints;
    }
    const progress = input.progress[skill] ?? 0;
    // A level that has not arrived yet always needs one more session.
    needs[skill] = Math.max(1, points - progress / calculateAgeTrainingCostFactor(input.age));
  }
  return needs;
}
