import type { DevelopmentProfile } from "../playerDevelopment/index.js";
import type { SquadDepthAnalysisConfig, SquadProfileRequirement } from "./depth-types.js";

export const SQUAD_DEPTH_PROFILE_ORDER: readonly DevelopmentProfile[] = [
  "goalkeeper",
  "defender",
  "midfielder",
  "forward"
];

// Club planning targets; these can later be supplied from club settings.
// `minimum` covers the starting lineup and `principal` is the full first team. Players in
// advanced training or formation take their own places on top of the principal ones.
export const SQUAD_PLANNING_QUOTAS = {
  goalkeeper: { minimum: 1, principal: 1, advanced: 0, formation: 1 },
  defender: { minimum: 5, principal: 6, advanced: 3, formation: 0 },
  midfielder: { minimum: 4, principal: 6, advanced: 4, formation: 0 },
  forward: { minimum: 2, principal: 3, advanced: 3, formation: 0 }
} as const;

export const SQUAD_PROFILE_REQUIREMENTS: readonly SquadProfileRequirement[] =
  SQUAD_DEPTH_PROFILE_ORDER.map((profile) => {
    const quota = SQUAD_PLANNING_QUOTAS[profile as keyof typeof SQUAD_PLANNING_QUOTAS];
    return {
      profile,
      minimum: quota.minimum,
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
