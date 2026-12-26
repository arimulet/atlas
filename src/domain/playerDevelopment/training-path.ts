import {
  calculateDevelopmentReturnScoreBreakdown,
  calculateRequiredTrainingPoints,
  calculateWeeklyTrainingPoints
} from "../training/index.js";
import { DEFAULT_TALENT_FOR_RELATIVE_COMPARISON, MAX_SKILL_LEVEL } from "../training/constants.js";
import { WEEKS_PER_SOKKER_SEASON } from "../sokker/calendar.js";
import { DEVELOPMENT_PRIORITY_WEIGHTS, DEVELOPMENT_PROFILES } from "./profiles.js";
import { RESIDUAL_TRAINING_SKILLS } from "./residual-training.js";
import {
  applyTrainingSession,
  maximumTrainableLevel,
  toTrainingDomainSkill
} from "./weekly-training.js";
import {
  DEFAULT_DEVELOPMENT_TRAJECTORY_MAX_AGE,
  resolveDevelopmentTrajectoryHorizonWeeks
} from "./trajectory-horizon.js";
import type { DevelopmentPriority, DevelopmentSkill, PlayerDevelopmentTarget } from "./types.js";
import type {
  DevelopmentMilestone,
  DevelopmentSimulationState,
  PlayerTrainingPath,
  SharedTrainingSession,
  TrainingPathCandidate,
  TrainingPathContext,
  TrainingPathPlayer,
  TrainingPathReason,
  TrainingPathStep
} from "./training-path-types.js";

export const MAX_DEVELOPMENT_PATH_STEPS = 256;
export const DEVELOPMENT_PATH_TIE_EPSILON = 0.05;
export const DEVELOPMENT_PATH_LOW_COST_EPSILON = 0.1;
export const DEVELOPMENT_PATH_HIGH_RETURN_THRESHOLD = 0.5;
export const DEVELOPMENT_PATH_WEEKS_PER_YEAR = WEEKS_PER_SOKKER_SEASON;
export const DEFAULT_DEVELOPMENT_PATH_WEEKLY_POINTS = 50;

type ResidualLevelChange = NonNullable<TrainingPathStep["residualChanges"]>[number];

const DEVELOPMENT_SKILL_ORDER: readonly DevelopmentSkill[] = [
  "stamina",
  "pace",
  "technique",
  "passing",
  "keeper",
  "defender",
  "playmaker",
  "striker"
];

export function createDevelopmentSimulationState(
  context: TrainingPathContext
): DevelopmentSimulationState {
  validateDevelopmentTarget(context.target, context.player.playerId);

  const skills: Partial<Record<DevelopmentSkill, number>> = {};
  for (const targetSkill of context.target.targetSkills) {
    skills[targetSkill.skill] = currentSkillLevel(context.player, targetSkill.skill);
  }
  if (context.residualTraining) {
    for (const skill of RESIDUAL_TRAINING_SKILLS) {
      const value = context.player.skills[skill];
      if (typeof value === "number" && Number.isFinite(value)) skills[skill] = value;
    }
  }

  return {
    skills,
    accumulatedTrainingPoints: 0,
    stepsCompleted: 0,
    estimatedElapsedWeeks: 0,
    estimatedAge: context.player.age,
    skillProgress: context.residualTraining
      ? Object.fromEntries(RESIDUAL_TRAINING_SKILLS.flatMap((skill) => {
          const level = skills[skill];
          const progress = context.residualTraining?.progress[skill];
          if (level === undefined || !progress || level >= maximumTrainableLevel(skill)) return [];
          const required = calculateRequiredTrainingPoints({
            talent: usableTalent(context) ?? DEFAULT_TALENT_FOR_RELATIVE_COMPARISON,
            age: context.player.age, skill: toTrainingDomainSkill(skill), targetSkillLevel: level + 1
          }).requiredTrainingPoints;
          return [[skill, Math.max(0, Math.min(progress.accumulatedPoints, required - 1))]];
        }))
      : undefined
  };
}

