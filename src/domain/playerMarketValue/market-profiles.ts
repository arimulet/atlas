import { DEVELOPMENT_PROFILES } from "../playerDevelopment/profiles.js";
import type {
  DevelopmentProfile,
  DevelopmentProfileDefinition
} from "../playerDevelopment/types.js";

type MarketProfile = Exclude<DevelopmentProfile, "winger">;

function withoutPlaymaker(profile: MarketProfile): DevelopmentProfileDefinition {
  const definition = DEVELOPMENT_PROFILES[profile];
  return {
    ...definition,
    relevantSkills: definition.relevantSkills.filter(({ skill }) => skill !== "playmaker")
  };
}

/**
 * Skills that explain sale prices. They stay apart from the training targets because the
 * recorded sales were calibrated with them and know a single midfielder profile.
 */
export const MARKET_VALUE_PROFILES: Readonly<Record<MarketProfile, DevelopmentProfileDefinition>> =
  {
    goalkeeper: DEVELOPMENT_PROFILES.goalkeeper,
    defender: withoutPlaymaker("defender"),
    midfielder: DEVELOPMENT_PROFILES.midfielder,
    forward: withoutPlaymaker("forward")
  };

export function toMarketProfile(profile: DevelopmentProfile): MarketProfile {
  return profile === "winger" ? "midfielder" : profile;
}
