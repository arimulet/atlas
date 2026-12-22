import { useMemo, useState, type ReactNode } from "react";
import type { SquadProps } from "./types";
import { recommendationLabel } from "@/components/Training/training-intelligence-view-model";
import { useWeeklyTrainingIntelligence } from "@/components/Training/useWeeklyTrainingIntelligence";
import { RecentTrainingProgressModal } from "@/components/Training/RecentTrainingProgressModal";
import { TrainingPlayerTables } from "@/components/Training/TrainingPlayerTables";
import { registerPlayerCountries } from "@/context/PlayerCountryContext";
export { SquadPlanningRoleControl } from "./SquadPlanningRoleControl";

export function Squad({
  clubId,
  currency,
  development,
  onSaveSquadRole,
  onSelectPlayer,
  projectionSummaries,
  squadPlanning,
  squadPlanningStatus,
  training,
  trainingDiagnostic,
  trainingStatus,
  weeklyTrainingIntelligence: externalIntelligence
}: SquadProps) {
  if (training?.players) {
    registerPlayerCountries(training.players);
  }
  if (squadPlanning?.assessment?.depthPlayers) {
    registerPlayerCountries(squadPlanning.assessment.depthPlayers);
  }
  const [isRecentProgressOpen, setIsRecentProgressOpen] = useState(false);
  const hookIntelligence = useWeeklyTrainingIntelligence(
    externalIntelligence !== undefined ? null : (clubId ?? development?.clubId ?? null)
  );
  const activeIntelligence =
    externalIntelligence !== undefined ? externalIntelligence : hookIntelligence.data;

  const recommendations = useMemo(
    () =>
      new Map(
        (activeIntelligence?.recommendations ?? []).map((recommendation) => [
          String(recommendation.playerId),
          recommendationLabel(recommendation)
        ])
      ),
    [activeIntelligence?.recommendations]
  );

  return (
    <div className="atlas-squad">
      <header className="atlas-squad__header">
        <h1>Squad</h1>
        <button
          className="atlas-training__recent-progress-button"
          onClick={() => setIsRecentProgressOpen(true)}
          type="button"
        >
          View Recent Progress
        </button>
      </header>

      {trainingStatus === "ready" ? (
        <TrainingPlayerTables
          showWage
          configuration={training?.configuration ?? null}
          currency={currency}
          diagnostic={trainingDiagnostic}
          history={training?.history ?? []}
          onSaveSquadRole={onSaveSquadRole}
          onSelectPlayer={onSelectPlayer}
          players={training?.players ?? []}
          projectionSummaries={projectionSummaries}
          recommendations={recommendations}
          squadPlanning={squadPlanning}
          squadPlanningStatus={squadPlanningStatus}
        />
      ) : trainingStatus === "loading" ? (
        <SquadMessage>Loading squad...</SquadMessage>
      ) : trainingStatus === "error" ? (
        <SquadMessage tone="error">Unable to load squad.</SquadMessage>
      ) : (
        <SquadMessage>Import a club snapshot to populate the squad.</SquadMessage>
      )}

      <RecentTrainingProgressModal
        history={training?.history ?? []}
        isOpen={isRecentProgressOpen}
        onClose={() => setIsRecentProgressOpen(false)}
        onSelectPlayer={onSelectPlayer}
        players={training?.players ?? []}
      />
    </div>
  );
}

interface SquadMessageProps {
  children: ReactNode;
  tone?: "error" | "quiet";
}

function SquadMessage({ children, tone }: SquadMessageProps) {
  return <p className={`atlas-squad-panel__message${tone ? ` is-${tone}` : ""}`}>{children}</p>;
}
