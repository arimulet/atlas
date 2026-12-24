import { describe, expect, it } from "vitest";

import {
  calculateAdvancedSlotScore,
  calculateWeeklyTrainingPointsByKind,
  createTrainingHistory,
  createTrainingWeek,
  optimizeAdvancedTrainingSlots,
  type AdvancedTrainingCandidateContext,
  type PlayerTrainingRecommendation,
  type PlayerSkills,
  type SkillTrainingCostSkill,
  type TalentEstimate,
  type TrainingRecommendationPlayer
} from "@atlas/domain";

const DEFAULT_DATE = new Date("2026-08-01");

function talent(value = 1, confidence: TalentEstimate["confidence"] = "high"): TalentEstimate {
  return { value, confidence, evidenceCount: 2, evidences: [] };
}

function candidate(input: {
  playerId: number;
  skill?: SkillTrainingCostSkill;
  level?: number;
  kind?: "advanced" | "formation";
  currentKind?: "advanced" | "formation" | "missing";
  currentIntensity?: number;
  age?: number;
  talent?: TalentEstimate | null;
  historyWeeks?: number;
  trainingRecommendation?: PlayerTrainingRecommendation;
  skills?: PlayerSkills;
  trial?: { projectedIntensity: number; academyTalent?: number | null };
}): AdvancedTrainingCandidateContext {
  const skill = input.skill ?? "pace";
  const level = input.level ?? 10;
  const playerSkill = skill === "scoring" ? "striker" : skill;
  const skills: PlayerSkills = {
    keeper: 1,
    pace: 6,
    technique: 8,
    passing: 8,
    playmaking: 8,
    defending: 8,
    striker: 6,
    ...input.skills,
    [playerSkill]: level
  };
  const historyWeeks = input.historyWeeks ?? 2;
  const weeks = Array.from({ length: historyWeeks }, (_, index) =>
    createTrainingWeek({
      playerId: input.playerId,
      gameWeek: 1200 + index,
      seasonWeek: index + 1,
      date: new Date(DEFAULT_DATE.getTime() + index * 7 * 24 * 60 * 60 * 1000),
      type: skill === "scoring" ? "striker" : skill,
      kind: input.kind ?? "formation",
      intensity: 100,
      age: input.age ?? 20,
      skills,
      skillsChange: { [playerSkill]: 0, up: 0, down: 0 }
    })
  );
  const player: TrainingRecommendationPlayer = {
    playerId: input.playerId,
    age: input.age ?? 20,
    position:
      skill === "keeper"
        ? "goalkeeper"
        : skill === "defending"
          ? "defender"
          : skill === "scoring"
            ? "striker"
            : "midfielder",
    skills
  };

  return {
    player,
    trainingHistory: createTrainingHistory(input.playerId, weeks),
    currentTraining: {
      skill,
      kind: input.currentKind ?? input.kind ?? "formation",
      intensity: input.currentIntensity ?? 100
    },
    talent: input.talent === undefined ? talent() : input.talent,
    trainingRecommendation: input.trainingRecommendation,
    ...(input.trial !== undefined ? { trial: input.trial } : {})
  };
}

function optimize(candidates: AdvancedTrainingCandidateContext[]) {
  return optimizeAdvancedTrainingSlots(candidates, 1201);
}

describe("advanced slot score", () => {
  it("combines marginal training benefit with development potential", () => {
    const score = calculateAdvancedSlotScore({
      marginalTrainingPoints: 50,
      developmentPotentialScore: 0.8
    });

    expect(score).toBeCloseTo(0.4, 8);
  });

  it("returns null for unusable marginal input", () => {
    expect(
      calculateAdvancedSlotScore({ marginalTrainingPoints: 0, developmentPotentialScore: 0.8 })
    ).toBeNull();
  });

  it("derives advanced and formation points from the Training Domain", () => {
    const advanced = calculateWeeklyTrainingPointsByKind({ kind: "advanced", intensity: 100 });
    const formation = calculateWeeklyTrainingPointsByKind({ kind: "formation", intensity: 100 });

    expect(advanced).toBeGreaterThan(formation);
  });
});

