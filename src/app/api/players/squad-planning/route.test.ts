import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  club: vi.fn(),
  getSquadAssessment: vi.fn()
}));

vi.mock("@atlas/application", () => ({
  getSquadAssessment: mocks.getSquadAssessment
}));

vi.mock("@/lib/api-helper", () => ({
  getEffectiveClubId: mocks.club,
  jsonResponse: (data: unknown) => Response.json(data),
  handleApiError: () => new Response(null, { status: 500 })
}));

import { GET } from "./route";

describe("squad planning endpoint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.club.mockResolvedValue("club-1");
  });

  it("always requests squad assessment without market calculations", async () => {
    const assessment = {
      players: [],
      summary: { core: 0, developing: 0, prospect: 0, rotation: 0, depth: 0, transition: 0 },
      manualAssignments: [],
      currentGameWeek: 1210,
      depthPlayers: []
    };
    mocks.getSquadAssessment.mockResolvedValue(assessment);

    const response = await GET();

    expect(mocks.getSquadAssessment).toHaveBeenCalledWith("club-1", {
      includeMarketValues: false
    });
    expect(await response.json()).toEqual(assessment);
  });
});