export function generateNextTrainingCandidates(
  context: TrainingPathContext,
  state: DevelopmentSimulationState = createDevelopmentSimulationState(context)
): TrainingPathCandidate[] {
  validateDevelopmentTarget(context.target, context.player.playerId);

  if (state.stepsCompleted >= MAX_DEVELOPMENT_PATH_STEPS) return [];

  const continuation = context.formationContinuation;
  const expectedWeeklyTrainingPoints =
    context.formationFromAge && state.estimatedAge + 1e-9 >= context.formationFromAge.age
      ? context.formationFromAge.weeklyPoints
      : continuation && state.stepsCompleted >= continuation.afterStep
      ? continuation.weeklyPoints
      : weeklyTrainingPoints(context);
  const talent = usableTalent(context);
  const candidates = context.target.targetSkills.flatMap((targetSkill) => {
    if (context.residualTraining && targetSkill.skill === "keeper" && context.player.formation !== "GK") return [];
    const fromLevel = state.skills[targetSkill.skill] ?? 0;
    const toLevel = fromLevel + 1;

    if (fromLevel >= targetSkill.targetLevel || toLevel > targetSkill.targetLevel) {
      return [];
    }

    const trainingSkill = toTrainingDomainSkill(targetSkill.skill);
    const fullLevelPoints = calculateRequiredTrainingPoints({
      talent: talent ?? DEFAULT_TALENT_FOR_RELATIVE_COMPARISON,
      age: state.estimatedAge,
      skill: trainingSkill,
      targetSkillLevel: toLevel
    }).requiredTrainingPoints;
    const requiredTrainingPoints = context.residualTraining
      ? Math.max(1, fullLevelPoints - Math.min(state.skillProgress?.[targetSkill.skill] ?? 0, fullLevelPoints - 1))
      : fullLevelPoints;
    const breakdown = calculateDevelopmentReturnScoreBreakdown({
      age: state.estimatedAge,
      talent,
      skill: trainingSkill,
      currentSkillLevel: fromLevel,
      expectedWeeklyTrainingPoints
    });

    if (!breakdown || !isFinitePositive(requiredTrainingPoints)) return [];

    return [
      {
        skill: targetSkill.skill,
        fromLevel,
        toLevel,
        requiredTrainingPoints,
        expectedWeeklyTrainingPoints,
        estimatedWeeks: Math.ceil(requiredTrainingPoints / expectedWeeklyTrainingPoints),
        estimatedAgeAtStep:
          state.estimatedAge +
          Math.ceil(requiredTrainingPoints / expectedWeeklyTrainingPoints) / DEVELOPMENT_PATH_WEEKS_PER_YEAR,
        targetPriority: targetSkill.priority,
        developmentReturnScore: breakdown.developmentReturnScore,
        developmentValue: breakdown.developmentValue,
        pathScore:
          (context.target.objective === "financial"
            ? targetSkill.priority === "primary"
              ? 12
              : targetSkill.priority === "secondary"
                ? 2
                : 1
            : DEVELOPMENT_PRIORITY_WEIGHTS[targetSkill.priority]) * breakdown.developmentReturnScore,
        reason: baseReasons({
          skill: targetSkill.skill,
          priority: targetSkill.priority,
          toLevel,
          targetLevel: targetSkill.targetLevel,
          developmentReturnScore: breakdown.developmentReturnScore
        })
      }
    ];
  });

  const minimumCost = Math.min(...candidates.map((candidate) => candidate.requiredTrainingPoints));
  const profileCompletion = weightedProfileCompletion(context.target, state);

  return candidates.map((candidate) => ({
    ...candidate,
    reason: [
      ...candidate.reason,
      ...(candidate.requiredTrainingPoints <= minimumCost * (1 + DEVELOPMENT_PATH_LOW_COST_EPSILON)
        ? [{ type: "low_marginal_cost" as const, value: candidate.requiredTrainingPoints }]
        : []),
      ...(skillCompletion(context.target, state, candidate.skill) < profileCompletion
        ? [{ type: "balances_profile" as const, skill: candidate.skill }]
        : [])
    ]
  }));
}