describe("advanced training slot optimizer", () => {
  it("selects exactly ten valid candidates", () => {
    const result = optimize(
      Array.from({ length: 10 }, (_, index) => candidate({ playerId: index + 1 }))
    );

    expect(result.recommendedAdvancedPlayerIds).toHaveLength(10);
    expect(result.slotCount).toBe(10);
  });

  it("never selects more than ten players", () => {
    const result = optimize(
      Array.from({ length: 12 }, (_, index) => candidate({ playerId: index + 1 }))
    );

    expect(result.recommendedAdvancedPlayerIds).toHaveLength(10);
    expect(result.ranking).toHaveLength(12);
  });

  it("selects all candidates when fewer than ten are eligible", () => {
    const result = optimize(
      Array.from({ length: 4 }, (_, index) => candidate({ playerId: index + 1 }))
    );

    expect(result.recommendedAdvancedPlayerIds).toHaveLength(4);
  });

  it("keeps an advanced player inside the recommended slots", () => {
    const result = optimize([
      candidate({ playerId: 1, kind: "advanced", level: 6 }),
      ...Array.from({ length: 9 }, (_, index) => candidate({ playerId: index + 2 }))
    ]);

    expect(result.recommendations.find((item) => item.playerId === 1)?.status).toBe(
      "keep_advanced"
    );
  });

  it("promotes a formation player that enters the top ten", () => {
    const result = optimize([
      candidate({ playerId: 1, kind: "advanced", level: 17 }),
      ...Array.from({ length: 9 }, (_, index) =>
        candidate({ playerId: index + 2, kind: "advanced", level: 10 })
      ),
      candidate({ playerId: 11, kind: "formation", level: 4 })
    ]);

    expect(result.recommendations.find((item) => item.playerId === 11)?.status).toBe(
      "promote_to_advanced"
    );
  });

  it("removes an advanced player that falls outside the recommended slots", () => {
    const result = optimize([
      candidate({ playerId: 1, kind: "advanced", level: 17 }),
      ...Array.from({ length: 9 }, (_, index) =>
        candidate({ playerId: index + 2, kind: "advanced", level: 10 })
      ),
      candidate({ playerId: 11, kind: "formation", level: 4 })
    ]);

    expect(result.recommendations.find((item) => item.playerId === 1)?.status).toBe(
      "remove_from_advanced"
    );
  });

  it("keeps a formation player outside the recommended slots", () => {
    const result = optimize([
      ...Array.from({ length: 10 }, (_, index) =>
        candidate({ playerId: index + 1, kind: "advanced", level: 4 })
      ),
      candidate({ playerId: 11, kind: "formation", level: 17 })
    ]);

    expect(result.recommendations.find((item) => item.playerId === 11)?.status).toBe(
      "keep_formation"
    );
  });

  it("suggests a replacement when an outside candidate is clearly better", () => {
    const result = optimize([
      ...Array.from({ length: 9 }, (_, index) =>
        candidate({ playerId: index + 1, kind: "advanced", level: 4 })
      ),
      candidate({ playerId: 10, kind: "advanced", level: 17 }),
      candidate({ playerId: 11, kind: "formation", level: 4 })
    ]);

    expect(result.replacements).toContainEqual(
      expect.objectContaining({ promotePlayerId: 11, removePlayerId: 10 })
    );
  });

  it("does not replace a player for a marginal score difference", () => {
    const result = optimize([
      ...Array.from({ length: 9 }, (_, index) =>
        candidate({ playerId: index + 1, kind: "advanced", level: 4 })
      ),
      candidate({ playerId: 10, kind: "advanced", level: 10, age: 20.1 }),
      candidate({ playerId: 11, kind: "formation", level: 10, age: 20 })
    ]);

    expect(result.replacements).toHaveLength(0);
    expect(result.recommendations.find((item) => item.playerId === 10)?.status).toBe(
      "keep_advanced"
    );
  });

  it("gives a better-trained talent estimate higher priority", () => {
    const result = optimize([
      candidate({ playerId: 1, talent: talent(1) }),
      candidate({ playerId: 2, talent: talent(2) })
    ]);

    expect(result.ranking[0]?.playerId).toBe(1);
  });

  it("reduces return for older players through the age factor", () => {
    const result = optimize([
      candidate({ playerId: 1, age: 16 }),
      candidate({ playerId: 2, age: 30 })
    ]);

    expect(result.ranking[0]?.playerId).toBe(1);
  });

  it("does not throw when talent is unavailable", () => {
    const result = optimize([
      candidate({ playerId: 1, talent: null }),
      candidate({ playerId: 2, talent: talent() })
    ]);

    expect(result.ranking).toHaveLength(2);
    expect(result.ranking.find((entry) => entry.playerId === 1)?.score).not.toBeNull();
  });

  it("holds candidates with insufficient history", () => {
    const result = optimize([
      candidate({ playerId: 1, historyWeeks: 1 }),
      candidate({ playerId: 2, historyWeeks: 1 })
    ]);

    expect(result.recommendations.every((recommendation) => recommendation.status === "hold")).toBe(
      true
    );
  });

  it("prefers a viable profile over a fast but low-quality trial", () => {
    const result = optimize([
      candidate({
        playerId: 1,
        age: 17,
        level: 0,
        historyWeeks: 0,
        skills: { playmaking: 7, passing: 0, technique: 4, pace: 0 },
        trial: { projectedIntensity: 100 }
      }),
      candidate({
        playerId: 2,
        age: 18,
        level: 8,
        historyWeeks: 0,
        skills: { playmaking: 7, passing: 9, technique: 8, pace: 8 },
        trial: { projectedIntensity: 100 }
      })
    ]);

    const lowQualityTrial = result.recommendations.find((item) => item.playerId === 1);
    const viableTrial = result.recommendations.find((item) => item.playerId === 2);

    expect(lowQualityTrial?.status).toBe("hold");
    expect(lowQualityTrial?.reasons).toContainEqual(
      expect.objectContaining({ type: "trial_profile_not_viable" })
    );
    expect(viableTrial?.status).toBe("trial_advanced");
    expect(viableTrial?.evaluation.trialProfileQuality).toBeGreaterThan(
      lowQualityTrial?.evaluation.trialProfileQuality ?? Number.POSITIVE_INFINITY
    );
  });

  it("recommends an eligible new player as a provisional advanced-training trial", () => {
    const result = optimize([
      ...Array.from({ length: 10 }, (_, index) =>
        candidate({ playerId: index + 1, kind: "advanced", level: 17, age: 30 })
      ),
      candidate({
        playerId: 11,
        age: 16,
        level: 1,
        historyWeeks: 0,
        trial: { projectedIntensity: 100, academyTalent: 0.5 }
      })
    ]);

    const recommendation = result.recommendations.find((item) => item.playerId === 11);
    expect(recommendation?.status).toBe("trial_advanced");
    expect(recommendation?.reasons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "new_player_trial_candidate" }),
        expect.objectContaining({ type: "academy_talent_signal" }),
        expect.objectContaining({ type: "projected_advanced_return" }),
        expect.objectContaining({ type: "insufficient_senior_training_evidence" })
      ])
    );
  });

  it("does not recommend a trial when it does not clear the stricter replacement margin", () => {
    const result = optimize([
      ...Array.from({ length: 10 }, (_, index) =>
        candidate({ playerId: index + 1, kind: "advanced", age: 16, level: 4 })
      ),
      candidate({
        playerId: 11,
        age: 16,
        level: 4,
        historyWeeks: 0,
        trial: { projectedIntensity: 100 }
      })
    ]);

    expect(result.recommendations.find((item) => item.playerId === 11)?.status).toBe(
      "keep_formation"
    );
    expect(result.recommendedAdvancedPlayerIds).not.toContain(11);
  });

  it("limits provisional advanced training to one simultaneous trial", () => {
    const result = optimize([
      ...Array.from({ length: 10 }, (_, index) =>
        candidate({ playerId: index + 1, kind: "advanced", level: 17, age: 30 })
      ),
      candidate({
        playerId: 11,
        age: 16,
        level: 1,
        historyWeeks: 0,
        trial: { projectedIntensity: 100, academyTalent: 0.5 }
      }),
      candidate({
        playerId: 12,
        age: 16,
        level: 1,
        historyWeeks: 0,
        trial: { projectedIntensity: 100, academyTalent: 0.6 }
      })
    ]);

    const trialRecommendations = result.recommendations.filter(
      (recommendation) => recommendation.status === "trial_advanced"
    );
    expect(trialRecommendations).toHaveLength(1);
    expect(result.recommendations.find((item) => item.playerId === 12)?.reasons).toContainEqual({
      type: "trial_slot_limit_reached"
    });
  });

  it("moves a trial into normal ranking after two valid senior training weeks", () => {
    const trialResult = optimize([
      candidate({
        playerId: 1,
        age: 16,
        level: 4,
        historyWeeks: 1,
        trial: { projectedIntensity: 100, academyTalent: 0.5 }
      })
    ]);
    const normalResult = optimize([
      candidate({
        playerId: 1,
        age: 16,
        level: 4,
        historyWeeks: 2,
        talent: talent(2),
        trial: { projectedIntensity: 100, academyTalent: 0.5 }
      })
    ]);

    expect(trialResult.recommendations[0]?.status).toBe("trial_advanced");
    expect(trialResult.recommendations[0]?.evaluation.confidence).toBe("medium");
    expect(normalResult.recommendations[0]?.status).toBe("promote_to_advanced");
    expect(normalResult.ranking[0]?.isTrial).toBe(false);
  });

  it("prioritizes observed senior talent over the academy signal after the trial period", () => {
    const withAcademySignal = optimize([
      candidate({
        playerId: 1,
        age: 18,
        level: 4,
        historyWeeks: 2,
        talent: talent(2),
        trial: { projectedIntensity: 100, academyTalent: 0.25 }
      })
    ]);
    const withoutAcademySignal = optimize([
      candidate({ playerId: 1, age: 18, level: 4, historyWeeks: 2, talent: talent(2) })
    ]);

    expect(
      withAcademySignal.recommendations[0]?.evaluation.scoreBreakdown?.talentContribution
    ).toBe(2);
    expect(withAcademySignal.recommendations[0]?.evaluation.advancedScore).toBe(
      withoutAcademySignal.recommendations[0]?.evaluation.advancedScore
    );
  });

  it("ranks a trial with an explicit projected return despite zero actual current intensity", () => {
    const result = optimize([
      candidate({
        playerId: 1,
        historyWeeks: 1,
        currentKind: "missing",
        currentIntensity: 0,
        trial: { projectedIntensity: 100 }
      })
    ]);

    expect(result.recommendations[0]?.status).toBe("trial_advanced");
  });

  it("holds a trial candidate without a usable projected intensity", () => {
    const result = optimize([
      candidate({
        playerId: 1,
        historyWeeks: 0,
        trial: { projectedIntensity: 0 }
      })
    ]);

    expect(result.recommendations[0]?.status).toBe("hold");
  });

  it("holds a trial candidate without a target skill or position profile", () => {
    const incomplete = candidate({
      playerId: 1,
      historyWeeks: 0,
      trial: { projectedIntensity: 100 }
    });
    incomplete.player.position = null;
    delete incomplete.player.skills.pace;

    const result = optimize([incomplete]);

    expect(result.recommendations[0]?.status).toBe("hold");
  });

  it("uses the skill recommended by Iteration 2 for potential", () => {
    const trainingRecommendation: PlayerTrainingRecommendation = {
      playerId: 1,
      status: "switch_skill",
      currentSkill: "defending",
      recommendedSkill: "pace",
      currentOption: {
        skill: "defending",
        currentLevel: 13,
        estimatedWeeksToNextLevel: 5,
        requiredTrainingPoints: 500,
        expectedWeeklyTrainingPoints: 100,
        developmentReturnScore: 0.1
      },
      alternatives: [
        {
          skill: "pace",
          currentLevel: 4,
          estimatedWeeksToNextLevel: 1,
          requiredTrainingPoints: 100,
          expectedWeeklyTrainingPoints: 100,
          developmentReturnScore: 0.9
        }
      ],
      confidence: "high",
      reasons: []
    };
    const result = optimize([
      candidate({
        playerId: 1,
        skill: "defending",
        level: 13,
        trainingRecommendation
      })
    ]);

    expect(result.ranking[0]?.score).toBeGreaterThan(0);
    expect(result.ranking[0]?.confidence).toBe("high");
  });

  it("uses player id as the stable tie-breaker", () => {
    const result = optimize([candidate({ playerId: 2 }), candidate({ playerId: 1 })]);

    expect(result.ranking.map((entry) => entry.playerId)).toEqual([1, 2]);
  });

  it("reports summary changes and links replacements correctly", () => {
    const result = optimize([
      ...Array.from({ length: 9 }, (_, index) =>
        candidate({ playerId: index + 1, kind: "advanced", level: 4 })
      ),
      candidate({ playerId: 10, kind: "advanced", level: 17 }),
      candidate({ playerId: 11, kind: "formation", level: 4 })
    ]);

    expect(result.summary).toMatchObject({ promotions: 1, removals: 1, recommendedChanges: 2 });
    expect(result.replacements[0]).toMatchObject({
      promotePlayerId: 11,
      removePlayerId: 10
    });
  });

  it("uses the advanced-versus-formation difference rather than potential alone", () => {
    const result = optimize([candidate({ playerId: 1 })]);
    const evaluation = result.recommendations[0]!.evaluation;

    expect(evaluation.marginalTrainingPoints).toBe(
      evaluation.expectedAdvancedTrainingPoints! - evaluation.expectedFormationTrainingPoints!
    );
    expect(evaluation.advancedScore).toBeGreaterThan(0);
  });

  it("does not make aggressive changes for low-confidence candidates", () => {
    const result = optimize([
      candidate({ playerId: 1, kind: "advanced", level: 17, historyWeeks: 1 }),
      candidate({ playerId: 2, kind: "formation", level: 4, historyWeeks: 1 })
    ]);

    expect(result.replacements).toHaveLength(0);
    expect(result.recommendations.every((recommendation) => recommendation.status === "hold")).toBe(
      true
    );
  });

  it("holds an invalid current training kind instead of ranking it", () => {
    const invalid = candidate({ playerId: 1 });
    invalid.currentTraining.kind = "missing";
    const result = optimize([invalid, candidate({ playerId: 2 })]);

    expect(result.ranking.map((entry) => entry.playerId)).toEqual([2]);
    expect(result.recommendations.find((item) => item.playerId === 1)?.status).toBe("hold");
  });

  it("excludes a skill that is not trainable for the observed position", () => {
    const invalid = candidate({ playerId: 1, skill: "keeper" });
    invalid.player.position = "defender";
    const result = optimize([invalid, candidate({ playerId: 2 })]);

    expect(result.ranking.map((entry) => entry.playerId)).toEqual([2]);
    expect(result.recommendations.find((item) => item.playerId === 1)?.status).toBe("hold");
  });
});

