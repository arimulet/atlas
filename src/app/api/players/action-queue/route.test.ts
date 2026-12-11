import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  club: vi.fn(),
  planning: vi.fn(),
  financial: vi.fn()
}));

vi.mock("@atlas/application", () => ({
  getSquadPlanningBundle: mocks.planning,
  getFinancialStrategyAssessment: mocks.financial
}));
vi.mock("@/lib/api-helper", () => ({
  getEffectiveClubId: mocks.club,
  jsonResponse: (data: unknown) => Response.json(data),
  handleApiError: () => new Response(null, { status: 500 })
}));

import { GET } from "./route";

describe("action queue endpoint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.club.mockResolvedValue("club");
  });

  it("reuses the planning promise for financial strategy", async () => {
    const planning = Promise.resolve({ assessment: {}, depth: {}, recommendations: {} });
    mocks.planning.mockReturnValue(planning);
    mocks.financial.mockResolvedValue({ strategyPlan: {} });

    const response = await GET();

    expect(mocks.financial).toHaveBeenCalledWith("club", planning);
    expect(response.headers.get("Server-Timing")).toContain("auth_club;dur=");
    expect(response.headers.get("Server-Timing")).toContain("total;dur=");
    expect(await response.json()).toEqual({
      squad: await planning,
      financial: { strategyPlan: {} }
    });
  });

  it("keeps squad data when the financial calculation fails", async () => {
    mocks.planning.mockResolvedValue({ assessment: {} });
    mocks.financial.mockRejectedValue(new Error("unavailable"));

    const response = await GET();

    expect(await response.json()).toEqual({ squad: { assessment: {} }, financial: null });
  });
});
