import type { PersistedSnapshot } from "@atlas/database";
import { describe, expect, it } from "vitest";

import {
  calculateLatestCompletedYouthSkillChanges,
  calculateProjectedPromotionAge,
  calculateProjectedPromotionWeek,
  calculateYouthDevelopmentMetrics
} from "./index.js";

describe("calculateLatestCompletedYouthSkillChanges", () => {
  it("compares the latest academy week with the previous week when multiple game weeks share it", () => {
    const previous = { ...createSnapshot(16, 7), gameWeek: 1216, week: 8, snapshotDate: new Date("2026-11-09"), importedAt: new Date("2026-11-10") };
    const first = { ...createSnapshot(17, 8), gameWeek: 1217, week: 9, snapshotDate: new Date("2026-11-14"), importedAt: new Date("2026-11-14") };
    const latest = { ...createSnapshot(18, 8), gameWeek: 1218, week: 9, snapshotDate: new Date("2026-11-15"), importedAt: new Date("2026-11-15") };

    const changes = calculateLatestCompletedYouthSkillChanges([previous, latest, first]);

    expect(changes).toEqual(new Map([[101, 1]]));
  });

  it("compares weeks across the season boundary", () => {
    const previous = { ...createSnapshot(12, 5), week: 13, snapshotDate: new Date("2026-11-01") };
    const latest = { ...createSnapshot(13, 6), week: 1, snapshotDate: new Date("2026-11-08") };

    expect(calculateLatestCompletedYouthSkillChanges([previous, latest])).toEqual(new Map([[101, 1]]));
  });

  it("compares consecutive academy updates when both syncs share a season week", () => {
    const older = createDatedSnapshot({ gameWeek: 1221, week: 12, date: "2026-12-11", skill: 8, weeksRemaining: 3 });
    const previous = createDatedSnapshot({ gameWeek: 1222, week: 1, date: "2026-12-19", skill: 8, weeksRemaining: 2 });
    const latest = createDatedSnapshot({ gameWeek: 1223, week: 1, date: "2026-12-24", skill: 9, weeksRemaining: 1 });

    expect(calculateLatestCompletedYouthSkillChanges([older, previous, latest])).toEqual(new Map([[101, 1]]));
  });

  it("skips syncs made before the academy update and compares with the previous one", () => {
    const previous = createDatedSnapshot({ gameWeek: 1216, week: 8, date: "2026-11-09", skill: 7, weeksRemaining: 6 });
    const beforeUpdate = createDatedSnapshot({ gameWeek: 1217, week: 9, date: "2026-11-14", skill: 8, weeksRemaining: 5 });
    const latest = createDatedSnapshot({ gameWeek: 1218, week: 9, date: "2026-11-15", skill: 8, weeksRemaining: 5 });

    expect(calculateLatestCompletedYouthSkillChanges([previous, beforeUpdate, latest])).toEqual(new Map([[101, 1]]));
  });

  it("does not report a weekly change when an academy update was not synced", () => {
    const previous = createDatedSnapshot({ gameWeek: 1219, week: 11, date: "2026-12-04", skill: 7, weeksRemaining: 6 });
    const latest = createDatedSnapshot({ gameWeek: 1221, week: 12, date: "2026-12-11", skill: 8, weeksRemaining: 4 });

    expect(calculateLatestCompletedYouthSkillChanges([previous, latest])).toEqual(new Map());
  });

  it("does not report a weekly change if a season week is missing or too old", () => {
    const latest = { ...createSnapshot(20, 8), week: 9, snapshotDate: new Date("2026-11-15") };
    const missingWeek = { ...createSnapshot(19, 7), week: 7, snapshotDate: new Date("2026-11-02") };
    const staleWeek = { ...createSnapshot(18, 7), week: 8, snapshotDate: new Date("2026-10-01") };

    expect(calculateLatestCompletedYouthSkillChanges([latest, missingWeek])).toEqual(new Map());
    expect(calculateLatestCompletedYouthSkillChanges([latest, staleWeek])).toEqual(new Map());
  });

  it("compares the two most recent game weeks", () => {
    const changes = calculateLatestCompletedYouthSkillChanges([
      createSnapshot(24, 6),
      createSnapshot(25, 7),
      createSnapshot(26, 8)
    ]);

    expect(changes).toEqual(new Map([[101, 1]]));
  });

  it("uses the latest snapshot of each completed game week", () => {
    const changes = calculateLatestCompletedYouthSkillChanges([
      createSnapshot(24, 6),
      createSnapshot(25, 6),
      createSnapshot(26, 7),
      createSnapshot(26, 8)
    ]);

    expect(changes).toEqual(new Map([[101, 2]]));
  });

  it("does not infer a training change when the previous week is missing", () => {
    const changes = calculateLatestCompletedYouthSkillChanges([
      createSnapshot(24, 6),
      createSnapshot(26, 8)
    ]);

    expect(changes).toEqual(new Map());
  });

  it("uses game weeks rather than snapshot import order", () => {
    const changes = calculateLatestCompletedYouthSkillChanges([
      createSnapshot(26, 8),
      createSnapshot(24, 6),
      createSnapshot(25, 7)
    ]);

    expect(changes).toEqual(new Map([[101, 1]]));
  });
});