describe("advanced slots with a club plan", () => {
  const plan = { quotas: { "defender:sportive": 1, "forward:sportive": 1 }, maximumAge: 25 };
  const inGroup = (slotGroup: string, input: Parameters<typeof candidate>[0]) => ({
    ...candidate(input),
    slotGroup
  });

  it("fills an open quota but never exceeds it", () => {
    const result = optimizeAdvancedTrainingSlots(
      [
        inGroup("defender:sportive", { playerId: 1 }),
        inGroup("defender:sportive", { playerId: 2 }),
        inGroup("forward:sportive", { playerId: 3 }),
        inGroup("midfielder:sportive", { playerId: 4 })
      ],
      1201,
      plan
    );

    expect(result.recommendedAdvancedPlayerIds).toHaveLength(2);
    expect(result.recommendedAdvancedPlayerIds).toContain(3);
    expect(result.recommendedAdvancedPlayerIds).not.toContain(4);
  });

  it("gives the place of a 25-year-old to a planned candidate", () => {
    const veterans = Array.from({ length: 10 }, (_, index) =>
      inGroup("defender:sportive", { playerId: index + 1, kind: "advanced", age: 25 })
    );
    const withoutCandidate = optimizeAdvancedTrainingSlots(veterans, 1201, plan);
    const withCandidate = optimizeAdvancedTrainingSlots(
      [...veterans, inGroup("forward:sportive", { playerId: 11, age: 18 })],
      1201,
      plan
    );

    expect(withoutCandidate.recommendedAdvancedPlayerIds).toHaveLength(10);
    expect(withCandidate.recommendedAdvancedPlayerIds).toHaveLength(10);
    expect(withCandidate.recommendedAdvancedPlayerIds).toContain(11);
  });

  it("never promotes a player who already reached the age limit", () => {
    const result = optimizeAdvancedTrainingSlots(
      [inGroup("defender:sportive", { playerId: 1, age: 25 })],
      1201,
      plan
    );

    expect(result.recommendedAdvancedPlayerIds).toEqual([]);
  });
});