export function selectBestTrainingCandidate(
  candidates: readonly TrainingPathCandidate[],
  previousSkill?: DevelopmentSkill
): TrainingPathCandidate | null {
  return (
    [...candidates].sort((left, right) => compareCandidates(left, right, previousSkill))[0] ?? null
  );
}

export function generatePlayerTrainingPath(context: TrainingPathContext): PlayerTrainingPath {
  validateDevelopmentTarget(context.target, context.player.playerId);

  const state = createDevelopmentSimulationState(context);
  const steps: TrainingPathStep[] = [];
  const milestones: DevelopmentMilestone[] = [];
  const maximumTrajectoryWeeks = resolveDevelopmentTrajectoryHorizonWeeks(context.player.age);
  const pending = followSharedSessions({
    context,
    state,
    steps,
    milestones,
    maximumTrajectoryWeeks
  });
  let stoppedByHorizon = false;

  while (state.stepsCompleted < MAX_DEVELOPMENT_PATH_STEPS) {
    const candidates = generateNextTrainingCandidates(context, state);
    const candidatesWithinHorizon = candidates.filter(
      (candidate) =>
        state.estimatedElapsedWeeks + candidate.estimatedWeeks <= maximumTrajectoryWeeks &&
        candidate.estimatedAgeAtStep <= DEFAULT_DEVELOPMENT_TRAJECTORY_MAX_AGE
    );
    const candidate = selectBestTrainingCandidate(candidatesWithinHorizon, state.lastSkill);

    if (!candidate) {
      stoppedByHorizon = candidates.length > 0 && candidatesWithinHorizon.length === 0;
      break;
    }

    const residualChanges = pending.changes.splice(0);
    const pendingWeeks = pending.weeks;
    pending.weeks = 0;
    const skillLevelBefore = { ...state.skills };
    const skillProgressBefore = { ...state.skillProgress };
    let simulatedWeeks = candidate.estimatedWeeks;
    if (context.residualTraining) {
      simulatedWeeks = 0;
      while ((state.skills[candidate.skill] ?? 0) < candidate.toLevel && state.estimatedElapsedWeeks + simulatedWeeks < maximumTrajectoryWeeks) {
        const week = ++simulatedWeeks;
        const age = context.player.age + (state.estimatedElapsedWeeks + week - 1) / DEVELOPMENT_PATH_WEEKS_PER_YEAR;
        const directWeeklyPoints =
          context.formationFromAge && age + 1e-9 >= context.formationFromAge.age
            ? context.formationFromAge.weeklyPoints
            : candidate.expectedWeeklyTrainingPoints;
        const changes = applyTrainingSession({
          skills: state.skills,
          progress: state.skillProgress!,
          directSkill: candidate.skill,
          directPoints: directWeeklyPoints,
          residualReferencePoints: context.residualTraining.referenceWeeklyPoints,
          talent: usableTalent(context) ?? DEFAULT_TALENT_FOR_RELATIVE_COMPARISON,
          age,
          allowKeeperResidual: context.player.formation === "GK"
        });
        residualChanges.push(
          ...changes
            .filter((change) => change.skill !== candidate.skill)
            .map((change) => ({ ...change, weekOffset: pendingWeeks + week }))
        );
      }
      if ((state.skills[candidate.skill] ?? 0) < candidate.toLevel) {
        state.skills = skillLevelBefore;
        state.skillProgress = skillProgressBefore;
        stoppedByHorizon = true;
        break;
      }
    }
    state.skills[candidate.skill] = candidate.toLevel;
    state.estimatedElapsedWeeks += simulatedWeeks;
    recordTrainingStep({
      context,
      state,
      steps,
      milestones,
      candidate,
      skillLevelBefore,
      residualChanges,
      simulatedWeeks: pendingWeeks + simulatedWeeks
    });
  }

  const completed = isTargetComplete(context.target, state);

  return {
    playerId: context.player.playerId,
    profile: context.target.profile,
    steps,
    milestones,
    totals: {
      skillUps: steps.length,
      estimatedTrainingPoints: state.accumulatedTrainingPoints
    },
    completed,
    stoppedByHorizon,
    ...(context.residualTraining ? { residualTraining: context.residualTraining } : {}),
    confidence: pathConfidence(context, completed, steps.length > 0)
  };
}

