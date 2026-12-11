import { formatTrainingPriority } from "../formatters";
import { isProcessedTrainingReport, recordedTrainingSkillChanges } from "../training-history";
import {
  calculateRequiredTrainingPoints,
  calculateWeeklyTrainingPointsByKind,
  type DevelopmentPlayer,
  type SquadDepthPlayer
} from "@atlas/domain";
import type {
  DashboardStatus,
  DiagnosticFinding,
  PlayerDevelopment,
  SquadPlanningBundle,
  TrainingPageData
} from "@atlas/web/app/types";
import {
  diagnosticFindingsForPlayer,
  trainedSkillForPosition,
  trainingPositionCode,
  trainingStatusForPlayer,
  type TrainingDiagnostic,
  type TrainingPlayerRow,
  type TrainingPositionCode
} from "./training-view-model";
import {
  createPlayerMarketValueViewModel,
  formatMarketMoney,
  type PlayerMarketValueViewModel
} from "./market-value-view-model";
import {
  PLAYER_SKILL_DEFINITIONS,
  TRAINABLE_SKILL_DEFINITIONS,
  type PlayerSkillKey
} from "./player-skills";
import { skillLevelLabel } from "./skill-level-label";

const SKILL_DEFINITIONS = [
  { key: "stamina", trainingPriority: 1 },
  { key: "keeper", trainingPriority: 2 },
  { key: "pace", trainingPriority: 8 },
  { key: "defender", trainingPriority: 6 },
  { key: "technique", trainingPriority: 5 },
  { key: "playmaker", trainingPriority: 3 },
  { key: "passing", trainingPriority: 4 },
  { key: "striker", trainingPriority: 7 }
] as const;

type SkillKey = (typeof SKILL_DEFINITIONS)[number]["key"];

const IMPORTANT_SKILLS_BY_POSITION: Readonly<
  Record<NonNullable<DevelopmentPlayer["observedPosition"]>, readonly SkillKey[]>
> = {
  goalkeeper: ["keeper", "pace", "passing"],
  defender: ["defender", "pace", "technique", "passing"],
  midfielder: ["playmaker", "passing", "technique", "pace"],
  winger: ["pace", "technique", "passing", "playmaker"],
  striker: ["striker", "pace", "technique", "passing"]
};

const IMPORTANT_SKILLS_BY_TRAINING_POSITION: Readonly<
  Record<TrainingPositionCode, readonly SkillKey[]>
> = {
  GK: IMPORTANT_SKILLS_BY_POSITION.goalkeeper,
  DEF: IMPORTANT_SKILLS_BY_POSITION.defender,
  MID: IMPORTANT_SKILLS_BY_POSITION.midfielder,
  ATT: IMPORTANT_SKILLS_BY_POSITION.striker
};

export interface PlayerDetailViewModel {
  player: {
    id: string;
    name: string;
    countryName?: string | null;
    age: number;
    gameValue: string | null;
    gameValueChange: {
      direction: "up" | "down";
      label: string;
    } | null;
  };
  developmentPlayer: (DevelopmentPlayer & { age: number }) | null;
  skills: Array<{
    key: SkillKey;
    label: string;
    value: number | null;
    levelLabel: string | null;
    isImportant: boolean;
    lastWeekChange: {
      direction: "up" | "down";
      levelDelta: number;
    } | null;
  }>;
  training: TrainingPlayerRow & {
    position: string | null;
    trainedSkill: string | null;
  };
  planningRole?: import("@atlas/domain").SquadRole | null;
  lifecycle?: import("@atlas/domain").PlayerLifecycleStage | null;
  talent: {
    estimated: number | null;
    confidence?: "unknown" | "low" | "medium" | "high";
    observations?: number;
    updatedAt?: string;
  };
  projection: {
    current: {
      skill: string | null;
      level: number | null;
      progress: number | null;
    };
    nextSkillUp?: {
      targetLevel: number;
      estimatedWeeks: number | null;
    };
    horizon?: {
      weeks: number;
      projectedLevel: number;
    };
  };
  diagnostics: DiagnosticFinding[];
  trainingHistory: Array<{
    id: string;
    season: number | null;
    seasonWeek: number;
    type: string;
    kind: "advanced" | "formation" | "missing";
    intensity: number;
    skills: Array<{
      key: PlayerSkillKey;
      label: string;
      shortLabel: string;
      value: number | null;
      levelLabel: string | null;
      isTrained: boolean;
      change: {
        direction: "up" | "down";
        levelDelta: number;
      } | null;
    }>;
  }>;
  marketValue?: PlayerMarketValueViewModel | null;
  developmentPlan?: import("@atlas/domain").PlayerDevelopmentPlan | null;
  trainingPath?: import("@atlas/domain").PlayerTrainingPath | null;
  developmentProjection?: import("@atlas/domain").PlayerDevelopmentProjection | null;
}

