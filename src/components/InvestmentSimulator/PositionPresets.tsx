import type { SkillKey } from "@atlas/domain";
import { findActivePreset, getPresetExcludedSkills, PRESET_POSITIONS } from "./position-presets";

interface PositionPresetsProps {
  excludedSkills: readonly SkillKey[];
  onChange: (excludedSkills: readonly SkillKey[]) => void;
}

export function PositionPresets({ excludedSkills, onChange }: PositionPresetsProps) {
  const activePreset = findActivePreset(excludedSkills);

  return (
    <div className="atlas-acquisition-target-position">
      <span id="position-preset-label">Position preset</span>
      <div role="group" aria-labelledby="position-preset-label">
        {PRESET_POSITIONS.map((position) => (
          <button
            key={position}
            type="button"
            aria-pressed={position === activePreset}
            onClick={() =>
              onChange(position === activePreset ? [] : getPresetExcludedSkills(position))
            }
          >
            {position}
          </button>
        ))}
      </div>
    </div>
  );
}
