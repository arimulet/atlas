import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  club: vi.fn(),
  snapshot: vi.fn(),
  squad: vi.fn(),
  assess: vi.fn()
}));
vi.mock("@atlas/database", () => ({
  MongoClubRepository: class {
    findById = mocks.club;
  },
  MongoSnapshotRepository: class {
    findLatestByClub = mocks.snapshot;
  }
}));
vi.mock("@atlas/domain", () => ({ assessClubFinancialPosition: mocks.assess }));
vi.mock("../squadPlanning/index.js", () => ({ getSquadAssessment: mocks.squad }));

import { getClubFinancialAssessment, invalidateFinancialAssessmentCache } from "./index.js";

describe("financial assessment cache", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    invalidateFinancialAssessmentCache();
    mocks.club.mockResolvedValue({ clubId: 1, budget: 1, currency: "USD", staff: [] });
    mocks.snapshot.mockResolvedValue({ players: [] });
    mocks.squad.mockResolvedValue({ players: [], depthPlayers: [] });
    mocks.assess.mockImplementation((context) => ({ budget: context.club.budget }));
  });

  it("recomputes after invalidation and keeps other clubs cached", async () => {
    await getClubFinancialAssessment("one");
    await getClubFinancialAssessment("two");
    invalidateFinancialAssessmentCache("one");
    await getClubFinancialAssessment("one");
    await getClubFinancialAssessment("two");
    expect(mocks.club).toHaveBeenCalledTimes(3);
  });

  it("does not cache a calculation that completed after invalidation", async () => {
    let resolveOld!: (club: unknown) => void;
    mocks.club.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      })
    );
    const old = getClubFinancialAssessment("one");
    invalidateFinancialAssessmentCache("one");
    mocks.club.mockResolvedValueOnce({ clubId: 1, budget: 2, currency: "USD", staff: [] });
    const fresh = await getClubFinancialAssessment("one");
    resolveOld({ clubId: 1, budget: 1, currency: "USD", staff: [] });
    await old;
    expect(await getClubFinancialAssessment("one")).toEqual(fresh);
    expect(fresh).toEqual({ budget: 2 });
    expect(mocks.club).toHaveBeenCalledTimes(2);
  });
});
