import { describe, expect, it } from "vitest";

import {
  createTrainingHistory,
  createTrainingWeek,
  type TalentEstimate,
  type TrainingWeekInput
} from "@atlas/domain";
import { estimateCurrentTrainingProgress, findFormationSwitchStep } from "./index";

describe("findFormationSwitchStep", () => {
  it("waits for the elite main skills and ignores early steps that do not meet the standard", () => {
    expect(findFormationSwitchStep({
      currentAge: 18,
      completesAdvancedNow: false,
      points: [{ step: 1, age: 19, completesAdvanced: false }, { step: 8, age: 23, completesAdvanced: true }]
    })).toBe(8);
  });

  it("caps the recommendation at age 25 even if elite is reached later", () => {
    const points = [{ step: 8, age: 24, completesAdvanced: false }, { step: 10, age: 26, completesAdvanced: true }];
    expect(findFormationSwitchStep({ currentAge: 18, completesAdvancedNow: false, points })).toBe(8);
    expect(findFormationSwitchStep({
      currentAge: 18, completesAdvancedNow: false,
      points: [...points.slice(0, 1), { step: 9, age: 25, completesAdvanced: false }, points[1]!]
    })).toBe(9);
  });

  it("recommends switching now if the player already has elite main skills or is 25", () => {
    expect(findFormationSwitchStep({ currentAge: 22, completesAdvancedNow: true, points: [] })).toBe(0);
    expect(findFormationSwitchStep({ currentAge: 25, completesAdvancedNow: false, points: [] })).toBe(0);
    expect(findFormationSwitchStep({ currentAge: 22, completesAdvancedNow: false, points: [] })).toBeNull();
  });
});

const PLAYER_ID = 42;

function trainingWeek(overrides: Partial<TrainingWeekInput>): TrainingWeekInput {
  return {
    playerId: PLAYER_ID,
    gameWeek: 1200,
    seasonWeek: 1,
    date: new Date("2026-11-01T00:00:00.000Z"),
    type: "passing",
    kind: "advanced",
    intensity: 100,
    age: 21,
    skills: { passing: 10, pace: 10 },
    skillsChange: { passing: 0, pace: 0, up: 0, down: 0 },
    ...overrides
  };
}

describe("estimateCurrentTrainingProgress", () => {
  it("uses the latest processed session when the current week is still unprocessed", () => {
    const history = createTrainingHistory(PLAYER_ID, [
      createTrainingWeek(
        trainingWeek({
          gameWeek: 1215,
          seasonWeek: 6,
          skillsChange: { passing: 1, pace: 0, up: 1, down: 0 }
        })
      ),
      createTrainingWeek(trainingWeek({ gameWeek: 1216, seasonWeek: 7 })),
      createTrainingWeek(trainingWeek({ gameWeek: 1217, seasonWeek: 8 })),
      createTrainingWeek(
        trainingWeek({
          gameWeek: 1218,
          seasonWeek: 9,
          type: "general",
          kind: "formation",
          intensity: 0,
          skillsChange: { passing: 0, pace: 0, up: 0, down: 0 }
        })
      )
    ]);
    const talent: TalentEstimate = {
      value: 5.6,
      confidence: "high",
      evidenceCount: 2,
      evidences: []
    };

    const progress = estimateCurrentTrainingProgress(history, 21, talent, 1218);

    expect(progress).toMatchObject({
      skill: "passing"
    });
    expect(progress?.accumulatedPoints).toBeCloseTo(394.24);
    expect(
      Math.ceil((progress?.remainingToNextLevel ?? 0) / (35.2 * talent.value!))
    ).toBe(2);
  });
});
