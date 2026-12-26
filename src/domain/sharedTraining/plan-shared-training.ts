import {
  getSokkerSeason,
  normalizeSeasonWeek,
  WEEKS_PER_SOKKER_SEASON
} from "../sokker/calendar.js";
import type { SharedTrainingSession } from "../playerDevelopment/training-path-types.js";
import {
  ADVANCED_TRAINING_CUTOFF_AGE,
  CORE_ROLES_BY_BLOCK,
  CORE_SECONDARY_SKILLS
} from "./core-standards.js";
import { proposeBlockSchedules } from "./plan-block.js";
import { simulateBlocks, type FollowUpGoal } from "./simulate-blocks.js";
import { readStartingProgress, readTrainingIntensity } from "./training-needs.js";
import type {
  BlockOutcome,
  BlockSchedules,
  CoreRole,
  CoreSkill,
  SharedTrainingInput,
  SharedTrainingPlayerInput,
  SimulatedPlayer,
  TrainingBlock
} from "./shared-training.types.js";

const TRAINING_BLOCKS: readonly TrainingBlock[] = ["DEF", "MID", "ATT"];
/** Seasons after which a temporary assignment can end, counted from the current one. */
const RETURN_SEASON_OPTIONS = [1, 2, 3, 4] as const;
/** The club trains up to four midfielders, so its usual block tries every combination. */
const MAXIMUM_EXHAUSTIVE_PLAYERS = 4;

interface PlannedBlock {
  schedule: readonly CoreSkill[];
  outcomes: BlockOutcome[];
}

interface SquadPlan {
  schedules: BlockSchedules;
  outcomes: BlockOutcome[];
  returnGameWeek: number;
}

/**
 * Plans the skill each formation trains every week and returns the sessions of each player. Every
 * plan looks for the most project players that reach Core before advanced training stops at 25.
 */
export function planSharedTraining(
  input: SharedTrainingInput
): Map<number, SharedTrainingSession[]> {
  const players = input.players.filter((player) => player.age < ADVANCED_TRAINING_CUTOFF_AGE);
  const plan = planSquad(input, players);
  const baseSeason = getSokkerSeason(input.lastTrainedGameWeek);

  return new Map(
    input.players.map((player) => {
      const sessions: SharedTrainingSession[] = [];
      for (let gameWeek = input.lastTrainedGameWeek + 1; ; gameWeek += 1) {
        const block = blockAt(player, gameWeek, plan.returnGameWeek);
        const skill = plan.schedules[block]?.[gameWeek - input.lastTrainedGameWeek - 1];
        if (!skill) break;
        const age = player.age + getSokkerSeason(gameWeek) - baseSeason;
        sessions.push({ skill, age, canTrainAdvanced: age < ADVANCED_TRAINING_CUTOFF_AGE });
      }
      return [player.playerId, sessions];
    })
  );
}

function planSquad(
  input: SharedTrainingInput,
  players: readonly SharedTrainingPlayerInput[]
): SquadPlan {
  const hasGuests = (block: TrainingBlock) =>
    players.some((player) => player.projectBlock === block && isTemporaryAssignment(player));
  const nextSeason =
    input.lastTrainedGameWeek -
    normalizeSeasonWeek(input.lastTrainedGameWeek) +
    1 +
    WEEKS_PER_SOKKER_SEASON;
  // Blocks with all their players at home do not depend on when the others return.
  const settled = planBlocks(
    input,
    players,
    TRAINING_BLOCKS.filter((block) => !hasGuests(block)),
    { schedules: {}, outcomes: [], returnGameWeek: nextSeason }
  );
  const pendingBlocks = TRAINING_BLOCKS.filter(hasGuests);
  if (pendingBlocks.length === 0) return settled;

  return RETURN_SEASON_OPTIONS.map((seasons) =>
    planBlocks(input, players, pendingBlocks, {
      ...settled,
      returnGameWeek: nextSeason + (seasons - 1) * WEEKS_PER_SOKKER_SEASON
    })
  ).reduce((left, right) => (compareOutcomes(right.outcomes, left.outcomes) < 0 ? right : left));
}

function planBlocks(
  input: SharedTrainingInput,
  players: readonly SharedTrainingPlayerInput[],
  blocks: readonly TrainingBlock[],
  start: SquadPlan
): SquadPlan {
  return blocks.reduce<SquadPlan>((plan, block) => {
    const planned = planBlock(
      input,
      players.filter((player) => player.projectBlock === block),
      block,
      plan
    );
    return {
      ...plan,
      schedules: { ...plan.schedules, [block]: planned.schedule },
      outcomes: [...plan.outcomes, ...planned.outcomes]
    };
  }, start);
}

