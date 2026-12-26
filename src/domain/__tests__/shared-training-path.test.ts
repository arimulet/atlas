import { describe, expect, it } from "vitest";
import {
  generatePlayerTrainingPath,
  PlayerDevelopmentPlanner,
  projectDevelopment,
  type SharedTrainingSession,
  type TrainingPathContext
} from "../index.js";

const mockPlayer = {
  playerId: 1,
  age: 20,
  formation: "ATT" as const,
  skills: {
    stamina: 5,
    pace: 15,
    technique: 15,
    passing: 11,
    defender: 4,
    playmaker: 4,
    striker: 15
  }
};
const mockContext: TrainingPathContext = {
  player: mockPlayer,
  target: new PlayerDevelopmentPlanner().createPlan(mockPlayer, { profile: "forward" }).target,
  talent: {
    value: 1,
    confidence: "high",
    evidenceCount: 3,
    evidences: []
  },
  expectedWeeklyTrainingPoints: 35.2,
  residualTraining: { referenceWeeklyPoints: 35.2, progress: {} }
};

function mockSessions(
  skill: SharedTrainingSession["skill"],
  count: number,
  canTrainAdvanced = true
): SharedTrainingSession[] {
  return Array.from({ length: count }, () => ({ skill, age: 20, canTrainAdvanced }));
}

describe("training path with shared sessions", () => {
  it("raises the skill the formation trains instead of the best one for the player", () => {
    const path = generatePlayerTrainingPath({
      ...mockContext,
      sharedSessions: mockSessions("passing", 40)
    });
    const firstPassing = path.steps.find((step) => step.skill === "passing")!;
    const weeks = path.steps
      .slice(0, firstPassing.order)
      .reduce((total, step) => total + step.simulatedWeeks!, 0);
    const individual = generatePlayerTrainingPath(mockContext);

    expect(individual.steps[0]!.skill).not.toBe("passing");
    expect(path.steps[0]!.skill).toBe("passing");
    expect(weeks).toBeLessThan(40);
  });

  it("keeps every session in the timeline when the shared plan ends between two levels", () => {
    const sharedWeeks = 3;
    const path = generatePlayerTrainingPath({
      ...mockContext,
      sharedSessions: mockSessions("technique", sharedWeeks)
    });
    const projection = projectDevelopment({
      player: mockPlayer,
      target: mockContext.target,
      path,
      currentGameWeek: 1223,
      currentDate: new Date("2026-12-24T00:00:00.000Z"),
      talent: mockContext.talent
    });

    expect(path.steps[0]!.simulatedWeeks).toBeGreaterThan(sharedWeeks);
    expect(projection.projectionStatus).toBe("projected");
    expect(projection.steps.at(-1)!.cumulativeWeeks).toBe(
      path.steps.reduce((total, step) => total + step.simulatedWeeks!, 0)
    );
  });

  it("projects interleaved direct and residual levels without breaking the path", () => {
    const sharedSessions = Array.from({ length: 12 }, () => [
      ...mockSessions("striker", 5),
      ...mockSessions("pace", 5),
      ...mockSessions("technique", 5)
    ]).flat();
    const path = generatePlayerTrainingPath({ ...mockContext, sharedSessions });

    const levels: Record<string, number> = { ...mockPlayer.skills };
    for (const step of path.steps) {
      expect(step.fromLevel).toBe(levels[step.skill]);
      levels[step.skill] = step.toLevel;
      for (const change of step.residualChanges!) levels[change.skill] = change.toLevel;
    }
    expect(path.completed).toBe(true);
  });

  it("trains at the formation rate after the advanced cutoff", () => {
    const weeksWith = (canTrainAdvanced: boolean) =>
      generatePlayerTrainingPath({
        ...mockContext,
        formationFromAge: { age: 25, weeklyPoints: 20 },
        sharedSessions: mockSessions("striker", 60, canTrainAdvanced)
      }).steps.find((step) => step.skill === "striker")!.simulatedWeeks!;

    expect(weeksWith(false)).toBeGreaterThan(weeksWith(true));
  });
});
