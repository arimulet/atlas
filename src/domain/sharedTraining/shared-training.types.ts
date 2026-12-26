import type { DevelopmentSkill, Formation } from "../playerDevelopment/types.js";
import type { TrainingHistory } from "../training/types.js";

export type CoreRole = "defender" | "midfielder_central" | "midfielder_wing" | "forward";

/** Formations whose players share one trained skill per week. */
export type TrainingBlock = Exclude<Formation, "GK">;

export type CoreSkill = Exclude<DevelopmentSkill, "stamina" | "keeper">;

export type CoreSkillLevels = Partial<Record<CoreSkill, number>>;

export interface SharedTrainingPlayerInput {
  playerId: number;
  /** Age during the last trained session. It grows when a season starts. */
  age: number;
  /** Function in the project, which decides the skills the player needs. */
  projectBlock: TrainingBlock;
  /** Formation the player trains with now. It can be a temporary assignment. */
  trainingBlock: TrainingBlock;
  isAdvanced: boolean;
  skills: Partial<Record<DevelopmentSkill, number | null>>;
  history: TrainingHistory | null;
  /** Cost multiplier: Normal = 1. Lower trains faster. */
  talentFactor: number;
}

export interface SharedTrainingInput {
  players: readonly SharedTrainingPlayerInput[];
  /** Last session already reflected in the synchronized skills. */
  lastTrainedGameWeek: number;
}

export interface SimulatedPlayer {
  playerId: number;
  age: number;
  role: CoreRole;
  talentFactor: number;
  intensity: number;
  isAdvanced: boolean;
  skills: Partial<Record<DevelopmentSkill, number | null>>;
  progress: Partial<Record<DevelopmentSkill, number>>;
  blockAt: (gameWeek: number) => TrainingBlock;
}

/** Skill of each weekly session, from the week after the last trained one. */
export type BlockSchedules = Partial<Record<TrainingBlock, readonly CoreSkill[]>>;

export interface BlockOutcome {
  playerId: number;
  isPrimaryByCutoff: boolean;
  isCoreByCutoff: boolean;
  /** Null when the primary skills are not reached before the formation limit. */
  weeksToPrimary: number | null;
  /** Null when Core is not reached before the formation limit. */
  weeksToCore: number | null;
  missingPrimaryLevelsAtCutoff: number;
  missingLevelsAtCutoff: number;
}
