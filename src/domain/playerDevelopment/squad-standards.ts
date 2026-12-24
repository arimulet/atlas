import { DEVELOPMENT_PROFILES } from "./profiles.js";
import type { DevelopmentProfile, DevelopmentSkill } from "./types.js";

export type SkillMinimums = Partial<Record<DevelopmentSkill, number>>;

/** Lowest level per profile at which a player can hold a competitive Core place. */
export const CORE_SKILL_MINIMUMS: Readonly<Record<DevelopmentProfile, SkillMinimums>> = {
  goalkeeper: { keeper: 17, pace: 13 },
  defender: { pace: 17, defender: 17 },
  midfielder: { pace: 16, playmaker: 16, passing: 16 },
  winger: { pace: 16, technique: 16, passing: 16 },
  forward: { pace: 16, technique: 16, striker: 17 }
};

/** Complete elite profile: main skills plus complements. */
export const ELITE_SKILL_MINIMUMS: Readonly<Record<DevelopmentProfile, SkillMinimums>> = {
  goalkeeper: { keeper: 18, pace: 16 },
  defender: { defender: 18, pace: 17, technique: 16, passing: 14, playmaker: 13 },
  midfielder: { pace: 16, technique: 16, playmaker: 17, passing: 17 },
  winger: { pace: 18, technique: 17, playmaker: 16, passing: 17 },
  forward: { pace: 17, technique: 17, striker: 18, passing: 13, playmaker: 12 }
};

/** Level a goalkeeper in formation needs to be a ready successor. */
export const GOALKEEPER_SUCCESSOR_MINIMUMS: Readonly<SkillMinimums> = { keeper: 16, pace: 15 };

/** Elite levels of the primary skills only, which is what advanced training must deliver. */
export function elitePrimaryMinimums(profile: DevelopmentProfile): SkillMinimums {
  return Object.fromEntries(
    DEVELOPMENT_PROFILES[profile].relevantSkills
      .filter(({ priority }) => priority === "primary")
      .map(({ skill }) => [skill, ELITE_SKILL_MINIMUMS[profile][skill]])
  );
}

export function meetsSkillMinimums(
  levelOf: (skill: DevelopmentSkill) => number,
  minimums: SkillMinimums
): boolean {
  return Object.entries(minimums).every(
    ([skill, minimum]) => levelOf(skill as DevelopmentSkill) >= minimum
  );
}
