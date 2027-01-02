import { describe, expect, it } from "vitest";
import { assessClubFinancialPosition, type FinancialPositionContext } from "../index.js";
import { inferPositionFromSkills, simulatePlayerAcquisition } from "../acquisition-simulator.js";
import type { SquadDepthAnalysis } from "../../squadPlanning/depth-types.js";
import type { SquadPlanningRecommendations } from "../../squadPlanning/recommendation-types.js";

function mockFinancialAssessment() {
  const context: FinancialPositionContext = {
    club: { budget: 10_000_000, currency: "ARS" },
    players: [
      { playerId: 1, wage: 100_000, squadRole: "core" },
      { playerId: 2, wage: 80_000, squadRole: "developing" }
    ],
    trainers: [{ trainerId: 10, salary: 20_000, active: true, contracted: true }],
    squadMarketValue: {
      players: [],
      ranking: [],
      totalEstimatedValue: 20_000_000,
      averageEstimatedValue: 10_000_000,
      medianEstimatedValue: 10_000_000,
      mostValuablePlayerIds: []
    },
    squadPlayerCount: 2
  };

  return assessClubFinancialPosition(context);
}

function mockSquadDepth(): SquadDepthAnalysis {
  const dummySnapshot = {
    availablePlayers: 1,
    strongOptions: 1,
    developingOptions: 0,
    prospects: 0,
    playerIds: [1],
    depthScore: 50
  };

  return {
    profiles: [
      {
        profile: "midfielder",
        requirement: {
          profile: "midfielder",
          minimum: 3,
          ideal: 4
        },
        current: dummySnapshot,
        nextSeason: dummySnapshot,
        mediumTerm: dummySnapshot,
        status: "critical",
        confidence: "high",
        dependencyRisk: null,
        reasons: [],
        succession: {
          successionRequired: true,
          outgoingPlayers: [],
          successorCandidates: [],
          coverageStatus: "missing"
        }
      },
      {
        profile: "defender",
        requirement: {
          profile: "defender",
          minimum: 3,
          ideal: 4
        },
        current: { ...dummySnapshot, availablePlayers: 6 },
        nextSeason: { ...dummySnapshot, availablePlayers: 6 },
        mediumTerm: { ...dummySnapshot, availablePlayers: 6 },
        status: "overstocked",
        confidence: "high",
        dependencyRisk: null,
        reasons: [],
        succession: {
          successionRequired: false,
          outgoingPlayers: [],
          successorCandidates: [],
          coverageStatus: "covered"
        }
      }
    ],
    summary: {
      criticalProfiles: 1,
      thinProfiles: 0,
      balancedProfiles: 0,
      deepProfiles: 0,
      overstockedProfiles: 1,
      missingSuccessions: 1,
      dependencyRisks: 0
    }
  };
}

function mockSquadPlanning(): SquadPlanningRecommendations {
  return {
    recommendations: [],
    conflicts: [],
    summary: {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      profilesNeedingExternalHelp: 0,
      profilesWithInternalSolutions: 0,
      profilesOverstocked: 0
    }
  };
}

