import { describe, expect, it } from "vitest";
import { createTrainingHistory, createTrainingWeek } from "@atlas/domain";
import type { PersistedPlayerSnapshot } from "@atlas/database";
import { planSquadSharedTraining } from "./shared-training";

const LAST_WEEK_OF_SEASON = 1235;

function mockSnapshotPlayer(
  playerId: number,
  overrides: Partial<PersistedPlayerSnapshot> = {}
): PersistedPlayerSnapshot {
  return {
    id: `mock-${playerId}`,
    playerId,
    name: `Mock ${playerId}`,
    age: 20,
    wage: 0,
    value: 0,
    training: { position: 2, advanced: true },
    form: null,
    availabilityStatus: null,
    observedPosition: null,
    skills: {
      stamina: 5,
      pace: 14,
      technique: 12,
      passing: 14,
      keeper: 0,
      defender: 4,
      playmaker: 14,
      striker: 8
    },
    ...overrides
  };
}

function mockHistory(playerId: number, gameWeek: number) {
  return createTrainingHistory(playerId, [
    createTrainingWeek({
      playerId,
      gameWeek,
      seasonWeek: 13,
      date: new Date("2027-03-18T00:00:00.000Z"),
      type: "passing",
      kind: "advanced",
      intensity: 100,
      age: 20,
      skills: { passing: 14 },
      skillsChange: { up: 0, down: 0 }
    })
  ]);
}

describe("planSquadSharedTraining", () => {
  it("does not add a year when the snapshot already shows the new season", () => {
    const planned = planSquadSharedTraining({
      players: [mockSnapshotPlayer(1, { age: 24 })],
      histories: new Map([[1, mockHistory(1, LAST_WEEK_OF_SEASON)]]),
      overrides: new Map(),
      snapshotGameWeek: LAST_WEEK_OF_SEASON + 1
    }).get(1)!;

    expect(planned.sessions[0]).toMatchObject({ age: 24, canTrainAdvanced: true });
    expect(planned.sessions[13]).toMatchObject({ age: 25, canTrainAdvanced: false });
    expect(planned.formationFromAge).toBe(25);
  });

  it("uses the project of the player and leaves goalkeepers out", () => {
    const planned = planSquadSharedTraining({
      players: [
        mockSnapshotPlayer(1),
        mockSnapshotPlayer(2, { training: { position: 1, advanced: true } }),
        mockSnapshotPlayer(3, { training: { position: 0, advanced: true } })
      ],
      histories: new Map(),
      overrides: new Map([
        [2, { profile: "forward" }],
        [3, { profile: "goalkeeper" }]
      ]),
      snapshotGameWeek: LAST_WEEK_OF_SEASON
    });

    expect(planned.get(2)!.sessions.map((session) => session.skill)).toContain("striker");
    expect(planned.has(3)).toBe(false);
  });
});
