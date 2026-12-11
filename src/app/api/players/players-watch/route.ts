import { getClubDashboard, getRealYouthAcademyPlanning } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";

export async function GET() {
  try {
    const clubId = await getEffectiveClubId();
    const [dashboard, youth] = await Promise.allSettled([
      getClubDashboard(clubId),
      getRealYouthAcademyPlanning(clubId)
    ]);
    return jsonResponse({
      dashboard: dashboard.status === "fulfilled" ? dashboard.value : null,
      youth: youth.status === "fulfilled" ? youth.value : null
    });
  } catch (error) {
    return handleApiError(error);
  }
}
