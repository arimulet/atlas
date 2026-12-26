import {
  getSokkerSeason,
  normalizeSeasonWeek,
  WEEKS_PER_SOKKER_SEASON
} from "../sokker/calendar.js";
import { calculateAgeTrainingCostFactor } from "../training/index.js";
import { RESIDUAL_TRAINING_FACTOR } from "../playerDevelopment/residual-training.js";
import { optimizeBlockSessions, type SeasonSessionCounts } from "./block-optimizer.js";
import {
  ADVANCED_TRAINING_CUTOFF_AGE,
  CORE_SECONDARY_SKILLS,
  CORE_SKILLS
} from "./core-standards.js";
import { calculateCoreNeeds, neutralSessionPoints } from "./training-needs.js";
import type {
  BlockSchedules,
  CoreSkill,
  CoreSkillLevels,
  SimulatedPlayer,
  TrainingBlock
} from "./shared-training.types.js";

const SAFETY_MARGINS = [0, 0.02, 0.05] as const;

/** Proposes the candidate schedules of one block. The weekly simulation picks between them. */
export function proposeBlockSchedules(input: {
  block: TrainingBlock;
  members: readonly SimulatedPlayer[];
  lastTrainedGameWeek: number;
  /** Schedules of the other blocks, for players who train there temporarily. */
  otherSchedules: BlockSchedules;
}): CoreSkill[][] {
  const advanced = input.members.filter(
    (member) => member.isAdvanced && member.age < ADVANCED_TRAINING_CUTOFF_AGE
  );
  if (advanced.length === 0) return [[]];

  const windows = createSeasonWindows(
    input.lastTrainedGameWeek,
    ADVANCED_TRAINING_CUTOFF_AGE - Math.min(...advanced.map((member) => member.age))
  );
  const schedules = SAFETY_MARGINS.flatMap((safetyMargin) =>
    optimizeBlockSessions({
      safetyMargin,
      seasonSessions: windows.map((gameWeeks) => gameWeeks.length),
      members: advanced.map((member) => ({
        needs: calculateCoreNeeds(member),
        secondarySkills: CORE_SECONDARY_SKILLS[member.role],
        seasonRates: windows.map((gameWeeks, index) =>
          gameWeeks[0] !== undefined && member.blockAt(gameWeeks[0]) === input.block
            ? seasonRate(member, index)
            : 0
        ),
        externalSupply: windows.map((gameWeeks, index) =>
          externalSupply({ ...input, member, gameWeeks, rate: seasonRate(member, index) })
        )
      }))
    })
  ).map(toWeeklySchedule);

  return schedules.length === 0
    ? [[]]
    : [...new Map(schedules.map((schedule) => [schedule.join(), schedule])).values()];
}

/** Game weeks left in each season. The current one can be empty, but ages count from it. */
function createSeasonWindows(lastTrainedGameWeek: number, seasonCount: number): number[][] {
  const baseSeason = getSokkerSeason(lastTrainedGameWeek);
  const windows: number[][] = Array.from({ length: seasonCount }, () => []);
  const lastGameWeek =
    lastTrainedGameWeek +
    seasonCount * WEEKS_PER_SOKKER_SEASON -
    normalizeSeasonWeek(lastTrainedGameWeek);

  for (let gameWeek = lastTrainedGameWeek + 1; gameWeek <= lastGameWeek; gameWeek += 1) {
    windows[getSokkerSeason(gameWeek) - baseSeason]?.push(gameWeek);
  }
  return windows;
}

function seasonRate(member: SimulatedPlayer, seasonsAhead: number): number {
  const age = member.age + seasonsAhead;
  return age < ADVANCED_TRAINING_CUTOFF_AGE
    ? neutralSessionPoints(member.intensity, "advanced") / calculateAgeTrainingCostFactor(age)
    : 0;
}

function externalSupply(input: {
  block: TrainingBlock;
  member: SimulatedPlayer;
  gameWeeks: readonly number[];
  rate: number;
  lastTrainedGameWeek: number;
  otherSchedules: BlockSchedules;
}): CoreSkillLevels {
  const supply: CoreSkillLevels = {};
  for (const gameWeek of input.gameWeeks) {
    const block = input.member.blockAt(gameWeek);
    if (block === input.block) continue;
    const trainedSkill = input.otherSchedules[block]?.[gameWeek - input.lastTrainedGameWeek - 1];
    for (const skill of CORE_SKILLS) {
      const share = trainedSkill === skill ? 1 : RESIDUAL_TRAINING_FACTOR;
      supply[skill] = (supply[skill] ?? 0) + input.rate * share;
    }
  }
  return supply;
}

/** Each season trains its skills in contiguous blocks, from the longest to the shortest. */
function toWeeklySchedule(counts: SeasonSessionCounts): CoreSkill[] {
  return counts.flatMap((season) =>
    (Object.entries(season) as Array<[CoreSkill, number]>)
      .sort(([, left], [, right]) => right - left)
      .flatMap(([skill, sessions]) => Array.from({ length: sessions }, () => skill))
  );
}