export interface PlayerTrainingProjectionSummary {
  playerId: string;
  progress: number | null;
  talent: number | null;
  nextSkillUp: number | null;
  etaWeeks: number | null;
}

export interface CreatePlayerDetailViewModelInput {
  playerId: string;
  training: TrainingPageData | null;
  development: PlayerDevelopment | null;
  trainingDiagnostic: TrainingDiagnostic | null;
  trainingStatus: DashboardStatus;
  squadPlanning?: Pick<SquadPlanningBundle, "assessment"> | null;
  currency?: string | null;
  useTrainingHistoryForProjection?: boolean;
}

export function createPlayerDetailViewModel(
  input: CreatePlayerDetailViewModelInput
): PlayerDetailViewModel | null {
  const player = input.training?.players.find(
    (candidate) =>
      identifiersMatch(candidate.playerId, input.playerId) ||
      input.development?.observed.players.some(
        (observed) =>
          identifiersMatch(observed.snapshotPlayerId, candidate.id) &&
          identifiersMatch(observed.playerId, input.playerId)
      )
  );

  if (!player) {
    return null;
  }

  const observedPlayer = input.development?.observed.players.find((candidate) =>
    identifiersMatch(candidate.snapshotPlayerId, player.id)
  );
  const lastProcessedReport = input.useTrainingHistoryForProjection === false
    ? (player.latestReport && isProcessedTrainingReport(player.latestReport) ? player.latestReport : null)
    : latestProcessedPlayerReport(input.training, player);
  const trainedSkill = trainedSkillForPosition(
    input.training?.configuration ?? null,
    player.training.position
  );
  const trainingRow =
    input.trainingStatus === "ready"
      ? createTrainingRow(player, input.trainingDiagnostic)
      : createTrainingRow(player, null);
  const trainedSkillDefinition = SKILL_DEFINITIONS.find(
    (definition) => definition.trainingPriority === trainedSkill
  );
  const currentSkillLevel =
    trainedSkillDefinition === undefined
      ? null
      : (observedPlayer?.skills[trainedSkillDefinition.key] ?? null);
  const talentEstimate = player.talentEstimate ?? null;
  const trainingProjection = input.useTrainingHistoryForProjection === false ? null : createTrainingProjection({
    currentSkillLevel,
    history: (input.training?.history ?? []).filter((report) =>
      identifiersMatch(report.playerId, player.playerId)
    ),
    skill: trainedSkillDefinition?.key ?? null,
    talentEstimate,
    age: player.age,
    trainingKind: player.training.advanced ? "advanced" : "formation"
  });
  const nextSkillUp = trainingProjection?.nextSkillUp;
  const importantSkills = importantSkillsForPlayer(
    observedPlayer?.observedPosition,
    player.training.position
  );
  const marketPlayers = input.squadPlanning?.assessment?.depthPlayers ?? [];
  const marketPlayer = marketPlayers.find(
    (candidate) =>
      identifiersMatch(candidate.playerId, observedPlayer?.playerId) ||
      identifiersMatch(candidate.playerId, player.playerId)
  );

  return {
    player: {
      id: String(player.playerId),
      name: player.name,
      countryName: player.countryName,
      age: player.age,
      gameValue:
        player.value === null || player.value === undefined
          ? marketPlayer?.sokkerValue === null || marketPlayer?.sokkerValue === undefined
            ? null
            : formatMarketMoney(marketPlayer.sokkerValue, input.currency ?? null)
          : formatMarketMoney(player.value, input.currency ?? null),
      gameValueChange: gameValueChange(player.valueChange ?? null, input.currency ?? null)
    },
    developmentPlayer: createDevelopmentPlayer(
      String(player.playerId),
      observedPlayer,
      marketPlayer
    ),
    skills: SKILL_DEFINITIONS.map((definition) => {
      const value = observedPlayer?.skills[definition.key] ?? null;

      return {
        key: definition.key,
        label: formatTrainingPriority(definition.trainingPriority),
        value,
        levelLabel: skillLevelLabel(value),
        isImportant: importantSkills.includes(definition.key),
        lastWeekChange: lastWeekSkillChange(lastProcessedReport, definition.key)
      };
    }),
    training: {
      ...trainingRow,
      position: trainingPositionCode(player.training.position),
      trainedSkill: trainedSkill === null ? null : formatTrainingPriority(trainedSkill)
    },
    planningRole: marketPlayer?.role ?? null,
    lifecycle: marketPlayer?.lifecycle ?? null,
    talent: {
      estimated: talentEstimate?.value ?? null,
      confidence: talentEstimate?.confidence,
      observations: talentEstimate?.evidenceCount
    },
    projection: {
      current: {
        skill: trainedSkill === null ? null : formatTrainingPriority(trainedSkill),
        level: currentSkillLevel,
        progress: trainingProjection?.progress ?? trainingRow.progress
      },
      nextSkillUp
    },
    diagnostics: diagnosticFindingsForPlayer(input.trainingDiagnostic, player),
    trainingHistory: createTrainingHistoryRows(input.training, observedPlayer?.playerId ?? null),
    marketValue: marketPlayer
      ? createPlayerMarketValueViewModel(marketPlayer, input.currency ?? null)
      : null,
    developmentPlan: marketPlayer?.developmentPlan ?? null,
    trainingPath: marketPlayer?.trainingPath ?? null,
    developmentProjection: marketPlayer?.projection ?? null
  };
}

