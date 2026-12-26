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
  defender: { pace: 17, defender: 17, technique: 11, passing: 11 },
  midfielder_central: { pace: 17, technique: 14, playmaker: 17, passing: 17 },
  midfielder_wing: { pace: 17, technique: 17, playmaker: 16, passing: 17 },
  forward: { pace: 17, technique: 17, striker: 17 }
};

/** Core needs these levels too, but they never replace or delay a primary skill. */
export const CORE_SECONDARY_SKILLS: Readonly<Record<CoreRole, readonly CoreSkill[]>> = {
  defender: ["technique", "passing"],
  midfielder_central: [],
  midfielder_wing: [],
  forward: []
};

/** Extra levels to look for after Core. They never block the classification. */
export const PREFERRED_SKILL_LEVELS: Readonly<Record<CoreRole, Readonly<CoreSkillLevels>>> = {
  defender: { pace: 17, defender: 17, technique: 12, passing: 12 },
  midfielder_central: {},
  midfielder_wing: {},
  forward: {}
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
  skills: Partial<Record<CoreSkill, number | null>>,
  scope: "all" | "primary" = "all"
): number {
  return CORE_SKILLS.filter(
    (skill) => scope === "all" || !CORE_SECONDARY_SKILLS[role].includes(skill)
  ).reduce(
    (total, skill) =>
      total + Math.max(0, (CORE_SKILL_THRESHOLDS[role][skill] ?? 0) - (skills[skill] ?? 0)),
    0
  );
}
