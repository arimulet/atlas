import type {
  DashboardStatus,
  PlayerDevelopment,
  SquadPlanningBundle,
  SquadRole,
  TrainingPageData,
  WeeklyTrainingIntelligence
} from "@atlas/web/app/types";
import type { TrainingDiagnostic } from "@/app/view-models/training-view-model";
import type { PlayerTrainingProjectionSummary } from "@/app/view-models/player-detail-view-model";
import type { SquadPlayerRow } from "@/app/view-models/squad-view-model";

export interface SquadProps {
  clubId?: string | null;
  development: PlayerDevelopment | null;
  onSelectPlayer: (playerId: string) => void;
  onSaveSquadRole: (playerId: string, role: SquadRole | null) => Promise<void>;
  projectionSummaries?: ReadonlyMap<string, PlayerTrainingProjectionSummary>;
  squadPlanning: Pick<SquadPlanningBundle, "assessment"> | null;
  squadPlanningStatus: DashboardStatus;
  training: TrainingPageData | null;
  trainingDiagnostic: TrainingDiagnostic | null;
  trainingStatus: DashboardStatus;
  currency: string | null;
  weeklyTrainingIntelligence?: Pick<WeeklyTrainingIntelligence, "recommendations"> | null;
}

export interface SquadTableProps {
  onSaveSquadRole: (playerId: string, role: SquadRole | null) => Promise<void>;
  onSelectPlayer: (playerId: string) => void;
  planning: SquadPlanningBundle | null;
  rows: SquadPlayerRow[];
  status: DashboardStatus;
}

