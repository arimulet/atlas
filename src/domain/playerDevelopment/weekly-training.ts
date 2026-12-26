import { MAX_SKILL_LEVEL, MAX_STAMINA_LEVEL } from "../training/constants.js";
import { calculateRequiredTrainingPoints } from "../training/index.js";
import type { SkillTrainingCostSkill } from "../training/types.js";
import {
  RESIDUAL_STAMINA_FACTOR,
  RESIDUAL_TRAINING_FACTOR,
  RESIDUAL_TRAINING_SKILLS
} from "./residual-training.js";
import type { DevelopmentSkill } from "./types.js";

const DEVELOPMENT_TO_TRAINING_SKILL: Readonly<Record<DevelopmentSkill, SkillTrainingCostSkill>> = {
  stamina: "stamina",
  pace: "pace",
  technique: "technique",
  passing: "passing",
  keeper: "keeper",
  defender: "defending",
  playmaker: "playmaking",
  striker: "scoring"
};

export interface TrainingSessionInput {
  /** Updated in place. Skills without a known level are ignored. */
  skills: Partial<Record<DevelopmentSkill, number>>;
  /** Points accumulated towards the next level. Updated in place. */
  progress: Partial<Record<DevelopmentSkill, number>>;
  directSkill: DevelopmentSkill;
  directPoints: number;
  residualReferencePoints: number;
  talent: number;
  age: number;
  allowKeeperResidual: boolean;
}

export interface TrainingSessionLevelChange {
  skill: DevelopmentSkill;
  fromLevel: number;
  toLevel: number;
}

export function toTrainingDomainSkill(skill: DevelopmentSkill): SkillTrainingCostSkill {
  return DEVELOPMENT_TO_TRAINING_SKILL[skill];
}

export function maximumTrainableLevel(skill: DevelopmentSkill): number {
  return skill === "stamina" ? MAX_STAMINA_LEVEL : MAX_SKILL_LEVEL;
}

/**
 * Applies one weekly session: direct points to the trained skill and residual points to the rest.
 * Talent only changes the points each level requires, never the points earned.
 */
export function applyTrainingSession(input: TrainingSessionInput): TrainingSessionLevelChange[] {
  const changes: TrainingSessionLevelChange[] = [];

  for (const skill of RESIDUAL_TRAINING_SKILLS) {
    if (skill === "keeper" && !input.allowKeeperResidual) continue;
    const level = input.skills[skill];
    const maximumLevel = maximumTrainableLevel(skill);
    if (level === undefined || level >= maximumLevel) continue;

    const isDirect = skill === input.directSkill;
    const points = isDirect
      ? input.directPoints
      : input.residualReferencePoints *
        (skill === "stamina" ? RESIDUAL_STAMINA_FACTOR : RESIDUAL_TRAINING_FACTOR);
    let accumulated = (input.progress[skill] ?? 0) + points;
    let currentLevel = level;

    while (currentLevel < maximumLevel) {
      const required = calculateRequiredTrainingPoints({
        talent: input.talent,
        age: input.age,
        skill: toTrainingDomainSkill(skill),
        targetSkillLevel: currentLevel + 1
      }).requiredTrainingPoints;
      if (accumulated < required) break;
      accumulated = Math.max(0, accumulated - required);
      currentLevel += 1;
      changes.push({ skill, fromLevel: currentLevel - 1, toLevel: currentLevel });
      if (isDirect) break;
    }

    input.skills[skill] = currentLevel;
    input.progress[skill] = accumulated;
  }

  return changes;
}
