import { useMemo, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import type { DashboardStatus, Severity } from "@atlas/web/app/types";
import type { DashboardProps } from "./types";
import { ActionQueuePanel } from "./ActionQueuePanel";
import { createActionQueueItems } from "./action-queue-view-model";
import {
  buildWatchPlayers,
  visibleWatchPlayers,
  WATCH_PLAYERS_INITIAL_LIMIT,
  type WatchPlayer
} from "./watch-players-view-model";
import { SquadPlanningSections, planningConfidenceWarning } from "../Squad/SquadPlanningSections";
import { createSquadPlanningViewModel } from "../Squad/squad-planning-view-model";
import { CountryNameFlag } from "@/components/CountryNameFlag";
import { PlayerLink } from "@/components/PlayerLink";
import { registerPlayerCountries } from "@/context/PlayerCountryContext";

type Priority = "High" | "Medium" | "Low";

export function Dashboard({
  dashboard,
  dashboardStatus,
  onNavigateToView,
  onSelectPlayer,
  youthAcademy,
  youthStatus,
  squadPlanning,
  squadPlanningStatus,
  financialStrategy
}: DashboardProps) {
  if (squadPlanning?.assessment?.depthPlayers) {
    registerPlayerCountries(squadPlanning.assessment.depthPlayers);
  }

  const watchPlayers = buildWatchPlayers(dashboard, youthAcademy);
  const planningViewModel = useMemo(
    () => (squadPlanning ? createSquadPlanningViewModel(squadPlanning) : null),
    [squadPlanning]
  );
  const actionQueueItems = useMemo(
    () =>
      createActionQueueItems({
        squadPlanning,
        financialRecommendations: financialStrategy.viewModel?.recommendations ?? []
      }),
    [financialStrategy.viewModel?.recommendations, squadPlanning]
  );

  return (
    <div className="atlas-dashboard">
      <header className="atlas-dashboard__header">
        <h1>Insights</h1>
      </header>

      <ActionQueuePanel
        financialStatus={financialStrategy.status}
        items={actionQueueItems}
        onNavigateToView={onNavigateToView}
        onSelectPlayer={onSelectPlayer}
        squadStatus={squadPlanningStatus}
      />

      {squadPlanningStatus === "loading" ? (
        <PanelMessage>Loading squad planning...</PanelMessage>
      ) : null}
      {squadPlanningStatus === "error" ? (
        <PanelMessage tone="error">Squad planning is unavailable.</PanelMessage>
      ) : null}
      {squadPlanningStatus === "idle" ? (
        <PanelMessage>Squad planning data is not available yet.</PanelMessage>
      ) : null}
      {squadPlanningStatus === "ready" && planningViewModel ? (
        <>
          <SquadPlanningSections onSelectPlayer={onSelectPlayer} viewModel={planningViewModel} />
          {planningConfidenceWarning(planningViewModel) ? (
            <PanelMessage tone="quiet">{planningConfidenceWarning(planningViewModel)}</PanelMessage>
          ) : null}
        </>
      ) : null}

      <PlayersToWatchPanel
        onSelectPlayer={onSelectPlayer}
        players={watchPlayers}
        status={dashboardStatus}
        youthStatus={youthStatus}
      />
    </div>
  );
}

interface PlayersToWatchPanelProps {
  onSelectPlayer: (playerId: string) => void;
  players: WatchPlayer[];
  status: DashboardStatus;
  youthStatus: DashboardStatus;
}

function PlayersToWatchPanel({
  onSelectPlayer,
  players,
  status,
  youthStatus
}: PlayersToWatchPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const visiblePlayers = visibleWatchPlayers(players, isExpanded);
  const hiddenCount = Math.max(0, players.length - WATCH_PLAYERS_INITIAL_LIMIT);
  const isLoading = status === "loading" || youthStatus === "loading";
  const hasError = status === "error" || youthStatus === "error";
  const hasData = status === "ready" || youthStatus === "ready";
  return (
    <section className="atlas-dashboard-panel" aria-labelledby="players-to-watch-title">
      <PanelHeading id="players-to-watch-title" title="Players to Watch" />
      {isLoading ? <PanelMessage>Loading player signals...</PanelMessage> : null}
      {hasError ? (
        <PanelMessage tone="error">Some player signals are unavailable.</PanelMessage>
      ) : null}
      {status === "idle" && youthStatus === "idle" ? (
        <PanelMessage>Import a club snapshot to identify player signals.</PanelMessage>
      ) : null}
      {hasData && !isLoading && !hasError && players.length === 0 ? (
        <PanelMessage tone="success">
          <Check size={14} className="inline-block align-middle" /> No players currently require
          attention
        </PanelMessage>
      ) : null}
      {hasData && players.length > 0 ? (
        <div className="atlas-dashboard-watch-table" role="table" aria-label="Players to watch">
          <div className="atlas-dashboard-watch-row is-header" role="row">
            <span role="columnheader">Player</span>
            <span role="columnheader">Reason</span>
            <span role="columnheader">Priority</span>
          </div>
          {visiblePlayers.map((player) => (
            <div className="atlas-dashboard-watch-row" role="row" key={player.id}>
              <strong role="cell">
                {player.playerId ? (
                  <PlayerLink playerId={player.playerId} onSelectPlayer={onSelectPlayer}>
                    {player.name}
                  </PlayerLink>
                ) : (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    {player.countryName ? (
                      <CountryNameFlag countryName={player.countryName} />
                    ) : null}
                    <span>{player.name}</span>
                  </span>
                )}
              </strong>
              <span role="cell">{player.reasons.join(" · ")}</span>
              <span role="cell">
                <PriorityBadge severity={player.severity} />
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {hasData && hiddenCount > 0 ? (
        <button
          aria-expanded={isExpanded}
          className="atlas-dashboard-panel__toggle"
          onClick={() => setIsExpanded((current) => !current)}
          type="button"
        >
          {isExpanded ? "Show top players" : `View all players (${hiddenCount} more)`}
        </button>
      ) : null}
    </section>
  );
}

interface PanelHeadingProps {
  id: string;
  title: string;
}

function PanelHeading({ id, title }: PanelHeadingProps) {
  return (
    <h2 id={id} className="atlas-dashboard-panel__title atlas-section-title">
      {title}
    </h2>
  );
}

interface PanelMessageProps {
  children: ReactNode;
  tone?: "error" | "success" | "quiet";
}

function PanelMessage({ children, tone }: PanelMessageProps) {
  return <p className={`atlas-dashboard-panel__message${tone ? ` is-${tone}` : ""}`}>{children}</p>;
}

interface PriorityBadgeProps {
  severity: Severity;
}

function PriorityBadge({ severity }: PriorityBadgeProps) {
  return (
    <span className={`atlas-dashboard-priority is-${severity}`}>
      {priorityFromSeverity(severity)}
    </span>
  );
}

function priorityFromSeverity(severity: Severity): Priority {
  if (severity === "high") return "High";
  if (severity === "medium") return "Medium";
  return "Low";
}
