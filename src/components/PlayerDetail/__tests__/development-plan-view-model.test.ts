import { describe, expect, it } from "vitest";
import type {
  PlayerDevelopmentPlan,
  PlayerDevelopmentProjection,
  PlayerTrainingPath,
  PlayerTrainingRecommendation
} from "@atlas/domain";
import type { PlayerDetailViewModel } from "@/app/view-models/player-detail-view-model";
import { createDevelopmentPlanViewModel } from "../development-plan-view-model";

function createPlayer(): PlayerDetailViewModel {
  return {
    player: { id: "7", name: "Test Player", age: 18, gameValue: null, gameValueChange: null },
    developmentPlayer: {
      playerId: 7,
      age: 18,
      observedPosition: "defender",
      skills: { defender: 10, pace: 9, technique: 8, playmaker: 6 }
    },
    skills: [],
    training: {
      playerId: "7",
      playerName: "Test Player",
      trainingPosition: 1,
      age: 18,
      value: null,
      valueChange: null,
      trainingType: "defending",
      trainingKind: "advanced",
      intensity: 100,
      skillChanges: [],
      progress: null,
      talent: 8,
      nextSkillUp: null,
      etaWeeks: null,
      status: null,
      position: "DEF",
      trainedSkill: "Defensa"
    },
    talent: { estimated: 8, confidence: "high", observations: 3 },
    projection: { current: { skill: "Defensa", level: 10, progress: null } },
    diagnostics: [],
    trainingHistory: [],
    developmentPlan: {
      suggestion: { profile: "defender", confidence: "high", reasons: [] },
      target: {
        playerId: 7,
        profile: "defender",
        source: "automatic",
        targetSkills: [{ skill: "defender", targetLevel: 11, priority: "primary", reasons: [] }]
      },
      gap: {
        playerId: 7,
        profile: "defender",
        skills: [
          {
            skill: "defender",
            currentLevel: 10,
            targetLevel: 11,
            levelsRemaining: 1,
            priority: "primary",
            completed: false
          }
        ],
        totalGap: 1,
        progress: 0.9
      }
    } satisfies PlayerDevelopmentPlan,
    trainingPath: {
      playerId: 7,
      profile: "defender",
      steps: [
        {
          order: 1,
          skill: "defender",
          fromLevel: 10,
          toLevel: 11,
          priority: "primary",
          estimatedTrainingPoints: 1000,
          developmentValue: 1,
          developmentReturnScore: 0.42,
          reason: []
        }
      ],
      milestones: [],
      totals: { skillUps: 1, estimatedTrainingPoints: 1000 },
      completed: false,
      confidence: "high"
    } satisfies PlayerTrainingPath,
    developmentProjection: {
      playerId: 7,
      profile: "defender",
      generatedAtGameWeek: 1200,
      generatedAtDate: new Date("2026-08-20T00:00:00.000Z"),
      steps: [
        {
          order: 1,
          skill: "defender",
          fromLevel: 10,
          toLevel: 11,
          estimatedTrainingPoints: 1000,
          estimatedWeeks: 9,
          cumulativeWeeks: 9,
          estimatedGameWeek: 1209,
          estimatedDate: new Date("2026-10-22T00:00:00.000Z"),
          estimatedAge: 18,
          confidence: "high"
        }
      ],
      milestones: [],
      completion: {
        estimatedWeeks: 9,
        estimatedGameWeek: 1209,
        estimatedDate: new Date("2026-10-22T00:00:00.000Z"),
        estimatedAge: 18
      },
      confidence: "high",
      warnings: [],
      assumptions: {
        trainingKind: "advanced",
        expectedIntensity: 100,
        assumeContinuousTraining: true
      },
      projectionStatus: "projected"
    } satisfies PlayerDevelopmentProjection
  };
}

function createRecommendation(
  overrides: Partial<PlayerTrainingRecommendation>
): PlayerTrainingRecommendation {
  return {
    playerId: 7,
    status: "continue",
    currentSkill: "defending",
    alternatives: [],
    confidence: "high",
    reasons: [],
    ...overrides
  } as PlayerTrainingRecommendation;
}

