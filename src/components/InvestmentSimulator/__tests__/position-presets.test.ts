import { describe, expect, it } from "vitest";
import { inferPositionFromSkills } from "@atlas/domain";
import { findActivePreset, getPresetExcludedSkills, PRESET_POSITIONS } from "../position-presets";

describe("position presets", () => {
  it.each([
    ["GK", ["technique", "defender", "playmaker", "striker"]],
    ["DEF", ["keeper", "playmaker", "striker"]],
    ["MID", ["keeper", "defender", "striker"]],
    ["ATT", ["keeper", "defender", "playmaker"]]
  ] as const)("excludes the skills %s does not use", (position, expected) => {
    expect(getPresetExcludedSkills(position)).toEqual(expected);
  });

  it.each(PRESET_POSITIONS)("makes the simulator treat the player as %s", (position) => {
    const skills = { pace: 17, technique: 9, passing: 4, keeper: 1, defender: 8, playmaker: 8, striker: 8 };

    expect(inferPositionFromSkills(skills, getPresetExcludedSkills(position))).toBe(position);
  });

  it("recognizes a preset in any order and none after a manual change", () => {
    expect(findActivePreset(["striker", "keeper", "playmaker"])).toBe("DEF");
    expect(findActivePreset(["striker", "playmaker"])).toBeNull();
    expect(findActivePreset([])).toBeNull();
  });
});