function planBlock(
  input: SharedTrainingInput,
  players: readonly SharedTrainingPlayerInput[],
  block: TrainingBlock,
  plan: SquadPlan
): PlannedBlock {
  if (players.length === 0) return { schedule: [], outcomes: [] };
  const { lastTrainedGameWeek } = input;
  const roleOptions = CORE_ROLES_BY_BLOCK[block];
  // Both goals are the same for a block without secondary skills.
  const followUpGoals: FollowUpGoal[] = roleOptions.some(
    (role) => CORE_SECONDARY_SKILLS[role].length > 0
  )
    ? ["core", "primary"]
    : ["core"];

  const planRoles = (roles: readonly CoreRole[]): PlannedBlock => {
    const members = players.map((player, index) =>
      toSimulatedPlayer(player, roles[index]!, lastTrainedGameWeek, plan.returnGameWeek)
    );
    return proposeBlockSchedules({
      block,
      members,
      lastTrainedGameWeek,
      otherSchedules: plan.schedules
    })
      .flatMap((schedule) =>
        followUpGoals.map((followUpGoal): PlannedBlock => {
          const result = simulateBlocks({
            players: members,
            schedules: { ...plan.schedules, [block]: schedule },
            lastTrainedGameWeek,
            followUpGoal
          });
          return { schedule: result.schedules[block] ?? [], outcomes: result.outcomes };
        })
      )
      .reduce(selectBetterPlan);
  };

  const advancedCount = players.filter((player) => player.isAdvanced).length;
  return roleOptions.length > 1 && advancedCount > MAXIMUM_EXHAUSTIVE_PLAYERS
    ? improveRolesOneByOne(players, roleOptions, planRoles)
    : listRoleAssignments(players, roleOptions).map(planRoles).reduce(selectBetterPlan);
}

/** Only advanced players try every role. The first role of the block is the default. */
function listRoleAssignments(
  players: readonly SharedTrainingPlayerInput[],
  roleOptions: readonly CoreRole[]
): CoreRole[][] {
  return players.reduce<CoreRole[][]>(
    (assignments, player) =>
      assignments.flatMap((assignment) =>
        (player.isAdvanced ? roleOptions : roleOptions.slice(0, 1)).map((role) => [
          ...assignment,
          role
        ])
      ),
    [[]]
  );
}

/** Trying every combination doubles the work with each player, so big groups change one role. */
function improveRolesOneByOne(
  players: readonly SharedTrainingPlayerInput[],
  roleOptions: readonly CoreRole[],
  planRoles: (roles: readonly CoreRole[]) => PlannedBlock
): PlannedBlock {
  let roles = players.map(() => roleOptions[0]!);
  let best = planRoles(roles);

  players.forEach((player, index) => {
    if (!player.isAdvanced) return;
    for (const role of roleOptions.slice(1)) {
      const nextRoles = roles.map((current, position) => (position === index ? role : current));
      const next = planRoles(nextRoles);
      if (compareOutcomes(next.outcomes, best.outcomes) < 0) {
        roles = nextRoles;
        best = next;
      }
    }
  });
  return best;
}

function selectBetterPlan(left: PlannedBlock, right: PlannedBlock): PlannedBlock {
  return compareOutcomes(right.outcomes, left.outcomes) < 0 ? right : left;
}

/**
 * More players in time, then more who ever arrive, then smaller gaps, then earlier arrivals. The
 * primary skills decide each step first, so secondary skills never cost a primary arrival.
 */
function compareOutcomes(left: readonly BlockOutcome[], right: readonly BlockOutcome[]): number {
  return (
    count(right, (outcome) => outcome.isPrimaryByCutoff) -
      count(left, (outcome) => outcome.isPrimaryByCutoff) ||
    count(right, (outcome) => outcome.isCoreByCutoff) -
      count(left, (outcome) => outcome.isCoreByCutoff) ||
    count(right, (outcome) => outcome.weeksToPrimary !== null) -
      count(left, (outcome) => outcome.weeksToPrimary !== null) ||
    count(right, (outcome) => outcome.weeksToCore !== null) -
      count(left, (outcome) => outcome.weeksToCore !== null) ||
    total(left, (outcome) => outcome.missingPrimaryLevelsAtCutoff) -
      total(right, (outcome) => outcome.missingPrimaryLevelsAtCutoff) ||
    total(left, (outcome) => outcome.missingLevelsAtCutoff) -
      total(right, (outcome) => outcome.missingLevelsAtCutoff) ||
    total(left, (outcome) => outcome.weeksToPrimary ?? 0) -
      total(right, (outcome) => outcome.weeksToPrimary ?? 0) ||
    total(left, (outcome) => outcome.weeksToCore ?? 0) -
      total(right, (outcome) => outcome.weeksToCore ?? 0)
  );
}

function count(
  outcomes: readonly BlockOutcome[],
  matches: (outcome: BlockOutcome) => boolean
): number {
  return outcomes.filter(matches).length;
}

function total(outcomes: readonly BlockOutcome[], read: (outcome: BlockOutcome) => number): number {
  return outcomes.reduce((sum, outcome) => sum + read(outcome), 0);
}

function toSimulatedPlayer(
  player: SharedTrainingPlayerInput,
  role: CoreRole,
  lastTrainedGameWeek: number,
  returnGameWeek: number
): SimulatedPlayer {
  return {
    playerId: player.playerId,
    age: player.age,
    role,
    talentFactor: player.talentFactor,
    intensity: readTrainingIntensity(player, lastTrainedGameWeek),
    isAdvanced: player.isAdvanced,
    skills: player.skills,
    progress: readStartingProgress(player, lastTrainedGameWeek),
    blockAt: (gameWeek) => blockAt(player, gameWeek, returnGameWeek)
  };
}

function blockAt(
  player: SharedTrainingPlayerInput,
  gameWeek: number,
  returnGameWeek: number
): TrainingBlock {
  return isTemporaryAssignment(player) && gameWeek < returnGameWeek
    ? player.trainingBlock
    : player.projectBlock;
}

function isTemporaryAssignment(player: SharedTrainingPlayerInput): boolean {
  return player.projectBlock !== player.trainingBlock;
}
