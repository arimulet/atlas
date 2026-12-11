import {
  buildCapitalAllocationPlan,
  buildFinancialStrategyRecommendations,
  buildLiquidityScenario,
  type CapitalAllocationPlan,
  type ClubFinancialAssessment,
  type FinancialStrategyPlan,
  type LiquidityScenario
} from "@atlas/domain";
import { getCapitalAllocationContext } from "./capital-allocation.js";
import type { ClubId } from "../types.js";
import type { SquadPlanningBundleData } from "../squadPlanning/index.js";
import { measureActionQueue, measureActionQueueSync } from "../action-queue-timing.js";

export async function getFinancialStrategyAssessment(clubId: ClubId, planning?: Promise<SquadPlanningBundleData>): Promise<{
  financialAssessment: ClubFinancialAssessment;
  capitalAllocation: CapitalAllocationPlan;
  strategyPlan: FinancialStrategyPlan;
}> {
  const allocationContext = await measureActionQueue("allocation_context", () => getCapitalAllocationContext(clubId, planning));
  const capitalAllocation = measureActionQueueSync("capital_allocation", () => buildCapitalAllocationPlan(allocationContext));
  return {
    financialAssessment: allocationContext.financialAssessment,
    capitalAllocation,
    strategyPlan: measureActionQueueSync("financial_recommendations", () => buildFinancialStrategyRecommendations({
      ...allocationContext,
      allocation: capitalAllocation
    }))
  };
}

export async function getFinancialStrategyPlan(clubId: ClubId): Promise<FinancialStrategyPlan> {
  const allocationContext = await getCapitalAllocationContext(clubId);
  const allocation = buildCapitalAllocationPlan(allocationContext);
  return buildFinancialStrategyRecommendations({ ...allocationContext, allocation });
}

export async function getFinancialLiquidityScenario(
  clubId: ClubId,
  playerIds: readonly number[]
): Promise<LiquidityScenario> {
  const allocationContext = await getCapitalAllocationContext(clubId);
  const allocation = buildCapitalAllocationPlan(allocationContext);
  return buildLiquidityScenario({ ...allocationContext, allocation }, playerIds);
}
