import type { DevelopmentObjective, DevelopmentProfile } from "../playerDevelopment/index.js";
import type { SquadDepthAnalysisConfig, SquadProfileRequirement } from "./depth-types.js";

export const SQUAD_DEPTH_PROFILE_ORDER: readonly DevelopmentProfile[] = [
  "goalkeeper",
  "defender",
  "midfielder",
  "winger",
  "forward"
];

// Club planning targets; these can later be supplied from club settings.
export const SQUAD_PLANNING_QUOTAS = {
  goalkeeper: { principal: 1, advanced: 0, formation: 1 },
  defender: { principal: 6, advanced: 3, formation: 0 },
  midfielder: { principal: 3, advanced: 3, formation: 0 },
  winger: { principal: 3, advanced: 1, formation: 0 },
  forward: { principal: 3, advanced: 3, formation: 0 }
} as const;

/** Advanced places: seven elite projects and three financial ones. */
export const ADVANCED_SLOT_PLAN: readonly {
  profile: DevelopmentProfile;
  objective: DevelopmentObjective;
  quota: number;
}[] = [
  { profile: "defender", objective: "sportive", quota: 3 },
  { profile: "midfielder", objective: "sportive", quota: 1 },
  { profile: "winger", objective: "sportive", quota: 1 },
  { profile: "forward", objective: "sportive", quota: 2 },
  { profile: "midfielder", objective: "financial", quota: 2 },
  { profile: "forward", objective: "financial", quota: 1 }
];

export const SQUAD_PROFILE_REQUIREMENTS: readonly SquadProfileRequirement[] =
  SQUAD_DEPTH_PROFILE_ORDER.map((profile) => {
    const quota = SQUAD_PLANNING_QUOTAS[profile];
    return {
      profile,
      minimum: quota.principal,
      ideal: quota.principal,
      maximum: quota.principal + quota.advanced + quota.formation
    };
  });

export const SQUAD_DEPTH_CONFIG: Readonly<SquadDepthAnalysisConfig> = {
  requirements: SQUAD_PROFILE_REQUIREMENTS,
  strongOptionThreshold: 0.72,
  developingOptionThreshold: 0.5,
  futureOptionThreshold: 0.5,
  singlePlayerDependencyGap: 0.25,
  secondaryProfileWeight: 0.65,
  nextSeasonWeeks: 13,
  mediumTermWeeks: 39,
  futurePipelineCapacityBuffer: 0,
  lateLifecycleConcentrationMinimum: 2
};
