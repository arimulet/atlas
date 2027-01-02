import { afterEach, describe, expect, it, vi } from "vitest";
import { MongoClubRepository, MongoPlayerRepository, MongoSnapshotRepository, MongoTrainingWeekRepository } from "@atlas/database";
import { invalidateSquadAssessmentCache, saveSquadRoleAssignment } from "../squadPlanning/index.js";
import { getPlayerTrainingData, getSquadPlayersData, getTrainingPageData, invalidateTrainingCache } from "../training/index.js";

describe("squad players data", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    invalidateTrainingCache();
    invalidateSquadAssessmentCache();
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

  describe("value changes", () => {
    const buildSnapshot = (gameWeek: number, values: Record<number, number>) => ({
      id: `snapshot-${gameWeek}`,
      clubId: 1,
      gameWeek,
      snapshotDate: new Date(Date.UTC(2026, 0, gameWeek - 1220)),
      players: Object.entries(values).map(([playerId, value]) => ({
        id: `${gameWeek}-${playerId}`,
        playerId: Number(playerId),
        name: `Player ${playerId}`,
        age: 22,
        value,
        wage: 5000,
        skills: { stamina: 8, pace: 9, technique: 8, passing: 7, keeper: 1, defender: 9, playmaker: 6, striker: 4 },
        training: { position: 1, advanced: false }
      }))
    });

    const mockSnapshots = (snapshots: ReturnType<typeof buildSnapshot>[]) => {
      const club = { id: "club", clubId: 1, training: null, settings: { preferences: [] }, week: null };
      vi.spyOn(MongoClubRepository.prototype, "findById").mockResolvedValue(club as never);
      vi.spyOn(MongoSnapshotRepository.prototype, "listByClub").mockResolvedValue(snapshots as never);
      vi.spyOn(MongoSnapshotRepository.prototype, "findLatestNByClub").mockImplementation(
        async (_clubId, count) => snapshots.slice(-count) as never
      );
      vi.spyOn(MongoTrainingWeekRepository.prototype, "listByClub").mockResolvedValue([]);
      vi.spyOn(MongoTrainingWeekRepository.prototype, "listByPlayer").mockResolvedValue([]);
      vi.spyOn(MongoPlayerRepository.prototype, "listByClub").mockResolvedValue([]);
      vi.spyOn(MongoPlayerRepository.prototype, "findByPlayerId").mockResolvedValue(null);
    };

    const readValueChanges = async () => {
      const page = await getTrainingPageData("club");
      const squad = await getSquadPlayersData("club");
      const playerIds = page.players.map((player) => player.playerId);
      const details = await Promise.all(playerIds.map((id) => getPlayerTrainingData("club", id)));
      const toChanges = (players: typeof page.players) =>
        Object.fromEntries(players.map((player) => [player.playerId, player.valueChange]));

      return {
        page: toChanges(page.players),
        squad: toChanges(squad.training.players),
        detail: toChanges(details.flatMap((detail) => detail.players))
      };
    };

    it("skips an identical snapshot saved before the new week's training", async () => {
      const current = { 1: 120, 2: 80, 3: 50, 4: 30 };
      mockSnapshots([
        buildSnapshot(1221, { 1: 10, 2: 10, 3: 10 }),
        buildSnapshot(1222, { 1: 100, 2: 90, 3: 50 }),
        buildSnapshot(1223, current),
        buildSnapshot(1224, current)
      ]);

      const expected = { 1: 20, 2: -10, 3: 0, 4: null };
      expect(await readValueChanges()).toEqual({ page: expected, squad: expected, detail: expected });
    });

    it("compares with the previous snapshot when its values differ", async () => {
      mockSnapshots([
        buildSnapshot(1221, { 1: 10, 2: 10 }),
        buildSnapshot(1222, { 1: 100, 2: 90 }),
        buildSnapshot(1223, { 1: 120, 2: 90 })
      ]);

      const expected = { 1: 20, 2: 0 };
      expect(await readValueChanges()).toEqual({ page: expected, squad: expected, detail: expected });
    });
  });

  it("shares reads across training, development, and planning and invalidates after role updates", async () => {
    const club = { id: "club", clubId: 1, training: null, settings: { preferences: [] }, week: null };
    const findClub = vi.spyOn(MongoClubRepository.prototype, "findById").mockResolvedValue(club as never);
    const snapshots = vi.spyOn(MongoSnapshotRepository.prototype, "listByClub").mockResolvedValue([
      {
        id: "snapshot-1",
        clubId: 1,
        gameWeek: 1210,
        snapshotDate: new Date("2026-01-01"),
        players: [
          {
            id: "snap-p-1",
            playerId: 7,
            name: "Player Seven",
            age: 22,
            value: 500000,
            wage: 5000,
            skills: { stamina: 8, pace: 9, technique: 8, passing: 7, keeper: 1, defender: 9, playmaker: 6, striker: 4, form: 10 },
            training: { position: 1, advanced: false }
          }
        ]
      } as never
    ]);
    const history = vi.spyOn(MongoTrainingWeekRepository.prototype, "listByClub").mockResolvedValue([]);
    const players = vi.spyOn(MongoPlayerRepository.prototype, "listByClub").mockResolvedValue([
      {
        id: "p-doc-1",
        playerId: 7,
        clubId: 1,
        name: "Player Seven",
        role: "core",
        development: { profile: "defender", objective: "financial", targetLevels: {} }
      } as never
    ]);
    const listRoles = vi.spyOn(MongoPlayerRepository.prototype, "listSquadRoles");
    const listOverrides = vi.spyOn(MongoPlayerRepository.prototype, "listDevelopmentOverrides");

    const [first, concurrent] = await Promise.all([getSquadPlayersData("club"), getSquadPlayersData("club")]);
    expect(first).toEqual(concurrent);
    expect(first.training.players).toHaveLength(1);
    expect(first.development.trainingRecommendations).toEqual([]);
    expect(first.planning).toEqual([
      expect.objectContaining({
        playerId: 7,
        role: "core",
        manualRole: expect.objectContaining({ role: "core" }),
        configuredDevelopmentObjective: "financial"
      })
    ]);

    await getSquadPlayersData("club");
    expect(findClub).toHaveBeenCalledTimes(1);
    expect(snapshots).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(1);
    expect(players).toHaveBeenCalledTimes(1);
    expect(listRoles).not.toHaveBeenCalled();
    expect(listOverrides).not.toHaveBeenCalled();

    vi.spyOn(MongoPlayerRepository.prototype, "saveSquadRole").mockResolvedValue({
      id: "p-doc-1",
      playerId: 7,
      clubId: 1,
      role: "rotation",
      source: "manual"
    });
    players.mockResolvedValue([
      {
        id: "p-doc-1",
        playerId: 7,
        clubId: 1,
        name: "Player Seven",
        role: "rotation",
        development: { profile: "defender", objective: "financial", targetLevels: {} }
      } as never
    ]);

    await saveSquadRoleAssignment({ clubId: "club", playerId: 7, role: "rotation" });
    const updated = await getSquadPlayersData("club");
    expect(snapshots).toHaveBeenCalledTimes(2);
    expect(updated.planning[0]?.role).toBe("rotation");
  });
});
