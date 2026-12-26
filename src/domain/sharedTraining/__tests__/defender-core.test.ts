import { describe, expect, it } from "vitest";
import { countMissingCoreLevels } from "../core-standards.js";
import { planSharedTraining } from "../plan-shared-training.js";
import { simulateBlocks } from "../simulate-blocks.js";
import type {
  BlockOutcome,
  CoreSkill,
  SharedTrainingPlayerInput
} from "../shared-training.types.js";

/** Game week 1223 is the first week of season 80. */
const LAST_TRAINED_GAME_WEEK = 1223;

function mockDefender(
  skills: SharedTrainingPlayerInput["skills"],
  overrides: Partial<SharedTrainingPlayerInput> = {}
): SharedTrainingPlayerInput {
  return {
    playerId: 1,
    age: 21,
    projectBlock: "DEF",
    trainingBlock: "DEF",
    isAdvanced: true,
    skills: { stamina: 5, keeper: 0, playmaker: 5, striker: 4, ...skills },
    history: null,
    talentFactor: 1,
    ...overrides
  };
}

function planSkills(players: SharedTrainingPlayerInput[]) {
  const sessions = planSharedTraining({ players, lastTrainedGameWeek: LAST_TRAINED_GAME_WEEK });
  return new Map(
    [...sessions].map(([playerId, items]) => [
      playerId,
      items.map((session) => session.skill as CoreSkill)
    ])
  );
}

/** Follows the planned block with every player of the group. */
function outcomesOf(players: SharedTrainingPlayerInput[]): BlockOutcome[] {
  const longestPlan = [...planSkills(players).values()].reduce((left, right) =>
    right.length > left.length ? right : left
  );
  return simulateBlocks({
    players: players.map((player) => ({
      ...player,
      role: "defender" as const,
      intensity: 100,
      progress: {},
      blockAt: () => "DEF" as const
    })),
    schedules: { DEF: longestPlan },
    lastTrainedGameWeek: LAST_TRAINED_GAME_WEEK
  }).outcomes;
}

describe("defender Core standard", () => {
  it.each([
    [{ pace: 17, defender: 17, technique: 11, passing: 11 }, 0, 0],
    [{ pace: 17, defender: 17, technique: 10, passing: 11 }, 1, 0],
    [{ pace: 17, defender: 17, technique: 11, passing: 10 }, 1, 0],
    [{ pace: 16, defender: 17, technique: 17, passing: 17 }, 1, 1]
  ])("counts the levels %o still needs", (levels, missing, missingPrimary) => {
    expect(countMissingCoreLevels("defender", levels)).toBe(missing);
    expect(countMissingCoreLevels("defender", levels, "primary")).toBe(missingPrimary);
  });
});

describe("defender shared blocks", () => {
  it("trains technique and passing in the block after the primary milestone", () => {
    const player = mockDefender({ pace: 17, defender: 16, technique: 9, passing: 10 });
    const outcome = outcomesOf([player])[0]!;

    expect(planSkills([player]).get(1)).toEqual(
      expect.arrayContaining(["defender", "technique", "passing"])
    );
    expect(outcome.isCoreByCutoff).toBe(true);
    expect(outcome.weeksToPrimary!).toBeLessThan(outcome.weeksToCore!);
  });

  it("does not lose the primary arrival of a teammate to complete a secondary skill", () => {
    const nearCutoff = mockDefender(
      { pace: 17, defender: 15, technique: 11, passing: 11 },
      { playerId: 2, age: 23 }
    );
    const needsSecondary = mockDefender({ pace: 17, defender: 17, technique: 6, passing: 6 });

    expect(outcomesOf([nearCutoff])[0]!.isPrimaryByCutoff).toBe(true);
    expect(outcomesOf([needsSecondary, nearCutoff])[1]!.isPrimaryByCutoff).toBe(true);
  });

  it("completes the secondary skills in formation after the cutoff at 25", () => {
    const outcome = outcomesOf([
      mockDefender({ pace: 17, defender: 17, technique: 8, passing: 7 }, { age: 24 })
    ])[0]!;

    expect(outcome).toMatchObject({
      isPrimaryByCutoff: true,
      isCoreByCutoff: false,
      weeksToPrimary: 0
    });
    expect(outcome.weeksToCore).toBeGreaterThan(12);
  });

  it("follows another block for a while without changing its plan", () => {
    const forward = mockDefender(
      { pace: 14, defender: 4, technique: 14, passing: 8, striker: 14 },
      { playerId: 2, projectBlock: "ATT", trainingBlock: "ATT" }
    );
    const guest = mockDefender(
      { pace: 16, defender: 15, technique: 9, passing: 10 },
      { trainingBlock: "ATT" }
    );
    const together = planSkills([guest, forward]);

    expect(together.get(1)!.slice(0, 12)).toEqual(together.get(2)!.slice(0, 12));
    expect(together.get(1)).toContain("defender");
    expect(together.get(2)).toEqual(planSkills([forward]).get(2));
  });
});
