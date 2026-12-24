import { describe, expect, it } from "vitest";
import {
  assessSquadPlanLevel,
  assessSquadRole,
  buildElitePlan,
  CORE_SKILL_MINIMUMS,
  DEVELOPMENT_PROFILE_ORDER,
  ELITE_SKILL_MINIMUMS,
  generatePlayerTrainingPath,
  PlayerDevelopmentPlanner,
  suggestDevelopmentProfile,
  type DevelopmentProfile,
  type ElitePlanPlayer
} from "../index.js";

function skillsFor(minimums: Partial<Record<string, number>>): Record<string, number> {
  const skills: Record<string, number> = { stamina: 11 };
  for (const [skill, level] of Object.entries(minimums)) skills[skill] = level ?? 0;
  return skills;
}

function planPlayer(
  playerId: number,
  profile: DevelopmentProfile,
  overrides: Partial<ElitePlanPlayer> = {}
): ElitePlanPlayer {
  return {
    playerId,
    playerName: `P${playerId}`,
    age: 20,
    profile,
    planLevel: "below_core",
    ...overrides
  };
}

describe("squad standards by position", () => {
  it.each(DEVELOPMENT_PROFILE_ORDER)("accepts the exact Core minimums of a %s", (profile) => {
    const player = {
      playerId: 1,
      age: 24,
      profile,
      skills: skillsFor(CORE_SKILL_MINIMUMS[profile])
    };

    expect(assessSquadRole(player).role).toBe("core");
    expect(assessSquadPlanLevel(player, profile)).toBe("core");
  });

  it.each(DEVELOPMENT_PROFILE_ORDER)("rejects a %s one level below a Core minimum", (profile) => {
    for (const [skill, level] of Object.entries(CORE_SKILL_MINIMUMS[profile])) {
      const skills = { ...skillsFor(CORE_SKILL_MINIMUMS[profile]), [skill]: level - 1 };
      const player = { playerId: 1, age: 24, profile, skills };

      expect(assessSquadRole(player).role).not.toBe("core");
      expect(assessSquadPlanLevel(player, profile)).toBe("below_core");
    }
  });

  it.each(DEVELOPMENT_PROFILE_ORDER)("recognizes a complete elite %s", (profile) => {
    const player = {
      playerId: 1,
      age: 24,
      profile,
      skills: skillsFor(ELITE_SKILL_MINIMUMS[profile])
    };

    expect(assessSquadPlanLevel(player, profile)).toBe("elite");
  });
});

describe("winger detection", () => {
  const suggest = (skills: Record<string, number>) =>
    suggestDevelopmentProfile({ playerId: 1, formation: "MID", skills }).profile;

  it("separates wingers from central midfielders by skill shape", () => {
    expect(suggest({ pace: 15, technique: 15, passing: 14, playmaker: 11, striker: 4 })).toBe(
      "winger"
    );
    expect(suggest({ pace: 14, technique: 13, passing: 15, playmaker: 15, striker: 4 })).toBe(
      "midfielder"
    );
  });
});

describe("training order", () => {
  it("reaches every Core minimum before training beyond them", () => {
    const player = {
      playerId: 1,
      age: 18,
      formation: "DEF" as const,
      skills: { pace: 14, defender: 14, technique: 8, passing: 7, playmaker: 6, stamina: 8 }
    };
    const { target } = new PlayerDevelopmentPlanner().createPlan(player, { profile: "defender" });
    const { steps } = generatePlayerTrainingPath({ player, target });

    expect(
      steps
        .slice(0, 6)
        .map(({ skill }) => skill)
        .sort()
    ).toEqual(["defender", "defender", "defender", "pace", "pace", "pace"]);
    expect(steps[6]?.skill).toBe("defender");
  });
});

describe("elite plan", () => {
  it("targets sixteen first-team players and ten advanced places", () => {
    const plan = buildElitePlan([]);

    expect(plan.totals).toEqual({ target: 16, core: 0, elite: 0 });
    expect(plan.slots.reduce((total, slot) => total + slot.quota, 0)).toBe(10);
  });

  it("does not let a surplus in one line hide a gap in another", () => {
    const goalkeepers = [1, 2, 3].map((id) => planPlayer(id, "goalkeeper", { planLevel: "elite" }));

    expect(buildElitePlan(goalkeepers).totals).toMatchObject({ core: 1, elite: 1 });
  });

  it("splits elite and financial projects", () => {
    const training = { kind: "advanced" as const };
    const plan = buildElitePlan([
      planPlayer(1, "midfielder", { training }),
      planPlayer(2, "midfielder", { training, configuredDevelopmentObjective: "financial" }),
      planPlayer(3, "midfielder", { training: { kind: "formation" } })
    ]);
    const idsOf = (objective: string) =>
      plan.slots.find((slot) => slot.profile === "midfielder" && slot.objective === objective)
        ?.playerIds;

    expect(idsOf("sportive")).toEqual([1]);
    expect(idsOf("financial")).toEqual([2]);
  });

  it("asks for the decisions of the plan", () => {
    const training = { kind: "advanced" as const };
    const plan = buildElitePlan([
      planPlayer(1, "defender", { training, age: 25 }),
      planPlayer(2, "defender", { training, age: 22, skills: { defender: 18, pace: 17 } }),
      planPlayer(3, "defender", { training, age: 21, skills: { defender: 15, pace: 15 } }),
      planPlayer(4, "defender", { training, age: 20, skills: { defender: 12, pace: 12 } }),
      planPlayer(5, "forward", { training, age: 22, configuredDevelopmentObjective: "financial" })
    ]);

    expect(plan.reviews.map(({ playerId, type }) => [playerId, type])).toEqual([
      [1, "move_to_formation"],
      [2, "advanced_cycle_complete"],
      [3, "formal_review"]
    ]);
  });

  it("does not count the starting goalkeeper as the successor", () => {
    const starter = planPlayer(1, "goalkeeper", {
      planLevel: "elite",
      skills: { keeper: 18, pace: 16 }
    });
    const successor = planPlayer(2, "goalkeeper", { skills: { keeper: 16, pace: 15 } });

    expect(buildElitePlan([starter]).goalkeeperSuccessorIds).toEqual([]);
    expect(buildElitePlan([starter, successor]).goalkeeperSuccessorIds).toEqual([2]);
  });
});
