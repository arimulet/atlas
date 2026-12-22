import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  club: vi.fn(),
  getMarketValueData: vi.fn()
}));

vi.mock("@atlas/application", () => ({
  getMarketValueData: mocks.getMarketValueData
}));

vi.mock("@/lib/api-helper", () => ({
  getEffectiveClubId: mocks.club,
  jsonResponse: (data: unknown) => Response.json(data),
  handleApiError: () => new Response(null, { status: 500 })
}));

import { GET } from "./route";

describe("market value endpoint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.club.mockResolvedValue("club-1");
  });

  it("returns players and market-valued squad assessment for the active club", async () => {
    const payload = {
      players: [{ id: "p-1", playerId: 101, name: "Player One" }],
      assessment: {
        players: [],
        summary: { core: 0, developing: 0, prospect: 0, rotation: 0, depth: 0, transition: 0 },
        manualAssignments: [],
        currentGameWeek: 1210,
        depthPlayers: []
      }
    };
    mocks.getMarketValueData.mockResolvedValue(payload);

    const response = await GET();

    expect(mocks.getMarketValueData).toHaveBeenCalledWith("club-1");
    expect(await response.json()).toEqual(payload);
  });
});