describe("simulatePlayerAcquisition", () => {
  it("caps stamina at 11 while preserving higher levels in other skills", () => {
    const context = {
      financialAssessment: mockFinancialAssessment(),
      squadDepth: mockSquadDepth(),
      squadPlanning: mockSquadPlanning()
    };
    const skills = { stamina: 18, pace: 17, technique: 14, passing: 13, defender: 15 };
    const result = simulatePlayerAcquisition(context, { age: 18, position: "DEF", skills });

    expect(result.input.skills.stamina).toBe(11);
    expect(result.input.skills.pace).toBe(17);
    expect(result.development?.gaps.find((gap) => gap.skill === "stamina")?.current).toBe(11);
    expect(skills.stamina).toBe(18);
  });
  it("uses the target position for development and squad training without changing the player or price", () => {
    const context = {
      financialAssessment: mockFinancialAssessment(),
      squadDepth: mockSquadDepth(),
      squadPlanning: mockSquadPlanning(),
      trainingConfiguration: { MID: 3, ATT: 7 },
      activeAdvancedTraineeCount: 0
    };
    const input = {
      age: 18, position: "MID", weeklyWage: 5000,
      skills: { stamina: 8, pace: 9, technique: 9, passing: 6, keeper: 1, defender: 4, playmaker: 10, striker: 9 }
    };
    const original = simulatePlayerAcquisition(context, input);
    const forward = simulatePlayerAcquisition(context, { ...input, targetPosition: "ATT", targetLevels: { passing: 8 } });

    expect(original.squadFit.targetProfile).toBe("midfielder");
    expect(forward.squadFit.targetProfile).toBe("forward");
    expect(forward.training.trainedSkillName).not.toBe(original.training.trainedSkillName);
    expect(forward.input.position).toBe("MID");
    expect(forward.input.skills).toEqual(input.skills);
    expect(forward.financial).toEqual(original.financial);
    for (const scenario of ["high", "normal", "low"] as const) {
      const gaps = forward.talentScenarios[scenario].development?.gaps ?? [];
      expect(gaps.find((gap) => gap.skill === "striker")?.priority).toBe("primary");
      expect(gaps.find((gap) => gap.skill === "passing")?.target).toBe(8);
      expect(gaps.some((gap) => gap.skill === "playmaker")).toBe(false);
    }
  });
  it("applies custom targets to every talent scenario without changing purchase costs", () => {
    const context = {
      financialAssessment: mockFinancialAssessment(),
      squadDepth: mockSquadDepth(),
      squadPlanning: mockSquadPlanning(),
      trainingConfiguration: { ATT: 7 },
      activeAdvancedTraineeCount: 0
    };
    const input = {
      amount: 200_000,
      weeklyWage: 5_000,
      age: 18,
      position: "ATT",
      skills: { stamina: 8, pace: 9, technique: 9, passing: 4, striker: 9 }
    };

    const initial = simulatePlayerAcquisition(context, input);
    const adjusted = simulatePlayerAcquisition(context, { ...input, targetLevels: { passing: 6 } });
    const restored = simulatePlayerAcquisition(context, { ...input, targetLevels: {} });

    for (const scenario of ["high", "normal", "low"] as const) {
      const plan = adjusted.talentScenarios[scenario].development;
      expect(plan?.gaps.find((gap) => gap.skill === "passing")?.target).toBe(6);
      expect(plan?.steps.every((step) => step.skill !== "passing" || step.level <= 6)).toBe(true);
      expect(restored.talentScenarios[scenario]).toEqual(initial.talentScenarios[scenario]);
      expect(adjusted.talentScenarios[scenario].roi?.totalCostSeason2).toBe(
        initial.talentScenarios[scenario].roi?.totalCostSeason2
      );
    }
    expect(adjusted.financial.amount).toBe(initial.financial.amount);
    expect(adjusted.financial.weeklyWage).toBe(initial.financial.weeklyWage);
  });

  it("uses ten advanced slots and the Sokker season length", () => {
    const context = {
      financialAssessment: mockFinancialAssessment(),
      squadDepth: mockSquadDepth(),
      squadPlanning: mockSquadPlanning(),
      trainingConfiguration: { MID: 3 },
      activeAdvancedTraineeCount: 9
    };
    const input = {
      amount: 200_000,
      weeklyWage: 5_000,
      age: 19,
      position: "MID",
      skills: { playmaker: 10, passing: 10, technique: 10, pace: 10, stamina: 10 }
    };

    const available = simulatePlayerAcquisition(context, input);
    const full = simulatePlayerAcquisition({ ...context, activeAdvancedTraineeCount: 10 }, input);

    expect(available.training.hasAdvancedSlotAvailable).toBe(true);
    expect(full.training.hasAdvancedSlotAvailable).toBe(false);
    expect(available.roi?.totalCostSeason2).toBe(200_000 + 5_000 * 26);
    expect(available.talentScenarios.normal.development).toEqual(available.development);
    expect(available.talentScenarios.normal.roi).toEqual(available.roi);
    expect(available.talentScenarios.high.development?.steps.at(-1)?.week).toBeLessThan(
      available.talentScenarios.low.development?.steps.at(-1)?.week ?? 0
    );
    expect(full.talentScenarios).toEqual(available.talentScenarios);
  });

  it("incorporates additional weekly payroll and updates payroll coverage", () => {
    const assessment = mockFinancialAssessment();
    const result = simulatePlayerAcquisition(
      {
        financialAssessment: assessment,
        squadDepth: mockSquadDepth(),
        squadPlanning: mockSquadPlanning()
      },
      {
        amount: 1_000_000,
        weeklyWage: 50_000,
        age: 24,
        position: "DEF"
      }
    );

    // Initial total weekly: 100k + 80k + 20k = 200k.
    expect(result.financial.currentWeeklyPayroll).toBe(200_000);
    // With 50k added: 250k.
    expect(result.financial.projectedWeeklyPayroll).toBe(250_000);
    // Post investment cash: 10M - 1M = 9M.
    expect(result.financial.postInvestmentCash).toBe(9_000_000);
    // Coverage with new payroll: 9M / 250k = 36 weeks.
    expect(result.financial.postInvestmentPayrollCoverageWeeks).toBeCloseTo(36, 1);
    expect(result.financial.safety).toBe("acceptable");
  });

  it("exposes the cash shortfall when the fee exceeds current cash", () => {
    const assessment = mockFinancialAssessment();
    const result = simulatePlayerAcquisition(
      {
        financialAssessment: assessment,
        squadDepth: mockSquadDepth(),
        squadPlanning: mockSquadPlanning()
      },
      {
        amount: 15_000_000,
        weeklyWage: 50_000,
        age: 24,
        position: "DEF"
      }
    );

    expect(result.financial.postInvestmentCash).toBe(-5_000_000);
    expect(result.financial.safety).toBe("unsafe");
  });

  it("detects high need when position is in critical depth deficit", () => {
    const assessment = mockFinancialAssessment();
    const result = simulatePlayerAcquisition(
      {
        financialAssessment: assessment,
        squadDepth: mockSquadDepth(),
        squadPlanning: mockSquadPlanning()
      },
      {
        amount: 500_000,
        position: "MID",
        age: 26,
        skills: { playmaker: 11, passing: 9, technique: 8 }
      }
    );

    expect(result.squadFit.fitVerdict).toBe("high_need");
    expect(result.squadFit.profileStatus).toBe("critical");
    expect(result.squadFit.headline).toContain("Priority reinforcement");
  });

  it("detects overstocked risk when position already has excess players", () => {
    const assessment = mockFinancialAssessment();
    const result = simulatePlayerAcquisition(
      {
        financialAssessment: assessment,
        squadDepth: mockSquadDepth(),
        squadPlanning: mockSquadPlanning()
      },
      {
        amount: 500_000,
        position: "DEF",
        age: 27,
        skills: { defender: 8 }
      }
    );

    expect(result.squadFit.fitVerdict).toBe("overstocked_risk");
    expect(result.squadFit.profileStatus).toBe("overstocked");
    expect(result.squadFit.headline).toContain("Overstocking");
  });

  it("projects future ROI for youth players (<= 21 years)", () => {
    const assessment = mockFinancialAssessment();
    const result = simulatePlayerAcquisition(
      {
        financialAssessment: assessment,
        squadDepth: mockSquadDepth(),
        squadPlanning: mockSquadPlanning(),
        trainingConfiguration: { MID: 3 }, // Training priority 3 = Playmaking
        activeAdvancedTraineeCount: 1 // 1 slot used -> 1 slot available
      },
      {
        amount: 200_000,
        weeklyWage: 5_000,
        age: 17,
        position: "MID",
        skills: { playmaker: 8, passing: 6, technique: 6, pace: 7, stamina: 7 }
      }
    );

    expect(result.roi).not.toBeNull();
    expect(result.roi?.isYouthProjectable).toBe(true);
    expect(result.roi?.projectedValueSeason1).not.toBeNull();
    expect(result.roi?.totalCostSeason1).toBe(200_000 + 5_000 * 13);
    expect(result.training.isCompatibleWithClubTraining).toBe(true);
    expect(result.training.trainedSkillName).toBe("Playmaking");
    expect(result.training.hasAdvancedSlotAvailable).toBe(true);
  });

  it("automatically derives purchase fee from market transfers and estimates wage when not provided", () => {
    const assessment = mockFinancialAssessment();
    const mockTransfers = [
      {
        transferId: "t-1",
        playerId: 101,
        name: "Comparable Midfielder",
        age: 18,
        transferDate: new Date(),
        gameWeek: 100,
        season: 25,
        week: 4,
        salePrice: 850_000,
        skills: { playmaker: 8, passing: 6, technique: 6, pace: 7, stamina: 7 },
        developmentProfile: "midfielder" as const,
        source: "imported" as const
      }
    ];

    const result = simulatePlayerAcquisition(
      {
        financialAssessment: assessment,
        squadDepth: mockSquadDepth(),
        squadPlanning: mockSquadPlanning(),
        marketTransfers: mockTransfers
      },
      {
        position: "MID",
        age: 18,
        skills: { playmaker: 8, passing: 6, technique: 6, pace: 7, stamina: 7 }
      }
    );

    // Purchase fee must be automatically resolved from market transfers
    expect(result.financial.amount).toBeGreaterThan(0);
    expect(result.financial.marketPriceSource).toMatch(
      /market_comparables|market_calibration|fundamental_valuation/
    );
    // Weekly wage must be automatically estimated
    expect(result.financial.weeklyWage).toBeGreaterThan(0);
    expect(result.financial.isWageEstimated).toBe(true);
    // Post investment cash must be reduced by the derived amount
    expect(result.financial.postInvestmentCash).toBe(10_000_000 - result.financial.amount);
    // Projected weekly payroll must be 200k + derived wage
    expect(result.financial.projectedWeeklyPayroll).toBe(200_000 + result.financial.weeklyWage);
  });
});

