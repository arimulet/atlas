import {
  elitePrimaryMinimums,
  GOALKEEPER_SUCCESSOR_MINIMUMS,
  meetsSkillMinimums,
  type DevelopmentObjective,
  type DevelopmentProfile
} from "../playerDevelopment/index.js";
import { ADVANCED_TRAINING_MAX_AGE } from "../training/constants.js";
import {
  ADVANCED_SLOT_PLAN,
  SQUAD_DEPTH_PROFILE_ORDER,
  SQUAD_PLANNING_QUOTAS
} from "./depth-constants.js";
import type { SquadDepthPlayer } from "./depth-types.js";

export const PROJECT_REVIEW_AGE = 21;

export type ElitePlanPlayer = Pick<
  SquadDepthPlayer,
  | "playerId"
  | "playerName"
  | "age"
  | "profile"
  | "planLevel"
  | "skills"
  | "training"
  | "configuredDevelopmentObjective"
>;

export interface ElitePlanLine {
  profile: DevelopmentProfile;
  target: number;
  core: number;
  elite: number;
}

export interface ElitePlanSlotGroup {
  profile: DevelopmentProfile;
  objective: DevelopmentObjective;
  quota: number;
  playerIds: number[];
}

export type ElitePlanReviewType = "move_to_formation" | "advanced_cycle_complete" | "formal_review";

export interface ElitePlanReview {
  playerId: number;
  playerName: string;
  age: number | null;
  type: ElitePlanReviewType;
}

export interface ElitePlan {
  lines: ElitePlanLine[];
  /** Counts are capped per line, so a surplus in one line never hides a gap in another. */
  totals: { target: number; core: number; elite: number };
  goalkeeperSuccessorIds: number[];
  slots: ElitePlanSlotGroup[];
  reviews: ElitePlanReview[];
}

export function buildElitePlan(players: readonly ElitePlanPlayer[]): ElitePlan {
  const lines = SQUAD_DEPTH_PROFILE_ORDER.map((profile): ElitePlanLine => {
    const linePlayers = players.filter((player) => player.profile === profile);
    return {
      profile,
      target: SQUAD_PLANNING_QUOTAS[profile].principal,
      core: linePlayers.filter((player) => isCoreOrBetter(player)).length,
      elite: linePlayers.filter((player) => player.planLevel === "elite").length
    };
  });

  return {
    lines,
    totals: {
      target: lines.reduce((total, line) => total + line.target, 0),
      core: lines.reduce((total, line) => total + Math.min(line.core, line.target), 0),
      elite: lines.reduce((total, line) => total + Math.min(line.elite, line.target), 0)
    },
    goalkeeperSuccessorIds: findGoalkeeperSuccessors(players),
    slots: buildSlotGroups(players),
    reviews: players.flatMap(reviewProject)
  };
}

/** Group an advanced trainee competes in. Financial midfielders share the central places. */
export function advancedSlotGroupKey(
  profile: DevelopmentProfile,
  objective: DevelopmentObjective | null | undefined
): string {
  const resolvedObjective = objective ?? "sportive";
  const resolvedProfile =
    resolvedObjective === "financial" && profile === "winger" ? "midfielder" : profile;
  return `${resolvedProfile}:${resolvedObjective}`;
}

export function advancedSlotQuotas(): Record<string, number> {
  return Object.fromEntries(
    ADVANCED_SLOT_PLAN.map(({ profile, objective, quota }) => [
      advancedSlotGroupKey(profile, objective),
      quota
    ])
  );
}

function buildSlotGroups(players: readonly ElitePlanPlayer[]): ElitePlanSlotGroup[] {
  const playerIdsByGroup = new Map<string, number[]>();
  for (const player of players) {
    if (!player.profile || !isAdvanced(player)) continue;
    const key = advancedSlotGroupKey(player.profile, player.configuredDevelopmentObjective);
    playerIdsByGroup.set(key, [...(playerIdsByGroup.get(key) ?? []), player.playerId]);
  }

  const planned = ADVANCED_SLOT_PLAN.map(({ profile, objective, quota }) => {
    const key = advancedSlotGroupKey(profile, objective);
    const playerIds = playerIdsByGroup.get(key) ?? [];
    playerIdsByGroup.delete(key);
    return { profile, objective, quota, playerIds };
  });
  const unplanned = [...playerIdsByGroup].map(([key, playerIds]) => {
    const [profile, objective] = key.split(":") as [DevelopmentProfile, DevelopmentObjective];
    return { profile, objective, quota: 0, playerIds };
  });
  return [...planned, ...unplanned];
}

function reviewProject(player: ElitePlanPlayer): ElitePlanReview[] {
  if (!player.profile || !isAdvanced(player)) return [];
  const type = reviewTypeFor(player, player.profile);
  return type
    ? [
        {
          playerId: player.playerId,
          playerName: player.playerName ?? `Player ${player.playerId}`,
          age: player.age ?? null,
          type
        }
      ]
    : [];
}

function reviewTypeFor(
  player: ElitePlanPlayer,
  profile: DevelopmentProfile
): ElitePlanReviewType | null {
  const age = player.age ?? 0;
  if (age >= ADVANCED_TRAINING_MAX_AGE) return "move_to_formation";
  if (player.configuredDevelopmentObjective === "financial") return null;
  if (meetsSkillMinimums((skill) => player.skills?.[skill] ?? 0, elitePrimaryMinimums(profile))) {
    return "advanced_cycle_complete";
  }
  return age >= PROJECT_REVIEW_AGE && !isCoreOrBetter(player) ? "formal_review" : null;
}

function findGoalkeeperSuccessors(players: readonly ElitePlanPlayer[]): number[] {
  const ready = players
    .filter(
      (player) =>
        player.profile === "goalkeeper" &&
        meetsSkillMinimums((skill) => player.skills?.[skill] ?? 0, GOALKEEPER_SUCCESSOR_MINIMUMS)
    )
    .sort(
      (left, right) =>
        (right.skills?.keeper ?? 0) - (left.skills?.keeper ?? 0) || left.playerId - right.playerId
    );
  const hasCoreStarter = players.some(
    (player) => player.profile === "goalkeeper" && isCoreOrBetter(player)
  );
  // The best ready goalkeeper is the starter, so only the others count as successors.
  return ready
    .slice(hasCoreStarter && ready[0] && isCoreOrBetter(ready[0]) ? 1 : 0)
    .map((player) => player.playerId);
}

function isCoreOrBetter(player: ElitePlanPlayer): boolean {
  return player.planLevel === "core" || player.planLevel === "elite";
}

function isAdvanced(player: ElitePlanPlayer): boolean {
  return player.training?.kind === "advanced";
}
