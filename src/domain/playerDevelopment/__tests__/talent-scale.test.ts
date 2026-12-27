import { describe, expect, it } from "vitest";
import { calculateRequiredTrainingPoints } from "../../training/index.js";
import { calculateProjectedWeeklyTrainingPoints } from "../residual-training.js";
import {
  calculateTalentPotentialFactor,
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

  it("raises potential for fast talent and lowers it for slow talent, up to 25%", () => {
    const factor = (value: number, confidence: "low" | "medium" | "high" = "high") =>
      calculateTalentPotentialFactor({ value, confidence, evidenceCount: 3, evidences: [] });

    expect(factor(NEUTRAL_HISTORICAL_TALENT)).toBe(1);
    expect(factor(2.6)).toBeGreaterThan(1);
    expect(factor(3.2)).toBeLessThan(1);
    expect(factor(1)).toBe(1.25);
    expect(factor(8)).toBe(0.75);
  });

  it("counts a missing or unreliable talent as Normal", () => {
    expect(calculateTalentPotentialFactor(null)).toBe(1);
    expect(calculateTalentPotentialFactor(undefined)).toBe(1);
    expect(
      calculateTalentPotentialFactor({
        value: 5,
        confidence: "low",
        evidenceCount: 1,
        evidences: []
      })
    ).toBe(1);
  });
});
