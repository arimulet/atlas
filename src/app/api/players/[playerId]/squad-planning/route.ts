import { z } from "zod";
import { getIndividualPlayerDevelopment, getIndividualTrainingDiagnostic, getPlayerTrainingData, getSquadAssessment } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";
import { createPlayerDetailViewModel } from "@/app/view-models/player-detail-view-model";
import type { PlayerDevelopment, TrainingPageData } from "@/app/types";

const playerIdSchema = z.coerce.number().int().positive();

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ playerId: string }> }
) {
  try {
    const playerId = playerIdSchema.parse((await params).playerId);
    const clubId = await getEffectiveClubId();
    const [assessment, development, trainingData, diagnostic] = await Promise.all([
      getSquadAssessment(clubId, { playerId }),
      getIndividualPlayerDevelopment(clubId, playerId),
      getPlayerTrainingData(clubId, playerId),
      getIndividualTrainingDiagnostic(clubId, playerId)
    ]);
    const training = JSON.parse(JSON.stringify(trainingData)) as TrainingPageData;
    const playerDevelopment = JSON.parse(JSON.stringify(development)) as PlayerDevelopment;
    const detail = createPlayerDetailViewModel({
      playerId: String(playerId), development: playerDevelopment, training,
      trainingStatus: "ready", trainingDiagnostic: diagnostic
    });
    return jsonResponse({ assessment, potential: detail ? {
      projection: detail.projection,
      talent: detail.talent,
      training: detail.training
    } : null });
  } catch (error) {
    return handleApiError(error);
  }
}
