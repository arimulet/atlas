import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MongoClubRepository,
  MongoPlayerRepository,
  MongoSnapshotRepository,
  MongoTrainingWeekRepository
} from "@atlas/database";
import { invalidateSquadAssessmentCache } from "../squadPlanning/index.js";
import {
  getPlayerTrainingRecommendation,
  getSquadPlayersData,
  invalidateTrainingCache
} from "../training/index.js";

const SKILLS = {
  stamina: 8, pace: 9, technique: 8, passing: 7, keeper: 1, defender: 9, playmaker: 12, striker: 4
};

function trainingReport(playerId: number, gameWeek: number) {
  return {
    playerId,
    gameWeek,
    season: null,
    seasonWeek: 1,
    date: "2026-01-01",
    type: "stamina",
    kind: "advanced",
    intensity: 100,
    age: 20,
    skills: { ...SKILLS, defending: 9, playmaking: 12 },
    skillsChange: { up: 0, down: 0 }
  };
}

function mockClub(reports: ReturnType<typeof trainingReport>[]) {
  const playerIds = [7, 8];
  const snapshot = {
    id: "snapshot",
    clubId: 1,
    gameWeek: 1210,
    snapshotDate: new Date("2026-01-01"),
    players: playerIds.map((playerId) => ({
      id: `snapshot-${playerId}`,
      playerId,
      name: `Player ${playerId}`,
      age: 20,
      value: 1000,
      wage: 100,
      skills: SKILLS,
      training: { position: 2, advanced: true }
    }))
  };
  const persisted = playerIds.map((playerId) => ({
    id: `player-${playerId}`, playerId, clubId: 1, name: `Player ${playerId}`, position: "MID"
  }));
  vi.spyOn(MongoClubRepository.prototype, "findById").mockResolvedValue({
    id: "club", clubId: 1, week: null, settings: { preferences: [] },
    training: { GK: 2, DEF: 6, MID: 1, ATT: 7 }
  } as never);
  vi.spyOn(MongoSnapshotRepository.prototype, "listByClub").mockResolvedValue([snapshot] as never);
  vi.spyOn(MongoSnapshotRepository.prototype, "findLatestNByPlayer").mockImplementation(
    async (_clubId, playerId) => [
      { ...snapshot, players: snapshot.players.filter((player) => player.playerId === playerId) }
    ] as never
  );
  vi.spyOn(MongoTrainingWeekRepository.prototype, "listByClub").mockResolvedValue(reports as never);
  vi.spyOn(MongoPlayerRepository.prototype, "listByClub").mockResolvedValue(persisted as never);
  vi.spyOn(MongoPlayerRepository.prototype, "findByPlayerId").mockImplementation(
    async ({ playerId }) => (persisted.find((player) => player.playerId === playerId) ?? null) as never
  );
}

describe("player training recommendation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    invalidateTrainingCache();
    invalidateSquadAssessmentCache();
  });

  it("matches the recommendation of the squad table", async () => {
    mockClub([7, 8].flatMap((id) => [trainingReport(id, 1209), trainingReport(id, 1210)]));

    const squad = await getSquadPlayersData("club");
    const expected = squad.development.trainingRecommendations?.find((item) => item.playerId === 7);
    const recommendation = await getPlayerTrainingRecommendation("club", 7);

    expect(recommendation?.status).toBe("switch_skill");
    expect(recommendation).toEqual(expected);
  });

  it("returns null without a report for the latest week of the club", async () => {
    mockClub([trainingReport(7, 1209), trainingReport(8, 1210)]);

    const squad = await getSquadPlayersData("club");

    expect(squad.development.trainingRecommendations?.map((item) => item.playerId)).toEqual([8]);
    expect(await getPlayerTrainingRecommendation("club", 7)).toBeNull();
  });

  it("returns null when the club has no training reports", async () => {
    mockClub([]);

    expect(await getPlayerTrainingRecommendation("club", 7)).toBeNull();
  });
});
