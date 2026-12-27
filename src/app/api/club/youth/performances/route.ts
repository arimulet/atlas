import { getYouthPerformances, getRealYouthAcademyPlanning } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";

export async function GET() {
  try {
    const clubId = await getEffectiveClubId();
    const [data, academy] = await Promise.all([
      getYouthPerformances(clubId),
      getRealYouthAcademyPlanning(clubId)
    ]);
    return jsonResponse({ ...data, academyPlayers: academy.derived.players.map(({ id, playerId, name, countryName, age, weeksRemaining, weeksInAcademy, skill, formation, observations, status }) => ({ id, playerId, name, countryName, age, weeksRemaining, weeksInAcademy, skill, formation, observations, status })) });
  } catch (error) {
    return handleApiError(error);
  }
}
