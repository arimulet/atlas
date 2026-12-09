import {
  type DevelopmentProfile,
  type DevelopmentProjectionWarning,
  type DevelopmentSkill,
  type DevelopmentTrainingAssumptions,
  type PlayerDevelopmentProjection,
  type PlayerTrainingPath
} from "@atlas/application";
import { DEVELOPMENT_PROFILES, type DevelopmentObjective } from "@atlas/domain";
import type { TrainingPageData, TrainingPagePlayer } from "@atlas/web/app/types";
import type { PlayerDetailViewModel } from "@/app/view-models/player-detail-view-model";

export interface DevelopmentPlanTargetRow {
  skill: DevelopmentSkill;
  currentLevel: number;
  targetLevel: number;
  remaining: number;
  priority: "primary" | "secondary" | "supporting";
  status: "complete" | "in_progress";
  reasons: string[];
  marginalReturn: number | null;
}

export interface DevelopmentPlanPathRow {
  order: number;
  skill: DevelopmentSkill;
  fromLevel: number;
  toLevel: number;
  priority: "primary" | "secondary" | "supporting";
  estimatedWeeks: number | null;
  cumulativeWeeks: number | null;
  estimatedGameWeek: number | null;
  estimatedAge: number | null;
  confidence: "low" | "medium" | "high" | null;
  isCurrent: boolean;
  hasUnknownSublevel?: boolean;
  reasons: string[];
  projectedSkills?: Record<string, number>;
  previousSkills?: Record<string, number>;
  residualChanges?: NonNullable<PlayerTrainingPath["steps"][number]["residualChanges"]>;
}

export interface DevelopmentPlanMilestoneRow {
  type: PlayerDevelopmentProjection["milestones"][number]["type"];
  skill: DevelopmentSkill | null;
  step: number;
  cumulativeWeeks: number;
  estimatedGameWeek: number;
  estimatedDate: Date | null;
  estimatedAge: number | null;
  confidence: "low" | "medium" | "high";
  label: string;
}

export interface DevelopmentPlanViewModel {
  profile: {
    current: DevelopmentProfile;
    currentLabel: string;
    objective: DevelopmentObjective;
    objectiveLabel: string;
    source: "automatic" | "manual";
    suggested: DevelopmentProfile;
    suggestedLabel: string;
    suggestionConfidence: "low" | "medium" | "high";
    hasConflict: boolean;
  };
  progress: {
    percentage: number;
    completedLevels: number;
    totalLevels: number;
    remainingLevels: number;
  };
  nextStep: DevelopmentPlanPathRow | null;
  completion: {
    estimatedWeeks: number | null;
    estimatedGameWeek: number | null;
    estimatedDate: Date | null;
    estimatedAge: number | null;
    confidence: "low" | "medium" | "high";
    isPartial: boolean;
  };
  assumptions: DevelopmentTrainingAssumptions;
  warnings: Array<{ code: DevelopmentProjectionWarning; label: string }>;
  targets: DevelopmentPlanTargetRow[];
  path: DevelopmentPlanPathRow[];
  milestones: DevelopmentPlanMilestoneRow[];
  completed: boolean;
  projectionStatus: PlayerDevelopmentProjection["projectionStatus"];
  weeklyTrainingAlignment: {
    status: "aligned" | "mismatch" | "unavailable";
    plannedSkill: DevelopmentSkill | null;
    currentSkill: DevelopmentSkill | null;
  };
  editor: {
    profile: DevelopmentProfile;
    objective: DevelopmentObjective;
    targetLevels: Partial<Record<DevelopmentSkill, number>>;
  };
}

export interface CreateDevelopmentPlanViewModelInput {
  player: PlayerDetailViewModel;
  training: TrainingPageData | null;
}

import { getSokkerSeason } from "@atlas/domain";

function getProjectedAge(
  baseAge: number | null | undefined,
  baseGameWeek: number | null | undefined,
  targetGameWeek: number | null | undefined,
  fallbackAge: number | null | undefined
): number | null {
  if (
    typeof baseAge === "number" &&
    typeof baseGameWeek === "number" &&
    typeof targetGameWeek === "number"
  ) {
    try {
      const baseSeason = getSokkerSeason(baseGameWeek);
      const targetSeason = getSokkerSeason(targetGameWeek);
      return baseAge + (targetSeason - baseSeason);
    } catch {
      // fallback
    }
  }
  return typeof fallbackAge === "number" ? Math.floor(fallbackAge) : typeof baseAge === "number" ? Math.floor(baseAge) : null;
}