/**
 * Trains the skill the formation shares each week. A step ends when the player gains a target
 * level, so its skill can come from residual training while the block works on another one.
 */
function followSharedSessions(input: {
  context: TrainingPathContext;
  state: DevelopmentSimulationState;
  steps: TrainingPathStep[];
  milestones: DevelopmentMilestone[];
  maximumTrajectoryWeeks: number;
}): { weeks: number; changes: ResidualLevelChange[] } {
  const { context, state } = input;
  const pending = { weeks: 0, changes: [] as ResidualLevelChange[] };
  if (!context.residualTraining || !state.skillProgress) return pending;

  let candidates = generateNextTrainingCandidates(context, state);
  let skillLevelBefore = { ...state.skills };

  for (const session of context.sharedSessions ?? []) {
    if (candidates.length === 0 || state.estimatedElapsedWeeks >= input.maximumTrajectoryWeeks) {
      break;
    }
    state.estimatedElapsedWeeks += 1;
    pending.weeks += 1;
    const changes = applyTrainingSession({
      skills: state.skills,
      progress: state.skillProgress,
      directSkill: session.skill,
      directPoints: sharedSessionPoints(context, state, session),
      residualReferencePoints: context.residualTraining.referenceWeeklyPoints,
      talent: usableTalent(context) ?? DEFAULT_TALENT_FOR_RELATIVE_COMPARISON,
      age: session.age,
      allowKeeperResidual: false
    }).sort(
      (left, right) =>
        Number(right.skill === session.skill) - Number(left.skill === session.skill)
    );
    const candidate = changes
      .map((change) => candidates.find((item) => item.skill === change.skill))
      .find((item) => item !== undefined);
    const stepChange = changes.find((change) => change.skill === candidate?.skill);
    pending.changes.push(
      ...changes
        .filter((change) => change !== stepChange)
        .map((change) => ({ ...change, weekOffset: pending.weeks }))
    );
    if (!candidate) continue;

    recordTrainingStep({
      ...input,
      candidate,
      skillLevelBefore,
      residualChanges: pending.changes.splice(0),
      simulatedWeeks: pending.weeks
    });
    pending.weeks = 0;
    candidates = generateNextTrainingCandidates(context, state);
    skillLevelBefore = { ...state.skills };
  }

  return pending;
}

function sharedSessionPoints(
  context: TrainingPathContext,
  state: DevelopmentSimulationState,
  session: SharedTrainingSession
): number {
  const { formationFromAge, formationContinuation } = context;
  if (formationFromAge && !session.canTrainAdvanced) {
    return formationFromAge.weeklyPoints;
  }
  return formationContinuation && state.stepsCompleted >= formationContinuation.afterStep
    ? formationContinuation.weeklyPoints
    : weeklyTrainingPoints(context);
}

function recordTrainingStep(input: {
  context: TrainingPathContext;
  state: DevelopmentSimulationState;
  steps: TrainingPathStep[];
  milestones: DevelopmentMilestone[];
  candidate: TrainingPathCandidate;
  skillLevelBefore: DevelopmentSimulationState["skills"];
  residualChanges: ResidualLevelChange[];
  simulatedWeeks: number;
}): void {
  const { context, state, steps, milestones, candidate, residualChanges } = input;
  steps.push({
    order: steps.length + 1,
    skill: candidate.skill,
    fromLevel: candidate.fromLevel,
    toLevel: candidate.toLevel,
    priority: candidate.targetPriority,
    estimatedTrainingPoints: candidate.requiredTrainingPoints,
    developmentValue: candidate.developmentValue,
    developmentReturnScore: candidate.developmentReturnScore,
    reason: candidate.reason,
    ...(context.residualTraining
      ? { residualChanges, simulatedWeeks: input.simulatedWeeks }
      : {})
  });

  state.accumulatedTrainingPoints += candidate.requiredTrainingPoints;
  state.estimatedAge =
    context.player.age + state.estimatedElapsedWeeks / DEVELOPMENT_PATH_WEEKS_PER_YEAR;
  state.stepsCompleted += 1;
  state.lastSkill = candidate.skill;

  addMilestones({ context, state, milestones, step: steps.length, skill: candidate.skill });
  for (const change of residualChanges) {
    const targetSkill = context.target.targetSkills.find((item) => item.skill === change.skill);
    if (
      targetSkill &&
      (input.skillLevelBefore[change.skill] ?? 0) < targetSkill.targetLevel &&
      change.toLevel === targetSkill.targetLevel
    ) {
      addMilestones({ context, state, milestones, step: steps.length, skill: change.skill });
    }
  }
}

