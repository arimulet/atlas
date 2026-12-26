import { describe, expect, it } from "vitest";
import { planSharedTraining } from "../plan-shared-training.js";
import type { SharedTrainingPlayerInput } from "../shared-training.types.js";

/** Game week 1223 is the first week of season 80. */
const FIRST_GAME_WEEK = 1223;
const LAST_GAME_WEEK = FIRST_GAME_WEEK + 12;

function mockPlayer(overrides: Partial<SharedTrainingPlayerInput> = {}): SharedTrainingPlayerInput {
  return {
    playerId: 1,
    age: 20,
    projectBlock: "MID",
    trainingBlock: "MID",
    isAdvanced: true,
    skills: {
      stamina: 5,
      pace: 14,
      technique: 12,
      passing: 14,
      keeper: 0,
      defender: 5,
      playmaker: 14,
      striker: 8
    },
    history: null,
    talentFactor: 1,
    ...overrides
  };
}

function plan(players: SharedTrainingPlayerInput[], lastTrainedGameWeek = FIRST_GAME_WEEK) {
  return planSharedTraining({ players, lastTrainedGameWeek });
}

const skillsOf = (sessions: ReturnType<typeof plan>, playerId: number) =>
  sessions.get(playerId)!.map((session) => session.skill);

describe("planSharedTraining", () => {
  it("gives every player of a formation the same skill each week", () => {
    const sessions = plan([
      mockPlayer({ playerId: 1 }),
      mockPlayer({ playerId: 2, age: 18, skills: { ...mockPlayer().skills, pace: 9 } })
    ]);

    expect(skillsOf(sessions, 1).length).toBeGreaterThan(12);
    expect(skillsOf(sessions, 1)).toEqual(skillsOf(sessions, 2));
  });

  it("follows the temporary formation and returns when a season starts", () => {
    const sessions = plan([
      mockPlayer({ playerId: 1, projectBlock: "DEF", trainingBlock: "DEF" }),
      mockPlayer({ playerId: 2, projectBlock: "ATT", trainingBlock: "ATT" }),
      mockPlayer({ playerId: 3, projectBlock: "ATT", trainingBlock: "DEF" })
    ]);

    const [defender, forward, temporary] = [1, 2, 3].map((id) => skillsOf(sessions, id));
    const weeksUntilNextSeason = LAST_GAME_WEEK - FIRST_GAME_WEEK;

    expect(temporary!.slice(0, weeksUntilNextSeason)).toEqual(
      defender!.slice(0, weeksUntilNextSeason)
    );
    expect(temporary!.at(-1)).toBe(forward!.at(-1));
    expect(temporary).toContain("striker");
  });

  it("stops advanced training in the season the player turns 25", () => {
    const sessions = plan([mockPlayer({ age: 24 })]).get(1)!;

    expect(sessions.slice(0, 12).every((session) => session.canTrainAdvanced)).toBe(true);
    expect(sessions[12]).toMatchObject({ age: 25, canTrainAdvanced: false });
  });

  it("counts the birthday from the first session after a finished season", () => {
    const sessions = plan([mockPlayer({ age: 23 })], LAST_GAME_WEEK).get(1)!;

    expect(sessions[0]).toMatchObject({ age: 24, canTrainAdvanced: true });
    expect(sessions[13]).toMatchObject({ age: 25, canTrainAdvanced: false });
  });

  it("needs fewer sessions when the talent is High", () => {
    const sessionsWith = (talentFactor: number) =>
      plan([mockPlayer({ talentFactor })]).get(1)!.length;

    expect(sessionsWith(0.8)).toBeLessThanOrEqual(sessionsWith(1));
    expect(sessionsWith(1)).toBeLessThan(sessionsWith(1.5));
  });

  it("never dedicates sessions to stamina and leaves finished groups without a plan", () => {
    const core = { ...mockPlayer().skills, pace: 17, technique: 14, passing: 17, playmaker: 17 };

    expect(skillsOf(plan([mockPlayer()]), 1)).not.toContain("stamina");
    expect(skillsOf(plan([mockPlayer({ skills: core })]), 1)).toEqual([]);
  });

  it("plans one shared skill per week for a formation with many advanced players", () => {
    const players = Array.from({ length: 8 }, (_, index) =>
      mockPlayer({ playerId: index + 1, age: 18 + (index % 5) })
    );
    const sessions = plan(players);

    expect(skillsOf(sessions, 1).length).toBeGreaterThan(12);
    expect(new Set(players.map(({ playerId }) => skillsOf(sessions, playerId).join())).size).toBe(
      1
    );
  });
});
