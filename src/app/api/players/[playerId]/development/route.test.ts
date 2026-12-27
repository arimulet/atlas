import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getEffectiveClubId: vi.fn(),
  getIndividualPlayerDevelopment: vi.fn(),
  getPlayerTrainingData: vi.fn(),
  getPlayerTrainingHistory: vi.fn(),
  getPlayerPlanningRole: vi.fn(),
  getPlayerTrainingRecommendation: vi.fn()
}));

vi.mock("@atlas/application", () => ({
  getIndividualPlayerDevelopment: mocks.getIndividualPlayerDevelopment,
  getPlayerTrainingData: mocks.getPlayerTrainingData,
  getPlayerTrainingHistory: mocks.getPlayerTrainingHistory,
  getPlayerPlanningRole: mocks.getPlayerPlanningRole,
  getPlayerTrainingRecommendation: mocks.getPlayerTrainingRecommendation
}));
vi.mock("@/lib/api-helper", () => ({
  getEffectiveClubId: mocks.getEffectiveClubId,
  handleApiError: () => new Response(null, { status: 400 }),
  jsonResponse: (data: unknown) => Response.json(data)
}));

import { GET as getDevelopment } from "../development/route";
import { GET as getTraining } from "../training/route";

describe("individual player endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getEffectiveClubId.mockResolvedValue("club");
    mocks.getIndividualPlayerDevelopment.mockResolvedValue({ observed: { players: [{ playerId: 42 }] } });
    mocks.getPlayerPlanningRole.mockResolvedValue({ role: "core", lifecycle: "prime" });
    mocks.getPlayerTrainingRecommendation.mockResolvedValue({ playerId: 42, status: "continue" });
    mocks.getPlayerTrainingData.mockResolvedValue({
      players: [{ playerId: 42 }],
      history: [{ kind: "advanced", intensity: 100, gameWeek: 10 }, { kind: "missing", intensity: 0, gameWeek: 11 }]
    });
    mocks.getPlayerTrainingHistory.mockResolvedValue([{ playerId: 42, gameWeek: 10 }]);
  });

  it("returns the planning role and latest processed training for the player", async () => {
    const response = await getDevelopment(new Request("http://localhost"), { params: Promise.resolve({ playerId: "42" }) });
    const body = await response.json();

    expect(body.role).toEqual({ role: "core", lifecycle: "prime" });
    expect(body.player.latestReport.gameWeek).toBe(10);
    expect(mocks.getPlayerPlanningRole).toHaveBeenCalledWith("club", 42);
    expect(body.trainingRecommendation).toEqual({ playerId: 42, status: "continue" });
    expect(mocks.getPlayerTrainingRecommendation).toHaveBeenCalledWith("club", 42);
    expect(body).not.toHaveProperty("history");
  });

  it("loads training history scoped to the authenticated club and player", async () => {
    const response = await getTraining(new Request("http://localhost"), { params: Promise.resolve({ playerId: "42" }) });

    expect(await response.json()).toEqual([{ playerId: 42, gameWeek: 10 }]);
    expect(mocks.getPlayerTrainingHistory).toHaveBeenCalledWith("club", 42);
  });
});
