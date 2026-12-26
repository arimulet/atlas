import type {
  CoreRole,
  CoreSkill,
  CoreSkillLevels,
  TrainingBlock
} from "./shared-training.types.js";

export const CORE_SKILLS: readonly CoreSkill[] = [
  "pace",
  "technique",
  "passing",
  "defender",
  "playmaker",
  "striker"
];

export const CORE_SKILL_THRESHOLDS: Readonly<Record<CoreRole, Readonly<CoreSkillLevels>>> = {
  defender: { pace: 17, defender: 17 },
  midfielder_central: { pace: 17, technique: 14, playmaker: 17, passing: 17 },
  midfielder_wing: { pace: 17, technique: 17, playmaker: 16, passing: 17 },
  forward: { pace: 17, technique: 17, striker: 17 }
};

/** Midfielders are compared in both roles. No slot is reserved for a wing. */
export const CORE_ROLES_BY_BLOCK: Readonly<Record<TrainingBlock, readonly CoreRole[]>> = {
  DEF: ["defender"],
  MID: ["midfielder_central", "midfielder_wing"],
  ATT: ["forward"]
};

/** Advanced training stops when the player turns this age. */
export const ADVANCED_TRAINING_CUTOFF_AGE = 25;

/** Shared blocks are planned until every project player finishes age 27. */
export const FORMATION_COMPLETION_AGE_LIMIT = 28;

export function countMissingCoreLevels(
  role: CoreRole,
  skills: Partial<Record<CoreSkill, number | null>>
): number {
  return CORE_SKILLS.reduce(
    (total, skill) =>
      total + Math.max(0, (CORE_SKILL_THRESHOLDS[role][skill] ?? 0) - (skills[skill] ?? 0)),
    0
  );
}
