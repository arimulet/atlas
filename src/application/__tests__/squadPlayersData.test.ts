import { afterEach, describe, expect, it, vi } from "vitest";
import { MongoClubRepository, MongoPlayerRepository, MongoSnapshotRepository, MongoTrainingWeekRepository } from "@atlas/database";
import { getSquadPlayersData, getTrainingPageData, invalidateTrainingCache } from "../training/index.js";

describe("squad players data", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    invalidateTrainingCache();
  });

  it("includes the latest snapshot wage in training data", async () => {
    vi.spyOn(MongoClubRepository.prototype, "findById").mockResolvedValue({ clubId: 1, training: null } as never);
    vi.spyOn(MongoSnapshotRepository.prototype, "findLatestNByClub").mockResolvedValue([
      { id: "snapshot", snapshotDate: new Date("2026-01-01"), players: [
        { id: "player", playerId: 1, name: "Player", age: 20, value: 500000, wage: 12345, training: { position: 1, advanced: false } }
      ] } as never
    ]);
    vi.spyOn(MongoTrainingWeekRepository.prototype, "listByClub").mockResolvedValue([]);
    vi.spyOn(MongoPlayerRepository.prototype, "listByClub").mockResolvedValue([]);

    const data = await getTrainingPageData("club");
    expect(data.players[0]).toMatchObject({ playerId: 1, wage: 12345 });
  });

  it("shares reads across training and development and invalidates after updates", async () => {
    const club = { id: "club", clubId: 1, training: null, settings: { preferences: [] }, week: null };
    const findClub = vi.spyOn(MongoClubRepository.prototype, "findById").mockResolvedValue(club as never);
    const snapshots = vi.spyOn(MongoSnapshotRepository.prototype, "listByClub").mockResolvedValue([]);
    const history = vi.spyOn(MongoTrainingWeekRepository.prototype, "listByClub").mockResolvedValue([]);
    const players = vi.spyOn(MongoPlayerRepository.prototype, "listByClub").mockResolvedValue([]);

    const [first, concurrent] = await Promise.all([getSquadPlayersData("club"), getSquadPlayersData("club")]);
    expect(first).toEqual(concurrent);
    expect(first.training.players).toEqual([]);
    expect(first.development.trainingRecommendations).toEqual([]);
    await getSquadPlayersData("club");
    expect(findClub).toHaveBeenCalledTimes(1);
    expect(snapshots).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(1);
    expect(players).toHaveBeenCalledTimes(1);

    invalidateTrainingCache("club");
    await getSquadPlayersData("club");
    expect(snapshots).toHaveBeenCalledTimes(2);
  });
});