function createDevelopmentPlayer(
  playerId: string,
  observedPlayer: PlayerDevelopment["observed"]["players"][number] | undefined,
  marketPlayer: SquadDepthPlayer | undefined
): (DevelopmentPlayer & { age: number }) | null {
  const stablePlayerId = observedPlayer?.playerId ?? playerId;
  const numericPlayerId = Number(stablePlayerId);

  if (!Number.isInteger(numericPlayerId) || numericPlayerId <= 0 || observedPlayer === undefined) {
    return null;
  }

  return {
    playerId: numericPlayerId,
    age: observedPlayer.age,
    observedPosition: toObservedPosition(observedPlayer.observedPosition),
    skills: observedPlayer.skills,
    formation: marketPlayer?.formation ?? null
  };
}

function toObservedPosition(
  value: string | null
): NonNullable<DevelopmentPlayer["observedPosition"]> | null {
  return value === "goalkeeper" ||
    value === "defender" ||
    value === "midfielder" ||
    value === "winger" ||
    value === "striker"
    ? value
    : null;
}

export function createPlayerTrainingProjectionSummaries(
  input: Omit<CreatePlayerDetailViewModelInput, "playerId">
): ReadonlyMap<string, PlayerTrainingProjectionSummary> {
  const summaries = new Map<string, PlayerTrainingProjectionSummary>();

  for (const player of input.training?.players ?? []) {
    const playerId = String(player.playerId);
    const viewModel = createPlayerDetailViewModel({ ...input, playerId });

    if (!viewModel) {
      continue;
    }

    summaries.set(playerId, {
      playerId,
      progress: viewModel.projection.current.progress,
      talent: viewModel.talent.estimated,
      nextSkillUp: viewModel.projection.nextSkillUp?.targetLevel ?? null,
      etaWeeks: viewModel.projection.nextSkillUp?.estimatedWeeks ?? null
    });
  }

  return summaries;
}

