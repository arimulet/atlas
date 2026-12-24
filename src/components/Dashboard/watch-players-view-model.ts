import type {
  ClubDashboardDevelopmentPlayer,
  ClubDashboardYouthPipelinePlayer,
  RealYouthAcademyPlayerPlan,
  Severity
} from "@atlas/web/app/types";
import type { DashboardProps } from "./types";

export interface WatchPlayer {
  id: string;
  playerId: string | null;
  name: string;
  countryName?: string | null;
  reasons: string[];
  severity: Severity;
}

export const WATCH_PLAYERS_INITIAL_LIMIT = 8;

const severityOrder: Record<Severity, number> = {
  high: 4,
  medium: 3,
  low: 2,
  info: 1
};

export function buildWatchPlayers(
  dashboard: DashboardProps["dashboard"],
  youthAcademy: DashboardProps["youthAcademy"]
): WatchPlayer[] {
  const players = new Map<string, WatchPlayer>();

  for (const player of dashboard?.developmentSummary.inferred.highlightedPlayers ?? []) {
    addWatchPlayer(players, {
      id: player.playerId ?? player.name.toLocaleLowerCase(),
      playerId: player.playerId,
      name: player.name,
      reasons: [developmentReason(player)],
      severity: player.severity
    });
  }

  for (const player of dashboard?.youthPipelineSummary.inferred.highlightedPlayers ?? []) {
    addWatchPlayer(players, {
      id: player.playerId ?? player.name.toLocaleLowerCase(),
      playerId: player.playerId,
      name: player.name,
      reasons: [youthPipelineReason(player)],
      severity: player.severity
    });
  }

  for (const player of youthAcademy?.derived.players ?? []) {
    if (player.category === "follow_up" || player.category === "insufficient_data") {
      continue;
    }

    addWatchPlayer(players, {
      id: player.id,
      playerId: null,
      name: player.name,
      countryName: player.countryName ?? null,
      reasons: [academyReason(player)],
      severity: academySeverity(player)
    });
  }

  return [...players.values()].sort(compareWatchPlayers);
}

export function visibleWatchPlayers(
  players: readonly WatchPlayer[],
  isExpanded: boolean
): WatchPlayer[] {
  return isExpanded ? [...players] : players.slice(0, WATCH_PLAYERS_INITIAL_LIMIT);
}

// The academy API reports promotions as "info", but here they are a pending decision.
function academySeverity(player: RealYouthAcademyPlayerPlan): Severity {
  return player.category === "ready_for_promotion" ? "high" : player.severity;
}

function addWatchPlayer(players: Map<string, WatchPlayer>, incoming: WatchPlayer) {
  const existing = players.get(incoming.id);

  if (!existing) {
    players.set(incoming.id, incoming);
    return;
  }

  existing.reasons = [...new Set([...existing.reasons, ...incoming.reasons])];
  existing.playerId ??= incoming.playerId;
  existing.countryName ??= incoming.countryName;
  if (severityOrder[incoming.severity] > severityOrder[existing.severity]) {
    existing.severity = incoming.severity;
  }
}

function compareWatchPlayers(left: WatchPlayer, right: WatchPlayer) {
  return (
    severityOrder[right.severity] - severityOrder[left.severity] ||
    left.name.localeCompare(right.name)
  );
}

function developmentReason(player: ClubDashboardDevelopmentPlayer) {
  const reasons: Record<ClubDashboardDevelopmentPlayer["signal"], string> = {
    improvement: "Development improving",
    stagnation: "Development stagnation",
    decline: "Development decline",
    insufficient_data: "Insufficient development data"
  };

  return reasons[player.signal];
}

function youthPipelineReason(player: ClubDashboardYouthPipelinePlayer) {
  const reasons: Record<ClubDashboardYouthPipelinePlayer["signal"], string> = {
    standout_prospect: "Youth prospect",
    follow_up: "Youth follow-up",
    stagnation_risk: "Youth stagnation risk",
    insufficient_data: "Insufficient youth data"
  };

  return reasons[player.signal];
}

function academyReason(player: RealYouthAcademyPlayerPlan) {
  const reasons: Record<RealYouthAcademyPlayerPlan["category"], string> = {
    standout_prospect: "Youth prospect",
    ready_for_promotion: "Ready for promotion",
    follow_up: "Youth follow-up",
    stagnation_risk: "Youth stagnation risk",
    insufficient_data: "Insufficient youth data"
  };

  return reasons[player.category];
}
