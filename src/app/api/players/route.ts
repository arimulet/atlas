import { getSquadPlayersData } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";

export async function GET() {
  try {
    const clubId = await getEffectiveClubId();
    return jsonResponse(await getSquadPlayersData(clubId));
  } catch (error) {
    return handleApiError(error);
  }
}