export function createDevelopmentPlanViewModel(
  input: CreateDevelopmentPlanViewModelInput
): DevelopmentPlanViewModel | null {
  if (!input.player) return null;
  const { developmentPlan, trainingPath, developmentProjection } = input.player;

  if (!developmentPlan || !trainingPath || !developmentProjection) {
    return null;
  }

  const trainingPlayer = findTrainingPlayer(input.training, input.player.player.id);
  const latestReport = currentTrainingReport(input.training, trainingPlayer);

  return mapPlan({
    plan: developmentPlan,
    path: trainingPath,
    projection: developmentProjection,
    playerAge: input.player.player.age,
    currentSkills: input.player.skills,
    latestReport
  });
}

function mapPlan(input: {
  plan: import("@atlas/domain").PlayerDevelopmentPlan;
  path: import("@atlas/domain").PlayerTrainingPath;
  projection: import("@atlas/domain").PlayerDevelopmentProjection;
  playerAge: number;
  currentSkills: PlayerDetailViewModel["skills"];
  latestReport: NonNullable<TrainingPagePlayer["latestReport"]> | null;
}): DevelopmentPlanViewModel {
  const projectionByOrder = new Map(input.projection.steps.map((step) => [step.order, step]));
  const baseGameWeek = input.projection.generatedAtGameWeek;
  const terminalStepBySkill = new Map(
    input.path.steps
      .filter((step) =>
        input.plan.target.targetSkills.some(
          (target) => target.skill === step.skill && target.targetLevel === step.toLevel
        )
      )
      .map((step) => [step.skill, step])
  );
  const targets = input.plan.gap.skills.map((skill) => {
    const targetSkill = input.plan.target.targetSkills.find(s => s.skill === skill.skill);
    const terminalStep = terminalStepBySkill.get(skill.skill);

    return {
      skill: skill.skill,
      currentLevel: skill.currentLevel,
      targetLevel: skill.targetLevel,
      remaining: skill.levelsRemaining,
      priority: skill.priority,
      status: skill.completed || skill.levelsRemaining === 0 || skill.currentLevel >= skill.targetLevel
        ? ("complete" as const)
        : ("in_progress" as const),
      reasons: targetSkill?.reasons?.map(targetReasonLabel) ?? [],
      marginalReturn: terminalStep?.developmentReturnScore ?? null
    };
  });
  const skillState: Record<string, number> = Object.fromEntries(
    input.currentSkills.flatMap((skill) => skill.value === null ? [] : [[skill.key, skill.value]])
  );
  const path = input.path.steps.map((step) => {
    const projectionStep = projectionByOrder.get(step.order);
    const previousSkills = { ...skillState };
    skillState[step.skill] = step.toLevel;
    for (const change of step.residualChanges ?? []) skillState[change.skill] = change.toLevel;

      return {
        order: step.order,
        skill: step.skill,
        fromLevel: step.fromLevel,
        toLevel: step.toLevel,
        priority: step.priority,
        estimatedWeeks: projectionStep?.estimatedWeeks ?? null,
        cumulativeWeeks: projectionStep?.cumulativeWeeks ?? null,
        estimatedGameWeek: projectionStep?.estimatedGameWeek ?? null,
        estimatedAge: getProjectedAge(
          input.playerAge,
          baseGameWeek,
          projectionStep?.estimatedGameWeek,
          projectionStep?.estimatedAge
        ),
        confidence: projectionStep?.confidence ?? null,
        isCurrent: step.order === 1,
        projectedSkills: { ...skillState },
        previousSkills,
        residualChanges: step.residualChanges,
        hasUnknownSublevel: step.order === 1 && input.projection.warnings.includes("unknown_current_sublevel"),
        reasons: step.reason.map(reasonLabel)
      };
  });
  const completedLevels = targets.reduce(
    (total, target) => total + Math.min(target.currentLevel, target.targetLevel),
    0
  );
  const totalLevels = targets.reduce((total, target) => total + target.targetLevel, 0);
  const milestones = input.projection.milestones.map((milestone) => ({
    type: milestone.type,
    skill: milestone.skill ?? null,
    step: milestone.step,
    cumulativeWeeks: milestone.cumulativeWeeks,
    estimatedGameWeek: milestone.estimatedGameWeek,
    estimatedDate: milestone.estimatedDate,
    estimatedAge: getProjectedAge(
      input.playerAge,
      baseGameWeek,
      milestone.estimatedGameWeek,
      milestone.estimatedAge
    ),
    confidence: milestone.confidence,
    label: milestoneLabel(milestone.type, milestone.skill)
  }));
  const plannedSkill = path[0]?.skill ?? null;
  const currentSkill = developmentSkillForTrainingType(input.latestReport?.type);
  const lastProjectedStep = input.projection.steps.at(-1);
  const isPartial = input.projection.completion.estimatedWeeks === null && lastProjectedStep !== undefined;
  const endGameWeek = isPartial ? lastProjectedStep.estimatedGameWeek : input.projection.completion.estimatedGameWeek;
  const endAge = isPartial ? lastProjectedStep.estimatedAge : input.projection.completion.estimatedAge;

  return {
    profile: {
      current: input.plan.target.profile,
      currentLabel: profileLabel(input.plan.target.profile),
      objective: input.plan.target.objective ?? "sportive",
      objectiveLabel: objectiveLabel(input.plan.target.objective ?? "sportive"),
      source: input.plan.target.source,
      suggested: input.plan.suggestion.profile,
      suggestedLabel: profileLabel(input.plan.suggestion.profile),
      suggestionConfidence: input.plan.suggestion.confidence,
      hasConflict: input.plan.target.profile !== input.plan.suggestion.profile
    },
    progress: {
      percentage: input.plan.gap.progress * 100,
      completedLevels,
      totalLevels,
      remainingLevels: input.plan.gap.totalGap
    },
    nextStep: path[0] ?? null,
    completion: {
      ...input.projection.completion,
      estimatedWeeks: isPartial ? lastProjectedStep.cumulativeWeeks : input.projection.completion.estimatedWeeks,
      estimatedGameWeek: endGameWeek,
      estimatedDate: isPartial ? lastProjectedStep.estimatedDate : input.projection.completion.estimatedDate,
      estimatedAge: endGameWeek === null && endAge === null ? null : getProjectedAge(
        input.playerAge,
        baseGameWeek,
        endGameWeek,
        endAge
      ),
      confidence: input.projection.confidence,
      isPartial
    },
    assumptions: input.projection.assumptions,
    warnings: input.projection.warnings
      .filter(
        (code) =>
          code !== "intensity_assumed" &&
          code !== "advanced_training_assumed" &&
          code !== "formation_training_assumed" &&
          code !== "low_talent_confidence" &&
          code !== "long_term_projection" &&
          code !== "trajectory_horizon_reached" &&
          code !== "unknown_current_sublevel"
      )
      .map((code) => ({ code, label: warningLabel(code) })),
    targets,
    path,
    milestones,
    completed: input.plan.gap.totalGap === 0,
    projectionStatus: input.projection.projectionStatus,
    weeklyTrainingAlignment: {
      status:
        plannedSkill === null || currentSkill === null
          ? "unavailable"
          : plannedSkill === currentSkill
            ? "aligned"
            : "mismatch",
      plannedSkill,
      currentSkill
    },
    editor: {
      profile: input.plan.target.profile,
      objective: input.plan.target.objective ?? "sportive",
      targetLevels: Object.fromEntries(
        input.plan.target.targetSkills.map((skill) => [skill.skill, skill.targetLevel])
      )
    }
  };
}

