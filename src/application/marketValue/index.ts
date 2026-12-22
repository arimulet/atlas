import type { ClubId } from "../types.js";
import { getSquadAssessment } from "../squadPlanning/index.js";
import type { SquadAssessmentData } from "../squadPlanning/types.js";
import { getTrainingPageData } from "../training/index.js";
import type { TrainingPageData } from "../training/types.js";

export interface MarketValueData {
  players: TrainingPageData["players"];
  assessment: SquadAssessmentData;
}

export async function getMarketValueData(clubId: ClubId): Promise<MarketValueData> {
  const [training, assessment] = await Promise.all([
    getTrainingPageData(clubId),
    getSquadAssessment(clubId)
  ]);

  return {
    players: training.players,
    assessment
  };
}
