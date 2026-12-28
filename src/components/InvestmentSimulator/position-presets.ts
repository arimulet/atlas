import { DEVELOPMENT_PROFILES, type SkillKey } from "@atlas/domain";
import {
  ACQUISITION_POSITION_PROFILES,
  type AcquisitionPosition
} from "../../domain/financialStrategy/acquisition-targets";

export const PRESET_POSITIONS: readonly AcquisitionPosition[] = ["GK", "DEF", "MID", "ATT"];

const MANUAL_ENTRY_SKILLS: readonly SkillKey[] = [
  "pace",
  "technique",
  "passing",
  "keeper",
  "defender",
  "playmaker",
  "striker"
];

export function getPresetExcludedSkills(position: AcquisitionPosition): SkillKey[] {
  const { relevantSkills } = DEVELOPMENT_PROFILES[ACQUISITION_POSITION_PROFILES[position]];
  return MANUAL_ENTRY_SKILLS.filter(
    (skill) => !relevantSkills.some((item) => item.skill === skill)
  );
}

export function findActivePreset(excludedSkills: readonly SkillKey[]): AcquisitionPosition | null {
  return (
    PRESET_POSITIONS.find((position) => {
      const preset = getPresetExcludedSkills(position);
      return (
        preset.length === excludedSkills.length &&
        preset.every((skill) => excludedSkills.includes(skill))
      );
    }) ?? null
  );
}