describe("excluded skills", () => {
  const skills = {
    stamina: 8, pace: 8, technique: 8, passing: 8, keeper: 1, defender: 8, playmaker: 3, striker: 9
  };
  const transfers = [8, 8, 9].map((defender, index) => ({
    transferId: `t-${index}`,
    playerId: 100 + index,
    age: 18,
    transferDate: new Date("2026-12-20T00:00:00Z"),
    salePrice: 800_000 + index * 50_000,
    skills: { ...skills, defender, technique: 2, striker: 2 },
    developmentProfile: "defender" as const,
    source: "imported" as const
  }));
  const context = {
    financialAssessment: mockFinancialAssessment(),
    squadDepth: mockSquadDepth(),
    squadPlanning: mockSquadPlanning(),
    marketTransfers: transfers
  };

  it("stops an excluded skill from deciding the position", () => {
    const considered = simulatePlayerAcquisition(context, { age: 18, skills });
    const excluded = simulatePlayerAcquisition(context, {
      age: 18, skills, excludedSkills: ["striker"]
    });

    expect(considered.input.position).toBe("ATT");
    expect(excluded.input.position).toBe("DEF");
  });

  it("finds and prices comparables regardless of the level of the excluded skill", () => {
    const simulate = (technique: number, excludedSkills: "technique"[]) =>
      simulatePlayerAcquisition(context, {
        age: 18, position: "DEF", skills: { ...skills, technique }, excludedSkills
      });

    const considered = simulate(8, []);
    const excluded = simulate(8, ["technique"]);

    expect(considered.financial.comparableCount).toBe(0);
    expect(excluded.financial.comparableCount).toBe(3);
    expect(excluded.financial.amount).toBeGreaterThanOrEqual(700_000);
    expect(simulate(17, ["technique"]).financial).toEqual(excluded.financial);
  });

  it("returns the sales behind the fee and the skills that were compared", () => {
    const { financial } = simulatePlayerAcquisition(context, {
      age: 18, position: "DEF", skills, excludedSkills: ["technique"]
    });

    expect(financial.comparables).toHaveLength(financial.comparableCount);
    expect(financial.comparedSkills).toEqual(["defender", "pace", "passing"]);
  });

  it("keeps the excluded skill in the training plan", () => {
    const result = simulatePlayerAcquisition(context, {
      age: 18, position: "DEF", skills, excludedSkills: ["technique"]
    });

    expect(result.input.skills.technique).toBe(8);
    expect(result.development?.gaps.some((gap) => gap.skill === "technique")).toBe(true);
  });

  it("ignores the excluded skill when ranking the player against the squad", () => {
    const squadPlayers = [
      { playerId: 1, profile: "defender", skills: { ...skills, technique: 17 } }
    ] as unknown as NonNullable<
      Parameters<typeof simulatePlayerAcquisition>[0]["squadPlayers"]
    >;
    const simulate = (excludedSkills: "technique"[]) =>
      simulatePlayerAcquisition(
        { ...context, squadPlayers },
        { age: 18, position: "DEF", skills, excludedSkills }
      ).squadFit.projectedHierarchy;

    expect(simulate([])).not.toBe("starter");
    expect(simulate(["technique"])).toBe("starter");
  });
});

