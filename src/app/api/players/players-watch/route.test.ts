import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ club: vi.fn(), dashboard: vi.fn(), youth: vi.fn() }));
vi.mock("@atlas/application", () => ({
  getClubDashboard: mocks.dashboard,
  getRealYouthAcademyPlanning: mocks.youth
}));
vi.mock("@/lib/api-helper", () => ({
  getEffectiveClubId: mocks.club,
  jsonResponse: (data: unknown) => Response.json(data),
  handleApiError: () => new Response(null, { status: 500 })
}));

import { GET } from "./route";

describe("players watch endpoint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.club.mockResolvedValue("club");
  });

  it("returns the available signals if the academy source fails", async () => {
    mocks.dashboard.mockResolvedValue({ club: { id: "club" } });
    mocks.youth.mockRejectedValue(new Error("unavailable"));

    const response = await GET();

    expect(mocks.dashboard).toHaveBeenCalledWith("club");
    expect(mocks.youth).toHaveBeenCalledWith("club");
    expect(await response.json()).toEqual({ dashboard: { club: { id: "club" } }, youth: null });
  });
});
