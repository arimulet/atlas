import { getSquadAssessment } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";

export async function GET(request: Request) {
  try {
    const clubId = await getEffectiveClubId();
    const data = await getSquadAssessment(
      clubId,
      new URL(request.url).searchParams.get("market") === "false"
        ? { includeMarketValues: false }
        : undefined
    );
    return jsonResponse(data);
  } catch (error) {
    return handleApiError(error);
  }
}
