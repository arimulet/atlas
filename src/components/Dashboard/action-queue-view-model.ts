import {
  SQUAD_DEPTH_CONFIG,
  type SquadPlanningHorizon,
  type SquadPlanningRecommendationPriority
} from "@atlas/domain";
import type { FinancialRecommendationViewModel } from "@/app/features/financialStrategy/financial-strategy-view-model";
import type { SquadPlanningBundle } from "@/app/types";
import {
  createSquadPriorityActionsViewModel,
  type SquadPriorityActionViewModel
} from "@/components/Squad/squad-planning-view-model";

export type ActionQueueSource = "squad" | "finance";
export type ActionQueueView = "squad" | "finances";

export interface ActionQueuePlayerReadiness {
  tone: "ready" | "close" | "far";
  label: string;
}

export interface ActionQueuePlayer {
  id: string;
  name: string;
  countryName: string | null;
  position: string | null;
  /** How far the player is from counting toward the minimum depth, in development actions. */
  readiness?: ActionQueuePlayerReadiness | null;
}

export interface ActionQueueItem {
  id: string;
  source: ActionQueueSource;
  priority: SquadPlanningRecommendationPriority;
  horizon: SquadPlanningHorizon;
  confidence: string;
  title: string;
  description: string;
  reasons: string[];
  financialImpact: string[];
  profile: string | null;
  players: ActionQueuePlayer[];
  /** Module to open when the action has no player to link to. */
  destinationView: ActionQueueView | null;
}

export interface CreateActionQueueInput {
  squadPlanning: SquadPlanningBundle | null;
  financialRecommendations: readonly FinancialRecommendationViewModel[];
}

export const ACTION_QUEUE_INITIAL_LIMIT = 5;

const CLOSE_LEVEL_MINIMUM = 0.6;

const PRIORITY_ORDER: Record<SquadPlanningRecommendationPriority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3
};

const HORIZON_ORDER: Record<SquadPlanningHorizon, number> = {
  current: 0,
  next_season: 1,
  medium_term: 2
};

export function createActionQueueItems({
  squadPlanning,
  financialRecommendations
}: CreateActionQueueInput): ActionQueueItem[] {
  const players = createActionPlayerIndex(squadPlanning);
  const squadItems = squadPlanning ? createSquadActionQueueItems(squadPlanning, players) : [];
  const financialItems = financialRecommendations
    .filter(
      (recommendation) =>
        recommendation.type !== "maintain_position" && recommendation.type !== "monitor"
    )
    .map((recommendation) => createFinancialActionQueueItem(recommendation, players));

  return [...squadItems, ...financialItems].sort(compareActionQueueItems);
}

export function visibleActionQueueItems(
  items: readonly ActionQueueItem[],
  isExpanded: boolean
): ActionQueueItem[] {
  return isExpanded ? [...items] : items.slice(0, ACTION_QUEUE_INITIAL_LIMIT);
}

export function groupActionQueueItems(
  items: readonly ActionQueueItem[]
): Array<{ horizon: SquadPlanningHorizon; items: ActionQueueItem[] }> {
  return (["current", "next_season", "medium_term"] as const)
    .map((horizon) => ({
      horizon,
      items: items.filter((item) => item.horizon === horizon)
    }))
    .filter((group) => group.items.length > 0);
}

function createActionPlayerIndex(
  planning: SquadPlanningBundle | null
): ReadonlyMap<string, ActionQueuePlayer> {
  return new Map(
    (planning?.assessment.depthPlayers ?? []).map((player) => [
      String(player.playerId),
      {
        id: String(player.playerId),
        name: player.playerName || `Player ${player.playerId}`,
        countryName: player.countryName ?? null,
        position: player.profile ?? null
      }
    ])
  );
}

function createSquadActionQueueItems(
  planning: SquadPlanningBundle,
  players: ReadonlyMap<string, ActionQueuePlayer>
): ActionQueueItem[] {
  return createSquadPriorityActionsViewModel(planning)
    .filter((recommendation) => recommendation.type !== "monitor")
    .map((recommendation) => {
      const findPlayer = (playerId: string): ActionQueuePlayer =>
        players.get(playerId) ?? {
          id: playerId,
          name: `Player ${playerId}`,
          countryName: null,
          position: null
        };
      // Candidates keep the order of the recommendation; player ids are sorted by number.
      const actionPlayers =
        recommendation.type === "develop_internal" && recommendation.candidates.length > 0
          ? recommendation.candidates.map((candidate) => ({
              ...findPlayer(candidate.playerId),
              readiness: createReadiness(candidate)
            }))
          : recommendation.playerIds.map(findPlayer);

      return {
        id: `squad-${recommendation.id}`,
        source: "squad",
        priority: recommendation.priority,
        horizon: recommendation.horizon,
        confidence: recommendation.confidence,
        title: recommendation.title,
        description: recommendation.description,
        reasons: recommendation.reasons,
        financialImpact: [],
        profile: recommendation.profileLabel,
        players: actionPlayers,
        destinationView: actionPlayers.length > 0 ? null : "squad"
      };
    });
}

function createReadiness({
  currentContribution,
  role
}: SquadPriorityActionViewModel["candidates"][number]): ActionQueuePlayerReadiness | null {
  if (currentContribution === null) return null;
  const level = `${Math.round(currentContribution * 100)}%`;
  if (currentContribution >= SQUAD_DEPTH_CONFIG.strongOptionThreshold) {
    return { tone: "ready", label: `Ready · ${level}` };
  }
  if (currentContribution >= CLOSE_LEVEL_MINIMUM) {
    return { tone: "close", label: `Close · ${level}` };
  }
  return { tone: "far", label: `${role === "prospect" ? "Prospect" : "Developing"} · ${level}` };
}

function createFinancialActionQueueItem(
  recommendation: FinancialRecommendationViewModel,
  playerIndex: ReadonlyMap<string, ActionQueuePlayer>
): ActionQueueItem {
  const players = recommendation.playerIds.map((playerId, index) => ({
    id: String(playerId),
    name: recommendation.playerNames[index] ?? `Player ${playerId}`,
    countryName: playerIndex.get(String(playerId))?.countryName ?? null,
    position: playerIndex.get(String(playerId))?.position ?? null
  }));

  return {
    id: `finance-${recommendation.id}`,
    source: "finance",
    priority: recommendation.priorityRaw,
    horizon: recommendation.horizonRaw,
    confidence: recommendation.confidence,
    title: recommendation.title,
    description: recommendation.description,
    reasons: recommendation.reasons,
    financialImpact: recommendation.financialImpact,
    profile: recommendation.profile,
    players,
    destinationView: players.length > 0 ? null : "finances"
  };
}

function compareActionQueueItems(left: ActionQueueItem, right: ActionQueueItem): number {
  return (
    PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority] ||
    HORIZON_ORDER[left.horizon] - HORIZON_ORDER[right.horizon] ||
    left.title.localeCompare(right.title)
  );
}