function createTrainingHistoryRows(
  training: TrainingPageData | null,
  playerId: string | null
): PlayerDetailViewModel["trainingHistory"] {
  const reports = (training?.history ?? [])
    .filter(
      (report) => identifiersMatch(report.playerId, playerId) && isProcessedTrainingReport(report)
    )
    .sort((left, right) => right.gameWeek - left.gameWeek);

  return reports.map((report, index) => {
    const previousReport = reports[index + 1];
    const trainedSkill = playerSkillKeyForReportSkill(report.type);

    return {
      id: report.id ?? `${report.gameWeek}-${report.season ?? "unknown"}-${report.seasonWeek}`,
      season: report.season ?? null,
      seasonWeek: report.seasonWeek,
      type: trainingTypeLabel(report.type),
      kind: report.kind,
      intensity: report.intensity,
      skills: TRAINABLE_SKILL_DEFINITIONS.map((skill) => {
        const value = trainingHistorySkillValue(report.skills, skill.key);
        const previousValue = previousReport
          ? trainingHistorySkillValue(previousReport.skills, skill.key)
          : null;

        return {
          key: skill.key,
          label: skillLabelForKey(skill.key),
          shortLabel: skill.shortLabel,
          value,
          levelLabel: skillLevelLabel(value),
          isTrained: trainedSkill === skill.key,
          change: trainingHistorySkillChange(value, previousValue)
        };
      })
    };
  });
}

function trainingHistorySkillValue(
  skills: NonNullable<TrainingPageData["history"]>[number]["skills"],
  skill: PlayerSkillKey
): number | null {
  const reportSkill = trainingSkillForReport(skill);
  return skills[reportSkill] ?? skills[skill] ?? null;
}

function trainingHistorySkillChange(
  currentValue: number | null,
  previousValue: number | null
): { direction: "up" | "down"; levelDelta: number } | null {
  if (currentValue === null || previousValue === null || currentValue === previousValue) {
    return null;
  }

  const delta = currentValue - previousValue;

  return {
    direction: delta > 0 ? "up" : "down",
    levelDelta: Math.abs(delta)
  };
}

function playerSkillKeyForReportSkill(skill: string): PlayerSkillKey | null {
  const trainingSkill = trainingSkillForReport(skill);

  if (trainingSkill === "defending") return "defender";
  if (trainingSkill === "playmaking") return "playmaker";
  if (trainingSkill === "scoring") return "striker";

  return PLAYER_SKILL_DEFINITIONS.some((definition) => definition.key === trainingSkill)
    ? trainingSkill
    : null;
}

function trainingTypeLabel(type: string): string {
  const skill = playerSkillKeyForReportSkill(type);

  if (skill !== null) {
    return skillLabelForKey(skill);
  }

  return type === "general" ? "General" : type;
}

function gameValueChange(
  valueChange: number | null,
  currency: string | null
): PlayerDetailViewModel["player"]["gameValueChange"] {
  if (valueChange === null || valueChange === 0) {
    return null;
  }

  return {
    direction: valueChange > 0 ? "up" : "down",
    label: formatMarketMoney(Math.abs(valueChange), currency)
  };
}

function importantSkillsForPlayer(
  observedPosition: string | null | undefined,
  trainingPosition: number
): readonly SkillKey[] {
  const normalizedObservedPosition = toObservedPosition(observedPosition ?? null);

  if (normalizedObservedPosition !== null) {
    return IMPORTANT_SKILLS_BY_POSITION[normalizedObservedPosition];
  }

  const positionCode = trainingPositionCode(trainingPosition);

  return positionCode === null ? [] : IMPORTANT_SKILLS_BY_TRAINING_POSITION[positionCode];
}

function latestProcessedPlayerReport(
  training: TrainingPageData | null,
  player: TrainingPageData["players"][number]
): TrainingPageData["players"][number]["latestReport"] {
  const reports = (training?.history ?? []).filter(
    (report) => identifiersMatch(report.playerId, player.playerId) && isProcessedTrainingReport(report)
  );
  if (player.latestReport && isProcessedTrainingReport(player.latestReport)) {
    reports.push(player.latestReport);
  }
  return reports.reduce<TrainingPageData["players"][number]["latestReport"]>(
    (latest, report) => !latest || report.gameWeek >= latest.gameWeek ? report : latest,
    null
  );
}

function lastWeekSkillChange(
  report: TrainingPageData["players"][number]["latestReport"],
  skill: SkillKey
): PlayerDetailViewModel["skills"][number]["lastWeekChange"] {
  const change = recordedTrainingSkillChanges(report).find(
    (candidate) => trainingSkillForReport(candidate.skill) === toTrainingCostSkill(skill)
  );

  return change === undefined
    ? null
    : {
        direction: change.delta > 0 ? "up" : "down",
        levelDelta: Math.abs(change.delta)
      };
}

