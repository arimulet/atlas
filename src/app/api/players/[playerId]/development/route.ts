import { z } from "zod";
import { getIndividualPlayerDevelopment, getPlayerPlanningRole, getPlayerTrainingData } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";

const playerIdSchema = z.coerce.number().int().positive();

export async function GET(_request: Request, { params }: { params: Promise<{ playerId: string }> }) {
  try {
    const playerId = playerIdSchema.parse((await params).playerId);
    const clubId = await getEffectiveClubId();
    const [development, training, role] = await Promise.all([
      getIndividualPlayerDevelopment(clubId, playerId),
      getPlayerTrainingData(clubId, playerId, false),
      getPlayerPlanningRole(clubId, playerId)
    ]);
    const player = training.players[0];
    const latestReport = [...training.history].reverse().find((report) => report.kind !== "missing" && report.intensity > 0) ?? null;
    return jsonResponse({ development, player: player ? { ...player, latestReport } : null, role });
  } catch (error) {
    return handleApiError(error);
  }
}
