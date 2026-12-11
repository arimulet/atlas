import { z } from "zod";
import { getPlayerTrainingHistory } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";

const playerIdSchema = z.coerce.number().int().positive();

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ playerId: string }> }
) {
  try {
    const playerId = playerIdSchema.parse((await params).playerId);
    const clubId = await getEffectiveClubId();
    return jsonResponse(await getPlayerTrainingHistory(clubId, playerId));
  } catch (error) {
    return handleApiError(error);
  }
}