export function getNextPlannedTrainingStep(path: PlayerTrainingPath): TrainingPathStep | null {
  return path.steps[0] ?? null;
}

export function validateDevelopmentTarget(
  target: PlayerDevelopmentTarget,
  playerId?: number
): void {
  if (playerId !== undefined && target.playerId !== playerId) {
    throw new Error("Development target playerId does not match the path player.");
  }

  if (!Object.hasOwn(DEVELOPMENT_PROFILES, target.profile)) {
    throw new Error(`Invalid development profile: ${String(target.profile)}.`);
  }

  const skills = new Set<DevelopmentSkill>();
  for (const targetSkill of target.targetSkills) {
    if (!DEVELOPMENT_SKILL_ORDER.includes(targetSkill.skill)) {
      throw new Error(`Invalid development target skill: ${String(targetSkill.skill)}.`);
    }
    if (skills.has(targetSkill.skill)) {
      throw new Error(`Development target contains duplicate skill: ${targetSkill.skill}.`);
    }
    if (
      !Number.isInteger(targetSkill.targetLevel) ||
      targetSkill.targetLevel < 0 ||
      targetSkill.targetLevel > MAX_SKILL_LEVEL
    ) {
      throw new Error(`Invalid target level for ${targetSkill.skill}.`);
    }
    skills.add(targetSkill.skill);
  }
}

function baseReasons(input: {
  skill: DevelopmentSkill;
  priority: DevelopmentPriority;
  toLevel: number;
  targetLevel: number;
  developmentReturnScore: number;
}): TrainingPathReason[] {
  return [
    ...(input.priority === "primary"
      ? [{ type: "primary_target_skill" as const, skill: input.skill }]
      : []),
    ...(input.developmentReturnScore >= DEVELOPMENT_PATH_HIGH_RETURN_THRESHOLD
      ? [{ type: "high_development_return" as const, value: input.developmentReturnScore }]
      : []),
    ...(input.toLevel === input.targetLevel
      ? [{ type: "completes_target_skill" as const, skill: input.skill }]
      : [])
  ];
}

function compareCandidates(
  left: TrainingPathCandidate,
  right: TrainingPathCandidate,
  previousSkill?: DevelopmentSkill
): number {
  if (Math.abs(left.pathScore - right.pathScore) > DEVELOPMENT_PATH_TIE_EPSILON) {
    return right.pathScore - left.pathScore;
  }

  const priorityDifference =
    DEVELOPMENT_PRIORITY_WEIGHTS[right.targetPriority] -
    DEVELOPMENT_PRIORITY_WEIGHTS[left.targetPriority];
  if (priorityDifference !== 0) return priorityDifference;

  const costDifference = left.requiredTrainingPoints - right.requiredTrainingPoints;
  if (Math.abs(costDifference) > DEVELOPMENT_PATH_TIE_EPSILON) return costDifference;

  if (previousSkill && left.skill !== right.skill) {
    if (left.skill === previousSkill) return -1;
    if (right.skill === previousSkill) return 1;
  }

  return skillOrder(left.skill) - skillOrder(right.skill);
}

