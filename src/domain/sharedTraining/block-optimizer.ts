import { RESIDUAL_TRAINING_FACTOR } from "../playerDevelopment/residual-training.js";
import { CORE_SKILLS } from "./core-standards.js";
import type { CoreSkill, CoreSkillLevels } from "./shared-training.types.js";

const FEASIBILITY_TOLERANCE = 1e-6;
const PRIORITY_WEIGHT = 1_000;
/** A secondary skill weighs less than a primary one, so it uses the sessions primaries leave. */
const SECONDARY_WEIGHT = 0.1;
const EARLINESS_WEIGHT = 0.02;
const MINIMUM_IMPROVEMENT = 1e-6;
const MAXIMUM_ITERATIONS = 400;

export interface BlockPlanMember {
  needs: CoreSkillLevels;
  /** Needs that must not take sessions from the others. */
  secondarySkills: readonly CoreSkill[];
  /** Points per direct session in each season at the base age. Zero outside the block. */
  seasonRates: number[];
  /** Points received in each season while training with another block. */
  externalSupply?: CoreSkillLevels[];
}

export type SeasonSessionCounts = CoreSkillLevels[];

/**
 * Splits the sessions of each season between the skills the block shares. It first looks for
 * the largest set of players that can cover every need before the cutoff, then reduces the gap of
 * the rest, and finally prefers the split that covers the needs earlier. Secondary skills join
 * once the primary ones of that set are covered.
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
    .filter((index) => {
      const priority = { primary: [index], complete: [] };
      return isFeasible(model, priority, optimize(model, priority, [index]));
    });

  for (let size = reachable.length; size > 0; size -= 1) {
    const feasible = combinations(reachable, size).flatMap((group) => {
      const priority = { primary: group, complete: [] };
      const counts = optimize(model, priority, group);
      return isFeasible(model, priority, counts) ? [{ priority, counts }] : [];
    });
    if (feasible.length > 0) {
      return feasible
        .flatMap(({ priority, counts }) => [
          { priority, counts },
          ...addSecondarySkills(model, priority.primary, counts)
        ])
        .map(({ priority, counts }) => toSeasonCounts(model, refine(model, priority, counts)));
    }
  }

  return [
    toSeasonCounts(model, refine(model, { primary: [], complete: [] }, initialCounts(model)))
  ];
}

/** Largest sets that also cover the secondary skills without losing any primary arrival. */
function addSecondarySkills(
  model: PlanModel,
  primary: readonly number[],
  start: number[][]
): Array<{ priority: PlanPriority; counts: number[][] }> {
  const complete = (members: readonly number[]) => {
    const priority = { primary, complete: members };
    const counts = optimize(model, priority, primary, start);
    return isFeasible(model, priority, counts) ? [{ priority, counts }] : [];
  };
  const reachable = primary.filter(
    (member) => model.isSecondary[member]!.includes(true) && complete([member]).length > 0
  );
  for (let size = reachable.length; size > 0; size -= 1) {
    const feasible = combinations(reachable, size).flatMap(complete);
    if (feasible.length > 0) return feasible;
  }
  return [];
}

interface PlanPriority {
  /** Members whose primary skills must arrive before the cutoff. */
  primary: readonly number[];
  /** Members whose secondary skills must arrive too. */
  complete: readonly number[];
}

interface PlanModel {
  skills: readonly CoreSkill[];
  sessions: readonly number[];
  needs: number[][];
  isSecondary: boolean[][];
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
    isSecondary: input.members.map((member) =>
      skills.map(
        (skill) => member.secondarySkills.includes(skill) && (member.needs[skill] ?? 0) > 0
      )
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
  primary: number;
  secondary: number;
  area: number;
}

function shortfall(model: PlanModel, member: number, counts: number[][]): PlayerShortfall {
  const needs = model.needs[member]!;
  const rates = model.rates[member]!;
  const external = model.external[member]!;
  const result: PlayerShortfall = { primary: 0, secondary: 0, area: 0 };

  for (let skill = 0; skill < needs.length; skill += 1) {
    let pending = needs[skill]!;
    const isSecondary = model.isSecondary[member]![skill]!;
    if (pending <= 0) continue;
    for (let season = 0; season < counts.length; season += 1) {
      const direct = counts[season]![skill]!;
      const residual = model.sessions[season]! - direct;
      pending -=
        rates[season]! * (direct + residual * RESIDUAL_TRAINING_FACTOR) + external[season]![skill]!;
      if (pending <= 0) break;
      result.area += pending * (isSecondary ? SECONDARY_WEIGHT : 1);
    }
    if (pending > 0) result[isSecondary ? "secondary" : "primary"] += pending;
  }

  return result;
}

function objective(
  model: PlanModel,
  priority: PlanPriority,
  members: readonly number[],
  counts: number[][]
): number {
  return members.reduce((total, member) => {
    const { primary, secondary, area } = shortfall(model, member, counts);
    const primaryWeight = priority.primary.includes(member) ? PRIORITY_WEIGHT : 1;
    const secondaryWeight = priority.complete.includes(member) ? PRIORITY_WEIGHT : SECONDARY_WEIGHT;
    return total + primaryWeight * primary + secondaryWeight * secondary + EARLINESS_WEIGHT * area;
  }, 0);
}

/** Moves one session at a time between skills of the same season while the plan improves. */
function optimize(
  model: PlanModel,
  priority: PlanPriority,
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
function refine(model: PlanModel, priority: PlanPriority, start: number[][]): number[][] {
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

function isFeasible(model: PlanModel, priority: PlanPriority, counts: number[][]): boolean {
  return (
    priority.primary.every(
      (member) => shortfall(model, member, counts).primary <= FEASIBILITY_TOLERANCE
    ) &&
    priority.complete.every(
      (member) => shortfall(model, member, counts).secondary <= FEASIBILITY_TOLERANCE
    )
  );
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
