import { RESIDUAL_TRAINING_FACTOR } from "../playerDevelopment/residual-training.js";
import { CORE_SKILLS } from "./core-standards.js";
import type { CoreSkill, CoreSkillLevels } from "./shared-training.types.js";

const FEASIBILITY_TOLERANCE = 1e-6;
const PRIORITY_WEIGHT = 1_000;
const EARLINESS_WEIGHT = 0.02;
const MINIMUM_IMPROVEMENT = 1e-6;
const MAXIMUM_ITERATIONS = 400;

export interface BlockPlanMember {
  needs: CoreSkillLevels;
  /** Points per direct session in each season at the base age. Zero outside the block. */
  seasonRates: number[];
  /** Points received in each season while training with another block. */
  externalSupply?: CoreSkillLevels[];
}

export type SeasonSessionCounts = CoreSkillLevels[];

/**
 * Splits the sessions of each season between the skills the block shares. It first looks for
 * the largest set of players that can cover every need before the cutoff, then reduces the gap of
 * the rest, and finally prefers the split that covers the needs earlier.
 */
export function optimizeBlockSessions(input: {
  members: readonly BlockPlanMember[];
  /** Sessions left in each season. */
  seasonSessions: readonly number[];
  /** Extra share required on every need to absorb whole-session rounding. */
  safetyMargin: number;
}): SeasonSessionCounts[] {
  const skills = CORE_SKILLS.filter((skill) =>
    input.members.some((member) => (member.needs[skill] ?? 0) > 0)
  );
  if (skills.length === 0) return [];

  const model = createModel(input, skills);
  const reachable = input.members
    .map((_, index) => index)
    .filter((index) => isFeasible(model, [index], optimize(model, [index], [index])));

  for (let size = reachable.length; size > 0; size -= 1) {
    const feasible = combinations(reachable, size).flatMap((group) => {
      const counts = optimize(model, group, group);
      return isFeasible(model, group, counts) ? [{ group, counts }] : [];
    });
    if (feasible.length > 0) {
      return feasible.map(({ group, counts }) =>
        toSeasonCounts(model, refine(model, group, counts))
      );
    }
  }

  return [toSeasonCounts(model, refine(model, [], initialCounts(model)))];
}

interface PlanModel {
  skills: readonly CoreSkill[];
  sessions: readonly number[];
  needs: number[][];
  rates: number[][];
  external: number[][][];
}

function createModel(
  input: Parameters<typeof optimizeBlockSessions>[0],
  skills: readonly CoreSkill[]
): PlanModel {
  return {
    skills,
    sessions: input.seasonSessions,
    needs: input.members.map((member) =>
      skills.map((skill) => (member.needs[skill] ?? 0) * (1 + input.safetyMargin))
    ),
    rates: input.members.map((member) => member.seasonRates),
    external: input.members.map((member) =>
      input.seasonSessions.map((_, season) =>
        skills.map((skill) => member.externalSupply?.[season]?.[skill] ?? 0)
      )
    )
  };
}

function initialCounts(model: PlanModel): number[][] {
  const totals = model.skills.map((_, skill) =>
    model.needs.reduce((total, needs) => total + needs[skill]!, 0)
  );
  const totalNeed = totals.reduce((total, need) => total + need, 0);

  return model.sessions.map((sessions) => {
    const counts = totals.map((need) => Math.floor((sessions * need) / totalNeed));
    const mainSkill = totals.indexOf(Math.max(...totals));
    counts[mainSkill]! += sessions - sum(counts);
    return counts;
  });
}

interface PlayerShortfall {
  final: number;
  area: number;
}

function shortfall(model: PlanModel, member: number, counts: number[][]): PlayerShortfall {
  const needs = model.needs[member]!;
  const rates = model.rates[member]!;
  const external = model.external[member]!;
  const result: PlayerShortfall = { final: 0, area: 0 };

  for (let skill = 0; skill < needs.length; skill += 1) {
    let pending = needs[skill]!;
    if (pending <= 0) continue;
    for (let season = 0; season < counts.length; season += 1) {
      const direct = counts[season]![skill]!;
      const residual = model.sessions[season]! - direct;
      pending -=
        rates[season]! * (direct + residual * RESIDUAL_TRAINING_FACTOR) + external[season]![skill]!;
      if (pending <= 0) break;
      result.area += pending;
    }
    if (pending > 0) result.final += pending;
  }

  return result;
}

function objective(
  model: PlanModel,
  priority: readonly number[],
  members: readonly number[],
  counts: number[][]
): number {
  return members.reduce((total, member) => {
    const { final, area } = shortfall(model, member, counts);
    const weight = priority.includes(member) ? PRIORITY_WEIGHT : 1;
    return total + weight * final + EARLINESS_WEIGHT * area;
  }, 0);
}

/** Moves one session at a time between skills of the same season while the plan improves. */
function optimize(
  model: PlanModel,
  priority: readonly number[],
  members: readonly number[],
  start: number[][] = initialCounts(model)
): number[][] {
  const counts = start.map((season) => [...season]);
  let current = objective(model, priority, members, counts);

  for (let iteration = 0; iteration < MAXIMUM_ITERATIONS; iteration += 1) {
    let improved = false;
    for (const season of counts) {
      for (let from = 0; from < season.length; from += 1) {
        for (let to = 0; to < season.length; to += 1) {
          if (from === to || season[from]! === 0) continue;
          season[from]! -= 1;
          season[to]! += 1;
          const next = objective(model, priority, members, counts);
          if (next < current - MINIMUM_IMPROVEMENT) {
            current = next;
            improved = true;
          } else {
            season[from]! += 1;
            season[to]! -= 1;
          }
        }
      }
    }
    if (!improved) break;
  }

  return counts;
}

/** Keeps the priority group feasible and also exchanges sessions between two seasons. */
function refine(model: PlanModel, priority: readonly number[], start: number[][]): number[][] {
  const members = model.needs.map((_, index) => index);
  const counts = optimize(model, priority, members, start);
  let current = objective(model, priority, members, counts);

  for (let left = 0; left < counts.length; left += 1) {
    for (let right = left + 1; right < counts.length; right += 1) {
      for (let first = 0; first < model.skills.length; first += 1) {
        for (let second = 0; second < model.skills.length; second += 1) {
          while (first !== second && counts[left]![first]! > 0 && counts[right]![second]! > 0) {
            exchange(counts, left, right, first, second);
            const next = objective(model, priority, members, counts);
            if (next >= current - MINIMUM_IMPROVEMENT) {
              exchange(counts, left, right, second, first);
              break;
            }
            current = next;
          }
        }
      }
    }
  }

  return counts;
}

function exchange(
  counts: number[][],
  left: number,
  right: number,
  first: number,
  second: number
): void {
  counts[left]![first]! -= 1;
  counts[left]![second]! += 1;
  counts[right]![second]! -= 1;
  counts[right]![first]! += 1;
}

function isFeasible(model: PlanModel, group: readonly number[], counts: number[][]): boolean {
  return group.every((member) => shortfall(model, member, counts).final <= FEASIBILITY_TOLERANCE);
}

function toSeasonCounts(model: PlanModel, counts: number[][]): SeasonSessionCounts {
  return counts.map((season) =>
    Object.fromEntries(
      model.skills.flatMap((skill, index) => (season[index]! > 0 ? [[skill, season[index]]] : []))
    )
  );
}

function combinations(items: readonly number[], size: number): number[][] {
  if (size === 0) return [[]];
  return items.flatMap((item, index) =>
    combinations(items.slice(index + 1), size - 1).map((rest) => [item, ...rest])
  );
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
