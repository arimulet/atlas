import { describe, expect, it } from "vitest";
import { calculateRequiredTrainingPoints } from "../../training/index.js";
import { calculateProjectedWeeklyTrainingPoints } from "../residual-training.js";
import {
  NEUTRAL_HISTORICAL_TALENT,
  resolveProjectionTalent,
  toTalentCostFactor
} from "../talent-scale.js";

const requiredPoints = (talent: number) =>
  calculateRequiredTrainingPoints({
    talent,
    age: 17,
    skill: "pace",
    targetSkillLevel: 12
  }).requiredTrainingPoints;
const neutralPoints = calculateProjectedWeeklyTrainingPoints({
  talent: 1,
  intensity: 100,
  trainingKind: "advanced"
});

describe("talent scale", () => {
  it("needs the same sessions on the estimator scale and on the simulator scale", () => {
    const historicalTalent = 3.75;

    const estimatorSessions = requiredPoints(historicalTalent) / 100;
    const simulatorSessions = requiredPoints(toTalentCostFactor(historicalTalent)) / neutralPoints;

    expect(simulatorSessions).toBeCloseTo(estimatorSessions, 1);
    expect(toTalentCostFactor(NEUTRAL_HISTORICAL_TALENT)).toBe(1);
    expect(toTalentCostFactor(NEUTRAL_HISTORICAL_TALENT * 0.8)).toBeCloseTo(0.8);
  });

  it("needs less training in High than in Normal", () => {
    expect(requiredPoints(0.8)).toBeLessThan(requiredPoints(1));
  });

  it("only uses individual estimates with medium or high confidence", () => {
    const estimate = { value: 4, evidenceCount: 2, evidences: [] };

    expect(resolveProjectionTalent({ ...estimate, confidence: "medium" }).value).toBe(4);
    expect(resolveProjectionTalent({ ...estimate, confidence: "low" }).value).toBe(
      NEUTRAL_HISTORICAL_TALENT
    );
    expect(resolveProjectionTalent(null)).toMatchObject({
      value: NEUTRAL_HISTORICAL_TALENT,
      confidence: "low",
      evidenceCount: 0
    });
  });
});
