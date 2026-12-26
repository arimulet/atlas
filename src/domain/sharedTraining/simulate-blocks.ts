import { getSokkerSeason, WEEKS_PER_SOKKER_SEASON } from "../sokker/calendar.js";
import {
  applyTrainingSession,
  maximumTrainableLevel,
  toTrainingDomainSkill
} from "../playerDevelopment/weekly-training.js";
import type { DevelopmentSkill } from "../playerDevelopment/types.js";
import { calculateRequiredTrainingPoints } from "../training/index.js";
import {
  ADVANCED_TRAINING_CUTOFF_AGE,
  CORE_SKILLS,
  countMissingCoreLevels,
  FORMATION_COMPLETION_AGE_LIMIT
} from "./core-standards.js";
import { calculateCoreNeeds, neutralSessionPoints } from "./training-needs.js";
import type {
  BlockOutcome,
  BlockSchedules,
  CoreSkill,
  CoreSkillLevels,
  SimulatedPlayer,
  TrainingBlock
} from "./shared-training.types.js";

interface PlayerState {
  player: SimulatedPlayer;
  skills: Partial<Record<DevelopmentSkill, number>>;
  progress: Partial<Record<DevelopmentSkill, number>>;
  weeksToCore: number | null;
  missingLevelsAtCutoff: number | null;
}

/**
 * Runs every player through the shared weekly sessions. After the planned sessions, the block
 * finishes the player closest to Core first.
 */
export function simulateBlocks(input: {
  players: readonly SimulatedPlayer[];
  schedules: BlockSchedules;
  lastTrainedGameWeek: number;
}): { outcomes: BlockOutcome[]; schedules: BlockSchedules } {
  const states = input.players.map(createState);
  const baseSeason = getSokkerSeason(input.lastTrainedGameWeek);
  const youngestAge = Math.min(...input.players.map((player) => player.age));
  const horizonSeasons = Math.max(0, FORMATION_COMPLETION_AGE_LIMIT - youngestAge) + 1;
  const followUps: Partial<Record<TrainingBlock, CoreSkill[]>> = {};

  for (let index = 0; index < horizonSeasons * WEEKS_PER_SOKKER_SEASON; index += 1) {
    const gameWeek = input.lastTrainedGameWeek + index + 1;
    const seasonsAhead = getSokkerSeason(gameWeek) - baseSeason;
    const active = states.filter(
      ({ player }) => player.age + seasonsAhead < FORMATION_COMPLETION_AGE_LIMIT
    );
    if (active.length === 0) break;

    for (const [block, members] of groupByBlock(active, gameWeek)) {
      const planned = input.schedules[block]?.[index];
      const skill = planned ?? nextFollowUpSkill(members, seasonsAhead, followUps[block]?.at(-1));
      if (!planned && skill) (followUps[block] ??= []).push(skill);
      for (const state of members) {
        const age = state.player.age + seasonsAhead;
        if (age >= ADVANCED_TRAINING_CUTOFF_AGE) state.missingLevelsAtCutoff ??= missing(state);
        if (skill) trainPlayer(state, skill, age);
        if (state.weeksToCore === null && missing(state) === 0) state.weeksToCore = index + 1;
      }
    }
  }

  return {
    outcomes: states.map((state) => {
      const missingLevelsAtCutoff = state.missingLevelsAtCutoff ?? missing(state);
      return {
        playerId: state.player.playerId,
        isCoreByCutoff: missingLevelsAtCutoff === 0,
        weeksToCore: state.weeksToCore,
        missingLevelsAtCutoff
      };
    }),
    schedules: Object.fromEntries(
      (["DEF", "MID", "ATT"] as const).map((block) => [
        block,
        [...(input.schedules[block] ?? []), ...(followUps[block] ?? [])]
      ])
    )
  };
}

function createState(player: SimulatedPlayer): PlayerState {
  const skills = Object.fromEntries(
    Object.entries(player.skills).filter((entry): entry is [string, number] => entry[1] !== null)
  ) as PlayerState["skills"];
  const progress: PlayerState["progress"] = {};

  for (const [skill, points] of Object.entries(player.progress) as Array<
    [DevelopmentSkill, number]
  >) {
    const level = skills[skill];
    if (level === undefined || level >= maximumTrainableLevel(skill)) continue;
    const required = calculateRequiredTrainingPoints({
      talent: player.talentFactor,
      age: player.age,
      skill: toTrainingDomainSkill(skill),
      targetSkillLevel: level + 1
    }).requiredTrainingPoints;
    // The snapshot proves that the next level has not been reached yet.
    progress[skill] = Math.max(0, Math.min(points, required - 1));
  }

  return {
    player,
    skills,
    progress,
    weeksToCore: countMissingCoreLevels(player.role, player.skills) === 0 ? 0 : null,
    missingLevelsAtCutoff: null
  };
}

function trainPlayer(state: PlayerState, skill: CoreSkill, age: number): void {
  const { player } = state;
  const isAdvanced = player.isAdvanced && age < ADVANCED_TRAINING_CUTOFF_AGE;
  applyTrainingSession({
    skills: state.skills,
    progress: state.progress,
    directSkill: skill,
    directPoints: neutralSessionPoints(player.intensity, isAdvanced ? "advanced" : "formation"),
    residualReferencePoints: neutralSessionPoints(player.intensity, "advanced"),
    talent: player.talentFactor,
    age,
    allowKeeperResidual: false
  });
}

function nextFollowUpSkill(
  members: readonly PlayerState[],
  seasonsAhead: number,
  previousSkill: CoreSkill | undefined
): CoreSkill | null {
  const closest = members
    .filter((state) => state.weeksToCore === null)
    .map((state) =>
      calculateCoreNeeds({
        ...state.player,
        age: state.player.age + seasonsAhead,
        skills: state.skills,
        progress: state.progress
      })
    )
    .sort((left, right) => totalPoints(left) - totalPoints(right))[0];
  if (!closest) return null;
  if (previousSkill && (closest[previousSkill] ?? 0) > 0) return previousSkill;
  return CORE_SKILLS.reduce((left, right) =>
    (closest[right] ?? 0) > (closest[left] ?? 0) ? right : left
  );
}

function totalPoints(needs: CoreSkillLevels): number {
  return Object.values(needs).reduce((total, points) => total + points, 0);
}

function missing(state: PlayerState): number {
  return countMissingCoreLevels(state.player.role, state.skills);
}

function groupByBlock(
  states: readonly PlayerState[],
  gameWeek: number
): Map<TrainingBlock, PlayerState[]> {
  const groups = new Map<TrainingBlock, PlayerState[]>();
  for (const state of states) {
    const block = state.player.blockAt(gameWeek);
    groups.set(block, [...(groups.get(block) ?? []), state]);
  }
  return groups;
}