describe("createDevelopmentPlanViewModel", () => {
  it("accumulates projected skill levels without changing the current skills", () => {
    const player = createPlayer();
    player.skills = [
      { key: "defender", value: 10, label: "Defending", levelLabel: null, isImportant: true, lastWeekChange: null },
      { key: "pace", value: 9, label: "Pace", levelLabel: null, isImportant: true, lastWeekChange: null }
    ];
    const initialStep = player.trainingPath!.steps[0]!;
    player.trainingPath!.steps = [
      { ...initialStep, residualChanges: [{ skill: "pace", fromLevel: 9, toLevel: 10, weekOffset: 1 }] },
      { ...initialStep, order: 2, skill: "pace", fromLevel: 10, toLevel: 11 },
      { ...initialStep, order: 3, fromLevel: 11, toLevel: 12 }
    ];

    const plan = createDevelopmentPlanViewModel({ player, trainingRecommendation: null });

    expect(plan?.path.map((step) => step.projectedSkills)).toEqual([
      { defender: 11, pace: 10 },
      { defender: 11, pace: 11 },
      { defender: 12, pace: 11 }
    ]);
    expect(player.skills[0]?.value).toBe(10);
  });
  it("uses the last projected step as the plan end when the target is not reached", () => {
    const player = createPlayer();
    player.developmentProjection!.projectionStatus = "partial";
    player.developmentProjection!.completion = {
      estimatedWeeks: null, estimatedGameWeek: null, estimatedDate: null, estimatedAge: null
    };

    const plan = createDevelopmentPlanViewModel({ player, trainingRecommendation: null });

    expect(plan?.completion).toMatchObject({ estimatedWeeks: 9, estimatedGameWeek: 1209, isPartial: true });
  });

  it("does not display the trajectory horizon warning", () => {
    const player = createPlayer();
    player.developmentProjection!.warnings = ["trajectory_horizon_reached", "path_incomplete"];

    const plan = createDevelopmentPlanViewModel({ player, trainingRecommendation: null });

    expect(plan?.warnings.map((warning) => warning.code)).toEqual(["path_incomplete"]);
  });
  it("maps the automatic target, progress, next step and assumptions", () => {
    const player = createPlayer();

    const plan = createDevelopmentPlanViewModel({ player, trainingRecommendation: null });

    expect(plan).not.toBeNull();
    expect(plan?.profile.source).toBe("automatic");
    expect(plan?.targets).toHaveLength(1);
    expect(plan?.targets[0]?.marginalReturn).toBe(0.42);
  });



  it("produces deterministic path rows and projected milestones", () => {
    const input = { player: createPlayer(), trainingRecommendation: null };

    const first = createDevelopmentPlanViewModel(input);
    const second = createDevelopmentPlanViewModel(input);

    expect(first?.path).toEqual(second?.path);
    expect(first?.milestones).toEqual(second?.milestones);
    expect(first?.path.every((step) => step.order > 0)).toBe(true);
  });

  it("does not mark a plan complete while it still has pending skill-ups", () => {
    const player = createPlayer();
    player.trainingPath = { ...player.trainingPath!, completed: true };

    const plan = createDevelopmentPlanViewModel({ player, trainingRecommendation: null });

    expect(plan?.progress.remainingLevels).toBeGreaterThan(0);
    expect(plan?.completed).toBe(false);
  });

  it("keeps projected age unchanged when step stays within the same Sokker season", () => {
    const player = createPlayer();
    player.player.age = 19;

    // Snapshot gameWeek is 1205 (Season 78 Week 8)
    if (player.developmentProjection) {
      player.developmentProjection.generatedAtGameWeek = 1205;
      player.developmentProjection.steps = [
        {
          order: 1,
          skill: "defender",
          fromLevel: 10,
          toLevel: 11,
          estimatedTrainingPoints: 1000,
          estimatedWeeks: 4,
          cumulativeWeeks: 4,
          estimatedGameWeek: 1209, // Season 78 Week 12 (same season -> still 19 yo)
          estimatedDate: new Date("2026-09-20T00:00:00.000Z"),
          estimatedAge: 19.3,
          confidence: "high"
        }
      ];
    }

    const plan = createDevelopmentPlanViewModel({ player, trainingRecommendation: null });

    // Step ending at GameWeek 1209 (Season 78 W12) relative to snapshot GameWeek 1205 (Season 78 W8) is still 19 yo
    expect(plan?.path[0]?.estimatedAge).toBe(19);
  });

  it("recommends the individual skill instead of the first step of the shared path", () => {
    const player = createPlayer();

    const plan = createDevelopmentPlanViewModel({
      player,
      trainingRecommendation: createRecommendation({
        status: "switch_skill",
        recommendedSkill: "pace"
      })
    });

    expect(plan?.path[0]?.skill).toBe("defender");
    expect(plan?.weeklyTrainingAlignment).toEqual({
      status: "mismatch",
      recommendedSkill: "pace",
      currentSkill: "defender"
    });
  });

  it("does not report a mismatch when the recommendation keeps the current skill", () => {
    const player = createPlayer();
    const trainingRecommendation = createRecommendation({ currentSkill: "pace" });

    const plan = createDevelopmentPlanViewModel({ player, trainingRecommendation });

    expect(plan?.weeklyTrainingAlignment.status).toBe("aligned");
  });

  it.each([null, createRecommendation({ status: "hold" })])(
    "has no alignment without a usable recommendation",
    (trainingRecommendation) => {
      const plan = createDevelopmentPlanViewModel({
        player: createPlayer(),
        trainingRecommendation
      });

      expect(plan?.weeklyTrainingAlignment.status).toBe("unavailable");
    }
  );
});

