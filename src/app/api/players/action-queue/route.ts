import { getFinancialStrategyAssessment, getSquadPlanningBundle } from "@atlas/application";
import { getEffectiveClubId, handleApiError, jsonResponse } from "@/lib/api-helper";
import {
  measureActionQueue,
  measureActionQueueSync,
  withActionQueueTiming,
  type ActionQueueTiming
} from "@/application/action-queue-timing";

export async function GET() {
  const timing: ActionQueueTiming = { durations: {}, counts: {}, cache: {} };
  const started = performance.now();
  return withActionQueueTiming(timing, async () => {
    try {
      const clubId = await measureActionQueue("auth_club", () => getEffectiveClubId());
      const planning = measureActionQueue("squad", () => getSquadPlanningBundle(clubId));
      const [squad, financial] = await Promise.allSettled([
        planning,
        measureActionQueue("financial", () => getFinancialStrategyAssessment(clubId, planning))
      ]);
      const result = {
        squad: squad.status === "fulfilled" ? squad.value : null,
        financial: financial.status === "fulfilled" ? financial.value : null
      };
      const response = measureActionQueueSync("serialize", () => jsonResponse(result));
      timing.durations.total = performance.now() - started;
      response.headers.set(
        "Server-Timing",
        Object.entries(timing.durations)
          .map(([name, duration]) => `${name};dur=${duration.toFixed(1)}`)
          .join(", ")
      );
      if (process.env.ATLAS_PERF_LOG === "1") {
        console.info("[ActionQueue]", {
          durationsMs: timing.durations,
          counts: timing.counts,
          cache: timing.cache,
          responseBytes: Buffer.byteLength(JSON.stringify(result)),
          squadStatus: squad.status,
          financialStatus: financial.status
        });
      }
      return response;
    } catch (error) {
      return handleApiError(error);
    }
  });
}
