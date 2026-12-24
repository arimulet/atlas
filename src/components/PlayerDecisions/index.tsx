import { YouthDecisionSections } from "../Youth/YouthDecisionSections";
import { useYouthDecisionEngine } from "../Youth/useYouthDecisionEngine";

interface PlayerDecisionsProps {
  clubId: string | null;
  currency: string | null;
  dataVersion: number;
  onSelectPlayer: (playerId: string) => void;
}

export function PlayerDecisions({
  clubId,
  currency,
  dataVersion,
  onSelectPlayer
}: PlayerDecisionsProps) {
  const decisionEngine = useYouthDecisionEngine({
    clubId,
    currency,
    dataVersion,
    youthAcademy: null
  });

  return (
    <div className="atlas-player-decisions">
      <header className="atlas-player-decisions__header">
        <h1>Player Decisions</h1>
      </header>
      <YouthDecisionSections
        models={decisionEngine.decisionCandidates}
        onRetry={decisionEngine.retry}
        onSelectPlayer={onSelectPlayer}
        status={decisionEngine.status}
      />
    </div>
  );
}