function addMilestones(input: {
  context: TrainingPathContext;
  state: DevelopmentSimulationState;
  milestones: DevelopmentMilestone[];
  step: number;
  skill: DevelopmentSkill;
}): void {
  const targetSkill = input.context.target.targetSkills.find(
    (target) => target.skill === input.skill
  );
  if (targetSkill && (input.state.skills[input.skill] ?? 0) >= targetSkill.targetLevel) {
    input.milestones.push({ step: input.step, type: "skill_target_completed", skill: input.skill });
  }

  const primarySkills = input.context.target.targetSkills.filter(
    (target) => target.priority === "primary"
  );
  if (
    primarySkills.length > 0 &&
    primarySkills.every(
      (target) => (input.state.skills[target.skill] ?? 0) >= target.targetLevel
    ) &&
    !input.milestones.some((milestone) => milestone.type === "primary_skills_completed")
  ) {
    input.milestones.push({ step: input.step, type: "primary_skills_completed" });
  }

  if (
    isTargetComplete(input.context.target, input.state) &&
    !input.milestones.some((milestone) => milestone.type === "development_target_completed")
  ) {
    input.milestones.push({ step: input.step, type: "development_target_completed" });
  }
}

function pathConfidence(
  context: TrainingPathContext,
  completed: boolean,
  hasSteps: boolean
): "low" | "medium" | "high" {
  if (
    !completed ||
    (!hasSteps && !isTargetComplete(context.target, createDevelopmentSimulationState(context)))
  ) {
    return "low";
  }

  if (context.talent?.value !== null && context.talent?.value !== undefined) {
    if (context.talent.confidence === "high" && (context.trainingHistory?.length ?? 0) > 0) {
      return "high";
    }
    return "medium";
  }

  return "low";
}

function weeklyTrainingPoints(context: TrainingPathContext): number {
  if (isFinitePositive(context.expectedWeeklyTrainingPoints)) {
    return context.expectedWeeklyTrainingPoints;
  }

  const observedPoints = (context.trainingHistory ?? [])
    .flatMap((history) => history.weeks)
    .map((week) => week.trainingPoints)
    .filter(isFinitePositive);
  if (observedPoints.length > 0) {
    return observedPoints.reduce((total, points) => total + points, 0) / observedPoints.length;
  }

  return calculateWeeklyTrainingPoints(DEFAULT_DEVELOPMENT_PATH_WEEKLY_POINTS);
}

function usableTalent(context: TrainingPathContext): number | null {
  const value = context.talent?.value;
  return isFinitePositive(value) ? value : null;
}

function currentSkillLevel(player: TrainingPathPlayer, skill: DevelopmentSkill): number {
  const value = player.skills[skill];
  return typeof value === "number" && Number.isFinite(value) ? Math.max(value, 0) : 0;
}

function weightedProfileCompletion(
  target: PlayerDevelopmentTarget,
  state: DevelopmentSimulationState
): number {
  const totalWeight = target.targetSkills.reduce(
    (total, skill) => total + DEVELOPMENT_PRIORITY_WEIGHTS[skill.priority],
    0
  );
  if (totalWeight === 0) return 1;

  return (
    target.targetSkills.reduce((total, skill) => {
      const current = state.skills[skill.skill] ?? 0;
      const completion =
        skill.targetLevel > 0 ? Math.min(current, skill.targetLevel) / skill.targetLevel : 1;
      return total + completion * DEVELOPMENT_PRIORITY_WEIGHTS[skill.priority];
    }, 0) / totalWeight
  );
}

function skillCompletion(
  target: PlayerDevelopmentTarget,
  state: DevelopmentSimulationState,
  skill: DevelopmentSkill
): number {
  const targetSkill = target.targetSkills.find((item) => item.skill === skill);
  if (!targetSkill || targetSkill.targetLevel === 0) return 1;
  return Math.min(state.skills[skill] ?? 0, targetSkill.targetLevel) / targetSkill.targetLevel;
}

function isTargetComplete(
  target: PlayerDevelopmentTarget,
  state: DevelopmentSimulationState
): boolean {
  return (
    target.targetSkills.length > 0 &&
    target.targetSkills.every((skill) => (state.skills[skill.skill] ?? 0) >= skill.targetLevel)
  );
}

function skillOrder(skill: DevelopmentSkill): number {
  return DEVELOPMENT_SKILL_ORDER.indexOf(skill);
}

function isFinitePositive(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