describe("inferPositionFromSkills", () => {
  it("ignores excluded skills and never returns their position", () => {
    const skills = { pace: 17, technique: 8, passing: 8, keeper: 1, defender: 2, playmaker: 2, striker: 9 };

    expect(inferPositionFromSkills(skills, ["striker"])).toBe("DEF");
    expect(inferPositionFromSkills(skills, ["striker", "defender"])).toBe("MID");
    expect(inferPositionFromSkills(skills, ["defender", "playmaker", "striker"])).toBe("GK");
    expect(inferPositionFromSkills({ defender: 0, striker: 0 }, ["playmaker"])).toBe("DEF");
  });

  it("infers GK when keeper skill is dominant and >= 4", () => {
    expect(inferPositionFromSkills({ keeper: 10, defender: 1, playmaker: 1, striker: 1 })).toBe(
      "GK"
    );
  });

  it("infers DEF when defending is dominant", () => {
    expect(
      inferPositionFromSkills({
        keeper: 1,
        defender: 12,
        playmaker: 6,
        striker: 4,
        pace: 8,
        passing: 8
      })
    ).toBe("DEF");
  });

  it("infers MID when playmaker is dominant", () => {
    expect(
      inferPositionFromSkills({ keeper: 1, defender: 6, playmaker: 12, striker: 4, passing: 8 })
    ).toBe("MID");
  });

  it("infers ATT when striker is dominant", () => {
    expect(
      inferPositionFromSkills({ keeper: 1, defender: 4, playmaker: 6, striker: 12, pace: 10 })
    ).toBe("ATT");
  });

  it("defaults to MID when outfield skills are balanced and keeper is low", () => {
    expect(
      inferPositionFromSkills({
        stamina: 8,
        pace: 8,
        technique: 8,
        passing: 8,
        keeper: 1,
        defender: 8,
        playmaker: 8,
        striker: 8
      })
    ).toBe("MID");
  });

  it("infers position correctly inside simulatePlayerAcquisition when input.position is omitted", () => {
    const assessment = mockFinancialAssessment();
    const result = simulatePlayerAcquisition(
      {
        financialAssessment: assessment,
        squadDepth: mockSquadDepth(),
        squadPlanning: mockSquadPlanning()
      },
      {
        age: 20,
        skills: {
          defender: 13,
          pace: 10,
          technique: 7,
          passing: 6,
          playmaker: 4,
          striker: 2,
          keeper: 1
        }
      }
    );

    expect(result.squadFit.targetProfile).toBe("defender");
    expect(result.input.position).toBe("DEF");
  });
});