export function objectiveLabel(objective: DevelopmentObjective): string {
  return objective === "financial" ? "Financial" : "Sportive";
}

export function developmentProfileOptions(): DevelopmentProfile[] {
  return Object.keys(DEVELOPMENT_PROFILES) as DevelopmentProfile[];
}

export function targetDefaultsForProfile(
  profile: DevelopmentProfile,
  currentLevels: Partial<Record<DevelopmentSkill, number>>
): Partial<Record<DevelopmentSkill, number>> {
  return Object.fromEntries(
    DEVELOPMENT_PROFILES[profile].relevantSkills.map((skill) => [
      skill.skill,
      Math.max(currentLevels[skill.skill] ?? 0, skill.defaultTargetLevel)
    ])
  );
}

function findTrainingPlayer(
  training: TrainingPageData | null,
  playerId: string
): TrainingPagePlayer | null {
  return training?.players.find((player) => String(player.playerId) === playerId) ?? null;
}

function currentTrainingReport(
  training: TrainingPageData | null,
  player: TrainingPagePlayer | null
): NonNullable<TrainingPagePlayer["latestReport"]> | null {
  if (player?.latestReport) {
    return player.latestReport;
  }

  return (
    training?.history
      ?.filter((report) => report.playerId === Number(player?.id))
      .sort((left, right) => right.gameWeek - left.gameWeek)[0] ?? null
  );
}

