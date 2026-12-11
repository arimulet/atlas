import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getEffectiveClubId: vi.fn(),
  getIndividualPlayerDevelopment: vi.fn(),
  getIndividualTrainingDiagnostic: vi.fn(),
  getPlayerTrainingData: vi.fn(),
  getSquadAssessment: vi.fn()
}));

vi.mock("@atlas/application", () => ({
  getIndividualPlayerDevelopment: mocks.getIndividualPlayerDevelopment,
  getIndividualTrainingDiagnostic: mocks.getIndividualTrainingDiagnostic,
  getPlayerTrainingData: mocks.getPlayerTrainingData,
  getSquadAssessment: mocks.getSquadAssessment
}));
vi.mock("@/lib/api-helper", () => ({
  getEffectiveClubId: mocks.getEffectiveClubId,
  handleApiError: () => new Response(null, { status: 400 }),
  jsonResponse: (data: unknown) => Response.json(data)
}));

import { GET } from "./route";

describe("individual squad planning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getEffectiveClubId.mockResolvedValue("club");
    mocks.getIndividualTrainingDiagnostic.mockResolvedValue(null);
    mocks.getSquadAssessment.mockResolvedValue({ depthPlayers: [{ playerId: 42 }] });
    mocks.getIndividualPlayerDevelopment.mockResolvedValue({
      clubId: "club", observed: { players: [{ playerId: 42, snapshotPlayerId: "snapshot-player", skills: { passing: 10 }, observedPosition: "midfielder" }] }
    });
    mocks.getPlayerTrainingData.mockResolvedValue({
      snapshotId: "snapshot", snapshotDate: "2026-08-14", configuration: { GK: 2, DEF: 6, MID: 4, ATT: 7 }, history: [],
      players: [{ id: "snapshot-player", playerId: 42, name: "Player", age: 21, training: { position: 2, advanced: true }, talentEstimate: { value: 4, confidence: "low", evidenceCount: 1 } }]
    });
  });

  it("returns the requested player's potential with the assessment", async () => {
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ playerId: "42" }) });
    const result = await response.json();

    expect(mocks.getSquadAssessment).toHaveBeenCalledWith("club", { playerId: 42 });
    expect(result.potential.projection.current).toMatchObject({ skill: "Passing", level: 10 });
    expect(result.potential.talent.estimated).toBe(4);
    expect(result.assessment.depthPlayers).toEqual([{ playerId: 42 }]);
  });

  it("rejects invalid player identifiers before querying the club", async () => {
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ playerId: "invalid" }) });

    expect(response.status).toBe(400);
    expect(mocks.getEffectiveClubId).not.toHaveBeenCalled();
  });
});