function skillLabelForKey(skill: string): string {
  const definition = SKILL_DEFINITIONS.find((candidate) => candidate.key === skill);
  return definition === undefined ? skill : formatTrainingPriority(definition.trainingPriority);
}

function createTrainingProjection(input: {
  age: number;
  currentSkillLevel: number | null;
  history: NonNullable<TrainingPageData["history"]>;
  skill: SkillKey | null;
  talentEstimate: TrainingPageData["players"][number]["talentEstimate"];
  trainingKind?: "advanced" | "formation" | "missing" | null;
}): {
  progress: number;
  nextSkillUp: { targetLevel: number; estimatedWeeks: number | null };
} | null {
  if (
    input.currentSkillLevel === null ||
    input.currentSkillLevel >= 18 ||
    input.talentEstimate?.value === null ||
    input.talentEstimate?.value === undefined ||
    input.skill === null
  ) {
    return null;
  }

  const trainingSkill = toTrainingCostSkill(input.skill);
  const history = [...input.history].sort((left, right) => left.gameWeek - right.gameWeek);
  const lastSkillUp = [...history]
    .reverse()
    .find((report) =>
      report.skillChanges?.some(
        (change) => trainingSkillForReport(change.skill) === trainingSkill && change.delta > 0
      )
    );
  if (!lastSkillUp) return null;

  const effectiveWeeks = history
    .filter(
      (report) =>
        report.gameWeek > lastSkillUp.gameWeek &&
        trainingSkillForReport(report.type) === trainingSkill
    )
    .filter((report) => report.kind !== "missing")
    .map((report) => {
      if (report.kind === "missing") return 0;

      return calculateWeeklyTrainingPointsByKind({
        intensity: report.intensity,
        kind: report.kind
      });
    });
  const accumulatedPoints = effectiveWeeks.reduce((total, points) => total + points, 0);
  const requiredPoints = calculateRequiredTrainingPoints({
    talent: input.talentEstimate.value,
    age: input.age,
    skill: trainingSkill,
    targetSkillLevel: input.currentSkillLevel + 1
  }).requiredTrainingPoints;
  const remainingPoints = Math.max(0, requiredPoints - accumulatedPoints);
  const expectedWeeklyPoints = calculateWeeklyTrainingPointsByKind({
    intensity: 100,
    kind: input.trainingKind === "formation" ? "formation" : "advanced"
  });

  return {
    progress: Math.min(100, Math.max(0, (accumulatedPoints / requiredPoints) * 100)),
    nextSkillUp: {
      targetLevel: input.currentSkillLevel + 1,
      estimatedWeeks: expectedWeeklyPoints > 0 ? remainingPoints / expectedWeeklyPoints : null
    }
  };
}

function trainingSkillForReport(skill: string): ReturnType<typeof toTrainingCostSkill> {
  if (skill === "defender") return "defending";
  if (skill === "playmaker") return "playmaking";
  if (skill === "striker") return "scoring";
  return skill as ReturnType<typeof toTrainingCostSkill>;
}

function toTrainingCostSkill(
  skill: SkillKey
):
  "stamina" | "keeper" | "pace" | "scoring" | "defending" | "technique" | "playmaking" | "passing" {
  if (skill === "defender") {
    return "defending";
  }

  if (skill === "playmaker") {
    return "playmaking";
  }

  if (skill === "striker") {
    return "scoring";
  }

  return skill;
}

function createTrainingRow(
  player: TrainingPageData["players"][number],
  diagnostic: TrainingDiagnostic | null
): TrainingPlayerRow {
  return {
    playerId: String(player.playerId),
    playerName: player.name,
    trainingPosition: player.training.position,
    age: player.age,
    value: player.value ?? null,
    valueChange: player.valueChange ?? null,
    trainingType: player.latestReport?.type ?? null,
    trainingKind: player.latestReport?.kind ?? null,
    intensity: player.latestReport?.intensity ?? null,
    skillChanges: [],
    progress: null,
    talent: null,
    nextSkillUp: null,
    etaWeeks: null,
    status: trainingStatusForPlayer(player, diagnostic)
  };
}

function identifiersMatch(
  left: string | number | null | undefined,
  right: string | number | null | undefined
): boolean {
  return left !== null && left !== undefined && right !== null && right !== undefined
    ? String(left) === String(right)
    : false;
}