function profileLabel(profile: DevelopmentProfile): string {
  return profile.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

function skillLabel(skill: DevelopmentSkill | null | undefined): string {
  if (!skill) return "Unknown skill";
  const labels: Record<DevelopmentSkill, string> = {
    stamina: "Stamina",
    pace: "Pace",
    technique: "Technique",
    passing: "Passing",
    keeper: "Keeper",
    defender: "Defending",
    playmaker: "Playmaking",
    striker: "Scoring"
  };
  return labels[skill];
}

function reasonLabel(reason: PlayerTrainingPath["steps"][number]["reason"][number]): string {
  switch (reason.type) {
    case "primary_target_skill":
      return `${skillLabel(reason.skill)} is a primary target skill`;
    case "high_development_return":
      return "High current development return";
    case "low_marginal_cost":
      return "Low marginal training cost";
    case "balances_profile":
      return `Balances ${skillLabel(reason.skill)} in the profile`;
    case "completes_target_skill":
      return `Completes the ${skillLabel(reason.skill)} target`;
  }
}

function targetReasonLabel(reason: import("@atlas/domain").DevelopmentTargetReason): string {
  switch (reason.type) {
    case "primary_skill":
      return "Primary profile skill";
    case "within_development_horizon":
      return `Positive development potential at age ${reason.age.toFixed(1)}`;
    case "positive_marginal_return":
      return `Positive marginal return (score: ${reason.score.toFixed(1)})`;
    case "manual_override":
      return "Manually configured target";
    default:
      return "Target skill";
  }
}

function milestoneLabel(
  type: PlayerDevelopmentProjection["milestones"][number]["type"],
  skill: DevelopmentSkill | undefined
): string {
  if (type === "skill_target_completed") return `${skillLabel(skill)} target complete`;
  if (type === "primary_skills_completed") return "Primary skills complete";
  return "Development target complete";
}

function warningLabel(code: DevelopmentProjectionWarning): string {
  const labels: Record<DevelopmentProjectionWarning, string> = {
    unknown_current_sublevel:
      "Current sublevel is unknown; first step uses a conservative estimate.",
    low_talent_confidence: "Talent estimate has low confidence.",
    long_term_projection: "Long-term estimate — confidence decreases over time.",
    formation_training_assumed: "Formation training assumed.",
    advanced_training_assumed: "Advanced training assumed.",
    intensity_assumed: "Expected intensity is an assumption.",
    projection_horizon_exceeded: "Timeline available only within the projection horizon.",
    trajectory_horizon_reached: "",
    invalid_training_points: "Training model could not calculate valid points.",
    path_incomplete: "The generated path does not complete the target.",
    continuous_training_not_assumed: "Continuous training is not assumed."
  };
  return labels[code];
}

function developmentSkillForTrainingType(type: string | undefined): DevelopmentSkill | null {
  const skills: Record<string, DevelopmentSkill> = {
    stamina: "stamina",
    pace: "pace",
    technique: "technique",
    passing: "passing",
    keeper: "keeper",
    defending: "defender",
    playmaking: "playmaker",
    striker: "striker",
    scoring: "striker"
  };
  return type ? (skills[type] ?? null) : null;
}