describe("calculateYouthDevelopmentMetrics", () => {
  it("derives pops, talent, and expected level from the academy history", () => {
    expect(
      calculateYouthDevelopmentMetrics({
        initialLevel: 6,
        initialWeeks: 10,
        currentLevel: 8,
        weeksRemaining: 4
      })
    ).toEqual({ levelPops: 2, talent: 3, expectedLevel: 9 });
  });

  it("estimates the expected level with talent 4 until a level pop has been observed", () => {
    expect(
      calculateYouthDevelopmentMetrics({
        initialLevel: 6,
        initialWeeks: 10,
        currentLevel: 6,
        weeksRemaining: 4
      })
    ).toEqual({ levelPops: 0, talent: null, expectedLevel: 7 });
  });

  it("uses the assumed talent when the initial level is missing", () => {
    expect(calculateYouthDevelopmentMetrics({ initialLevel: null, initialWeeks: null, currentLevel: 8, weeksRemaining: 8 }))
      .toEqual({ levelPops: null, talent: null, expectedLevel: 10 });
  });

  it("does not invent an expected level without the current level or remaining weeks", () => {
    expect(calculateYouthDevelopmentMetrics({ initialLevel: 6, initialWeeks: 10, currentLevel: null, weeksRemaining: 4 }).expectedLevel).toBeNull();
    expect(calculateYouthDevelopmentMetrics({ initialLevel: 6, initialWeeks: 10, currentLevel: 6, weeksRemaining: null }).expectedLevel).toBeNull();
  });

  it("caps the estimated level at 17", () => {
    expect(calculateYouthDevelopmentMetrics({ initialLevel: 16, initialWeeks: 30, currentLevel: 16, weeksRemaining: 20 }).expectedLevel).toBe(17);
  });

  it("estimates the level when the initial level is unavailable", () => {
    expect(calculateYouthDevelopmentMetrics({ initialLevel: null, initialWeeks: null, currentLevel: 7, weeksRemaining: 8 }))
      .toEqual({ levelPops: null, talent: null, expectedLevel: 9 });
  });
});
describe("calculateProjectedPromotionAge", () => {
  it("accounts for the season change before promotion", () => {
    expect(
      calculateProjectedPromotionAge({ age: 19, currentSeasonWeek: 10, weeksRemaining: 14 })
    ).toBe(20);
  });

  it("keeps the current age when promotion happens before the season ends", () => {
    expect(
      calculateProjectedPromotionAge({ age: 19, currentSeasonWeek: 10, weeksRemaining: 3 })
    ).toBe(19);
  });
});

describe("calculateProjectedPromotionWeek", () => {
  it.each([[7, 0, 7], [7, 1, 8], [13, 1, 1], [10, 30, 1]] as const)(
    "projects week %i with %i weeks remaining", (week, remaining, expected) => {
      expect(calculateProjectedPromotionWeek(week, remaining)).toBe(expected);
    }
  );

  it("returns null for missing or invalid inputs", () => {
    expect(calculateProjectedPromotionWeek(null, 1)).toBeNull();
    expect(calculateProjectedPromotionWeek(1, -1)).toBeNull();
  });
});
function createDatedSnapshot(input: {
  gameWeek: number;
  week: number;
  date: string;
  skill: number;
  weeksRemaining: number;
}): PersistedSnapshot {
  const snapshot = createSnapshot(1, input.skill);
  return {
    ...snapshot,
    gameWeek: input.gameWeek,
    week: input.week,
    snapshotDate: new Date(input.date),
    importedAt: new Date(input.date),
    juniors: snapshot.juniors.map((junior) => ({ ...junior, weeksRemaining: input.weeksRemaining }))
  };
}

function createSnapshot(gameWeek: number, skill: number): PersistedSnapshot {
  return {
    id: `snapshot-${gameWeek}-${skill}`,
    clubId: 1,
    schemaVersion: "1",
    snapshotDate: new Date(`2026-08-${String(gameWeek).padStart(2, "0")}T12:00:00.000Z`),
    gameWeek,
    week: gameWeek,
    importedAt: new Date(`2026-08-${String(gameWeek).padStart(2, "0")}T12:00:00.000Z`),
    players: [],
    juniors: [
      {
        id: `junior-${gameWeek}-${skill}`,
        playerId: 101,
        name: "Ana Silva",
        age: 16,
        initialLevel: null,
        weeksRemaining: 8,
        skill,
        status: "in_academy"
      }
    ]
  };
}
